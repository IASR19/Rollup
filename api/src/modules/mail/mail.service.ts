import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface MailMessage {
  to: string;
  subject: string;
  /** Plain-text body. HTML is generated from it (escaped) to keep templates simple and safe. */
  text: string;
}

export type MailDriver = 'log' | 'resend';

/** Resend limits requests per second: a refused (429) message was not sent, so it is tried again. */
const MAX_ATTEMPTS = 4;
/** A longer wait means a spent quota, not a burst: trying again would only hold the request. */
const MAX_WAIT_MS = 2_000;

/** Time left for waiting between attempts, shared by the messages of one batch. */
export interface MailWaitBudget {
  ms: number;
}

/** The API function ends at 30 s, sending included: waiting never takes more than this. */
export const newWaitBudget = (): MailWaitBudget => ({ ms: 5_000 });

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Outgoing e-mail. Drivers:
 *  - log (default): nothing is sent; only the recipient and subject are logged (never links/tokens).
 *  - resend: Resend HTTP API (RESEND_API_KEY + MAIL_FROM from a verified domain).
 * A message over the provider's rate limit waits and is tried again.
 * Sending never throws: callers get `false` and keep working (in-app notifications still exist).
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly driver: MailDriver;
  private readonly apiKey?: string;
  private readonly from: string;

  constructor(config: ConfigService) {
    this.driver = config.get<string>('MAIL_DRIVER') === 'resend' ? 'resend' : 'log';
    this.apiKey = config.get<string>('RESEND_API_KEY') || undefined;
    this.from = config.get<string>('MAIL_FROM') || 'Rollup <nao-responda@rollup.local>';
  }

  get enabled(): boolean {
    return this.driver === 'resend' && Boolean(this.apiKey);
  }

  async send(message: MailMessage, budget = newWaitBudget()): Promise<boolean> {
    if (!this.enabled) {
      if (process.env.NODE_ENV !== 'test')
        this.logger.log(`[mail:log] to=${message.to} subject="${message.subject}"`);
      return false;
    }
    try {
      const html = `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#102A43">${escapeHtml(
        message.text,
      ).replace(/\n/g, '<br>')}</div>`;
      const post = () =>
        fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: this.from,
            to: [message.to],
            subject: message.subject,
            text: message.text,
            html,
          }),
          signal: AbortSignal.timeout(8_000),
        });
      let res = await post();
      for (let attempt = 1; res.status === 429 && attempt < MAX_ATTEMPTS; attempt++) {
        const wait = (Number(res.headers.get('retry-after')) || 1) * 1000;
        if (wait > MAX_WAIT_MS || wait > budget.ms) break;
        budget.ms -= wait;
        await new Promise((r) => setTimeout(r, wait));
        res = await post();
      }
      if (!res.ok) {
        this.logger.warn(`Resend refused e-mail (${res.status}) subject="${message.subject}"`);
        return false;
      }
      return true;
    } catch (error) {
      this.logger.warn(`E-mail not sent: ${(error as Error).message}`);
      return false;
    }
  }
}
