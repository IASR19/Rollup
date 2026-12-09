import { Box, Button } from '@mui/material';
import { Table2 } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { formatBrl, formatUsd, monthRange } from '@/features/ai-admin/format';
import { useAiOverview, useAiTopups } from '@/features/ai-admin/queries';
import type { AiOverview } from '@/features/ai-admin/types';
import { formatDay, formatInt, formatMonth, plural, todayLocal } from '@/lib/format';
import { type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatsRail } from '@/shared/ui/Feedback';
import { SelectInput } from '@/shared/ui/Fields';
import { Muted, Panel, PanelBody, PanelHead, Stack } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

const MICRO = 1_000_000;
const NO_HISTORY = 'sem histórico';

export default function OverviewTab() {
  const [month, setMonth] = useState('');
  const overview = useAiOverview(month);
  const topups = useAiTopups();

  const current = todayLocal().slice(0, 7);
  const firstTopup = topups.data?.items.map((t) => t.date.slice(0, 7)).sort()[0];
  // Back to the month of the first top-up; the month on screen is always selectable.
  const first = [firstTopup, overview.data?.month, current].filter((x): x is string => Boolean(x)).sort()[0];
  const options = monthRange(first, current).map((m) => ({ value: m, label: formatMonth(m, true) }));

  return (
    <Stack>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ width: 220 }}>
          <SelectInput label="Mês" value={overview.data?.month ?? (month || current)} onValueChange={setMonth} options={options} />
        </Box>
        {overview.data && (
          <Muted small>
            Modelo atual: <strong>{overview.data.model.label}</strong>
          </Muted>
        )}
      </Box>
      {overview.isPending ? (
        <LoadingBlock />
      ) : overview.isError ? (
        <ErrorBlock error={overview.error} onRetry={() => overview.refetch()} />
      ) : (
        <OverviewBody data={overview.data} isCurrent={overview.data.month === current} />
      )}
    </Stack>
  );
}

function OverviewBody({ data, isCurrent }: { data: AiOverview; isCurrent: boolean }) {
  const { pendingProjection: pending, paceProjection: pace } = data;
  const brl = formatBrl(data.balanceMicroUsd, data.usdBrlRate);
  const unpriced = data.unpricedModels.join(', ');
  return (
    <>
      <StatsRail
        items={[
          {
            label: 'Saldo',
            value: formatUsd(data.balanceMicroUsd),
            color: data.balanceMicroUsd < 0 ? tokens.danger : undefined,
            sub: brl ? `${brl} (cotação)` : 'recargas menos o custo das análises',
          },
          {
            label: 'Gasto no mês',
            value: formatUsd(data.monthSpentMicroUsd),
            sub: `pré-revisão ${formatUsd(data.monthSpentMicroUsd - data.monthChatMicroUsd)} · chat ${formatUsd(data.monthChatMicroUsd)}`,
          },
          {
            label: 'Projeção (pendentes)',
            // Pending work only exists for the current month.
            value: !isCurrent ? '—' : pending.valueMicroUsd === null ? NO_HISTORY : formatUsd(pending.valueMicroUsd),
            sub: !isCurrent ? 'só no mês atual' : `${formatInt(pending.docs)} ${pending.docs === 1 ? 'doc a analisar' : 'docs a analisar'}`,
          },
          {
            label: 'Projeção (ritmo)',
            value: pace.valueMicroUsd === null ? NO_HISTORY : formatUsd(pace.valueMicroUsd),
            sub: `${pace.elapsedDays} de ${pace.daysInMonth} dias · chat ${formatUsd(pace.chatMicroUsd)}`,
          },
        ]}
      />

      {data.overBalanceMicroUsd !== null && data.overBalanceMicroUsd > 0 && (
        <Note tone="yellow">A projeção do mês passa o saldo em {formatUsd(data.overBalanceMicroUsd)}.</Note>
      )}
      {data.unpricedModels.length > 0 && (
        <Note tone="yellow">Cadastre o preço de {unpriced} na Configuração: o gasto dessas chamadas está estimado.</Note>
      )}

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, fontSize: 12, color: tokens.muted, lineHeight: 1.6 }}>
        {isCurrent && <span>Projeção pelos pendentes é um teto: conta tarefas que ainda nem têm arquivo.</span>}
        {pending.undatedDocs > 0 && (
          <span>
            {pending.undatedDocs} {pending.undatedDocs === 1 ? 'tarefa sem data prevista ficou' : 'tarefas sem data prevista ficaram'} de fora.
          </span>
        )}
        <span>
          {plural(data.monthReviews, 'análise', 'análises')} e {plural(data.monthChatQuestions, 'pergunta', 'perguntas')} ao Rollup Bot no mês.
        </span>
        <span>Gasto estimado: chamadas sem resposta (tempo esgotado, rede) não entram; pode ficar um pouco abaixo do Console da Anthropic.</span>
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1.6fr 1fr' }, gap: 3, alignItems: 'start' }}>
        <DailyChart data={data} />
        <ByType data={data} />
      </Box>
    </>
  );
}

