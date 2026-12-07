import { Box, IconButton } from '@mui/material';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { formatInt } from '@/lib/format';
import { tokens } from '@/theme/tokens';

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 2,
        px: 2,
        py: 1.25,
        borderTop: `1px solid ${tokens.lineSoft}`,
        fontSize: 13,
        color: tokens.muted,
      }}
    >
      <span>
        {formatInt(from)}–{formatInt(to)} de {formatInt(total)}
      </span>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <IconButton size="small" aria-label="Página anterior" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft size={18} />
        </IconButton>
        <Box component="span" sx={{ minWidth: 64, textAlign: 'center' }}>
          {page} / {pages}
        </Box>
        <IconButton size="small" aria-label="Próxima página" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          <ChevronRight size={18} />
        </IconButton>
      </Box>
    </Box>
  );
}
