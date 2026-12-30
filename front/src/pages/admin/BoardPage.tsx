import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Box, Button, InputAdornment, OutlinedInput } from '@mui/material';
import { CalendarClock, Check, FileText, FileUp, FolderUp, Lock, Search, Settings2, Trash2, UserPlus, X } from 'lucide-react';
import { memo, type ReactNode, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useArea } from '@/context/area';
import { activityKeys, useBoard, useSetColumn, useTransition } from '@/features/activities/queries';
import { MoveDialog } from '@/features/activities/MoveDialog';
import { OpenPendencyDialog, ResolvePendencyDialog } from '@/features/activities/PendencyDialogs';
import { TransitionDialog } from '@/features/activities/TransitionDialog';
import { ClientReportButton } from '@/features/email-signal/ClientReportDialog';
import { AssignedNote } from '@/features/email-signal/EmailSignalDialog';
import { ACTION_LABEL, type ActivityCard, NEEDS_REASON, type TransitionAction } from '@/features/activities/types';
import { AssignDialog } from '@/features/board/AssignDialog';
import { BulkDecisionDialog } from '@/features/board/BulkDecisionDialog';
import { BoardConfigDialog } from '@/features/board/BoardConfigDialog';
import { loadAllCards, type PlannedDate } from '@/features/board/dates';
import { exportBoard } from '@/features/board/export';
import { ColumnEntryDialog } from '@/features/board/ColumnEntryDialog';
import { ImportDatesDialog } from '@/features/board/ImportDatesDialog';
import { ImportDocumentsDialog } from '@/features/board/ImportDocumentsDialog';
import { type Decision, selectionKind, type SelectionKind } from '@/features/board/decide';
import { columnKeyOf, dropOn, missingFor } from '@/features/board/drop';
import { useBoardColumns } from '@/features/board/queries';
import type { BoardColumnView } from '@/features/board/types';
import { useLookups, useProject } from '@/features/projects/queries';
import { type ActivityState, OPEN_STATES, revisionLabel, STATE_LABEL, STATE_TONE } from '@/features/projects/types';
import { formatDay, formatInt, plural } from '@/lib/format';
import { api, errorMessage } from '@/shared/api/client';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { CheckLine, SelectInput } from '@/shared/ui/Fields';
import { PageHeading, Panel } from '@/shared/ui/Layout';
import { PersonAvatar } from '@/shared/ui/PersonAvatar';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { chipTones, noteTones, tokens } from '@/theme/tokens';

/** Cards rendered per column before "mostrar mais" (keeps big projects fluid). */
const COLUMN_PAGE = 60;
const FILTERS = ['projectDeliverableId', 'partnerId', 'search', 'overdue'] as const;

/** The column under the pointer, not the one the card covers most: neighbours are easy to mix up. Keyboard drags have no pointer. */
const underPointer: CollisionDetection = (args) => (args.pointerCoordinates ? pointerWithin(args) : rectIntersection(args));

const SMALL_CHIP = { fontSize: 10.5, py: '1px', px: '5px' };

/**
 * A task card in the Jira style: the summary on top (document and site), the flags under it, and a
 * footer with the document icon in the column's color, the site acronym as the key, the revision
 * after the first, the due date and the executor's avatar (initials).
 */
