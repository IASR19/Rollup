import { type ExportColumn, exportXlsx, fetchAllPages } from '@/shared/export/xlsx';

import { SLICERS, slicerLabel } from './slicers';
import {
  BOARD_DOC_LABEL,
  BOARD_DOCS,
  BOARD_FILTER,
  type BoardDoc,
  EXECUTIVE_LABEL,
  type ExecutiveStatus,
  internalLabel,
  type InternalStatus,
  NEXT_STEP_LABEL,
  type NextStep,
  type PmoFilters,
  type PmoSite,
  type PmoStatus,
  SCOPE_GROUPS,
  STATUS_LABEL,
} from './types';

const PO_LABEL = (v: string | null) => (v === 'OK' ? 'OK' : v === 'NOK' ? 'Sem PO' : v ? v : 'Não informado');

/** Every column of a PMTS: what the list shows plus the whole scope of the sheet. */
export function pmtsColumns(projectName?: string): ExportColumn<PmoSite>[] {
  return [
    { header: 'PMTS', value: (r) => r.pmts, width: 14 },
    { header: 'Sigla', value: (r) => r.siteCode, width: 12 },
    { header: 'Nome', value: (r) => r.name, width: 30 },
    { header: 'Cidade', value: (r) => r.city, width: 20 },
    { header: 'UF', value: (r) => r.uf, width: 6 },
    { header: 'Regional', value: (r) => r.region, width: 14 },
    { header: 'Detentora', value: (r) => r.towerOwner, width: 18 },
    { header: 'Latitude', value: (r) => r.latitude, format: 'number', width: 12 },
    { header: 'Longitude', value: (r) => r.longitude, format: 'number', width: 12 },
    { header: 'Fazer?', value: (r) => (r.work.decision === 'SKIP' ? 'Não fazer' : 'Fazer'), width: 11 },
    { header: 'Fazer? · por', value: (r) => r.work.by, width: 18 },
    { header: 'Fazer? · em', value: (r) => r.work.at, format: 'datetime', width: 17 },
    { header: 'Tipo', value: (r) => r.kind, width: 7 },
    { header: 'Meta', value: (r) => r.metaMonth, format: 'month', width: 10 },
    { header: 'Etapa', value: (r) => r.stage, width: 22 },
    { header: 'Farol da etapa', value: (r) => r.light?.toLowerCase(), width: 14 },
    { header: 'Dias na etapa', value: (r) => r.daysInStage, format: 'int', width: 12 },
    { header: 'O que falta para nós', value: (r) => (r.nextStep ? NEXT_STEP_LABEL[r.nextStep] : 'Não dá para saber'), width: 24 },
    ...BOARD_DOCS.map((doc): ExportColumn<PmoSite> => ({
      header: `Status interno ${BOARD_DOC_LABEL[doc]}`,
      value: (r) => (r.internal[doc] ? internalLabel(r.internal[doc]!, doc) : 'Fora do quadro'),
      width: 20,
    })),
    { header: 'Projeto executivo', value: (r) => EXECUTIVE_LABEL[r.executiveProject.status], width: 16 },
    { header: 'PO projeto', value: (r) => PO_LABEL(r.poProject), width: 13 },
    { header: 'PO equipamento', value: (r) => PO_LABEL(r.poEquipment), width: 15 },
    { header: 'PO vistoria', value: (r) => PO_LABEL(r.poSurvey), width: 13 },
    { header: 'PO instalador', value: (r) => PO_LABEL(r.poInstaller), width: 14 },
    { header: 'PO integrador', value: (r) => PO_LABEL(r.poIntegrator), width: 14 },
    { header: 'Onda', value: (r) => r.reference, width: 12 },
    { header: 'Ano', value: (r) => r.projectYear, width: 8 },
    { header: 'OVBK', value: (r) => r.ovbk, width: 10 },
    { header: 'Vendor projeto', value: (r) => r.projectVendor, width: 16 },
    { header: 'Vendor vistoria', value: (r) => r.surveyVendor, width: 16 },
    { header: 'Vendor instalador', value: (r) => r.installerVendor, width: 18 },
    { header: 'No Painel (abas SN/AS)', value: (r) => (r.inPanel === null ? null : r.inPanel), width: 12 },
    { header: 'Na planilha', value: (r) => r.inSheet, width: 11 },
    { header: 'Mudou em', value: (r) => r.changedAt, format: 'datetime', width: 17 },
    { header: 'Projetos no Rollup', value: (r) => r.projects.map((p) => p.name).join(', '), width: 24 },
    ...(projectName
      ? ([
          { header: `Situação em ${projectName}`, value: (r) => (r.status ? STATUS_LABEL[r.status] : null), width: 18 },
          { header: 'O que mudou', value: (r) => r.changes.join(', '), width: 30 },
        ] as ExportColumn<PmoSite>[])
      : []),
    ...SCOPE_GROUPS.flatMap((g) =>
      g.fields.map(([key, label]): ExportColumn<PmoSite> => ({ header: `${g.title} · ${label}`, value: (r) => r.scope[key], width: Math.max(16, label.length + 4) })),
    ),
  ];
}

