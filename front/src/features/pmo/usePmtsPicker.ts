import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

import { api } from '@/shared/api/client';

import { anySlicer, type PanelData, type SlicerKey, slicerQuery } from './slicers';
import { EMPTY_FILTERS, type PmoFilters, type PmoPullResult, type PmoSite, type PmoStatus, type PmoSummary, type PmoTextFilter } from './types';

export const PMTS_PAGE_SIZE = 50;

type Query = Record<string, string | string[]>;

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
    mutationFn: (q: Query) => api.get<string[]>('/pmo/sites/ids', q),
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

  const set = (key: PmoTextFilter, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    clear();
  };
  /** A slicer of the Painel: the values clicked ([] = all). */
  const setSlicer = (key: SlicerKey, values: string[]) => {
    setFilters((f) => ({ ...f, slicers: { ...f.slicers, [key]: values } }));
    clear();
  };
  const clearSlicers = () => {
    setFilters((f) => ({ ...f, slicers: {} }));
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
  /** Only the list's own filters: the slicers at the top of the page stay. */
  const resetList = () => {
    setFilters((f) => ({ ...EMPTY_FILTERS, slicers: f.slicers }));
    setSearch('');
    clear();
  };
  const listFilter = Object.entries(filters).some(([k, v]) => k !== 'slicers' && Boolean(v));
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() !== filters.search) set('search', search.trim());
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const query = useMemo(() => {
    const { slicers, ...text } = filters;
    const q: Query = { ...slicerQuery(slicers) };
    for (const [k, v] of Object.entries(text)) if (v) q[k] = v;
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
  // Filter options come from the whole cut (Painel or BASE), so choosing one value does not hide the others.
  const cutOnly = useMemo(() => (filters.cut ? { cut: filters.cut } : {}), [filters.cut]);
  const all = useQuery({ queryKey: ['pmo', 'summary', cutOnly], queryFn: () => api.get<PmoSummary>('/pmo/summary', cutOnly) });
  // The slicers' items, greyed out as in the sheet when the other slicers leave them without data.
  const panelQuery = useMemo(() => {
    const q: Query = { ...slicerQuery(filters.slicers) };
    if (filters.kind) q.kind = filters.kind;
    if (filters.cut) q.cut = filters.cut;
    if (filters.inSheet) q.inSheet = filters.inSheet;
    return q;
  }, [filters.slicers, filters.kind, filters.cut, filters.inSheet]);
  const slicers = useQuery({
    queryKey: ['pmo', 'panel', 'picker', panelQuery],
    queryFn: () => api.get<PanelData>('/pmo/panel', panelQuery),
    placeholderData: keepPreviousData,
  });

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
    setSlicer,
    clearSlicers,
    slicers,
    setShow,
    resetList,
    listFilter,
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
    /** Query of the whole list (every page) with the filters in effect: the Excel export. */
    exportQuery: withStatus,
    pull,
    pulled,
    closePulled: () => setPulled(null),
    anyFilter: listFilter || anySlicer(filters.slicers),
  };
}

export type PmtsPickerState = ReturnType<typeof usePmtsPicker>;
