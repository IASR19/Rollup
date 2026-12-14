import { Box, Button, ButtonBase, CircularProgress, Dialog, IconButton, Tooltip, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Paperclip, X } from 'lucide-react';
import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from 'react';

import { useArea } from '@/context/area';
import { downloadOne, uploadFile } from '@/features/activities/upload';
import { formatDateTime, formatDay, todayLocal } from '@/lib/format';
import { api, errorMessage } from '@/shared/api/client';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { TextArea, TextInput } from '@/shared/ui/Fields';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { chipTones, noteTones, tokens } from '@/theme/tokens';

import { type PmoSite, type PmoWork, type PmoWorkNote, WORK_NOTE_ACCEPT, WORK_NOTE_LABEL, type WorkDecision } from './types';

/** Light red behind a whole row marked "Não fazer" (the cell says it in text too). */
export const SKIP_ROW_BACKGROUND = noteTones.red.bg;

const DECISION_LABEL: Record<WorkDecision, string> = { DO: 'Fazer', SKIP: 'Não fazer' };
const DECISION_TONE: Record<WorkDecision, 'green' | 'red'> = { DO: 'green', SKIP: 'red' };

const keep = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();

function useInvalidatePmo() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['pmo'] });
}

/**
 * "Fazer?" of a PMTS in the Painel PMO list: an internal control of ours (nothing changes in the
 * sheet, projects or tasks). Everything starts as "Fazer" (green); "Não fazer" (red) asks for the
 * reason, and then "Motivo" opens the history. The admin changes it; the PMO account only reads.
 * The row opens on click, so the control keeps its own clicks.
 */
export function WorkMark({ site }: { site: PmoSite }) {
  const { canEdit } = useArea();
  const toast = useToast();
  const invalidate = useInvalidatePmo();
  const [skipping, setSkipping] = useState(false);
  const [history, setHistory] = useState(false);
  const back = useMutation({
    mutationFn: () => api.patch<{ id: string; work: PmoWork }>(`/pmo/sites/${site.id}/work`, { decision: 'DO' }),
    onSuccess: async () => {
      await invalidate();
      toast(`${site.pmts} voltou para "Fazer".`);
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });
  const { decision } = site.work;
  const current: WorkDecision = back.isPending ? 'DO' : decision;
  const who = site.work.by ? `${DECISION_LABEL[decision]} desde ${formatDateTime(site.work.at)}, por ${site.work.by}` : 'Ninguém mexeu ainda: todo PMTS começa como "Fazer"';

  return (
    <Box onClick={keep} onKeyDown={keep} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, alignItems: { xs: 'flex-end', sm: 'flex-start' } }}>
      {canEdit ? (
        <Box
          role="group"
          aria-label={`Fazer o PMTS ${site.pmts}?`}
          aria-busy={back.isPending}
          sx={{ display: 'inline-flex', border: `1px solid ${tokens.line}`, borderRadius: '6px', overflow: 'hidden', opacity: back.isPending ? 0.7 : 1 }}
        >
          {(['DO', 'SKIP'] as const).map((d, i) => {
            const on = current === d;
            const tone = chipTones[DECISION_TONE[d]];
            return (
              <Tooltip key={d} describeChild title={on ? who : d === 'SKIP' ? 'Marcar como não fazer (pede o motivo)' : 'Voltar para fazer'} disableInteractive>
                <ButtonBase
                  aria-pressed={on}
                  disabled={back.isPending}
                  onClick={() => {
                    if (on) return;
                    if (d === 'SKIP') setSkipping(true);
                    else back.mutate();
                  }}
                  sx={{
                    px: 1.25,
                    py: 0.5,
                    fontSize: 12,
                    fontWeight: on ? 700 : 500,
                    whiteSpace: 'nowrap',
                    color: on ? tone.fg : tokens.muted,
                    background: on ? tone.bg : 'transparent',
                    borderLeft: i ? `1px solid ${tokens.line}` : 'none',
                    '&:hover': { background: on ? tone.bg : tokens.soft },
                    '&.Mui-focusVisible': { outline: `2px solid ${tokens.primary}`, outlineOffset: -2 },
                  }}
                >
                  {DECISION_LABEL[d]}
                </ButtonBase>
              </Tooltip>
            );
          })}
        </Box>
      ) : (
        <Tooltip describeChild title={who}>
          <span>
            <StatusChip label={DECISION_LABEL[decision]} tone={DECISION_TONE[decision]} />
          </span>
        </Tooltip>
      )}
      {(decision === 'SKIP' || site.work.notes > 0) && (
        <Button variant="link" onClick={() => setHistory(true)} sx={{ fontSize: 12.5, p: 0, minWidth: 0 }}>
          {decision === 'SKIP' ? 'Motivo' : 'Histórico'}
          {site.work.notes > 1 ? ` (${site.work.notes})` : ''}
        </Button>
      )}
      {skipping && <SkipDialog site={site} onClose={() => setSkipping(false)} />}
      {history && <WorkHistoryDialog site={site} onClose={() => setHistory(false)} />}
    </Box>
  );
}

