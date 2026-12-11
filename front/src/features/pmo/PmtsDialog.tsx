import { Box, Button, Dialog, IconButton, Typography } from '@mui/material';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { useArea } from '@/context/area';
import { formatDateShort, formatInt, formatMonth } from '@/lib/format';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { tokens } from '@/theme/tokens';

import { executiveProjectText } from './executiveProject';
import { lightTone, NEXT_STEP_LABEL, PO_LABEL, type PmoScope, type PoKey, type PmoSite, scopeGroups, STATUS_LABEL } from './types';

const PO_FIELD: Record<PoKey, keyof PmoSite> = {
  equipment: 'poEquipment',
  survey: 'poSurvey',
  project: 'poProject',
  installer: 'poInstaller',
  integrator: 'poIntegrator',
};

export function PoChip({ value }: { value: string | null | undefined }) {
  if (value === 'OK') return <StatusChip label="OK" tone="green" />;
  if (value === 'NOK') return <StatusChip label="Sem PO" tone="red" />;
  return <StatusChip label="Não informado" />;
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v !== null && v !== undefined && v !== '');
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '170px 1fr' }, columnGap: 2, rowGap: 0.75, fontSize: 13.5 }}>
      {shown.map(([k, v]) => (
        <Box key={k} sx={{ display: 'contents' }}>
          <Box component="dt" sx={{ color: tokens.muted }}>
            {k}
          </Box>
          <Box component="dd" sx={{ m: 0, color: tokens.ink, mb: { xs: 0.75, sm: 0 }, overflowWrap: 'anywhere' }}>
            {v}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** Every filled scope column of the sheet, by group. */
export function ScopeFacts({ scope }: { scope: PmoScope }) {
  const groups = scopeGroups(scope);
  if (!groups.length) return <Box sx={{ fontSize: 13.5, color: tokens.muted }}>A planilha não traz o escopo deste PMTS.</Box>;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {groups.map((g) => (
        <Box key={g.title}>
          <Box sx={{ fontSize: 12.5, fontWeight: 700, color: tokens.ink, mb: 0.5 }}>{g.title}</Box>
          <Facts items={g.items} />
        </Box>
      ))}
    </Box>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <Box component="section" sx={{ mt: 2.5 }}>
    <Typography component="h3" sx={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase', color: tokens.muted, mb: 1 }}>
      {title}
    </Typography>
    {children}
  </Box>
);

/** Everything the PMO sheet says about one PMTS. */
export function PmtsDialog({ site, projectName, onClose }: { site: PmoSite; projectName?: string; onClose: () => void }) {
  const { base } = useArea();
  return (
    <Dialog open onClose={onClose} PaperProps={{ sx: { maxWidth: 680, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby="pmts-title">
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography id="pmts-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
            {site.pmts}
            {site.siteCode ? ` · ${site.siteCode}` : ''}
          </Typography>
          <Typography sx={{ color: tokens.muted, fontSize: 13.5, mt: 0.5 }}>{[site.name, [site.city, site.uf].filter(Boolean).join('/')].filter(Boolean).join(' — ')}</Typography>
          <Box sx={{ display: 'flex', gap: 0.75, mt: 1, flexWrap: 'wrap' }}>
            {site.kind && <StatusChip label={site.kind === 'SN' ? 'SN · site novo' : 'AS · site existente'} tone="blue" />}
            {site.light && <StatusChip label={`Farol ${site.light.toLowerCase()}`} tone={lightTone(site.light)} />}
            {!site.inSheet && <StatusChip label="Saiu da planilha" tone="yellow" />}
            {site.status && projectName && (
              <StatusChip label={`${STATUS_LABEL[site.status]} em ${projectName}`} tone={site.status === 'SYNCED' ? 'green' : site.status === 'NEW' ? 'neutral' : 'yellow'} />
            )}
          </Box>
        </Box>
        <IconButton aria-label="Fechar" onClick={onClose} size="small">
          <X size={18} />
        </IconButton>
      </Box>

      {site.changes.length > 0 && (
        <Note tone="yellow" sx={{ mt: 2 }}>
          Mudou desde que foi trazido: {site.changes.join(', ')}.
        </Note>
      )}

      <Section title="Andamento">
        <Facts
          items={[
            ['Meta', site.metaMonth ? formatMonth(site.metaMonth, true) : 'Sem meta'],
            ['Etapa', site.stage],
            ['O que falta para nós', site.nextStep ? NEXT_STEP_LABEL[site.nextStep] : null],
            [
              'Projeto executivo',
              site.nextStep === 'SOLUTION'
                ? (() => {
                    const t = executiveProjectText(site.executiveProject);
                    return `${t.label} (${t.help.toLowerCase()}) · ${t.who}`;
                  })()
                : null,
            ],
            ['Dias na etapa', site.daysInStage === null ? null : formatInt(site.daysInStage)],
            ['Onda', site.reference],
            ['Empresa do projeto', site.projectVendor],
            ['Mudou em', formatDateShort(site.changedAt)],
          ]}
        />
      </Section>

      <Section title="Pedidos de compra (PO)">
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(118px, 1fr))', gap: 1 }}>
          {(Object.keys(PO_LABEL) as PoKey[]).map((k) => (
            <Box
              key={k}
              sx={{
                border: `1px solid ${k === 'project' ? tokens.ink : tokens.line}`,
                borderRadius: '8px',
                p: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 0.5,
                alignItems: 'flex-start',
              }}
            >
              <Box sx={{ fontSize: 12, color: tokens.muted }}>{PO_LABEL[k]}</Box>
              <PoChip value={site[PO_FIELD[k]] as string | null} />
            </Box>
          ))}
        </Box>
      </Section>

      <Section title="Escopo">
        <ScopeFacts scope={site.scope} />
      </Section>

      <Section title="Local">
        <Facts
          items={[
            ['Regional', site.region],
            ['Detentora', site.towerOwner],
            ['Coordenadas', site.latitude !== null && site.longitude !== null ? `${site.latitude}, ${site.longitude}` : null],
          ]}
        />
      </Section>

      {site.projects.length > 0 && (
        <Section title="Nos projetos">
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            {site.projects.map((p) => (
              <Button key={p.id} component={Link} to={`${base}/projetos/${p.id}?search=${encodeURIComponent(site.pmts)}`} variant="outline" size="small">
                {p.name}
              </Button>
            ))}
          </Box>
        </Section>
      )}
    </Dialog>
  );
}
