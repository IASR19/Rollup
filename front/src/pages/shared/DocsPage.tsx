import { Box, Button, Dialog, IconButton, LinearProgress, Tooltip, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, Download, FileArchive, FileText, Folder, FolderPlus, FolderUp, Pencil, Trash2, Upload, X } from 'lucide-react';
import { type DragEvent, type FormEvent, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useArea } from '@/context/area';
import { formatBytes } from '@/features/activities/types';
import { downloadOne, downloadZip } from '@/features/activities/upload';
import { fromDataTransfer, fromFileList } from '@/features/aux-docs/picked';
import { type AuxDoc, type AuxFolder, type AuxListing, auxKeys, type AuxProject, type AuxTree } from '@/features/aux-docs/types';
import { MAX_AUX_BYTES, type UploadItem, useAuxUpload } from '@/features/aux-docs/useAuxUpload';
import { formatDateTime, plural } from '@/lib/format';
import { api, ApiError, errorMessage } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { fieldError, TextInput } from '@/shared/ui/Fields';
import { PageHeading, Panel } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

type Row = { kind: 'folder'; item: AuxFolder } | { kind: 'file'; item: AuxDoc };

/** Sends the browser to a file's signed link: it always downloads, never opens. */
function useDownload() {
  const toast = useToast();
  return (doc: { id: string; name: string }) => downloadOne(doc.id).catch((e: unknown) => toast(errorMessage(e), 'error'));
}

/** "Baixar pasta": every document below it, zipped in the browser with the same folders. */
function useZip() {
  const toast = useToast();
  const [progress, setProgress] = useState<string | null>(null);
  const zip = async (projectId: string, folderId: string | null, zipName: string) => {
    setProgress('…');
    try {
      const tree = await api.get<AuxTree>(`/aux-docs/projects/${projectId}/tree${folderId ? `?folderId=${folderId}` : ''}`);
      if (!tree.items.length) return toast('Esta pasta ainda não tem documentos.', 'error');
      if (tree.totalBytes > MAX_AUX_BYTES)
        return toast(`A pasta tem ${formatBytes(tree.totalBytes)}: baixe as subpastas separadamente (até 2 GB por vez).`, 'error');
      setProgress(`0/${tree.items.length}`);
      await downloadZip(
        tree.items.map((i) => ({ id: i.id, name: i.path, uploadedAt: i.updatedAt })),
        `${zipName}.zip`,
        (d, t) => setProgress(`${d}/${t}`),
      );
    } catch (e) {
      toast(e instanceof Error && !(e instanceof ApiError) ? e.message : errorMessage(e), 'error');
    } finally {
      setProgress(null);
    }
  };
  return { zip, progress };
}

// --- project picker ---

function ProjectPicker({ onPick }: { onPick: (id: string) => void }) {
  const { canEdit, seesAll } = useArea();
  const projects = useQuery({ queryKey: auxKeys.projects, queryFn: () => api.get<{ items: AuxProject[] }>('/aux-docs/projects') });
  const columns: Column<AuxProject>[] = [
    {
      key: 'name',
      header: 'Projeto',
      primary: true,
      render: (p) => (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CellTitle title={p.name} />
          {!p.active && <StatusChip label="Inativo" tone="neutral" />}
        </Box>
      ),
    },
    { key: 'files', header: 'Documentos', render: (p) => (p.files ? plural(p.files, 'documento', 'documentos') : <Box component="span" sx={{ color: tokens.muted }}>Nenhum ainda</Box>) },
    { key: 'updated', header: 'Última atualização', hideOnMobile: true, render: (p) => formatDateTime(p.updatedAt) },
  ];
  return (
    <>
      <PageHeading
        title="Docs auxiliares"
        subtitle={
          canEdit
            ? 'Templates, premissas e documentos de apoio de cada projeto. Escolha o projeto para organizar as pastas e enviar arquivos; os executores do projeto só baixam.'
            : seesAll
              ? 'Templates, premissas e documentos de apoio de cada projeto. Escolha o projeto para ver e baixar.'
              : 'Templates, premissas e documentos de apoio dos seus projetos. Escolha o projeto para ver e baixar.'
        }
      />
      {projects.isPending ? (
        <LoadingBlock />
      ) : projects.isError ? (
        <ErrorBlock error={projects.error} onRetry={() => projects.refetch()} />
      ) : (
        <Panel tour="docs-projects">
          <DataTable
            ariaLabel="Projetos"
            columns={columns}
            rows={projects.data.items}
            rowKey={(p) => p.id}
            onRowClick={(p) => onPick(p.id)}
            empty={
              <EmptyState title={seesAll ? 'Nenhum projeto cadastrado' : 'Nenhum projeto liberado para você ainda'}>
                {seesAll
                  ? 'Crie um projeto em Projetos e sites para guardar os documentos dele aqui.'
                  : 'Quando a Rollup atribuir uma tarefa ou liberar um projeto para você, ele aparece aqui.'}
              </EmptyState>
            }
          />
        </Panel>
      )}
    </>
  );
}

