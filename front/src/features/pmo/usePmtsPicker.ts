import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

import { api } from '@/shared/api/client';

import { EMPTY_FILTERS, type PmoFilters, type PmoPullResult, type PmoSite, type PmoStatus, type PmoSummary } from './types';

export const PMTS_PAGE_SIZE = 50;

/**
 * State of the PMTS list: filters (shared with the panel charts), the project it is compared with,
 * the selection and the "bring into the project" action. The selection is always cleared when what
 * is listed changes, so "select all" never takes rows hidden by a filter.
 */
export function usePmtsPicker(projectId: string) {
  const qc = useQueryClient();
  const [filters, setFilters] = useState<PmoFilters>(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  const [status, setStatusState] = useState<PmoStatus | ''>('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pulled, setPulled] = useState<PmoPullResult | null>(null);

  const selectAll = useMutation({
    mutationFn: (q: Record<string, string>) => api.get<string[]>('/pmo/sites/ids', q),
    onSuccess: (ids) => setSelected(new Set(ids)),
  });
  const clear = () => {
    setPage(1);
    setSelected(new Set());
    selectAll.reset();
  };

  // Another project: what is new or changed is different.
  const [prevProject, setPrevProject] = useState(projectId);
  if (prevProject !== projectId) {
    setPrevProject(projectId);
    setStatusState('');
    setPage(1);
    setSelected(new Set());
  }
  const resetSelectAll = selectAll.reset;
  useEffect(() => resetSelectAll(), [projectId, resetSelectAll]);

  const set = (key: keyof PmoFilters, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    clear();
  };
  const setStatus = (value: PmoStatus | '') => {
    setStatusState(value);
    clear();
  };
  const setShow = (value: string) => {
    setFilters((f) => ({ ...f, recent: value === 'recent' ? 'true' : '', inSheet: value === 'recent' ? '' : value }));
    clear();
  };
  const reset = () => {
    setFilters(EMPTY_FILTERS);
    setSearch('');
    clear();
  };
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() !== filters.search) set('search', search.trim());
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const query = useMemo(() => {
    const q: Record<string, string> = {};
    for (const [k, v] of Object.entries(filters)) if (v) q[k] = v;
    if (projectId) q.projectId = projectId;
    return q;
  }, [filters, projectId]);
  const withStatus = status && projectId ? { ...query, status } : query;
  const listQuery = { ...withStatus, page: String(page), pageSize: String(PMTS_PAGE_SIZE) };

  const summary = useQuery({
    queryKey: ['pmo', 'summary', query],
    queryFn: () => api.get<PmoSummary>('/pmo/summary', query),
    placeholderData: keepPreviousData,
  });
  const list = useQuery({
    queryKey: ['pmo', 'sites', listQuery],
    queryFn: () => api.get<{ items: PmoSite[]; total: number }>('/pmo/sites', listQuery),
    placeholderData: keepPreviousData,
  });
  // Filter options come from the whole sheet, so choosing one value does not hide the others.
  const all = useQuery({ queryKey: ['pmo', 'summary', {}], queryFn: () => api.get<PmoSummary>('/pmo/summary') });

  const pull = useMutation({
    mutationFn: () => api.post<PmoPullResult>('/pmo/pull', { projectId, ids: [...selected] }),
    onSuccess: async (res) => {
      setPulled(res);
      clear();
      await Promise.all(['pmo', 'sites', 'projects', 'lookups'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
    },
  });

  return {
    projectId,
    filters,
    set,
    setShow,
    reset,
    search,
    setSearch,
    status,
    setStatus,
    page,
    setPage,
    selected,
    setSelected,
    summary,
    list,
    options: all.data ?? summary.data,
    selectAll: { ...selectAll, run: () => selectAll.mutate(withStatus) },
    pull,
    pulled,
    closePulled: () => setPulled(null),
    anyFilter: Object.values(filters).some(Boolean),
  };
}

export type PmtsPickerState = ReturnType<typeof usePmtsPicker>;
