import { Box, Dialog, IconButton, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

import { formatDateShort, formatDay, formatMoney, formatMonth } from '@/lib/format';
import { api } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import type { FinanceItem, PayoutDetail } from './types';

export const itemColumns: Column<FinanceItem>[] = [
  { key: 'doc', header: 'Documento', primary: true, render: (i) => <CellTitle title={`${i.siteCode} · ${i.deliverable}`} sub={i.project} /> },
  { key: 'approved', header: 'Aprovado pelo cliente', render: (i) => formatDateShort(i.clientApprovedAt) },
  { key: 'amount', header: 'Valor', align: 'right', render: (i) => (i.amountCents ? formatMoney(i.amountCents) : <Box component="span" sx={{ color: tokens.muted }}>Sem valor</Box>) },
];

/** One monthly closing with its documents (admin and the executor it belongs to). */
export function PayoutDialog({ id, onClose, actions }: { id: string; onClose: () => void; actions?: (p: PayoutDetail) => ReactNode }) {
  const payout = useQuery({ queryKey: ['finance', 'payout', id], queryFn: () => api.get<PayoutDetail>(`/finance/payouts/${id}`) });
  return (
    <Dialog open onClose={onClose} PaperProps={{ sx: { maxWidth: 720, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby="payout-title">
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, mb: 2 }}>
        <Box>
          <Typography id="payout-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
            {payout.data ? `Fechamento de ${formatMonth(payout.data.month, true)}` : 'Fechamento'}
          </Typography>
          {payout.data && (
            <Typography sx={{ color: tokens.muted, fontSize: 13.5, mt: 0.5 }}>
              {payout.data.partner.name} · pago em {formatDay(payout.data.paidOn)} · {formatMoney(payout.data.totalCents)} por {payout.data.itemsCount} documento(s)
              {payout.data.notes ? ` · ${payout.data.notes}` : ''}
            </Typography>
          )}
        </Box>
        <IconButton aria-label="Fechar" onClick={onClose} size="small">
          <X size={18} />
        </IconButton>
      </Box>
      {payout.isPending ? (
        <LoadingBlock />
      ) : payout.isError ? (
        <ErrorBlock error={payout.error} onRetry={() => payout.refetch()} />
      ) : (
        <>
          <DataTable ariaLabel="Documentos do fechamento" columns={itemColumns} rows={payout.data.items} rowKey={(i) => i.activityId} />
          {actions?.(payout.data)}
        </>
      )}
    </Dialog>
  );
}
