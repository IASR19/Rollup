/**
 * The small, safe subset of markdown the bot writes: paragraphs, bullet and numbered lists,
 * **bold**, *italic* and `code`. Parsed into plain data (never HTML), rendered by `Markdown.tsx`.
 */

export type Inline = { kind: 'text' | 'bold' | 'italic' | 'code'; text: string };

export type Block = { kind: 'paragraph'; lines: Inline[][] } | { kind: 'heading'; content: Inline[] } | { kind: 'list'; ordered: boolean; items: Inline[][] };

const INLINE = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;

export function parseInline(line: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of line.matchAll(INLINE)) {
    const token = match[0];
    const at = match.index ?? 0;
    if (at > last) out.push({ kind: 'text', text: line.slice(last, at) });
    if (token.startsWith('**') || token.startsWith('__')) out.push({ kind: 'bold', text: token.slice(2, -2) });
    else if (token.startsWith('`')) out.push({ kind: 'code', text: token.slice(1, -1) });
    else out.push({ kind: 'italic', text: token.slice(1, -1) });
    last = at + token.length;
  }
  if (last < line.length) out.push({ kind: 'text', text: line.slice(last) });
  return out;
}

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;

type ListBlock = Extract<Block, { kind: 'list' }>;

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  // The block being filled: a paragraph's lines, or a list.
  const open: { paragraph: Inline[][] | null; list: ListBlock | null } = { paragraph: null, list: null };

  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const heading = HEADING.exec(line);
    const item = BULLET.exec(line) ?? NUMBERED.exec(line);
    if (!line || heading) {
      open.paragraph = null;
      open.list = null;
      if (heading) blocks.push({ kind: 'heading', content: parseInline(heading[1]) });
      continue;
    }
    if (item) {
      const ordered = !BULLET.test(line);
      open.paragraph = null;
      if (!open.list || open.list.ordered !== ordered) {
        open.list = { kind: 'list', ordered, items: [] };
        blocks.push(open.list);
      }
      open.list.items.push(parseInline(item[1]));
      continue;
    }
    open.list = null;
    if (!open.paragraph) {
      open.paragraph = [];
      blocks.push({ kind: 'paragraph', lines: open.paragraph });
    }
    open.paragraph.push(parseInline(line));
  }
  return blocks;
}
