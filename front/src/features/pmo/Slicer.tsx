import { Box, ButtonBase, Tooltip } from '@mui/material';
import { FunnelX, ListChecks } from 'lucide-react';
import { type MouseEvent, useState } from 'react';

import { tokens } from '@/theme/tokens';

import { clickSlicer, type PanelData, type SlicerItem, type SlicerKey, slicerLabel, SLICERS, type SlicerSelection } from './slicers';

/** Colors of a slicer: the app's (follows light/dark) or the sheet's (the Painel replica, always light). */
const PALETTE = {
  app: {
    box: tokens.white,
    border: tokens.inputBorder,
    caption: tokens.ink,
    icon: tokens.muted,
    on: { bg: tokens.stageSoft, border: tokens.inputBorderHover, ink: tokens.ink },
    off: { bg: tokens.white, border: tokens.inputBorder, ink: tokens.inputText },
    empty: { bg: tokens.disabledBg, border: tokens.lineSoft, ink: tokens.subtle },
    hover: tokens.primary,
    clear: tokens.danger,
  },
  excel: {
    box: '#FFFFFF',
    border: '#BFBFBF',
    caption: '#000000',
    icon: '#595959',
    on: { bg: 'linear-gradient(#E3ECF7, #C6D6EB)', border: '#9DB2CF', ink: '#000000' },
    off: { bg: '#FFFFFF', border: '#D9D9D9', ink: '#000000' },
    empty: { bg: '#FFFFFF', border: '#EDEDED', ink: '#B0B0B0' },
    hover: '#5B86C5',
    clear: '#C00000',
  },
};

/**
 * One "segmentação de dados" of the PMO sheet: click an item to see only it, Ctrl/Cmd click (or turn
 * on "seleção múltipla") to add or take out items, Shift click for a range, and the funnel clears it.
 * With nothing chosen every item is on. Items without data under the other slicers are greyed out.
 */
export function Slicer({
  slicerKey,
  caption,
  columns,
  width,
  height = 108,
  items,
  selected,
  onChange,
  excel = false,
}: {
  slicerKey: SlicerKey;
  caption: string;
  columns: number;
  width: number;
  height?: number;
  items: SlicerItem[] | undefined;
  selected: string[];
  onChange: (values: string[]) => void;
  excel?: boolean;
}) {
  const c = excel ? PALETTE.excel : PALETTE.app;
  const [multi, setMulti] = useState(false);
  const [anchor, setAnchor] = useState<string | null>(null);
  const list = items ?? [];
  const values = list.map((i) => i.value);
  const filtered = selected.length > 0;

  const click = (value: string, e: MouseEvent) => {
    const range = e.shiftKey;
    onChange(clickSlicer({ selected, values, value, toggle: multi || e.ctrlKey || e.metaKey, range, anchor }));
    if (!range) setAnchor(value);
  };

  const iconButton = { width: 22, height: 22, borderRadius: '3px', color: c.icon, '&:hover': { color: c.hover } };

  return (
    <Box
      role="group"
      aria-label={`Segmentação ${caption}`}
      sx={{
        width,
        flex: '0 0 auto',
        height,
        display: 'flex',
        flexDirection: 'column',
        border: `1px solid ${c.border}`,
        background: c.box,
        borderRadius: excel ? 0 : '6px',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, pl: 1, pr: 0.5, pt: 0.5, pb: 0.25 }}>
        <Box
          title={caption}
          sx={{
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 11.5,
            fontWeight: 700,
            color: c.caption,
            fontFamily: excel ? 'Calibri, Carlito, Arial, sans-serif' : undefined,
          }}
        >
          {caption}
        </Box>
        <Tooltip title={multi ? 'Seleção múltipla ligada' : 'Seleção múltipla (ou segure Ctrl)'}>
          <ButtonBase
            aria-label={`Seleção múltipla em ${caption}`}
            aria-pressed={multi}
            onClick={() => setMulti((m) => !m)}
            sx={{ ...iconButton, ...(multi && { background: c.on.bg, border: `1px solid ${c.on.border}`, color: c.on.ink }) }}
          >
            <ListChecks size={14} strokeWidth={2} />
          </ButtonBase>
        </Tooltip>
        <Tooltip title="Limpar filtro">
          <span>
            <ButtonBase
              aria-label={`Limpar filtro de ${caption}`}
              disabled={!filtered}
              onClick={() => onChange([])}
              sx={{ ...iconButton, color: filtered ? c.clear : c.icon, opacity: filtered ? 1 : 0.45 }}
            >
              <FunnelX size={14} strokeWidth={2} />
            </ButtonBase>
          </span>
        </Tooltip>
      </Box>
      <Box
        sx={{
          flex: 1,
          overflowY: 'auto',
          px: 1,
          pb: 0.75,
          display: 'grid',
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gridAutoRows: 20,
          gap: '3px 4px',
          alignContent: 'start',
        }}
      >
        {list.map((item) => {
          const on = !filtered || selected.includes(item.value);
          const tone = !item.hasData ? c.empty : on ? c.on : c.off;
          const label = slicerLabel(slicerKey, item.value);
          return (
            <ButtonBase
              key={item.value}
              title={label}
              aria-pressed={on}
              onClick={(e) => click(item.value, e)}
              sx={{
                justifyContent: 'flex-start',
                px: 0.75,
                minWidth: 0,
                fontSize: 11.5,
                lineHeight: 1,
                color: tone.ink,
                background: !item.hasData && on && filtered ? c.on.bg : tone.bg,
                border: `1px solid ${tone.border}`,
                borderRadius: '2px',
                fontFamily: excel ? 'Calibri, Carlito, Arial, sans-serif' : undefined,
                '&:hover': { borderColor: c.hover },
                '&.Mui-focusVisible': { outline: `2px solid ${c.hover}`, outlineOffset: 1 },
              }}
            >
              <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {label}
              </Box>
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
}

/** The Painel's slicers side by side, in the sheet's order (in the app they wrap; the replica keeps one row, as the sheet). */
export function SlicerStrip({
  data,
  selection,
  onChange,
  excel = false,
  height,
}: {
  data: Pick<PanelData, 'slicers'> | undefined;
  selection: SlicerSelection;
  onChange: (key: SlicerKey, values: string[]) => void;
  excel?: boolean;
  height?: number;
}) {
  return (
    <Box sx={{ display: 'flex', gap: excel ? 0.5 : 1, flexWrap: excel ? 'nowrap' : 'wrap', minWidth: 0 }}>
      {SLICERS.map((s) => (
        <Slicer
          key={s.key}
          slicerKey={s.key}
          caption={s.caption}
          columns={s.columns}
          width={s.width}
          height={height}
          excel={excel}
          items={data?.slicers.find((x) => x.key === s.key)?.items}
          selected={selection[s.key] ?? []}
          onChange={(values) => onChange(s.key, values)}
        />
      ))}
    </Box>
  );
}