/** The month and the two series' colors (pré-revisão below, chat on top of each bar). */
function SpendLegend({ month }: { month: string }) {
  const dot = (color: string) => <Box component="span" sx={{ display: 'inline-block', width: 9, height: 9, borderRadius: '2px', background: color, mr: 0.5 }} />;
  return (
    <Box component="span" sx={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5 }}>
      <span>{month}</span>
      <span>{dot(tokens.primary)}pré-revisão</span>
      <span>{dot(tokens.seriesAlt)}chat</span>
    </Box>
  );
}

function DailyChart({ data }: { data: AiOverview }) {
  const [asTable, setAsTable] = useState(false);
  const rows = data.dailySpend.map((d) => ({
    ...d,
    day: Number(d.date.slice(8)),
    reviewUsd: (d.microUsd - d.chatMicroUsd) / MICRO,
    chatUsd: d.chatMicroUsd / MICRO,
  }));
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'date', header: 'Dia', primary: true, render: (r) => formatDay(r.date) },
    { key: 'review', header: 'Pré-revisão', align: 'right', render: (r) => formatUsd(r.microUsd - r.chatMicroUsd) },
    { key: 'chat', header: 'Chat', align: 'right', render: (r) => formatUsd(r.chatMicroUsd) },
    { key: 'value', header: 'Total', align: 'right', render: (r) => formatUsd(r.microUsd) },
  ];
  return (
    <Panel>
      <PanelHead
        title="Gasto por dia"
        subtitle={<SpendLegend month={formatMonth(data.month, true)} />}
        actions={
          <Button variant="outline" size="small" startIcon={<Table2 size={14} />} onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
            {asTable ? 'Ver gráfico' : 'Ver em tabela'}
          </Button>
        }
      />
      <PanelBody>
        {asTable ? (
          <DataTable ariaLabel="Gasto por dia" columns={columns} rows={rows} rowKey={(r) => r.date} />
        ) : data.monthSpentMicroUsd === 0 ? (
          <Muted>Nenhum gasto neste mês.</Muted>
        ) : (
          <Box
            role="img"
            aria-label={`Gasto por dia em ${formatMonth(data.month, true)}: total de ${formatUsd(data.monthSpentMicroUsd)}`}
            sx={{ height: 240, '& .recharts-text': { fill: tokens.muted, fontSize: 11 } }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap={2}>
                <CartesianGrid vertical={false} stroke={tokens.lineSoft} />
                <XAxis dataKey="day" tickLine={false} axisLine={{ stroke: tokens.line }} interval="preserveStartEnd" minTickGap={12} />
                <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => `$${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`} />
                <Tooltip
                  cursor={{ fill: tokens.highlight }}
                  content={({ active, payload }) => {
                    const r = payload?.[0]?.payload as (typeof rows)[number] | undefined;
                    if (!active || !r) return null;
                    return (
                      <Box sx={{ background: tokens.white, border: `1px solid ${tokens.line}`, borderRadius: '6px', px: 1.25, py: 0.75, fontSize: 12.5 }}>
                        <div style={{ color: tokens.muted }}>{formatDay(r.date)}</div>
                        <strong>{formatUsd(r.microUsd)}</strong>
                        <div style={{ color: tokens.muted }}>
                          pré-revisão {formatUsd(r.microUsd - r.chatMicroUsd)} · chat {formatUsd(r.chatMicroUsd)}
                        </div>
                      </Box>
                    );
                  }}
                />
                <Bar dataKey="reviewUsd" stackId="spend" fill={tokens.primary} maxBarSize={22} isAnimationActive={false} />
                <Bar dataKey="chatUsd" stackId="spend" fill={tokens.seriesAlt} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </Box>
        )}
      </PanelBody>
    </Panel>
  );
}

function ByType({ data }: { data: AiOverview }) {
  const max = Math.max(1, ...data.byType.map((t) => t.microUsd));
  return (
    <Panel>
      <PanelHead title="Gasto por tipo de atividade" subtitle={formatMonth(data.month, true)} />
      <PanelBody>
        {data.byType.length === 0 ? (
          <Muted>Nenhuma análise neste mês.</Muted>
        ) : (
          <Box component="ul" aria-label="Gasto por tipo de atividade" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1.75 }}>
            {data.byType.map((t) => (
              <Box component="li" key={t.typeId}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, fontSize: 13.5, mb: 0.75 }}>
                  <span>
                    {t.typeName}{' '}
                    <Box component="span" sx={{ color: tokens.muted, fontSize: 12 }}>
                      · {plural(t.reviews, 'análise', 'análises')}
                    </Box>
                  </span>
                  <Box component="strong" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatUsd(t.microUsd)}
                  </Box>
                </Box>
                <Box aria-hidden sx={{ height: 6, borderRadius: '3px', background: tokens.lineSoft }}>
                  <Box sx={{ height: '100%', width: `${(t.microUsd / max) * 100}%`, minWidth: 3, borderRadius: '3px', background: tokens.primary }} />
                </Box>
              </Box>
            ))}
          </Box>
        )}
      </PanelBody>
    </Panel>
  );
}
