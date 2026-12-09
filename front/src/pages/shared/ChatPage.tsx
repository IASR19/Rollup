import { Box, ButtonBase, Menu, MenuItem } from '@mui/material';
import { ChevronDown, FolderOpen } from 'lucide-react';
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { BOT_AVATAR, BotNotice, DayChip, FailedBubble, MessageBubble, TypingBubble } from '@/features/chat/ChatBubbles';
import { Composer } from '@/features/chat/Composer';
import { dayLabel } from '@/features/chat/format';
import { flatten, useChatActions, useChatConversation, useChatProjects, useSelectChatProject } from '@/features/chat/queries';
import type { ChatMessage, ChatProject } from '@/features/chat/types';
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

/** Rollup Bot: one conversation per person and project, WhatsApp-like. */
export default function ChatPage() {
  const projects = useChatProjects();
  const select = useSelectChatProject();
  const [picking, setPicking] = useState(false);
  const notify = useToast();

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

function Conversation({ project, projects, onSwitch }: { project: ChatProject; projects: ChatProject[]; onSwitch: (id: string) => void }) {
  const conversation = useChatConversation(project.id);
  const actions = useChatActions(project.id);
  const notify = useToast();
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const messages = useMemo(() => flatten(conversation.data?.pages), [conversation.data]);
  const head = conversation.data?.pages[0];
  const pending = head?.pending ?? false;
  const limitReached = head ? head.usedToday >= head.dailyLimit : false;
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
    if (lastId) read();
  }, [lastId, read]);

  if (conversation.isLoading)
    return (
      <>
        <Header subtitle={project.name} />
        <LoadingBlock />
      </>
    );
  if (conversation.isError)
    return (
      <>
        <Header subtitle={project.name} />
        <ErrorBlock error={conversation.error} onRetry={() => void conversation.refetch()} />
      </>
    );

  const send = async (text: string, fileIds: string[]) => {
    stick.current = true;
    try {
      await actions.send.mutateAsync({ text, fileIds });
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

  const premises = project.premises === 1 ? '1 arquivo de premissas' : `${project.premises} arquivos de premissas`;
  return (
    <>
      <Header subtitle={pending ? 'digitando…' : premises} action={<ProjectSwitch project={project} projects={projects} onSwitch={onSwitch} />} />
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
          Você chegou ao limite de {head!.dailyLimit} perguntas de hoje. Volta amanhã.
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
