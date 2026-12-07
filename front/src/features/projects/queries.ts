import { useQuery } from '@tanstack/react-query';

import { api } from '@/shared/api/client';

import type { CatalogItem, DeliverableTypeItem, Lookups, ProjectDetail, ProjectSummary } from './types';

export const projectKeys = {
  list: ['projects'] as const,
  detail: (id: string) => ['projects', id] as const,
  sites: (projectId: string) => ['sites', projectId] as const,
  site: (id: string) => ['site', id] as const,
};

export function useProjects() {
  return useQuery({
    queryKey: projectKeys.list,
    queryFn: () => api.get<{ items: ProjectSummary[] }>('/projects'),
  });
}

export function useProject(id: string) {
  return useQuery({
    queryKey: projectKeys.detail(id),
    queryFn: () => api.get<ProjectDetail>(`/projects/${id}`),
    enabled: Boolean(id),
  });
}

export function useLookups() {
  return useQuery({
    queryKey: ['lookups'],
    queryFn: () => api.get<Lookups>('/lookups'),
    staleTime: 60_000,
  });
}

export function useScopes() {
  return useQuery({
    queryKey: ['catalog', 'scopes'],
    queryFn: () => api.get<{ items: CatalogItem[] }>('/catalog/scopes'),
  });
}

export function useDeliverableTypes() {
  return useQuery({
    queryKey: ['catalog', 'types'],
    queryFn: () => api.get<{ items: DeliverableTypeItem[] }>('/catalog/deliverable-types'),
  });
}