const CardBody = memo(function CardBody({ card, dragging = false }: { card: ActivityCard; dragging?: boolean }) {
  const place = card.site.name || (card.site.city ? `${card.site.city}/${card.site.uf}` : card.site.uf);
  const reworked = card.reworkSource && !['APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'].includes(card.state);
  const noPackage = card.state === 'TODO' && !card.packageReady;
  const parallel = card.state === 'IN_PROGRESS' && !card.deliveryReleased;
  const waitsClient = card.state === 'BLOCKED' && card.awaitsClient;
  const kind = card.site.kind?.toUpperCase();
  // Stopped by a pendency: the date shown is the one it will have if solved today.
  const due = card.pendency ? card.pendency.dueDateIfSolvedToday : card.dueDate;
  return (
    <Box
      sx={{
        background: tokens.white,
        border: `1px solid ${card.overdue ? noteTones.red.border : tokens.line}`,
        borderRadius: `${tokens.radiusSm}px`,
        px: 1.5,
        pt: 1.25,
        pb: 1,
        boxShadow: dragging ? `0 10px 24px ${tokens.shadow}` : `0 1px 1px ${tokens.shadow}`,
        cursor: 'grab',
        transition: 'background .12s',
        '&:hover': { background: tokens.soft },
      }}
    >
      <Box
        title={`${card.deliverable.name} · ${place}`}
        sx={{
          fontSize: 13.5,
          lineHeight: 1.4,
          color: tokens.ink,
          overflowWrap: 'anywhere',
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}
      >
        {card.deliverable.name} · {place}
      </Box>
      {card.pendency && (
        <Box
          title={card.pendency.title}
          sx={{
            mt: 0.75,
            fontSize: 12,
            color: tokens.danger,
            overflowWrap: 'anywhere',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {card.pendency.title}
        </Box>
      )}
      {(kind || card.site.coverage || reworked || noPackage || parallel || waitsClient) && (
        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mt: 0.75 }}>
          {kind && <StatusChip label={kind} tone={kind === 'SN' ? 'blue' : 'lime'} sx={SMALL_CHIP} />}
          {card.site.coverage && <StatusChip label={card.site.coverage} tone="neutral" sx={SMALL_CHIP} />}
          {reworked && <StatusChip label={card.reworkSource === 'CLIENT' ? 'Devolvido' : 'Reprovado'} tone="red" sx={SMALL_CHIP} />}
          {noPackage && <StatusChip label="Sem pacote" tone="yellow" sx={SMALL_CHIP} />}
          {parallel && <StatusChip label="Em paralelo" tone="neutral" sx={SMALL_CHIP} />}
          {waitsClient && <StatusChip label="Aguarda o cliente" tone="yellow" sx={SMALL_CHIP} />}
        </Box>
      )}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 1.25, minHeight: 24 }}>
        <Box sx={{ color: chipTones[STATE_TONE[card.state]].fg, display: 'flex', flexShrink: 0 }} aria-hidden>
          <FileText size={15} />
        </Box>
        <Box sx={{ fontSize: 12, fontWeight: 600, color: tokens.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{card.site.siteCode}</Box>
        {card.revision > 0 && <Box sx={{ fontSize: 11, fontWeight: 700, color: tokens.subtle, flexShrink: 0 }}>{revisionLabel(card.revision)}</Box>}
        {card.columnLocked && (
          <Box title="Só quem foi autorizado nesta coluna move a tarefa" aria-label="Travada nesta coluna" role="img" sx={{ color: tokens.subtle, display: 'flex', flexShrink: 0 }}>
            <Lock size={13} />
          </Box>
        )}
        <Box sx={{ flex: 1 }} />
        {due && (
          <Box
            title={card.pendency ? 'Prazo pausado: data se a pendência for resolvida hoje' : card.overdue ? 'Atrasado' : 'Prazo'}
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.4,
              flexShrink: 0,
              fontSize: 11.5,
              fontWeight: card.overdue ? 700 : 500,
              color: card.overdue ? tokens.danger : tokens.muted,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <CalendarClock size={13} aria-hidden />
            {formatDay(due)}
          </Box>
        )}
        <PersonAvatar name={card.partner?.name} />
      </Box>
    </Box>
  );
});

function DraggableCard({ card, onOpen }: { card: ActivityCard; onOpen: (c: ActivityCard) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: card.id, data: card });
  return (
    <Box
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      aria-label={`${card.site.siteCode}, ${card.deliverable.name}, ${STATE_LABEL[card.state]}. Enter abre; espaço pega para mover.`}
      onClick={() => onOpen(card)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen(card);
        else listeners?.onKeyDown?.(e);
      }}
      sx={{ opacity: isDragging ? 0.35 : 1, outline: 'none', '&:focus-visible > div': { outline: `2px solid ${tokens.primary}`, outlineOffset: 1 } }}
    >
      <CardBody card={card} />
    </Box>
  );
}

/** Read-only (PMO): the card only opens the task, unless a created column lets them move it. */
function OpenCard({ card, onOpen }: { card: ActivityCard; onOpen: (c: ActivityCard) => void }) {
  return (
    <Box
      role="button"
      tabIndex={0}
      aria-label={`${card.site.siteCode}, ${card.deliverable.name}, ${STATE_LABEL[card.state]}. Enter abre.`}
      onClick={() => onOpen(card)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(card);
        }
      }}
      sx={{ outline: 'none', '&:focus-visible > div': { outline: `2px solid ${tokens.primary}`, outlineOffset: 1 } }}
    >
      <CardBody card={card} />
    </Box>
  );
}

/**
 * Selection mode: a click picks the card for the selection bar instead of opening it. The first one
 * picked says what the selection is for (`kind`): cards for something else are not mixed in.
 */
