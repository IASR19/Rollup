import { Box, ButtonBase, Drawer, IconButton, Menu, MenuItem, type Theme, useMediaQuery } from '@mui/material';
import { ChevronDown, FolderOpen, History, SquarePen } from 'lucide-react';
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { BOT_AVATAR, BotNotice, DayChip, FailedBubble, MessageBubble, TypingBubble } from '@/features/chat/ChatBubbles';
import { Composer } from '@/features/chat/Composer';
import { bubbleTime, dayLabel } from '@/features/chat/format';
import { flatten, isChatDisabled, useChatActions, useChatConversation, useChatConversations, useChatProjects, useChatUnread, useSelectChatProject } from '@/features/chat/queries';
import type { ChatConversationSummary, ChatMessage, ChatProject } from '@/features/chat/types';
import { errorMessage } from '@/shared/api/client';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

/**
 * Fills the main area: the shell's top padding (mobile top bar included) and 16 px below (the
 * shell's 48 px bottom padding is pulled back by the negative margin).
 */
const PAGE_HEIGHT = { xs: `calc(100dvh - ${tokens.headerHeight + 20}px - 16px)`, md: 'calc(100dvh - 36px - 16px)' };

/** The conversation's backdrop: the canvas with faint slanted bars, the brand's symbol motif. */
const WALLPAPER = `repeating-linear-gradient(-58deg, transparent 0 22px, rgba(41,91,255,.035) 22px 24px), ${tokens.canvas}`;

function Avatar({ size }: { size: number }) {
  return (
    <Box
      component="img"
      src={BOT_AVATAR}
      alt="Rollup Bot"
      sx={{ width: size, height: size, borderRadius: '50%', flexShrink: 0, background: '#EAF0F7', objectFit: 'contain', p: size > 60 ? 1 : 0.25 }}
    />
  );
}

