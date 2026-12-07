import { describe, expect, it } from 'vitest';

import { monthOf, parsePmoBase, PmoSheetError, pmtsOfTab } from './sheet';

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
  'PMO_TIPO_INTERV_2',
  'FLG_RRU_REMOTA',
  'PROJETO_ENGENHARIA_DEF',
  'MASTEROBRA_OBS',
  'VALID_WR_ENV',
  'VALID_WR_APROV',
  'VALID_PPI',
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
      ['SN', 'AL504099', 'alyop', 'al', 46539, '13.AQS+PO+OBRA', 'ok', -9.604361, -35.731801, 31, '1.SN', '[S]', 'Falta TX', 'AAU   32T32R', '[S]', '[S]', '[N]'],
      [null, 'CE1', 'CEX', 'CE', null, '23.ENTREGA', 'Talvez', 0, 0, null, '3.AS', '[N]', '0', null, null, null, null],
      [null, 'BA1', 'BAX', 'BA', null, '10.WR PENDENTE', null, null, null, null, '2.SN(AS)', null, null, null, null, null, null],
      [null, null, 'SOBRA', null, null, null, null, null, null, null, null, null, null, null, null, null, null],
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
      remoteRru: 'Sim',
      engPending: 'Falta TX',
      equipmentNotes: 'AAU 32T32R',
      wrSent: true,
      wrApproved: true,
      ppiDone: false,
    });
    // Unknown PO status, placeholder coordinates, a "no" flag and a "0" pending item are dropped; the kind falls back to the intervention.
    expect(rows[2].kind).toBe('AS');
    expect(rows[1]).toEqual({ pmts: 'CE1', kind: 'AS', siteCode: 'CEX', uf: 'CE', stage: '23.ENTREGA', intervention: '3.AS' });
  });

  it('reads the Painel columns and marks the PMTS of the SN/AS tabs as in the Painel', () => {
    const header = [
      'UID_IDPMTS',
      'UID_UFSIGLA',
      'PMO_UF',
      'REGIONAL_CARIMBO',
      'EAP_AUTOMATICA',
      'PMO_CLASSIFICACAO',
      'PMO_ROLLOUT_OVBK',
      'VENDOR_VISTORIA',
      'VENDOR_INSTALADOR',
      'MASTEROBRA_STATUS_ROLLOUT',
    ];
    const base = [header, ['P1', 'S1', 'CE', null, '09.VISTORIA', 2027, 'ORCAMENTO', 'Vendor A', 'Vendor B', 'Disparado Implantação'], ['P2', 'S2', 'CE', null, '04.BUSCA']];
    // The SN tab: the BASE cut by the PMO, another column order.
    const panel = new Set(
      pmtsOfTab([
        ['PROCESS_TIME', 'UID_IDPMTS'],
        [null, 'P1'],
        [null, null],
      ]),
    );
    const { rows } = parsePmoBase(base, panel);
    expect(rows[0]).toMatchObject({
      projectYear: '2027',
      ovbk: 'ORCAMENTO',
      surveyVendor: 'Vendor A',
      installerVendor: 'Vendor B',
      rolloutStatus: 'Disparado Implantação',
      inPanel: true,
    });
    expect(rows[1].inPanel).toBe(false);
    // A workbook without the tabs says nothing about the Painel.
    expect(parsePmoBase(base).rows[0].inPanel).toBeUndefined();
  });

  it('refuses a sheet that is not the PMO template', () => {
    expect(() => parsePmoBase([['UID_IDPMTS', 'NOME']])).toThrow(PmoSheetError);
  });
});
