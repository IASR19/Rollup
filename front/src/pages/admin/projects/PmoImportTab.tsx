import { Box, Button } from '@mui/material';
import { ChartColumnBig } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link as RouterLink, useOutletContext } from 'react-router-dom';

import { MonthBar } from '@/features/pmo/charts';
import { PmoSlicerBar, PmtsPicker } from '@/features/pmo/PmtsPicker';
import { single } from '@/features/pmo/slicers';
import { usePmtsPicker } from '@/features/pmo/usePmtsPicker';
import { formatDateShort, todayLocal } from '@/lib/format';
import { Note } from '@/shared/ui/Feedback';
import { Panel } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';

import type { ProjectOutletContext } from './ProjectLayout';

/** The stage the team pulls most often: the solution (WR) still to be made. */
const DEFAULT_STAGE = /WR PENDENTE/i;

/**
 * Importar do Painel PMO: the PMTS of the latest PMO sheet, compared with this project. The admin
 * filters (it opens on the "WR pendente" stage when the sheet has it), selects all of the filter or
 * one by one, and brings them in as sites with the whole scope of the sheet.
 */
export default function PmoImportTab() {
  const { project } = useOutletContext<ProjectOutletContext>();
  const picker = usePmtsPicker(project.id);
  const { summary, options } = picker;
  const currentMonth = todayLocal().slice(0, 7);

  // Once, when the stages are known: start on "WR pendente" (the user can change or clear it).
  const defaulted = useRef(false);
  useEffect(() => {
    if (defaulted.current || !options) return;
    defaulted.current = true;
    const wr = options.stages.find((b) => b.key && DEFAULT_STAGE.test(b.key));
    if (wr?.key) picker.set('stage', wr.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options]);

  if (summary.isPending) return <LoadingBlock />;
  if (summary.isError) return <ErrorBlock error={summary.error} onRetry={() => summary.refetch()} />;
  const s = summary.data;
  if (!s.lastImport) {
    return (
      <Panel>
        <EmptyState
          title="Nenhuma planilha do PMO importada ainda."
          action={
            <Button variant="cta" component={RouterLink} to="/admin/pmo" startIcon={<ChartColumnBig size={16} />}>
              Ir para o Painel PMO
            </Button>
          }
        >
          Importe a planilha diária no Painel PMO; depois escolha aqui os PMTS que viram sites deste projeto.
        </EmptyState>
      </Panel>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      {!project.active && <Note tone="yellow">Este projeto está encerrado.</Note>}
      <PmoSlicerBar picker={picker} />
      <MonthBar months={s.months} value={single(picker.filters.slicers.metaMonth)} current={currentMonth} onChange={(m) => picker.setSlicer('metaMonth', m ? [m] : [])} />
      <PmtsPicker
        picker={picker}
        projectName={project.name}
        title="PMTS do Painel PMO"
        subtitle={`Planilha ${s.lastImport.fileName}, importada em ${formatDateShort(s.lastImport.createdAt)}. Filtre, selecione e traga: só os novos e os que mudaram podem ser trazidos.`}
      />
    </Box>
  );
}
