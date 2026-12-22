import { Box } from '@mui/material';
import { Check, Minus } from 'lucide-react';

import { type ActivityState, STATE_LABEL, STATE_TONE } from '@/features/projects/types';
import { formatDateShort } from '@/lib/format';
import { StatusChip } from '@/shared/ui/Feedback';
import { tokens } from '@/theme/tokens';

import { StepTrail } from './StepTrail';
import { executorOf, milestones } from './timeline';
import type { TimelineStep } from './types';

/** Nothing left to wait for: a document only sent to the client is still under way. */
const DONE: ActivityState[] = ['CLIENT_APPROVED', 'PRE_COMPLETED'];
const UNDER_WAY: ActivityState[] = ['IN_PROGRESS', 'PENDING', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT'];
const DOT = 22;

/**
 * The site's pipeline as a green line with one dot per step: who does it, where it stands and when it
 * moved, by whom (check = done, filled centre = under way, hollow = not started, grey dash = not part of this site), and each
 * step's trail of revisions when the user may see it. Side by side on wide screens, one below the other on the phone.
 */
export function SiteTimeline({ steps, currentId }: { steps: TimelineStep[]; currentId: string }) {
  // A step that does not apply does not break the line: it goes on as it came.
  const passed: boolean[] = [];
  for (const s of steps) passed.push(DONE.includes(s.state) || (s.state === 'NOT_APPLICABLE' && (passed.at(-1) ?? true)));
  return (
    <Box
      component="ol"
      aria-label="Linha do tempo do site"
      sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', md: `repeat(${steps.length}, minmax(170px, 1fr))` }, overflowX: { md: 'auto' } }}
    >
      {steps.map((s, i) => {
        const current = s.id === currentId;
        const done = DONE.includes(s.state);
        const skipped = s.state === 'NOT_APPLICABLE';
        const underWay = UNDER_WAY.includes(s.state);
        const last = i === steps.length - 1;
        const executor = executorOf(s);
        return (
          <Box
            component="li"
            key={s.id}
            aria-current={current ? 'step' : undefined}
            sx={{ position: 'relative', pl: { xs: `${DOT + 14}px`, md: 0 }, pt: { md: `${DOT + 12}px` }, pr: { md: 2 }, pb: { xs: last ? 0 : 2.5, md: 0 } }}
          >
            {/* Line to the next dot: solid once everything up to here is done, faded until then. */}
            {!last && (
              <Box
                aria-hidden
                sx={{
                  position: 'absolute',
                  background: tokens.green,
                  opacity: passed[i] ? 1 : 0.3,
                  left: { xs: `${DOT / 2 - 1.5}px`, md: `${DOT}px` },
                  top: { xs: `${DOT}px`, md: `${DOT / 2 - 1.5}px` },
                  right: { md: 0 },
                  bottom: { xs: 0, md: 'auto' },
                  width: { xs: '3px', md: 'auto' },
                  height: { xs: 'auto', md: '3px' },
                }}
              />
            )}
            <Box
              aria-hidden
              sx={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: DOT,
                height: DOT,
                boxSizing: 'border-box',
                borderRadius: '50%',
                border: `3px solid ${skipped ? tokens.subtle : tokens.green}`,
                background: done ? tokens.green : 'transparent',
                color: skipped ? tokens.subtle : tokens.white,
                display: 'grid',
                placeItems: 'center',
                opacity: done || underWay || skipped || current ? 1 : 0.45,
              }}
            >
              {done ? (
                <Check size={13} strokeWidth={3.5} />
              ) : skipped ? (
                <Minus size={12} strokeWidth={3.5} />
              ) : underWay ? (
                <Box sx={{ width: 8, height: 8, borderRadius: '50%', background: tokens.green }} />
              ) : null}
            </Box>
            <Box sx={{ fontSize: 13.5, fontWeight: 700, color: tokens.ink, lineHeight: `${DOT}px` }}>
              {s.name}
              {current && (
                <Box component="span" sx={{ fontSize: 12, fontWeight: 400, color: tokens.muted }}>
                  {' '}
                  (esta tarefa)
                </Box>
              )}
            </Box>
            {executor && <Box sx={{ fontSize: 13.5, color: s.executor ? tokens.ink : tokens.muted, overflowWrap: 'anywhere' }}>{executor}</Box>}
            <StatusChip label={STATE_LABEL[s.state]} tone={STATE_TONE[s.state]} sx={{ my: 0.75 }} />
            {milestones(s).map((m) => (
              <Box key={m.label} sx={{ fontSize: 12, color: tokens.muted, fontVariantNumeric: 'tabular-nums' }}>
                {m.label}
                {m.by && !m.registered && ` por ${m.by}`} em {formatDateShort(m.at)}
                {m.by && m.registered && ` (registrado por ${m.by})`}
              </Box>
            ))}
            <StepTrail rounds={s.trail ?? []} />
          </Box>
        );
      })}
    </Box>
  );
}