function SelectableCard({ card, selected, kind, onToggle }: { card: ActivityCard; selected: boolean; kind: SelectionKind | null; onToggle: (c: ActivityCard) => void }) {
  const own = selectionKind(card);
  const selectable = selected || (own !== null && (kind === null || own === kind));
  return (
    <Box
      role="checkbox"
      aria-checked={selected}
      aria-disabled={!selectable}
      aria-label={`${card.site.siteCode}, ${card.deliverable.name}, ${card.partner?.name ?? 'sem executor'}`}
      tabIndex={selectable ? 0 : -1}
      onClick={() => selectable && onToggle(card)}
      onKeyDown={(e) => {
        if (selectable && (e.key === ' ' || e.key === 'Enter')) {
          e.preventDefault();
          onToggle(card);
        }
      }}
      sx={{
        position: 'relative',
        opacity: selectable ? 1 : 0.4,
        cursor: selectable ? 'pointer' : 'not-allowed',
        outline: 'none',
        borderRadius: `${tokens.radiusSm}px`,
        boxShadow: selected ? `0 0 0 2px ${tokens.primary}` : 'none',
        '& > div:last-of-type': { cursor: 'inherit' },
        '&:focus-visible': { boxShadow: `0 0 0 2px ${tokens.primary}` },
      }}
    >
      {selected && (
        <Box
          sx={{
            position: 'absolute',
            top: -6,
            right: -6,
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: tokens.primary,
            color: '#FFFFFF',
            display: 'grid',
            placeItems: 'center',
            zIndex: 1,
          }}
        >
          <Check size={12} strokeWidth={3} />
        </Box>
      )}
      <CardBody card={card} />
    </Box>
  );
}

function Column({
  column,
  cards,
  allowed,
  dragging,
  onOpen,
  selection,
  selecting,
  onToggle,
  readOnly,
  action,
}: {
  column: BoardColumnView;
  cards: ActivityCard[];
  allowed: boolean;
  dragging: boolean;
  onOpen: (c: ActivityCard) => void;
  /** Set while selecting cards. */
  selection: ReadonlyMap<string, ActivityCard> | null;
  /** What the selection is for (null: nothing picked yet). */
  selecting: SelectionKind | null;
  onToggle: (c: ActivityCard) => void;
  /** PMO: cards open the task; only those a created column lets them move are dragged. */
  readOnly: boolean;
  /** A tool on the column header (the daily report on "Enviado ao cliente"). */
  action?: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key, disabled: !allowed });
  const [shown, setShown] = useState(COLUMN_PAGE);
  return (
    <Box
      ref={setNodeRef}
      component="section"
      aria-label={`${column.title}: ${cards.length}`}
      sx={{
        width: 272,
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        background: isOver && allowed ? tokens.highlight : tokens.surfaceMuted,
        border: `1px ${dragging && allowed ? 'dashed' : 'solid'} ${dragging && allowed ? tokens.primary : tokens.line}`,
        opacity: dragging && !allowed ? 0.45 : 1,
        borderRadius: `${tokens.radius}px`,
        maxHeight: 'calc(100vh - 290px)',
        minHeight: 160,
        transition: 'background .12s, opacity .12s',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, px: 1.5, pt: 1.5, pb: 1 }}>
        <Box
          title={column.custom ? `Tarefas na etapa ${STATE_LABEL[column.baseState]}` : undefined}
          sx={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: tokens.muted, overflowWrap: 'anywhere' }}
        >
          {column.title}
        </Box>
        <Box sx={{ fontSize: 12, fontWeight: 600, color: tokens.subtle, fontVariantNumeric: 'tabular-nums' }}>{formatInt(cards.length)}</Box>
        {action && <Box sx={{ ml: 'auto', alignSelf: 'center' }}>{action}</Box>}
      </Box>
      <Box sx={{ overflowY: 'auto', px: 1, pb: 1, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {cards
          .slice(0, shown)
          .map((c) =>
            selection ? (
              <SelectableCard key={c.id} card={c} selected={selection.has(c.id)} kind={selecting} onToggle={onToggle} />
            ) : readOnly && !c.columnTargets.length ? (
              <OpenCard key={c.id} card={c} onOpen={onOpen} />
            ) : (
              <DraggableCard key={c.id} card={c} onOpen={onOpen} />
            ),
          )}
        {cards.length > shown && (
          <Button size="small" variant="link" onClick={() => setShown((n) => n + COLUMN_PAGE)}>
            Mostrar mais {formatInt(Math.min(COLUMN_PAGE, cards.length - shown))}
          </Button>
        )}
        {!cards.length && <Box sx={{ fontSize: 12, color: tokens.subtle, textAlign: 'center', py: 2 }}>Vazio</Box>}
      </Box>
    </Box>
  );
}

