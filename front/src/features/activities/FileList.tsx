import { Box, Button, IconButton, LinearProgress, Tooltip } from '@mui/material';
import { Download, FileArchive, FileText, Trash2, UploadCloud, X } from 'lucide-react';
import { type ChangeEvent, type DragEvent, useRef, useState } from 'react';

import { formatDateTime } from '@/lib/format';
import { errorMessage } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Note } from '@/shared/ui/Feedback';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { type FileItem, formatBytes } from './types';
import { downloadOne, downloadZip, uploadFile, type UploadTarget } from './upload';

export const MAX_UPLOAD_BYTES = 2 * 1024 ** 3;

/** Files with download, "baixar tudo" (zip built in the browser) and the admin's logical delete. */
export function FileList({
  files,
  zipName,
  onDelete,
  empty = 'Nenhum arquivo ainda.',
}: {
  files: FileItem[];
  zipName: string;
  /** Logical delete (admin; the executor only on its own current revision while in progress). */
  onDelete?: (file: FileItem) => Promise<unknown>;
  empty?: string;
}) {
  const toast = useToast();
  const [zipping, setZipping] = useState<string | null>(null);
  const [removing, setRemoving] = useState<FileItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!files.length) return <Box sx={{ fontSize: 13, color: tokens.muted, py: 1 }}>{empty}</Box>;

  const zipAll = async () => {
    setZipping('0');
    try {
      await downloadZip(files, zipName, (d, t) => setZipping(`${d}/${t}`));
    } catch (e) {
      toast(e instanceof Error && !('errorCode' in e) ? e.message : errorMessage(e), 'error');
    } finally {
      setZipping(null);
    }
  };

  return (
    <>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {files.map((f) => (
          <Box
            component="li"
            key={f.id}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.25,
              py: 1,
              borderBottom: `1px solid ${tokens.lineSoft}`,
              '&:last-of-type': { borderBottom: 0 },
            }}
          >
            <Box sx={{ color: tokens.muted, display: 'flex', flexShrink: 0 }}>{f.extension === 'zip' ? <FileArchive size={18} /> : <FileText size={18} />}</Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Box sx={{ fontSize: 13.5, fontWeight: 600, color: tokens.ink, overflowWrap: 'anywhere' }}>{f.name}</Box>
              <Box sx={{ fontSize: 12, color: tokens.muted }}>
                {formatBytes(f.sizeBytes)} · {formatDateTime(f.uploadedAt)}
                {f.uploadedBy ? ` · ${f.uploadedBy}` : ''}
                {f.name !== f.originalName ? ` · enviado como "${f.originalName}"` : ''}
              </Box>
              {f.note && <Box sx={{ fontSize: 12.5, color: tokens.label, mt: 0.25 }}>{f.note}</Box>}
            </Box>
            <Tooltip title="Baixar">
              <IconButton aria-label={`Baixar ${f.name}`} size="small" onClick={() => downloadOne(f.id).catch((e: unknown) => toast(errorMessage(e), 'error'))}>
                <Download size={17} />
              </IconButton>
            </Tooltip>
            {onDelete && (
              <Tooltip title="Excluir">
                <IconButton aria-label={`Excluir ${f.name}`} size="small" onClick={() => setRemoving(f)} sx={{ color: tokens.danger }}>
                  <Trash2 size={17} />
                </IconButton>
              </Tooltip>
            )}
          </Box>
        ))}
      </Box>
      {files.length > 1 && (
        <Button variant="outline" size="small" startIcon={<FileArchive size={16} />} onClick={zipAll} disabled={zipping !== null} sx={{ mt: 1.5, alignSelf: 'flex-start' }}>
          {zipping ? `Montando o .zip (${zipping})` : `Baixar tudo (.zip)`}
        </Button>
      )}
      {removing && onDelete && (
        <ConfirmDialog
          open
          danger
          title="Excluir este arquivo?"
          confirmLabel="Excluir arquivo"
          busy={busy}
          error={error}
          onClose={() => {
            setRemoving(null);
            setError(null);
          }}
          onConfirm={async () => {
            setBusy(true);
            try {
              await onDelete(removing);
              setRemoving(null);
              toast('Arquivo excluído.');
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          “{removing.name}” some das listas e dos downloads. A exclusão é lógica: o arquivo continua guardado e o registro fica na auditoria.
        </ConfirmDialog>
      )}
    </>
  );
}

interface Job {
  id: string;
  file: File;
  loaded: number;
  status: 'uploading' | 'done' | 'error';
  error?: string;
  controller: AbortController;
}

/** Drop zone + resumable uploads with progress. Several files at once, up to 2 GB each. */
export function UploadBox({
  target,
  allowed,
  onUploaded,
  label = 'Arraste os arquivos aqui ou clique para escolher',
  hint,
}: {
  target: UploadTarget;
  /** Accepted extensions (from the settings); checked again by the API. */
  allowed?: string[];
  onUploaded: () => void;
  label?: string;
  hint?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [over, setOver] = useState(false);
  const patch = (id: string, p: Partial<Job>) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, ...p } : j)));

  const start = (files: File[]) => {
    for (const file of files) {
      const id = `${file.name}-${file.size}-${Date.now()}-${Math.random()}`;
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      const controller = new AbortController();
      if (file.size > MAX_UPLOAD_BYTES || (allowed && !allowed.includes(ext))) {
        const error = file.size > MAX_UPLOAD_BYTES ? 'Passa de 2 GB.' : `Tipo não aceito (.${ext}). Use: ${allowed?.join(', ')}.`;
        setJobs((all) => [...all, { id, file, loaded: 0, status: 'error', error, controller }]);
        continue;
      }
      setJobs((all) => [...all, { id, file, loaded: 0, status: 'uploading', controller }]);
      uploadFile(file, target, {
        signal: controller.signal,
        onProgress: (p) => patch(id, { loaded: p.loaded }),
      })
        .then(() => {
          patch(id, { status: 'done', loaded: file.size });
          onUploaded();
          setTimeout(() => setJobs((all) => all.filter((j) => j.id !== id)), 2500);
        })
        .catch((e: unknown) => {
          const aborted = e instanceof DOMException && e.name === 'AbortError';
          patch(id, {
            status: 'error',
            error: aborted
              ? 'Envio pausado. Escolha o mesmo arquivo de novo para continuar de onde parou.'
              : e instanceof Error && !('errorCode' in e)
                ? 'Conexão interrompida. Escolha o mesmo arquivo de novo para continuar de onde parou.'
                : errorMessage(e),
          });
        });
    }
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    start(Array.from(e.target.files ?? []));
    e.target.value = '';
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    start(Array.from(e.dataTransfer.files));
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            input.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        sx={{
          border: `1.5px dashed ${over ? tokens.primary : tokens.inputBorder}`,
          background: over ? tokens.highlight : tokens.soft,
          borderRadius: `${tokens.radius}px`,
          px: 2,
          py: 2.5,
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          cursor: 'pointer',
          color: tokens.label,
          '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: 2 },
        }}
      >
        <UploadCloud size={22} style={{ color: tokens.primary }} />
        <Box>
          <Box sx={{ fontSize: 13.5, fontWeight: 600, color: tokens.ink }}>{label}</Box>
          <Box sx={{ fontSize: 12, color: tokens.muted }}>
            {hint ?? `Até 2 GB por arquivo${allowed ? ` · ${allowed.join(', ')}` : ''}. Se a conexão cair, o envio continua de onde parou.`}
          </Box>
        </Box>
        <input ref={input} type="file" multiple hidden onChange={onPick} accept={allowed?.map((e) => `.${e}`).join(',')} />
      </Box>
      {jobs.map((j) => (
        <Box key={j.id} sx={{ border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radiusSm}px`, px: 1.5, py: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: 13 }}>
            <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', fontWeight: 600, color: tokens.ink }}>{j.file.name}</Box>
            <Box sx={{ color: tokens.muted, fontSize: 12, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
              {j.status === 'done' ? 'Enviado' : `${formatBytes(j.loaded)} de ${formatBytes(j.file.size)}`}
            </Box>
            {j.status === 'uploading' ? (
              <IconButton size="small" aria-label={`Pausar envio de ${j.file.name}`} onClick={() => j.controller.abort()}>
                <X size={15} />
              </IconButton>
            ) : j.status === 'error' ? (
              <IconButton size="small" aria-label="Dispensar" onClick={() => setJobs((all) => all.filter((x) => x.id !== j.id))}>
                <X size={15} />
              </IconButton>
            ) : null}
          </Box>
          {j.status !== 'error' && (
            <LinearProgress
              variant="determinate"
              value={j.file.size ? (100 * j.loaded) / j.file.size : 100}
              aria-label={`Progresso do envio de ${j.file.name}`}
              sx={{
                mt: 0.75,
                height: 5,
                borderRadius: 3,
                background: tokens.lineSoft,
                '& .MuiLinearProgress-bar': { background: j.status === 'done' ? tokens.green : tokens.primary },
              }}
            />
          )}
          {j.error && (
            <Note tone="red" sx={{ mt: 0.75, py: 0.75 }}>
              {j.error}
            </Note>
          )}
        </Box>
      ))}
    </Box>
  );
}
