import { Box } from '@mui/material';

import { useAiCompanies, useAiPartners } from '@/features/ai-admin/queries';
import { recentMonths, useAiFilters } from '@/features/ai-admin/filters';
import { useDeliverableTypes } from '@/features/projects/queries';
import { formatMonth } from '@/lib/format';
import { SelectInput } from '@/shared/ui/Fields';

const ALL = 'all';

/** Filters shared by Efetividade and Rankings (kept in the URL). Executor only for the error ranking. */
export function AiFilters({ filters, withPartner = false }: { filters: ReturnType<typeof useAiFilters>; withPartner?: boolean }) {
  const { values, month, set } = filters;
  const types = useDeliverableTypes();
  const companies = useAiCompanies();
  const partners = useAiPartners();

  const months = recentMonths();
  if (!months.includes(month)) months.push(month);
  const typeOptions = [
    { value: ALL, label: 'Todos' },
    ...(types.data?.items ?? []).filter((t) => t.aiReviewCapable).map((t) => ({ value: t.id, label: t.name })),
  ];
  const companyOptions = [
    { value: ALL, label: 'Todas' },
    { value: 'none', label: 'Sem empresa' },
    ...(companies.data?.items ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];
  const partnerOptions = [
    { value: ALL, label: 'Todos' },
    ...[...(partners.data?.items ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((p) => ({ value: p.id, label: p.name })),
  ];
  const pick = (key: 'tipo' | 'empresa' | 'executor') => (v: string) => set(key, v === ALL ? '' : v);

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: withPartner ? 'repeat(4, 1fr)' : 'repeat(3, 1fr)' }, gap: 2 }}>
      <SelectInput label="Tipo de atividade" value={values.typeId || ALL} onValueChange={pick('tipo')} options={typeOptions} />
      <SelectInput label="Mês" value={month} onValueChange={(v) => set('mes', v)} options={months.map((m) => ({ value: m, label: formatMonth(m, true) }))} />
      <SelectInput label="Empresa" value={values.companyId || ALL} onValueChange={pick('empresa')} options={companyOptions} />
      {withPartner && <SelectInput label="Executor" value={values.partnerId || ALL} onValueChange={pick('executor')} options={partnerOptions} />}
    </Box>
  );
}
