/**
 * The "esteira" of the PMO spreadsheet's Painel sheet, stage by stage, as the sheet counts it: each
 * column has a pivot table of sites that went past the stage (OK) and one of sites stopped in it
 * (NOK), with its own filters. The criteria below are those filters, read from the sheet's pivot
 * tables; if the PMO changes the Painel, they change here too. Pure: no database, no names of
 * companies (only stage and status texts of the sheet).
 */

export type EsteiraKind = 'SN' | 'AS';

/** What one PMTS carries for the esteira (stage, rollout status and the sheet's validations). */
export interface EsteiraRow {
  kind: string | null;
  stage: string | null;
  rolloutStatus: string | null;
  wrSent: boolean | null;
  wrApproved: boolean | null;
  ppiDone: boolean | null;
}

type Field = 'phase' | 'stage' | 'rolloutStatus' | 'wrSent' | 'wrApproved' | 'ppiDone';
type Value = string | boolean | null;
type Criterion = { field: Field; in: Value[] } | { field: Field; notIn: Value[] };
interface Count {
  ok: Criterion[];
  /** Null: the sheet shows 0 (nothing is stopped in the scope). */
  nok: Criterion[] | null;
}
interface StageRule {
  key: string;
  label: string | Record<EsteiraKind, string>;
  SN: Count;
  AS: Count;
}

/** The sheet's Form_Status_EAP: these stages are still the site acquisition; the rest is the esteira. */
const ACQUISITION_STAGES = [
  '01.POLIGONO',
  '02.DEF. MODALIDADE',
  '03.DISPARO',
  '04.BUSCA',
  '05.QUALIFICAÇÃO',
  '06.CONTRATAÇÃO',
];

const PIPE: Criterion = { field: 'phase', in: ['Esteira'] };
const FIRED: Criterion = { field: 'rolloutStatus', in: ['Disparado Implantação'] };

