import { Box, Button, IconButton } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserMinus, UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';

import { api, errorMessage } from '@/shared/api/client';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, TextInput } from '@/shared/ui/Fields';
import { Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

export interface ProjectExecutor {
  id: string;
  name: string;
  company: string | null;
  active: boolean;
  linked: boolean;
  viaTasks: boolean;
  hasLogin: boolean;
}

const projectExecutorsKey = (projectId: string) => ['project-executors', projectId] as const;

const listSx = {
  listStyle: 'none',
  m: 0,
  p: 0,
  border: `1px solid ${tokens.line}`,
  borderRadius: `${tokens.radius}px`,
} as const;
const itemSx = { px: 1.75, py: 1, borderBottom: `1px solid ${tokens.lineSoft}`, '&:last-of-type': { borderBottom: 0 } } as const;

function Who({ e }: { e: ProjectExecutor }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, minWidth: 0 }}>
      <Box component="span" sx={{ fontSize: 14, fontWeight: 600, color: tokens.ink }}>
        {e.name}
      </Box>
      {e.company && (
        <Box component="span" sx={{ fontSize: 12.5, color: tokens.muted }}>
          {e.company}
        </Box>
      )}
      {!e.hasLogin && <StatusChip label="Sem login" tone="yellow" />}
    </Box>
  );
}

/**
 * Who can open the project: executors linked here (no task needed) and the ones with a task in it.
 * A linked executor sees the project's Docs auxiliares and asks the Rollup Bot about it, but only
 * ever the tasks assigned to them. The admin adds several at once; the PMO only reads.
 */
export function ProjectExecutorsPanel({ project, canEdit }: { project: { id: string; active: boolean; confidential: boolean; nickname: string }; canEdit: boolean }) {
  const projectId = project.id;
  const qc = useQueryClient();
  const toast = useToast();
  const query = useQuery({
    queryKey: projectExecutorsKey(projectId),
    queryFn: () => api.get<{ items: ProjectExecutor[] }>(`/projects/${projectId}/executors`),
  });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: projectExecutorsKey(projectId) }), qc.invalidateQueries({ queryKey: ['partners'] })]);
  const link = useMutation({
    mutationFn: () => api.post<{ items: ProjectExecutor[] }>(`/projects/${projectId}/executors`, { partnerIds: [...picked] }),
    onSuccess: async (data) => {
      qc.setQueryData(projectExecutorsKey(projectId), data);
      const n = picked.size;
      setPicked(new Set());
      await refresh();
      toast(n === 1 ? 'Executor vinculado. Ele recebeu um aviso.' : `${n} executores vinculados. Cada um recebeu um aviso.`);
    },
  });
  const unlink = useMutation({
    mutationFn: (e: ProjectExecutor) => api.delete(`/projects/${projectId}/executors/${e.id}`),
    onSuccess: async (_, e) => {
      await refresh();
      toast(e.viaTasks ? `${e.name} desvinculado. Continua vendo o projeto pelas tarefas dele.` : `${e.name} não vê mais o projeto.`);
    },
  });

  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const inside = useMemo(() => items.filter((e) => e.linked || e.viaTasks), [items]);
  const outside = useMemo(() => items.filter((e) => !e.linked && !e.viaTasks && e.active), [items]);
  const shown = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return term ? outside.filter((e) => `${e.name} ${e.company ?? ''}`.toLocaleLowerCase('pt-BR').includes(term)) : outside;
  }, [outside, search]);
  const toggle = (id: string, on: boolean) =>
    setPicked((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Panel>
      <PanelHead
        title="Executores do projeto"
        subtitle="Quem pode abrir o projeto: baixar os docs auxiliares (templates, premissas) e perguntar ao Rollup Bot. Vincular não dá tarefa: cada executor continua vendo só as tarefas atribuídas a ele."
      />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {query.isPending ? (
          <LoadingBlock />
        ) : query.isError ? (
          <ErrorBlock error={query.error} onRetry={() => query.refetch()} />
        ) : (
          <>
            {!project.active && (
              <Note tone="yellow">
                Projeto inativo: os executores não veem projetos inativos nos Docs auxiliares. Reative o projeto em Dados do projeto para eles voltarem a ver.
              </Note>
            )}
            {project.confidential && (
              <Note>
                Projeto confidencial: para os executores ele aparece como <strong>{project.nickname}</strong>.
              </Note>
            )}
            {inside.some((e) => !e.hasLogin) && (
              <Note tone="yellow">
                Quem está &quot;Sem login&quot; não consegue entrar para ver o projeto. Confira se é a mesma pessoa que usa o sistema (pode ser um cadastro repetido).
              </Note>
            )}
            <Box sx={{ fontSize: 13, fontWeight: 600, color: tokens.ink }}>Com acesso ({inside.length})</Box>
            {inside.length === 0 ? (
              <Box sx={{ fontSize: 13, color: tokens.muted }}>Ninguém ainda. Vincule executores abaixo ou atribua tarefas no quadro.</Box>
            ) : (
              <Box component="ul" aria-label="Executores com acesso" sx={listSx}>
                {inside.map((e) => (
                  <Box component="li" key={e.id} sx={{ ...itemSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                    <Box sx={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, minWidth: 0 }}>
                      <Who e={e} />
                      {e.linked && <StatusChip label="Vinculado" tone="green" />}
                      {e.viaTasks && <StatusChip label="Pelas tarefas" tone="blue" />}
                      {!e.active && <StatusChip label="Inativo" tone="neutral" />}
                    </Box>
                    {canEdit && e.linked && (
                      <IconButton size="small" aria-label={`Desvincular ${e.name}`} disabled={unlink.isPending} onClick={() => unlink.mutate(e)}>
                        <UserMinus size={16} />
                      </IconButton>
                    )}
                  </Box>
                ))}
              </Box>
            )}
            {unlink.isError && <Note tone="red">{errorMessage(unlink.error)}</Note>}

            {canEdit && project.active && (
              <>
                <Box sx={{ fontSize: 13, fontWeight: 600, color: tokens.ink, mt: 1 }}>Vincular executores</Box>
                {outside.length === 0 ? (
                  <Box sx={{ fontSize: 13, color: tokens.muted }}>Todos os executores ativos já têm acesso a este projeto.</Box>
                ) : (
                  <>
                    {outside.length > 8 && <TextInput label="Buscar executor" value={search} onValueChange={setSearch} />}
                    <Box component="ul" aria-label="Executores sem acesso" sx={{ ...listSx, maxHeight: 320, overflowY: 'auto' }}>
                      {shown.map((e) => (
                        <Box component="li" key={e.id} sx={itemSx}>
                          <CheckLine checked={picked.has(e.id)} onChange={(on) => toggle(e.id, on)}>
                            <Who e={e} />
                          </CheckLine>
                        </Box>
                      ))}
                      {!shown.length && <Box sx={{ p: 2, fontSize: 13.5, color: tokens.muted }}>Nenhum executor encontrado.</Box>}
                    </Box>
                    {link.isError && <Note tone="red">{errorMessage(link.error)}</Note>}
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
                      <Box sx={{ fontSize: 13, color: tokens.muted }}>{picked.size === 1 ? '1 executor marcado' : `${picked.size} executores marcados`}</Box>
                      <Button variant="cta" startIcon={<UserPlus />} disabled={!picked.size || link.isPending} onClick={() => link.mutate()}>
                        {link.isPending ? 'Vinculando' : 'Vincular ao projeto'}
                      </Button>
                    </Box>
                  </>
                )}
              </>
            )}
          </>
        )}
      </PanelBody>
    </Panel>
  );
}
