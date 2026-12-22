import { Box, Button, CircularProgress, Dialog, IconButton, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, Download, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { PayoutDialog } from '@/features/finance/PayoutDialog';
import type { ClosingPreview, FinanceSummary, PayoutRow } from '@/features/finance/types';
import { formatDay, formatInt, formatMoney, formatMonth, todayLocal } from '@/lib/format';
import { api, ApiError, download, errorMessage } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatsRail, StatusChip } from '@/shared/ui/Feedback';
import { fieldError, TextInput } from '@/shared/ui/Fields';
import { PageHeading, Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { exportXlsx, sheet } from '@/shared/export/xlsx';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

type PartnerRow = FinanceSummary['partners'][number];

const muted = (text: string) => (
  <Box component="span" sx={{ color: tokens.muted }}>
    {text}
  </Box>
);

const partnerColumns: Column<PartnerRow>[] = [
  { key: 'name', header: 'Executor', primary: true, render: (p) => <CellTitle title={p.name} sub={p.active ? undefined : 'Inativo'} /> },
  {
    key: 'forecast',
    header: 'Previsto',
    align: 'right',
    render: (p) => (p.forecastCount ? <CellTitle title={formatMoney(p.forecastCents)} sub={`${p.forecastCount} doc.`} /> : muted('—')),
  },
  {
    key: 'receivable',
    header: 'A receber',
    align: 'right',
    render: (p) =>
      p.receivableCount ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 0.5 }}>
          <CellTitle title={formatMoney(p.receivableCents)} sub={`${p.receivableCount} doc.`} />
          {p.missingPrice > 0 && <StatusChip label={`${p.missingPrice} sem valor`} tone="yellow" />}
        </Box>
      ) : (
        muted('—')
      ),
  },
  { key: 'paid', header: 'Pago', align: 'right', render: (p) => (p.paidCents ? formatMoney(p.paidCents) : muted('—')) },
];

const payoutColumns: Column<PayoutRow>[] = [
  { key: 'partner', header: 'Executor', primary: true, render: (p) => <CellTitle title={p.partner.name} sub={formatMonth(p.month, true)} /> },
  { key: 'paid', header: 'Pago em', render: (p) => formatDay(p.paidOn) },
  { key: 'count', header: 'Documentos', align: 'right', render: (p) => formatInt(p.itemsCount) },
  { key: 'total', header: 'Valor', align: 'right', render: (p) => <strong>{formatMoney(p.totalCents)}</strong> },
];

function exportPartners(rows: PartnerRow[]) {
  return exportXlsx(
    [
      sheet({
        name: 'Por executor',
        rows,
        columns: [
          { header: 'Executor', value: (p) => p.name, width: 28 },
          { header: 'Ativo', value: (p) => p.active, width: 8 },
          { header: 'Previsto (R$)', value: (p) => p.forecastCents, format: 'money', width: 16 },
          { header: 'Previsto (documentos)', value: (p) => p.forecastCount, format: 'int', width: 14 },
          { header: 'A receber (R$)', value: (p) => p.receivableCents, format: 'money', width: 16 },
          { header: 'A receber (documentos)', value: (p) => p.receivableCount, format: 'int', width: 14 },
          { header: 'A receber sem valor', value: (p) => p.missingPrice, format: 'int', width: 14 },
          { header: 'Pago (R$)', value: (p) => p.paidCents, format: 'money', width: 16 },
        ],
      }),
    ],
    { fileName: 'financeiro-por-executor', title: 'Financeiro · por executor' },
  );
}

