import { Box, Button, IconButton } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';

import { useAuth } from '@/context/AuthContext';
import type { UsersResponse } from '@/features/admin/types';
import { type ActivityState, STATE_LABEL, STATE_ORDER } from '@/features/projects/types';
import { api } from '@/shared/api/client';
import { CheckLine, SelectInput, TextArea, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { useSaveColumn } from './queries';
import {
  type Audience,
  BOARD_ROLE_LABEL,
  type BoardRole,
  type ColumnConfig,
  type ColumnDraft,
  type ColumnField,
  type ColumnRequirement,
  FIELD_TYPE_LABEL,
  type FieldType,
  REQUIREMENT_LABEL,
} from './types';

const MAX_FIELDS = 10;
const ROLES = Object.keys(BOARD_ROLE_LABEL) as BoardRole[];

const NEW: ColumnDraft = {
  title: '',
  baseState: 'APPROVED',
  put: { roles: ['ADMIN'], userIds: [] },
  view: { roles: ['ADMIN', 'PMO'], userIds: [] },
  take: { roles: ['ADMIN'], userIds: [] },
  requires: [],
  fields: [],
};

const toggled = <T,>(list: T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));
const nobody = (a: Audience) => !a.roles.length && !a.userIds.length;

/** Who one rule covers: whole profiles and, if wanted, people by name. */
function AudienceInput({
  legend,
  help,
  value,
  people,
  me,
  onChange,
}: {
  legend: string;
  help: string;
  value: Audience;
  people: { id: string; name: string }[];
  me: string | undefined;
  onChange: (a: Audience) => void;
}) {
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? 'Pessoa sem acesso';
  return (
    <Box
      component="fieldset"
      sx={{ border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radiusSm}px`, m: 0, px: 2, py: 1.5, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1.25 }}
    >
      <Box component="legend" sx={{ fontSize: 13.5, fontWeight: 700, color: tokens.ink, px: 0.5 }}>
        {legend}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5 }}>
        <Box sx={{ fontSize: 12.5, color: tokens.muted }}>{help}</Box>
        {me && (
          <Button size="small" variant="link" onClick={() => onChange({ roles: [], userIds: [me] })} sx={{ flexShrink: 0 }}>
            Somente eu
          </Button>
        )}
      </Box>
      <Box sx={{ display: 'flex', gap: 2, rowGap: 1, flexWrap: 'wrap' }}>
        {ROLES.map((r) => (
          <CheckLine key={r} checked={value.roles.includes(r)} onChange={(on) => onChange({ ...value, roles: toggled(value.roles, r, on) })}>
            {BOARD_ROLE_LABEL[r]}
          </CheckLine>
        ))}
      </Box>
      {value.userIds.length > 0 && (
        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
          {value.userIds.map((id) => (
            <Box
              key={id}
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.25,
                background: tokens.surfaceMuted,
                borderRadius: '4px',
                pl: 1,
                fontSize: 12.5,
                fontWeight: 600,
                color: tokens.label,
              }}
            >
              {nameOf(id)}
              <IconButton size="small" aria-label={`Tirar ${nameOf(id)}`} onClick={() => onChange({ ...value, userIds: toggled(value.userIds, id, false) })}>
                <X size={13} />
              </IconButton>
            </Box>
          ))}
        </Box>
      )}
      <SelectInput
        label="Adicionar uma pessoa (opcional)"
        value=""
        onValueChange={(id) => id && onChange({ ...value, userIds: toggled(value.userIds, id, true) })}
        placeholder="Escolha pelo nome"
        options={people.filter((p) => !value.userIds.includes(p.id)).map((p) => ({ value: p.id, label: p.name }))}
      />
    </Box>
  );
}

function FieldEditor({ field, index, onChange, onRemove }: { field: ColumnField; index: number; onChange: (f: ColumnField) => void; onRemove: () => void }) {
  return (
    <Box sx={{ border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radiusSm}px`, p: 1.5, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1.4fr 1fr auto' }, gap: 1.25, alignItems: 'end' }}>
        <TextInput
          label={`Campo ${index + 1}`}
          value={field.label}
          onValueChange={(label) => onChange({ ...field, label })}
          placeholder="Ex.: Data combinada"
          inputProps={{ maxLength: 80 }}
        />
        <SelectInput
          label="Tipo"
          value={field.type}
          onValueChange={(v) => onChange({ ...field, type: v as FieldType })}
          options={(Object.keys(FIELD_TYPE_LABEL) as FieldType[]).map((t) => ({ value: t, label: FIELD_TYPE_LABEL[t] }))}
        />
        <IconButton aria-label={`Excluir campo ${index + 1}`} onClick={onRemove} sx={{ mb: 0.5 }}>
          <Trash2 size={16} />
        </IconButton>
      </Box>
      {field.type === 'CHOICE' && (
        <TextArea
          label="Opções, uma por linha"
          rows={2}
          value={field.options.join('\n')}
          onValueChange={(v) => onChange({ ...field, options: v.split('\n') })}
          help="Pelo menos duas."
        />
      )}
      <CheckLine checked={field.required} onChange={(required) => onChange({ ...field, required })}>
        Obrigatório
      </CheckLine>
    </Box>
  );
}

const cleanOptions = (f: ColumnField) => (f.type === 'CHOICE' ? [...new Set(f.options.map((o) => o.trim()).filter(Boolean))] : []);

/** What still keeps the column from being saved; null = ready. */
function problemOf(d: ColumnDraft): string | null {
  if (d.title.trim().length < 2) return 'Dê um título à coluna.';
  if (nobody(d.put)) return 'Escolha quem pode colocar tarefas.';
  if (nobody(d.take)) return 'Escolha quem pode tirar tarefas; sem ninguém, elas ficariam presas.';
  for (const f of d.fields) {
    if (f.label.trim().length < 2) return 'Dê um nome a cada campo.';
    if (f.type === 'CHOICE' && cleanOptions(f).length < 2) return `O campo "${f.label}" precisa de pelo menos duas opções.`;
  }
  return null;
}

/** Creates or edits a column of the project's board (superadmin). */
export function ColumnFormDialog({ projectId, column, onClose }: { projectId: string; column: ColumnConfig | null; onClose: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const save = useSaveColumn(projectId);
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<UsersResponse>('/users') });
  const people = (users.data?.items ?? []).filter((u) => u.active).map((u) => ({ id: u.id, name: u.name }));
  const [draft, setDraft] = useState<ColumnDraft>(() => {
    if (!column) return NEW;
    const { title, baseState, put, view, take, requires, fields } = column;
    return { title, baseState, put, view, take, requires, fields };
  });
  const set = (patch: Partial<ColumnDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const problem = problemOf(draft);
  const leaves = column !== null && column.cards > 0 && column.baseState !== draft.baseState;

  const submit = () =>
    save.mutate(
      { id: column?.id ?? null, draft: { ...draft, title: draft.title.trim(), fields: draft.fields.map((f) => ({ ...f, label: f.label.trim(), options: cleanOptions(f) })) } },
      {
        onSuccess: () => {
          toast(column ? 'Coluna atualizada.' : `Coluna "${draft.title.trim()}" criada.`);
          onClose();
        },
      },
    );

  return (
    <FormDialog
      title={column ? `Editar "${column.title}"` : 'Nova coluna'}
      onClose={onClose}
      onSubmit={submit}
      busy={save.isPending}
      error={save.error}
      submitLabel={column ? 'Salvar' : 'Criar coluna'}
      submitDisabled={problem !== null}
      dismissible={false}
      maxWidth={720}
    >
      <TextInput label="Título" value={draft.title} onValueChange={(title) => set({ title })} placeholder="Ex.: Aguardar para envio" inputProps={{ maxLength: 60 }} />
      <SelectInput
        label="Etapa do fluxo"
        value={draft.baseState}
        onValueChange={(v) => set({ baseState: v as ActivityState })}
        options={STATE_ORDER.filter((s) => s !== 'PENDING').map((s) => ({ value: s, label: STATE_LABEL[s] }))}
        help={
          leaves
            ? `As ${column.cards} tarefas que estão nesta coluna voltam para "${STATE_LABEL[column.baseState]}".`
            : `A coluna separa tarefas que estão em "${STATE_LABEL[draft.baseState]}": para prazos, pagamentos e relatórios elas continuam nessa etapa.`
        }
      />
      <AudienceInput
        legend="Quem pode colocar"
        help="Só estas pessoas arrastam uma tarefa para cá."
        value={draft.put}
        people={people}
        me={user?.id}
        onChange={(put) => set({ put })}
      />
      <AudienceInput
        legend="Quem enxerga"
        help="Quem não enxerga vê a tarefa na coluna da etapa. Quem pode colocar ou tirar enxerga sempre, e os superadmins também."
        value={draft.view}
        people={people}
        me={user?.id}
        onChange={(view) => set({ view })}
      />
      <AudienceInput
        legend="Quem pode mexer"
        help="Só estas pessoas tiram a tarefa daqui ou a levam adiante. Para as outras ela fica travada."
        value={draft.take}
        people={people}
        me={user?.id}
        onChange={(take) => set({ take })}
      />
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box sx={{ fontSize: 13.5, fontWeight: 700, color: tokens.ink }}>Para entrar, a tarefa precisa</Box>
        <Box sx={{ display: 'flex', gap: 2, rowGap: 1, flexWrap: 'wrap' }}>
          {(Object.keys(REQUIREMENT_LABEL) as ColumnRequirement[]).map((r) => (
            <CheckLine key={r} checked={draft.requires.includes(r)} onChange={(on) => set({ requires: toggled(draft.requires, r, on) })}>
              {REQUIREMENT_LABEL[r]}
            </CheckLine>
          ))}
        </Box>
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <Box sx={{ fontSize: 13.5, fontWeight: 700, color: tokens.ink }}>O que preencher ao mover para cá</Box>
        {draft.fields.map((f, i) => (
          <FieldEditor
            key={f.id}
            field={f}
            index={i}
            onChange={(next) => set({ fields: draft.fields.map((x) => (x.id === f.id ? next : x)) })}
            onRemove={() => set({ fields: draft.fields.filter((x) => x.id !== f.id) })}
          />
        ))}
        {draft.fields.length < MAX_FIELDS && (
          <Box>
            <Button
              size="small"
              variant="outline"
              startIcon={<Plus size={15} />}
              onClick={() => set({ fields: [...draft.fields, { id: crypto.randomUUID(), label: '', type: 'TEXT', required: true, options: [] }] })}
            >
              Adicionar campo
            </Button>
          </Box>
        )}
      </Box>
      {problem && <Box sx={{ fontSize: 12.5, color: tokens.muted, textAlign: 'right' }}>{problem}</Box>}
    </FormDialog>
  );
}
