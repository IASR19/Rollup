import { Box, Button, IconButton, OutlinedInput } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';

import { useArea } from '@/context/area';
import { uploadFile } from '@/features/activities/upload';
import { formatBytes } from '@/features/activities/types';
import { aiReviewKeys, usePremises } from '@/features/ai-review/queries';
import { ProjectExecutorsPanel } from '@/features/projects/ProjectExecutorsPanel';
import { projectKeys, useDeliverableTypes } from '@/features/projects/queries';
import type { DeliverableTypeItem, ProjectDetail } from '@/features/projects/types';
import { suggestDocumentCode } from '@/lib/document-code';
import { formatInt, formatMonth, moneyInputValue, parseMoney } from '@/lib/format';
import { api, ApiError, errorMessage } from '@/shared/api/client';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, SelectInput, TextInput } from '@/shared/ui/Fields';
import { ActionBar, Panel, PanelBody, PanelHead, TwoCol } from '@/shared/ui/Layout';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import type { ProjectOutletContext } from './ProjectLayout';
import { projectBody, ProjectFields, projectForm, type ProjectForm } from './ProjectsPage';
import { SettingsView } from './SettingsView';

function useSaveProject(projectId: string) {
  const qc = useQueryClient();
  return async (data: ProjectDetail) => {
    qc.setQueryData(projectKeys.detail(projectId), data);
    await qc.invalidateQueries({ queryKey: projectKeys.list });
    await qc.invalidateQueries({ queryKey: ['sites', projectId] });
    await qc.invalidateQueries({ queryKey: ['lookups'] });
  };
}

