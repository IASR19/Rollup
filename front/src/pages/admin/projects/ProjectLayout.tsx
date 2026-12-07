import { Box, Button, Dialog, Tab, Tabs } from '@mui/material';
import { ArrowLeft, EyeOff, Presentation } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Link as RouterLink, Outlet, useLocation, useParams } from 'react-router-dom';

import { useArea } from '@/context/area';
import { useProject } from '@/features/projects/queries';
import type { ProjectDetail } from '@/features/projects/types';
import { formatInt } from '@/lib/format';
import { StatusChip } from '@/shared/ui/Feedback';
import { PageHeading } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

/** Charts and the spreadsheet libraries load only when the dialog opens. */
const MeetingExportDialog = lazy(() => import('@/features/projects/meeting/MeetingExportDialog'));

export interface ProjectOutletContext {
  project: ProjectDetail;
}

const TABS = [
  { to: '', label: 'Sites' },
  { to: 'importar', label: 'Importar planilha', edits: true },
  { to: 'pmo', label: 'Importar do Painel PMO', edits: true },
  { to: 'configuracao', label: 'Configuração' },
];

export default function ProjectLayout() {
  const { projectId = '' } = useParams();
  const location = useLocation();
  const project = useProject(projectId);
  const area = useArea();
  const base = `${area.base}/projetos/${projectId}`;
  // The import tabs change the project: not for the PMO (read-only).
  const tabs = TABS.filter((t) => area.canEdit || !t.edits);
  const current = tabs.findIndex((t) => t.to && location.pathname.startsWith(`${base}/${t.to}`));
  const tab = current < 0 ? 0 : current;
  const [exporting, setExporting] = useState(false);

  if (project.isPending) return <LoadingBlock />;
  if (project.isError) return <ErrorBlock error={project.error} onRetry={() => project.refetch()} />;
  const p = project.data;

  return (
    <>
      <Box
        component={RouterLink}
        to={`${area.base}/projetos`}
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
        actions={
          <Button variant="outlined" startIcon={<Presentation size={17} />} onClick={() => setExporting(true)}>
            Exportar para reunião
          </Button>
        }
      />
      {exporting && (
        <Suspense
          fallback={
            <Dialog open PaperProps={{ sx: { width: 320, p: 3 } }}>
              <LoadingBlock label="Abrindo a exportação" />
            </Dialog>
          }
        >
          <MeetingExportDialog project={p} onClose={() => setExporting(false)} />
        </Suspense>
      )}
      <Tabs value={tab} sx={{ mb: 2.5, borderBottom: `1px solid ${tokens.line}` }} variant="scrollable" allowScrollButtonsMobile aria-label="Seções do projeto">
        {tabs.map((t) => (
          <Tab key={t.label} label={t.label} component={RouterLink} to={t.to ? `${base}/${t.to}` : base} />
        ))}
      </Tabs>
      <Outlet context={{ project: p } satisfies ProjectOutletContext} />
    </>
  );
}
