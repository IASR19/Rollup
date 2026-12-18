import { Box, Button, IconButton } from '@mui/material';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { type ActivityState, STATE_LABEL } from '@/features/projects/types';
import { plural } from '@/lib/format';
import { errorMessage } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { SelectInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { ColumnFormDialog } from './ColumnFormDialog';
import { useBoardConfig, useCopyBoard, useDeleteColumn, useSaveOrder } from './queries';
import type { ColumnConfig } from './types';

/** The project's board (superadmin): order of the columns, the created ones, and copying another project's. */
export function BoardConfigDialog({ project, projects, onClose }: { project: { id: string; name: string }; projects: { id: string; name: string }[]; onClose: () => void }) {
  const toast = useToast();
  const config = useBoardConfig(project.id);
  const saveOrder = useSaveOrder(project.id);
  const remove = useDeleteColumn(project.id);
  const copy = useCopyBoard(project.id);
  const [editing, setEditing] = useState<ColumnConfig | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ColumnConfig | null>(null);
  const [from, setFrom] = useState('');

  const order = (saveOrder.isPending ? saveOrder.variables : undefined) ?? config.data?.order ?? [];
  const byId = new Map((config.data?.columns ?? []).map((c) => [c.id, c]));
  const onError = (e: unknown) => toast(errorMessage(e), 'error');
  const move = (i: number, by: number) => {
    const next = [...order];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    saveOrder.mutate(next, { onError });
  };
  const others = projects.filter((p) => p.id !== project.id);

  if (editing) return <ColumnFormDialog projectId={project.id} column={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />;
  return (
    <>
      <FormDialog
        title="Configurar quadro"
        subtitle={`Vale só para ${project.name}. Cada mudança é salva na hora.`}
        onClose={onClose}
        onSubmit={onClose}
        submitLabel="Concluir"
        cancelLabel={null}
        maxWidth={640}
      >
        {config.isPending ? (
          <LoadingBlock />
        ) : config.isError ? (
          <ErrorBlock error={config.error} onRetry={() => config.refetch()} />
        ) : (
          <>
            <Box>
              <Button variant="cta" startIcon={<Plus size={16} />} onClick={() => setEditing('new')}>
                Nova coluna
              </Button>
            </Box>
            <Box component="ol" aria-label="Ordem das colunas" sx={{ listStyle: 'none', m: 0, p: 0, borderTop: `1px solid ${tokens.line}` }}>
              {order.map((key, i) => {
                const c = byId.get(key);
                const title = c?.title ?? STATE_LABEL[key as ActivityState];
                return (
                  <Box component="li" key={key} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, py: 0.5, borderBottom: `1px solid ${tokens.line}` }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Box sx={{ fontSize: 14, fontWeight: c ? 700 : 400, color: tokens.ink, overflowWrap: 'anywhere' }}>{title}</Box>
                      {c && (
                        <Box sx={{ fontSize: 12, color: tokens.muted }}>
                          Etapa {STATE_LABEL[c.baseState]} · {plural(c.cards, 'tarefa', 'tarefas')}
                        </Box>
                      )}
                    </Box>
                    {c && (
                      <>
                        <IconButton size="small" aria-label={`Editar ${title}`} onClick={() => setEditing(c)}>
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton size="small" aria-label={`Excluir ${title}`} onClick={() => setDeleting(c)}>
                          <Trash2 size={15} />
                        </IconButton>
                      </>
                    )}
                    <IconButton size="small" aria-label={`Subir ${title}`} disabled={i === 0 || saveOrder.isPending} onClick={() => move(i, -1)}>
                      <ArrowUp size={16} />
                    </IconButton>
                    <IconButton size="small" aria-label={`Descer ${title}`} disabled={i === order.length - 1 || saveOrder.isPending} onClick={() => move(i, 1)}>
                      <ArrowDown size={16} />
                    </IconButton>
                  </Box>
                );
              })}
            </Box>
            {others.length > 0 && (
              <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <Box sx={{ flex: 1, minWidth: 220 }}>
                  <SelectInput
                    label="Copiar o quadro de outro projeto"
                    value={from}
                    onValueChange={setFrom}
                    placeholder="Escolha o projeto"
                    options={others.map((p) => ({ value: p.id, label: p.name }))}
                  />
                </Box>
                <Button
                  variant="outline"
                  disabled={!from || copy.isPending}
                  onClick={() =>
                    copy.mutate(from, {
                      onSuccess: () => {
                        toast('Colunas e ordem copiadas.');
                        setFrom('');
                      },
                      onError,
                    })
                  }
                >
                  Copiar
                </Button>
                <Box sx={{ fontSize: 12.5, color: tokens.muted, width: '100%' }}>
                  Traz as colunas que ainda não existem aqui (pelo título) e a ordem do outro projeto. Nenhuma tarefa é movida.
                </Box>
              </Box>
            )}
          </>
        )}
      </FormDialog>
      <ConfirmDialog
        open={deleting !== null}
        danger
        title={`Excluir a coluna "${deleting?.title ?? ''}"?`}
        confirmLabel="Excluir"
        confirmIcon={<Trash2 size={15} />}
        busy={remove.isPending}
        error={remove.error}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast('Coluna excluída.');
              setDeleting(null);
            },
          })
        }
        onClose={() => {
          remove.reset();
          setDeleting(null);
        }}
      >
        {deleting &&
          (deleting.cards
            ? `${plural(deleting.cards, 'tarefa volta', 'tarefas voltam')} para a coluna "${STATE_LABEL[deleting.baseState]}". O histórico das tarefas continua guardado.`
            : 'Nenhuma tarefa está nela agora.')}
      </ConfirmDialog>
    </>
  );
}
