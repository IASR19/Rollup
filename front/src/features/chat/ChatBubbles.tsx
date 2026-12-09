import { keyframes } from '@emotion/react';
import { Box, ButtonBase } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Check, CheckCheck, Clock3, FileSpreadsheet, FileText, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';

import { downloadOne, fileLink } from '@/features/activities/upload';
import { tokens } from '@/theme/tokens';

import { bubbleTime, canRetry, extensionOf, failureText, fileSize, isImage } from './format';
import { Markdown } from './Markdown';
import type { ChatAttachment, ChatMessage } from './types';

export const BOT_AVATAR = '/brand/rollup-bot.png';

/** Own bubbles: lime-tinted like the brand accent; the bot's: the panel surface. */
const OWN_BG = 'var(--rl-chip-lime-bg)';

function Bubble({ own, children, tail = true }: { own: boolean; children: ReactNode; tail?: boolean }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: own ? 'flex-end' : 'flex-start', px: { xs: 1.5, sm: 3 } }}>
      <Box
        sx={{
          position: 'relative',
          maxWidth: { xs: '88%', sm: '72%' },
          minWidth: 88,
          px: 1.5,
          pt: 1,
          pb: 0.75,
          borderRadius: '10px',
          [own ? 'borderTopRightRadius' : 'borderTopLeftRadius']: tail ? 0 : '10px',
          background: own ? OWN_BG : tokens.white,
          border: `1px solid ${own ? 'transparent' : tokens.line}`,
          color: tokens.ink,
          fontSize: 14.5,
          lineHeight: 1.5,
          overflowWrap: 'anywhere',
          boxShadow: `0 1px 0 ${tokens.lineSoft}`,
          // The little corner that points at the sender, as in a phone chat.
          '&::before': tail
            ? {
                content: '""',
                position: 'absolute',
                top: -1,
                [own ? 'right' : 'left']: -7,
                width: 8,
                height: 12,
                background: own ? OWN_BG : tokens.white,
                clipPath: own ? 'polygon(0 0, 100% 0, 0 100%)' : 'polygon(0 0, 100% 0, 100% 100%)',
              }
            : undefined,
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

function Meta({ time, status }: { time: string; status?: ChatMessage['status'] }) {
  // Read receipts: answered (two ticks), waiting (clock), failed (one tick: sent, no answer).
  const icon =
    status === 'DONE' ? (
      <CheckCheck size={15} color={tokens.primary} aria-label="respondida" />
    ) : status === 'QUEUED' || status === 'PROCESSING' ? (
      <Clock3 size={13} aria-label="aguardando" />
    ) : status === 'FAILED' ? (
      <Check size={15} aria-label="sem resposta" />
    ) : null;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5, mt: 0.25, fontSize: 11, color: tokens.muted, fontVariantNumeric: 'tabular-nums' }}>
      {time}
      {icon}
    </Box>
  );
}

function ImageThumb({ file }: { file: ChatAttachment }) {
  const link = useQuery({ queryKey: ['chat', 'file', file.id], queryFn: () => fileLink(file.id), staleTime: 4 * 60_000 });
  return (
    <ButtonBase
      onClick={() => link.data && window.open(link.data.url, '_blank', 'noopener')}
      aria-label={`Abrir ${file.name}`}
      sx={{ display: 'block', borderRadius: '8px', overflow: 'hidden', background: tokens.surfaceMuted, width: 220, maxWidth: '100%', aspectRatio: '4 / 3' }}
    >
      {link.data && <Box component="img" src={link.data.url} alt={file.name} sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
    </ButtonBase>
  );
}

function FileChip({ file }: { file: ChatAttachment }) {
  const sheet = ['xlsx', 'xlsm'].includes(extensionOf(file.name));
  return (
    <ButtonBase
      onClick={() => void downloadOne(file.id)}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        width: '100%',
        justifyContent: 'flex-start',
        textAlign: 'left',
        p: 1,
        borderRadius: '8px',
        background: 'rgba(16,42,67,.06)',
      }}
    >
      <Box sx={{ color: sheet ? tokens.green : tokens.danger, display: 'flex' }}>{sheet ? <FileSpreadsheet size={26} /> : <FileText size={26} />}</Box>
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</Box>
        <Box sx={{ fontSize: 11.5, color: tokens.muted }}>
          {extensionOf(file.name).toUpperCase()} · {fileSize(file.sizeBytes)}
        </Box>
      </Box>
    </ButtonBase>
  );
}

