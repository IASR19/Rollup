import Anthropic from '@anthropic-ai/sdk';

import { AiReviewError } from './ai-client';
import { isDeterministicAiError } from './ai-review.processor';
import { FileUnreadableError } from './report-converter';

const apiError = (status: number) =>
  Anthropic.APIError.generate(status, {}, `status ${status}`, new Headers());

describe('isDeterministicAiError', () => {
  it('a refusal and an output cut at max_tokens are not retried', () => {
    expect(isDeterministicAiError(new AiReviewError('REFUSAL', 'x'))).toBe(true);
    expect(isDeterministicAiError(new AiReviewError('MAX_TOKENS', 'x'))).toBe(true);
  });

  it('other AI review errors are retried', () => {
    for (const reason of ['STOP_REASON', 'INVALID_OUTPUT', 'TIMEOUT'] as const)
      expect(isDeterministicAiError(new AiReviewError(reason, 'x'))).toBe(false);
  });

  it('API 4xx are not retried, except 408, 409 and 429', () => {
    for (const status of [400, 401, 403, 404, 413, 422])
      expect(isDeterministicAiError(apiError(status))).toBe(true);
    for (const status of [408, 409, 429, 500, 502, 529])
      expect(isDeterministicAiError(apiError(status))).toBe(false);
  });

  it('connection and non-AI errors are retried', () => {
    expect(isDeterministicAiError(new Anthropic.APIConnectionError({ message: 'reset' }))).toBe(
      false,
    );
    expect(isDeterministicAiError(new Error('db'))).toBe(false);
    expect(isDeterministicAiError(new FileUnreadableError('x'))).toBe(false);
  });
});