export default function BoardPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { base, canEdit } = useArea();
  const toast = useToast();
  const lookups = useLookups();
  const transition = useTransition();
  const projects = useMemo(() => (lookups.data?.projects ?? []).filter((p) => p.active), [lookups.data]);
  const projectId = params.get('projectId') ?? '';
  const project = useProject(projectId);
  const [search, setSearch] = useState(params.get('search') ?? '');
  const [dragged, setDragged] = useState<ActivityCard | null>(null);
  const [pending, setPending] = useState<{ card: ActivityCard; action: TransitionAction } | null>(null);
  // Admin moving a card in the executor's place (the executor forgot to).
  const [moving, setMoving] = useState<{ card: ActivityCard; to: ActivityState; column?: BoardColumnView } | null>(null);
  // Entering a created column that asks for something; opening and solving a pendency.
  const [entering, setEntering] = useState<{ card: ActivityCard; column: BoardColumnView } | null>(null);
  const [pendency, setPendency] = useState<{ card: ActivityCard; open: boolean } | null>(null);
  const [configuring, setConfiguring] = useState(false);
  const setColumn = useSetColumn();
  // Selected cards, to assign or to decide (kept when the filters change): null = not selecting.
  const [selection, setSelection] = useState<ReadonlyMap<string, ActivityCard> | null>(null);
  const first = selection?.values().next().value;
  const selecting = first ? selectionKind(first) : null;
  const [deciding, setDeciding] = useState<{ decision: Decision; cards: ActivityCard[] } | null>(null);
  const [assignTo, setAssignTo] = useState('');
  // Confirming the demand: offers new planned dates before the executor is told.
  const [demanding, setDemanding] = useState(false);
  const [importing, setImporting] = useState<'DATES' | 'DOCUMENTS' | null>(null);
  // The last assignment by selection: offers "Sinalizar via e-mail" to that executor.
  const [assigned, setAssigned] = useState<{ partnerId: string; name: string; activityIds: string[] } | null>(null);
  const qc = useQueryClient();
  const assign = useMutation({
    mutationFn: ({ partnerId, dates }: { partnerId: string | null; dates?: PlannedDate[] }) =>
      api.post<{ updated: number; skipped: number; datesUpdated: number }>('/activities/assign', {
        projectId,
        activityIds: [...(selection?.keys() ?? [])],
        partnerId,
        dates: dates?.length ? dates : undefined,
      }),
    onSuccess: (res, { partnerId }) => {
      const name = lookups.data?.partners?.find((p) => p.id === partnerId)?.name;
      const n = res.updated === 1 ? '1 tarefa' : `${formatInt(res.updated)} tarefas`;
      const done = [
        // Tasks that were already theirs only change the date.
        res.updated || !res.datesUpdated ? `${n} atribuída(s) a ${name ?? 'executor'}.` : '',
        res.datesUpdated ? `${plural(res.datesUpdated, 'data plan alterada', 'datas plan alteradas')}.` : '',
        res.skipped ? `${plural(res.skipped, 'já entregue ficou como estava', 'já entregues ficaram como estavam')}.` : '',
      ];
      toast(partnerId ? done.filter(Boolean).join(' ') : `Executor removido de ${n}.`);
      setDemanding(false);
      setAssigned(partnerId && (res.updated || res.datesUpdated) ? { partnerId, name: name ?? 'o executor', activityIds: [...(selection?.keys() ?? [])] } : null);
      setSelection(null);
      setAssignTo('');
      void qc.invalidateQueries({ queryKey: activityKeys.all });
      void qc.invalidateQueries({ queryKey: ['sites'] });
    },
    // While demanding, the dialog shows it.
    onError: (e, { partnerId }) => !partnerId && toast(errorMessage(e), 'error'),
  });
  // Logical delete of the selected tasks (admin): they leave the board and are not created again.
  const [confirmDelete, setConfirmDelete] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.post<{ deleted: number; skipped: number }>('/activities/delete', { projectId, activityIds: [...(selection?.keys() ?? [])] }),
    onSuccess: (res) => {
      const n = res.deleted === 1 ? '1 tarefa excluída' : `${formatInt(res.deleted)} tarefas excluídas`;
      const kept = res.skipped ? ` ${res.skipped === 1 ? '1 ficou' : `${formatInt(res.skipped)} ficaram`}: já está em pagamento ao executor.` : '';
      toast(`${n}.${kept}`, res.skipped ? 'warning' : 'success');
      setConfirmDelete(false);
      setSelection(null);
      void qc.invalidateQueries({ queryKey: activityKeys.all });
      void qc.invalidateQueries({ queryKey: ['sites'] });
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const toggle = (c: ActivityCard) =>
    setSelection((cur) => {
      const next = new Map(cur ?? []);
      if (next.has(c.id)) next.delete(c.id);
      else next.set(c.id, c);
      return next;
    });

  useEffect(() => {
    if (!projectId && projects.length) setParams({ projectId: projects[0].id }, { replace: true });
  }, [projectId, projects, setParams]);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('search') ?? '') !== search) setParam('search', search.trim());
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const query = useMemo(() => {
    const q: Record<string, string> = { projectId };
    for (const k of FILTERS) {
      const v = params.get(k);
      if (v) q[k] = v;
    }
    return q;
  }, [params, projectId]);
  const board = useBoard(query, Boolean(projectId));

  const layout = useBoardColumns(projectId);
  const columns = useMemo(() => layout.data?.columns ?? [], [layout.data]);

  const cardsOf = useMemo(() => {
    const map = new Map<string, ActivityCard[]>(columns.map((c) => [c.key, []]));
    const keys = new Set(map.keys());
    // Steps outside the site's flow (already done / not applicable) are not on the board.
    for (const c of board.data?.items ?? []) map.get(columnKeyOf(c, keys))?.push(c);
    return map;
  }, [board.data, columns]);

  const allowedTargets = useMemo(() => new Set(dragged ? columns.filter((c) => dropOn(dragged, c)).map((c) => c.key) : []), [dragged, columns]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const onDragStart = (e: DragStartEvent) => setDragged(e.active.data.current as ActivityCard);
  const onDragEnd = (e: DragEndEvent) => {
    const card = e.active.data.current as ActivityCard;
    setDragged(null);
    const column = columns.find((c) => c.key === e.over?.id);
    const drop = column && dropOn(card, column);
    if (!column || !drop) return;
    if (drop.kind === 'OPEN_PENDENCY' || drop.kind === 'RESOLVE_PENDENCY') {
      setPendency({ card, open: drop.kind === 'OPEN_PENDENCY' });
      return;
    }
    if (drop.kind === 'COLUMN') {
      if (drop.columnId && (column.fields.length || missingFor(column, card))) {
        setEntering({ card, column });
        return;
      }
      setColumn.mutate(
        { id: card.id, columnId: drop.columnId, expectedState: card.state },
        { onSuccess: () => toast(`${card.site.siteCode}: movida para "${column.title}".`), onError: (err) => toast(errorMessage(err), 'error') },
      );
      return;
    }
    // Forward moves by an admin: any later column, in the executor's place (one e-mail to the executor).
    if (drop.kind === 'MOVE') {
      setMoving({ card, to: drop.to, column: drop.columnId ? column : undefined });
      return;
    }
    const { action } = drop;
    if (action === 'DELIVER' && !card.hasSubmission) {
      toast('Para entregar, envie o arquivo da revisão atual na página da atividade.', 'warning');
      return;
    }
    if (NEEDS_REASON.includes(action)) {
      setPending({ card, action });
      return;
    }
    transition.mutate(
      { id: card.id, action, expectedState: card.state },
      {
        onSuccess: () => toast(`${card.site.siteCode}: ${ACTION_LABEL[action].toLowerCase()} — feito.`),
        onError: (err) => toast(errorMessage(err), 'error'),
      },
    );
  };

  /** Decides the selection as the board shows it now: what someone moved on meanwhile leaves it. */
  const decide = (decision: Decision) => {
    // One hidden by the filters goes as it was when selected (the API checks it again).
    const now = [...(selection?.values() ?? [])].map((c) => board.data?.items.find((i) => i.id === c.id) ?? c);
    const cards = now.filter((c) => selectionKind(c) === 'DECIDE');
    const gone = now.filter((c) => selectionKind(c) !== 'DECIDE');
    if (gone.length) {
      toast(`Já não aguarda(m) aprovação e saiu(ram) da seleção: ${gone.map((c) => `${c.site.siteCode} (${STATE_LABEL[c.state]})`).join(', ')}.`, 'warning');
      setSelection(cards.length ? new Map(cards.map((c) => [c.id, c])) : null);
    }
    if (cards.length) setDeciding({ decision, cards });
  };
  const checklistOf = (c: ActivityCard) => project.data?.checklist.filter((i) => i.active && i.deliverableTypeId === c.deliverable.typeId) ?? [];

  const open = (c: ActivityCard) => navigate(`${base}/atividades/${c.id}`);
  const onExport = async () => {
    // Past the board's limit, the sheet still has every task of the filters.
    const list = board.data?.truncated ? await loadAllCards(query, stepIds) : board.data;
    const keys = new Set(columns.map((c) => c.key));
    const partnerId = params.get('partnerId');
    const projectName = project.data?.name ?? projects.find((p) => p.id === projectId)?.name ?? 'projeto';
    return exportBoard({
      cards: list?.items ?? [],
      columns,
      columnOf: (c) => columnKeyOf(c, keys),
      projectName,
      filters: [
        ['Documento', pipeline.find((p) => p.id === params.get('projectDeliverableId'))?.name ?? ''],
        ['Executor', partnerId === 'none' ? 'Sem executor' : (lookups.data?.partners?.find((p) => p.id === partnerId)?.name ?? '')],
        ['Busca', params.get('search') ?? ''],
        ['Só atrasados', params.get('overdue') === 'true' ? 'Sim' : ''],
      ],
      truncated: list?.truncated ? { limit: list.limit } : null,
    });
  };
  const unassignedOpen = (board.data?.items ?? []).filter((c) => !c.partner && OPEN_STATES.includes(c.state));
  const activeFilters = FILTERS.some((k) => params.get(k));
  const pipeline = project.data?.pipeline ?? [];
  const stepIds = useMemo(() => (project.data?.pipeline ?? []).map((p) => p.id), [project.data]);
  const categories = project.data?.rejectionCategories.filter((c) => c.active).map((c) => ({ id: c.id, name: c.label })) ?? [];

  return (
    <>
      <PageHeading
        title="Quadro"
        subtitle="Arraste o cartão para a próxima etapa, para On hold o que não é para fazer agora, ou para Pendência o que parou por um problema. Só as colunas permitidas para aquele cartão aceitam o movimento."
      />
      <Panel sx={{ mb: 2, p: 2 }} tour="board-filters">
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: '1.3fr 1fr 1fr 1.2fr auto' }, gap: 1.5, alignItems: 'end' }}>
          <SelectInput
            label="Projeto"
            value={projectId}
            onValueChange={(v) => {
              setSelection(null);
              setParams({ projectId: v }, { replace: true });
            }}
            options={projects.map((p) => ({ value: p.id, label: p.name }))}
            placeholder="Escolha"
          />
          <SelectInput
            label="Documento"
            value={params.get('projectDeliverableId') ?? ''}
            onValueChange={(v) => setParam('projectDeliverableId', v)}
            options={[{ value: '', label: 'Todos' }, ...pipeline.map((p) => ({ value: p.id, label: p.name }))]}
          />
          <SelectInput
            label="Executor"
            value={params.get('partnerId') ?? ''}
            onValueChange={(v) => setParam('partnerId', v)}
            options={[{ value: '', label: 'Todos' }, { value: 'none', label: 'Sem executor' }, ...(lookups.data?.partners ?? []).map((p) => ({ value: p.id, label: p.name }))]}
          />
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
            <Box component="label" htmlFor="board-search" sx={{ fontSize: 13, fontWeight: 600, color: tokens.label }}>
              Buscar (vários: separe por ;)
            </Box>
            <OutlinedInput
              id="board-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Código, nome ou cidade"
              startAdornment={
                <InputAdornment position="start">
                  <Search size={16} />
                </InputAdornment>
              }
            />
          </Box>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', pb: 0.5, flexWrap: 'wrap' }}>
            <CheckLine checked={params.get('overdue') === 'true'} onChange={(v) => setParam('overdue', v ? 'true' : '')}>
              Só atrasados
            </CheckLine>
            {activeFilters && (
              <Button
                size="small"
                variant="link"
                startIcon={<X size={14} />}
                onClick={() => {
                  setSearch('');
                  setParams({ projectId }, { replace: true });
                }}
              >
                Limpar
              </Button>
            )}
          </Box>
        </Box>
      </Panel>

      {!projectId ? (
        lookups.isPending ? (
          <LoadingBlock />
        ) : (
          <EmptyState title="Nenhum projeto ativo." />
        )
      ) : board.isPending || layout.isPending ? (
        <LoadingBlock />
      ) : board.isError ? (
        <ErrorBlock error={board.error} onRetry={() => board.refetch()} />
      ) : layout.isError ? (
        <ErrorBlock error={layout.error} onRetry={() => layout.refetch()} />
      ) : (
        <>
          {assigned && !selection && (
            <AssignedNote name={assigned.name} target={{ partnerId: assigned.partnerId, activityIds: assigned.activityIds }} onDismiss={() => setAssigned(null)} />
          )}
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', mb: 1.5, minHeight: 40 }}>
            {selection ? (
              <Panel sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap', px: 1.5, py: 1, width: '100%' }}>
                <Box sx={{ fontWeight: 700, color: tokens.ink, fontSize: 13.5, fontVariantNumeric: 'tabular-nums' }}>
                  {selection.size === 1 ? '1 tarefa selecionada' : `${formatInt(selection.size)} tarefas selecionadas`}
                </Box>
                {selecting !== 'DECIDE' && unassignedOpen.length > 0 && (
                  <Button size="small" variant="link" onClick={() => setSelection(new Map(unassignedOpen.map((c) => [c.id, c])))}>
                    Selecionar as {formatInt(unassignedOpen.length)} sem executor
                  </Button>
                )}
                {!selecting && (
                  <Box sx={{ fontSize: 13, color: tokens.muted }}>
                    Marque tarefas abertas para atribuir, ou entregues, em revisão e enviadas ao cliente para aprovar ou reprovar.
                  </Box>
                )}
                <Box sx={{ flex: 1 }} />
                {selecting === 'DECIDE' && (
                  <>
                    <Button variant="cta" startIcon={<Check size={15} />} disabled={!project.data} onClick={() => decide('APPROVE')}>
                      Aprovar
                    </Button>
                    <Button variant="danger" startIcon={<X size={15} />} disabled={!project.data} onClick={() => decide('REJECT')}>
                      Reprovar
                    </Button>
                  </>
                )}
                {selecting === 'ASSIGN' && (
                  <>
                    <Box sx={{ minWidth: 220 }}>
                      <SelectInput
                        label="Atribuir a"
                        value={assignTo}
                        onValueChange={setAssignTo}
                        placeholder="Escolha o executor"
                        options={(lookups.data?.partners ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: p.name }))}
                      />
                    </Box>
                    <Button
                      variant="cta"
                      disabled={!selection.size || !assignTo || assign.isPending || remove.isPending}
                      onClick={() => {
                        assign.reset();
                        setDemanding(true);
                      }}
                    >
                      Atribuir
                    </Button>
                    <Button variant="outline" disabled={!selection.size || assign.isPending || remove.isPending} onClick={() => assign.mutate({ partnerId: null })}>
                      Remover executor
                    </Button>
                    <Button
                      variant="danger"
                      startIcon={<Trash2 size={15} />}
                      disabled={!selection.size || assign.isPending || remove.isPending}
                      onClick={() => setConfirmDelete(true)}
                    >
                      Excluir
                    </Button>
                  </>
                )}
                <Button variant="link" onClick={() => setSelection(null)}>
                  Cancelar
                </Button>
              </Panel>
            ) : (
              <>
                {canEdit && (
                  <Button size="small" variant="outline" startIcon={<UserPlus size={15} />} onClick={() => setSelection(new Map())} data-tour="board-select">
                    Selecionar tarefas
                  </Button>
                )}
                {layout.data.canConfigure && (
                  <Button size="small" variant="outline" startIcon={<Settings2 size={15} />} onClick={() => setConfiguring(true)}>
                    Configurar quadro
                  </Button>
                )}
                <ExportButton disabled={!board.data.items.length} onExport={onExport} />
                {canEdit && (
                  <>
                    <Button size="small" variant="outline" startIcon={<FileUp size={15} />} disabled={!project.data} onClick={() => setImporting('DATES')}>
                      Importar Excel
                    </Button>
                    <Button size="small" variant="outline" startIcon={<FolderUp size={15} />} disabled={!project.data} onClick={() => setImporting('DOCUMENTS')}>
                      Importar documentos a tasks
                    </Button>
                  </>
                )}
                {(board.data.unassigned ?? 0) > 0 && params.get('partnerId') !== 'none' && (
                  <Button size="small" variant="link" onClick={() => setParam('partnerId', 'none')}>
                    {board.data.unassigned === 1 ? '1 tarefa aberta sem executor' : `${formatInt(board.data.unassigned ?? 0)} tarefas abertas sem executor`}
                  </Button>
                )}
              </>
            )}
          </Box>
          {board.data.truncated && (
            <Note tone="yellow" sx={{ mb: 1.5 }}>
              Mostrando os primeiros {formatInt(board.data.limit)} cartões (por prazo). Use os filtros para ver o restante.
            </Note>
          )}
          <DndContext sensors={sensors} collisionDetection={underPointer} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragged(null)}>
            <Box
              sx={{ display: 'flex', gap: 1.25, overflowX: 'auto', pb: 1.5, alignItems: 'flex-start' }}
              aria-busy={transition.isPending || setColumn.isPending}
              data-tour="board-columns"
            >
              {columns.map((c) => (
                <Column
                  key={c.key}
                  column={c}
                  cards={cardsOf.get(c.key) ?? []}
                  allowed={allowedTargets.has(c.key)}
                  dragging={dragged !== null}
                  onOpen={open}
                  selection={selection}
                  selecting={selecting}
                  onToggle={toggle}
                  readOnly={!canEdit}
                  action={canEdit && c.key === 'SENT_TO_CLIENT' ? <ClientReportButton projectId={projectId} /> : undefined}
                />
              ))}
            </Box>
            <DragOverlay dropAnimation={null}>{dragged ? <CardBody card={dragged} dragging /> : null}</DragOverlay>
          </DndContext>
        </>
      )}

      <ConfirmDialog
        open={confirmDelete && !!selection?.size}
        danger
        title={selection?.size === 1 ? 'Excluir 1 tarefa?' : `Excluir ${formatInt(selection?.size ?? 0)} tarefas?`}
        confirmLabel="Excluir"
        confirmIcon={<Trash2 size={15} />}
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setConfirmDelete(false)}
      >
        A tarefa sai do quadro, do site e dos relatórios, e não é criada de novo. Arquivos e histórico ficam guardados. O executor é avisado, e o que ele já entregou nela deixa de
        contar para pagamento. Tarefas que já entraram num pagamento ao executor não são excluídas.
      </ConfirmDialog>

      {demanding && selection && assignTo && (
        <AssignDialog
          partnerName={lookups.data?.partners?.find((p) => p.id === assignTo)?.name ?? 'o executor'}
          cards={[...selection.values()].map((c) => board.data?.items.find((i) => i.id === c.id) ?? c)}
          busy={assign.isPending}
          error={assign.error}
          onConfirm={(dates) => assign.mutate({ partnerId: assignTo, dates })}
          onClose={() => setDemanding(false)}
        />
      )}
      {importing === 'DATES' && <ImportDatesDialog projectId={projectId} stepIds={stepIds} onClose={() => setImporting(null)} />}
      {importing === 'DOCUMENTS' && (
        <ImportDocumentsDialog
          projectId={projectId}
          stepIds={stepIds}
          query={query}
          fields={project.data?.attachmentFields.filter((f) => f.active).map((f) => ({ id: f.id, name: f.label })) ?? []}
          filtered={activeFilters}
          onClose={() => setImporting(null)}
        />
      )}

      {moving && <MoveDialog card={moving.card} to={moving.to} column={moving.column} onClose={() => setMoving(null)} />}
      {entering && (
        <ColumnEntryDialog
          card={entering.card}
          column={{ id: entering.column.key, title: entering.column.title, fields: entering.column.fields }}
          missing={missingFor(entering.column, entering.card)}
          onClose={() => setEntering(null)}
        />
      )}
      {pendency?.open && <OpenPendencyDialog card={pendency.card} onClose={() => setPendency(null)} />}
      {pendency && !pendency.open && <ResolvePendencyDialog card={pendency.card} onClose={() => setPendency(null)} />}
      {configuring && project.data && (
        <BoardConfigDialog
          project={{ id: projectId, name: project.data.name }}
          projects={projects.map((p) => ({ id: p.id, name: p.name }))}
          onClose={() => setConfiguring(false)}
        />
      )}

      {deciding && (
        <BulkDecisionDialog
          trigger={project.data?.dependencyTrigger}
          decision={deciding.decision}
          cards={deciding.cards}
          categories={categories}
          checklistOf={checklistOf}
          onDone={(ids) =>
            setSelection((cur) => {
              const rest = new Map([...(cur ?? [])].filter(([id]) => !ids.includes(id)));
              return rest.size ? rest : null;
            })
          }
          onClose={() => setDeciding(null)}
        />
      )}

      {pending && (
        <TransitionDialog activity={pending.card} action={pending.action} categories={categories} checklist={checklistOf(pending.card)} onClose={() => setPending(null)} />
      )}
    </>
  );
}
