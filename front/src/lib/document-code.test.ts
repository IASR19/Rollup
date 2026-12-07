import { describe, expect, it } from 'vitest';

import { suggestDocumentCode } from './document-code';

describe('suggestDocumentCode', () => {
  it('uses the initials of a name with several words, without accents', () => {
    expect(suggestDocumentCode('Relatório Fotográfico')).toBe('RF');
    expect(suggestDocumentCode('Laudo de vistoria 2')).toBe('LDV2');
  });

  it('keeps a single word whole, up to 20 characters', () => {
    expect(suggestDocumentCode('as-built')).toBe('AB');
    expect(suggestDocumentCode('Levantamento')).toBe('LEVANTAMENTO');
    expect(suggestDocumentCode('x'.repeat(30))).toHaveLength(20);
  });

  it('returns an empty code for a name without letters or numbers', () => {
    expect(suggestDocumentCode('  — ')).toBe('');
  });
});
