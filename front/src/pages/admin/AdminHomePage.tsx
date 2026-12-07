import { Box, Button, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Link as RouterLink } from 'react-router-dom';

import { useArea } from '@/context/area';
import { useAuth } from '@/context/AuthContext';
import type { PartnerRow, UsersResponse } from '@/features/admin/types';
import { api } from '@/shared/api/client';
import { StatsRail } from '@/shared/ui/Feedback';
import { PageHeading, Panel } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { chipTones, tokens } from '@/theme/tokens';

/** Pipeline stages, drawn with the slanted bars of the brand. Projects and sites arrive in phase 1. */
const STAGES = ['Demanda recebida', 'Pacote de entrada', 'Pré-Solução', 'PPI', 'Enviado ao cliente', 'Aprovado pelo cliente'];

function StageStrip() {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: {
          xs: 'repeat(2, 1fr)',
          sm: 'repeat(3, 1fr)',
          lg: `repeat(${STAGES.length}, 1fr)`,
        },
        gap: 1.5,
      }}
    >
      {STAGES.map((stage, i) => (
        <Box
          key={stage}
          sx={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: 1.25,
            minWidth: 0,
          }}
        >
          <Box
            aria-hidden
            sx={{
              width: 10,
              height: 18 + i * 6,
              flexShrink: 0,
              borderRadius: '2px',
              transform: 'skewX(-14deg)',
              background: i === STAGES.length - 1 ? tokens.accent : i >= 3 ? tokens.primary : tokens.stageSoft,
            }}
          />
          <Box sx={{ minWidth: 0 }}>
            <Box
              sx={{
                fontFamily: tokens.fontDisplay,
                fontSize: 11,
                fontWeight: 700,
                color: tokens.subtle,
                letterSpacing: '0.06em',
              }}
            >
              {String(i + 1).padStart(2, '0')}
            </Box>
            <Box
              sx={{
                fontSize: 13,
                fontWeight: 600,
                color: tokens.ink,
                lineHeight: 1.3,
              }}
            >
              {stage}
            </Box>
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export default function AdminHomePage() {
  const { user } = useAuth();
  const { base } = useArea();
  const users = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get<UsersResponse>('/users'),
  });
  const partners = useQuery({
    queryKey: ['partners'],
    queryFn: () => api.get<{ items: PartnerRow[] }>('/partners'),
  });

  return (
    <>
      <PageHeading eyebrow="Visão geral" title={`Olá, ${user?.name.split(' ')[0] ?? ''}.`} subtitle="Aqui você acompanha o rollout de todos os projetos." />
      {users.isPending || partners.isPending ? (
        <LoadingBlock />
      ) : users.isError || partners.isError ? (
        <ErrorBlock
          error={users.error ?? partners.error}
          onRetry={() => {
            void users.refetch();
            void partners.refetch();
          }}
        />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <StatsRail
            tour="admin-stats"
            items={[
              {
                label: 'Executores ativos',
                value: String(partners.data.items.filter((p) => p.active).length),
              },
              {
                label: 'Executores com login',
                value: String(users.data.summary.partners),
              },
              {
                label: 'Aguardando 1º acesso',
                value: String(users.data.summary.pending),
                color: users.data.summary.pending ? chipTones.yellow.fg : undefined,
              },
              { label: 'Usuários PMO', value: String(users.data.summary.pmo) },
            ]}
          />
          <Panel sx={{ p: { xs: 2.5, sm: 3.5 } }}>
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 2,
                flexWrap: 'wrap',
                mb: 3,
              }}
            >
              <Box>
                <Typography variant="h2" component="h2">
                  Pipeline padrão de cada site
                </Typography>
                <Typography
                  sx={{
                    color: tokens.muted,
                    fontSize: 14,
                    mt: 0.5,
                    maxWidth: 620,
                  }}
                >
                  Os projetos, a demanda do cliente e o andamento de cada site entram aqui na próxima etapa. Por enquanto, deixe executores e pessoas cadastrados.
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Button component={RouterLink} to={`${base}/parceiros`} variant="outline" endIcon={<ArrowRight />}>
                  Executores
                </Button>
                <Button component={RouterLink} to={`${base}/usuarios`} variant="outline" endIcon={<ArrowRight />}>
                  Usuários
                </Button>
              </Box>
            </Box>
            <StageStrip />
          </Panel>
        </Box>
      )}
    </>
  );
}
