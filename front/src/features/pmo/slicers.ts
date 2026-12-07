import { formatMonth } from '@/lib/format';

/**
 * The slicers of the PMO sheet's Painel ("segmentação de dados"), in its order, with its captions
 * and number of columns. Same keys as the API (pmo-panel.ts).
 */
export const SLICERS = [
  { key: 'region', caption: 'PMO_REGIONAL', columns: 1, width: 150 },
  { key: 'uf', caption: 'UF', columns: 1, width: 104 },
  { key: 'projectYear', caption: 'ANO', columns: 1, width: 104 },
  { key: 'metaMonth', caption: 'REGIONAL CARIMBO', columns: 5, width: 340 },
  { key: 'ovbk', caption: 'OVBK', columns: 1, width: 124 },
  { key: 'surveyVendor', caption: 'VENDOR_VISTORIA', columns: 3, width: 250 },
  { key: 'projectVendor', caption: 'PROJETO', columns: 1, width: 116 },
  { key: 'installerVendor', caption: 'VENDOR_INSTALADOR', columns: 3, width: 250 },
] as const;

export type SlicerKey = (typeof SLICERS)[number]['key'];
export type SlicerSelection = Partial<Record<SlicerKey, string[]>>;

/** The item of the empty cells. */
export const BLANK = 'none';

export interface SlicerItem {
  value: string;
  /** Some PMTS has it under the other slicers' choices; the sheet greys the rest out. */
  hasData: boolean;
}

export interface PanelData {
  importedAt: string | null;
  total: number;
  esteira: Record<'SN' | 'AS', { key: string; label: string; ok: number; nok: number }[]>;
  slicers: { key: SlicerKey; items: SlicerItem[] }[];
}

/** As the sheet shows it: months as "dez/26", the empty cell as "(vazio)". */
export function slicerLabel(key: SlicerKey, value: string): string {
  if (value === BLANK) return '(vazio)';
  if (key === 'metaMonth') return formatMonth(value).replace(/\/\d\d(\d\d)$/, '/$1');
  return value;
}

/** The selection as API query values (one list per slicer). */
export function slicerQuery(selection: SlicerSelection): Partial<Record<SlicerKey, string[]>> {
  return Object.fromEntries(Object.entries(selection).filter(([, v]) => v && v.length > 0));
}

/**
 * For the charts that pick a single value: the value when exactly one is clicked, '' when none,
 * and a value no bar has when several are (so "all" is not shown as chosen).
 */
export const single = (values: string[] | undefined) => (!values?.length ? '' : values.length === 1 ? values[0] : '(several)');

export const anySlicer = (selection: SlicerSelection) => Object.values(selection).some((v) => v && v.length > 0);

/**
 * A click on a slicer item, as in Excel. No choice ([]) means every item is on.
 * - plain click: only this item;
 * - Ctrl/Cmd click, or with "seleção múltipla" on: switches this item (the last one cannot be switched off);
 * - Shift click: the items between the last one clicked and this one.
 * Choosing every item is the same as no choice.
 */
export function clickSlicer(args: {
  selected: readonly string[];
  /** Every item, in the order shown. */
  values: readonly string[];
  value: string;
  toggle?: boolean;
  range?: boolean;
  anchor?: string | null;
}): string[] {
  const { selected, values, value, toggle, range, anchor } = args;
  let next: string[];
  if (range && anchor && values.includes(anchor)) {
    const [a, b] = [values.indexOf(anchor), values.indexOf(value)].sort((x, y) => x - y);
    next = values.slice(a, b + 1);
  } else if (toggle) {
    const on = selected.length ? selected : values;
    next = on.includes(value) ? on.filter((v) => v !== value) : [...on, value];
    if (!next.length) return [...selected];
  } else {
    next = [value];
  }
  return values.length > 0 && values.every((v) => next.includes(v)) ? [] : next;
}
