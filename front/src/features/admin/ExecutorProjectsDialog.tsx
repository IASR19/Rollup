import { Box, Button, Dialog, IconButton, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useMemo, useState } from 'react';

import { useProjects } from '@/features/projects/queries';
import { api, errorMessage } from '@/shared/api/client';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, TextInput } from '@/shared/ui/Fields';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import type { PartnerRow } from './types';

/**
 * Projects the executor may open without a task: their Docs auxiliares (templates, premises) and
 * the Rollup Bot. Tasks stay as they are: the executor sees only the ones assigned to them.
 */
export function ExecutorProjectsDialog({ executor, onClose }: { executor: PartnerRow; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const projects = useProjects();
  const [selected, setSelected] = useState(() => new Set(executor.projects.linked.map((p) => p.id)));
  const [search, setSearch] = useState('');
  const viaTasks = useMemo(() => new Set(executor.projects.viaTasks.map((p) => p.id)), [executor]);
  const linkedAtOpen = useMemo(() => new Set(executor.projects.linked.map((p) => p.id)), [executor]);
  const save = useMutation({
    mutationFn: () => api.put(`/partners/${executor.id}/projects`, { projectIds: [...selected] }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['partners'] }), qc.invalidateQueries({ queryKey: ['project-executors'] })]);
      toast('Projetos do executor atualizados.');
      onClose();
    },
  });
  const list = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    // Inactive projects only when linked at open: unchecking one keeps it on the list.
    return (projects.data?.items ?? []).filter((p) => (p.active || linkedAtOpen.has(p.id)) && (!term || p.name.toLocaleLowerCase('pt-BR').includes(term)));
  }, [projects.data, search, linkedAtOpen]);
  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Dialog open onClose={save.isPending ? undefined : onClose} PaperProps={{ sx: { maxWidth: 560, width: '100%', p: { xs: 2.5, sm: 3.25 } } }} aria-labelledby="executor-projects-title">
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2 }}>
          <Box>
            <Typography id="executor-projects-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
              Projetos de {executor.name}
            </Typography>
            <Box sx={{ fontSize: 13.5, color: tokens.muted, mt: 0.75, lineHeight: 1.5 }}>
              Marque os projetos que esta pessoa pode acompanhar mesmo sem tarefa: ela vê e baixa os docs auxiliares (templates, premissas) e pode perguntar ao Rollup Bot sobre eles. As tarefas não mudam: ela continua vendo só as atribuídas a ela.
            </Box>
          </Box>
          <IconButton aria-label="Fechar" onClick={onClose} size="small" disabled={save.isPending}>
            <X size={18} />
          </IconButton>
        </Box>
        {save.isError && <Note tone="red">{errorMessage(save.error)}</Note>}
        {projects.isPending ? (
          <LoadingBlock />
        ) : projects.isError ? (
          <ErrorBlock error={projects.error} onRetry={() => projects.refetch()} />
        ) : (
          <>
            {(projects.data.items.length ?? 0) > 8 && <TextInput label="Buscar projeto" value={search} onValueChange={setSearch} />}
            <Box component="ul" aria-label="Projetos" sx={{ listStyle: 'none', m: 0, p: 0, maxHeight: 360, overflowY: 'auto', border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radius}px` }}>
              {list.map((p) => (
                <Box component="li" key={p.id} sx={{ px: 1.75, py: 1.25, borderBottom: `1px solid ${tokens.lineSoft}`, '&:last-of-type': { borderBottom: 0 } }}>
                  <CheckLine checked={selected.has(p.id)} onChange={(on) => toggle(p.id, on)}>
                    <Box component="span" sx={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                      <Box component="span" sx={{ fontSize: 14, fontWeight: 600, color: tokens.ink }}>
                        {p.name}
                      </Box>
                      {viaTasks.has(p.id) && <StatusChip label="Já vê pelas tarefas" tone="blue" />}
                      {!p.active && <StatusChip label="Inativo" tone="neutral" />}
                    </Box>
                  </CheckLine>
                </Box>
              ))}
              {!list.length && <Box sx={{ p: 2, fontSize: 13.5, color: tokens.muted }}>Nenhum projeto encontrado.</Box>}
            </Box>
          </>
        )}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.25, borderTop: 1, borderColor: 'divider', pt: 2 }}>
          <Box sx={{ fontSize: 13, color: tokens.muted }}>{selected.size === 1 ? '1 projeto marcado' : `${selected.size} projetos marcados`}</Box>
          <Box sx={{ display: 'flex', gap: 1.25 }}>
            <Button variant="outline" onClick={onClose} disabled={save.isPending}>
              Cancelar
            </Button>
            <Button variant="cta" onClick={() => save.mutate()} disabled={save.isPending || projects.isPending}>
              {save.isPending ? 'Salvando' : 'Salvar'}
            </Button>
          </Box>
        </Box>
      </Box>
    </Dialog>
  );
}
