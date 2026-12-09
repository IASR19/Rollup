import Anthropic from '@anthropic-ai/sdk';

import { AiReviewError } from './ai-client';
import { chatFailureCode } from './chat.processor';
import { FileUnreadableError } from './report-converter';

const apiError = (status: number, message: string) =>
  Anthropic.APIError.generate(status, { error: { message } }, message, new Headers());

describe('chatFailureCode', () => {
  it('a request too large blames the premises only when no file went with it', () => {
    const tooLong = apiError(400, 'prompt is too long: 250000 tokens > 200000 maximum');
    expect(chatFailureCode(tooLong, false)).toBe('PREMISES_TOO_LARGE');
    expect(chatFailureCode(tooLong, true)).toBe('TOO_LARGE');
    expect(chatFailureCode(apiError(413, 'request too large'), false)).toBe('PREMISES_TOO_LARGE');
  });

  it('other AI errors, unreadable files and the rest', () => {
    expect(chatFailureCode(apiError(400, 'invalid file id'), false)).toBe('AI_ERROR');
    expect(chatFailureCode(apiError(529, 'overloaded'), false)).toBe('AI_ERROR');
    expect(chatFailureCode(new AiReviewError('TIMEOUT', 'x'), false)).toBe('AI_ERROR');
    expect(chatFailureCode(new FileUnreadableError('x'), true)).toBe('FILE_UNREADABLE');
    expect(chatFailureCode(new Error('db'), false)).toBe('INTERNAL');
  });
});
