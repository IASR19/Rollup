import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import { Copy, Download } from 'lucide-react';
import { forwardRef, type ReactNode } from 'react';

import { addDays, formatDay, formatDayWeek, formatInt, mondayOf, plural } from '@/lib/format';
import { StatusChip } from '@/shared/ui/Feedback';
import { tokens } from '@/theme/tokens';

import { DEADLINE_MET, type DueBucket, type HandsRow, type MeetingReport, NO_PMO, percent, PHASE_LABEL, PHASES } from './report';

/** Two series colors validated together for color-blind separation. */
const SERIES = { a: tokens.primary, b: tokens.seriesAlt };
const GAP = '2px';
export const HANDS_IN_IMAGE = 15;

const shortDay = (date: string) => formatDay(date).slice(0, 5);

export interface CardHeader {
  project: string;
  generated: string;
  filters: string;
}

/**
 * One exportable section. Always drawn with the light palette (an e-mail is read on white), and
 * the buttons on top are left out of the image (`data-no-export`).
 */
export const ExportCard = forwardRef<
  HTMLDivElement,
  { title: string; caption?: string; header: CardHeader; children: ReactNode; onCopy: () => void; onDownload: () => void; busy: boolean }
>(function ExportCard({ title, caption, header, children, onCopy, onDownload, busy }, ref) {
  return (
    <Box
      ref={ref}
      data-theme="light"
      sx={{
        position: 'relative',
        bgcolor: tokens.white,
        color: tokens.ink,
        border: `1px solid ${tokens.line}`,
        borderRadius: `${tokens.radius}px`,
        p: 3,
        fontFamily: tokens.fontText,
      }}
    >
      <Box data-no-export sx={{ position: 'absolute', top: 12, right: 12, display: 'flex', gap: 0.5 }}>
        <Tooltip title="Copiar imagem (para colar no e-mail)">
          <span>
            <IconButton size="small" aria-label={`Copiar imagem: ${title}`} onClick={onCopy} disabled={busy}>
              <Copy size={16} />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Baixar esta imagem (.png)">
          <span>
            <IconButton size="small" aria-label={`Baixar imagem: ${title}`} onClick={onDownload} disabled={busy}>
              <Download size={16} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
      <Box sx={{ fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', color: tokens.muted, fontWeight: 600, pr: 10 }}>{header.project}</Box>
      <Typography component="h3" sx={{ fontFamily: tokens.fontDisplay, fontSize: 21, fontWeight: 800, letterSpacing: '-0.015em', mt: 0.5, color: tokens.ink }}>
        {title}
      </Typography>
      <Box sx={{ fontSize: 12.5, color: tokens.muted, mt: 0.5 }}>
        {header.generated} · {header.filters}
      </Box>
      {caption && <Box sx={{ fontSize: 13, color: tokens.label, mt: 1 }}>{caption}</Box>}
      <Box sx={{ mt: 2.5 }}>{children}</Box>
    </Box>
  );
});

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <Box sx={{ display: 'flex', gap: 2.25, flexWrap: 'wrap', fontSize: 12.5, color: tokens.label, mb: 1.75 }}>
      {items.map((i) => (
        <Box key={i.label} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ width: 11, height: 11, borderRadius: '3px', background: i.color }} />
          {i.label}
        </Box>
      ))}
    </Box>
  );
}

