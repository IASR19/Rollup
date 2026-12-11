import { Box, Button, ButtonBase, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';

import { useArea } from '@/context/area';
import { useAuth } from '@/context/AuthContext';
import type { PartnerRow, UsersResponse } from '@/features/admin/types';
import { ExecutiveLegend, SolutionMonths, StageList, StepsBar, StepsLegend } from '@/features/overview/charts';
import { GROUP_BY_OPTIONS, type OverviewGroupBy, type ProjectOverview, type ProjectsOverview, type SheetGroup, type SheetOverview, solutionTotal } from '@/features/overview/types';
import { formatDateTime, formatInt, formatMonth, plural, todayLocal } from '@/lib/format';
import { api } from '@/shared/api/client';
import { Note, StatsRail } from '@/shared/ui/Feedback';
import { SelectInput } from '@/shared/ui/Fields';
import { Between, PageHeading, Panel, PanelBody, PanelHead, TwoCol } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { chipTones, tokens } from '@/theme/tokens';

const NO_GROUP = 'Sem informação na planilha';

/** One line per project of the PMO sheet: what is left, the Pré-Solução queue and what is already in Rollup. */
function SheetGroups({ groups, selected, onSelect, by }: { groups: SheetGroup[]; selected: string | null; onSelect: (key: string | null) => void; by: OverviewGroupBy }) {
  const byLabel = GROUP_BY_OPTIONS.find((o) => o.value === by)?.label.toLowerCase() ?? '';
  if (!groups.length) return <Box sx={{ color: tokens.muted, fontSize: 13 }}>Nenhum PMTS na planilha.</Box>;
  const cols = { xs: 'minmax(0,1fr)', md: 'minmax(160px, 1.1fr) minmax(0, 2fr) 64px 236px 72px' };
  return (
    <Box role="list" aria-label={`PMTS da planilha por ${byLabel}`}>
      <Box
        aria-hidden
        sx={{
          display: { xs: 'none', md: 'grid' },
          gridTemplateColumns: cols.md,
          gap: 2,
          px: 1.25,
          pb: 1,
          fontSize: 11.5,
          color: tokens.tableHead,
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
        }}
      >
        <span>{GROUP_BY_OPTIONS.find((o) => o.value === by)?.label}</span>
        <span>O que falta para nós</span>
        <Box sx={{ textAlign: 'right' }}>PMTS</Box>
        <Box sx={{ textAlign: 'right' }}>Fazer Pré-Solução</Box>
        <Box sx={{ textAlign: 'right' }}>No Rollup</Box>
      </Box>
      {groups.map((g) => {
        const id = g.key ?? '';
        const active = selected === id;
        const solution = solutionTotal(g.solution);
        const name = g.label ?? NO_GROUP;
        return (
          <Box role="listitem" key={id || 'none'}>
            <ButtonBase
              onClick={() => onSelect(active ? null : id)}
              aria-pressed={active}
              aria-label={`${name}: ${formatInt(g.total)} PMTS, ${formatInt(solution)} para fazer a Pré-Solução (projeto executivo: temos ${formatInt(g.solution.HAVE)}, pendente ${formatInt(g.solution.MISSING)}, a conferir ${formatInt(g.solution.TO_CHECK)}), ${formatInt(g.inRollup)} já no Rollup`}
              sx={{
                width: '100%',
                display: 'grid',
                gridTemplateColumns: cols,
                alignItems: 'center',
                gap: { xs: 1, md: 2 },
                textAlign: 'left',
                px: 1.25,
                py: 1.25,
                borderRadius: '6px',
                borderTop: `1px solid ${tokens.lineSoft}`,
                background: active ? tokens.highlight : 'transparent',
                '&:hover': { background: active ? tokens.highlight : tokens.soft },
                '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: -2 },
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Box
                  sx={{
                    fontSize: 13.5,
                    fontWeight: active ? 800 : 600,
                    color: g.key ? tokens.ink : tokens.muted,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={name}
                >
                  {name}
                </Box>
              </Box>
              <StepsBar steps={g.steps} total={g.total} />
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: { xs: 'wrap', md: 'nowrap' },
                  justifyContent: { xs: 'flex-start', md: 'flex-end' },
                  columnGap: 2,
                  rowGap: 0.25,
                  fontSize: 13,
                  fontVariantNumeric: 'tabular-nums',
                  gridColumn: { xs: '1', md: 'auto / span 3' },
                }}
              >
                <Box sx={{ width: { md: 64 }, textAlign: { md: 'right' }, color: tokens.ink, fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {formatInt(g.total)}
                  <Box component="span" sx={{ display: { md: 'none' }, color: tokens.muted, fontWeight: 400 }}>
                    {' '}
                    PMTS
                  </Box>
                </Box>
                <Box sx={{ width: { xs: '100%', md: 236 }, textAlign: { md: 'right' }, order: { xs: 2, md: 0 } }}>
                  <Box component="strong" sx={{ color: solution ? tokens.primary : tokens.subtle }}>
                    {formatInt(solution)}
                  </Box>
                  <Box component="span" sx={{ display: { md: 'none' }, color: tokens.muted }}>
                    {' '}
                    para Pré-Solução
                  </Box>
                  {solution > 0 && (
                    <Box component="span" sx={{ color: tokens.muted, fontSize: 12 }}>
                      {' '}
                      · temos {formatInt(g.solution.HAVE)} · pendente{' '}
                      <Box component="span" sx={{ color: g.solution.MISSING ? chipTones.yellow.fg : tokens.muted, fontWeight: g.solution.MISSING ? 700 : 400 }}>
                        {formatInt(g.solution.MISSING)}
                      </Box>{' '}
                      · a conferir {formatInt(g.solution.TO_CHECK)}
                    </Box>
                  )}
                </Box>
                <Box sx={{ width: { md: 72 }, textAlign: { md: 'right' }, color: g.inRollup ? tokens.ink : tokens.subtle, whiteSpace: 'nowrap', order: { xs: 1, md: 0 } }}>
                  {formatInt(g.inRollup)}
                  <Box component="span" sx={{ display: { md: 'none' }, color: tokens.muted }}>
                    {' '}
                    no Rollup
                  </Box>
                </Box>
              </Box>
            </ButtonBase>
          </Box>
        );
      })}
    </Box>
  );
}

function Mini({ label, value, tone }: { label: string; value: number; tone?: 'red' | 'yellow' }) {
  const color = value && tone ? chipTones[tone].fg : value ? tokens.ink : tokens.subtle;
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ fontSize: 11.5, color: tokens.tableHead, whiteSpace: 'nowrap' }}>{label}</Box>
      <Box sx={{ fontFamily: tokens.fontDisplay, fontSize: 22, fontWeight: 800, color, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }}>{formatInt(value)}</Box>
    </Box>
  );
}

/** One project of Rollup: its sites per stage, the tasks that need someone, the sheet and the next goal. */
function ProjectCard({ p, base }: { p: ProjectOverview; base: string }) {
  const solution = solutionTotal(p.pmo.solution);
  const goal = p.nextTarget;
  return (
    <Panel component="article">
      <PanelHead
        title={p.name}
        subtitle={`${p.clientName} · ${plural(p.siteCount, 'site', 'sites')}`}
        actions={
          <Button component={RouterLink} to={`${base}/projetos/${p.id}`} variant="outline" size="small" endIcon={<ArrowRight />} aria-label={`Abrir o projeto ${p.name}`}>
            Abrir
          </Button>
        }
      />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 1.5, '@media (max-width: 420px)': { gridTemplateColumns: 'repeat(2, minmax(0,1fr))' } }}>
          <Mini label="Tarefas abertas" value={p.tasks.open} />
          <Mini label="Atrasadas" value={p.tasks.overdue} tone="red" />
          <Mini label="Para revisar" value={p.tasks.review} tone="yellow" />
          <Mini label="Liberadas sem executor" value={p.tasks.unassigned} tone="yellow" />
        </Box>
        <Box>
          <Box sx={{ fontSize: 12, fontWeight: 700, color: tokens.label, mb: 1 }}>Sites por etapa</Box>
          <StageList stages={p.stages} />
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, pt: 2, borderTop: `1px solid ${tokens.lineSoft}`, fontSize: 13 }}>
          <Between
            label="Na planilha do PMO"
            value={
              p.pmo.linked ? (
                <span>
                  {plural(p.pmo.linked, 'PMTS', 'PMTS')} · {formatInt(solution)} para Pré-Solução
                  {solution > 0 && (
                    <Box component="span" sx={{ color: tokens.muted, fontWeight: 400 }}>
                      {' '}
                      (temos {formatInt(p.pmo.solution.HAVE)}, pendente {formatInt(p.pmo.solution.MISSING)}, a conferir {formatInt(p.pmo.solution.TO_CHECK)})
                    </Box>
                  )}
                </span>
              ) : (
                <Box component="span" sx={{ color: tokens.muted, fontWeight: 400 }}>
                  nenhum site veio da planilha
                </Box>
              )
            }
          />
          {p.pmo.withClient > 0 && <Between label="Pré-Solução com o cliente" value={formatInt(p.pmo.withClient)} />}
          <Between
            label="Próxima meta"
            value={
              goal ? (
                <span>
                  {formatMonth(goal.month)}: {formatInt(goal.sent)} de {plural(goal.sites, 'site enviado', 'sites enviados')}
                </span>
              ) : (
                <Box component="span" sx={{ color: tokens.muted, fontWeight: 400 }}>
                  sem meta daqui para frente
                </Box>
              )
            }
          />
          {goal && goal.sites > 0 && (
            <Box
              role="img"
              aria-label={`${goal.sent} de ${goal.sites} sites da meta enviados ao cliente`}
              sx={{ height: 6, borderRadius: '3px', background: tokens.lineSoft, overflow: 'hidden' }}
            >
              <Box sx={{ height: '100%', width: `${(goal.sent / goal.sites) * 100}%`, background: tokens.primary, borderRadius: '3px' }} />
            </Box>
          )}
        </Box>
      </PanelBody>
    </Panel>
  );
}

