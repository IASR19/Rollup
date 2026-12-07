import { ExcelPanel } from '@/features/pmo/ExcelPanel';
import { PageHeading } from '@/shared/ui/Layout';

/** PMO home: the Painel of the PMO sheet as in Excel (esteira SN and AS, with its slicers), read-only. */
export default function PmoHomePage() {
  return (
    <>
      <PageHeading eyebrow="Acompanhamento" title="Painel PMO" subtitle="A esteira SN e AS como no Painel da planilha do PMO, com as mesmas segmentações para filtrar." />
      <ExcelPanel />
    </>
  );
}
