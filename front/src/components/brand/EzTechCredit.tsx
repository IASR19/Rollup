import { Box, type SxProps, type Theme } from '@mui/material';

import { tokens } from '@/theme/tokens';

/** Official EzTech Information logo, white version (for the navy brand surfaces), 184 × 168 px. */
const LOGO = '/brand/eztech-logo-white.png';

/**
 * "Desenvolvido pela EzTech Information": credit to the company that built the platform, with its
 * official logo as delivered (no redraw). Only for the navy surfaces (login panel, sidebar), which
 * are navy in both themes.
 */
export function EzTechCredit({ logoHeight = 40, sx }: { logoHeight?: number; sx?: SxProps<Theme> }) {
  return (
    <Box sx={[{ display: 'flex', alignItems: 'center', gap: 1.25 }, ...(Array.isArray(sx) ? sx : [sx])]}>
      <Box
        component="span"
        sx={{
          fontFamily: tokens.fontDisplay,
          fontSize: 9.5,
          fontWeight: 700,
          lineHeight: 1.45,
          letterSpacing: '0.14em',
          textTransform: 'uppercase',
          color: '#6F87A3',
          textAlign: 'right',
        }}
      >
        Desenvolvido
        <br />
        pela
      </Box>
      <Box
        component="img"
        src={LOGO}
        alt="EzTech Information"
        width={Math.round((logoHeight * 184) / 168)}
        height={logoHeight}
        sx={{ display: 'block', flexShrink: 0 }}
      />
    </Box>
  );
}
