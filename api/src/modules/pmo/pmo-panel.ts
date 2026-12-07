import { EsteiraKind, esteiraOf, EsteiraRow } from './pmo-esteira';

/**
 * The slicers of the sheet's Painel, in its order. Each one filters by the values clicked in it; an
 * item "has data" when some PMTS has it under the other slicers' choices (the sheet greys the rest
 * out and lists them last). Pure: no database.
 */
export const SLICER_KEYS = [
  'region',
  'uf',
  'projectYear',
  'metaMonth',
  'ovbk',
  'surveyVendor',
  'projectVendor',
  'installerVendor',
] as const;

export type SlicerKey = (typeof SLICER_KEYS)[number];

/** The item of the empty cells (the sheet calls it "(vazio)"). */
export const BLANK = 'none';

export type PanelRow = EsteiraRow & Record<SlicerKey, string | null>;
export type SlicerSelection = Partial<Record<SlicerKey, string[]>>;

export interface SlicerItem {
  value: string;
  hasData: boolean;
}

export interface Slicer {
  key: SlicerKey;
  items: SlicerItem[];
}

const valueOf = (row: PanelRow, key: SlicerKey) => row[key] ?? BLANK;

function passes(row: PanelRow, selection: SlicerSelection, skip?: SlicerKey): boolean {
  return SLICER_KEYS.every((key) => {
    const chosen = selection[key];
    return key === skip || !chosen?.length || chosen.includes(valueOf(row, key));
  });
}

/** As the sheet: with data first, then in order (numbers and months too); the empty cells last. */
function order(a: SlicerItem, b: SlicerItem): number {
  if (a.hasData !== b.hasData) return a.hasData ? -1 : 1;
  if ((a.value === BLANK) !== (b.value === BLANK)) return a.value === BLANK ? 1 : -1;
  return a.value.localeCompare(b.value, 'pt-BR', { numeric: true });
}

/** The Painel of one kind (or both): PMTS in scope, its esteira and the items of each slicer. */
export function panelOf(rows: PanelRow[], selection: SlicerSelection, kind?: EsteiraKind) {
  const mine = kind ? rows.filter((r) => r.kind === kind) : rows;
  const scope = mine.filter((r) => passes(r, selection));
  const slicers: Slicer[] = SLICER_KEYS.map((key) => {
    const values = new Set(mine.map((r) => valueOf(r, key)));
    // A value still chosen but gone from the sheet stays listed, so it can be unclicked.
    for (const v of selection[key] ?? []) values.add(v);
    const withData = new Set(
      mine.filter((r) => passes(r, selection, key)).map((r) => valueOf(r, key)),
    );
    const items = [...values].map((value) => ({ value, hasData: withData.has(value) }));
    return { key, items: items.sort(order) };
  });
  return { total: scope.length, esteira: esteiraOf(scope), slicers };
}
