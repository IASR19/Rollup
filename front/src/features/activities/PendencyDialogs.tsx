import { Box } from '@mui/material';
import { useState } from 'react';

import { STATE_LABEL } from '@/features/projects/types';
import { formatDay, todayLocal } from '@/lib/format';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { SelectInput, TextArea, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { useOpenPendency, useResolvePendency } from './queries';
import { type ActivityCard, type Pendency, PENDENCY_OWNER_LABEL, type PendencyOwner } from './types';

const two = { display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 } as const;

/** Stops the task: which problem it is, when it was found and who it was reported to. */
export function OpenPendencyDialog({ card, onClose }: { card: Pick<ActivityCard, 'id' | 'state' | 'site' | 'deliverable'>; onClose: () => void }) {
  const toast = useToast();
  const open = useOpenPendency();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [raisedOn, setRaisedOn] = useState(todayLocal());
  const [reportedTo, setReportedTo] = useState('');
  const [owner, setOwner] = useState<PendencyOwner | ''>('');
  const ready = title.trim().length >= 3 && raisedOn !== '' && reportedTo.trim().length >= 2 && owner !== '';
  return (
    <FormDialog
      title="Levantar pendência"
      subtitle={`${card.site.siteCode} · ${card.deliverable.name}`}
      onClose={onClose}
      onSubmit={() =>
        owner &&
        open.mutate(
          { id: card.id, expectedState: card.state, title: title.trim(), description: description.trim() || null, raisedOn, reportedTo: reportedTo.trim(), owner },
          {
            onSuccess: () => {
              toast(`${card.site.siteCode}: em Pendência, com o prazo pausado.`);
              onClose();
            },
          },
        )
      }
      busy={open.isPending}
      error={open.error}
      submitLabel="Colocar em Pendência"
      submitDisabled={!ready}
    >
      <TextInput label="Qual é a pendência?" value={title} onValueChange={setTitle} placeholder="Ex.: falta a liberação de acesso ao site" inputProps={{ maxLength: 160 }} />
      <TextArea label="Detalhes (opcional)" value={description} onValueChange={setDescription} inputProps={{ maxLength: 4000 }} />
      <Box sx={two}>
        <TextInput label="Quando foi levantada?" type="date" value={raisedOn} onValueChange={setRaisedOn} inputProps={{ max: todayLocal() }} />
        <TextInput label="Para quem foi reportada?" value={reportedTo} onValueChange={setReportedTo} placeholder="Nome da pessoa ou área" inputProps={{ maxLength: 160 }} />
      </Box>
      <SelectInput
        label="Quem precisa resolver?"
        value={owner}
        onValueChange={(v) => setOwner(v as PendencyOwner)}
        placeholder="Escolha"
        options={(Object.keys(PENDENCY_OWNER_LABEL) as PendencyOwner[]).map((k) => ({ value: k, label: PENDENCY_OWNER_LABEL[k] }))}
      />
      <Note>
        A tarefa para a partir de hoje e o prazo fica pausado. Quando a pendência for resolvida, ela volta para &quot;{STATE_LABEL[card.state]}&quot; com os dias úteis parados
        somados ao prazo.
      </Note>
    </FormDialog>
  );
}

/** Puts the task back to work: who solved the pendency, when and how. */
export function ResolvePendencyDialog({ card, onClose }: { card: Pick<ActivityCard, 'id' | 'site' | 'deliverable' | 'pendency' | 'dueDate'>; onClose: () => void }) {
  const toast = useToast();
  const resolve = useResolvePendency();
  const [solvedBy, setSolvedBy] = useState('');
  const [solvedOn, setSolvedOn] = useState(todayLocal());
  const [resolution, setResolution] = useState('');
  const p = card.pendency;
  const ready = solvedBy.trim().length >= 2 && solvedOn !== '' && resolution.trim().length >= 3;
  return (
    <FormDialog
      title="Resolver pendência"
      subtitle={`${card.site.siteCode} · ${card.deliverable.name}`}
      onClose={onClose}
      onSubmit={() =>
        resolve.mutate(
          { id: card.id, solvedBy: solvedBy.trim(), solvedOn, resolution: resolution.trim() },
          {
            onSuccess: (res) => {
              toast(`${card.site.siteCode}: pendência resolvida, voltou para "${STATE_LABEL[res.state]}".`);
              onClose();
            },
          },
        )
      }
      busy={resolve.isPending}
      error={resolve.error}
      submitLabel="Resolver e voltar"
      submitDisabled={!ready}
    >
      {p && (
        <Box sx={{ fontSize: 14, color: tokens.ink }}>
          <strong>{p.title}</strong>
        </Box>
      )}
      <Box sx={two}>
        <TextInput label="Quem resolveu?" value={solvedBy} onValueChange={setSolvedBy} placeholder="Nome da pessoa ou área" inputProps={{ maxLength: 160 }} />
        <TextInput label="Quando foi resolvida?" type="date" value={solvedOn} onValueChange={setSolvedOn} inputProps={{ max: todayLocal() }} />
      </Box>
      <TextArea label="Como foi resolvida?" value={resolution} onValueChange={setResolution} inputProps={{ maxLength: 2000 }} />
      {p && (
        <Note>
          A tarefa volta para &quot;{STATE_LABEL[p.returnsTo]}&quot;.{' '}
          {p.dueDateIfSolvedToday &&
            (p.dueDateIfSolvedToday === card.dueDate
              ? `O prazo continua ${formatDay(card.dueDate)}.`
              : `O prazo passa de ${formatDay(card.dueDate)} para ${formatDay(p.dueDateIfSolvedToday)}.`)}
        </Note>
      )}
    </FormDialog>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ fontSize: 13, color: tokens.label }}>
      <Box component="span" sx={{ color: tokens.muted }}>
        {label}:
      </Box>{' '}
      {children}
    </Box>
  );
}

/** Every pendency the task had: what, when, to whom; and who solved it, when and how. */
export function PendencyList({ items }: { items: Pendency[] }) {
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {items.map((p) => (
        <Box
          component="li"
          key={p.id}
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 0.5,
            py: 1.5,
            borderBottom: `1px solid ${tokens.lineSoft}`,
            '&:first-of-type': { pt: 0 },
            '&:last-of-type': { borderBottom: 0, pb: 0 },
          }}
        >
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <Box sx={{ fontSize: 14, fontWeight: 700, color: tokens.ink, overflowWrap: 'anywhere' }}>{p.title}</Box>
            <StatusChip label={p.open ? 'Aberta' : 'Resolvida'} tone={p.open ? 'red' : 'green'} />
          </Box>
          {p.description && <Box sx={{ fontSize: 13.5, color: tokens.label, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{p.description}</Box>}
          <Line label="Levantada em">
            {formatDay(p.raisedOn)}
            {p.openedBy && ` · registrada por ${p.openedBy}`}
          </Line>
          {p.reportedTo && <Line label="Reportada para">{p.reportedTo}</Line>}
          <Line label="Quem precisa resolver">{PENDENCY_OWNER_LABEL[p.owner]}</Line>
          {!p.open && (
            <>
              <Line label="Resolvida em">
                {formatDay(p.solvedOn)}
                {p.solvedBy && ` · por ${p.solvedBy}`}
              </Line>
              {p.resolution && <Line label="Como">{p.resolution}</Line>}
            </>
          )}
        </Box>
      ))}
    </Box>
  );
}