function Tile({ label, value, sub, flag }: { label: string; value: string; sub?: string; flag?: ReactNode }) {
  return (
    <Box sx={{ border: `1px solid ${tokens.lineSoft}`, borderRadius: `${tokens.radiusSm}px`, p: 1.75, minWidth: 0 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
        <Box sx={{ fontSize: 12, color: tokens.muted, fontWeight: 600 }}>{label}</Box>
        {flag}
      </Box>
      <Box sx={{ fontFamily: tokens.fontDisplay, fontSize: 30, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.15, mt: 0.5 }}>{value}</Box>
      {sub && <Box sx={{ fontSize: 12, color: tokens.label, mt: 0.25 }}>{sub}</Box>}
    </Box>
  );
}

export function SummaryBody({ r }: { r: MeetingReport }) {
  const weekEnd = addDays(mondayOf(r.today), 6);
  return (
    <>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 1.5 }}>
        <Tile label="Documentos concluídos" value={percent(r.doneShare)} sub={`${formatInt(r.counts.DONE)} de ${formatInt(r.total)} documentos`} />
        <Tile label="Sites" value={formatInt(r.siteCount)} sub={plural(r.total, 'documento no escopo', 'documentos no escopo')} />
        <Tile label="Nas nossas mãos" value={formatInt(r.ourHands)} sub={`${formatInt(r.counts.EXECUTING)} em execução · ${formatInt(r.withoutExecutor)} sem executor`} />
        <Tile label="Com o cliente" value={formatInt(r.counts.CLIENT)} sub="enviados, aguardando aprovação" />
        <Tile
          label="Atrasados"
          value={formatInt(r.overdue)}
          sub="prazo vencido, ainda com a gente"
          flag={r.overdue > 0 ? <StatusChip tone="red" label="Atenção" /> : <StatusChip tone="green" label="Em dia" />}
        />
        <Tile label={`Vencem nesta semana · ${r.week}`} value={formatInt(r.dueThisWeek)} sub={`até ${formatDay(weekEnd)}`} />
        <Tile label="Em revisão ou a enviar" value={formatInt(r.counts.REVIEW + r.counts.TO_SEND)} sub="entregues pelo executor, com a equipe interna" />
        <Tile
          label="Aguardando liberação"
          value={formatInt(r.counts.WAITING)}
          sub={[
            'dependem da etapa anterior',
            r.counts.ON_HOLD && `mais ${formatInt(r.counts.ON_HOLD)} em On hold`,
            r.counts.PENDING && `${formatInt(r.counts.PENDING)} em pendência`,
          ]
            .filter(Boolean)
            .join(' · ')}
        />
      </Box>
      <Box sx={{ mt: 2.5 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: tokens.label, mb: 0.75 }}>
          <span>Progresso geral</span>
          <span>
            {percent(r.doneShare)} concluído · {percent(r.total ? r.counts.CLIENT / r.total : 0)} com o cliente
          </span>
        </Box>
        <ProgressBar done={r.counts.DONE} client={r.counts.CLIENT} total={r.total} height={12} />
        <Legend
          items={[
            { label: 'Concluído', color: SERIES.a },
            { label: 'Com o cliente', color: SERIES.b },
            { label: 'Restante', color: tokens.lineSoft },
          ]}
        />
      </Box>
    </>
  );
}

function ProgressBar({ done, client, total, height = 10 }: { done: number; client: number; total: number; height?: number }) {
  const rest = Math.max(total - done - client, 0);
  return (
    <Box sx={{ display: 'flex', gap: GAP, height, mb: 1.25 }} role="img" aria-label={`${done} concluídos, ${client} com o cliente, ${rest} restantes`}>
      {done > 0 && <Box sx={{ flex: done, background: SERIES.a, borderRadius: '4px 0 0 4px', ...(client || rest ? {} : { borderRadius: '4px' }) }} />}
      {client > 0 && (
        <Box
          sx={{
            flex: client,
            background: SERIES.b,
            ...(done ? {} : { borderTopLeftRadius: 4, borderBottomLeftRadius: 4 }),
            ...(rest ? {} : { borderTopRightRadius: 4, borderBottomRightRadius: 4 }),
          }}
        />
      )}
      {rest > 0 && <Box sx={{ flex: rest, background: tokens.lineSoft, borderRadius: done || client ? '0 4px 4px 0' : '4px' }} />}
    </Box>
  );
}

const cell = { px: 1, py: 0.9, fontSize: 12.5, borderBottom: `1px solid ${tokens.lineSoft}`, whiteSpace: 'nowrap' as const };
const head = { ...cell, fontSize: 11, color: tokens.muted, fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: '0.04em', whiteSpace: 'normal' as const };

