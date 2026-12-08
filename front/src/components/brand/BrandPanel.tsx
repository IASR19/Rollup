import { Box, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import { tokens } from '@/theme/tokens';

import { EzTechCredit } from './EzTechCredit';
import { RollupLogo } from './Logo';

/** Outlined slanted shapes from the identity guide ("padrões visuais"), used as a quiet texture. */
const pattern = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="150" viewBox="0 0 180 150"><g fill="none" stroke="#295BFF" stroke-opacity=".22" stroke-width="1.2"><path d="M20 140 L48 40 Q52 28 64 28 L84 28 L54 132 Q50 140 40 140 Z"/><path d="M104 120 L132 20 Q136 8 148 8 L168 8 L138 112 Q134 120 124 120 Z"/></g></svg>`,
);

/** Navy brand panel used on the login and access pages. */
export function BrandPanel({ children }: { children?: ReactNode }) {
  return (
    <Box
      component="section"
      sx={(t) => ({
        position: 'relative',
        overflow: 'hidden',
        background: tokens.navy,
        backgroundImage: `url("data:image/svg+xml,${pattern}")`,
        backgroundPosition: 'right -40px bottom -30px',
        color: '#FFFFFF',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        p: { xs: '28px 24px', md: '56px 64px' },
        gap: 4,
        [t.breakpoints.down('md')]: { minHeight: 'auto' },
      })}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
        <RollupLogo size={34} />
        {/* On phones the panel is only this top band: the credit sits beside the logo. */}
        <EzTechCredit logoHeight={34} sx={{ display: { xs: 'flex', md: 'none' } }} />
      </Box>
      <Box sx={{ maxWidth: 440, display: { xs: 'none', md: 'block' } }}>
        <Typography
          component="p"
          sx={{
            fontFamily: tokens.fontDisplay,
            fontSize: 40,
            lineHeight: 1.12,
            fontWeight: 800,
            letterSpacing: '-0.03em',
          }}
        >
          Cada etapa.
          <br />
          <Box component="span" sx={{ color: tokens.accent }}>
            Sob controle.
          </Box>
        </Typography>
        <Typography sx={{ mt: 2.5, fontSize: 15, lineHeight: 1.65, color: '#B8C7D8' }}>
          Plataforma de controle do rollout de documentação de engenharia de sites de telecomunicações.
        </Typography>
        {children}
      </Box>
      <Box
        sx={{
          display: { xs: 'none', md: 'flex' },
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 2.5,
        }}
      >
        <Box sx={{ fontSize: 12, color: '#6F87A3' }}>Demanda · Pré-Solução · PPI · Revisão · Cliente</Box>
        <EzTechCredit logoHeight={56} />
      </Box>
    </Box>
  );
}