// --- dialogs ---

function FolderNameDialog({
  title,
  initial,
  confirmLabel,
  onSave,
  onClose,
}: {
  title: string;
  initial: string;
  confirmLabel: string;
  onSave: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const save = useMutation({ mutationFn: () => onSave(name.trim()), onSuccess: onClose });
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) save.mutate();
  };
  return (
    <Dialog open onClose={save.isPending ? undefined : onClose} PaperProps={{ sx: { maxWidth: 460, width: '100%', p: { xs: 2.5, sm: 3 } } }} aria-labelledby="folder-name-title">
      <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Typography id="folder-name-title" variant="h2" component="h2" sx={{ fontSize: 19 }}>
            {title}
          </Typography>
          <IconButton aria-label="Fechar" onClick={onClose} size="small" disabled={save.isPending}>
            <X size={18} />
          </IconButton>
        </Box>
        {save.isError && !fe && <Note tone="red">{errorMessage(save.error)}</Note>}
        <TextInput label="Nome da pasta" value={name} onValueChange={setName} error={fieldError(fe, 'name')} autoFocus inputProps={{ maxLength: 120 }} />
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.25 }}>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            Cancelar
          </Button>
          <Button type="submit" variant="cta" disabled={save.isPending || !name.trim()}>
            {save.isPending ? 'Salvando' : confirmLabel}
          </Button>
        </Box>
      </Box>
    </Dialog>
  );
}

function UploadPanel({ items, running, onClose }: { items: UploadItem[]; running: boolean; onClose: () => void }) {
  if (!items.length) return null;
  const done = items.filter((i) => i.status === 'done').length;
  const failed = items.filter((i) => i.status === 'error');
  const total = items.reduce((s, i) => s + i.total, 0);
  const loaded = items.reduce((s, i) => s + (i.status === 'error' ? 0 : i.loaded), 0);
  const current = items.filter((i) => i.status === 'sending');
  return (
    <Panel sx={{ p: 2, mb: 2 }}>
      <Box role="status" aria-live="polite" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
        <Box sx={{ fontSize: 14, fontWeight: 700 }}>
          {running ? `Enviando ${done} de ${items.length - failed.length}` : `${plural(done, 'arquivo enviado', 'arquivos enviados')}`}
          {failed.length > 0 && <Box component="span" sx={{ color: tokens.danger, fontWeight: 600 }}>{` · ${plural(failed.length, 'falhou', 'falharam')}`}</Box>}
        </Box>
        {!running && (
          <IconButton aria-label="Fechar o resumo do envio" size="small" onClick={onClose}>
            <X size={16} />
          </IconButton>
        )}
      </Box>
      {running && <LinearProgress variant="determinate" value={total ? (loaded / total) * 100 : 0} sx={{ mt: 1.25 }} aria-label="Progresso do envio" />}
      {current.length > 0 && (
        <Box sx={{ fontSize: 12.5, color: tokens.muted, mt: 1, overflowWrap: 'anywhere' }}>{current.map((i) => i.label).join(' · ')}</Box>
      )}
      {failed.length > 0 && (
        <Box component="ul" sx={{ m: 0, mt: 1.25, pl: 2.25, fontSize: 12.5, color: tokens.danger }}>
          {failed.slice(0, 20).map((i) => (
            <li key={i.key}>
              <Box component="span" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{i.label}</Box>: {i.error}
            </li>
          ))}
          {failed.length > 20 && <li>e mais {failed.length - 20}</li>}
        </Box>
      )}
    </Panel>
  );
}

