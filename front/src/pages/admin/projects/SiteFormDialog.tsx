import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useLookups, useScopes } from '@/features/projects/queries';
import type { ProjectDetail, SiteDetail } from '@/features/projects/types';
import { formatMonth } from '@/lib/format';
import { api, ApiError } from '@/shared/api/client';
import { fieldError, SelectInput, TextArea, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { FormGrid } from '@/shared/ui/Layout';
import { useToast } from '@/shared/ui/Toast';

const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

/** "-23,5505" → -23.5505; empty → null; invalid → undefined. */
function parseCoord(value: string): number | null | undefined {
  const v = value.trim();
  if (!v) return null;
  if (!/^[-+]?\d{1,3}([.,]\d+)?$/.test(v)) return undefined;
  return Math.round(Number(v.replace(',', '.')) * 1e6) / 1e6;
}

const coordText = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','));

export function SiteFormDialog({ project, site, onClose }: { project: Pick<ProjectDetail, 'id' | 'targets'>; site?: SiteDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const scopes = useScopes();
  const lookups = useLookups();
  const targets = lookups.data?.targets.filter((t) => t.projectId === project.id) ?? project.targets;
  const [form, setForm] = useState({
    clientCode: site?.clientCode ?? '',
    siteCode: site?.siteCode ?? '',
    name: site?.name ?? '',
    uf: site?.uf ?? '',
    city: site?.city ?? '',
    region: site?.region ?? '',
    structureType: site?.structureType ?? '',
    towerOwner: site?.towerOwner ?? '',
    latitude: coordText(site?.latitude),
    longitude: coordText(site?.longitude),
    scopeId: site?.scope?.id ?? '',
    scopeDetail: site?.scopeDetail ?? '',
    targetId: site?.target?.id ?? '',
    demandReceivedAt: site?.demandReceivedAt ?? '',
    notes: site?.notes ?? '',
  });
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const lat = parseCoord(form.latitude);
  const lng = parseCoord(form.longitude);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        clientCode: form.clientCode,
        siteCode: form.siteCode,
        name: form.name || null,
        uf: form.uf,
        city: form.city || null,
        region: form.region || null,
        structureType: form.structureType || null,
        towerOwner: form.towerOwner || null,
        latitude: lat ?? null,
        longitude: lng ?? null,
        scopeId: form.scopeId || null,
        scopeDetail: form.scopeDetail || null,
        targetId: form.targetId || null,
        notes: form.notes || null,
        ...(form.demandReceivedAt ? { demandReceivedAt: form.demandReceivedAt } : {}),
      };
      return site ? api.patch<SiteDetail>(`/sites/${site.id}`, body) : api.post<SiteDetail>('/sites', { ...body, projectId: project.id });
    },
    onSuccess: async (saved) => {
      await qc.invalidateQueries({ queryKey: ['sites', project.id] });
      await qc.invalidateQueries({ queryKey: ['site', saved.id] });
      await qc.invalidateQueries({ queryKey: ['projects'] });
      toast(site ? 'Site atualizado.' : 'Site cadastrado.');
      onClose();
      if (!site) navigate(`/admin/sites/${saved.id}`);
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;

  return (
    <FormDialog
      title={site ? `Editar ${site.siteCode}` : 'Novo site'}
      onClose={onClose}
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      error={save.isError && !fe ? save.error : null}
      submitLabel={site ? 'Salvar alterações' : 'Cadastrar site'}
      submitDisabled={!form.clientCode || !form.siteCode || !form.uf || lat === undefined || lng === undefined}
      maxWidth={760}
    >
      <FormGrid columns={3}>
        <TextInput label="Código do cliente" value={form.clientCode} onValueChange={(v) => set('clientCode', v)} error={fieldError(fe, 'clientCode')} required />
        <TextInput label="Sigla do site" value={form.siteCode} onValueChange={(v) => set('siteCode', v.toUpperCase())} error={fieldError(fe, 'siteCode')} required />
        <TextInput label="Nome (opcional)" value={form.name} onValueChange={(v) => set('name', v)} error={fieldError(fe, 'name')} />
        <SelectInput
          label="UF"
          value={form.uf}
          placeholder="UF"
          options={UFS.map((u) => ({ value: u, label: u }))}
          onValueChange={(v) => set('uf', v)}
          error={fieldError(fe, 'uf')}
        />
        <TextInput label="Cidade" value={form.city} onValueChange={(v) => set('city', v)} error={fieldError(fe, 'city')} />
        <TextInput label="Região" value={form.region} onValueChange={(v) => set('region', v)} error={fieldError(fe, 'region')} />
        <SelectInput
          label="Estrutura"
          value={form.structureType}
          options={[
            { value: '', label: 'Não informada' },
            { value: 'GREENFIELD', label: 'Greenfield' },
            { value: 'ROOFTOP', label: 'Rooftop' },
          ]}
          onValueChange={(v) => set('structureType', v)}
        />
        <TextInput label="Detentora" value={form.towerOwner} onValueChange={(v) => set('towerOwner', v)} error={fieldError(fe, 'towerOwner')} />
        <TextInput label="Data da demanda" type="date" value={form.demandReceivedAt} onValueChange={(v) => set('demandReceivedAt', v)} error={fieldError(fe, 'demandReceivedAt')} />
        <TextInput
          label="Latitude"
          value={form.latitude}
          onValueChange={(v) => set('latitude', v)}
          error={lat === undefined ? 'Use graus decimais, ex.: -23,5505' : fieldError(fe, 'latitude')}
          inputProps={{ inputMode: 'decimal' }}
        />
        <TextInput
          label="Longitude"
          value={form.longitude}
          onValueChange={(v) => set('longitude', v)}
          error={lng === undefined ? 'Use graus decimais, ex.: -46,6333' : fieldError(fe, 'longitude')}
          inputProps={{ inputMode: 'decimal' }}
        />
        <SelectInput
          label="Meta"
          value={form.targetId}
          options={[
            { value: '', label: 'Sem meta' },
            ...targets.map((t) => ({
              value: t.id,
              label: formatMonth(t.month, true),
            })),
          ]}
          onValueChange={(v) => set('targetId', v)}
        />
      </FormGrid>
      <FormGrid>
        <SelectInput
          label="Escopo"
          value={form.scopeId}
          options={[
            { value: '', label: 'Não informado' },
            ...(scopes.data?.items ?? []).filter((s) => s.active || s.id === form.scopeId).map((s) => ({ value: s.id, label: s.name })),
          ]}
          onValueChange={(v) => set('scopeId', v)}
        />
        <TextInput label="Detalhe do escopo" value={form.scopeDetail} onValueChange={(v) => set('scopeDetail', v)} error={fieldError(fe, 'scopeDetail')} />
      </FormGrid>
      <TextArea label="Observações" rows={2} value={form.notes} onValueChange={(v) => set('notes', v)} error={fieldError(fe, 'notes')} />
    </FormDialog>
  );
}
