import { Box, type SxProps, type Theme } from '@mui/material';
import { CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { chipTones, noteTones, type Tone, tokens } from '@/theme/tokens';

/** Small status label (design: .chip). Always text — color never stands alone. */
export function StatusChip({ label, tone = 'neutral', sx }: { label: ReactNode; tone?: Tone; sx?: SxProps<Theme> }) {
  const t = chipTones[tone];
  return (
    <Box
      component="span"
      sx={[
        {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          px: '8px',
          py: '3px',
          fontSize: 12,
          fontWeight: 600,
          lineHeight: 1.4,
          borderRadius: '4px',
          whiteSpace: 'nowrap',
          width: 'max-content',
          maxWidth: '100%',
          background: t.bg,
          color: t.fg,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {label}
    </Box>
  );
}

/** Inline notice (design: .note). */
export function Note({ children, tone = 'info', sx }: { children: ReactNode; tone?: keyof typeof noteTones; sx?: SxProps<Theme> }) {
  const t = noteTones[tone];
  const Icon = tone === 'yellow' || tone === 'red' ? TriangleAlert : tone === 'green' ? CircleCheck : Info;
  return (
    <Box
      role={tone === 'red' ? 'alert' : 'note'}
      sx={[
        {
          px: 1.75,
          py: 1.5,
          display: 'flex',
          alignItems: 'flex-start',
          gap: 1.125,
          border: `1px solid ${t.border}`,
          background: t.bg,
          color: t.fg,
          borderRadius: `${tokens.radiusSm}px`,
          fontSize: 13,
          lineHeight: 1.6,
          '& svg': { flexShrink: 0, mt: '1px' },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Icon size={15} />
      <Box component="span" sx={{ minWidth: 0 }}>
        {children}
      </Box>
    </Box>
  );
}

export interface StatItem {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  color?: string;
}

/** Metrics rail with dividers (design: .stats-rail). `tour` names it for the guided tour (data-tour). */
export function StatsRail({ items, sx, tour }: { items: StatItem[]; sx?: SxProps<Theme>; tour?: string }) {
  return (
    <Box
      data-tour={tour}
      sx={[
        (t) => ({
          display: 'grid',
          gridTemplateColumns: `repeat(${items.length}, minmax(0,1fr))`,
          background: tokens.white,
          border: `1px solid ${tokens.line}`,
          borderRadius: `${tokens.radius}px`,
          py: '23px',
          [t.breakpoints.down('sm')]: {
            gridTemplateColumns: 'repeat(2, minmax(0,1fr))',
            rowGap: '22px',
            py: 2.5,
          },
        }),
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {items.map((item, i) => (
        <Box
          key={item.label}
          sx={(t) => ({
            display: 'flex',
            flexDirection: 'column',
            gap: '7px',
            px: 3,
            minWidth: 0,
            containerType: 'inline-size',
            borderRight: i === items.length - 1 ? 0 : `1px solid ${tokens.line}`,
            [t.breakpoints.down('sm')]: {
              px: 2.5,
              borderRight: i % 2 === 1 || i === items.length - 1 ? 0 : `1px solid ${tokens.line}`,
            },
          })}
        >
          <Box component="span" sx={{ fontSize: 12, color: tokens.tableHead }}>
            {item.label}
          </Box>
          <Box
            component="strong"
            sx={(t) => ({
              fontSize: typeof item.value === 'string' && item.value.length > 16 ? 14 : 'clamp(14px, 16cqw, 27px)',
              fontFamily: tokens.fontDisplay,
              fontWeight: 800,
              lineHeight: 1.2,
              letterSpacing: '-.03em',
              fontVariantNumeric: 'tabular-nums',
              color: item.color,
              overflowWrap: 'anywhere',
              [t.breakpoints.down('sm')]: {
                fontSize: typeof item.value === 'string' && item.value.length > 16 ? 14 : 22,
              },
            })}
          >
            {item.value}
          </Box>
          {item.sub && (
            <Box component="span" sx={{ fontSize: 12, color: tokens.subtle }}>
              {item.sub}
            </Box>
          )}
        </Box>
      ))}
    </Box>
  );
}
