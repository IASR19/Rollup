import { Box, Button, Checkbox, IconButton } from '@mui/material';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';

import {
  EMAIL_COLUMNS,
  type EmailTemplate,
  type EmailTemplateKind,
  parseEmails,
  PLACEHOLDERS,
  REPORT_COLUMNS,
  REPORT_PLACEHOLDERS,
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

/** What changes on the screen with the e-mail's purpose. */
const KINDS: Record<
  EmailTemplateKind,
  {
    label: string;
    about: string;
    columns: readonly { key: string; title: string }[];
    placeholders: { name: string; help: string }[];
    placeholdersHint: string;
    tableHelp: string;
    noTable: string;
  }
> = {
  DEMAND: {
    label: 'E-mail de acionamento',
    about: 'Montado pelo botão “Sinalizar via e-mail”, para o executor da demanda, com o seu time em cópia.',
    columns: EMAIL_COLUMNS,
    placeholders: PLACEHOLDERS,
    placeholdersHint: 'Use no assunto e no corpo; o Rollup troca pelos dados da tarefa.',
    tableHelp: 'Escreva {tabela} onde a tabela da demanda deve aparecer.',
    noTable: 'O corpo não tem {tabela}: o e-mail sai sem a tabela da demanda.',
  },
  CLIENT_REPORT: {
    label: 'E-mail de reporte para Vivo',
    about: 'Montado pelo botão “Reporte diário” da coluna Enviado ao cliente, com as atividades enviadas ao cliente e ainda não reportadas.',
    columns: REPORT_COLUMNS,
    placeholders: REPORT_PLACEHOLDERS,
    placeholdersHint: 'Use no assunto e no corpo; o Rollup troca pelos dados do dia.',
    tableHelp: 'Escreva {tabela} onde a tabela das atividades do dia deve aparecer.',
    noTable: 'O corpo não tem {tabela}: o e-mail sai sem a tabela das atividades.',
  },
};
const KIND_ORDER: EmailTemplateKind[] = ['DEMAND', 'CLIENT_REPORT'];

/** The chosen columns first, in their order, then the others in the default order. */
const initialOrder = (chosen: string[], all: readonly { key: string }[]) => [...chosen, ...all.map((c) => c.key).filter((k) => !chosen.includes(k))];

/** Controle de e-mail (superadmin): per project, the demand e-mail and the daily report to the client. */
export default function EmailControlPage() {
  const projects = useTemplateProjects();
  const [projectId, setProjectId] = useState('');
  const [kind, setKind] = useState<EmailTemplateKind>('DEMAND');
  const template = useEmailTemplate(projectId, kind);
  const project = projects.data?.items.find((p) => p.id === projectId);

  return (
    <>
      <PageHeading
        eyebrow="Superadmin"
        title="Controle de e-mail"
        subtitle="Os e-mails que o Rollup monta em cada projeto: o de acionamento do executor e o de reporte para a Vivo. Escolha o projeto e a finalidade."
      />
      {projects.isLoading ? (
        <LoadingBlock />
      ) : projects.isError ? (
        <ErrorBlock error={projects.error} onRetry={() => void projects.refetch()} />
      ) : (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 320px))' }, gap: 2, mb: 1.5 }}>
          <SelectInput
            label="Projeto"
            value={projectId}
            onValueChange={setProjectId}
            placeholder="Escolha o projeto"
            options={(projects.data?.items ?? []).map((p) => ({
              value: p.id,
              label: `${p.name}${p.active ? '' : ' (inativo)'}`,
            }))}
          />
          <SelectInput
            label="Finalidade"
            value={kind}
            onValueChange={(v) => setKind(v as EmailTemplateKind)}
            options={KIND_ORDER.map((k) => ({
              value: k,
              label: `${KINDS[k].label}${project && !project.customKinds.includes(k) ? ' · modelo padrão' : ''}`,
            }))}
          />
        </Box>
      )}
      {projectId && <Muted small>{KINDS[kind].about}</Muted>}
      <Box sx={{ mt: 2 }}>
        {!projectId ? (
          <EmptyState title="Escolha um projeto">Cada projeto tem o seu e-mail de acionamento e o seu e-mail de reporte, cada um com assunto, corpo, destinatários e colunas.</EmptyState>
        ) : template.isLoading ? (
          <LoadingBlock />
        ) : template.isError ? (
          <ErrorBlock error={template.error} onRetry={() => void template.refetch()} />
        ) : (
          template.data && <TemplateForm key={`${projectId}:${kind}`} initial={template.data} />
        )}
      </Box>
    </>
  );
}

export function TemplateForm({ initial }: { initial: EmailTemplate }) {
  const toast = useToast();
  const k = KINDS[initial.kind];
  const report = initial.kind === 'CLIENT_REPORT';
  const titleOf = (key: string) => k.columns.find((c) => c.key === key)?.title ?? key;
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [to, setTo] = useState(initial.to.join('; '));
  const [cc, setCc] = useState(initial.cc.join('; '));
  const [order, setOrder] = useState<string[]>(() => initialOrder(initial.columns, k.columns));
  const [checked, setChecked] = useState<Set<string>>(() => new Set(initial.columns));
  const save = useSaveEmailTemplate(initial.projectId, initial.kind);
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;

  const move = (index: number, delta: number) =>
    setOrder((o) => {
      const next = [...o];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });
  const toggle = (key: string, on: boolean) =>
    setChecked((s) => {
      const next = new Set(s);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const restoreDefault = () => {
    setSubject(initial.defaults.subject);
    setBody(initial.defaults.body);
    setOrder(initialOrder(initial.defaults.columns, k.columns));
    setChecked(new Set(initial.defaults.columns));
  };
  const submit = () =>
    save.mutate(
      { subject, body, to: report ? parseEmails(to) : [], cc: parseEmails(cc), columns: order.filter((key) => checked.has(key)) },
      { onSuccess: () => toast('Modelo de e-mail salvo.') },
    );

  return (
    <TwoCol ratio="1.3fr .8fr">
      <Panel>
        <PanelHead
          title={k.label}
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
            help={k.tableHelp}
            error={fieldError(fe, 'body')}
          />
          {report && (
            <TextInput
              label="Para"
              multiline
              rows={3}
              value={to}
              onValueChange={setTo}
              help="E-mails do cliente que recebem o reporte, separados por ponto e vírgula, vírgula ou linha."
              error={fieldError(fe, 'to')}
            />
          )}
          <TextInput
            label="Cópia (Cc)"
            multiline
            rows={3}
            value={cc}
            onValueChange={setCc}
            help="E-mails do seu time, separados por ponto e vírgula, vírgula ou linha."
            error={fieldError(fe, 'cc')}
          />
          {!body.includes('{tabela}') && <Note tone="yellow">{k.noTable}</Note>}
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
          <PanelHead title="Campos automáticos" subtitle={k.placeholdersHint} />
          <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            {k.placeholders.map((p) => (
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
