import { Box } from '@mui/material';

import { ProjectExecutorsPanel } from '@/features/projects/ProjectExecutorsPanel';
import type { ProjectDetail } from '@/features/projects/types';
import { formatDay, formatInt, formatMonth } from '@/lib/format';
import { StatusChip } from '@/shared/ui/Feedback';
import { Between, Panel, PanelBody, PanelHead, TwoCol } from '@/shared/ui/Layout';
import { tokens } from '@/theme/tokens';

function Labels({ items, empty }: { items: { id: string; label: string; active: boolean }[]; empty: string }) {
  const active = items.filter((i) => i.active);
  if (!active.length) return <Box sx={{ fontSize: 13, color: tokens.muted }}>{empty}</Box>;
  return (
    <Box component="ul" sx={{ m: 0, pl: 2.25, display: 'flex', flexDirection: 'column', gap: 0.5, fontSize: 13.5 }}>
      {active.map((i) => (
        <li key={i.id}>{i.label}</li>
      ))}
    </Box>
  );
}

/**
 * The project's configuration for the PMO: the same facts as the admin's editors, read-only and
 * without the documents' prices (the API does not even send them to the PMO).
 */
export function SettingsView({ project }: { project: ProjectDetail }) {
  return (
    <TwoCol ratio="1.2fr 1fr">
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }}>
        <Panel>
          <PanelHead title="Dados do projeto" />
          <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Between label="Cliente" value={project.clientName} />
            <Between label="Apelido (o que os executores veem)" value={project.nickname} />
            <Between label="Fornecedor" value={project.vendorName ?? '—'} />
            <Between label="Período" value={project.startDate ? `${formatDay(project.startDate)} a ${formatDay(project.endDate)}` : '—'} />
            <Between label="Situação" value={<StatusChip label={project.active ? 'Ativo' : 'Encerrado'} tone={project.active ? 'green' : 'neutral'} />} />
            {project.notes && <Box sx={{ fontSize: 13, color: tokens.label, borderTop: `1px solid ${tokens.lineSoft}`, pt: 1.25 }}>{project.notes}</Box>}
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHead title="Pipeline" subtitle="Os documentos de cada site, na ordem de produção, com o prazo em dias úteis." />
          <PanelBody flush>
            {project.pipeline.map((p, i) => (
              <Box
                key={p.id}
                sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2.5, py: 1.25, borderBottom: `1px solid ${tokens.lineSoft}`, '&:last-of-type': { borderBottom: 0 } }}
              >
                <Box sx={{ width: 22, fontFamily: tokens.fontDisplay, fontWeight: 800, fontSize: 12, color: tokens.subtle }}>{String(i + 1).padStart(2, '0')}</Box>
                <Box sx={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 13.5 }}>{p.name}</Box>
                <Box sx={{ fontSize: 13, color: tokens.label, fontVariantNumeric: 'tabular-nums' }}>
                  {p.slaBusinessDays === 1 ? '1 dia útil' : `${formatInt(p.slaBusinessDays)} dias úteis`}
                </Box>
              </Box>
            ))}
          </PanelBody>
        </Panel>
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }}>
        <ProjectExecutorsPanel key={project.id} projectId={project.id} canEdit={false} />
        <Panel>
          <PanelHead title="Metas mensais" />
          <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {project.targets.length ? (
              project.targets.map((t) => <Between key={t.id} label={formatMonth(t.month, true)} value={t.siteCount === 1 ? '1 site' : `${formatInt(t.siteCount)} sites`} />)
            ) : (
              <Box sx={{ fontSize: 13, color: tokens.muted }}>Nenhuma meta definida.</Box>
            )}
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHead title="Categorias de reprovação" />
          <PanelBody>
            <Labels items={project.rejectionCategories} empty="Nenhuma categoria." />
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHead title="Campos de anexo" />
          <PanelBody>
            <Labels items={project.attachmentFields} empty="Nenhum campo." />
          </PanelBody>
        </Panel>
        {project.pipeline.map((p) => {
          const items = project.checklist.filter((c) => c.deliverableTypeId === p.deliverableTypeId);
          return items.some((c) => c.active) ? (
            <Panel key={p.id}>
              <PanelHead title={`Checklist · ${p.name}`} subtitle="O que o revisor confere antes de aprovar ou reprovar." />
              <PanelBody>
                <Labels items={items} empty="" />
              </PanelBody>
            </Panel>
          ) : null;
        })}
      </Box>
    </TwoCol>
  );
}