// --- folder ---

function FolderView({ projectId, folderId, onOpen, onBack }: { projectId: string; folderId: string | null; onOpen: (folderId: string | null) => void; onBack: () => void }) {
  const { canEdit } = useArea();
  const qc = useQueryClient();
  const toast = useToast();
  const download = useDownload();
  const { zip, progress } = useZip();
  const upload = useAuxUpload();
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [naming, setNaming] = useState<{ folder: AuxFolder | null } | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState<unknown>(null);

  const listing = useQuery({
    queryKey: auxKeys.folder(projectId, folderId),
    queryFn: () => api.get<AuxListing>(`/aux-docs/projects/${projectId}${folderId ? `?folderId=${folderId}` : ''}`),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: auxKeys.all });

  if (listing.isPending) return <LoadingBlock />;
  if (listing.isError)
    return (
      <>
        <Button variant="link" startIcon={<ArrowLeft size={16} />} onClick={onBack} sx={{ mb: 2 }}>
          Escolher outro projeto
        </Button>
        <ErrorBlock error={listing.error} onRetry={() => listing.refetch()} />
      </>
    );

  const data = listing.data;
  const here = data.path.at(-1)?.name ?? data.project.name;
  const rows: Row[] = [...data.folders.map((item) => ({ kind: 'folder' as const, item })), ...data.files.map((item) => ({ kind: 'file' as const, item }))];
  const send = (picked: Parameters<typeof upload.send>[0]) => void upload.send(picked, projectId, folderId);

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!canEdit) return;
    send(await fromDataTransfer(e.dataTransfer));
  };
  const onDragOver = (e: DragEvent) => {
    if (!canEdit || !Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  };

  const columns: Column<Row>[] = [
    {
      key: 'name',
      header: 'Nome',
      primary: true,
      render: (r) => (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
          <Box sx={{ color: r.kind === 'folder' ? tokens.primary : tokens.muted, display: 'flex', flexShrink: 0 }}>
            {r.kind === 'folder' ? <Folder size={18} /> : r.item.extension === 'zip' ? <FileArchive size={18} /> : <FileText size={18} />}
          </Box>
          <Box sx={{ fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere' }}>{r.item.name}</Box>
        </Box>
      ),
    },
    {
      key: 'size',
      header: 'Tamanho',
      render: (r) =>
        r.kind === 'file' ? (
          formatBytes(r.item.sizeBytes)
        ) : (
          <Box component="span" sx={{ color: tokens.muted }}>
            {r.item.files ? plural(r.item.files, 'documento', 'documentos') : 'Vazia'}
          </Box>
        ),
    },
    { key: 'updated', header: 'Modificado em', render: (r) => formatDateTime(r.item.updatedAt) },
    { key: 'by', header: 'Por', hideOnMobile: false, render: (r) => r.item.updatedBy ?? '—' },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <Box sx={{ display: 'flex', gap: 0.25, justifyContent: 'flex-end' }}>
          <Tooltip title={r.kind === 'folder' ? 'Baixar a pasta (.zip)' : 'Baixar'}>
            <span>
              <IconButton
                size="small"
                aria-label={r.kind === 'folder' ? `Baixar a pasta ${r.item.name}` : `Baixar ${r.item.name}`}
                disabled={r.kind === 'folder' && (progress !== null || !r.item.files)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (r.kind === 'folder') void zip(projectId, r.item.id, r.item.name);
                  else void download(r.item);
                }}
              >
                {r.kind === 'folder' ? <FileArchive size={17} /> : <Download size={17} />}
              </IconButton>
            </span>
          </Tooltip>
          {canEdit && r.kind === 'folder' && (
            <Tooltip title="Renomear">
              <IconButton
                size="small"
                aria-label={`Renomear a pasta ${r.item.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setNaming({ folder: r.item });
                }}
              >
                <Pencil size={16} />
              </IconButton>
            </Tooltip>
          )}
          {canEdit && (
            <Tooltip title="Excluir">
              <IconButton
                size="small"
                aria-label={`Excluir ${r.kind === 'folder' ? 'a pasta ' : ''}${r.item.name}`}
                sx={{ color: tokens.danger }}
                onClick={(e) => {
                  e.stopPropagation();
                  setRemoving(r);
                }}
              >
                <Trash2 size={16} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      ),
    },
  ];

  const crumb = (label: string, target: string | null, last: boolean) => (
    <Box component="li" key={target ?? 'root'} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
      {last ? (
        <Box component="span" aria-current="page" sx={{ fontWeight: 700, color: tokens.ink, overflowWrap: 'anywhere' }}>
          {label}
        </Box>
      ) : (
        <>
          <Box component="button" type="button" onClick={() => onOpen(target)} sx={{ border: 0, background: 'none', p: 0, font: 'inherit', color: tokens.primary, cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3, overflowWrap: 'anywhere', textAlign: 'left' }}>
            {label}
          </Box>
          <ChevronRight size={14} aria-hidden style={{ flexShrink: 0, color: tokens.muted }} />
        </>
      )}
    </Box>
  );

  return (
    <>
      <PageHeading
        eyebrow="Docs auxiliares"
        title={data.project.name}
        subtitle={canEdit ? 'Arraste arquivos ou pastas inteiras do computador para a lista. Os executores do projeto só baixam.' : 'Clique em um arquivo para baixar. Uma pasta inteira sai em .zip.'}
        actions={
          <Button variant="outline" startIcon={<ArrowLeft size={16} />} onClick={onBack}>
            Trocar projeto
          </Button>
        }
      />
      <Box component="nav" aria-label="Pastas" sx={{ mb: 1.75 }}>
        <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.5, fontSize: 14 }}>
          {crumb('Início', null, data.path.length === 0)}
          {data.path.map((p, i) => crumb(p.name, p.id, i === data.path.length - 1))}
        </Box>
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 2 }} data-tour="docs-actions">
        {canEdit && (
          <>
            <Button variant="cta" startIcon={<Upload size={16} />} onClick={() => filesInput.current?.click()}>
              Enviar arquivos
            </Button>
            <Button variant="outline" startIcon={<FolderUp size={16} />} onClick={() => folderInput.current?.click()}>
              Enviar pasta
            </Button>
            <Button variant="outline" startIcon={<FolderPlus size={16} />} onClick={() => setNaming({ folder: null })}>
              Nova pasta
            </Button>
          </>
        )}
        <Button variant="outline" startIcon={<FileArchive size={16} />} disabled={progress !== null || rows.length === 0} onClick={() => void zip(projectId, folderId, here)}>
          {progress ? `Montando o .zip (${progress})` : data.path.length ? 'Baixar esta pasta (.zip)' : 'Baixar tudo (.zip)'}
        </Button>
      </Box>
      {canEdit && (
        <>
          <input
            ref={filesInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files?.length) send(fromFileList(e.target.files));
              e.target.value = '';
            }}
          />
          <input
            ref={folderInput}
            type="file"
            multiple
            hidden
            {...{ webkitdirectory: '', directory: '' }}
            onChange={(e) => {
              if (e.target.files?.length) send(fromFileList(e.target.files));
              e.target.value = '';
            }}
          />
        </>
      )}
      <UploadPanel items={upload.items} running={upload.running} onClose={upload.clear} />
      <Box
        onDragOver={onDragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => void onDrop(e)}
        sx={{ position: 'relative' }}
        data-tour="docs-list"
      >
        <Panel sx={dragging ? { borderColor: tokens.primary, outline: `2px dashed ${tokens.primary}`, outlineOffset: 2 } : undefined}>
          <DataTable
            ariaLabel={`Conteúdo de ${here}`}
            columns={columns}
            rows={rows}
            rowKey={(r) => `${r.kind}:${r.item.id}`}
            onRowClick={(r) => (r.kind === 'folder' ? onOpen(r.item.id) : void download(r.item))}
            empty={
              <EmptyState title={data.path.length ? 'Pasta vazia' : 'Nenhum documento neste projeto ainda'}>
                {canEdit ? 'Arraste arquivos ou pastas do computador para cá, ou use Enviar arquivos e Enviar pasta.' : 'Quando a Rollup enviar templates ou premissas, eles aparecem aqui.'}
              </EmptyState>
            }
          />
        </Panel>
        {dragging && (
          <Box
            aria-hidden
            sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: tokens.highlight, opacity: 0.92, borderRadius: `${tokens.radius}px`, pointerEvents: 'none', fontWeight: 700, color: tokens.primary, fontSize: 15 }}
          >
            Solte para enviar para {here}
          </Box>
        )}
      </Box>

      {naming && (
        <FolderNameDialog
          title={naming.folder ? 'Renomear pasta' : 'Nova pasta'}
          initial={naming.folder?.name ?? ''}
          confirmLabel={naming.folder ? 'Renomear' : 'Criar pasta'}
          onClose={() => setNaming(null)}
          onSave={async (name) => {
            if (naming.folder) await api.patch(`/aux-docs/folders/${naming.folder.id}`, { name });
            else await api.post('/aux-docs/folders', { projectId, parentId: folderId, name });
            await refresh();
            toast(naming.folder ? 'Pasta renomeada.' : 'Pasta criada.');
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          open
          danger
          title={removing.kind === 'folder' ? 'Excluir esta pasta?' : 'Excluir este arquivo?'}
          confirmLabel={removing.kind === 'folder' ? 'Excluir pasta' : 'Excluir arquivo'}
          busy={busy}
          error={removeError}
          onClose={() => {
            setRemoving(null);
            setRemoveError(null);
          }}
          onConfirm={async () => {
            setBusy(true);
            try {
              if (removing.kind === 'folder') await api.delete(`/aux-docs/folders/${removing.item.id}`);
              else await api.delete(`/files/${removing.item.id}`);
              await refresh();
              setRemoving(null);
              toast(removing.kind === 'folder' ? 'Pasta excluída.' : 'Arquivo excluído.');
            } catch (e) {
              setRemoveError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          {removing.kind === 'folder'
            ? `“${removing.item.name}” sai da lista com tudo o que tem dentro (${plural(removing.item.files, 'documento', 'documentos')}). A exclusão é lógica: os arquivos continuam guardados e o registro fica na auditoria.`
            : `“${removing.item.name}” sai da lista e dos downloads. A exclusão é lógica: o arquivo continua guardado e o registro fica na auditoria.`}
        </ConfirmDialog>
      )}
    </>
  );
}

/**
 * Docs auxiliares: pick a project, then browse its folders. Admin uploads (drag and drop of files
 * and whole folders), everyone else downloads. ?projeto=<id>&pasta=<id> keeps the place on reload.
 */
export default function DocsPage() {
  const [params, setParams] = useSearchParams();
  const projectId = params.get('projeto');
  const folderId = params.get('pasta');
  if (!projectId) return <ProjectPicker onPick={(id) => setParams({ projeto: id })} />;
  return (
    <FolderView
      key={projectId}
      projectId={projectId}
      folderId={folderId}
      onOpen={(id) => setParams(id ? { projeto: projectId, pasta: id } : { projeto: projectId })}
      onBack={() => setParams({})}
    />
  );
}
