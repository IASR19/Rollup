import { ESTEIRA_STAGES, esteiraOf, EsteiraRow } from './pmo-esteira';

const FIRED = 'Disparado Implantação';
const row = (kind: 'SN' | 'AS', stage: string, extra: Partial<EsteiraRow> = {}): EsteiraRow => ({
  kind,
  stage,
  rolloutStatus: FIRED,
  wrSent: null,
  wrApproved: null,
  ppiDone: null,
  ...extra,
});
const at = (list: { key: string; ok: number; nok: number }[], key: string) =>
  list.find((s) => s.key === key)!;

describe('PMO esteira (as the sheet Painel counts it)', () => {
  it('has the 23 columns of the Painel, with the AS survey in place of the SN executive project', () => {
    expect(ESTEIRA_STAGES).toHaveLength(23);
    const { SN, AS } = esteiraOf([]);
    expect(SN.map((s) => s.label).slice(0, 5)).toEqual([
      'Escopo',
      'Aquisição',
      'Congelado',
      'Proj. Exec',
      'WR',
    ]);
    expect(AS[3].label).toBe('Vistoria');
    expect(AS.at(-1)?.label).toBe('Aceito');
  });

  it('counts each kind apart; the scope has nothing stopped', () => {
    const r = esteiraOf([
      row('SN', '04.BUSCA'),
      row('SN', '10.WR PENDENTE'),
      row('AS', '09.VISTORIA'),
    ]);
    expect(at(r.SN, 'scope')).toMatchObject({ ok: 2, nok: 0 });
    expect(at(r.AS, 'scope')).toMatchObject({ ok: 1, nok: 0 });
  });

  it('acquisition stages are stopped in "Aquisição"; the rest went past it', () => {
    const r = esteiraOf([
      row('SN', '04.BUSCA'),
      row('SN', '06.CONTRATAÇÃO'),
      row('SN', '10.WR PENDENTE'),
    ]);
    expect(at(r.SN, 'acquisition')).toMatchObject({ ok: 1, nok: 2 });
  });

  it('a frozen work is stopped in "Congelado" (AS also when blocked)', () => {
    const r = esteiraOf([
      row('SN', '10.WR PENDENTE', { rolloutStatus: 'Congelado Implantação' }),
      row('AS', '10.WR PENDENTE', { rolloutStatus: 'Bloqueado' }),
      row('AS', '10.WR PENDENTE'),
    ]);
    expect(at(r.SN, 'frozen')).toMatchObject({ ok: 0, nok: 1 });
    expect(at(r.AS, 'frozen')).toMatchObject({ ok: 1, nok: 1 });
  });

  it('SN went past the WR only with the WR sent; AS by its stage', () => {
    const r = esteiraOf([
      row('SN', '13.AQS+PO+OBRA', { wrSent: true }),
      row('SN', '10.WR PENDENTE', { wrSent: false }),
      row('AS', '11.WR APROVAÇÃO'),
      row('AS', '10.WR PENDENTE'),
    ]);
    expect(at(r.SN, 'wr')).toMatchObject({ ok: 1, nok: 1 });
    expect(at(r.AS, 'wr')).toMatchObject({ ok: 1, nok: 1 });
    expect(at(r.AS, 'wrApproval')).toMatchObject({ ok: 0, nok: 1 });
  });

  it('PPI: validated or not, among the approved WRs', () => {
    const r = esteiraOf([
      row('AS', '13.AQS+PO+OBRA', { wrApproved: true, ppiDone: true }),
      row('AS', '11.WR APROVAÇÃO', { wrApproved: true, ppiDone: false }),
      row('AS', '10.WR PENDENTE', { wrApproved: false }),
    ]);
    expect(at(r.AS, 'ppi')).toMatchObject({ ok: 1, nok: 1 });
  });

  it('a site with no stage is still in the esteira phase, not in the acquisition', () => {
    const r = esteiraOf([row('AS', null as unknown as string)]);
    expect(at(r.AS, 'acquisition')).toMatchObject({ ok: 1, nok: 0 });
  });
});
