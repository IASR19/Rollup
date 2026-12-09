import { Box, Button } from '@mui/material';
import { GitMerge, Pencil } from 'lucide-react';
import { useState } from 'react';

import { useAiTopics, useMergeTopic, useRenameTopic } from '@/features/ai-admin/queries';
import type { AiTopic } from '@/features/ai-admin/types';
import { formatDateShort, formatInt } from '@/lib/format';
import { errorMessage } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note } from '@/shared/ui/Feedback';
import { SelectInput, TextInput } from '@/shared/ui/Fields';
import { Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';

import { DialogShell } from './DialogShell';

/** Error themes the AI creates by itself: rename or merge duplicates so the ranking counts them together. */
export function TopicsPanel() {
  const topics = useAiTopics();
  const [renaming, setRenaming] = useState<AiTopic | null>(null);
  const [merging, setMerging] = useState<AiTopic | null>(null);

  const columns: Column<AiTopic>[] = [
    { key: 'name', header: 'Tema', primary: true, render: (t) => <CellTitle title={t.name} sub={t.lastUsedAt ? `último uso em ${formatDateShort(t.lastUsedAt)}` : 'nunca usado'} /> },
    { key: 'uses', header: 'Usos', align: 'right', render: (t) => <strong>{formatInt(t.uses)}</strong> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (t) => (
        <Box sx={{ display: 'inline-flex', gap: 1 }}>
          <Button variant="outline" size="small" startIcon={<Pencil size={14} />} onClick={() => setRenaming(t)} aria-label={`Renomear ${t.name}`}>
            Renomear
          </Button>
          <Button variant="outline" size="small" startIcon={<GitMerge size={14} />} onClick={() => setMerging(t)} aria-label={`Juntar ${t.name} em outro tema`}>
            Juntar
          </Button>
        </Box>
      ),
    },
  ];

  return (
    <Panel>
      <PanelHead title="Temas de erro" subtitle="A IA cria temas ao classificar os ajustes. Junte os que significam a mesma coisa." />
      <PanelBody flush>
        {topics.isPending ? (
          <LoadingBlock />
        ) : topics.isError ? (
          <ErrorBlock error={topics.error} onRetry={() => topics.refetch()} />
        ) : (
          <DataTable ariaLabel="Temas de erro" columns={columns} rows={topics.data.items} rowKey={(t) => t.id} empty="Nenhum tema ainda. Eles aparecem depois das primeiras análises." />
        )}
      </PanelBody>
      {renaming && <RenameDialog topic={renaming} onClose={() => setRenaming(null)} />}
      {merging && <MergeDialog topic={merging} others={(topics.data?.items ?? []).filter((t) => t.id !== merging.id)} onClose={() => setMerging(null)} />}
    </Panel>
  );
}

function RenameDialog({ topic, onClose }: { topic: AiTopic; onClose: () => void }) {
  const toast = useToast();
  const rename = useRenameTopic();
  const [name, setName] = useState(topic.name);
  const clean = name.replace(/\s+/g, ' ').trim();
  return (
    <DialogShell
      id="topic-rename-title"
      title="Renomear tema"
      submitLabel="Renomear"
      busy={rename.isPending}
      canSubmit={clean.length >= 2 && clean !== topic.name}
      onClose={onClose}
      onSubmit={() =>
        rename.mutate(
          { id: topic.id, name: clean },
          {
            onSuccess: () => {
              toast('Tema renomeado.');
              onClose();
            },
          },
        )
      }
    >
      {/* The API explains a name clash (409) and points to "Juntar". */}
      {rename.isError && <Note tone="red">{errorMessage(rename.error)}</Note>}
      <TextInput label="Nome do tema" value={name} onValueChange={setName} inputProps={{ maxLength: 80 }} required />
    </DialogShell>
  );
}

function MergeDialog({ topic, others, onClose }: { topic: AiTopic; others: AiTopic[]; onClose: () => void }) {
  const toast = useToast();
  const merge = useMergeTopic();
  const [intoId, setIntoId] = useState('');
  return (
    <DialogShell
      id="topic-merge-title"
      title={`Juntar “${topic.name}”`}
      intro="Todas as ocorrências passam para o tema escolhido e este tema deixa de existir. Não dá para desfazer."
      submitLabel="Juntar"
      busy={merge.isPending}
      canSubmit={Boolean(intoId)}
      onClose={onClose}
      onSubmit={() =>
        merge.mutate(
          { id: topic.id, intoId },
          {
            onSuccess: (r) => {
              toast(`${formatInt(r.moved)} ocorrência(s) movida(s).`);
              onClose();
            },
          },
        )
      }
    >
      {merge.isError && <Note tone="red">{errorMessage(merge.error)}</Note>}
      <SelectInput
        label="Juntar em"
        value={intoId}
        onValueChange={setIntoId}
        placeholder="Escolha o tema de destino"
        options={others.map((t) => ({ value: t.id, label: `${t.name} (${formatInt(t.uses)})` }))}
        required
      />
    </DialogShell>
  );
}
