import { Box, Button, ButtonBase, CircularProgress, GlobalStyles } from '@mui/material';
import { ChevronRight, Download, Info } from 'lucide-react';
import { useId, useState } from 'react';

import { DeliveryNoteField } from '@/features/activities/DeliveryNoteField';
import type { ActivityDetail } from '@/features/activities/types';
import { OPEN_STATES } from '@/features/projects/types';
import { formatDateTime } from '@/lib/format';
import { ApiError, errorMessage } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { TextArea } from '@/shared/ui/Fields';
import { Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { ErrorBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { palettes, type Tone, tokens } from '@/theme/tokens';

import { aiReviewHeadline, findingNumber, groupFindings, matchesSeverity, type SeverityFilter, severityCounts, STATUS_LABEL } from './format';
import { useAiReview, useAiReviewAction } from './queries';
import type { AiFindingSeverity, AiFindingView, AiReviewStatus, AiReviewView } from './types';

const STATUS_TONE: Record<AiReviewStatus, Tone> = { QUEUED: 'blue', PROCESSING: 'blue', DONE: 'green', FAILED: 'red', WAIVED: 'neutral' };

const MONO = "ui-monospace, 'Cascadia Mono', SFMono-Regular, Menlo, Consolas, monospace";

/**
 * Severity marks. Colour lives only here (dots and summary markers): IMPORTANT is a filled dot in a
 * toned-down danger; RECOMMENDED is a hollow ring, so the two differ by shape and not only by colour.
 */
const SEVERITY: Record<AiFindingSeverity, { label: string; color: string; filled: boolean }> = {
  IMPORTANT: { label: 'Importante', color: `color-mix(in srgb, ${tokens.danger} 82%, ${tokens.muted})`, filled: true },
  RECOMMENDED: { label: 'Recomendada', color: tokens.muted, filled: false },
};

/** The fix is what the eye should land on: medium weight, ink pulled towards the brand cobalt. */
const FIX_COLOR = `color-mix(in srgb, ${tokens.primary} 40%,${tokens.ink})`;

/** Read by screen readers, not shown (keeps "Como corrigir:" for them, the arrow does it visually). */
const SR_ONLY = { position: 'absolute', width: '1px', height: '1px', p: 0, m: '-1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 } as const;

/** Paper is white: the printed sheet always uses the light palette, even from the dark theme. */
const PRINT_LIGHT = Object.fromEntries(Object.entries(palettes.light).map(([k, v]) => [`--rl-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, v]));

function SeverityDot({ severity, decorative = false }: { severity: AiFindingSeverity; decorative?: boolean }) {
  const s = SEVERITY[severity];
  return (
    <Box
      component="span"
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : s.label}
      aria-hidden={decorative || undefined}
      title={decorative ? undefined : s.label}
      sx={{
        display: 'inline-block',
        flexShrink: 0,
        width: 8,
        height: 8,
        borderRadius: '50%',
        boxSizing: 'border-box',
        border: `1.5px solid ${s.color}`,
        background: s.filled ? s.color : 'transparent',
        printColorAdjust: 'exact',
        WebkitPrintColorAdjust: 'exact',
      }}
    />
  );
}

function SeverityCount({ severity, n, one, many }: { severity: AiFindingSeverity; n: number; one: string; many: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: 13, lineHeight: 1.4, color: tokens.muted }}>
      <SeverityDot severity={severity} decorative />
      <span>
        <Box component="strong" sx={{ color: tokens.ink, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
          {n}
        </Box>{' '}
        {n === 1 ? one : many}
      </span>
    </Box>
  );
}

/** One line of the sheet: number + severity dot | problem, fix, location, premise on demand. */
function FindingRow({ f, n, hidden }: { f: AiFindingView; n: number; hidden: boolean }) {
  const [premiseOpen, setPremiseOpen] = useState(false);
  const premiseId = useId();
  return (
    <Box
      component="li"
      className={hidden ? 'ai-sheet-hidden' : undefined}
      sx={{
        display: 'grid',
        gridTemplateColumns: '44px minmax(0,1fr)',
        columnGap: 1,
        px: 2,
        py: 1.75,
        borderTop: `1px solid ${tokens.lineSoft}`,
        breakInside: 'avoid',
        transition: 'background-color .12s',
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '7px', height: 22 }}>
        <Box component="span" sx={{ fontFamily: MONO, fontSize: 12, color: tokens.muted, fontVariantNumeric: 'tabular-nums' }}>
          {findingNumber(n)}
        </Box>
        <SeverityDot severity={f.severity} />
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ fontSize: 14, lineHeight: 1.55, color: tokens.ink }}>{f.problem}</Box>
        <Box sx={{ display: 'flex', gap: 0.75, mt: 0.5, fontSize: 14, lineHeight: 1.55, fontWeight: 500, color: FIX_COLOR }}>
          <Box component="span" aria-hidden sx={{ flexShrink: 0, opacity: 0.75 }}>
            ↳
          </Box>
          <Box component="span" sx={{ minWidth: 0 }}>
            <Box component="span" sx={SR_ONLY}>
              Como corrigir:{' '}
            </Box>
            {f.suggestion}
          </Box>
        </Box>
        {(f.location || f.premise) && (
          <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.5, mt: 0.875 }}>
            {f.location && (
              <Box component="span" sx={{ fontFamily: MONO, fontSize: 11.5, lineHeight: 1.5, color: tokens.muted, overflowWrap: 'anywhere' }}>
                {f.location}
              </Box>
            )}
            {f.premise && (
              <ButtonBase
                className="ai-no-print"
                aria-expanded={premiseOpen}
                aria-controls={premiseId}
                onClick={() => setPremiseOpen((o) => !o)}
                sx={{
                  gap: 0.25,
                  px: 0.5,
                  mx: -0.5,
                  borderRadius: '4px',
                  fontSize: 12,
                  fontWeight: 600,
                  lineHeight: 1.5,
                  color: tokens.muted,
                  '&:hover': { color: tokens.ink },
                  '& svg': { transition: 'transform .15s', transform: premiseOpen ? 'rotate(90deg)' : 'none' },
                }}
              >
                <ChevronRight size={13} strokeWidth={2.25} aria-hidden />
                Premissa
              </ButtonBase>
            )}
          </Box>
        )}
        {f.premise && (
          <Box
            id={premiseId}
            className={premiseOpen ? undefined : 'ai-sheet-hidden'}
            sx={{ mt: 1, pl: 1.5, borderLeft: `2px solid ${tokens.line}`, fontSize: 13, lineHeight: 1.6, fontStyle: 'italic', color: tokens.muted }}
          >
            <Box className="ai-print-only" sx={{ display: 'none', fontStyle: 'normal', fontSize: 11, fontWeight: 600 }}>
              Premissa
            </Box>
            {f.premise}
          </Box>
        )}
      </Box>
    </Box>
  );
}

function Findings({ view, title }: { view: AiReviewView; title: string }) {
  const findings = view.findings ?? [];
  const [filter, setFilter] = useState<SeverityFilter>('ALL');
  const counts = severityCounts(findings);
  // Running number over the whole sheet (scope first), kept when filtering so it matches the PDF.
  let next = 1;
  const groups = groupFindings(findings).map((g) => ({ section: g.section, rows: g.items.map((f) => ({ f, n: next++ })) }));
  const segments = (
    [
      { key: 'ALL', label: 'Todas', n: counts.total },
      { key: 'IMPORTANT', label: 'Importantes', n: counts.important },
      { key: 'RECOMMENDED', label: 'Recomendadas', n: counts.recommended },
    ] as const
  ).filter((s) => s.n > 0);

  return (
    <>
      <GlobalStyles
        styles={{
          // Filtered-out rows and closed premises leave the screen only: the printed sheet is always complete.
          '@media screen': { '#ai-review-print .ai-sheet-hidden': { display: 'none !important' } },
          '@media print': {
            'body *': { visibility: 'hidden' },
            '#ai-review-print, #ai-review-print *': { visibility: 'visible' },
            '#ai-review-print': { position: 'absolute', left: 0, top: 0, width: '100%', ...PRINT_LIGHT },
            '#ai-review-print .ai-print-only': { display: 'block !important' },
            '#ai-review-print .ai-no-print': { display: 'none !important' },
          },
        }}
      />
      <Box id="ai-review-print" sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box className="ai-print-only" sx={{ display: 'none', fontSize: 12, color: tokens.muted }}>
          {title}
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          {counts.total > 0 ? (
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 2.75, rowGap: 1.5 }}>
              <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                <Box
                  component="span"
                  sx={{
                    fontFamily: tokens.fontDisplay,
                    fontSize: 44,
                    fontWeight: 800,
                    lineHeight: 0.9,
                    letterSpacing: '-0.045em',
                    fontVariantNumeric: 'tabular-nums',
                    color: tokens.ink,
                  }}
                >
                  {counts.total}
                </Box>
                <Box component="span" sx={{ fontSize: 13, color: tokens.muted }}>
                  {counts.total === 1 ? 'sugestão' : 'sugestões'}
                </Box>
              </Box>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, pl: 2.75, borderLeft: `1px solid ${tokens.line}` }}>
                {counts.important > 0 && <SeverityCount severity="IMPORTANT" n={counts.important} one="importante" many="importantes" />}
                {counts.recommended > 0 && <SeverityCount severity="RECOMMENDED" n={counts.recommended} one="recomendada" many="recomendadas" />}
              </Box>
            </Box>
          ) : (
            <Box sx={{ fontFamily: tokens.fontDisplay, fontSize: 15, fontWeight: 700, letterSpacing: '-0.01em', color: tokens.ink }}>{aiReviewHeadline(view)}</Box>
          )}
          {view.scopePartial && (
            <Box role="note" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: 12.5, lineHeight: 1.5, color: tokens.muted, '& svg': { flexShrink: 0 } }}>
              <Info size={14} aria-hidden />
              Escopo da tarefa não detalhado no Rollup: conferência de escopo parcial.
            </Box>
          )}
        </Box>
        {counts.total > 0 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Box className="ai-no-print" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
              {segments.length > 2 && (
                <Box
                  role="group"
                  aria-label="Filtrar sugestões"
                  sx={{ display: 'inline-flex', gap: '2px', p: '3px', background: tokens.soft, border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radiusSm}px` }}
                >
                  {segments.map((s) => {
                    const active = filter === s.key;
                    return (
                      <ButtonBase
                        key={s.key}
                        aria-pressed={active}
                        onClick={() => setFilter(s.key)}
                        sx={{
                          height: 26,
                          px: 1.25,
                          gap: 0.75,
                          borderRadius: '4px',
                          fontSize: 12.5,
                          fontWeight: 600,
                          color: active ? tokens.ink : tokens.muted,
                          background: active ? tokens.white : 'transparent',
                          boxShadow: active ? `inset 0 0 0 1px ${tokens.line}` : 'none',
                          '&:hover': { color: tokens.ink },
                        }}
                      >
                        {s.label}
                        <Box component="span" sx={{ fontWeight: 500, fontVariantNumeric: 'tabular-nums', color: active ? tokens.muted : tokens.subtle }}>
                          {s.n}
                        </Box>
                      </ButtonBase>
                    );
                  })}
                </Box>
              )}
              <Button variant="outline" size="small" startIcon={<Download size={15} />} onClick={() => window.print()} sx={{ ml: 'auto' }}>
                Baixar sugestões em PDF
              </Button>
            </Box>
            <Box sx={{ border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radius}px`, overflow: 'hidden', background: tokens.white }}>
              {groups.map((g) => {
                const shown = g.rows.filter((r) => matchesSeverity(r.f, filter)).length;
                return (
                  <Box component="section" key={g.section} aria-label={g.section} className={shown ? undefined : 'ai-sheet-hidden'}>
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 2,
                        px: 2,
                        py: 1,
                        // Each header draws its top rule; the first one slides under the frame's edge.
                        mt: '-1px',
                        borderTop: `1px solid ${tokens.line}`,
                        background: tokens.soft,
                        breakAfter: 'avoid',
                        printColorAdjust: 'exact',
                        WebkitPrintColorAdjust: 'exact',
                      }}
                    >
                      <Box
                        component="h3"
                        sx={{
                          m: 0,
                          fontFamily: tokens.fontDisplay,
                          fontSize: 11,
                          fontWeight: 700,
                          lineHeight: 1.5,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                          color: tokens.tableHead,
                        }}
                      >
                        {g.section}
                      </Box>
                      <Box component="span" sx={{ fontSize: 11.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: tokens.subtle }}>
                        <span className="ai-no-print">{shown}</span>
                        <Box component="span" className="ai-print-only" sx={{ display: 'none' }}>
                          {g.rows.length}
                        </Box>
                      </Box>
                    </Box>
                    <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                      {g.rows.map((r) => (
                        <FindingRow key={r.n} f={r.f} n={r.n} hidden={!matchesSeverity(r.f, filter)} />
                      ))}
                    </Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
        )}
      </Box>
    </>
  );
}

function WaiveDialog({ onConfirm, onClose, busy, error }: { onConfirm: (reason: string) => void; onClose: () => void; busy: boolean; error: unknown }) {
  const [reason, setReason] = useState('');
  return (
    <ConfirmDialog
      open
      title="Liberar sem pré-revisão"
      confirmLabel="Liberar entrega"
      busy={busy}
      error={error}
      confirmDisabled={reason.trim().length < 3}
      onConfirm={() => onConfirm(reason.trim())}
      onClose={onClose}
    >
      <Box>A entrega deixa de exigir a pré-revisão da IA e a chance deste documento é encerrada. O motivo fica registrado.</Box>
      <TextArea label="Motivo" value={reason} onValueChange={setReason} inputProps={{ maxLength: 500 }} />
    </ConfirmDialog>
  );
}

/**
 * AI pre-review block of the task. Executor: asks (once), follows and reads the suggestions.
 * Admin: status only, with retry/waiver. PMO: the status badge only.
 */
export function AiReviewPanel({ activity, isOwnTask, canEdit }: { activity: ActivityDetail; isOwnTask: boolean; canEdit: boolean }) {
  const toast = useToast();
  const gate = activity.aiReview;
  // The PMO only gets the badge, which the task already carries.
  const detailed = isOwnTask || canEdit;
  const query = useAiReview(activity.id, detailed);
  const actions = useAiReviewAction(activity.id);
  const [dialog, setDialog] = useState<'request' | 'waive' | null>(null);
  const [note, setNote] = useState(gate.deliveryNote ?? '');
  const title = `${activity.site.siteCode} · ${activity.deliverable.name} — Pré-revisão da IA`;

  if (!detailed) {
    if (!gate.status) return null;
    return (
      <Panel>
        <PanelHead title="Pré-revisão da IA" actions={<StatusChip label={STATUS_LABEL[gate.status]} tone={STATUS_TONE[gate.status]} />} />
      </Panel>
    );
  }
  if (query.isPending) return null;
  if (query.isError) return <ErrorBlock error={query.error} onRetry={() => query.refetch()} />;
  const v = query.data;
  if (!v.required && !v.status) return null;
  const status = v.status;
  const busy = actions.request.isPending || actions.retry.isPending || actions.waive.isPending;
  // `v.required` is computed by the API from the first delivery (first_delivered_at), the same rule the gate uses.
  const open = v.required && OPEN_STATES.includes(activity.state);
  const fileUnreadable = status === 'FAILED' && v.errorCode === 'FILE_UNREADABLE';
  // After a recall the analysed file was swapped: the same review is asked again.
  const stale = status === 'DONE' && !!v.stale;
  const done = (message: string, toastErrors = false) => ({
    onSuccess: () => {
      toast(message);
      setDialog(null);
    },
    // Request and waiver errors stay inside their dialog; the retry has none.
    onError: (e: unknown) => {
      if (toastErrors) toast(errorMessage(e), 'error');
    },
  });

  const requestButton = (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
      <Button variant="cta" disabled={busy || !v.eligibleFileName || !open} onClick={() => setDialog('request')}>
        {fileUnreadable || stale ? 'Pedir de novo' : 'Pedir pré-revisão da IA'}
      </Button>
      {v.eligibleFileName ? (
        <Box sx={{ fontSize: 13, color: tokens.muted }}>Arquivo: {v.eligibleFileName}</Box>
      ) : (
        <Box sx={{ fontSize: 13, color: tokens.muted }}>Envie o arquivo da revisão atual para poder pedir a pré-revisão.</Box>
      )}
      {!open && <Box sx={{ fontSize: 13, color: tokens.muted }}>A pré-revisão só pode ser pedida enquanto a tarefa não foi entregue.</Box>}
    </Box>
  );
  const waiveButton = (
    <Button variant="outline" disabled={busy} onClick={() => setDialog('waive')}>
      Liberar sem pré-revisão
    </Button>
  );

  let body: React.ReactNode = null;
  if (!status) {
    body = canEdit ? (
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
        {requestButton}
        {waiveButton}
      </Box>
    ) : (
      requestButton
    );
  } else if (status === 'QUEUED' || status === 'PROCESSING') {
    body = (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, fontSize: 14, color: tokens.ink }}>
        <CircularProgress size={16} />
        {canEdit && !isOwnTask ? 'Análise em andamento.' : 'Analisando seu documento… pode fechar esta tela, avisamos quando terminar.'}
      </Box>
    );
  } else if (stale) {
    body = (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Note tone="yellow">
          {canEdit && !isOwnTask
            ? 'O executor resgatou a entrega e trocou o arquivo analisado pela IA: a entrega pede a pré-revisão de novo.'
            : 'Você trocou o arquivo analisado pela IA depois de resgatar a entrega. Peça a pré-revisão de novo para o arquivo atual antes de entregar.'}
        </Note>
        {canEdit ? (
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
            {requestButton}
            {waiveButton}
          </Box>
        ) : (
          requestButton
        )}
      </Box>
    );
  } else if (status === 'DONE') {
    body =
      canEdit && !isOwnTask ? (
        <Box sx={{ fontSize: 14, color: tokens.muted }}>Análise concluída. As sugestões são vistas só pelo executor.</Box>
      ) : (
        <Findings view={v} title={title} />
      );
  } else if (status === 'WAIVED') {
    body = <Box sx={{ fontSize: 14, color: tokens.muted }}>A equipe Rollup liberou a entrega sem a pré-revisão.</Box>;
  } else if (fileUnreadable) {
    body = (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Note tone="red">Não conseguimos ler o arquivo enviado (planilha corrompida, protegida ou fora do modelo). Envie outro arquivo e peça de novo.</Note>
        {(isOwnTask || canEdit) && requestButton}
        {canEdit && (
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <Button variant="outline" disabled={busy} onClick={() => actions.retry.mutate(undefined, done('Pré-revisão voltou para a fila.', true))}>
              Tentar de novo
            </Button>
            {waiveButton}
          </Box>
        )}
      </Box>
    );
  } else {
    body = (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Note tone="red">
          {canEdit
            ? 'A pré-revisão não pôde ser concluída. Tente de novo ou libere a entrega sem pré-revisão.'
            : 'A pré-revisão não pôde ser concluída. A equipe Rollup foi avisada.'}
        </Note>
        {canEdit && (
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <Button variant="outline" disabled={busy} onClick={() => actions.retry.mutate(undefined, done('Pré-revisão voltou para a fila.', true))}>
              Tentar de novo
            </Button>
            {waiveButton}
          </Box>
        )}
      </Box>
    );
  }

  return (
    <Panel>
      <PanelHead
        title="Pré-revisão da IA"
        subtitle={status === 'DONE' && v.finishedAt ? `concluída em ${formatDateTime(v.finishedAt)}` : v.required && !status ? 'obrigatória · 1 por documento' : undefined}
        actions={status ? <StatusChip label={STATUS_LABEL[status]} tone={STATUS_TONE[status]} /> : undefined}
      />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>{body}</PanelBody>
      <ConfirmDialog
        open={dialog === 'request'}
        title="Pedir pré-revisão da IA"
        confirmLabel="Pedir pré-revisão"
        busy={actions.request.isPending}
        error={actions.request.error}
        onConfirm={() =>
          actions.request.mutate((isOwnTask && note.trim()) || undefined, {
            onSuccess: () => {
              toast('Pré-revisão pedida.');
              setDialog(null);
            },
            onError: (e) => {
              // Someone already asked: the panel refreshes into the running state; do not keep the dialog open.
              if (e instanceof ApiError && e.errorCode === 'AI_REVIEW_ALREADY_USED') {
                toast(e.message, 'error');
                setDialog(null);
              }
            },
          })
        }
        onClose={() => {
          actions.request.reset();
          setDialog(null);
        }}
      >
        <Box>
          {stale
            ? 'A pré-revisão anterior é refeita para o arquivo atual (as sugestões antigas saem). Confirme que este é o arquivo que deve ser analisado.'
            : 'Só existe uma pré-revisão por documento. Confirme que este é o arquivo que deve ser analisado.'}
        </Box>
        {v.eligibleFileName && <Box sx={{ color: tokens.ink, fontWeight: 600 }}>{v.eligibleFileName}</Box>}
        {isOwnTask && (
          <DeliveryNoteField
            value={note}
            onChange={setNote}
            help="Se a IA não tiver sugestões, o documento é entregue sozinho e a observação vai junto. Se tiver, você pode mudá-la ao entregar."
          />
        )}
      </ConfirmDialog>
      {dialog === 'waive' && (
        <WaiveDialog
          busy={actions.waive.isPending}
          error={actions.waive.error}
          onConfirm={(reason) => actions.waive.mutate(reason, done('Entrega liberada sem pré-revisão.'))}
          onClose={() => {
            actions.waive.reset();
            setDialog(null);
          }}
        />
      )}
    </Panel>
  );
}