export function StepsBody({ r }: { r: MeetingReport }) {
  return (
    <>
      <Legend
        items={[
          { label: 'Concluído', color: SERIES.a },
          { label: 'Com o cliente', color: SERIES.b },
          { label: 'Restante', color: tokens.lineSoft },
        ]}
      />
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <Box component="th" sx={{ ...head, textAlign: 'left' }}>
              Documento
            </Box>
            <Box component="th" sx={{ ...head, textAlign: 'left', width: '26%' }}>
              Andamento
            </Box>
            {PHASES.map((p) => (
              <Box component="th" key={p} sx={{ ...head, textAlign: 'right' }}>
                {PHASE_LABEL[p]}
              </Box>
            ))}
            <Box component="th" sx={{ ...head, textAlign: 'right' }}>
              Atrasados
            </Box>
          </tr>
        </thead>
        <tbody>
          {r.steps.map((s) => (
            <tr key={s.id}>
              <Box component="td" sx={{ ...cell, fontWeight: 700 }}>
                {s.name}
                <Box sx={{ fontSize: 11.5, color: tokens.muted, fontWeight: 400 }}>{plural(s.total, 'documento', 'documentos')}</Box>
              </Box>
              <Box component="td" sx={cell}>
                <ProgressBar done={s.counts.DONE} client={s.counts.CLIENT} total={s.total} />
                <Box sx={{ fontSize: 11.5, color: tokens.label, mt: -0.5 }}>{percent(s.doneShare)} concluído</Box>
              </Box>
              {PHASES.map((p) => (
                <Box component="td" key={p} sx={{ ...cell, textAlign: 'right', color: s.counts[p] ? tokens.ink : tokens.subtle }}>
                  {formatInt(s.counts[p])}
                </Box>
              ))}
              <Box component="td" sx={{ ...cell, textAlign: 'right', fontWeight: s.overdue ? 700 : 400 }}>
                {formatInt(s.overdue)}
              </Box>
            </tr>
          ))}
        </tbody>
      </Box>
    </>
  );
}

const PLOT = 170;

function Column({ value, max, color, label }: { value: number; max: number; color: string; label: string }) {
  const h = max ? Math.round((value / max) * PLOT) : 0;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', height: PLOT + 18, width: 22 }} title={label}>
      {value > 0 && <Box sx={{ fontSize: 11.5, fontWeight: 700, color: tokens.ink, mb: 0.25 }}>{formatInt(value)}</Box>}
      <Box sx={{ width: '100%', height: value ? Math.max(h, 3) : 0, background: color, borderRadius: '4px 4px 0 0' }} />
    </Box>
  );
}

function XLabel({ top, bottom }: { top: string; bottom?: string }) {
  return (
    <Box sx={{ textAlign: 'center', mt: 0.75 }}>
      <Box sx={{ fontSize: 12, fontWeight: 700 }}>{top}</Box>
      {bottom && <Box sx={{ fontSize: 11, color: tokens.muted }}>{bottom}</Box>}
    </Box>
  );
}

export function WeeksBody({ r }: { r: MeetingReport }) {
  const max = Math.max(1, ...r.weeks.flatMap((w) => [w.delivered, w.clientApproved]));
  return (
    <>
      <Legend
        items={[
          { label: 'Entregues pelo executor', color: SERIES.a },
          { label: 'Aprovados pelo cliente', color: SERIES.b },
        ]}
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${r.weeks.length}, minmax(0, 1fr))`, borderBottom: `1px solid ${tokens.line}` }}>
        {r.weeks.map((w) => (
          <Box key={w.key} sx={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-end', gap: GAP }}>
            <Column value={w.delivered} max={max} color={SERIES.a} label={`${w.label}: ${w.delivered} entregues pelo executor`} />
            <Column value={w.clientApproved} max={max} color={SERIES.b} label={`${w.label}: ${w.clientApproved} aprovados pelo cliente`} />
          </Box>
        ))}
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${r.weeks.length}, minmax(0, 1fr))` }}>
        {r.weeks.map((w) => (
          <XLabel key={w.key} top={w.label} bottom={w.key === r.weeks.at(-1)?.key ? 'esta semana' : `seg ${shortDay(w.monday)}`} />
        ))}
      </Box>
      <Box sx={{ mt: 1.5, fontSize: 12.5, color: tokens.label }}>
        Nas últimas {r.weeks.length} semanas: {plural(sum(r.weeks, 'delivered'), 'documento entregue', 'documentos entregues')} pelo executor e{' '}
        {plural(sum(r.weeks, 'clientApproved'), 'aprovado', 'aprovados')} pelo cliente.
      </Box>
    </>
  );
}

const sum = <T,>(items: T[], key: keyof T) => items.reduce((s, i) => s + Number(i[key]), 0);