/** Financeiro (admin): what each executor has to receive, monthly closings and the export. */
export default function FinancePage() {
  const toast = useToast();
  const summary = useQuery({ queryKey: ['finance', 'summary'], queryFn: () => api.get<FinanceSummary>('/finance/summary') });
  const [month, setMonth] = useState('');
  const shownMonth = month || summary.data?.currentMonth || '';
  const payouts = useQuery({
    queryKey: ['finance', 'payouts', shownMonth],
    queryFn: () => api.get<{ items: PayoutRow[] }>('/finance/payouts', { month: shownMonth }),
    enabled: Boolean(shownMonth),
  });
  const [closing, setClosing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const exportMonth = async () => {
    setExporting(true);
    try {
      await download('/finance/export', { month: shownMonth }, `pagamentos-${shownMonth}.csv`);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="Administração"
        title="Financeiro"
        subtitle="O valor de cada documento fica no pipeline do projeto. Ele vira “a receber” quando o cliente aprova e é pago no fechamento do mês."
        actions={
          <Button variant="cta" startIcon={<CalendarCheck />} onClick={() => setClosing(true)} data-tour="finance-close">
            Fechar mês
          </Button>
        }
      />
      {summary.isPending ? (
        <LoadingBlock />
      ) : summary.isError ? (
        <ErrorBlock error={summary.error} onRetry={() => summary.refetch()} />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <StatsRail
            items={[
              { label: 'A receber', value: formatMoney(summary.data.totals.receivableCents), sub: 'aprovado pelo cliente, ainda não pago', color: tokens.primary },
              { label: 'Previsto', value: formatMoney(summary.data.totals.forecastCents), sub: 'atribuído, ainda não aprovado' },
              { label: 'Pago', value: formatMoney(summary.data.totals.paidCents), sub: 'em fechamentos' },
            ]}
          />
          {summary.data.unpricedSteps > 0 && (
            <Note tone="yellow">
              {summary.data.unpricedSteps} documento(s) no pipeline de projetos ativos estão sem valor. Defina em Projetos → Configuração → Pipeline de documentos; sem valor, o
              documento não entra no fechamento.
            </Note>
          )}
          <Panel tour="finance-partners">
            <PanelHead
              title="Por executor"
              actions={<ExportButton disabled={!summary.data.partners.length} onExport={() => exportPartners(summary.data.partners)} />}
            />
            <PanelBody flush>
              <DataTable ariaLabel="Valores por executor" columns={partnerColumns} rows={summary.data.partners} rowKey={(p) => p.id} empty={<EmptyState title="Nenhum executor ainda" />} />
            </PanelBody>
          </Panel>
          <Panel tour="finance-closings">
            <PanelHead
              title="Fechamentos"
              subtitle="Clique em um fechamento para ver os documentos ou cancelá-lo."
              actions={
                <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <Box sx={{ width: 170 }}>
                    <TextInput label="Mês" type="month" value={shownMonth} onValueChange={setMonth} />
                  </Box>
                  <Button
                    variant="outline"
                    startIcon={exporting ? <CircularProgress size={14} color="inherit" /> : <Download />}
                    disabled={exporting || !payouts.data?.items.length}
                    onClick={exportMonth}
                    sx={{ height: 40 }}
                  >
                    Exportar planilha
                  </Button>
                </Box>
              }
            />
            <PanelBody flush>
              {payouts.isPending ? (
                <LoadingBlock />
              ) : payouts.isError ? (
                <ErrorBlock error={payouts.error} onRetry={() => payouts.refetch()} />
              ) : (
                <DataTable
                  ariaLabel="Fechamentos do mês"
                  columns={payoutColumns}
                  rows={payouts.data.items}
                  rowKey={(p) => p.id}
                  onRowClick={(p) => setOpen(p.id)}
                  empty={<EmptyState title={`Nenhum fechamento em ${formatMonth(shownMonth, true)}`} />}
                />
              )}
            </PanelBody>
          </Panel>
        </Box>
      )}
      {closing && summary.data && (
        <CloseMonthDialog
          defaultMonth={summary.data.currentMonth}
          onClose={() => setClosing(false)}
          onClosed={(m) => {
            setMonth(m);
            setClosing(false);
          }}
        />
      )}
      {open && <PayoutDialog id={open} onClose={() => setOpen(null)} actions={(p) => <CancelPayout id={p.id} onDone={() => setOpen(null)} />} />}
    </>
  );
}

function useRefreshFinance() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['finance'] });
}

