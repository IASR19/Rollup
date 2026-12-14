import { Box, Checkbox, Table, TableBody, TableCell, TableHead, TableRow, useMediaQuery, useTheme } from '@mui/material';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';

import { tokens } from '@/theme/tokens';

import { EmptyState } from './States';

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  /** Hidden on the mobile card (e.g. secondary info already shown in the title). */
  hideOnMobile?: boolean;
  /** Rendered as the card title on mobile. */
  primary?: boolean;
  align?: 'left' | 'right';
  width?: number | string;
}

const focusRing = {
  '&:focus-visible': {
    outline: `2px solid ${tokens.primary}`,
    outlineOffset: -2,
  },
};

/** Clickable rows are also reachable and openable by keyboard (Tab + Enter/Space). */
function rowInteraction<T>(row: T, onRowClick?: (row: T) => void) {
  if (!onRowClick) return {};
  return {
    role: 'button',
    tabIndex: 0,
    onClick: () => onRowClick(row),
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      // Ignore keys coming from controls inside the row (they handle their own activation).
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onRowClick(row);
      }
    },
  };
}

/**
 * Table on desktop, stacked cards on phones (no horizontal overflow).
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  onRowClick,
  ariaLabel,
  selection,
  rowBackground,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  ariaLabel?: string;
  /** Background of a whole row, to tell it apart at a glance (always with a text marker in a cell too). */
  rowBackground?: (row: T) => string | undefined;
  /** Row checkboxes (bulk actions). */
  selection?: {
    selected: ReadonlySet<string>;
    onChange: (next: Set<string>) => void;
    /** Rows that cannot be selected show a disabled checkbox. */
    canSelect?: (row: T) => boolean;
  };
}) {
  const theme = useTheme();
  const mobile = useMediaQuery(theme.breakpoints.down('sm'));

  if (!rows.length) return <>{empty ?? <EmptyState title="Nada por aqui ainda." />}</>;

  const selectable = (row: T) => !selection?.canSelect || selection.canSelect(row);
  const keys = rows.filter(selectable).map(rowKey);
  const allChecked = selection ? keys.length > 0 && keys.every((k) => selection.selected.has(k)) : false;
  const someChecked = selection ? keys.some((k) => selection.selected.has(k)) : false;
  const toggle = (key: string) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    selection.onChange(next);
  };
  const toggleAll = () => {
    if (!selection) return;
    const next = new Set(selection.selected);
    for (const k of keys) {
      if (allChecked) next.delete(k);
      else next.add(k);
    }
    selection.onChange(next);
  };
  const rowCheckbox = (row: T) =>
    selection ? (
      <Checkbox
        size="small"
        checked={selection.selected.has(rowKey(row))}
        disabled={!selectable(row)}
        onClick={(e) => e.stopPropagation()}
        onChange={() => toggle(rowKey(row))}
        inputProps={{ 'aria-label': 'Selecionar linha' }}
        sx={{ p: 0.5 }}
      />
    ) : null;

  if (mobile) {
    const primary = columns.find((c) => c.primary) ?? columns[0];
    const rest = columns.filter((c) => c !== primary && !c.hideOnMobile);
    return (
      <Box component="ul" aria-label={ariaLabel} sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {rows.map((row) => (
          <Box
            component="li"
            key={rowKey(row)}
            {...rowInteraction(row, onRowClick)}
            sx={{
              px: 2,
              py: 1.75,
              borderBottom: `1px solid ${tokens.lineSoft}`,
              '&:last-of-type': { borderBottom: 0 },
              cursor: onRowClick ? 'pointer' : undefined,
              background: rowBackground?.(row),
              ...focusRing,
              display: 'flex',
              flexDirection: 'column',
              gap: 1,
            }}
          >
            <Box
              sx={{
                fontSize: 12,
                fontWeight: 600,
                color: tokens.inputText,
                display: 'flex',
                gap: 1,
                alignItems: 'flex-start',
              }}
            >
              {rowCheckbox(row)}
              <Box sx={{ minWidth: 0, flex: 1 }}>{primary.render(row)}</Box>
            </Box>
            {rest.map((c) => (
              <Box
                key={c.key}
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 2,
                  fontSize: 13,
                }}
              >
                {c.header ? (
                  <Box component="span" sx={{ color: tokens.tableHead, flexShrink: 0 }}>
                    {c.header}
                  </Box>
                ) : (
                  <span />
                )}
                <Box
                  sx={{
                    color: tokens.tableText,
                    textAlign: 'right',
                    minWidth: 0,
                    overflowWrap: 'anywhere',
                  }}
                >
                  {c.render(row)}
                </Box>
              </Box>
            ))}
          </Box>
        ))}
      </Box>
    );
  }

  return (
    <ScrollX>
      <Table aria-label={ariaLabel} size="small">
        <TableHead>
          <TableRow>
            {selection && (
              <TableCell padding="checkbox" sx={{ width: 44 }}>
                <Checkbox
                  size="small"
                  checked={allChecked}
                  indeterminate={!allChecked && someChecked}
                  onChange={toggleAll}
                  disabled={!keys.length}
                  inputProps={{
                    'aria-label': 'Selecionar todas as linhas da página',
                  }}
                  sx={{ p: 0.5 }}
                />
              </TableCell>
            )}
            {columns.map((c) => (
              <TableCell key={c.key} align={c.align} sx={{ width: c.width }}>
                {c.header}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={rowKey(row)}
              hover={Boolean(onRowClick)}
              {...rowInteraction(row, onRowClick)}
              selected={selection?.selected.has(rowKey(row))}
              sx={{ cursor: onRowClick ? 'pointer' : undefined, background: rowBackground?.(row), ...focusRing }}
            >
              {selection && <TableCell padding="checkbox">{rowCheckbox(row)}</TableCell>}
              {columns.map((c, i) => (
                <TableCell key={c.key} align={c.align} sx={i === 0 ? { color: tokens.inputText, fontWeight: 500 } : undefined}>
                  {c.render(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollX>
  );
}

/**
 * Horizontal scroll with a second scrollbar above the content, kept in step with the one below,
 * so a wide table can be moved sideways without first going down to its last row.
 * The top bar shows only when the content is wider than the box.
 */
function ScrollX({ children }: { children: ReactNode }) {
  const top = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const el = body.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      setWidth(el.scrollWidth);
      setOverflows(el.scrollWidth > el.clientWidth + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);

  // Each bar follows the other; the equality check stops the two handlers from echoing forever.
  const follow = (from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (from && to && to.scrollLeft !== from.scrollLeft) to.scrollLeft = from.scrollLeft;
  };

  return (
    <>
      {overflows && (
        <Box
          ref={top}
          aria-hidden
          onScroll={() => follow(top.current, body.current)}
          sx={{ width: '100%', overflowX: 'auto', overflowY: 'hidden' }}
        >
          <Box sx={{ width, height: '1px' }} />
        </Box>
      )}
      <Box ref={body} onScroll={() => follow(body.current, top.current)} sx={{ width: '100%', overflowX: 'auto' }}>
        {children}
      </Box>
    </>
  );
}

/** Two-line cell: bold title + small muted subtitle. */
export function CellTitle({ title, sub }: { title: ReactNode; sub?: ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box component="strong" sx={{ fontWeight: 600, display: 'block' }}>
        {title}
      </Box>
      {sub && <Box sx={{ fontSize: 12, color: tokens.muted, mt: '2px', fontWeight: 400 }}>{sub}</Box>}
    </Box>
  );
}
