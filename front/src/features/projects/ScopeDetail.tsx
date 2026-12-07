import { Box } from '@mui/material';

import { tokens } from '@/theme/tokens';

import { scopeLines } from './scopeLines';

/** The site's scope detail, one topic per line (label on the left on wide screens). */
export function ScopeDetail({ text }: { text: string | null | undefined }) {
  const lines = scopeLines(text);
  if (!lines.length) return null;
  if (lines.length === 1 && !lines[0].label) {
    return <Box sx={{ fontSize: 13.5, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{lines[0].value}</Box>;
  }
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(120px, 190px) 1fr' }, columnGap: 2, rowGap: 0.75, fontSize: 13.5 }}>
      {lines.map((l, i) => (
        <Box key={i} sx={{ display: 'contents' }}>
          <Box component="dt" sx={{ color: tokens.muted }}>
            {l.label}
          </Box>
          <Box component="dd" sx={{ m: 0, color: tokens.ink, mb: { xs: 0.75, sm: 0 }, overflowWrap: 'anywhere' }}>
            {l.value}
          </Box>
        </Box>
      ))}
    </Box>
  );
}