function CloseMonthDialog({ defaultMonth, onClose, onClosed }: { defaultMonth: string; onClose: () => void; onClosed: (month: string) => void }) {
  const toast = useToast();
  const refresh = useRefreshFinance();
  const [month, setMonth] = useState(defaultMonth);
  const [paidOn, setPaidOn] = useState(todayLocal());
  const [notes, setNotes] = useState('');
  const validMonth = /^\d{4}-\d{2}$/.test(month);
  const preview = useQuery({
    queryKey: ['finance', 'preview', month],
    queryFn: () => api.get<ClosingPreview>('/finance/closings/preview', { month }),
    enabled: validMonth,
    retry: false,
  });
  const close = useMutation({
    mutationFn: () => api.post<{ payouts: number; totalCents: number }>('/finance/closings', { month, paidOn, notes: notes || null }),
    onSuccess: async (r) => {
      await refresh();
      toast(`${formatMonth(month, true)} fechado: ${formatMoney(r.totalCents)} para ${r.payouts} executor(es).`);
      onClosed(month);
    },
  });
  const fe = close.error instanceof ApiError ? close.error.fieldErrors : undefined;
  const ready = validMonth && /^\d{4}-\d{2}-\d{2}$/.test(paidOn) && (preview.data?.partners.length ?? 0) > 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready && !close.isPending) close.mutate();
  };

  return (
    <Dialog open onClose={close.isPending ? undefined : onClose} PaperProps={{ sx: { maxWidth: 560, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby="close-month-title">
      <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2 }}>
          <Box>
            <Typography id="close-month-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
              Fechar mês
            </Typography>
            <Typography sx={{ color: tokens.muted, fontSize: 13.5, mt: 0.5 }}>
              Entram os documentos aprovados pelo cliente até o fim do mês que ainda não foram pagos, com o valor de hoje. Cada executor recebe um aviso.
            </Typography>
          </Box>
          <IconButton aria-label="Fechar" onClick={onClose} size="small" disabled={close.isPending}>
            <X size={18} />
          </IconButton>
        </Box>
        {close.isError && !fe && <Note tone="red">{errorMessage(close.error)}</Note>}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>
          <TextInput label="Mês" type="month" value={month} onValueChange={setMonth} error={fieldError(fe, 'month')} required />
          <TextInput label="Pago em" type="date" value={paidOn} onValueChange={setPaidOn} error={fieldError(fe, 'paidOn')} required />
        </Box>
        <TextInput label="Observação (opcional)" value={notes} onValueChange={setNotes} help="Ex.: PIX, transferência, número da nota." inputProps={{ maxLength: 500 }} />
        {preview.isFetching ? (
          <LoadingBlock label="Calculando" />
        ) : preview.isError ? (
          <Note tone="red">{errorMessage(preview.error)}</Note>
        ) : preview.data ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {preview.data.partners.length ? (
              <Box sx={{ border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radius}px` }}>
                {preview.data.partners.map((p) => (
                  <Box key={p.id} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, px: 2, py: 1.25, borderBottom: `1px solid ${tokens.line}`, fontSize: 14 }}>
                    <span>
                      {p.name} <Box component="span" sx={{ color: tokens.muted }}>· {p.count} doc.</Box>
                    </span>
                    <strong>{formatMoney(p.totalCents)}</strong>
                  </Box>
                ))}
                <Box sx={{ display: 'flex', justifyContent: 'space-between', px: 2, py: 1.25, fontWeight: 800 }}>
                  <span>Total</span>
                  <span>{formatMoney(preview.data.totalCents)}</span>
                </Box>
              </Box>
            ) : (
              <Note tone="info">Nada a fechar em {formatMonth(month, true)}: não há documentos aprovados pelo cliente, com valor, ainda não pagos.</Note>
            )}
            {preview.data.alreadyClosed > 0 && <Note tone="info">{preview.data.alreadyClosed} executor(es) já têm fechamento neste mês e ficam de fora.</Note>}
            {preview.data.missingPrice > 0 && (
              <Note tone="yellow">{preview.data.missingPrice} documento(s) aprovado(s) estão sem valor no projeto e ficam para um próximo fechamento.</Note>
            )}
          </Box>
        ) : null}
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.25, borderTop: `1px solid ${tokens.line}`, pt: 2.5 }}>
          <Button variant="outline" onClick={onClose} disabled={close.isPending}>
            Voltar
          </Button>
          <Button type="submit" variant="cta" disabled={!ready || close.isPending} startIcon={close.isPending ? <CircularProgress size={14} color="inherit" /> : <CalendarCheck />}>
            {close.isPending ? 'Fechando' : 'Fechar e registrar pagamento'}
          </Button>
        </Box>
      </Box>
    </Dialog>
  );
}

function CancelPayout({ id, onDone }: { id: string; onDone: () => void }) {
  const toast = useToast();
  const refresh = useRefreshFinance();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const cancel = useMutation({
    mutationFn: () => api.post(`/finance/payouts/${id}/cancel`, { reason }),
    onSuccess: async () => {
      await refresh();
      toast('Fechamento cancelado. Os documentos voltaram para “a receber”.');
      onDone();
    },
  });
  if (!asking)
    return (
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 2.5 }}>
        <Button variant="link" onClick={() => setAsking(true)} sx={{ color: tokens.danger }}>
          Cancelar este fechamento
        </Button>
      </Box>
    );
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mt: 2.5, pt: 2.5, borderTop: `1px solid ${tokens.line}` }}>
      {cancel.isError && <Note tone="red">{errorMessage(cancel.error)}</Note>}
      <TextInput label="Motivo do cancelamento" value={reason} onValueChange={setReason} help="O executor recebe o aviso com este motivo." inputProps={{ maxLength: 500 }} autoFocus />
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.25 }}>
        <Button variant="outline" onClick={() => setAsking(false)} disabled={cancel.isPending}>
          Voltar
        </Button>
        <Button variant="danger" disabled={!reason.trim() || cancel.isPending} onClick={() => cancel.mutate()}>
          {cancel.isPending ? 'Cancelando' : 'Cancelar fechamento'}
        </Button>
      </Box>
    </Box>
  );
}