// Generated from the sheet's pivot tables: one line per count, kept as is for comparison.
// prettier-ignore
export const ESTEIRA_STAGES: StageRule[] = [
  {
    key: 'scope',
    label: 'Escopo',
    SN: { ok: [], nok: null },
    AS: { ok: [], nok: null },
  },
  {
    key: 'acquisition',
    label: 'Aquisição',
    SN: { ok: [PIPE], nok: [{ field: 'phase', in: ['Aquisição'] }] },
    AS: { ok: [PIPE], nok: [{ field: 'phase', in: ['Aquisição'] }] },
  },
  {
    key: 'frozen',
    label: 'Congelado',
    SN: { ok: [PIPE, FIRED], nok: [PIPE, { field: 'rolloutStatus', in: ['Congelado Implantação'] }] },
    AS: { ok: [PIPE, FIRED], nok: [PIPE, { field: 'rolloutStatus', in: ['Bloqueado', 'Congelado Implantação'] }] },
  },
  {
    key: 'survey',
    label: { SN: 'Proj. Exec', AS: 'Vistoria' },
    SN: { ok: [PIPE, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '09.VISTORIA'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '09.VISTORIA'] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', notIn: ['09.VISTORIA'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['09.VISTORIA'] }] },
  },
  {
    key: 'wr',
    label: 'WR',
    SN: { ok: [PIPE, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '09.VISTORIA', '10.WR PENDENTE'] }, { field: 'wrSent', in: [true] }], nok: [PIPE, FIRED, { field: 'stage', in: ['08.LICENCIAMENTO', '10.WR PENDENTE', '12.AQS+PO+OBRA', '12.CONGELADO/BLOQ FLY', '14.AQS+PO', '15.PO+OBRA', '17.PO', '22.DAR RFI', '22.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '25.INTEGRAÇÃO', '60.VERIFICAR'] }, { field: 'wrSent', in: [false] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', notIn: ['09.VISTORIA', '10.WR PENDENTE'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['10.WR PENDENTE'] }] },
  },
  {
    key: 'wrApproval',
    label: 'Aprov. WR',
    SN: { ok: [PIPE, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO'] }, { field: 'wrApproved', in: [true] }, { field: 'wrSent', in: [true] }], nok: [PIPE, FIRED, { field: 'stage', in: ['08.LICENCIAMENTO', '11.WR APROVAÇÃO', '12.AQS+PO+OBRA', '12.CONGELADO/BLOQ FLY', '14.AQS+PO', '15.PO+OBRA', '17.PO', '22.DAR RFI', '22.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '25.INTEGRAÇÃO', '60.VERIFICAR'] }, { field: 'wrApproved', in: [false] }, { field: 'wrSent', in: [true] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', notIn: ['09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['11.WR APROVAÇÃO'] }] },
  },
  {
    key: 'ppi',
    label: 'PPI',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'wrApproved', in: [true] }], nok: [PIPE, { field: 'ppiDone', in: [false] }, FIRED, { field: 'wrApproved', in: [true] }] },
    AS: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'wrApproved', in: [true] }], nok: [PIPE, { field: 'ppiDone', in: [false] }, FIRED, { field: 'wrApproved', in: [true] }] },
  },
  {
    key: 'licensing',
    label: 'Licenc.',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['08.LICENCIAMENTO', '12.AQS+PO+OBRA', '15.PO+OBRA', '17.PO', '22.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '25.INTEGRAÇÃO', '60.VERIFICAR'] }] },
    AS: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['01.POLIGONO', '02.DEF. MODALIDADE', '04.BUSCA', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '60.VERIFICAR'] }] },
  },
  {
    key: 'frozenFly',
    label: 'Cong/Bloq',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY'] }] },
    AS: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['06.CONTRATAÇÃO'] }] },
  },
  {
    key: 'aqsPoWork',
    label: 'AQS+PO+Obra',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '13.AQS+PO+OBRA', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['13.AQS+PO+OBRA'] }] },
    AS: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '13.AQS+PO+OBRA', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['13.AQS+PO+OBRA'] }] },
  },
  {
    key: 'aqsPo',
    label: 'AQS+PO',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '13.AQS+PO+OBRA', '14.AQS+PO', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['14.AQS+PO'] }] },
    AS: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '13.AQS+PO+OBRA', '14.AQS+PO', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['14.AQS+PO'] }] },
  },
  {
    key: 'aqsWork',
    label: 'AQS+Obra',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '13.AQS+PO+OBRA', '14.AQS+PO', '15.AQS+OBRA', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['15.AQS+OBRA'] }] },
    AS: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '13.AQS+PO+OBRA', '14.AQS+PO', '15.AQS+OBRA', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['15.AQS+OBRA'] }] },
  },
  {
    key: 'poWork',
    label: 'PO+Obra',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '13.AQS+PO+OBRA', '14.AQS+PO', '15.AQS+OBRA', '16.PO+OBRA', '60.VERIFICAR'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['16.PO+OBRA'] }] },
    AS: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['17.SEM COMPART', '18.PO', '19.MOB. OBRA', '20.OBRA', '21.AGUARDA GABINETE', '22.DAR RFI', '23.ENTREGA', '24.INSTALAÇÃO', '25.AGUARDA TX', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['16.PO+OBRA', null] }] },
  },
  {
    key: 'noSharing',
    label: 'Sem compart.',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '13.AQS+PO+OBRA', '14.AQS+PO', '15.AQS+OBRA', '16.PO+OBRA', '17.SEM COMPART', '60.VERIFICAR', null] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['17.SEM COMPART', null] }] },
    AS: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['18.PO', '19.MOB. OBRA', '20.OBRA', '21.AGUARDA GABINETE', '22.DAR RFI', '23.ENTREGA', '24.INSTALAÇÃO', '25.AGUARDA TX', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['17.SEM COMPART'] }] },
  },
  {
    key: 'po',
    label: 'PO',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', notIn: ['01.POLIGONO', '02.DEF. MODALIDADE', '03.DISPARO', '04.BUSCA', '05.QUALIFICAÇÃO', '06.CONTRATAÇÃO', '07.PROJ. EXECUTIVO', '08.LICENCIAMENTO', '09.VISTORIA', '10.WR PENDENTE', '11.WR APROVAÇÃO', '12.CONGELADO/BLOQ FLY', '13.AQS+PO+OBRA', '14.AQS+PO', '15.AQS+OBRA', '16.PO+OBRA', '17.SEM COMPART', '18.PO', '60.VERIFICAR', null] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['18.PO'] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', in: ['19.MOB. OBRA', '20.OBRA', '21.AGUARDA GABINETE', '22.DAR RFI', '23.ENTREGA', '24.INSTALAÇÃO', '25.AGUARDA TX', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO', null] }], nok: [PIPE, FIRED, { field: 'stage', in: ['18.PO'] }] },
  },
  {
    key: 'work',
    label: 'Obra',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['12.AQS+PO+OBRA', '15.PO+OBRA', '17.PO', '22.DAR RFI', '22.ENTREGA', '23.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '24.INSTALAÇÃO', '25.AGUARDA TX', '25.INTEGRAÇÃO', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['19.MOB. OBRA', '20.OBRA', '21.AGUARDA GABINETE'] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', in: ['22.DAR RFI', '23.ENTREGA', '24.INSTALAÇÃO', '25.AGUARDA TX', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO', null] }], nok: [PIPE, FIRED, { field: 'stage', in: ['19.MOB. OBRA', '20.OBRA', '21.AGUARDA GABINETE'] }] },
  },
  {
    key: 'rfi',
    label: 'RFI',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['12.AQS+PO+OBRA', '15.PO+OBRA', '17.PO', '22.ENTREGA', '23.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '24.INSTALAÇÃO', '25.AGUARDA TX', '25.INTEGRAÇÃO', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['22.DAR RFI'] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', in: ['23.ENTREGA', '24.INSTALAÇÃO', '25.AGUARDA TX', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO', null] }], nok: [PIPE, FIRED, { field: 'stage', in: ['22.DAR RFI'] }] },
  },
  {
    key: 'mos',
    label: 'MOS',
    SN: { ok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['12.AQS+PO+OBRA', '15.PO+OBRA', '17.PO', '22.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '24.INSTALAÇÃO', '25.AGUARDA TX', '25.INTEGRAÇÃO', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, { field: 'ppiDone', in: [true] }, FIRED, { field: 'stage', in: ['23.ENTREGA'] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', in: ['24.INSTALAÇÃO', '25.AGUARDA TX', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO', null] }], nok: [PIPE, FIRED, { field: 'stage', in: ['23.ENTREGA'] }] },
  },
  {
    key: 'installation',
    label: 'Instalação',
    SN: { ok: [PIPE, FIRED, { field: 'stage', in: ['12.AQS+PO+OBRA', '15.PO+OBRA', '17.PO', '22.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '25.AGUARDA TX', '25.INTEGRAÇÃO', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO', null] }], nok: [PIPE, FIRED, { field: 'stage', in: ['12.AQS+PO+OBRA', '15.PO+OBRA', '17.PO', '22.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '24.INSTALAÇÃO', '25.INTEGRAÇÃO'] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', in: ['25.AGUARDA TX', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['24.INSTALAÇÃO', null] }] },
  },
  {
    key: 'tx',
    label: 'TX',
    SN: { ok: [PIPE, FIRED, { field: 'stage', in: ['12.AQS+PO+OBRA', '15.PO+OBRA', '17.PO', '22.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '25.INTEGRAÇÃO', '26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['25.AGUARDA TX', null] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', in: ['26.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['25.AGUARDA TX'] }] },
  },
  {
    key: 'integration',
    label: 'Integração',
    SN: { ok: [PIPE, FIRED, { field: 'stage', in: ['12.AQS+PO+OBRA', '15.PO+OBRA', '17.PO', '22.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '25.INTEGRAÇÃO', '27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['26.INTEGRAÇÃO'] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', in: ['27.INTEGRADO BLOQ', '28.ATIVAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['26.INTEGRAÇÃO'] }] },
  },
  {
    key: 'activation',
    label: 'Ativação',
    SN: { ok: [PIPE, FIRED, { field: 'stage', in: ['12.AQS+PO+OBRA', '15.PO+OBRA', '17.PO', '22.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '25.INTEGRAÇÃO', '29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['27.INTEGRADO BLOQ', '28.ATIVAÇÃO'] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', in: ['29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)', '33.ATIVO E ACEITO'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['27.INTEGRADO BLOQ', '28.ATIVAÇÃO'] }] },
  },
  {
    key: 'accepted',
    label: 'Aceito',
    SN: { ok: [PIPE, FIRED, { field: 'stage', in: ['12.AQS+PO+OBRA', '15.PO+OBRA', '17.PO', '22.ENTREGA', '23.INSTALAÇÃO', '24.AGUARDA TX', '25.INTEGRAÇÃO', '33.ATIVO E ACEITO'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)'] }] },
    AS: { ok: [PIPE, FIRED, { field: 'stage', in: ['33.ATIVO E ACEITO'] }], nok: [PIPE, FIRED, { field: 'stage', in: ['29.ATIVO EM PRE ACEITE', '30.ATIVO EM CADASTRO', '31.ATIVO EM ACEITE (O&M)', '32.ATIVO EM ACEITE (IMPLT)'] }] },
  },
];

function valueOf(row: EsteiraRow, field: Field): Value {
  if (field === 'phase')
    return row.stage !== null && ACQUISITION_STAGES.includes(row.stage) ? 'Aquisição' : 'Esteira';
  return row[field];
}

function matches(row: EsteiraRow, criteria: Criterion[]): boolean {
  return criteria.every((c) => {
    const v = valueOf(row, c.field);
    return 'in' in c ? c.in.includes(v) : !c.notIn.includes(v);
  });
}

export interface EsteiraStage {
  key: string;
  label: string;
  /** Went past the stage. */
  ok: number;
  /** Stopped in it. */
  nok: number;
}

/** The esteira of SN and AS sites over the given PMTS (already filtered like the panel). */
export function esteiraOf(rows: EsteiraRow[]): Record<EsteiraKind, EsteiraStage[]> {
  const of = (kind: EsteiraKind) => {
    const mine = rows.filter((r) => r.kind === kind);
    return ESTEIRA_STAGES.map((s) => {
      const rule = s[kind];
      return {
        key: s.key,
        label: typeof s.label === 'string' ? s.label : s.label[kind],
        ok: mine.filter((r) => matches(r, rule.ok)).length,
        nok: rule.nok ? mine.filter((r) => matches(r, rule.nok!)).length : 0,
      };
    });
  };
  return { SN: of('SN'), AS: of('AS') };
}
