import { Box, ButtonBase } from '@mui/material';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';

import { revisionLabel } from '@/features/projects/types';
import { formatDateTime } from '@/lib/format';
import { tokens } from '@/theme/tokens';

import type { TrailEntry, TrailKind, TrailRound } from './types';

const LABEL: Record<TrailKind, string> = {
  STARTED: 'Iniciado',
  DELIVERED: 'Entregue',
  RECALLED: 'Entrega resgatada para ajustes',
  REVIEW_STARTED: 'Revisão iniciada',
  APPROVED: 'Aprovado',
  REJECTED: 'Reprovado',
  SENT: 'Enviado ao cliente',
  CLIENT_APPROVED: 'Aprovado pelo cliente',
  CLIENT_RETURNED: 'Devolvido pelo cliente',
  PENDING: 'Parado por pendência',
  PENDING_SOLVED: 'Pendência resolvida',
  RELEASED: 'Entrega liberada à mão',
};

/** The client's answers are registered by someone of the team: "registrado por", not "por". */
const REGISTERED: TrailKind[] = ['CLIENT_APPROVED', 'CLIENT_RETURNED'];
const TONE: Partial<Record<TrailKind, string>> = { APPROVED: tokens.green, CLIENT_APPROVED: tokens.green, REJECTED: tokens.danger, CLIENT_RETURNED: tokens.danger };

/** What only the executor does: done by the team on the board, it was in the executor's place. */
const EXECUTOR_KINDS: TrailKind[] = ['STARTED', 'DELIVERED'];

/** How an action taken by dragging the card on the board is told apart. */
function boardNote(e: TrailEntry): string {
  if (!e.byTeamMove) return '';
  if (EXECUTOR_KINDS.includes(e.kind)) return ', pelo quadro, no lugar do executor';
  // Approving by the board waives the review checklist (nothing is answered).
  if (e.kind === 'APPROVED') return ', pelo quadro, sem checklist';
  return ', pelo quadro';
}

/** "Reprovado por Ana", "Aprovado pelo cliente (registrado por Ana)", "Iniciado" (system: nobody). */
function describeTrailEntry(e: TrailEntry): string {
  const who = e.by ? (REGISTERED.includes(e.kind) ? ` (registrado por ${e.by})` : ` por ${e.by}`) : '';
  return `${LABEL[e.kind]}${who}${boardNote(e)}`;
}

/**
 * Each revision of a step and who did what: delivered (and who uploaded the files), approved or
 * rejected and why, sent, the client's answer. Closed by default (the timeline stays short).
 */
export function StepTrail({ rounds }: { rounds: TrailRound[] }) {
  const [open, setOpen] = useState(false);
  if (!rounds.length) return null;
  const last = rounds[rounds.length - 1].revision;
  return (
    <Box sx={{ mt: 1 }}>
      <ButtonBase
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontSize: 12.5, fontWeight: 600, color: tokens.ink, borderRadius: 1 }}
      >
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        Trajetória ({rounds.length === 1 ? revisionLabel(last) : `${revisionLabel(rounds[0].revision)} a ${revisionLabel(last)}`})
      </ButtonBase>
      {open && (
        <Box sx={{ mt: 0.75, display: 'flex', flexDirection: 'column', gap: 1 }}>
          {rounds.map((r) => (
            <Box key={r.revision} sx={{ borderLeft: `2px solid ${tokens.lineSoft}`, pl: 1 }}>
              <Box sx={{ fontSize: 11.5, fontWeight: 700, color: tokens.subtle, letterSpacing: '0.04em' }}>{revisionLabel(r.revision)}</Box>
              {r.entries.map((e, i) => (
                <Box key={i} sx={{ fontSize: 12, color: tokens.label, mt: 0.5, overflowWrap: 'anywhere' }}>
                  <Box component="span" sx={{ color: TONE[e.kind] ?? tokens.ink, fontWeight: TONE[e.kind] ? 600 : 400 }}>
                    {describeTrailEntry(e)}
                  </Box>
                  <Box sx={{ color: tokens.muted, fontVariantNumeric: 'tabular-nums' }}>{formatDateTime(e.at)}</Box>
                  {e.uploadedBy.length > 0 && <Box sx={{ color: tokens.muted }}>Arquivos enviados por {e.uploadedBy.join(', ')}</Box>}
                  {(e.category || e.reason) && (
                    <Box sx={{ color: tokens.label }}>
                      {e.category && <strong>{e.category}: </strong>}
                      {e.reason}
                    </Box>
                  )}
                </Box>
              ))}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