interface PickedFile {
  key: string;
  name: string;
  fileId?: string;
  progress: number;
  error?: string;
  abort: AbortController;
}

/** Files of a note, uploaded as soon as they are picked (tied to the note when it is saved). */
function useNoteFiles() {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const live = useRef<PickedFile[]>([]);
  live.current = files;
  // Leaving the dialog: stop the uploads still running.
  useEffect(() => () => live.current.forEach((f) => !f.fileId && f.abort.abort()), []);
  const patch = (key: string, p: Partial<PickedFile>) => setFiles((list) => list.map((f) => (f.key === key ? { ...f, ...p } : f)));
  const pick = (picked: FileList | null) => {
    for (const file of Array.from(picked ?? [])) {
      const item: PickedFile = { key: `${file.name}-${file.size}-${Math.random()}`, name: file.name, progress: 0, abort: new AbortController() };
      setFiles((list) => [...list, item]);
      uploadFile(file, { purpose: 'PMO_NOTE' }, { signal: item.abort.signal, onProgress: (p) => patch(item.key, { progress: p.total ? p.loaded / p.total : 0 }) })
        .then((stored) => patch(item.key, { fileId: stored.id, progress: 1 }))
        .catch((err: unknown) => {
          if (!item.abort.signal.aborted) patch(item.key, { error: errorMessage(err) });
        });
    }
  };
  const remove = (key: string) =>
    setFiles((list) => {
      list.find((f) => f.key === key)?.abort.abort();
      return list.filter((f) => f.key !== key);
    });
  return {
    files,
    pick,
    remove,
    reset: () => setFiles([]),
    ids: files.flatMap((f) => (f.fileId ? [f.fileId] : [])),
    busy: files.some((f) => !f.fileId && !f.error),
    failed: files.some((f) => f.error),
  };
}