function Attachments({ files }: { files: ChatAttachment[] }) {
  if (!files.length) return null;
  return <Box sx={{ display: 'grid', gap: 0.75, mb: 0.75 }}>{files.map((f) => (isImage(f.name) ? <ImageThumb key={f.id} file={f} /> : <FileChip key={f.id} file={f} />))}</Box>;
}

export function MessageBubble({ message, tail }: { message: ChatMessage; tail: boolean }) {
  const own = message.role === 'USER';
  return (
    <Bubble own={own} tail={tail}>
      <Attachments files={message.attachments} />
      {own ? <Box sx={{ whiteSpace: 'pre-wrap' }}>{message.text}</Box> : <Markdown text={message.text} />}
      <Meta time={bubbleTime(message.createdAt)} status={own ? message.status : undefined} />
    </Bubble>
  );
}

/** The bot's side of a question that got no answer. */
export function FailedBubble({ message, canAskAgain, onRetry, retrying }: { message: ChatMessage; canAskAgain: boolean; onRetry: () => void; retrying: boolean }) {
  const retry = canAskAgain && canRetry(message.errorCode);
  return (
    <Bubble own={false}>
      <Box sx={{ color: tokens.ink }}>{failureText(message.errorCode)}</Box>
      {retry && (
        <ButtonBase
          onClick={onRetry}
          disabled={retrying}
          sx={{
            mt: 1,
            gap: 0.75,
            px: 1.25,
            height: 32,
            borderRadius: '16px',
            fontFamily: tokens.fontDisplay,
            fontWeight: 700,
            fontSize: 13,
            color: tokens.primary,
            border: `1px solid ${tokens.line}`,
            '&:hover': { background: tokens.highlight },
          }}
        >
          <RotateCcw size={14} />
          Tentar de novo
        </ButtonBase>
      )}
      <Meta time={bubbleTime(message.finishedAt ?? message.createdAt)} />
    </Bubble>
  );
}

const blink = keyframes`
  0%, 80%, 100% { opacity: .25; transform: translateY(0); }
  40% { opacity: 1; transform: translateY(-2px); }
`;

export function TypingBubble() {
  return (
    <Bubble own={false}>
      <Box role="status" aria-label="Rollup Bot está digitando" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, height: 22, px: 0.5 }}>
        {[0, 1, 2].map((i) => (
          <Box
            key={i}
            sx={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: tokens.muted,
              animation: `${blink} 1.2s ${i * 0.15}s infinite ease-in-out`,
              '@media (prefers-reduced-motion: reduce)': { animation: 'none', opacity: 0.6 },
            }}
          />
        ))}
      </Box>
    </Bubble>
  );
}

/** "Hoje", "Ontem" or the date, centered between the messages of each day. */
export function DayChip({ label }: { label: string }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', my: 1 }}>
      <Box sx={{ px: 1.5, py: 0.4, borderRadius: '8px', background: tokens.white, border: `1px solid ${tokens.line}`, fontSize: 12, fontWeight: 600, color: tokens.muted }}>
        {label}
      </Box>
    </Box>
  );
}

/** Fixed notice at the top of every conversation. */
export function BotNotice() {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', px: 3, my: 1.5 }}>
      <Box
        sx={{
          maxWidth: 520,
          textAlign: 'center',
          px: 2,
          py: 1,
          borderRadius: '8px',
          fontSize: 12.5,
          lineHeight: 1.5,
          background: 'var(--rl-note-yellow-bg)',
          border: '1px solid var(--rl-note-yellow-border)',
          color: 'var(--rl-note-yellow-fg)',
        }}
      >
        O Rollup Bot responde com base nas premissas do projeto. Confira sempre o documento final; ele não substitui a revisão.
      </Box>
    </Box>
  );
}
