import { Box, Button, IconButton } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, FolderOpen, X } from 'lucide-react';
import { type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { activityKeys, refreshTasks } from '@/features/activities/queries';
import { type ActivityCard, formatBytes } from '@/features/activities/types';
import { fromFileList, type Picked } from '@/features/aux-docs/picked';
import { STATE_LABEL } from '@/features/projects/types';
import { plural } from '@/lib/format';
import { api } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { SelectInput, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { loadAllCards } from './dates';
import { type Doc, docsOf, firstSteps, type Link, linkKey, sendLinks } from './documents';

/** Tasks listed at once; the search reaches the others. */
const TASKS_SHOWN = 200;
const PANE = {
  height: 400,
  overflowY: 'auto',
  border: `1px solid ${tokens.line}`,
  borderRadius: `${tokens.radiusSm}px`,
  p: 0.75,
  display: 'flex',
  flexDirection: 'column',
  gap: 0.75,
  background: tokens.surfaceMuted,
} as const;
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

interface Line {
  key: string;
  d: string;
  active: boolean;
}

const curve = (x1: number, y1: number, x2: number, y2: number) => `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`;
const taskName = (t: ActivityCard) => `${t.site.siteCode} · ${t.deliverable.name}`;

/**
 * "Importar documentos a tasks": the documents of a folder on the left, the first task of each site
 * on the right (it hands them on to the next steps), and a line from each document to the tasks that
 * get it. Drag from one to the other, or click the document and then the tasks. Everything is sent
 * at once at the end.
 */
export function ImportDocumentsDialog({
  projectId,
  stepIds,
  query,
  fields,
  filtered,
  onClose,
}: {
  projectId: string;
  /** The pipeline, in order. */
  stepIds: string[];
  /** The board's filters: only their sites are listed. */
  query: Record<string, string>;
  /** Attachment fields of the project. */
  fields: { id: string; name: string }[];
  /** The board is filtered: so are the sites here. */
  filtered: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['catalog', 'settings'], queryFn: () => api.get<{ allowedExtensions: string[] }>('/catalog/settings') });
  // The whole project: a board filtered by document would hide the first step of the site.
  // Read again with the filters because the board itself stops at its limit of cards.
  const cards = useQuery({
    queryKey: [...activityKeys.all, 'first-steps', projectId, stepIds, filtered, query],
    queryFn: async () => {
      const { items } = await loadAllCards({ projectId }, stepIds);
      if (!filtered) return items;
      const sites = new Set((await loadAllCards(query, stepIds)).items.map((c) => c.site.id));
      return items.filter((c) => sites.has(c.site.id));
    },
  });
  const entries = useMemo(() => firstSteps(cards.data ?? [], stepIds), [cards.data, stepIds]);
  const tasks = useMemo(() => entries.map((e) => e.task), [entries]);
  const nextOf = useMemo(() => new Map(entries.map((e) => [e.task.id, e.next])), [entries]);
  const allowed = settings.data?.allowedExtensions;
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const docs = useMemo(() => (picked ? docsOf(picked, allowed) : []), [picked, allowed]);
  const [links, setLinks] = useState<ReadonlyMap<string, Link>>(new Map());
  const [failed, setFailed] = useState<Record<string, string>>({});
  /** Document (or whole subfolder, "dir:…") waiting for its tasks. */
  const [source, setSource] = useState<string | null>(null);
  const [fieldId, setFieldId] = useState('');
  const [step, setStep] = useState('');
  const [search, setSearch] = useState('');
  const [progress, setProgress] = useState(0);

  const steps = useMemo(() => [...new Map(tasks.map((t) => [t.projectDeliverableId, t.deliverable.name])).entries()], [tasks]);
  const found = useMemo(() => {
    const q = fold(search.trim());
    return tasks
      .filter((t) => (!step || t.projectDeliverableId === step) && (!q || fold([taskName(t), t.site.clientCode, t.site.name, t.site.city, t.partner?.name].join(' ')).includes(q)))
      .sort((a, b) => a.site.siteCode.localeCompare(b.site.siteCode, 'pt-BR', { numeric: true }) || a.deliverable.name.localeCompare(b.deliverable.name, 'pt-BR'));
  }, [tasks, step, search]);
  const groups = useMemo(() => {
    const map = new Map<string, Doc[]>();
    for (const d of docs) map.set(d.dir, [...(map.get(d.dir) ?? []), d]);
    return [...map.entries()];
  }, [docs]);

  const send = useMutation({
    mutationFn: () => sendLinks([...links.values()], fieldId || null, setProgress),
    onSuccess: (errors) => {
      const sent = links.size - Object.keys(errors).length;
      if (sent) toast(`${plural(sent, 'documento anexado', 'documentos anexados')} às tarefas.`);
      setFailed(errors);
      setLinks((cur) => new Map([...cur].filter(([k]) => errors[k])));
      if (!Object.keys(errors).length) onClose();
    },
    onSettled: () => refreshTasks(qc),
  });
  const busy = send.isPending;

  const docsFrom = (from: string) => docs.filter((d) => !d.problem && (from === d.id || from === `dir:${d.dir}`));
  /** Links the source to the task; `toggle` undoes it when it is already all linked. */
  const connect = (from: string, task: ActivityCard, toggle: boolean) => {
    if (busy) return;
    const wanted = docsFrom(from).map((doc) => ({ doc, task }));
    setLinks((cur) => {
      const next = new Map(cur);
      const undo = toggle && wanted.every((l) => cur.has(linkKey(l)));
      for (const l of wanted)
        if (undo) next.delete(linkKey(l));
        else next.set(linkKey(l), l);
      return next;
    });
  };
  const unlink = (key: string) =>
    setLinks((cur) => {
      const next = new Map(cur);
      next.delete(key);
      return next;
    });

  // ── Lines ────────────────────────────────────────────────────────────────
  const area = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [, redraw] = useState(0);
  /** Dragging from a document: where the pointer is, from the corner of the area. */
  const [drag, setDrag] = useState<{ from: string; x1: number; y1: number; x: number; y: number } | null>(null);

  // After every render: rows move with the search, the scroll and the links themselves.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- on purpose; it settles because equal lines keep the state
  useLayoutEffect(() => {
    const box = area.current?.getBoundingClientRect();
    if (!box || !left.current || !right.current) return;
    const rowsOf = (pane: HTMLElement, attr: string) =>
      new Map(Array.from(pane.querySelectorAll<HTMLElement>(`[${attr}]`)).map((el) => [el.getAttribute(attr), (el.querySelector('button') ?? el).getBoundingClientRect()]));
    const docRows = rowsOf(left.current, 'data-doc');
    const taskRows = rowsOf(right.current, 'data-task');
    const [l, r] = [left.current.getBoundingClientRect(), right.current.getBoundingClientRect()];
    // A row scrolled out of its list: the line ends at the edge of the list.
    const middle = (row: DOMRect, pane: DOMRect) => Math.min(Math.max(row.top + row.height / 2, pane.top + 4), pane.bottom - 4) - box.top;
    const next: Line[] = [];
    for (const [key, { doc, task }] of links) {
      const [a, b] = [docRows.get(doc.id), taskRows.get(task.id)];
      if (a && b) next.push({ key, d: curve(l.right - box.left, middle(a, l), r.left - box.left, middle(b, r)), active: source === doc.id || source === `dir:${doc.dir}` });
    }
    setLines((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
  });
  useEffect(() => {
    const onResize = () => redraw((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const onScroll = () => redraw((n) => n + 1);

  // The drag in course, to undo its listeners if the dialog goes away.
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);
  const startDrag = (e: ReactPointerEvent<HTMLElement>, from: string) => {
    // On touch the list scrolls: there it is document, then task, by tapping.
    if (e.pointerType !== 'mouse' || e.button !== 0 || busy) return;
    const row = e.currentTarget.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    const move = (ev: PointerEvent) => {
      const box = area.current?.getBoundingClientRect();
      if (!box || (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6)) return;
      moved = true;
      setDrag({ from, x1: row.right - box.left, y1: row.top + row.height / 2 - box.top, x: ev.clientX - box.left, y: ev.clientY - box.top });
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop);
      stopDrag.current = null;
      setDrag(null);
    };
    const up = (ev: PointerEvent) => {
      stop();
      if (!moved) return;
      const id = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-task]')?.getAttribute('data-task');
      const task = tasks.find((t) => t.id === id);
      if (task) connect(from, task, false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
    stopDrag.current = stop;
  };

  const all = [...links.values()];
  const rowSx = (on: boolean) => ({
    display: 'block',
    width: '100%',
    flexShrink: 0,
    textAlign: 'left',
    font: 'inherit',
    fontSize: 13,
    color: tokens.ink,
    background: on ? tokens.highlight : tokens.white,
    border: `1px solid ${on ? tokens.primary : tokens.line}`,
    borderRadius: `${tokens.radiusSm}px`,
    px: 1.25,
    py: 0.9,
    overflowWrap: 'anywhere',
    userSelect: 'none',
    '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: 1 },
  });
  const sourceProps = (from: string) => ({
    component: 'button' as const,
    type: 'button' as const,
    'aria-pressed': source === from,
    onClick: () => setSource((cur) => (cur === from ? null : from)),
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => startDrag(e, from),
  });

  return (
    <FormDialog
      title="Importar documentos a tasks"
      subtitle="Escolha a pasta e ligue cada documento ao site: arraste de um para o outro, ou clique no documento e depois na tarefa. Ele entra na primeira etapa do fluxo, e as próximas já recebem."
      onClose={onClose}
      onSubmit={() => {
        setProgress(0);
        setFailed({});
        send.mutate();
      }}
      busy={busy}
      busyLabel={`Enviando ${progress} de ${links.size}`}
      error={send.error}
      submitLabel={links.size ? `Enviar (${plural(links.size, 'ligação', 'ligações')})` : 'Enviar'}
      submitDisabled={!links.size}
      dismissible={!links.size}
      maxWidth={1080}
    >
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="Pasta com os documentos"
        {...{ webkitdirectory: '', directory: '' }}
        onChange={(e) => {
          if (e.target.files?.length) {
            setPicked(fromFileList(e.target.files));
            setLinks(new Map());
            setFailed({});
            setSource(null);
          }
          e.target.value = '';
        }}
      />
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <Button variant={picked ? 'outline' : 'cta'} startIcon={<FolderOpen size={16} />} onClick={() => input.current?.click()} disabled={busy}>
          {picked ? 'Escolher outra pasta' : 'Escolher pasta'}
        </Button>
        {picked && fields.length > 0 && (
          <Box sx={{ minWidth: 220 }}>
            <SelectInput
              label="Campo do anexo (vale para todos)"
              value={fieldId}
              onValueChange={setFieldId}
              options={[{ value: '', label: 'Outros' }, ...fields.map((f) => ({ value: f.id, label: f.name }))]}
              disabled={busy}
            />
          </Box>
        )}
      </Box>
      {picked && !docs.length && <Note tone="yellow">Esta pasta não tem nenhum documento.</Note>}
      {docs.length > 0 && cards.isPending && <LoadingBlock label="Carregando as tarefas" />}
      {docs.length > 0 && cards.isError && <ErrorBlock error={cards.error} onRetry={() => void cards.refetch()} />}
      {docs.length > 0 && cards.data && (
        <>
          <Box
            ref={area}
            sx={{
              position: 'relative',
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
              columnGap: { sm: 11 },
              rowGap: 2,
              cursor: drag ? 'grabbing' : undefined,
            }}
          >
            <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 1 }}>
              <Box sx={{ fontSize: 13, fontWeight: 700, color: tokens.label }}>{plural(docs.length, 'documento', 'documentos')}</Box>
              <Box ref={left} onScroll={onScroll} sx={PANE} role="group" aria-label="Documentos">
                {groups.map(([dir, items]) => (
                  <Box key={dir} sx={{ display: 'contents' }}>
                    {dir && (
                      <Box {...sourceProps(`dir:${dir}`)} title="Liga todos os documentos desta pasta" sx={{ ...rowSx(source === `dir:${dir}`), fontWeight: 700, cursor: 'grab' }}>
                        <FolderOpen size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} aria-hidden />
                        {dir} ({items.length})
                      </Box>
                    )}
                    {items.map((d) => {
                      const n = all.filter((l) => l.doc.id === d.id).length;
                      return d.problem ? (
                        <Box key={d.id} sx={{ ...rowSx(false), opacity: 0.6 }}>
                          {d.file.name}
                          <Box sx={{ fontSize: 12, color: tokens.danger }}>{d.problem}: não pode ser enviado</Box>
                        </Box>
                      ) : (
                        <Box
                          key={d.id}
                          data-doc={d.id}
                          {...sourceProps(d.id)}
                          sx={{ ...rowSx(source === d.id), ml: dir ? 1.5 : 0, width: dir ? 'calc(100% - 12px)' : '100%', cursor: 'grab' }}
                        >
                          <FileText size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} aria-hidden />
                          {d.file.name}
                          <Box component="span" sx={{ display: 'block', fontSize: 12, color: n ? tokens.primary : tokens.muted }}>
                            {formatBytes(d.file.size)}
                            {n > 0 && ` · ligado a ${plural(n, 'tarefa', 'tarefas')}`}
                          </Box>
                        </Box>
                      );
                    })}
                  </Box>
                ))}
              </Box>
            </Box>
            <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                <SelectInput
                  label="Tipo da tarefa"
                  value={step}
                  onValueChange={setStep}
                  options={[{ value: '', label: 'Todos' }, ...steps.map(([value, label]) => ({ value, label }))]}
                />
                <TextInput label="Buscar tarefa" value={search} onValueChange={setSearch} placeholder="Sigla, cidade…" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
              </Box>
              <Box sx={{ fontSize: 13, fontWeight: 700, color: tokens.label }}>
                {plural(found.length, 'site, na primeira etapa', 'sites, cada um na primeira etapa')}
                {filtered && ' (no filtro atual do quadro)'}
              </Box>
              <Box ref={right} onScroll={onScroll} sx={PANE} role="group" aria-label="Tarefas">
                {found.slice(0, TASKS_SHOWN).map((t) => {
                  const mine = all.filter((l) => l.task.id === t.id);
                  return (
                    <Box
                      key={t.id}
                      data-task={t.id}
                      sx={{ flexShrink: 0, borderRadius: `${tokens.radiusSm}px`, '&:hover > button': drag ? { borderColor: tokens.primary, background: tokens.highlight } : {} }}
                    >
                      <Box
                        component="button"
                        type="button"
                        disabled={busy}
                        aria-label={`${taskName(t)}${source ? ': ligar ao documento escolhido' : ''}`}
                        onClick={() => (source ? connect(source, t, true) : toast('Clique primeiro no documento.', 'warning'))}
                        sx={{ ...rowSx(mine.length > 0), cursor: source ? 'pointer' : 'default' }}
                      >
                        <strong>{taskName(t)}</strong>
                        {nextOf.get(t.id)!.length > 0 && (
                          <Box component="span" sx={{ display: 'block', fontSize: 12, color: tokens.label }}>
                            Vai também para {nextOf.get(t.id)!.join(', ')}
                          </Box>
                        )}
                        <Box component="span" sx={{ display: 'block', fontSize: 12, color: tokens.muted }}>
                          {[t.site.name ?? t.site.city, STATE_LABEL[t.state], t.partner?.name ?? 'Sem executor'].filter(Boolean).join(' · ')}
                        </Box>
                      </Box>
                      {mine.map((l) => {
                        const key = linkKey(l);
                        return (
                          <Box
                            key={key}
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 0.5,
                              pl: 1.25,
                              fontSize: 12,
                              color: failed[key] ? tokens.danger : tokens.label,
                              overflowWrap: 'anywhere',
                            }}
                          >
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                              {l.doc.file.name}
                              {failed[key] && `: ${failed[key]}`}
                            </Box>
                            <IconButton size="small" disabled={busy} aria-label={`Desligar ${l.doc.file.name} de ${taskName(t)}`} onClick={() => unlink(key)}>
                              <X size={13} />
                            </IconButton>
                          </Box>
                        );
                      })}
                    </Box>
                  );
                })}
                {found.length > TASKS_SHOWN && (
                  <Box sx={{ fontSize: 12, color: tokens.muted, p: 1 }}>
                    Mostrando {TASKS_SHOWN} de {found.length}. Use a busca para achar as outras.
                  </Box>
                )}
                {!found.length && <Box sx={{ fontSize: 13, color: tokens.muted, p: 1 }}>Nenhum site com tarefa aberta encontrado.</Box>}
              </Box>
            </Box>
            <Box
              component="svg"
              aria-hidden
              sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible', display: { xs: 'none', sm: 'block' } }}
            >
              {lines.map((l) => (
                <path key={l.key} d={l.d} fill="none" stroke={tokens.primary} strokeWidth={l.active ? 3 : 1.75} opacity={!source || l.active ? 0.9 : 0.35} strokeLinecap="round" />
              ))}
              {drag && <path d={curve(drag.x1, drag.y1, drag.x, drag.y)} fill="none" stroke={tokens.primary} strokeWidth={2.5} strokeDasharray="6 5" strokeLinecap="round" />}
            </Box>
          </Box>
          {Object.keys(failed).length > 0 && !busy && (
            <Note tone="red">{plural(Object.keys(failed).length, 'envio falhou', 'envios falharam')}. O motivo está na tarefa; clique em Enviar para tentar só esses de novo.</Note>
          )}
          <Note tone="info">
            O documento fica nos anexos da primeira etapa e aparece em todas as próximas etapas do site. O primeiro anexo de um site marca o pacote de entrada como pronto, e o
            prazo (SLA) começa a contar.
          </Note>
        </>
      )}
    </FormDialog>
  );
}
