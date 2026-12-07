import { Box, Tab, Tabs } from '@mui/material';
import { ArrowLeft, EyeOff } from 'lucide-react';
import { Link as RouterLink, Outlet, useLocation, useParams } from 'react-router-dom';

import { useProject } from '@/features/projects/queries';
import type { ProjectDetail } from '@/features/projects/types';
import { formatInt } from '@/lib/format';
import { StatusChip } from '@/shared/ui/Feedback';
import { PageHeading } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

export interface ProjectOutletContext {
  project: ProjectDetail;
}

const TABS = [
  { to: '', label: 'Sites' },
  { to: 'importar', label: 'Importar planilha' },
  { to: 'pmo', label: 'Importar do Painel PMO' },
  { to: 'configuracao', label: 'Configuração' },
];

export default function ProjectLayout() {
  const { projectId = '' } = useParams();
  const location = useLocation();
  const project = useProject(projectId);
  const base = `/admin/projetos/${projectId}`;
  const current = TABS.findIndex((t) => t.to && location.pathname.startsWith(`${base}/${t.to}`));
  const tab = current < 0 ? 0 : current;

  if (project.isPending) return <LoadingBlock />;
  if (project.isError) return <ErrorBlock error={project.error} onRetry={() => project.refetch()} />;
  const p = project.data;

  return (
    <>
      <Box
        component={RouterLink}
        to="/admin/projetos"
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.75,
          fontSize: 13,
          color: tokens.muted,
          textDecoration: 'none',
          mb: 1.5,
          '&:hover': { color: tokens.primary },
        }}
      >
        <ArrowLeft size={15} /> Projetos
      </Box>
      <PageHeading
        eyebrow={p.clientName}
        title={
          <Box
            component="span"
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 1.25,
              flexWrap: 'wrap',
            }}
          >
            {p.name}
            {p.confidential && (
              <StatusChip
                tone="yellow"
                label={
                  <>
                    <EyeOff size={13} /> Confidencial · executores veem “{p.nickname}”
                  </>
                }
              />
            )}
            {!p.active && <StatusChip label="Encerrado" />}
          </Box>
        }
        subtitle={`${formatInt(p.siteCount)} sites · pipeline ${p.pipeline.map((d) => d.name).join(' → ')}`}
      />
      <Tabs value={tab} sx={{ mb: 2.5, borderBottom: `1px solid ${tokens.line}` }} variant="scrollable" allowScrollButtonsMobile aria-label="Seções do projeto">
        {TABS.map((t) => (
          <Tab key={t.label} label={t.label} component={RouterLink} to={t.to ? `${base}/${t.to}` : base} />
        ))}
      </Tabs>
      <Outlet context={{ project: p } satisfies ProjectOutletContext} />
    </>
  );
}
