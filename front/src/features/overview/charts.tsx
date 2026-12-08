import { Box, Tooltip } from '@mui/material';

import { NEXT_STEP_LABEL, NEXT_STEPS, type NextStep } from '@/features/pmo/types';
import { formatInt, formatMonth } from '@/lib/format';
import { tokens } from '@/theme/tokens';

import type { SolutionMonth, StepCounts } from './types';

/** What is left on a PMTS is ordered, so it takes one hue from pale (far) to dark (done). */
const STEP_COLOR: Record<NextStep | 'none', string> = {
  ACQUISITION: tokens.step1,
  SURVEY: tokens.step2,
  SOLUTION: tokens.step3,
  SOLUTION_CLIENT: tokens.step4,
  PPI: tokens.step5,
  DONE: tokens.step6,
  none: tokens.line,
};

const STEP_SHORT: Record<NextStep | 'none', string> = {
  ACQUISITION: 'Aquisição',
  SURVEY: 'Vistoria',
  SOLUTION: 'Fazer Pré-Solução',
  SOLUTION_CLIENT: 'Pré-Solução com o cliente',
  PPI: 'Fazer PPI',
  DONE: 'Concluída',
  none: 'Sem etapa',
};

const ORDER: (NextStep | 'none')[] = [...NEXT_STEPS, 'none'];

/** "Temos" (executive project in hand) and "Cobrar": the two validated chart series. */
const HAS = tokens.primary;
const ASK = tokens.seriesAlt;

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

function Swatch({ color }: { color: string }) {
  return <Box component="span" sx={{ width: 10, height: 10, borderRadius: '3px', background: color, flexShrink: 0 }} />;
}

export function StepsLegend({ withNone }: { withNone: boolean }) {
  return (
    <Box component="ul" aria-label="Legenda: o que falta para nós" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexWrap: 'wrap', gap: '6px 16px', fontSize: 12, color: tokens.muted }}>
      {ORDER.filter((k) => k !== 'none' || withNone).map((k) => (
        <Box component="li" key={k} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Swatch color={STEP_COLOR[k]} />
          {STEP_SHORT[k]}
        </Box>
      ))}
    </Box>
  );
}

/** One PMTS group as a 100% bar of what is left, in the order of the work; every part has its tooltip. */
export function StepsBar({ steps, total, height = 12 }: { steps: StepCounts; total: number; height?: number }) {
  const parts = ORDER.filter((k) => steps[k] > 0);
  return (
    <Box role="img" aria-label={parts.map((k) => `${STEP_SHORT[k]} ${steps[k]}`).join(', ')} sx={{ display: 'flex', gap: '2px', height, width: '100%', minWidth: 0 }}>
      {parts.map((k, i) => (
        <Tooltip key={k} title={`${k === 'none' ? 'Sem etapa' : NEXT_STEP_LABEL[k]}: ${formatInt(steps[k])} PMTS (${pct(steps[k], total)}%)`} placement="top" disableInteractive>
          <Box
            sx={{
              flex: steps[k],
              minWidth: 3,
              background: STEP_COLOR[k],
              borderRadius: `${i === 0 ? 4 : 0}px ${i === parts.length - 1 ? 4 : 0}px ${i === parts.length - 1 ? 4 : 0}px ${i === 0 ? 4 : 0}px`,
              '&:hover': { opacity: 0.85 },
            }}
          />
        </Tooltip>
      ))}
    </Box>
  );
}

export function HasAskLegend() {
  return (
    <Box sx={{ display: 'flex', gap: 2, fontSize: 12, color: tokens.muted }} aria-hidden>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Swatch color={HAS} />
        Temos o projeto executivo
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Swatch color={ASK} />
        Cobrar
      </Box>
    </Box>
  );
}

/** The Pré-Solução queue per goal month: how many have the executive project and how many to ask for. */
export function SolutionMonths({ months, current }: { months: SolutionMonth[]; current: string }) {
  const max = Math.max(0, ...months.map((m) => m.has + m.ask));
  if (!months.length) return <Box sx={{ color: tokens.muted, fontSize: 13 }}>Nenhum PMTS esperando a nossa Pré-Solução.</Box>;
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      {months.map((m) => {
        const total = m.has + m.ask;
        const label = m.month ? formatMonth(m.month) : 'Sem meta';
        const late = m.month !== null && m.month < current;
        const text = `${label}: ${formatInt(total)} PMTS, temos o projeto executivo de ${formatInt(m.has)} e falta cobrar ${formatInt(m.ask)}`;
        return (
          <Tooltip key={m.month ?? 'none'} title={text} placement="top-start" disableInteractive>
            <Box component="li" aria-label={text} sx={{ display: 'grid', gridTemplateColumns: '72px minmax(0,1fr) 112px', alignItems: 'center', gap: 1.5 }}>
              <Box sx={{ fontSize: 12.5, fontWeight: m.month === current ? 800 : 600, color: tokens.tableText, whiteSpace: 'nowrap' }}>
                {label}
                {late && (
                  <Box component="span" sx={{ display: 'block', fontSize: 11, fontWeight: 500, color: tokens.muted }}>
                    meta passada
                  </Box>
                )}
              </Box>
              <Box sx={{ display: 'flex', gap: '2px', height: 12, width: `${Math.max((total / max) * 100, 2)}%` }}>
                {m.has > 0 && <Box sx={{ flex: m.has, background: HAS, borderRadius: m.ask ? '4px 0 0 4px' : '4px' }} />}
                {m.ask > 0 && <Box sx={{ flex: m.ask, background: ASK, borderRadius: m.has ? '0 4px 4px 0' : '4px' }} />}
              </Box>
              <Box sx={{ fontSize: 12, color: tokens.muted, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                <Box component="strong" sx={{ color: tokens.ink, fontSize: 13 }}>
                  {formatInt(total)}
                </Box>{' '}
                · {formatInt(m.has)} / {formatInt(m.ask)}
              </Box>
            </Box>
          </Tooltip>
        );
      })}
    </Box>
  );
}

/** Sites of a project per stage of its flow: one series, so one hue and the count written out. */
export function StageList({ stages }: { stages: { key: string; label: string; total: number }[] }) {
  const max = Math.max(0, ...stages.map((s) => s.total));
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      {stages.map((s) => (
        <Box component="li" key={s.key} sx={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 42%) minmax(0,1fr) 36px', alignItems: 'center', gap: 1.25 }}>
          <Box sx={{ fontSize: 12.5, color: s.total ? tokens.tableText : tokens.subtle, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={s.label}>
            {s.label}
          </Box>
          <Box sx={{ height: 8, borderRadius: '4px', background: tokens.lineSoft, overflow: 'hidden' }}>
            {s.total > 0 && <Box sx={{ height: '100%', width: `${Math.max((s.total / max) * 100, 3)}%`, background: tokens.primary, borderRadius: '4px' }} />}
          </Box>
          <Box sx={{ fontSize: 13, fontWeight: 700, color: s.total ? tokens.ink : tokens.subtle, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatInt(s.total)}</Box>
        </Box>
      ))}
    </Box>
  );
}
