import { Box, Button } from '@mui/material';
import { Send } from 'lucide-react';
import { type UIEvent, useEffect, useRef, useState } from 'react';

import { revisionLabel } from '@/features/projects/types';
import { formatDateTime } from '@/lib/format';
import { StatusChip } from '@/shared/ui/Feedback';
import { TextArea } from '@/shared/ui/Fields';
import { Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { ErrorBlock } from '@/shared/ui/States';
import { errorMessage } from '@/shared/api/client';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { useAddComment, useComments } from './queries';
import { NOTE_MAX, type TaskComment } from './types';

function Message({ c, currentId }: { c: TaskComment; currentId: string }) {
  const delivery = c.kind === 'DELIVERY';
  return (
    <Box
      component="li"
      sx={{
        border: `1px solid ${tokens.line}`,
        borderLeft: `3px solid ${c.mine ? tokens.primary : tokens.line}`,
        borderRadius: '6px',
        background: c.mine ? tokens.soft : undefined,
        px: 1.5,
        py: 1.25,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', fontSize: 12.5 }}>
        <Box component="span" sx={{ fontWeight: 700, color: tokens.ink }}>
          {c.author}
        </Box>
        {c.company && c.company !== c.author && <Box sx={{ color: tokens.muted }}>{c.company}</Box>}
        <Box sx={{ color: tokens.muted, fontVariantNumeric: 'tabular-nums' }}>{formatDateTime(c.createdAt)}</Box>
        <StatusChip label={c.step.name} tone={c.step.id === currentId ? 'blue' : 'neutral'} />
        {delivery && <StatusChip label={`Observação da entrega ${revisionLabel(c.revision)}`} tone="green" />}
      </Box>
      <Box sx={{ mt: 0.75, fontSize: 14, color: tokens.ink, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.text}</Box>
    </Box>
  );
}

/**
 * Discussion of the task: what the executor and the admins say, and the notes left on each
 * delivery. What was said on the earlier steps of the site comes along, tagged with its step.
 */
export function CommentsPanel({ activityId, canComment }: { activityId: string; canComment: boolean }) {
  const toast = useToast();
  const query = useComments(activityId);
  const add = useAddComment(activityId);
  const [text, setText] = useState('');
  const list = useRef<HTMLUListElement>(null);
  /** At the end of the list (as it opens): it follows the new messages; reading older ones, it stays. */
  const atEnd = useRef(true);
  const items = query.data?.items ?? [];

  // The newest message is the last one: keep it in sight, scrolling only the list.
  useEffect(() => {
    if (list.current && atEnd.current) list.current.scrollTop = list.current.scrollHeight;
  }, [items.length]);

  const send = () => {
    if (!text.trim() || add.isPending) return;
    // Whoever writes wants to see it: back to the end.
    atEnd.current = true;
    add.mutate(text.trim(), { onSuccess: () => setText(''), onError: (e) => toast(errorMessage(e), 'error') });
  };

  return (
    <Panel>
      <PanelHead title="Comentários" subtitle="Conversa entre o executor e a equipe Rollup. O que é dito aqui aparece também nas próximas etapas deste site." />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {/* A failed refresh keeps the conversation already on screen. */}
        {query.isError && !query.data ? (
          <ErrorBlock error={query.error} onRetry={() => query.refetch()} />
        ) : items.length ? (
          <Box
            component="ul"
            ref={list}
            onScroll={(e: UIEvent<HTMLUListElement>) => {
              const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
              atEnd.current = scrollHeight - scrollTop - clientHeight < 40;
            }}
            aria-label="Comentários da tarefa"
            tabIndex={0}
            sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1, maxHeight: 440, overflowY: 'auto' }}
          >
            {items.map((c) => (
              <Message key={c.id} c={c} currentId={activityId} />
            ))}
          </Box>
        ) : (
          <Box sx={{ fontSize: 13.5, color: tokens.muted }}>{query.isPending ? 'Carregando…' : 'Nenhum comentário ainda.'}</Box>
        )}
        {canComment && (
          <>
            <TextArea
              label="Novo comentário"
              value={text}
              onValueChange={setText}
              rows={2}
              placeholder="Escreva uma dúvida, resposta ou observação"
              inputProps={{ maxLength: NOTE_MAX }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
              }}
            />
            <Box>
              <Button variant="cta" size="small" startIcon={<Send size={15} />} disabled={!text.trim() || add.isPending} onClick={send}>
                Comentar
              </Button>
            </Box>
          </>
        )}
      </PanelBody>
    </Panel>
  );
}
