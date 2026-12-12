import { describe, expect, it } from 'vitest';

import { attachmentProblem, bubbleTime, canRetry, dayLabel, failureText, fileSize, pastedFiles } from './format';

describe('pastedFiles', () => {
  const now = new Date(2026, 11, 12, 17, 4, 12);
  it('names a clipboard print with the date, numbering the extra ones', () => {
    const out = pastedFiles([new File(['a'], 'image.png', { type: 'image/png' }), new File(['b'], 'blob', { type: 'image/jpeg' })], now);
    expect(out.map((f) => f.name)).toEqual(['print-20261212-170412.png', 'print-20261212-170412-2.jpg']);
    expect(out[0].type).toBe('image/png');
    expect(out[0].size).toBe(1);
  });

  it('keeps the name of a file copied from the explorer, and leaves other types to the check', () => {
    const photo = new File(['a'], 'quadro.jpg', { type: 'image/jpeg' });
    const sheet = new File(['a'], 'medicoes.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const webp = new File(['a'], 'image.webp', { type: 'image/webp' });
    expect(pastedFiles([photo, sheet, webp], now)).toEqual([photo, sheet, webp]);
  });
});

describe('attachmentProblem', () => {
  it('accepts prints, PDFs and spreadsheets', () => {
    for (const name of ['a.png', 'b.JPG', 'c.jpeg', 'd.pdf', 'e.xlsx', 'f.xlsm']) expect(attachmentProblem({ name, size: 1000 })).toBeNull();
  });

  it('refuses other types, empty files, big photos and anything above 25 MB', () => {
    expect(attachmentProblem({ name: 'a.webp', size: 10 })).toMatch(/PNG\/JPG/);
    expect(attachmentProblem({ name: 'a.pdf', size: 0 })).toMatch(/vazio/);
    expect(attachmentProblem({ name: 'a.jpg', size: 8_000_000 })).toMatch(/7,5 MB/);
    expect(attachmentProblem({ name: 'a.pdf', size: 8_000_000 })).toBeNull();
    expect(attachmentProblem({ name: 'a.pdf', size: 26 * 1024 * 1024 })).toMatch(/25 MB/);
  });
});

describe('failureText and canRetry', () => {
  it('a known code explains itself; an unknown one is generic', () => {
    expect(failureText('PREMISES_TOO_LARGE')).toMatch(/grandes demais/);
    expect(failureText('AI_ERROR')).toBe('Não consegui responder agora.');
    expect(failureText(null)).toBe('Não consegui responder agora.');
  });

  it('only failures that asking again could fix offer the retry', () => {
    expect(canRetry('AI_ERROR')).toBe(true);
    expect(canRetry('TIMEOUT')).toBe(true);
    expect(canRetry('FILE_UNREADABLE')).toBe(false);
    expect(canRetry('PREMISES_TOO_LARGE')).toBe(false);
  });
});

describe('bubbleTime and fileSize', () => {
  const now = new Date(2026, 11, 9, 16, 0);
  it('time today, "ontem" yesterday, date before', () => {
    expect(bubbleTime(new Date(2026, 11, 9, 15, 42).toISOString(), now)).toBe('15:42');
    expect(bubbleTime(new Date(2026, 11, 8, 9, 5).toISOString(), now)).toBe('ontem 09:05');
    expect(bubbleTime(new Date(2026, 11, 1, 9, 5).toISOString(), now)).toBe('01/12 09:05');
  });

  it('KB below a megabyte, MB with a comma above', () => {
    expect(fileSize(300)).toBe('1 KB');
    expect(fileSize(2.5 * 1024 * 1024)).toBe('2,5 MB');
  });
});

describe('dayLabel', () => {
  const now = new Date(2026, 11, 9, 16, 0);
  it('Hoje, Ontem, the date; the year only for another year', () => {
    expect(dayLabel(new Date(2026, 11, 9, 8).toISOString(), now)).toBe('Hoje');
    expect(dayLabel(new Date(2026, 11, 8, 23).toISOString(), now)).toBe('Ontem');
    expect(dayLabel(new Date(2026, 10, 3, 10).toISOString(), now)).toBe('03 de novembro');
    expect(dayLabel(new Date(2025, 10, 3, 10).toISOString(), now)).toBe('03 de novembro de 2025');
  });
});
