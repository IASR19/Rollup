import { useDeliverableTypes } from '@/features/projects/queries';
import { formatMonth } from '@/lib/format';

import { useAiCompanies, useAiPartners } from './queries';
import type { AiFilterValues } from './types';

/** The Efetividade/Rankings filters in words, for the exported sheet. */
export function useAiFilterLabels(values: AiFilterValues, month: string, withPartner: boolean): [string, string][] {
  const types = useDeliverableTypes();
  const companies = useAiCompanies();
  const partners = useAiPartners();
  return [
    ['Tipo de atividade', values.typeId ? (types.data?.items.find((t) => t.id === values.typeId)?.name ?? values.typeId) : ''],
    ['Mês', formatMonth(month, true)],
    ['Empresa', values.companyId === 'none' ? 'Sem empresa' : values.companyId ? (companies.data?.items.find((c) => c.id === values.companyId)?.name ?? values.companyId) : ''],
    ['Executor', withPartner && values.partnerId ? (partners.data?.items.find((p) => p.id === values.partnerId)?.name ?? values.partnerId) : ''],
  ];
}

/** The query without the empty values (the export sends every page). */
export const cleanQuery = (q: Record<string, string | undefined>): Record<string, string> =>
  Object.fromEntries(Object.entries(q).filter((e): e is [string, string] => Boolean(e[1])));
