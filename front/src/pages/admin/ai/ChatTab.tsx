import { Box } from '@mui/material';
import { useState } from 'react';

import { formatUsd, monthRange } from '@/features/ai-admin/format';
import { useAiChatStats } from '@/features/ai-admin/queries';
import type { AiChatStats } from '@/features/ai-admin/types';
import { formatInt, formatMonth, todayLocal } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/roles';
import { type Column, DataTable } from '@/shared/ui/DataTable';
import { StatsRail } from '@/shared/ui/Feedback';
import { SelectInput } from '@/shared/ui/Fields';
import { Muted, Panel, PanelBody, PanelHead, Stack } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';

type Person = AiChatStats['byPerson'][number];
type Project = AiChatStats['byProject'][number];

const num = (v: string) => (
  <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums' }}>
    {v}
  </Box>
);

const PERSON_COLUMNS: Column<Person>[] = [
  { key: 'name', header: 'Pessoa', primary: true, render: (r) => <strong>{r.name}</strong> },
  { key: 'role', header: 'Perfil', render: (r) => ROLE_LABEL[r.role] },
  { key: 'questions', header: 'Perguntas', align: 'right', render: (r) => num(formatInt(r.questions)) },
  { key: 'cost', header: 'Custo', align: 'right', render: (r) => num(formatUsd(r.microUsd)) },
];

const PROJECT_COLUMNS: Column<Project>[] = [
  { key: 'name', header: 'Projeto', primary: true, render: (r) => <strong>{r.name}</strong> },
  { key: 'questions', header: 'Perguntas', align: 'right', render: (r) => num(formatInt(r.questions)) },
  { key: 'cost', header: 'Custo', align: 'right', render: (r) => num(formatUsd(r.microUsd)) },
];

/** Rollup Bot in the month: how much it is used and what it costs. Only numbers: the conversations are private. */
export default function ChatTab() {
  const [month, setMonth] = useState('');
  const stats = useAiChatStats(month);
  const current = todayLocal().slice(0, 7);
  // The last 12 months (the chat is newer than the pre-review history).
  const first = `${Number(current.slice(0, 4)) - 1}-${current.slice(5)}`;
  const options = monthRange(first, current)
    .slice(0, 12)
    .map((m) => ({ value: m, label: formatMonth(m, true) }));

  return (
    <Stack>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ width: 220 }}>
          <SelectInput label="Mês" value={stats.data?.month ?? (month || current)} onValueChange={setMonth} options={options} />
        </Box>
        <Muted small>As conversas são particulares: aqui aparecem só os números.</Muted>
      </Box>
      {stats.isPending ? (
        <LoadingBlock />
      ) : stats.isError ? (
        <ErrorBlock error={stats.error} onRetry={() => stats.refetch()} />
      ) : (
        <>
          <StatsRail
            items={[
              { label: 'Perguntas no mês', value: formatInt(stats.data.questions) },
              { label: 'Custo no mês', value: formatUsd(stats.data.microUsd), sub: 'sai do mesmo saldo da pré-revisão' },
              { label: 'Custo médio por pergunta', value: stats.data.avgMicroUsd === null ? '—' : formatUsd(stats.data.avgMicroUsd) },
            ]}
          />
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1.3fr 1fr' }, gap: 3, alignItems: 'start' }}>
            <Panel>
              <PanelHead title="Por pessoa" subtitle={formatMonth(stats.data.month, true)} />
              <PanelBody flush>
                {stats.data.byPerson.length ? (
                  <DataTable ariaLabel="Uso do chat por pessoa" columns={PERSON_COLUMNS} rows={stats.data.byPerson} rowKey={(r) => r.userId} />
                ) : (
                  <Box sx={{ p: 2.5 }}>
                    <Muted>Ninguém usou o Rollup Bot neste mês.</Muted>
                  </Box>
                )}
              </PanelBody>
            </Panel>
            <Panel>
              <PanelHead title="Por projeto" subtitle={formatMonth(stats.data.month, true)} />
              <PanelBody flush>
                {stats.data.byProject.length ? (
                  <DataTable ariaLabel="Uso do chat por projeto" columns={PROJECT_COLUMNS} rows={stats.data.byProject} rowKey={(r) => r.projectId} />
                ) : (
                  <Box sx={{ p: 2.5 }}>
                    <Muted>Nenhuma pergunta neste mês.</Muted>
                  </Box>
                )}
              </PanelBody>
            </Panel>
          </Box>
        </>
      )}
    </Stack>
  );
}