function DataPanel({ project }: { project: ProjectDetail }) {
  const toast = useToast();
  const apply = useSaveProject(project.id);
  const [form, setForm] = useState(projectForm(project));
  const set = <K extends keyof ProjectForm>(k: K, v: ProjectForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const save = useMutation({
    mutationFn: () =>
      api.patch<ProjectDetail>(`/projects/${project.id}`, {
        ...projectBody(form),
        active: form.active,
      }),
    onSuccess: async (data) => {
      await apply(data);
      toast('Projeto atualizado.');
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;
  return (
    <Panel>
      <PanelHead title="Dados do projeto" />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        {save.isError && !fe && <Note tone="red">{errorMessage(save.error)}</Note>}
        <ProjectFields form={form} set={set} fe={fe} />
        <CheckLine checked={form.active} onChange={(v) => set('active', v)}>
          Projeto ativo (desmarque quando o projeto for encerrado)
        </CheckLine>
        <ActionBar sx={{ pt: 0 }}>
          <Button variant="cta" onClick={() => save.mutate()} disabled={save.isPending || !form.name || !form.nickname || !form.clientName}>
            {save.isPending ? 'Salvando' : 'Salvar dados'}
          </Button>
        </ActionBar>
      </PanelBody>
    </Panel>
  );
}

const OTHER = '__other__';

function PipelinePanel({ project }: { project: ProjectDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const apply = useSaveProject(project.id);
  const types = useDeliverableTypes();
  const [items, setItems] = useState(
    project.pipeline.map((p) => ({
      deliverableTypeId: p.deliverableTypeId,
      sla: String(p.slaBusinessDays),
      price: p.priceCents ? moneyInputValue(p.priceCents) : '',
      parallel: Boolean(p.parallelWithPrevious),
    })),
  );
  const [adding, setAdding] = useState('');
  const [custom, setCustom] = useState({ name: '', code: '', codeTouched: false });
  const include = (id: string) => setItems((list) => [...list, { deliverableTypeId: id, sla: '5', price: '', parallel: false }]);
  const createType = useMutation({
    mutationFn: () => api.post<DeliverableTypeItem>('/catalog/deliverable-types', { name: custom.name.trim(), code: custom.code }),
    onSuccess: async (t) => {
      await qc.invalidateQueries({ queryKey: ['catalog', 'types'] });
      include(t.id);
      setAdding('');
      setCustom({ name: '', code: '', codeTouched: false });
      toast(`${t.name} cadastrado no catálogo e incluído no pipeline.`);
    },
  });
  const customReady = custom.name.trim().length >= 2 && /^[A-Z0-9-]{2,20}$/.test(custom.code);
  const customFe = createType.error instanceof ApiError ? createType.error.fieldErrors : undefined;
  const typeName = (id: string) => types.data?.items.find((t) => t.id === id)?.name ?? project.pipeline.find((p) => p.deliverableTypeId === id)?.name ?? '—';
  const available = (types.data?.items ?? []).filter((t) => t.active && !items.some((i) => i.deliverableTypeId === t.id));
  /** Empty means "no price yet" (0); otherwise a pt-BR amount such as 240 or 240,00. */
  const priceOf = (text: string) => (text.trim() === '' ? 0 : parseMoney(text));
  const badPrice = (text: string) => {
    const v = priceOf(text);
    return v === null || v < 0 || v > 100_000_000;
  };
  const invalid = items.some((i) => !/^\d+$/.test(i.sla) || Number(i.sla) < 1 || Number(i.sla) > 365 || badPrice(i.price));
  const save = useMutation({
    mutationFn: () =>
      api.put<ProjectDetail>(`/projects/${project.id}/pipeline`, {
        items: items.map((item, i) => ({
          deliverableTypeId: item.deliverableTypeId,
          slaBusinessDays: Number(item.sla),
          priceCents: priceOf(item.price) ?? 0,
          parallelWithPrevious: i > 0 && item.parallel,
        })),
      }),
    onSuccess: async (data) => {
      await apply(data);
      toast('Pipeline salvo. Os documentos dos sites foram ajustados.');
    },
  });
  const move = (from: number, to: number) =>
    setItems((list) => {
      const next = [...list];
      const [x] = next.splice(from, 1);
      next.splice(to, 0, x);
      return next;
    });
  /**
   * What "em paralelo" means for the i-th step, shown only while it is checked: it is released
   * together with the previous one, when the step before their group passes.
   */
  const parallelNote = (i: number) => {
    if (!items[i].parallel) return null;
    let start = i;
    while (start > 0 && items[start].parallel) start--;
    const together = items.slice(start, i + 1).map((x) => typeName(x.deliverableTypeId));
    const names = `${together.slice(0, -1).join(', ')} e ${together[together.length - 1]}`;
    return start > 0 ? `${names} são liberados juntos quando ${typeName(items[start - 1].deliverableTypeId)} passar` : `${names} começam juntos, sem esperar outro documento`;
  };

  return (
    <Panel>
      <PanelHead
        title="Pipeline de documentos"
        subtitle="Ordem de produção de cada site, SLA em dias úteis (contado a partir de quando o documento fica disponível ao executor) e valor pago ao executor por documento aprovado pelo cliente."
      />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {items.map((item, i) => (
          <Box
            key={item.deliverableTypeId}
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '28px 1fr 92px', sm: '28px 1fr 92px 124px auto' },
              gap: 1.25,
              alignItems: 'center',
            }}
          >
            <Box
              sx={{
                fontFamily: tokens.fontDisplay,
                fontWeight: 800,
                color: tokens.subtle,
                fontSize: 13,
              }}
            >
              {String(i + 1).padStart(2, '0')}
            </Box>
            <Box sx={{ fontWeight: 600, color: tokens.ink, minWidth: 0 }}>{typeName(item.deliverableTypeId)}</Box>
            <OutlinedInput
              size="small"
              value={item.sla}
              onChange={(e) => setItems((list) => list.map((x, j) => (j === i ? { ...x, sla: e.target.value.replace(/\D/g, '') } : x)))}
              inputProps={{
                inputMode: 'numeric',
                'aria-label': `SLA de ${typeName(item.deliverableTypeId)} em dias úteis`,
              }}
              endAdornment={
                <Box component="span" sx={{ fontSize: 12, color: tokens.muted, pl: 0.5 }}>
                  d.u.
                </Box>
              }
            />
            <OutlinedInput
              size="small"
              value={item.price}
              placeholder="Sem valor"
              error={badPrice(item.price)}
              onChange={(e) => setItems((list) => list.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))}
              onBlur={() => {
                const v = priceOf(item.price);
                if (v) setItems((list) => list.map((x, j) => (j === i ? { ...x, price: moneyInputValue(v) } : x)));
              }}
              inputProps={{
                inputMode: 'decimal',
                'aria-label': `Valor pago por ${typeName(item.deliverableTypeId)} aprovado, em reais`,
              }}
              startAdornment={
                <Box component="span" sx={{ fontSize: 12, color: tokens.muted, pr: 0.5 }}>
                  R$
                </Box>
              }
              sx={{ gridColumn: { xs: '2 / 3', sm: 'auto' } }}
            />
            <Box sx={{ display: 'flex', gridColumn: { xs: '3 / 4', sm: 'auto' } }}>
              <IconButton size="small" aria-label="Subir" disabled={i === 0} onClick={() => move(i, i - 1)}>
                <ArrowUp size={16} />
              </IconButton>
              <IconButton size="small" aria-label="Descer" disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                <ArrowDown size={16} />
              </IconButton>
              <IconButton size="small" aria-label="Remover do pipeline" disabled={items.length === 1} onClick={() => setItems((list) => list.filter((_, j) => j !== i))}>
                <Trash2 size={16} />
              </IconButton>
            </Box>
            {i > 0 && (
              <Box sx={{ gridColumn: '2 / -1', mt: -0.5 }}>
                <CheckLine checked={item.parallel} onChange={(v) => setItems((list) => list.map((x, j) => (j === i ? { ...x, parallel: v } : x)))}>
                  Em paralelo com {typeName(items[i - 1].deliverableTypeId)}
                  {parallelNote(i) && (
                    <Box component="span" sx={{ color: tokens.muted }}>
                      {' '}
                      · {parallelNote(i)}
                    </Box>
                  )}
                </CheckLine>
              </Box>
            )}
          </Box>
        ))}
        <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <Box sx={{ flex: '1 1 240px' }}>
            <SelectInput
              label="Incluir documento"
              value={adding}
              placeholder="Escolha o documento"
              options={[
                ...available.map((t) => ({
                  value: t.id,
                  label: `${t.name} (${t.code})`,
                })),
                { value: OTHER, label: 'Outro documento (digitar o nome)' },
              ]}
              onValueChange={(v) => {
                setAdding(v);
                createType.reset();
              }}
            />
          </Box>
          {adding !== OTHER && (
            <Button
              variant="outline"
              startIcon={<Plus />}
              disabled={!adding}
              onClick={() => {
                include(adding);
                setAdding('');
              }}
            >
              Incluir
            </Button>
          )}
        </Box>
        {adding === OTHER && (
          <Box
            component="form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (customReady && !createType.isPending) createType.mutate();
            }}
            sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, p: 2, border: `1px dashed ${tokens.line}`, borderRadius: 1 }}
          >
            {createType.isError && !customFe && <Note tone="red">{errorMessage(createType.error)}</Note>}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 160px' }, gap: 1.5 }}>
              <TextInput
                label="Nome do documento"
                value={custom.name}
                autoFocus
                onValueChange={(v) => setCustom((c) => ({ ...c, name: v, code: c.codeTouched ? c.code : suggestDocumentCode(v) }))}
                error={customFe?.name?.[0] ?? null}
                inputProps={{ maxLength: 80 }}
              />
              <TextInput
                label="Código"
                value={custom.code}
                onValueChange={(v) =>
                  setCustom((c) => ({
                    ...c,
                    code: v
                      .toUpperCase()
                      .replace(/[^A-Z0-9-]/g, '')
                      .slice(0, 20),
                    codeTouched: true,
                  }))
                }
                error={customFe?.code?.[0] ?? null}
                help="Vai no nome do arquivo"
                inputProps={{ maxLength: 20 }}
              />
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.25 }}>
              <Button variant="outline" onClick={() => setAdding('')} disabled={createType.isPending}>
                Cancelar
              </Button>
              <Button type="submit" variant="outline" startIcon={<Plus />} disabled={!customReady || createType.isPending}>
                {createType.isPending ? 'Incluindo' : 'Cadastrar e incluir'}
              </Button>
            </Box>
          </Box>
        )}
        <Note tone="yellow">
          Ao salvar, cada documento incluído é criado em todos os sites, em Aguardando liberação. Cada documento é liberado quando o anterior passa; marcado "em paralelo", ele
          espera o mesmo documento que o anterior (ex.: PPI e BOQ liberados juntos pela Pré-Solução). Um documento digitado também entra no catálogo, para ser usado em outros
          projetos. Só sai do pipeline um documento que nenhum site começou a produzir.
        </Note>
        {save.isError && <Note tone="red">{errorMessage(save.error)}</Note>}
        <ActionBar sx={{ pt: 0 }}>
          <Button variant="cta" onClick={() => save.mutate()} disabled={save.isPending || invalid || !items.length}>
            {save.isPending ? 'Salvando' : 'Salvar pipeline'}
          </Button>
        </ActionBar>
      </PanelBody>
    </Panel>
  );
}

