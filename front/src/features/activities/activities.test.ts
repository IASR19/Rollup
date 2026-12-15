import { describe, expect, it } from 'vitest';

import { actionForMove, formatBytes, movePath, targetState } from './types';
import { missingParts, resumeKey } from './upload';

describe('Kanban moves', () => {
  it('maps a drag to the pipeline action', () => {
    expect(actionForMove('TODO', 'IN_PROGRESS')).toBe('START');
    expect(actionForMove('IN_PROGRESS', 'DELIVERED')).toBe('DELIVER');
    expect(actionForMove('DELIVERED', 'APPROVED')).toBe('APPROVE');
    expect(actionForMove('IN_REVIEW', 'IN_PROGRESS')).toBe('REJECT');
    expect(actionForMove('SENT_TO_CLIENT', 'IN_PROGRESS')).toBe('CLIENT_RETURN');
    expect(actionForMove('TODO', 'APPROVED')).toBeNull();
    expect(actionForMove('BLOCKED', 'TODO')).toBeNull();
  });

  it('admin move: the steps recorded between two columns (same as the API)', () => {
    expect(movePath('BLOCKED', 'TODO')).toEqual([]);
    expect(movePath('TODO', 'APPROVED')).toEqual(['START', 'DELIVER', 'APPROVE']);
    expect(movePath('DELIVERED', 'IN_REVIEW')).toEqual(['START_REVIEW']);
    expect(movePath('APPROVED', 'IN_PROGRESS')).toBeNull();
    expect(movePath('TODO', 'TODO')).toBeNull();
    expect(movePath('TODO', 'ON_HOLD')).toEqual([]);
    expect(movePath('ON_HOLD', 'TODO')).toEqual([]);
    expect(movePath('ON_HOLD', 'DELIVERED')).toEqual(['START', 'DELIVER']);
    expect(movePath('BLOCKED', 'ON_HOLD')).toBeNull();
  });

  it('knows where each action lands', () => {
    expect(targetState('SEND_TO_CLIENT')).toBe('SENT_TO_CLIENT');
    expect(targetState('CLIENT_RETURN')).toBe('IN_PROGRESS');
  });
});

describe('resumable upload', () => {
  const MB = 1024 * 1024;

  it('lists only the parts still missing (wrong-size parts are sent again)', () => {
    const size = 40 * MB; // 16 + 16 + 8
    expect(missingParts(3, 16 * MB, size, [])).toEqual([1, 2, 3]);
    expect(
      missingParts(3, 16 * MB, size, [
        { partNumber: 1, etag: '"a"', size: 16 * MB },
        { partNumber: 3, etag: '"c"', size: 8 * MB },
      ]),
    ).toEqual([2]);
    expect(missingParts(3, 16 * MB, size, [{ partNumber: 2, etag: '"b"', size: 3 * MB }])).toEqual([1, 2, 3]);
  });

  it('identifies the same file to the same target across reloads', () => {
    const file = { name: 'a.pdf', size: 10, lastModified: 1 };
    const a = resumeKey({ purpose: 'SUBMISSION', activityId: 'x' }, file);
    expect(a).toBe(resumeKey({ purpose: 'SUBMISSION', activityId: 'x' }, { ...file }));
    expect(a).not.toBe(resumeKey({ purpose: 'SUBMISSION', activityId: 'y' }, file));
    expect(a).not.toBe(resumeKey({ purpose: 'SUBMISSION', activityId: 'x' }, { ...file, lastModified: 2 }));
  });

  it('formats sizes in pt-BR', () => {
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(1536)).toBe('1,5 KB');
    expect(formatBytes(2 * 1024 ** 3)).toBe('2 GB');
  });
});
