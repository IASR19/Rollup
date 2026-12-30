import { Box, Button } from '@mui/material';
import { useState } from 'react';

import type { ActivityCard } from '@/features/activities/types';
import { formatDay, plural } from '@/lib/format';
import { TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { tokens } from '@/theme/tokens';

import type { PlannedDate } from './dates';

/** Tasks shown before "mostrar mais": a selection may have thousands. */
const PAGE = 60;

/**
 * Confirms a demand (tasks → executor) and offers new planned dates for them. They are saved with
 * the assignment, before the executor is told, so the notice and the e-mail have the new deadlines.
 */
export function AssignDialog({
  partnerName,
  cards,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  partnerName: string;
  cards: ActivityCard[];
  busy: boolean;
  error: unknown;
  /** Only the dates that changed. */
  onConfirm: (dates: PlannedDate[]) => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [forAll, setForAll] = useState('');
  const [shown, setShown] = useState(PAGE);
  const changes = cards.filter((c) => typed[c.id] && typed[c.id] !== c.plannedDate).map((c) => ({ activityId: c.id, plannedDate: typed[c.id] }));

  return (
    <FormDialog
      title={`Demandar ${plural(cards.length, 'tarefa', 'tarefas')} para ${partnerName}`}
      subtitle="Quer alterar a data plan (deadline) de alguma? As datas novas já vão no aviso ao executor. Se não quiser, é só confirmar."
      onClose={onClose}
      onSubmit={() => onConfirm(changes)}
      busy={busy}
      busyLabel="Demandando"
      error={error}
      submitLabel={changes.length ? `Demandar e alterar ${plural(changes.length, 'data', 'datas')}` : 'Demandar sem alterar datas'}
      maxWidth={680}
    >
      {cards.length > 1 && (
        <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-end' }}>
          <Box sx={{ width: 200 }}>
            <TextInput label="Mesma data para todas" type="date" value={forAll} onValueChange={setForAll} disabled={busy} />
          </Box>
          <Button variant="outline" disabled={!forAll || busy} onClick={() => setTyped(Object.fromEntries(cards.map((c) => [c.id, forAll])))}>
            Aplicar a todas
          </Button>
        </Box>
      )}
      <Box sx={{ maxHeight: 380, overflowY: 'auto', border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radiusSm}px` }}>
        {cards.slice(0, shown).map((c) => (
          <Box
            key={c.id}
            sx={{
              display: 'flex',
              gap: 1.5,
              alignItems: 'center',
              flexWrap: 'wrap',
              px: 1.5,
              py: 1,
              borderBottom: `1px solid ${tokens.lineSoft}`,
              '&:last-of-type': { borderBottom: 0 },
            }}
          >
            <Box sx={{ flex: 1, minWidth: 180 }}>
              <Box sx={{ fontSize: 13.5, fontWeight: 600, color: tokens.ink, overflowWrap: 'anywhere' }}>
                {c.site.siteCode} · {c.deliverable.name}
              </Box>
              <Box sx={{ fontSize: 12, color: tokens.muted }}>
                {c.plannedDate ? `Data plan atual: ${formatDay(c.plannedDate)}` : 'Sem data plan'}
                {c.replannedDate && ` · o prazo que vale é o replanejado: ${formatDay(c.replannedDate)}`}
              </Box>
            </Box>
            <Box sx={{ width: 170 }}>
              <TextInput
                label="Nova data plan"
                type="date"
                value={typed[c.id] ?? c.plannedDate ?? ''}
                onValueChange={(v) => setTyped((all) => ({ ...all, [c.id]: v }))}
                disabled={busy}
                inputProps={{ 'aria-label': `Data plan de ${c.site.siteCode} · ${c.deliverable.name}` }}
              />
            </Box>
          </Box>
        ))}
        {cards.length > shown && (
          <Button size="small" variant="link" onClick={() => setShown((n) => n + PAGE)}>
            Mostrar mais {Math.min(PAGE, cards.length - shown)}
          </Button>
        )}
      </Box>
      <Box sx={{ fontSize: 12.5, color: tokens.muted }}>Campo vazio mantém a data atual.</Box>
    </FormDialog>
  );
}