function AiReviewPanel({ project }: { project: ProjectDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const apply = useSaveProject(project.id);
  const premises = usePremises(project.id);
  const input = useRef<HTMLInputElement>(null);
  const eligible = project.pipeline.filter((p) => p.aiReviewCapable);
  // Only the admin's unsaved changes: the rest follows the server (the first premises turn the
  // documents with pre-review on, so the toggles must reflect the refreshed project).
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const isOn = (p: (typeof eligible)[number]) => overrides[p.id] ?? Boolean(p.aiReviewEnabled);
  const refreshPremises = () => qc.invalidateQueries({ queryKey: aiReviewKeys.premises(project.id) });
  const upload = useMutation({
    mutationFn: (file: File) => uploadFile(file, { purpose: 'PREMISES', projectId: project.id }),
    onSuccess: async () => {
      await Promise.all([refreshPremises(), qc.invalidateQueries({ queryKey: projectKeys.detail(project.id) })]);
      toast('Premissas enviadas.');
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/files/${id}`),
    onSuccess: async () => {
      await refreshPremises();
      toast('Premissa removida.');
    },
  });
  const changedToggle = eligible.some((p) => isOn(p) !== Boolean(p.aiReviewEnabled));
  const save = useMutation({
    mutationFn: () =>
      api.put<ProjectDetail>(`/projects/${project.id}/pipeline`, {
        items: project.pipeline.map((p) => ({
          deliverableTypeId: p.deliverableTypeId,
          slaBusinessDays: p.slaBusinessDays,
          priceCents: p.priceCents ?? 0,
          ...(p.aiReviewCapable && { aiReviewEnabled: isOn(p) }),
        })),
      }),
    onSuccess: async (data) => {
      await apply(data);
      setOverrides({});
      toast('Pré-revisão da IA salva.');
    },
  });
  const anyOn = eligible.some(isOn);
  const noPremises = !premises.isLoading && (premises.data?.length ?? 0) === 0;
  return (
    <Panel>
      <PanelHead
        title="Pré-revisão da IA"
        subtitle="O executor pede a pré-revisão dos documentos marcados abaixo contra as premissas do projeto antes de entregar. Só é exigida com o interruptor ligado e ao menos uma premissa cadastrada. A primeira premissa enviada liga os documentos que têm pré-revisão; depois disso, o que você desligar fica desligado."
      />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ fontSize: 13, fontWeight: 600, color: tokens.ink }}>Premissas (PDF)</Box>
        {premises.data?.map((f) => (
          <Box key={f.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, py: 0.5, borderBottom: `1px solid ${tokens.lineSoft}` }}>
            <Box sx={{ minWidth: 0 }}>
              <Box component="span" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                {f.name}
              </Box>
              <Box component="span" sx={{ color: tokens.muted, fontSize: 13 }}>
                {' '}
                · {formatBytes(f.sizeBytes)}
              </Box>
            </Box>
            <IconButton size="small" aria-label={`Excluir premissa ${f.name}`} disabled={remove.isPending} onClick={() => remove.mutate(f.id)}>
              <Trash2 size={16} />
            </IconButton>
          </Box>
        ))}
        {noPremises && <Box sx={{ fontSize: 13, color: tokens.muted }}>Nenhuma premissa enviada.</Box>}
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) upload.mutate(file);
          }}
        />
        <Box>
          <Button variant="outline" startIcon={<Upload />} disabled={upload.isPending} onClick={() => input.current?.click()}>
            {upload.isPending ? 'Enviando' : 'Enviar premissas (PDF)'}
          </Button>
        </Box>
        {(upload.isError || remove.isError) && <Note tone="red">{errorMessage(upload.error ?? remove.error)}</Note>}

        <Box sx={{ fontSize: 13, fontWeight: 600, color: tokens.ink, mt: 1 }}>Documentos com pré-revisão</Box>
        {eligible.length === 0 && <Box sx={{ fontSize: 13, color: tokens.muted }}>Nenhum documento do pipeline tem pré-revisão da IA. Marque no Catálogo (Cadastros).</Box>}
        {eligible.map((p) => (
          <CheckLine key={p.id} checked={isOn(p)} onChange={(v) => setOverrides((m) => ({ ...m, [p.id]: v }))}>
            Pré-revisão da IA · {p.name}
          </CheckLine>
        ))}
        {anyOn && noPremises && <Note tone="yellow">Sem premissas cadastradas, a pré-revisão não é exigida.</Note>}

        {save.isError && <Note tone="red">{errorMessage(save.error)}</Note>}
        <ActionBar sx={{ pt: 0 }}>
          <Button variant="cta" onClick={() => save.mutate()} disabled={save.isPending || !changedToggle}>
            {save.isPending ? 'Salvando' : 'Salvar pré-revisão'}
          </Button>
        </ActionBar>
      </PanelBody>
    </Panel>
  );
}

function TargetsPanel({ project }: { project: ProjectDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [month, setMonth] = useState('');
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: projectKeys.detail(project.id) }), qc.invalidateQueries({ queryKey: ['lookups'] })]);
  const add = useMutation({
    mutationFn: () => api.post(`/projects/${project.id}/targets`, { month }),
    onSuccess: async () => {
      setMonth('');
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/projects/${project.id}/targets/${id}`),
    onSuccess: async () => {
      await refresh();
      toast('Meta removida.');
    },
  });
  return (
    <Panel>
      <PanelHead title="Metas mensais" subtitle="Cada site pertence a uma meta (o mês em que deve ficar pronto)." />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        {project.targets.length === 0 && <Box sx={{ fontSize: 13, color: tokens.muted }}>Nenhuma meta ainda. A importação também cria as metas citadas na planilha.</Box>}
        {project.targets.map((t) => (
          <Box
            key={t.id}
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1,
              py: 0.5,
              borderBottom: `1px solid ${tokens.lineSoft}`,
            }}
          >
            <Box>
              <Box component="strong" sx={{ fontWeight: 600 }}>
                {formatMonth(t.month, true)}
              </Box>
              <Box component="span" sx={{ color: tokens.muted, fontSize: 13 }}>
                {' '}
                · {formatInt(t.siteCount)} sites
              </Box>
            </Box>
            <IconButton size="small" aria-label={`Remover meta ${formatMonth(t.month)}`} disabled={t.siteCount > 0 || remove.isPending} onClick={() => remove.mutate(t.id)}>
              <Trash2 size={16} />
            </IconButton>
          </Box>
        ))}
        <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-end', mt: 1 }}>
          <Box sx={{ flex: 1 }}>
            <TextInput label="Novo mês" type="month" value={month} onValueChange={setMonth} />
          </Box>
          <Button variant="outline" startIcon={<Plus />} disabled={!month || add.isPending} onClick={() => add.mutate()}>
            Adicionar
          </Button>
        </Box>
        {(add.isError || remove.isError) && <Note tone="red">{errorMessage(add.error ?? remove.error)}</Note>}
      </PanelBody>
    </Panel>
  );
}

