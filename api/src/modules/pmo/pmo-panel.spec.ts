import { BLANK, panelOf, PanelRow } from './pmo-panel';

const row = (extra: Partial<PanelRow>): PanelRow => ({
  kind: 'SN',
  stage: '09.VISTORIA',
  rolloutStatus: 'Disparado Implantação',
  wrSent: null,
  wrApproved: null,
  ppiDone: null,
  region: 'NE',
  uf: 'CE',
  projectYear: '2026',
  metaMonth: '2026-12',
  ovbk: 'ORCAMENTO',
  surveyVendor: 'Vendor A',
  projectVendor: 'Vendor B',
  installerVendor: 'Vendor C',
  ...extra,
});

const ROWS = [
  row({}),
  row({ uf: 'PE' }),
  row({ region: 'SE', uf: 'MG', projectYear: '2027' }),
  row({ kind: 'AS', uf: 'BA' }),
  row({ uf: 'CE', metaMonth: null }),
];

const items = (panel: ReturnType<typeof panelOf>, key: string) =>
  panel.slicers.find((s) => s.key === key)!.items;

describe('the Painel slicers', () => {
  it('without a click: every PMTS of the kind, every item with data, the empty cell last', () => {
    const panel = panelOf(ROWS, {}, 'SN');
    expect(panel.total).toBe(4);
    expect(panel.esteira.SN[0]).toMatchObject({ key: 'scope', ok: 4 });
    expect(items(panel, 'uf')).toEqual([
      { value: 'CE', hasData: true },
      { value: 'MG', hasData: true },
      { value: 'PE', hasData: true },
    ]);
    expect(items(panel, 'metaMonth').map((i) => i.value)).toEqual(['2026-12', BLANK]);
  });

  it('several values of a slicer add up; the other slicers grey out what has no data', () => {
    const panel = panelOf(ROWS, { uf: ['CE', 'PE'] }, 'SN');
    expect(panel.total).toBe(3);
    // The slicer clicked keeps its own items: choosing CE does not hide MG.
    expect(items(panel, 'uf').every((i) => i.hasData)).toBe(true);
    expect(items(panel, 'region')).toEqual([
      { value: 'NE', hasData: true },
      { value: 'SE', hasData: false },
    ]);
    expect(items(panel, 'projectYear')).toEqual([
      { value: '2026', hasData: true },
      { value: '2027', hasData: false },
    ]);
  });

  it('the empty cell is an item like any other', () => {
    expect(panelOf(ROWS, { metaMonth: [BLANK] }, 'SN').total).toBe(1);
  });

  it('a value clicked that left the sheet stays listed, without data', () => {
    const panel = panelOf(ROWS, { uf: ['RN'] }, 'SN');
    expect(panel.total).toBe(0);
    expect(items(panel, 'uf')).toContainEqual({ value: 'RN', hasData: false });
  });

  it('without a kind: both kinds', () => {
    const panel = panelOf(ROWS, {});
    expect(panel.total).toBe(5);
    expect(items(panel, 'uf').map((i) => i.value)).toEqual(['BA', 'CE', 'MG', 'PE']);
  });
});