const opt = (map: Record<string, string>, v: string) => (v ? (map[v] ?? v) : '');

/** The filters in effect, in words (same labels as the screen). */
export function pmoFilterList(filters: PmoFilters, search: string, status: PmoStatus | '', projectName?: string): [string, string][] {
  const internal = (doc: BoardDoc) => {
    const v = filters[BOARD_FILTER[doc]];
    return v === 'none' ? 'Fora do quadro' : v ? internalLabel(v as InternalStatus, doc) : '';
  };
  return [
    ...SLICERS.map(({ key, caption }): [string, string] => [caption, (filters.slicers[key] ?? []).map((v) => slicerLabel(key, v)).join(', ')]),
    ['Comparado com o projeto', projectName ?? ''],
    ['Situação no projeto', status ? STATUS_LABEL[status] : ''],
    ['Busca', search.trim()],
    ['Etapa', filters.stage],
    ['O que falta para nós', filters.nextStep === 'none' ? 'Não dá para saber' : filters.nextStep ? NEXT_STEP_LABEL[filters.nextStep as NextStep] : ''],
    ['Fazer?', opt({ DO: 'Fazer', SKIP: 'Não fazer' }, filters.work)],
    ['Projeto executivo', filters.executiveProject ? EXECUTIVE_LABEL[filters.executiveProject as ExecutiveStatus] : ''],
    ...BOARD_DOCS.map((doc): [string, string] => [`Status interno ${BOARD_DOC_LABEL[doc]}`, internal(doc)]),
    ['Tipo', opt({ SN: 'SN · site novo', AS: 'AS · site existente' }, filters.kind)],
    ['PO de projeto', opt({ OK: 'OK', NOK: 'Sem PO', none: 'Não informado' }, filters.poProject)],
    ['Tipo de PMTS', filters.pmtsType],
    ['Onda', filters.reference],
    ['Farol da etapa', filters.light.toLowerCase()],
    ['Recorte', filters.cut === 'all' ? 'BASE inteira' : 'Painel do PMO (abas SN e AS)'],
    ['Mostrar', filters.recent ? 'Só os que mudaram na última importação' : opt({ no: 'Os que saíram da planilha', all: 'Todos' }, filters.inSheet)],
  ];
}

/** Exports every PMTS of the list with the filters in effect (all pages). */
export async function exportPmts({
  query,
  filters,
  search,
  status,
  projectName,
}: {
  query: Record<string, string | string[]>;
  filters: PmoFilters;
  search: string;
  status: PmoStatus | '';
  projectName?: string;
}) {
  const rows = await fetchAllPages<PmoSite>('/pmo/sites', query);
  await exportXlsx([{ name: 'PMTS', columns: pmtsColumns(projectName), rows }], {
    fileName: 'pmts-painel-pmo',
    title: `PMTS · Painel PMO${projectName ? ` · comparado com ${projectName}` : ''}`,
    filters: pmoFilterList(filters, search, status, projectName),
  });
}