/** Editable list of labels (rejection categories, checklist items). Items removed are deactivated by the API. */
function LabelListEditor({
  title,
  subtitle,
  initial,
  onSave,
  saveLabel,
}: {
  title: string;
  subtitle: string;
  initial: { id?: string; label: string; active: boolean }[];
  onSave: (items: { id?: string; label: string; active: boolean }[]) => Promise<unknown>;
  saveLabel: string;
}) {
  const toast = useToast();
  const [items, setItems] = useState(initial.filter((i) => i.active));
  const [draft, setDraft] = useState('');
  const save = useMutation({
    mutationFn: () => onSave(items.filter((i) => i.label.trim())),
    onSuccess: () => toast('Lista salva.'),
  });
  return (
    <Panel>
      <PanelHead title={title} subtitle={subtitle} />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {items.map((item, i) => (
          <Box key={item.id ?? `new-${i}`} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            <OutlinedInput
              fullWidth
              size="small"
              value={item.label}
              onChange={(e) => setItems((list) => list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
              inputProps={{ 'aria-label': `Item ${i + 1}`, maxLength: 120 }}
            />
            <IconButton size="small" aria-label="Remover" onClick={() => setItems((list) => list.filter((_, j) => j !== i))}>
              <Trash2 size={16} />
            </IconButton>
          </Box>
        ))}
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <OutlinedInput
            fullWidth
            size="small"
            placeholder="Novo item"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && draft.trim()) {
                e.preventDefault();
                setItems((list) => [...list, { label: draft.trim(), active: true }]);
                setDraft('');
              }
            }}
            inputProps={{ 'aria-label': 'Novo item', maxLength: 120 }}
          />
          <IconButton
            size="small"
            aria-label="Adicionar item"
            disabled={!draft.trim()}
            onClick={() => {
              setItems((list) => [...list, { label: draft.trim(), active: true }]);
              setDraft('');
            }}
          >
            <Plus size={16} />
          </IconButton>
        </Box>
        {save.isError && <Note tone="red">{errorMessage(save.error)}</Note>}
        <ActionBar sx={{ pt: 1 }}>
          <Button variant="outline" onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? 'Salvando' : saveLabel}
          </Button>
        </ActionBar>
      </PanelBody>
    </Panel>
  );
}

