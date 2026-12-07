/**
 * Suggests the file-name code for a document name typed by the admin: the initials when it has two
 * or more words (numbers kept whole), otherwise the word itself. Accents are dropped; at most 20.
 */
export function suggestDocumentCode(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  const code = words.length > 1 ? words.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('') : (words[0] ?? '');
  return code.slice(0, 20);
}
