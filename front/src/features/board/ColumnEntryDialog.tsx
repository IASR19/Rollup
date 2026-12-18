import { useState } from 'react';

import { useSetColumn } from '@/features/activities/queries';
import type { ActivityCard } from '@/features/activities/types';
import { Note } from '@/shared/ui/Feedback';
import { CheckLine, SelectInput, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { useToast } from '@/shared/ui/Toast';

import { isFilled } from './drop';
import type { ColumnField, ColumnValues } from './types';

/** What a created column asks for when a card enters it. */
export function EntryFields({ fields, values, onChange }: { fields: ColumnField[]; values: ColumnValues; onChange: (values: ColumnValues) => void }) {
  const set = (id: string, v: string | boolean) => onChange({ ...values, [id]: v });
  return (
    <>
      {fields.map((f) => {
        const label = f.required ? f.label : `${f.label} (opcional)`;
        const value = values[f.id];
        const text = typeof value === 'string' ? value : '';
        if (f.type === 'CHECK')
          return (
            <CheckLine key={f.id} checked={value === true} onChange={(v) => set(f.id, v)}>
              {label}
            </CheckLine>
          );
        if (f.type === 'CHOICE')
          return (
            <SelectInput
              key={f.id}
              label={label}
              value={text}
              onValueChange={(v) => set(f.id, v)}
              placeholder={f.required ? 'Escolha' : undefined}
              options={[...(f.required ? [] : [{ value: '', label: 'Não informar' }]), ...f.options.map((o) => ({ value: o, label: o }))]}
            />
          );
        return (
          <TextInput
            key={f.id}
            label={label}
            type={f.type === 'DATE' ? 'date' : 'text'}
            multiline={f.type === 'TEXT'}
            value={text}
            onValueChange={(v) => set(f.id, v)}
            inputProps={f.type === 'TEXT' ? { maxLength: 1000 } : undefined}
          />
        );
      })}
    </>
  );
}

/** Puts a card in a created column of the step it is in, filling in what the column asks for. */
export function ColumnEntryDialog({
  card,
  column,
  missing,
  onClose,
}: {
  card: Pick<ActivityCard, 'id' | 'state' | 'site' | 'deliverable'>;
  column: { id: string; title: string; fields: ColumnField[] };
  /** What the task still lacks to enter (null = nothing). */
  missing: string | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const setColumn = useSetColumn();
  const [values, setValues] = useState<ColumnValues>({});
  return (
    <FormDialog
      title={`Colocar em "${column.title}"`}
      subtitle={`${card.site.siteCode} · ${card.deliverable.name}`}
      onClose={onClose}
      onSubmit={() =>
        setColumn.mutate(
          { id: card.id, columnId: column.id, expectedState: card.state, values },
          {
            onSuccess: () => {
              toast(`${card.site.siteCode}: movida para "${column.title}".`);
              onClose();
            },
          },
        )
      }
      busy={setColumn.isPending}
      error={setColumn.error}
      submitLabel="Mover"
      busyLabel="Movendo"
      submitDisabled={missing !== null || !isFilled(column.fields, values)}
      maxWidth={520}
    >
      {missing && <Note tone="yellow">{missing}</Note>}
      {!missing && <EntryFields fields={column.fields} values={values} onChange={setValues} />}
    </FormDialog>
  );
}
