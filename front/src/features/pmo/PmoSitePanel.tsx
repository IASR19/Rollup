import { Box, Button } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import { useArea } from '@/context/area';
import { formatDateShort, formatInt, formatMonth } from '@/lib/format';
import { api } from '@/shared/api/client';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { tokens } from '@/theme/tokens';

import { Facts, PoChip, ScopeFacts } from './PmtsDialog';
import { lightTone, NEXT_STEP_LABEL, PO_LABEL, type PmoSite, type PoKey } from './types';

type PmoOfSite = Omit<PmoSite, 'id' | 'projects' | 'status' | 'siteId' | 'changedAt' | 'work' | 'internal'> & { syncedAt: string; outdated: boolean };

const PO_FIELD: Record<PoKey, keyof PmoOfSite> = {
  equipment: 'poEquipment',
  survey: 'poSurvey',
  project: 'poProject',
  installer: 'poInstaller',
  integrator: 'poIntegrator',
};

/** What the PMO sheet says about a site brought from it (nothing when it did not come from it). */
export function PmoSitePanel({ siteId }: { siteId: string }) {
  const { base } = useArea();
  const pmo = useQuery({ queryKey: ['pmo', 'by-site', siteId], queryFn: () => api.get<{ pmo: PmoOfSite | null }>(`/pmo/by-site/${siteId}`) });
  const p = pmo.data?.pmo;
  if (!p) return null;
  return (
    <Panel>
      <PanelHead title="Planilha do PMO" subtitle={`PMTS ${p.pmts} · trazido em ${formatDateShort(p.syncedAt)}`} />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
          {p.kind && <StatusChip label={p.kind === 'SN' ? 'SN · site novo' : 'AS · site existente'} tone="blue" />}
          {p.light && <StatusChip label={`Farol ${p.light.toLowerCase()}`} tone={lightTone(p.light)} />}
          {!p.inSheet && <StatusChip label="Saiu da planilha" tone="yellow" />}
        </Box>
        {p.outdated && (
          <Note tone="yellow">
            A planilha mudou desde que este site foi trazido{p.changes.length ? ` (${p.changes.join(', ')})` : ''}.{' '}
            <Box component={Link} to={`${base}/pmo`} sx={{ color: tokens.primary }}>
              Atualizar no Painel PMO
            </Box>
          </Note>
        )}
        <Facts
          items={[
            ['Meta do PMO', p.metaMonth ? formatMonth(p.metaMonth, true) : 'Sem meta'],
            ['Etapa', p.stage],
            ['O que falta para nós', p.nextStep ? NEXT_STEP_LABEL[p.nextStep] : null],
            ['Dias na etapa', p.daysInStage === null ? null : formatInt(p.daysInStage)],
            ['Onda', p.reference],
          ]}
        />
        <ScopeFacts scope={p.scope} />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {(Object.keys(PO_LABEL) as PoKey[]).map((k) => (
            <Box key={k} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: 12.5, color: tokens.muted }}>
              PO {PO_LABEL[k].toLowerCase()} <PoChip value={p[PO_FIELD[k]] as string | null} />
            </Box>
          ))}
        </Box>
        <Button component={Link} to={`${base}/pmo`} variant="outline" size="small" sx={{ alignSelf: 'flex-start' }}>
          Abrir o Painel PMO
        </Button>
      </PanelBody>
    </Panel>
  );
}