/** The team in numbers. Loads on its own: a failure here does not take the rest of the page down. */
function TeamPanel({ base }: { base: string }) {
  const users = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get<UsersResponse>('/users'),
  });
  const partners = useQuery({
    queryKey: ['partners'],
    queryFn: () => api.get<{ items: PartnerRow[] }>('/partners'),
  });
  const failed = [users, partners].find((q) => q.isError);
  return (
    <Panel>
      <PanelHead
        title="Equipe"
        actions={
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button component={RouterLink} to={`${base}/parceiros`} variant="outline" size="small">
              Executores
            </Button>
            <Button component={RouterLink} to={`${base}/usuarios`} variant="outline" size="small">
              Usuários
            </Button>
          </Box>
        }
      />
      {failed ? (
        <ErrorBlock
          error={failed.error}
          onRetry={() => {
            void users.refetch();
            void partners.refetch();
          }}
        />
      ) : !users.data || !partners.data ? (
        <LoadingBlock />
      ) : (
        <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, fontSize: 13.5 }}>
          <Between label="Executores ativos" value={formatInt(partners.data.items.filter((p) => p.active).length)} />
          <Between label="Executores com login" value={formatInt(users.data.summary.partners)} />
          <Between
            label="Aguardando 1º acesso"
            value={
              <Box component="span" sx={{ color: users.data.summary.pending ? chipTones.yellow.fg : undefined }}>
                {formatInt(users.data.summary.pending)}
              </Box>
            }
          />
          <Between label="Usuários PMO" value={formatInt(users.data.summary.pmo)} />
        </PanelBody>
      )}
    </Panel>
  );
}

