import { Box, type SxProps, type Theme } from '@mui/material';
import { useId } from 'react';

import { tokens } from '@/theme/tokens';

/**
 * Rollup symbol: three rising slanted bars (each stage of the rollout) closed by the lime "P" arc.
 * Vector redraw of the identity guide; replace with the official SVG when available.
 */
export function RollupSymbol({ size = 32, sx }: { size?: number; sx?: SxProps<Theme> }) {
  const id = useId().replace(/:/g, '');
  return (
    <Box component="svg" viewBox="0 0 52 44" width={size * (52 / 44)} height={size} aria-hidden sx={sx}>
      <defs>
        <linearGradient id={`b${id}`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#1E46D6" />
          <stop offset="1" stopColor="#295BFF" />
        </linearGradient>
        <linearGradient id={`g${id}`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#295BFF" />
          <stop offset="1" stopColor="#B7E34B" />
        </linearGradient>
      </defs>
      <path d="M4 42 L8 26 L15 26 L11 42 Z" fill={`url(#b${id})`} />
      <path d="M14 40 L19 20 L26 20 L21 40 Z" fill={`url(#b${id})`} />
      <path d="M24 38 L30 14 L37 14 L31 38 Z" fill={`url(#g${id})`} />
      <path
        d="M30 2 H41 C47.6 2 51.2 7.4 49.6 13.2 C48.2 18.4 43.6 21.6 38.4 21.6 H35.2 L37 14.4 H39.4 C41.6 14.4 43 13.2 43.4 11.6 C43.9 9.8 42.8 8.6 40.8 8.6 H28.4 Z"
        style={{ fill: tokens.accent }}
      />
    </Box>
  );
}

/** Horizontal logo (symbol + wordmark). `tone="light"` for dark backgrounds. */
export function RollupLogo({ size = 28, tone = 'light', sx }: { size?: number; tone?: 'light' | 'dark'; sx?: SxProps<Theme> }) {
  return (
    <Box
      sx={[
        {
          display: 'inline-flex',
          alignItems: 'center',
          gap: `${Math.round(size * 0.32)}px`,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
      role="img"
      aria-label="Rollup"
    >
      <RollupSymbol size={size} />
      <Box
        component="span"
        aria-hidden
        sx={{
          fontFamily: tokens.fontDisplay,
          fontWeight: 800,
          fontSize: size * 0.95,
          lineHeight: 1,
          letterSpacing: '-0.035em',
          color: tone === 'light' ? '#FFFFFF' : tokens.navy,
        }}
      >
        Rollup
      </Box>
    </Box>
  );
}
