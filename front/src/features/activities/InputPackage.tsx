import { Box } from '@mui/material';
import { useMemo, useState } from 'react';

import { SelectInput } from '@/shared/ui/Fields';
import { StatusChip } from '@/shared/ui/Feedback';
import { tokens } from '@/theme/tokens';

import { FileList, UploadBox } from './FileList';
import type { FileItem } from './types';

export interface AttachmentField {
  id: string;
  name: string;
}

const OTHERS = 'Outros';

/**
 * Input package grouped by the project's attachment fields ("Projeto antigo", "TSSR",
 * "Pasta de fotos"…), in the project's order; files without a field go to "Outros".
 */
export function PackageView({
  files,
  fields,
  zipName,
  onDelete,
  showTask = false,
  empty = 'Nenhum anexo ainda.',
}: {
  files: FileItem[];
  fields: AttachmentField[];
  zipName: string;
  onDelete?: (f: FileItem) => Promise<void>;
  /** Flag files restricted to one task (site view). */
  showTask?: boolean;
  empty?: string;
}) {
  const groups = useMemo(() => {
    const order = new Map(fields.map((f, i) => [f.name, i]));
    const map = new Map<string, FileItem[]>();
    for (const f of files) {
      const key = f.field?.name ?? OTHERS;
      map.set(key, [...(map.get(key) ?? []), f]);
    }
    return [...map.entries()].sort((a, b) => (order.get(a[0]) ?? 999) - (order.get(b[0]) ?? 999));
  }, [files, fields]);

  if (!files.length) return <FileList files={[]} zipName={zipName} empty={empty} />;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
      {groups.map(([name, list]) => (
        <Box key={name}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
            <Box sx={{ fontSize: 12, fontWeight: 700, color: tokens.label, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{name}</Box>
            <Box sx={{ fontSize: 12, color: tokens.subtle }}>{list.length}</Box>
          </Box>
          {showTask && list.some((f) => f.activity) && (
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mb: 0.5 }}>
              {[...new Set(list.filter((f) => f.activity).map((f) => f.activity!.deliverableName))].map((n) => (
                <StatusChip key={n} label={`Só para ${n}`} tone="neutral" />
              ))}
            </Box>
          )}
          <FileList files={list} zipName={zipName.replace(/\.zip$/, `_${name.replace(/\s+/g, '-')}.zip`)} onDelete={onDelete} />
        </Box>
      ))}
    </Box>
  );
}

/** Admin: pick the field (and, on the site page, the task) and drop the files. */
export function PackageUploader({
  siteId,
  fields,
  tasks,
  fixedActivityId,
  allowed,
  onUploaded,
}: {
  siteId: string;
  fields: AttachmentField[];
  /** Site page: optional restriction to one task of the site. */
  tasks?: { id: string; name: string }[];
  /** Activity page: "only this task" vs "whole site". */
  fixedActivityId?: string;
  allowed?: string[];
  onUploaded: () => void;
}) {
  const [fieldId, setFieldId] = useState(fields[0]?.id ?? '');
  const [scope, setScope] = useState(fixedActivityId ?? '');
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>
        <SelectInput
          label="Campo do anexo"
          value={fieldId}
          onValueChange={setFieldId}
          options={[...fields.map((f) => ({ value: f.id, label: f.name })), { value: '', label: OTHERS }]}
          help={fields.length ? undefined : 'Cadastre os campos na Configuração do projeto.'}
        />
        {fixedActivityId ? (
          <SelectInput
            label="Vale para"
            value={scope}
            onValueChange={setScope}
            options={[
              { value: fixedActivityId, label: 'Só esta tarefa' },
              { value: '', label: 'Todas as tarefas do site' },
            ]}
          />
        ) : (
          tasks && (
            <SelectInput
              label="Vale para"
              value={scope}
              onValueChange={setScope}
              options={[{ value: '', label: 'Todas as tarefas do site' }, ...tasks.map((t) => ({ value: t.id, label: `Só ${t.name}` }))]}
            />
          )
        )}
      </Box>
      <UploadBox
        key={`${fieldId}-${scope}`}
        target={{ purpose: 'INPUT_PACKAGE', siteId, fieldId: fieldId || null, activityId: scope || null }}
        allowed={allowed}
        onUploaded={onUploaded}
        label="Arraste os anexos aqui ou clique para escolher"
      />
    </Box>
  );
}
