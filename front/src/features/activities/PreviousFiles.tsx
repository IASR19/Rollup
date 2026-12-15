import { Box } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

import { revisionLabel, STATE_LABEL, STATE_TONE } from '@/features/projects/types';
import { StatusChip } from '@/shared/ui/Feedback';
import { tokens } from '@/theme/tokens';

import { FileList } from './FileList';
import type { FileItem, TimelineStep } from './types';

/** Newest revision first; the file list of each one says which revision it is. */
function byRevision(files: FileItem[]): [number, FileItem[]][] {
  const revisions = [...new Set(files.map((f) => f.revision ?? 0))].sort((a, b) => b - a);
  return revisions.map((r) => [r, files.filter((f) => (f.revision ?? 0) === r)]);
}

function Group({ title, files, zipName }: { title: string; files: FileItem[]; zipName: string }) {
  if (!files.length) return null;
  return (
    <Box sx={{ mt: 1.25 }}>
      <Box sx={{ fontSize: 12, fontWeight: 700, color: tokens.muted, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{title}</Box>
      <FileList files={files} zipName={zipName} />
    </Box>
  );
}

/** Read-only: what each earlier step of the site delivered and was given, in the pipeline's order. */
export function PreviousFiles({
  files,
  steps,
  siteCode,
  taskPath,
}: {
  files: FileItem[];
  steps: TimelineStep[];
  siteCode: string;
  /** Admin and PMO: base of the link to the task the files come from. */
  taskPath?: string;
}) {
  const groups = steps.map((step) => ({ step, own: files.filter((f) => f.activity?.id === step.id) })).filter((g) => g.own.length);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      {groups.map(({ step, own }) => (
        <Box component="section" key={step.id} aria-label={`Anexos de ${step.name}`}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            {taskPath ? (
              <Box component={RouterLink} to={`${taskPath}/${step.id}`} sx={{ fontSize: 14, fontWeight: 700, color: tokens.primary }}>
                {step.name}
              </Box>
            ) : (
              <Box sx={{ fontSize: 14, fontWeight: 700, color: tokens.ink }}>{step.name}</Box>
            )}
            {step.executor && <Box sx={{ fontSize: 13, color: tokens.muted }}>{step.executor}</Box>}
            <StatusChip label={STATE_LABEL[step.state]} tone={STATE_TONE[step.state]} />
          </Box>
          {byRevision(own.filter((f) => f.kind === 'SUBMISSION')).map(([rev, list]) => (
            <Group key={rev} title={`Enviado pelo executor · ${revisionLabel(rev)}`} files={list} zipName={`${siteCode}_${step.code}_${revisionLabel(rev)}.zip`} />
          ))}
          <Group title="Anexos da tarefa" files={own.filter((f) => f.kind === 'INPUT_PACKAGE')} zipName={`${siteCode}_${step.code}_anexos.zip`} />
        </Box>
      ))}
    </Box>
  );
}
