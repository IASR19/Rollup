import { Box, Button, Checkbox, IconButton } from '@mui/material';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';

import {
  EMAIL_COLUMNS,
  type EmailColumn,
  type EmailTemplate,
  parseEmails,
  PLACEHOLDERS,
  useEmailTemplate,
  useSaveEmailTemplate,
  useTemplateProjects,
} from '@/features/email-signal/api';
import { ApiError, errorMessage } from '@/shared/api/client';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { fieldError, SelectInput, TextInput } from '@/shared/ui/Fields';
import { ActionBar, Muted, PageHeading, Panel, PanelBody, PanelHead, TwoCol } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

const DEFAULT_ORDER = EMAIL_COLUMNS.map((c) => c.key) as EmailColumn[];
const titleOf = (key: EmailColumn) => EMAIL_COLUMNS.find((c) => c.key === key)!.title;

/** The chosen columns first, in their order, then the others in the default order. */
const initialOrder = (chosen: EmailColumn[]) => [...chosen, ...DEFAULT_ORDER.filter((k) => !chosen.includes(k))];

/** Controle de e-mail (superadmin): the per-project template of "Sinalizar via e-mail". */
export default function EmailControlPage() {
  const projects = useTemplateProjects();
  const [projectId, setProjectId] = useState('');
  const template = useEmailTemplate(projectId);

  return (
    <>
      <PageHeading
        eyebrow="Superadmin"
        title="Controle de e-mail"
        subtitle="O e-mail que o botão “Sinalizar via e-mail” monta para o executor, com o seu time em cópia. Um modelo por projeto."
      />
      {projects.isLoading ? (
        <LoadingBlock />
      ) : projects.isError ? (
        <ErrorBlock error={projects.error} onRetry={() => void projects.refetch()} />
      ) : (
        <Box sx={{ maxWidth: 420, mb: 3 }}>
          <SelectInput
            label="Projeto"
            value={projectId}
            onValueChange={setProjectId}
            placeholder="Escolha o projeto"
            options={(projects.data?.items ?? []).map((p) => ({
              value: p.id,
              label: `${p.name}${p.active ? '' : ' (inativo)'}${p.custom ? '' : ' · modelo padrão'}`,
            }))}
          />
        </Box>
      )}
      {!projectId ? (
        <EmptyState title="Escolha um projeto">Cada projeto tem o seu assunto, corpo, cópia e colunas.</EmptyState>
      ) : template.isLoading ? (
        <LoadingBlock />
      ) : template.isError ? (
        <ErrorBlock error={template.error} onRetry={() => void template.refetch()} />
      ) : (
        template.data && <TemplateForm key={projectId} initial={template.data} />
      )}
    </>
  );
}

export function TemplateForm({ initial }: { initial: EmailTemplate }) {
  const toast = useToast();
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [cc, setCc] = useState(initial.cc.join('; '));
  const [order, setOrder] = useState<EmailColumn[]>(() => initialOrder(initial.columns));
  const [checked, setChecked] = useState<Set<EmailColumn>>(() => new Set(initial.columns));
  const save = useSaveEmailTemplate(initial.projectId);
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;

  const move = (index: number, delta: number) =>
    setOrder((o) => {
      const next = [...o];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });
  const toggle = (key: EmailColumn, on: boolean) =>
    setChecked((s) => {
      const next = new Set(s);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const restoreDefault = () => {
    setSubject('[{projeto}] Demanda de {documento} - Site {site}');
    setBody('Olá, {executor}.\n\nSegue a demanda:\n\n{tabela}\n\nQualquer dúvida, estamos à disposição.');
    setOrder(DEFAULT_ORDER);
    setChecked(new Set(DEFAULT_ORDER));
  };
  const submit = () =>
    save.mutate(
      { subject, body, cc: parseEmails(cc), columns: order.filter((k) => checked.has(k)) },
      { onSuccess: () => toast('Modelo de e-mail salvo.') },
    );

  return (
    <TwoCol ratio="1.3fr .8fr">
      <Panel>
        <PanelHead
          title="Modelo do e-mail"
          actions={<StatusChip label={initial.custom ? 'Modelo próprio' : 'Modelo padrão'} tone={initial.custom ? 'green' : 'neutral'} />}
        />
        <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <TextInput label="Assunto" value={subject} onValueChange={setSubject} inputProps={{ maxLength: 300 }} error={fieldError(fe, 'subject')} />
          {/* Fixed rows (a plain, scrollable textarea): the theme clips auto-growing ones. */}
          <TextInput
            label="Corpo"
            multiline
            rows={10}
            value={body}
            onValueChange={setBody}
            inputProps={{ maxLength: 10000 }}
            help="Escreva {tabela} onde a tabela da demanda deve aparecer."
            error={fieldError(fe, 'body')}
          />
          <TextInput
            label="Cópia (Cc)"
            multiline
            rows={3}
            value={cc}
            onValueChange={setCc}
            help="E-mails do seu time, separados por ponto e vírgula, vírgula ou linha."
            error={fieldError(fe, 'cc')}
          />
          {!body.includes('{tabela}') && <Note tone="yellow">O corpo não tem {'{tabela}'}: o e-mail sai sem a tabela da demanda.</Note>}
          {save.isError && !fe && <Note tone="red">{errorMessage(save.error)}</Note>}
          <ActionBar sx={{ pt: 0 }}>
            <Button variant="outline" onClick={restoreDefault}>
              Restaurar padrão
            </Button>
            <Button variant="cta" onClick={submit} disabled={save.isPending}>
              {save.isPending ? 'Salvando' : 'Salvar modelo'}
            </Button>
          </ActionBar>
        </PanelBody>
      </Panel>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <Panel>
          <PanelHead title="Colunas da tabela" subtitle="Marque as que entram e ajuste a ordem." />
          <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <Box component="ul" aria-label="Colunas da tabela" sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {order.map((key, i) => (
                <Box
                  component="li"
                  key={key}
                  sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.25, borderBottom: `1px solid ${tokens.line}` }}
                >
                  <Checkbox
                    checked={checked.has(key)}
                    onChange={(e) => toggle(key, e.target.checked)}
                    inputProps={{ 'aria-label': titleOf(key) }}
                    sx={{ p: 0.5 }}
                  />
                  <Box sx={{ flex: 1, fontSize: 14, color: checked.has(key) ? tokens.ink : tokens.muted }}>{titleOf(key)}</Box>
                  <IconButton size="small" aria-label={`Subir ${titleOf(key)}`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={16} />
                  </IconButton>
                  <IconButton size="small" aria-label={`Descer ${titleOf(key)}`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown size={16} />
                  </IconButton>
                </Box>
              ))}
            </Box>
            {fieldError(fe, 'columns') && <Note tone="red">{fieldError(fe, 'columns')}</Note>}
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHead title="Campos automáticos" subtitle="Use no assunto e no corpo; o Rollup troca pelos dados da tarefa." />
          <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            {PLACEHOLDERS.map((p) => (
              <Box key={p.name} sx={{ display: 'flex', gap: 1, fontSize: 13 }}>
                <Box component="code" sx={{ fontFamily: 'Consolas, "SF Mono", monospace', color: tokens.ink, minWidth: 104 }}>
                  {p.name}
                </Box>
                <Muted small>{p.help}</Muted>
              </Box>
            ))}
          </PanelBody>
        </Panel>
      </Box>
    </TwoCol>
  );
}
