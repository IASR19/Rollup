import { describe, expect, it } from 'vitest';

import { parseInline, parseMarkdown } from './parse-markdown';

describe('parseInline', () => {
  it('bold, italic and code; the rest is text', () => {
    expect(parseInline('Use **32 A** e *confira* o `BBU-1`.')).toEqual([
      { kind: 'text', text: 'Use ' },
      { kind: 'bold', text: '32 A' },
      { kind: 'text', text: ' e ' },
      { kind: 'italic', text: 'confira' },
      { kind: 'text', text: ' o ' },
      { kind: 'code', text: 'BBU-1' },
      { kind: 'text', text: '.' },
    ]);
  });

  it('HTML stays plain text (never markup)', () => {
    expect(parseInline('<img src=x onerror=alert(1)>')).toEqual([{ kind: 'text', text: '<img src=x onerror=alert(1)>' }]);
  });

  it('a lone asterisk is not italic', () => {
    expect(parseInline('2 * 3 = 6')).toEqual([{ kind: 'text', text: '2 * 3 = 6' }]);
  });
});

describe('parseMarkdown', () => {
  it('paragraphs split by blank lines keep their line breaks', () => {
    expect(parseMarkdown('Linha 1\nLinha 2\n\nOutro')).toEqual([
      { kind: 'paragraph', lines: [[{ kind: 'text', text: 'Linha 1' }], [{ kind: 'text', text: 'Linha 2' }]] },
      { kind: 'paragraph', lines: [[{ kind: 'text', text: 'Outro' }]] },
    ]);
  });

  it('bullet and numbered lists, right after a paragraph', () => {
    const blocks = parseMarkdown('Faça assim:\n- um\n* dois\n1. primeiro\n2) segundo');
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'list', 'list']);
    expect(blocks[1]).toMatchObject({ ordered: false, items: [[{ text: 'um' }], [{ text: 'dois' }]] });
    expect(blocks[2]).toMatchObject({ ordered: true, items: [[{ text: 'primeiro' }], [{ text: 'segundo' }]] });
  });

  it('a heading becomes a short bold line', () => {
    expect(parseMarkdown('## Disjuntor\ntexto')).toEqual([
      { kind: 'heading', content: [{ kind: 'text', text: 'Disjuntor' }] },
      { kind: 'paragraph', lines: [[{ kind: 'text', text: 'texto' }]] },
    ]);
  });

  it('Windows line breaks', () => {
    expect(parseMarkdown('a\r\n\r\nb')).toHaveLength(2);
  });
});
