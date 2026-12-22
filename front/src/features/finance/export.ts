import { type ExportColumn, exportXlsx, sheet } from '@/shared/export/xlsx';

import type { FinanceItem, MyFinance } from './types';

export const FINANCE_ITEM_COLUMNS: ExportColumn<FinanceItem>[] = [
  { header: 'Sigla do site', value: (i) => i.siteCode, width: 13 },
  { header: 'Documento', value: (i) => i.deliverable, width: 22 },
  { header: 'Projeto', value: (i) => i.project, width: 22 },
  { header: 'Aprovado pelo cliente em', value: (i) => i.clientApprovedAt, format: 'day', width: 16 },
  { header: 'Valor (R$)', value: (i) => i.amountCents, format: 'money', width: 14 },
];

type Payout = MyFinance['payouts'][number];

/** "Meu painel" of the executor: what is to receive and the payments received. */
export function exportMyFinance(data: MyFinance) {
  return exportXlsx(
    [
      sheet({ name: 'A receber', columns: FINANCE_ITEM_COLUMNS, rows: data.receivable }),
      sheet<Payout>({
        name: 'Pagamentos recebidos',
        rows: data.payouts,
        columns: [
          { header: 'Mês', value: (p) => p.month, format: 'month', width: 10 },
          { header: 'Pago em', value: (p) => p.paidOn, format: 'day', width: 12 },
          { header: 'Documentos', value: (p) => p.itemsCount, format: 'int', width: 12 },
          { header: 'Valor (R$)', value: (p) => p.totalCents, format: 'money', width: 14 },
        ],
      }),
    ],
    { fileName: 'meus-valores', title: 'Meu painel · valores' },
  );
}