/** What was said, who said it, when, and the files (e-mails…): the same fields to mark "Não fazer" and to add to the history. */
function NoteFields({
  textLabel,
  placeholder,
  required,
  state,
  set,
  files,
}: {
  textLabel: string;
  placeholder: string;
  required?: boolean;
  state: { text: string; saidBy: string; saidOn: string };
  set: (p: Partial<{ text: string; saidBy: string; saidOn: string }>) => void;
  files: ReturnType<typeof useNoteFiles>;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <TextArea label={textLabel} required={required} placeholder={placeholder} rows={3} value={state.text} onValueChange={(v) => set({ text: v })} inputProps={{ maxLength: 4000 }} />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' }, gap: 2 }}>
        <TextInput label="Quem falou" placeholder="Ex.: João (Vivo), reunião de rollout" value={state.saidBy} onValueChange={(v) => set({ saidBy: v })} inputProps={{ maxLength: 120 }} />
        <TextInput label="Quando falou" type="date" value={state.saidOn} onValueChange={(v) => set({ saidOn: v })} />
      </Box>
      <Box>
        <input ref={input} type="file" hidden multiple accept={WORK_NOTE_ACCEPT} onChange={(e) => {
            files.pick(e.target.files);
            e.target.value = '';
          }} />
        <Button variant="outline" startIcon={<Paperclip size={15} />} onClick={() => input.current?.click()} disabled={files.files.length >= 10}>
          Anexar e-mail ou arquivo
        </Button>
        <Typography sx={{ fontSize: 12, color: tokens.muted, mt: 0.75 }}>.eml, .msg, PDF, imagem, Excel, Word ou .txt; até 10 arquivos de 50 MB.</Typography>
        {files.files.length > 0 && (
          <Box component="ul" sx={{ listStyle: 'none', m: 0, mt: 1, p: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {files.files.map((f) => (
              <Box component="li" key={f.key} sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: 13 }}>
                <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                  {f.name}
                </Box>
                {f.error ? (
                  <Box component="span" sx={{ color: chipTones.red.fg, fontSize: 12 }}>
                    {f.error}
                  </Box>
                ) : f.fileId ? (
                  <StatusChip label="Anexado" tone="green" />
                ) : (
                  <Box component="span" sx={{ color: tokens.muted, fontSize: 12 }}>
                    {Math.round(f.progress * 100)}%
                  </Box>
                )}
                <IconButton size="small" aria-label={`Tirar ${f.name}`} onClick={() => files.remove(f.key)}>
                  <X size={15} />
                </IconButton>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </Box>
  );
}

const EMPTY_NOTE = () => ({ text: '', saidBy: '', saidOn: todayLocal() });

function DialogHead({ id, title, sub, onClose }: { id: string; title: string; sub?: string; onClose: () => void }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, mb: 2.5 }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography id={id} variant="h2" component="h2" sx={{ fontSize: 20 }}>
          {title}
        </Typography>
        {sub && <Typography sx={{ color: tokens.muted, fontSize: 13.5, mt: 0.5 }}>{sub}</Typography>}
      </Box>
      <IconButton aria-label="Fechar" onClick={onClose} size="small">
        <X size={18} />
      </IconButton>
    </Box>
  );
}

const siteSub = (site: PmoSite) => [site.siteCode, site.name, [site.city, site.uf].filter(Boolean).join('/')].filter(Boolean).join(' — ');

/** "Não fazer": the reason is required; who said it, when and the e-mail go with it. */
function SkipDialog({ site, onClose }: { site: PmoSite; onClose: () => void }) {
  const toast = useToast();
  const invalidate = useInvalidatePmo();
  const [note, setNote] = useState(EMPTY_NOTE);
  const files = useNoteFiles();
  const save = useMutation({
    mutationFn: () =>
      api.patch<{ id: string; work: PmoWork }>(`/pmo/sites/${site.id}/work`, {
        decision: 'SKIP',
        text: note.text,
        saidBy: note.saidBy || null,
        saidOn: note.saidOn || null,
        fileIds: files.ids,
      }),
    onSuccess: async () => {
      await invalidate();
      toast(`${site.pmts} marcado como "Não fazer".`);
      onClose();
    },
  });
  const ready = note.text.trim().length > 0 && !files.busy && !files.failed;
  return (
    <Dialog open onClose={onClose} PaperProps={{ sx: { maxWidth: 600, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby="skip-title">
      <DialogHead id="skip-title" title={`Não fazer ${site.pmts}`} sub={siteSub(site)} onClose={onClose} />
      <NoteFields textLabel="Motivo" required placeholder="Por que não vamos fazer este site?" state={note} set={(p) => setNote((n) => ({ ...n, ...p }))} files={files} />
      {files.failed && (
        <Note tone="yellow" sx={{ mt: 2 }}>
          Um anexo não subiu. Tire-o da lista ou anexe de novo.
        </Note>
      )}
      {save.isError && (
        <Note tone="red" sx={{ mt: 2 }}>
          {errorMessage(save.error)}
        </Note>
      )}
      <Typography sx={{ fontSize: 12.5, color: tokens.muted, mt: 2 }}>
        É controle interno: não muda a planilha, os projetos nem as tarefas. Dá para voltar para "Fazer" quando quiser, e tudo fica no histórico.
      </Typography>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 2.5 }}>
        <Button variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          variant="danger"
          disabled={!ready || save.isPending}
          startIcon={save.isPending ? <CircularProgress size={14} color="inherit" /> : undefined}
          onClick={() => save.mutate()}
        >
          Marcar como não fazer
        </Button>
      </Box>
    </Dialog>
  );
}

/** The reason, who said it and when, everything that came after (e-mails…), and a form to add more. */
function WorkHistoryDialog({ site, onClose }: { site: PmoSite; onClose: () => void }) {
  const { canEdit } = useArea();
  const toast = useToast();
  const invalidate = useInvalidatePmo();
  const notes = useQuery({
    queryKey: ['pmo', 'work-notes', site.id],
    queryFn: () => api.get<{ items: PmoWorkNote[] }>(`/pmo/sites/${site.id}/work-notes`),
  });
  const [note, setNote] = useState(EMPTY_NOTE);
  const files = useNoteFiles();
  const add = useMutation({
    mutationFn: () =>
      api.post<{ id: string; work: PmoWork }>(`/pmo/sites/${site.id}/work-notes`, {
        text: note.text || null,
        saidBy: note.saidBy || null,
        saidOn: note.saidOn || null,
        fileIds: files.ids,
      }),
    onSuccess: async () => {
      await invalidate();
      setNote(EMPTY_NOTE());
      files.reset();
      toast('Adicionado ao histórico.');
    },
  });
  const ready = (note.text.trim().length > 0 || files.ids.length > 0) && !files.busy && !files.failed;
  const download = (id: string) => downloadOne(id).catch((e: unknown) => toast(errorMessage(e), 'error'));

  return (
    <Dialog open onClose={onClose} PaperProps={{ sx: { maxWidth: 680, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby="work-history-title">
      <DialogHead id="work-history-title" title={`${site.work.decision === 'SKIP' ? 'Motivo de não fazer' : 'Histórico do "Fazer?"'} · ${site.pmts}`} sub={siteSub(site)} onClose={onClose} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 2 }}>
        <StatusChip label={DECISION_LABEL[site.work.decision]} tone={DECISION_TONE[site.work.decision]} />
        {site.work.by && (
          <Box component="span" sx={{ fontSize: 13, color: tokens.muted }}>
            desde {formatDateTime(site.work.at)}, por {site.work.by}
          </Box>
        )}
      </Box>

      {notes.isPending ? (
        <LoadingBlock />
      ) : notes.isError ? (
        <ErrorBlock error={notes.error} onRetry={() => notes.refetch()} />
      ) : (
        <Box component="ol" aria-label="Histórico" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {notes.data.items.map((n) => (
            <Box
              component="li"
              key={n.id}
              sx={{
                border: `1px solid ${n.kind === 'SKIP' ? noteTones.red.border : tokens.lineSoft}`,
                background: n.kind === 'SKIP' ? noteTones.red.bg : undefined,
                borderRadius: '8px',
                p: 1.75,
              }}
            >
              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                <StatusChip label={WORK_NOTE_LABEL[n.kind]} tone={n.kind === 'SKIP' ? 'red' : n.kind === 'DO' ? 'green' : 'neutral'} />
                <Box component="span" sx={{ fontSize: 12, color: tokens.muted }}>
                  Registrado por {n.by ?? '—'} em {formatDateTime(n.createdAt)}
                </Box>
              </Box>
              {n.text && <Typography sx={{ fontSize: 14, mt: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.text}</Typography>}
              {(n.saidBy || n.saidOn) && (
                <Typography sx={{ fontSize: 13, color: tokens.muted, mt: 0.75 }}>
                  {[n.saidBy && `Quem falou: ${n.saidBy}`, n.saidOn && `Quando: ${formatDay(n.saidOn)}`].filter(Boolean).join(' · ')}
                </Typography>
              )}
              {n.files.length > 0 && (
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 1 }}>
                  {n.files.map((f) => (
                    <Button key={f.id} variant="outline" size="small" startIcon={<Download size={14} />} onClick={() => download(f.id)} sx={{ fontSize: 12.5 }}>
                      {f.name}
                    </Button>
                  ))}
                </Box>
              )}
            </Box>
          ))}
          {notes.data.items.length === 0 && <Typography sx={{ fontSize: 13.5, color: tokens.muted }}>Nada registrado ainda.</Typography>}
        </Box>
      )}

      {canEdit && (
        <Box sx={{ mt: 3, pt: 2.5, borderTop: `1px solid ${tokens.lineSoft}` }}>
          <Typography component="h3" sx={{ fontSize: 15, fontWeight: 700, mb: 1.5 }}>
            Adicionar ao histórico
          </Typography>
          <NoteFields textLabel="O que aconteceu" placeholder="Ex.: o cliente confirmou por e-mail que o site saiu do escopo" state={note} set={(p) => setNote((x) => ({ ...x, ...p }))} files={files} />
          {add.isError && (
            <Note tone="red" sx={{ mt: 2 }}>
              {errorMessage(add.error)}
            </Note>
          )}
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 2 }}>
            <Button variant="cta" disabled={!ready || add.isPending} startIcon={add.isPending ? <CircularProgress size={14} color="inherit" /> : undefined} onClick={() => add.mutate()}>
              Adicionar
            </Button>
          </Box>
        </Box>
      )}
    </Dialog>
  );
}
