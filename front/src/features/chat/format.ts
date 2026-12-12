import type { ChatMessage } from './types';

/** Files a question may carry (the API checks the same list). */
export const CHAT_ACCEPT = '.png,.jpg,.jpeg,.pdf,.xlsx,.xlsm';
export const CHAT_EXTENSIONS = ['png', 'jpg', 'jpeg', 'pdf', 'xlsx', 'xlsm'];
export const CHAT_MAX_FILES = 5;
export const CHAT_MAX_BYTES = 25 * 1024 * 1024;
/** Photos above this are refused by the model (7.5 MB of raw bytes). */
export const CHAT_MAX_IMAGE_BYTES = 7_500_000;
export const CHAT_TEXT_MAX = 4000;

export function extensionOf(name: string) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function isImage(name: string) {
  return ['png', 'jpg', 'jpeg'].includes(extensionOf(name));
}

const PASTED_IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg' };

/**
 * Files pasted into the field (Ctrl+V). A print comes from the clipboard as "image.png" (or with no
 * extension): it gets a dated name ("print-20261212-170412.png") so several prints stay apart.
 * A file copied from the file explorer keeps its own name.
 */
export function pastedFiles(files: ArrayLike<File>, now = new Date()): File[] {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return Array.from(files).map((file, i) => {
    const ext = PASTED_IMAGE_EXT[file.type];
    const generic = /^image\.(png|jpe?g)$/i.test(file.name) || !CHAT_EXTENSIONS.includes(extensionOf(file.name));
    if (!ext || !generic) return file;
    const name = `print-${stamp}${i > 0 ? `-${i + 1}` : ''}.${ext}`;
    return new File([file], name, { type: file.type, lastModified: now.getTime() });
  });
}

/** Why a picked file cannot go with the question (null: it can). */
export function attachmentProblem(file: Pick<File, 'name' | 'size'>): string | null {
  const ext = extensionOf(file.name);
  if (!CHAT_EXTENSIONS.includes(ext)) return `${file.name}: envie foto (PNG/JPG), PDF ou planilha (XLSX/XLSM).`;
  if (file.size === 0) return `${file.name}: o arquivo está vazio.`;
  if (isImage(file.name) && file.size > CHAT_MAX_IMAGE_BYTES) return `${file.name}: foto acima de 7,5 MB. Mande um print menor.`;
  if (file.size > CHAT_MAX_BYTES) return `${file.name}: acima de 25 MB.`;
  return null;
}

/** What the failed bubble says, per error code of the question. */
export function failureText(code: string | null): string {
  switch (code) {
    case 'TIMEOUT':
      return 'Demorei demais para responder.';
    case 'FILE_UNREADABLE':
      return 'Não consegui ler um dos anexos (foto muito grande ou arquivo corrompido). Mande outro arquivo.';
    case 'PREMISES_TOO_LARGE':
      return 'As premissas deste projeto são grandes demais para o chat. Avise a equipe Rollup.';
    case 'TOO_LARGE':
      return 'Premissas e anexos juntos passaram do tamanho que consigo ler. Mande menos anexos ou só o trecho do documento.';
    case 'NO_PREMISES':
      return 'Este projeto ficou sem premissas. Avise a equipe Rollup.';
    default:
      return 'Não consegui responder agora.';
  }
}

/** A failure that asking again could fix (an attachment or premises problem would fail again). */
export function canRetry(code: string | null) {
  return !['FILE_UNREADABLE', 'PREMISES_TOO_LARGE', 'TOO_LARGE', 'NO_PREMISES'].includes(code ?? '');
}

export function isPending(m: ChatMessage) {
  return m.role === 'USER' && (m.status === 'QUEUED' || m.status === 'PROCESSING');
}

/** "15:42" today, "ontem 15:42", else "09/12 15:42". */
export function bubbleTime(iso: string, now = new Date()) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const day = (x: Date) => x.toLocaleDateString('pt-BR');
  if (day(d) === day(now)) return time;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (day(d) === day(yesterday)) return `ontem ${time}`;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${time}`;
}

export function fileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

/** Day chip between the messages: "Hoje", "Ontem" or the date (the year only when not this one). */
export function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso);
  const key = (x: Date) => x.toLocaleDateString('pt-BR');
  if (key(d) === key(now)) return 'Hoje';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (key(d) === key(yesterday)) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
