import { Box, type SxProps, type Theme, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import { tokens } from '@/theme/tokens';

/** Page title + subtitle + actions (design: .page-heading). */
export function PageHeading({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <Box
      sx={(t) => ({
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 3,
        mb: 3.5,
        [t.breakpoints.down('sm')]: {
          alignItems: 'flex-start',
          flexDirection: 'column',
          gap: 1.75,
          mb: 3,
        },
      })}
    >
      <Box sx={{ minWidth: 0 }}>
        {eyebrow && <Eyebrow sx={{ mb: 1.25 }}>{eyebrow}</Eyebrow>}
        <Typography variant="h1" sx={(t) => ({ [t.breakpoints.down('sm')]: { fontSize: 22 } })}>
          {title}
        </Typography>
        {subtitle && (
          <Typography
            sx={{
              fontSize: 12,
              color: tokens.muted,
              mt: 0.875,
              lineHeight: 1.65,
            }}
          >
            {subtitle}
          </Typography>
        )}
      </Box>
      {actions && (
        <Box
          sx={{
            display: 'flex',
            gap: 1,
            alignItems: 'center',
            flexShrink: 0,
            flexWrap: 'wrap',
          }}
        >
          {actions}
        </Box>
      )}
    </Box>
  );
}

export function Eyebrow({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }) {
  return (
    <Typography component="div" variant="overline" sx={[{ color: tokens.muted, display: 'block' }, ...(Array.isArray(sx) ? sx : [sx])]}>
      {children}
    </Typography>
  );
}

/** White bordered surface (design: .panel). `tour` names it for the guided tour (data-tour). */
export function Panel({
  children,
  sx,
  component = 'section',
  tour,
}: {
  children: ReactNode;
  sx?: SxProps<Theme>;
  component?: 'section' | 'aside' | 'article' | 'div';
  tour?: string;
}) {
  return (
    <Box
      component={component}
      data-tour={tour}
      sx={[
        {
          background: tokens.white,
          border: `1px solid ${tokens.line}`,
          borderRadius: `${tokens.radius}px`,
          overflow: 'hidden',
          minWidth: 0,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children}
    </Box>
  );
}

export function PanelHead({ title, subtitle, actions, eyebrow }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <Box
      sx={(t) => ({
        px: 2.5,
        py: 2.25,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 2,
        borderBottom: `1px solid ${tokens.line}`,
        [t.breakpoints.down('sm')]: { p: 2, flexWrap: 'wrap' },
      })}
    >
      <Box sx={{ minWidth: 0 }}>
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        {title && (
          <Typography
            component="h2"
            sx={{
              fontSize: 16,
              fontWeight: 600,
              letterSpacing: '-0.3px',
              mb: subtitle ? 0.375 : 0,
            }}
          >
            {title}
          </Typography>
        )}
        {subtitle && <Typography sx={{ fontSize: 12, color: tokens.muted }}>{subtitle}</Typography>}
      </Box>
      {actions && (
        <Box
          sx={{
            display: 'flex',
            gap: 1,
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          {actions}
        </Box>
      )}
    </Box>
  );
}

export function PanelBody({ children, sx, flush = false }: { children: ReactNode; sx?: SxProps<Theme>; flush?: boolean }) {
  return (
    <Box
      sx={[
        (t) => ({
          p: flush ? 0 : 2.5,
          [t.breakpoints.down('sm')]: { p: flush ? 0 : 2.25 },
        }),
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children}
    </Box>
  );
}

/** Two columns 1.4fr / .7fr that stack on mobile (design: .two-col). */
export function TwoCol({ children, ratio = '1.4fr .7fr', sx }: { children: ReactNode; ratio?: string; sx?: SxProps<Theme> }) {
  const [a, b] = ratio.split(' ');
  return (
    <Box
      sx={[
        (t) => ({
          display: 'grid',
          gridTemplateColumns: `minmax(0,${a}) minmax(300px,${b})`,
          gap: 3,
          alignItems: 'start',
          [t.breakpoints.down('md')]: { gridTemplateColumns: 'minmax(0,1fr)' },
          [t.breakpoints.down('sm')]: { gap: 2.25 },
        }),
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children}
    </Box>
  );
}

export function FormGrid({ children, columns = 2 }: { children: ReactNode; columns?: number }) {
  return (
    <Box
      sx={(t) => ({
        display: 'grid',
        gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))`,
        gap: 2.5,
        [t.breakpoints.down('sm')]: { gridTemplateColumns: '1fr', gap: 2 },
      })}
    >
      {children}
    </Box>
  );
}

export function Stack({ children, gap = 3, sx }: { children: ReactNode; gap?: number; sx?: SxProps<Theme> }) {
  return <Box sx={[{ display: 'flex', flexDirection: 'column', gap, minWidth: 0 }, ...(Array.isArray(sx) ? sx : [sx])]}>{children}</Box>;
}

/** label ↔ value row (design: .between). */
export function Between({ label, value, strong = true, sx }: { label: ReactNode; value: ReactNode; strong?: boolean; sx?: SxProps<Theme> }) {
  return (
    <Box
      sx={[
        {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
          fontSize: 13,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      <Box component="span" sx={{ color: tokens.muted, minWidth: 0 }}>
        {label}
      </Box>
      <Box
        component={strong ? 'strong' : 'span'}
        sx={{
          fontWeight: strong ? 600 : 400,
          textAlign: 'right',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </Box>
    </Box>
  );
}

/** Row of a vertical list with divider (design: .list-row). */
export function ListRow({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }) {
  return (
    <Box
      sx={[
        {
          py: 1.875,
          borderBottom: `1px solid ${tokens.line}`,
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          '&:last-of-type': { borderBottom: 0 },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children}
    </Box>
  );
}

export function Divider() {
  return <Box role="separator" sx={{ borderTop: `1px solid ${tokens.line}`, my: 2.5 }} />;
}

export function SideNote({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        background: tokens.soft,
        borderLeft: `2px solid ${tokens.primary}`,
        px: 2,
        py: 1.75,
        fontSize: 12,
        color: tokens.muted,
      }}
    >
      {children}
    </Box>
  );
}

export function ActionBar({ children, align = 'flex-end', sx }: { children: ReactNode; align?: 'flex-end' | 'flex-start' | 'space-between'; sx?: SxProps<Theme> }) {
  return (
    <Box
      sx={[
        {
          pt: 2.5,
          display: 'flex',
          justifyContent: align,
          alignItems: 'center',
          gap: 1.25,
          flexWrap: 'wrap',
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children}
    </Box>
  );
}

export function Muted({ children, small = false, sx }: { children: ReactNode; small?: boolean; sx?: SxProps<Theme> }) {
  return (
    <Typography component="p" sx={[{ color: tokens.muted, fontSize: small ? 12 : 13, lineHeight: 1.65 }, ...(Array.isArray(sx) ? sx : [sx])]}>
      {children}
    </Typography>
  );
}

/** Photo with fixed height and cover fit (object-fit cover). */
export function Photo({ src, alt, height = 220, sx }: { src?: string | null; alt: string; height?: number | object; sx?: SxProps<Theme> }) {
  return (
    <Box
      component="img"
      src={src ?? undefined}
      alt={alt}
      loading="lazy"
      sx={[
        {
          display: 'block',
          width: '100%',
          height,
          objectFit: 'cover',
          borderRadius: '6px',
          background: tokens.surfaceMuted,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}
