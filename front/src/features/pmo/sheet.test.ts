import { describe, expect, it } from 'vitest';

import { monthOf, parsePmoBase, PmoSheetError } from './sheet';

const HEADER = [
  null,
  'UID_IDPMTS',
  'UID_UFSIGLA',
  'PMO_UF',
  'REGIONAL_CARIMBO',
  'EAP_AUTOMATICA',
  'PROJETO_STATUS_PO',
  'SCIENCE_LATITUDE',
  'SCIENCE_LONGITUDE',
  'DIAS_ETAPA_ATUAL',
  'PMO_TIPO_INTERV',
];

describe('PMO sheet', () => {
  it('reads the goal month from an Excel serial or a date', () => {
    expect(monthOf(46539)).toBe('2027-06');
    expect(monthOf('2026-12-15')).toBe('2026-12');
    expect(monthOf('05/01/2027')).toBe('2027-01');
    expect(monthOf('sem data')).toBeUndefined();
  });

  it('maps the BASE rows by header name', () => {
    const { rows, skipped } = parsePmoBase([
      HEADER,
      ['SN', 'AL504099', 'alyop', 'al', 46539, '13.AQS+PO+OBRA', 'ok', -9.604361, -35.731801, 31, '1.SN'],
      [null, 'CE1', 'CEX', 'CE', null, '23.ENTREGA', 'Talvez', 0, 0, null, '3.AS'],
      [null, null, 'SOBRA', null, null, null, null, null, null, null, null],
    ]);
    expect(skipped).toBe(1);
    expect(rows[0]).toEqual({
      pmts: 'AL504099',
      kind: 'SN',
      siteCode: 'ALYOP',
      uf: 'AL',
      metaMonth: '2027-06',
      stage: '13.AQS+PO+OBRA',
      poProject: 'OK',
      latitude: -9.604361,
      longitude: -35.731801,
      daysInStage: 31,
      intervention: '1.SN',
    });
    // Unknown PO status and placeholder coordinates are dropped; the kind falls back to the intervention.
    expect(rows[1]).toEqual({ pmts: 'CE1', kind: 'AS', siteCode: 'CEX', uf: 'CE', stage: '23.ENTREGA', intervention: '3.AS' });
  });

  it('refuses a sheet that is not the PMO template', () => {
    expect(() => parsePmoBase([['UID_IDPMTS', 'NOME']])).toThrow(PmoSheetError);
  });
});
