import { Box, Tab, Tabs } from '@mui/material';
import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';

import { PageHeading } from '@/shared/ui/Layout';
import { LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import { ChatOffNote, ChatSwitch } from './ChatSwitch';

const OverviewTab = lazy(() => import('./OverviewTab'));
const EffectivenessTab = lazy(() => import('./EffectivenessTab'));
const RankingsTab = lazy(() => import('./RankingsTab'));
const AiSettingsTab = lazy(() => import('./AiSettingsTab'));
const ChatTab = lazy(() => import('./ChatTab'));

const TABS = [
  { key: 'visao-geral', label: 'Visão geral' },
  { key: 'efetividade', label: 'Efetividade' },
  { key: 'rankings', label: 'Rankings' },
  { key: 'chat', label: 'Chat' },
  { key: 'configuracao', label: 'Configuração' },
] as const;

/** Filters shared by Efetividade and Rankings: they survive a tab change (page and ranking kind do not). */
const SHARED_FILTERS = ['tipo', 'mes', 'empresa', 'executor'];

/** Gestão de IA (superadmin): cost and balance of the AI (pre-review and Rollup Bot), how well it works, and its settings. */
export default function AiAdminPage() {
  const [params, setParams] = useSearchParams();
  const index = Math.max(
    0,
    TABS.findIndex((t) => t.key === params.get('aba')),
  );
  const tab = TABS[index].key;
  return (
    <>
      <PageHeading
        eyebrow="Administração"
        title="Gestão de IA"
        subtitle="Quanto a pré-revisão e o Rollup Bot custam, quanto ainda dá para gastar e como a IA está funcionando."
        actions={<ChatSwitch />}
      />
      <ChatOffNote />
      <Tabs
        value={index}
        onChange={(_, v: number) => {
          const next = new URLSearchParams();
          if (v !== 0) next.set('aba', TABS[v].key);
          for (const key of SHARED_FILTERS) {
            const value = params.get(key);
            if (value) next.set(key, value);
          }
          setParams(next, { replace: true });
        }}
        variant="scrollable"
        scrollButtons="auto"
        sx={{ mb: 3, borderBottom: `1px solid ${tokens.line}` }}
        aria-label="Seções da Gestão de IA"
      >
        {TABS.map((t) => (
          <Tab key={t.key} label={t.label} />
        ))}
      </Tabs>
      <Box role="tabpanel">
        <Suspense fallback={<LoadingBlock />}>
          {tab === 'visao-geral' && <OverviewTab />}
          {tab === 'configuracao' && <AiSettingsTab />}
          {tab === 'efetividade' && <EffectivenessTab />}
          {tab === 'rankings' && <RankingsTab />}
          {tab === 'chat' && <ChatTab />}
        </Suspense>
      </Box>
    </>
  );
}