export default function AdminHomePage() {
  const { user } = useAuth();
  const { base } = useArea();
  const [by, setBy] = useState<OverviewGroupBy>('megaProject');
  const [selected, setSelected] = useState<string | null>(null);
  const currentMonth = todayLocal().slice(0, 7);
  const sheet = useQuery({
    queryKey: ['pmo', 'overview', by],
    queryFn: () => api.get<SheetOverview>(`/pmo/overview?by=${by}`),
    placeholderData: (prev) => prev,
  });
  const projects = useQuery({
    queryKey: ['projects', 'overview'],
    queryFn: () => api.get<ProjectsOverview>('/projects/overview'),
  });
  const queries = [sheet, projects];
  const failed = queries.find((q) => q.isError);

  const heading = (
    <PageHeading
      eyebrow="Visão geral"
      title={`Olá, ${user?.name.split(' ')[0] ?? ''}.`}
      subtitle="Aqui você acompanha o rollout de todos os projetos: a planilha do PMO e o andamento no Rollup."
    />
  );
  if (failed)
    return (
      <>
        {heading}
        <ErrorBlock error={failed.error} onRetry={() => queries.forEach((q) => void q.refetch())} />
      </>
    );
  if (!sheet.data || !projects.data)
    return (
      <>
        {heading}
        <LoadingBlock />
      </>
    );

  const s = sheet.data;
  const group = selected === null ? null : s.groups.find((g) => (g.key ?? '') === selected);
  const queue = group ? group.solutionByMonth : s.solutionByMonth;
  const overdue = projects.data.items.reduce((t, p) => t + p.tasks.overdue, 0);
  const solution = solutionTotal(s.totals.solution);
  const ep = s.totals.solution;
  // Labels follow the data on screen: while another grouping loads, the previous one stays named.
  const byLabel = GROUP_BY_OPTIONS.find((o) => o.value === s.by)?.label ?? '';
  const switching = sheet.isPlaceholderData;

  return (
    <>
      {heading}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <StatsRail
          tour="admin-stats"
          items={[
            { label: 'PMTS na planilha', value: formatInt(s.totals.total), sub: s.importedAt ? `de ${formatDateTime(s.importedAt)}` : 'nenhuma importada' },
            { label: 'Fazer Pré-Solução', value: formatInt(solution), color: solution ? tokens.primary : undefined, sub: 'WR pendente' },
            { label: 'Projeto executivo: temos', value: formatInt(ep.HAVE), color: ep.HAVE ? tokens.green : undefined },
            { label: 'Projeto executivo: pendente', value: formatInt(ep.MISSING), color: ep.MISSING ? chipTones.yellow.fg : undefined, sub: 'conferido, cobrar' },
            { label: 'Projeto executivo: a conferir', value: formatInt(ep.TO_CHECK), sub: 'ninguém olhou ainda' },
            { label: 'Pré-Solução com o cliente', value: formatInt(s.totals.steps.SOLUTION_CLIENT) },
            { label: 'Tarefas atrasadas', value: formatInt(overdue), color: overdue ? tokens.danger : undefined, sub: 'em todos os projetos' },
          ]}
        />

        {!s.importedAt && (
          <Note>
            Nenhuma planilha do PMO foi importada ainda. Os números da planilha aparecem aqui depois da primeira importação no{' '}
            <RouterLink to={`${base}/pmo`}>Painel PMO</RouterLink>.
          </Note>
        )}

        <Panel tour="home-sheet">
          <PanelHead
            title={`Projetos da planilha do PMO, por ${byLabel.toLowerCase()}`}
            subtitle="O que falta para nós em cada um. Clique numa linha para ver a fila de Pré-Solução dela."
            actions={
              <Box sx={{ width: 200 }}>
                <SelectInput
                  label="Agrupar por"
                  value={by}
                  options={GROUP_BY_OPTIONS}
                  onValueChange={(v) => {
                    setBy(v as OverviewGroupBy);
                    setSelected(null);
                  }}
                />
              </Box>
            }
          />
          <PanelBody>
            <Box aria-busy={switching} sx={{ display: 'flex', flexDirection: 'column', gap: 2, opacity: switching ? 0.5 : 1, transition: 'opacity .15s' }}>
              <StepsLegend withNone={s.totals.steps.none > 0} />
              <SheetGroups groups={s.groups} selected={selected} onSelect={setSelected} by={s.by} />
            </Box>
          </PanelBody>
        </Panel>

        <TwoCol ratio="1.2fr .8fr">
          <Panel tour="home-queue">
            <PanelHead
              title="Fila da Pré-Solução, por meta"
              subtitle={
                group
                  ? `Só ${group.label ?? NO_GROUP}. Clique na linha de novo para ver todos.`
                  : 'PMTS com o WR pendente (a Pré-Solução é nossa), em todos os projetos da planilha.'
              }
              actions={
                <Button component={RouterLink} to={`${base}/pmo`} variant="outline" size="small" endIcon={<ArrowRight />}>
                  Painel PMO
                </Button>
              }
            />
            <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <ExecutiveLegend />
              <SolutionMonths months={queue} current={currentMonth} />
              <Typography sx={{ fontSize: 12, color: tokens.muted }}>
                Números à direita: total · temos / pendente / a conferir. Marque o projeto executivo no Painel PMO ou na lista de sites do projeto.
              </Typography>
            </PanelBody>
          </Panel>
          <TeamPanel base={base} />
        </TwoCol>

        <Box component="section" aria-labelledby="home-projects-title" data-tour="home-projects">
          <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
            <Typography id="home-projects-title" variant="h2" component="h2">
              Projetos no Rollup
            </Typography>
            <Button component={RouterLink} to={`${base}/projetos`} variant="link" endIcon={<ArrowRight />}>
              Todos os projetos
            </Button>
          </Box>
          {projects.data.items.length ? (
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'repeat(2, minmax(0,1fr))' }, gap: 2.5 }}>
              {projects.data.items.map((p) => (
                <ProjectCard key={p.id} p={p} base={base} />
              ))}
            </Box>
          ) : (
            <Note>Nenhum projeto ativo ainda.</Note>
          )}
        </Box>
      </Box>
    </>
  );
}
