/** Rollup Bot: limits and the pure rules shared by the API and the analysis service. */

/** File types a question may carry (prints, PDFs and the spreadsheet itself). */
export const CHAT_ATTACHMENT_EXTENSIONS = ['png', 'jpg', 'jpeg', 'pdf', 'xlsx', 'xlsm'] as const;
export const CHAT_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg'] as const;
export const CHAT_MAX_ATTACHMENTS = 5;
export const CHAT_MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const CHAT_TEXT_MAX = 4000;
/** A question still waiting after this long (counted from the request) fails with TIMEOUT. */
export const CHAT_TIMEOUT_MINUTES = 3;
/** Messages of the conversation sent with each question, besides the question itself. */
export const CHAT_HISTORY_MESSAGES = 20;
export const DEFAULT_CHAT_DAILY_LIMIT = 30;

/** Conversations listed per person and project (newest activity first). */
export const CHAT_CONVERSATIONS_LISTED = 50;
export const CHAT_TITLE_MAX = 80;

/**
 * The name of a conversation in the list: its first question (one line, cut at 80 characters),
 * else the first file sent with it.
 */
export function conversationTitle(firstText: string | null, firstFile: string | null): string {
  const text = (firstText ?? '').replace(/\s+/g, ' ').trim();
  if (text)
    return text.length > CHAT_TITLE_MAX ? `${text.slice(0, CHAT_TITLE_MAX - 1).trimEnd()}…` : text;
  return firstFile?.trim() || 'Nova conversa';
}

export function isChatAttachmentExtension(ext: string): boolean {
  return (CHAT_ATTACHMENT_EXTENSIONS as readonly string[]).includes(ext.toLowerCase());
}

/** A past message as the analysis service sees it (oldest first). */
export interface HistoryMessage {
  id: string;
  role: 'USER' | 'BOT';
  text: string;
  /** Names and ids of the files sent with a question (empty for the bot). */
  attachments: { id: string; name: string }[];
}

export interface Turn {
  role: 'user' | 'assistant';
  text: string;
}

/**
 * The conversation as alternating turns for the model: a question without answer (failed) is
 * merged into the next one, answers before the first question are dropped, and the files are
 * named in the text ("[anexo: x.png]"), since only the recent ones are sent again.
 */
export function historyTurns(history: HistoryMessage[]): Turn[] {
  const turns: Turn[] = [];
  for (const m of history) {
    const role = m.role === 'USER' ? 'user' : 'assistant';
    const names = m.attachments.map((a) => `[anexo: ${a.name}]`).join(' ');
    const text = [m.text.trim(), names].filter(Boolean).join('\n') || '(sem texto)';
    if (!turns.length && role === 'assistant') continue;
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.text = `${last.text}\n\n${text}`;
    else turns.push({ role, text });
  }
  return turns;
}

/**
 * Files sent again with the question: the question's own and those of the latest earlier
 * question that had any ("e o bloco de baixo dessa foto?").
 */
export function filesToResend(history: HistoryMessage[], current: HistoryMessage): string[] {
  const earlier = [...history].reverse().find((m) => m.role === 'USER' && m.attachments.length);
  return [...current.attachments, ...(earlier?.attachments ?? [])].map((a) => a.id);
}
