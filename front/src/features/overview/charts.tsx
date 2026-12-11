import { Box, Tooltip } from '@mui/material';

import { type ExecutiveStatus, NEXT_STEP_LABEL, NEXT_STEPS, type NextStep } from '@/features/pmo/types';
import { formatInt, formatMonth } from '@/lib/format';
import { tokens } from '@/theme/tokens';

import { type SolutionMonth, solutionTotal, type StepCounts } from './types';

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

/**
 * How the executive project was checked, in the order the bars show it: in hand, missing (ask the
 * client) and not checked yet. The first two are the validated chart pair; "a conferir" is the
 * neutral gray, since nobody knows yet.
 */
const EXEC_ORDER: ExecutiveStatus[] = ['HAVE', 'MISSING', 'TO_CHECK'];
const EXEC_COLOR: Record<ExecutiveStatus, string> = { HAVE: tokens.primary, MISSING: tokens.seriesAlt, TO_CHECK: tokens.seriesNeutral };
const EXEC_LEGEND: Record<ExecutiveStatus, string> = { HAVE: 'Temos o projeto executivo', MISSING: 'Pendente (cobrar)', TO_CHECK: 'A conferir' };

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

function Swatch({ color }: { color: string }) {
  return <Box component="span" sx={{ width: 10, height: 10, borderRadius: '3px', background: color, flexShrink: 0 }} />;
}

export function StepsLegend({ withNone }: { withNone: boolean }) {
  return (
    <Box
      component="ul"
      aria-label="Legenda: o que falta para nós"
      sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexWrap: 'wrap', gap: '6px 16px', fontSize: 12, color: tokens.muted }}
    >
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

export function ExecutiveLegend() {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', fontSize: 12, color: tokens.muted }} aria-hidden>
      {EXEC_ORDER.map((k) => (
        <Box key={k} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Swatch color={EXEC_COLOR[k]} />
          {EXEC_LEGEND[k]}
        </Box>
      ))}
    </Box>
  );
}

/** The Pré-Solução queue per goal month, split by how the executive project was checked. */
export function SolutionMonths({ months, current }: { months: SolutionMonth[]; current: string }) {
  const max = Math.max(0, ...months.map(solutionTotal));
  if (!months.length) return <Box sx={{ color: tokens.muted, fontSize: 13 }}>Nenhum PMTS esperando a nossa Pré-Solução.</Box>;
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      {months.map((m) => {
        const total = solutionTotal(m);
        const label = m.month ? formatMonth(m.month) : 'Sem meta';
        const late = m.month !== null && m.month < current;
        const parts = EXEC_ORDER.filter((k) => m[k] > 0);
        const text = `${label}: ${formatInt(total)} PMTS. Projeto executivo: temos ${formatInt(m.HAVE)}, pendente ${formatInt(m.MISSING)}, a conferir ${formatInt(m.TO_CHECK)}`;
        return (
          <Tooltip key={m.month ?? 'none'} title={text} placement="top-start" disableInteractive>
            <Box component="li" aria-label={text} sx={{ display: 'grid', gridTemplateColumns: '72px minmax(0,1fr) 132px', alignItems: 'center', gap: 1.5 }}>
              <Box sx={{ fontSize: 12.5, fontWeight: m.month === current ? 800 : 600, color: tokens.tableText, whiteSpace: 'nowrap' }}>
                {label}
                {late && (
                  <Box component="span" sx={{ display: 'block', fontSize: 11, fontWeight: 500, color: tokens.muted }}>
                    meta passada
                  </Box>
                )}
              </Box>
              <Box sx={{ display: 'flex', gap: '2px', height: 12, width: `${Math.max((total / max) * 100, 2)}%` }}>
                {parts.map((k, i) => (
                  <Box
                    key={k}
                    sx={{
                      flex: m[k],
                      minWidth: 3,
                      background: EXEC_COLOR[k],
                      borderRadius: `${i === 0 ? 4 : 0}px ${i === parts.length - 1 ? 4 : 0}px ${i === parts.length - 1 ? 4 : 0}px ${i === 0 ? 4 : 0}px`,
                    }}
                  />
                ))}
              </Box>
              <Box sx={{ fontSize: 12, color: tokens.muted, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                <Box component="strong" sx={{ color: tokens.ink, fontSize: 13 }}>
                  {formatInt(total)}
                </Box>{' '}
                · {formatInt(m.HAVE)} / {formatInt(m.MISSING)} / {formatInt(m.TO_CHECK)}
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
          <Box sx={{ fontSize: 13, fontWeight: 700, color: s.total ? tokens.ink : tokens.subtle, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            {formatInt(s.total)}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