/** Rollup Bot: conversations (sessions) per person and project, WhatsApp-like. */
export default function ChatPage() {
  const projects = useChatProjects();
  const select = useSelectChatProject();
  const [picking, setPicking] = useState(false);
  const notify = useToast();
  // Followed every minute (the menu's query): turned off in Gestão de IA, the open chat closes too.
  const status = useChatUnread(true);

  if (status.data?.enabled === false || isChatDisabled(projects.error))
    return (
      <EmptyState title="Chat desabilitado no momento">
        O chat com IA não está liberado para você agora. Suas conversas estão guardadas e voltam quando a administração liberar de novo.
      </EmptyState>
    );
  if (projects.isLoading) return <LoadingBlock />;
  if (projects.isError) return <ErrorBlock error={projects.error} onRetry={() => void projects.refetch()} />;
  const { projects: list, selectedProjectId } = projects.data!;

  const choose = (id: string) =>
    select.mutate(id, {
      onSuccess: () => setPicking(false),
      onError: (e) => notify(errorMessage(e), 'error'),
    });

  const current = list.find((p) => p.id === selectedProjectId);
  return (
    <Box
      sx={{
        height: PAGE_HEIGHT,
        minHeight: 420,
        maxWidth: 1040,
        mx: 'auto',
        mb: -4,
        display: 'flex',
        flexDirection: 'column',
        borderRadius: { xs: '10px', md: `${tokens.radius}px` },
        overflow: 'hidden',
        border: `1px solid ${tokens.line}`,
        background: tokens.white,
      }}
    >
      {!list.length ? (
        <Frame>
          <EmptyState title="Ainda não há premissas cadastradas">
            O Rollup Bot responde com base nas premissas de cada projeto. Quando a equipe Rollup cadastrar as premissas de um projeto seu, ele aparece aqui.
          </EmptyState>
        </Frame>
      ) : !current || picking ? (
        <Frame>
          <ProjectPicker projects={list} busy={select.isPending} onPick={choose} onCancel={current ? () => setPicking(false) : undefined} />
        </Frame>
      ) : (
        <Conversation key={current.id} project={current} projects={list} onSwitch={choose} />
      )}
    </Box>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <Box sx={{ flex: 1, overflowY: 'auto', background: WALLPAPER, display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>{children}</Box>
    </>
  );
}

function Header({ subtitle, action }: { subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: { xs: 1.5, sm: 2.5 }, py: 1.25, background: tokens.navy, color: '#FFFFFF', minHeight: 64 }}>
      <Avatar size={42} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Box sx={{ fontFamily: tokens.fontDisplay, fontWeight: 800, fontSize: 16, letterSpacing: '-0.01em' }}>Rollup Bot</Box>
        <Box sx={{ fontSize: 12.5, color: tokens.navText, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {subtitle ?? 'assistente das premissas do projeto'}
        </Box>
      </Box>
      {action}
    </Box>
  );
}

function ProjectPicker({ projects, busy, onPick, onCancel }: { projects: ChatProject[]; busy: boolean; onPick: (id: string) => void; onCancel?: () => void }) {
  return (
    <Box sx={{ width: '100%', maxWidth: 460, background: tokens.white, border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radius}px`, p: { xs: 2, sm: 3 } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
        <Avatar size={72} />
        <Box>
          <Box sx={{ fontFamily: tokens.fontDisplay, fontWeight: 800, fontSize: 18, letterSpacing: '-0.01em', color: tokens.ink }}>Sobre qual projeto vamos conversar?</Box>
          <Box sx={{ fontSize: 13.5, color: tokens.muted, mt: 0.5 }}>Eu respondo com as premissas do projeto escolhido. Dá para trocar depois pela setinha no topo.</Box>
        </Box>
      </Box>
      <Box sx={{ display: 'grid', gap: 1 }}>
        {projects.map((p) => (
          <ButtonBase
            key={p.id}
            disabled={busy}
            onClick={() => onPick(p.id)}
            sx={{
              justifyContent: 'flex-start',
              gap: 1.5,
              p: 1.5,
              textAlign: 'left',
              borderRadius: `${tokens.radiusSm}px`,
              border: `1px solid ${tokens.line}`,
              '&:hover': { borderColor: tokens.primary, background: tokens.highlight },
            }}
          >
            <Box sx={{ color: tokens.primary, display: 'flex' }}>
              <FolderOpen size={20} />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ fontFamily: tokens.fontDisplay, fontWeight: 700, fontSize: 14.5, color: tokens.ink }}>{p.name}</Box>
              <Box sx={{ fontSize: 12.5, color: tokens.muted }}>{p.premises === 1 ? '1 arquivo de premissas' : `${p.premises} arquivos de premissas`}</Box>
            </Box>
          </ButtonBase>
        ))}
      </Box>
      {onCancel && (
        <ButtonBase onClick={onCancel} sx={{ mt: 2, fontSize: 13.5, fontWeight: 600, color: tokens.primary }}>
          Voltar para a conversa
        </ButtonBase>
      )}
    </Box>
  );
}

function ProjectSwitch({ project, projects, onSwitch }: { project: ChatProject; projects: ChatProject[]; onSwitch: (id: string) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <ButtonBase
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-label={`Projeto: ${project.name}. Trocar de projeto`}
        sx={{
          gap: 0.75,
          px: 1.25,
          height: 36,
          maxWidth: { xs: 150, sm: 280 },
          borderRadius: '18px',
          border: '1px solid rgba(255,255,255,.18)',
          color: '#FFFFFF',
          fontFamily: tokens.fontDisplay,
          fontWeight: 700,
          fontSize: 13.5,
          '&:hover': { background: 'rgba(255,255,255,.08)' },
        }}
      >
        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {project.name}
        </Box>
        <ChevronDown size={16} style={{ flexShrink: 0 }} />
      </ButtonBase>
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {projects.map((p) => (
          <MenuItem
            key={p.id}
            selected={p.id === project.id}
            onClick={() => {
              setAnchor(null);
              if (p.id !== project.id) onSwitch(p.id);
            }}
          >
            {p.name}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

/** The sessions of the project: "Nova conversa" and the list, newest activity first. */
function ConversationList({ items, selected, onPick, onNew }: { items: ChatConversationSummary[]; selected: string | null; onPick: (id: string) => void; onNew: () => void }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box sx={{ p: 1.25, borderBottom: `1px solid ${tokens.line}` }}>
        <ButtonBase
          onClick={onNew}
          disabled={selected === null}
          sx={{
            width: '100%',
            justifyContent: 'flex-start',
            gap: 1,
            px: 1.5,
            height: 40,
            borderRadius: `${tokens.radiusSm}px`,
            border: `1px solid ${tokens.line}`,
            background: tokens.white,
            fontFamily: tokens.fontDisplay,
            fontWeight: 700,
            fontSize: 14,
            color: tokens.ink,
            '&:hover': { borderColor: tokens.primary, color: tokens.primary },
            '&.Mui-disabled': { color: tokens.subtle },
          }}
        >
          <SquarePen size={17} /> Nova conversa
        </ButtonBase>
      </Box>
      <Box component="nav" aria-label="Conversas" sx={{ flex: 1, overflowY: 'auto', p: 0.75, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        {selected === null && <ListItem title="Nova conversa" sub="ainda sem perguntas" active onClick={() => undefined} />}
        {items.map((c) => (
          <ListItem
            key={c.id}
            title={c.title}
            sub={c.pending ? 'respondendo…' : bubbleTime(c.lastMessageAt)}
            active={c.id === selected}
            unread={c.unread && c.id !== selected}
            onClick={() => onPick(c.id)}
          />
        ))}
        {!items.length && selected !== null && <Box sx={{ fontSize: 13, color: tokens.muted, px: 1.25, py: 1 }}>Nenhuma conversa ainda.</Box>}
      </Box>
    </Box>
  );
}

function ListItem({ title, sub, active, unread, onClick }: { title: string; sub: string; active: boolean; unread?: boolean; onClick: () => void }) {
  return (
    <ButtonBase
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      sx={{
        width: '100%',
        flexDirection: 'column',
        alignItems: 'stretch',
        textAlign: 'left',
        px: 1.25,
        py: 1,
        borderRadius: `${tokens.radiusSm}px`,
        background: active ? tokens.highlight : 'transparent',
        '&:hover': { background: active ? tokens.highlight : tokens.soft },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            fontSize: 13.5,
            fontWeight: active || unread ? 700 : 500,
            color: tokens.ink,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {title}
        </Box>
        {unread && <Box aria-label="nova resposta" sx={{ width: 8, height: 8, borderRadius: '50%', background: tokens.primary, flexShrink: 0 }} />}
      </Box>
      <Box sx={{ fontSize: 11.5, color: tokens.muted, mt: 0.25 }}>{sub}</Box>
    </ButtonBase>
  );
}

/**
 * The chat of one project: the sessions on the side (a drawer on small screens) and the chosen
 * one. Opens on the most recent session; "Nova conversa" starts one without the others' history,
 * created by its first question.
 */
function Conversation({ project, projects, onSwitch }: { project: ChatProject; projects: ChatProject[]; onSwitch: (id: string) => void }) {
  const list = useChatConversations(project.id);
  /** undefined: the most recent session; null: a new one not sent yet. */
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const [drawer, setDrawer] = useState(false);
  const wide = useMediaQuery((t: Theme) => t.breakpoints.up('md'));
  const items = list.data?.items;
  const selected = chosen === undefined ? (items?.[0]?.id ?? null) : chosen;
  // Pins the session it opened on: an answer arriving in another one reorders the list, and the
  // screen must not jump to it.
  useEffect(() => {
    if (chosen === undefined && items) setChosen(items[0]?.id ?? null);
  }, [chosen, items]);

  if (list.isLoading)
    return (
      <>
        <Header subtitle={project.name} />
        <LoadingBlock />
      </>
    );
  if (list.isError)
    return (
      <>
        <Header subtitle={project.name} />
        <ErrorBlock error={list.error} onRetry={() => void list.refetch()} />
      </>
    );

  const pick = (id: string | null) => {
    setChosen(id);
    setDrawer(false);
  };
  const premises = project.premises === 1 ? '1 arquivo de premissas' : `${project.premises} arquivos de premissas`;
  const typing = (items ?? []).some((c) => c.id === selected && c.pending);
  const sessions = <ConversationList items={items ?? []} selected={selected} onPick={pick} onNew={() => pick(null)} />;
  const unreadElsewhere = (items ?? []).some((c) => c.unread && c.id !== selected);
  return (
    <>
      <Header
        subtitle={typing ? 'digitando…' : premises}
        action={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            {!wide && (
              <>
                <IconButton
                  aria-label="Nova conversa"
                  title="Nova conversa"
                  disabled={selected === null}
                  onClick={() => pick(null)}
                  sx={{ color: '#FFFFFF', '&.Mui-disabled': { color: 'rgba(255,255,255,.35)' } }}
                >
                  <SquarePen size={19} />
                </IconButton>
                <IconButton aria-label="Conversas" title="Conversas" onClick={() => setDrawer(true)} sx={{ color: '#FFFFFF', position: 'relative' }}>
                  <History size={19} />
                  {unreadElsewhere && <Box sx={{ position: 'absolute', top: 8, right: 8, width: 8, height: 8, borderRadius: '50%', background: tokens.accent }} />}
                </IconButton>
              </>
            )}
            <ProjectSwitch project={project} projects={projects} onSwitch={onSwitch} />
          </Box>
        }
      />
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {wide && <Box sx={{ width: 264, flexShrink: 0, borderRight: `1px solid ${tokens.line}`, background: tokens.soft }}>{sessions}</Box>}
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <Session
            key={selected ?? 'new'}
            project={project}
            conversationId={selected}
            limit={list.data ? { dailyLimit: list.data.dailyLimit, usedToday: list.data.usedToday } : undefined}
            onCreated={(id) => setChosen(id)}
          />
        </Box>
      </Box>
      {!wide && (
        <Drawer anchor="left" open={drawer} onClose={() => setDrawer(false)} PaperProps={{ sx: { width: 'min(320px, 86vw)', background: tokens.soft } }}>
          {sessions}
        </Drawer>
      )}
    </>
  );
}

/** One session: its messages and the field to ask. */
/** `limit`: the person's daily count from the session list (a new conversation has no page of its own). */
function Session({
  project,
  conversationId,
  limit,
  onCreated,
}: {
  project: ChatProject;
  conversationId: string | null;
  limit?: { dailyLimit: number; usedToday: number };
  onCreated: (id: string) => void;
}) {
  const conversation = useChatConversation(project.id, conversationId);
  const actions = useChatActions(project.id, conversationId);
  const notify = useToast();
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const messages = useMemo(() => flatten(conversation.data?.pages), [conversation.data]);
  const head = conversation.data?.pages[0];
  const pending = head?.pending ?? false;
  const quota = head ?? limit;
  const limitReached = quota ? quota.usedToday >= quota.dailyLimit : false;
  const lastId = messages[messages.length - 1]?.id;
  const lastUser = [...messages].reverse().find((m) => m.role === 'USER');

  // Follows the newest message unless the person scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lastId, pending, messages.length]);

  // Everything on screen is seen: the menu's "new answer" mark goes away.
  const read = actions.read.mutate;
  useEffect(() => {
    if (lastId && conversationId) read(conversationId);
  }, [lastId, conversationId, read]);

  if (conversation.isLoading) return <LoadingBlock />;
  if (conversation.isError) return <ErrorBlock error={conversation.error} onRetry={() => void conversation.refetch()} />;

  const send = async (text: string, fileIds: string[]) => {
    stick.current = true;
    try {
      const sent = await actions.send.mutateAsync({ text, fileIds });
      // The first question of a new conversation creates it: the list now shows it as chosen.
      if (sent.conversationId !== conversationId) onCreated(sent.conversationId);
      return true;
    } catch (e) {
      notify(errorMessage(e), 'error');
      return false;
    }
  };

  const loadOlder = async () => {
    const el = scroller.current;
    const before = el ? el.scrollHeight - el.scrollTop : 0;
    stick.current = false;
    await conversation.fetchNextPage();
    // Keeps the message the person was reading in place.
    requestAnimationFrame(() => {
      if (el) el.scrollTop = el.scrollHeight - before;
    });
  };

  return (
    <>
      <Box
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        sx={{ flex: 1, overflowY: 'auto', background: WALLPAPER, py: 1.5, display: 'flex', flexDirection: 'column', gap: 0.75 }}
      >
        {conversation.hasNextPage ? (
          <Box sx={{ display: 'flex', justifyContent: 'center' }}>
            <ButtonBase
              onClick={() => void loadOlder()}
              disabled={conversation.isFetchingNextPage}
              sx={{ fontSize: 13, fontWeight: 600, color: tokens.primary, px: 1.5, py: 0.5, borderRadius: '14px', background: tokens.white, border: `1px solid ${tokens.line}` }}
            >
              {conversation.isFetchingNextPage ? 'Carregando…' : 'Ver mensagens anteriores'}
            </ButtonBase>
          </Box>
        ) : (
          <BotNotice />
        )}
        {!messages.length && <Welcome project={project.name} />}
        {messages.map((m, i) => (
          <Row
            key={m.id}
            message={m}
            previous={messages[i - 1]}
            isLastQuestion={m.id === lastUser?.id}
            retrying={actions.retry.isPending}
            onRetry={() =>
              actions.retry.mutate(m.id, {
                onSuccess: () => {
                  stick.current = true;
                },
                onError: (e) => notify(errorMessage(e), 'error'),
              })
            }
          />
        ))}
        {pending && <TypingBubble />}
      </Box>
      {limitReached && !pending ? (
        <Box sx={{ borderTop: `1px solid ${tokens.line}`, background: tokens.soft, px: 2, py: 2, textAlign: 'center', fontSize: 14, color: tokens.muted }}>
          Você chegou ao limite de {quota!.dailyLimit} perguntas de hoje. Volta amanhã.
        </Box>
      ) : (
        <Composer projectId={project.id} blocked={pending} sending={actions.send.isPending} onSend={send} />
      )}
    </>
  );
}

function Welcome({ project }: { project: string }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', px: 3, py: 4, gap: 1.25 }}>
      <Avatar size={112} />
      <Box sx={{ fontFamily: tokens.fontDisplay, fontWeight: 800, fontSize: 18, color: tokens.ink, letterSpacing: '-0.01em' }}>Oi! Sou o Rollup Bot.</Box>
      <Box sx={{ maxWidth: 440, fontSize: 14, color: tokens.muted, lineHeight: 1.55 }}>
        Pergunte como preencher um campo de <strong>{project}</strong>. Pode mandar um print do bloco que está em dúvida, o PDF ou a própria planilha: eu respondo com a regra das
        premissas.
      </Box>
    </Box>
  );
}

/** One message, with the day chip when the day changes and the bot's failure under a failed question. */
function Row({
  message,
  previous,
  isLastQuestion,
  retrying,
  onRetry,
}: {
  message: ChatMessage;
  previous?: ChatMessage;
  isLastQuestion: boolean;
  retrying: boolean;
  onRetry: () => void;
}) {
  const day = dayLabel(message.createdAt);
  const newDay = !previous || dayLabel(previous.createdAt) !== day;
  // A tail only on the first bubble of a run from the same side.
  const tail = newDay || !previous || previous.role !== message.role;
  return (
    <Fragment>
      {newDay && <DayChip label={day} />}
      <MessageBubble message={message} tail={tail} />
      {message.role === 'USER' && message.status === 'FAILED' && <FailedBubble message={message} canAskAgain={isLastQuestion} onRetry={onRetry} retrying={retrying} />}
    </Fragment>
  );
}