const dueColor = (b: DueBucket) => (b.kind === 'late' ? tokens.danger : b.kind === 'none' ? tokens.subtle : SERIES.a);

export function DueBody({ r }: { r: MeetingReport }) {
  const max = Math.max(1, ...r.due.map((d) => d.count));
  return (
    <>
      <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${r.due.length}, minmax(0, 1fr))`, borderBottom: `1px solid ${tokens.line}` }}>
        {r.due.map((d) => (
          <Box key={d.key} sx={{ display: 'flex', justifyContent: 'center' }}>
            <Box sx={{ width: 34 }}>
              <Column value={d.count} max={max} color={dueColor(d)} label={`${d.label}: ${d.count}`} />
            </Box>
          </Box>
        ))}
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${r.due.length}, minmax(0, 1fr))` }}>
        {r.due.map((d) => (
          <XLabel
            key={d.key}
            top={d.label}
            bottom={
              d.kind === 'week' && d.monday
                ? d.monday === r.due[1].monday
                  ? 'esta semana'
                  : `seg ${shortDay(d.monday)}`
                : d.kind === 'late'
                  ? 'prazo vencido'
                  : d.kind === 'later'
                    ? 'mais adiante'
                    : 'sem data'
            }
          />
        ))}
      </Box>
    </>
  );
}

function deadlineTone(h: HandsRow, today: string): 'red' | 'yellow' | 'green' | 'neutral' {
  if (h.deadline === DEADLINE_MET) return 'green';
  if (h.overdue) return 'red';
  if (h.due && h.due <= addDays(today, 3)) return 'yellow';
  return 'neutral';
}

export function HandsBody({ r }: { r: MeetingReport }) {
  const rows = r.hands.slice(0, HANDS_IN_IMAGE);
  if (!rows.length) return <Box sx={{ fontSize: 13, color: tokens.muted }}>Nada com a gente agora com esses filtros.</Box>;
  return (
    <>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            {['Site', 'Meta', 'Documento', 'Andamento', 'Prazo', 'Tempo para entregar'].map((h) => (
              <Box component="th" key={h} sx={{ ...head, textAlign: 'left' }}>
                {h}
              </Box>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((h, i) => (
            <tr key={`${h.siteCode}-${h.step}-${i}`}>
              <Box component="td" sx={{ ...cell, whiteSpace: 'normal' }}>
                <Box sx={{ fontWeight: 700 }}>
                  {h.siteCode} · {h.clientCode}
                </Box>
                <Box sx={{ fontSize: 11.5, color: tokens.muted }}>{[h.siteName, h.place].filter(Boolean).join(' — ')}</Box>
              </Box>
              <Box component="td" sx={cell}>
                {h.goal}
              </Box>
              <Box component="td" sx={cell}>
                {h.step}
              </Box>
              <Box component="td" sx={cell}>
                {h.progress}
              </Box>
              <Box component="td" sx={cell}>
                {formatDayWeek(h.due)}
              </Box>
              <Box component="td" sx={cell}>
                <StatusChip tone={deadlineTone(h, r.today)} label={h.deadline} />
              </Box>
            </tr>
          ))}
        </tbody>
      </Box>
      <Box sx={{ mt: 1.25, fontSize: 12.5, color: tokens.label }}>
        {r.hands.length > rows.length
          ? `Mostrando os ${rows.length} mais urgentes de ${formatInt(r.hands.length)}. A lista completa está na planilha.`
          : plural(r.hands.length, 'documento com a gente.', 'documentos com a gente.')}
      </Box>
    </>
  );
}

export function PmoBody({ r }: { r: MeetingReport }) {
  const max = Math.max(1, ...r.pmo.map((p) => p.count));
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 260px) 1fr', columnGap: 2, rowGap: 1.25, alignItems: 'center' }}>
      {r.pmo.map((p) => (
        <Box key={p.label} sx={{ display: 'contents' }}>
          <Box sx={{ fontSize: 13 }}>{p.label}</Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ height: 12, width: `${(p.count / max) * 85}%`, minWidth: 4, background: p.label === NO_PMO ? tokens.subtle : SERIES.a, borderRadius: '0 4px 4px 0' }} />
            <Box sx={{ fontSize: 12.5, fontWeight: 700 }}>{formatInt(p.count)}</Box>
          </Box>
        </Box>
      ))}
    </Box>
  );
}
