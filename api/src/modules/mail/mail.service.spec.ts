import { ConfigService } from '@nestjs/config';

import { MailService, newWaitBudget } from './mail.service';

const env: Record<string, string> = { MAIL_DRIVER: 'resend', RESEND_API_KEY: 'k' };
const reply = (status: number, retryAfter = '0.01') =>
  new Response('{}', { status, headers: status === 429 ? { 'retry-after': retryAfter } : {} });

describe('MailService', () => {
  const service = new MailService({ get: (k: string) => env[k] } as unknown as ConfigService);
  const message = { to: 'a@e2e.test', subject: 's', text: 't' };
  const fetchMock = jest.spyOn(global, 'fetch');
  beforeEach(() => fetchMock.mockReset());
  afterAll(() => fetchMock.mockRestore());

  it('tries again when the provider refuses for rate limit', async () => {
    fetchMock.mockResolvedValueOnce(reply(429)).mockResolvedValueOnce(reply(200));
    expect(await service.send(message)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up after four refusals, and at once on any other error', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(reply(429)));
    expect(await service.send(message)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    fetchMock.mockReset();
    fetchMock.mockImplementation(() => Promise.resolve(reply(500)));
    expect(await service.send(message)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never waits for a spent quota', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(reply(429, '3600')));
    expect(await service.send(message)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a batch shares the time for waiting: once spent, no message waits', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(reply(429, '0.05')));
    const budget = { ...newWaitBudget(), ms: 100 };
    for (let i = 0; i < 3; i++) expect(await service.send(message, budget)).toBe(false);
    // First message: 1 + 2 retries (100 ms). The others: one attempt each.
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
