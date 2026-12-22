import { Box } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { exportMyFinance } from '@/features/finance/export';
import { itemColumns, PayoutDialog } from '@/features/finance/PayoutDialog';
import type { MyFinance } from '@/features/finance/types';
import { formatDay, formatInt, formatMoney, formatMonth } from '@/lib/format';
import { api } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatsRail } from '@/shared/ui/Feedback';
import { PageHeading, Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

type PayoutSummary = MyFinance['payouts'][number];

const payoutColumns: Column<PayoutSummary>[] = [
  { key: 'month', header: 'Mês', primary: true, render: (p) => <CellTitle title={formatMonth(p.month, true)} sub={`${p.itemsCount} documento(s)`} /> },
  { key: 'paid', header: 'Pago em', render: (p) => formatDay(p.paidOn) },
  { key: 'total', header: 'Valor', align: 'right', render: (p) => <strong>{formatMoney(p.totalCents)}</strong> },
];

/**
 * "Meu painel": what the executor has to receive and how their work is going, only their own data.
 * Values come from the price of each document in the project; a document counts once the client
 * approves it, and the monthly closing pays it.
 */
export default function PartnerDashboardPage() {
  const navigate = useNavigate();
  const [open, setOpen] = useState<string | null>(null);
  const data = useQuery({ queryKey: ['finance', 'me'], queryFn: () => api.get<MyFinance>('/finance/me') });

  return (
    <>
      <PageHeading
        eyebrow="Meu painel"
        title="Valores e produção"
        subtitle="Um documento entra em “a receber” quando o cliente aprova. No fechamento do mês, ele é pago e passa para “recebido”."
        actions={
          <ExportButton
            size="medium"
            disabled={!data.data || (!data.data.receivable.length && !data.data.payouts.length)}
            onExport={() => exportMyFinance(data.data!)}
          />
        }
      />
      {data.isPending ? (
        <LoadingBlock />
      ) : data.isError ? (
        <ErrorBlock error={data.error} onRetry={() => data.refetch()} />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <StatsRail
            items={[
              {
                label: 'A receber',
                value: formatMoney(data.data.money.receivableCents),
                sub: `${formatInt(data.data.money.receivableCount)} documento(s) aprovado(s) pelo cliente`,
                color: tokens.primary,
              },
              {
                label: 'Previsto',
                value: formatMoney(data.data.money.forecastCents),
                sub: `${formatInt(data.data.money.forecastCount)} documento(s) em andamento`,
              },
              { label: 'Recebido', value: formatMoney(data.data.money.receivedCents), sub: `${data.data.payouts.length} fechamento(s)` },
            ]}
          />
          {data.data.money.forecastUnpriced > 0 && (
            <Note tone="info">
              {data.data.money.forecastUnpriced} documento(s) seu(s) ainda não têm valor definido no projeto e contam como zero no previsto.
            </Note>
          )}
          <StatsRail
            items={[
              { label: 'Para fazer', value: formatInt(data.data.work.todo), sub: data.data.work.late ? `${data.data.work.late} atrasada(s)` : 'nenhuma atrasada', color: data.data.work.late ? tokens.danger : undefined },
              { label: 'Em revisão', value: formatInt(data.data.work.inReview) },
              { label: 'Com o cliente', value: formatInt(data.data.work.withClient) },
              { label: 'Aprovadas pelo cliente', value: formatInt(data.data.work.clientApproved), sub: `${data.data.work.approvedThisMonth} neste mês` },
            ]}
          />
          <Panel tour="partner-receivable">
            <PanelHead title="A receber" subtitle="Documentos aprovados pelo cliente que ainda não entraram em um fechamento." />
            <PanelBody flush>
              <DataTable
                ariaLabel="Documentos a receber"
                columns={itemColumns}
                rows={data.data.receivable}
                rowKey={(i) => i.activityId}
                onRowClick={(i) => navigate(`/parceiro/atividades/${i.activityId}`)}
                empty={<EmptyState title="Nada a receber agora">Assim que o cliente aprovar um documento seu, ele aparece aqui.</EmptyState>}
              />
            </PanelBody>
          </Panel>
          <Panel tour="partner-payments">
            <PanelHead title="Pagamentos recebidos" subtitle="Um fechamento por mês. Clique para ver os documentos pagos." />
            <PanelBody flush>
              <DataTable
                ariaLabel="Pagamentos recebidos"
                columns={payoutColumns}
                rows={data.data.payouts}
                rowKey={(p) => p.id}
                onRowClick={(p) => setOpen(p.id)}
                empty={<EmptyState title="Nenhum pagamento ainda" />}
              />
            </PanelBody>
          </Panel>
        </Box>
      )}
      {open && <PayoutDialog id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
