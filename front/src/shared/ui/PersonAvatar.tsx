import { Box, Tooltip } from '@mui/material';
import { UserRound } from 'lucide-react';

import { avatarColor, initials } from '@/lib/initials';
import { tokens } from '@/theme/tokens';

/**
 * A person's round avatar with the initials of the first and last names (no photos), the color
 * fixed per name. Without a person: an empty dashed circle ("sem executor").
 */
export function PersonAvatar({ name, size = 24, emptyLabel = 'Sem executor' }: { name: string | null | undefined; size?: number; emptyLabel?: string }) {
  const label = name?.trim() || emptyLabel;
  return (
    <Tooltip title={label}>
      {name?.trim() ? (
        <Box
          component="span"
          role="img"
          aria-label={label}
          sx={{
            width: size,
            height: size,
            flexShrink: 0,
            borderRadius: '50%',
            display: 'inline-grid',
            placeItems: 'center',
            background: avatarColor(name),
            color: '#FFFFFF',
            fontSize: Math.round(size * 0.42),
            fontWeight: 700,
            letterSpacing: '0.02em',
            lineHeight: 1,
            userSelect: 'none',
          }}
        >
          {initials(name)}
        </Box>
      ) : (
        <Box
          component="span"
          role="img"
          aria-label={label}
          sx={{
            width: size,
            height: size,
            flexShrink: 0,
            borderRadius: '50%',
            display: 'inline-grid',
            placeItems: 'center',
            border: `1px dashed ${tokens.subtle}`,
            color: tokens.subtle,
          }}
        >
          <UserRound size={Math.round(size * 0.58)} />
        </Box>
      )}
    </Tooltip>
  );
}
