import {
  missingForCreate,
  parseCoordinate,
  parseDate,
  parseMonth,
  parseRow,
} from './site-import.parser';

const ctx = {
  scopes: new Map([
    ['site novo', 'scope-1'],
    ['expansao', 'scope-2'],
  ]),
};

describe('site import parser', () => {
  it('parses dates in pt-BR and ISO', () => {
    expect(parseDate('05/03/2026')).toBe('2026-03-05');
    expect(parseDate('5/3/26')).toBe('2026-03-05');
    expect(parseDate('2026-03-05T00:00:00.000Z')).toBe('2026-03-05');
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('ontem')).toBeNull();
  });

  it('parses target months in many spellings', () => {
    expect(parseMonth('2026-03')).toBe('2026-03');
    expect(parseMonth('03/2026')).toBe('2026-03');
    expect(parseMonth('3/26')).toBe('2026-03');
    expect(parseMonth('mar/2026')).toBe('2026-03');
    expect(parseMonth('Março de 2026')).toBe('2026-03');
    expect(parseMonth('dez-26')).toBe('2026-12');
    expect(parseMonth('15/03/2026')).toBe('2026-03');
    expect(parseMonth('13/2026')).toBeNull();
  });

  it('parses coordinates with comma or dot and checks the range', () => {
    expect(parseCoordinate('-23,550520', 90)).toBe(-23.55052);
    expect(parseCoordinate('-46.633308', 180)).toBe(-46.633308);
    expect(parseCoordinate(-23.5, 90)).toBe(-23.5);
    expect(parseCoordinate('-123,4', 90)).toBeNull();
    expect(parseCoordinate('1.234,5', 90)).toBeNull();
  });

  it('builds a site and resolves scope by name without accents', () => {
    const { site, errors } = parseRow(
      {
        clientCode: ' DEM-001 ',
        siteCode: 'spx01',
        uf: 'sp',
        structureType: 'Rooftop',
        scope: 'Expansão',
        target: 'abr/2026',
        latitude: '-23,5',
        city: '',
      },
      ctx,
    );
    expect(errors).toEqual([]);
    expect(site).toEqual({
      clientCode: 'DEM-001',
      siteCode: 'SPX01',
      uf: 'SP',
      structureType: 'ROOFTOP',
      scopeId: 'scope-2',
      targetMonth: '2026-04',
      latitude: -23.5,
    });
  });

  it('reports every invalid field of a row', () => {
    const { site, errors } = parseRow(
      { clientCode: '', uf: 'XX', scope: 'Inexistente', target: 'logo', structureType: 'torre' },
      ctx,
    );
    expect(site).toBeNull();
    expect(errors.map((e) => e.field).sort()).toEqual([
      'clientCode',
      'scope',
      'structureType',
      'target',
      'uf',
    ]);
  });

  it('requires site code and UF only for new sites', () => {
    const { site } = parseRow({ clientCode: 'X1' }, ctx);
    expect(missingForCreate(site!).map((e) => e.field)).toEqual(['siteCode', 'uf']);
  });
});