function ChecklistPanel({ project }: { project: ProjectDetail }) {
  const qc = useQueryClient();
  const [typeId, setTypeId] = useState(project.pipeline[0]?.deliverableTypeId ?? '');
  const items = project.checklist.filter((c) => c.deliverableTypeId === typeId);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <SelectInput
        label="Checklist de revisão do documento"
        value={typeId}
        options={project.pipeline.map((p) => ({
          value: p.deliverableTypeId,
          label: p.name,
        }))}
        onValueChange={setTypeId}
      />
      <LabelListEditor
        key={typeId}
        title={`Checklist · ${project.pipeline.find((p) => p.deliverableTypeId === typeId)?.name ?? ''}`}
        subtitle="Itens que o revisor confere antes de aprovar ou reprovar uma entrega."
        initial={items}
        saveLabel="Salvar checklist"
        onSave={async (list) => {
          const data = await api.put<ProjectDetail>(`/projects/${project.id}/checklists/${typeId}`, { items: list });
          qc.setQueryData(projectKeys.detail(project.id), data);
        }}
      />
    </Box>
  );
}

export default function SettingsTab() {
  const { project } = useOutletContext<ProjectOutletContext>();
  const qc = useQueryClient();
  const { canEdit } = useArea();
  if (!canEdit) return <SettingsView project={project} />;
  return (
    <TwoCol ratio="1.2fr 1fr">
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }}>
        <DataPanel key={project.id} project={project} />
        <PipelinePanel key={`p-${project.pipeline.map((p) => p.id).join()}`} project={project} />
        <AiReviewPanel key={`ai-${project.id}-${project.pipeline.map((p) => p.id).join()}`} project={project} />
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }}>
        <ProjectExecutorsPanel key={project.id} project={project} canEdit />
        <TargetsPanel project={project} />
        <LabelListEditor
          title="Categorias de reprovação"
          subtitle="Toda reprovação e devolução do cliente precisa de uma categoria. Alimenta os painéis de retrabalho."
          initial={project.rejectionCategories}
          saveLabel="Salvar categorias"
          onSave={async (list) => {
            const data = await api.put<ProjectDetail>(`/projects/${project.id}/rejection-categories`, { items: list });
            qc.setQueryData(projectKeys.detail(project.id), data);
          }}
        />
        <LabelListEditor
          title="Campos de anexo"
          subtitle="Nomes dos anexos do pacote de entrada (ex.: Projeto antigo, TSSR, Pasta de fotos). O executor vê os arquivos agrupados por eles."
          initial={project.attachmentFields}
          saveLabel="Salvar campos"
          onSave={async (list) => {
            const data = await api.put<ProjectDetail>(`/projects/${project.id}/attachment-fields`, { items: list });
            qc.setQueryData(projectKeys.detail(project.id), data);
          }}
        />
        {project.pipeline.length > 0 ? <ChecklistPanel project={project} /> : <StatusChip label="Defina o pipeline para criar checklists" />}
      </Box>
    </TwoCol>
  );
}
