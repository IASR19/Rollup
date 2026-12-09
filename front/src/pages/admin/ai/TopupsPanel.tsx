import { Box, Button } from '@mui/material';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { formatUsd, parseUsd } from '@/features/ai-admin/format';
import { useAiTopups, useCreateTopup, useDeleteTopup } from '@/features/ai-admin/queries';
import type { AiTopup } from '@/features/ai-admin/types';
import { formatDay, todayLocal } from '@/lib/format';
import { errorMessage } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note } from '@/shared/ui/Feedback';
import { TextArea, TextInput } from '@/shared/ui/Fields';
import { Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';

import { DialogShell } from './DialogShell';

/** Credits bought at Anthropic: the balance is the sum of these minus what the analyses cost. */
export function TopupsPanel() {
  const topups = useAiTopups();
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<AiTopup | null>(null);

  const columns: Column<AiTopup>[] = [
    { key: 'date', header: 'Data', primary: true, render: (t) => <CellTitle title={formatDay(t.date)} sub={t.createdByName ? `por ${t.createdByName}` : undefined} /> },
    { key: 'amount', header: 'Valor', align: 'right', render: (t) => <strong>{formatUsd(t.amountMicroUsd)}</strong> },
    { key: 'note', header: 'Observação', render: (t) => t.note ?? '—' },
    {
      key: 'del',
      header: '',
      align: 'right',
      render: (t) => (
        <Button variant="outline" size="small" startIcon={<Trash2 size={14} />} onClick={() => setRemoving(t)} aria-label={`Excluir recarga de ${formatDay(t.date)}`}>
          Excluir
        </Button>
      ),
    },
  ];

  return (
    <Panel>
      <PanelHead
        title="Recargas"
        subtitle={topups.data ? `Total recarregado: ${formatUsd(topups.data.totalMicroUsd)}` : 'Créditos comprados na Anthropic.'}
        actions={
          <Button variant="cta" startIcon={<Plus />} onClick={() => setCreating(true)}>
            Registrar recarga
          </Button>
        }
      />
      <PanelBody flush>
        {topups.isPending ? (
          <LoadingBlock />
        ) : topups.isError ? (
          <ErrorBlock error={topups.error} onRetry={() => topups.refetch()} />
        ) : (
          <DataTable ariaLabel="Recargas" columns={columns} rows={topups.data.items} rowKey={(t) => t.id} empty="Nenhuma recarga registrada." />
        )}
      </PanelBody>
      {creating && <NewTopupDialog onClose={() => setCreating(false)} />}
      {removing && <DeleteTopupDialog topup={removing} onClose={() => setRemoving(null)} />}
    </Panel>
  );
}

function NewTopupDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const create = useCreateTopup();
  const [date, setDate] = useState(todayLocal());
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const micro = parseUsd(amount);
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  return (
    <DialogShell
      id="topup-title"
      title="Registrar recarga"
      intro="Informe o valor em dólares, como aparece na fatura da Anthropic."
      submitLabel="Registrar"
      busy={create.isPending}
      canSubmit={micro !== null && validDate}
      onClose={onClose}
      onSubmit={() =>
        create.mutate(
          { date, amountMicroUsd: micro!, ...(note.trim() ? { note: note.trim() } : {}) },
          {
            onSuccess: () => {
              toast('Recarga registrada.');
              onClose();
            },
          },
        )
      }
    >
      {create.isError && <Note tone="red">{errorMessage(create.error)}</Note>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>
        <TextInput label="Data" type="date" value={date} onValueChange={setDate} required />
        <TextInput
          label="Valor (US$)"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onValueChange={setAmount}
          error={amount && micro === null ? 'Informe um valor maior que zero.' : null}
          help={micro !== null ? `Vai registrar ${formatUsd(micro)}.` : 'Ex.: 100,00 ou 1,250.00 (como no Console da Anthropic)'}
          required
        />
      </Box>
      <TextArea label="Observação (opcional)" rows={2} value={note} onValueChange={setNote} inputProps={{ maxLength: 200 }} />
    </DialogShell>
  );
}

function DeleteTopupDialog({ topup, onClose }: { topup: AiTopup; onClose: () => void }) {
  const toast = useToast();
  const remove = useDeleteTopup();
  const [reason, setReason] = useState('');
  return (
    <DialogShell
      id="topup-delete-title"
      title="Excluir recarga"
      intro={`${formatUsd(topup.amountMicroUsd)} de ${formatDay(topup.date)}. O saldo diminui esse valor e a exclusão fica registrada.`}
      submitLabel="Excluir recarga"
      danger
      busy={remove.isPending}
      canSubmit={reason.trim().length >= 3}
      onClose={onClose}
      onSubmit={() =>
        remove.mutate(
          { id: topup.id, reason: reason.trim() },
          {
            onSuccess: () => {
              toast('Recarga excluída.');
              onClose();
            },
          },
        )
      }
    >
      {remove.isError && <Note tone="red">{errorMessage(remove.error)}</Note>}
      <TextArea label="Motivo da exclusão" rows={2} value={reason} onValueChange={setReason} inputProps={{ maxLength: 500 }} required />
    </DialogShell>
  );
}
