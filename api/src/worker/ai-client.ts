import Anthropic, { toFile } from '@anthropic-ai/sdk';
import type {
  BetaContentBlockParam,
  BetaMessage,
  BetaUsage,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { Logger } from '@nestjs/common';

import { type TokenUsage, type UsagePart } from '../modules/ai-admin/ai-admin.rules';
import { buildChatMessages, CHAT_SYSTEM_PROMPT, type ChatRequestInput } from './chat-prompt';
import {
  AiReviewError,
  FINDINGS_JSON_SCHEMA,
  type ParsedReview,
  parseFindings,
} from './findings-schema';
import { buildSystemPrompt, reviewInstruction } from './review-prompt';

export { AiReviewError } from './findings-schema';

export interface ReviewAttachment {
  name: string;
  kind: 'pdf' | 'image';
  mediaType: string;
  data: Buffer;
  /** Earlier step of the site it comes from; absent for the task's own input package. */
  step?: string;
}

export interface ReviewInput {
  /** Pipeline document name ("Pré-Solução", "PPI"). */
  deliverableName: string;
  /** `name` = original name of the stored file analysed. */
  document: { name: string; pdf: Buffer };
  premises: { name: string; pdf: Buffer }[];
  attachments: ReviewAttachment[];
  scopeSheet: string;
  /** Model id of this request (chosen by the admin). */
  model: string;
  /** Description of the document type, put in the system prompt. */
  documentDescription: string;
  /** Names of the topics already in use, offered for reuse. */
  topics: string[];
}

export interface ReviewResult {
  parsed: ParsedReview;
  model: string;
  usage: TokenUsage;
  /** `usage` per attempt with its model; empty when the response has no per-attempt usage. */
  parts: UsagePart[];
}

export interface ChatInput extends ChatRequestInput {
  model: string;
}

export interface ChatResult {
  text: string;
  model: string;
  usage: TokenUsage;
  parts: UsagePart[];
}

export interface UploadedFile {
  id: string;
  expiresAt: Date;
}

export interface AiClient {
  review(input: ReviewInput): Promise<ReviewResult>;
  /** One Rollup Bot answer; the files are already uploaded (`uploadFile`). */
  chat(input: ChatInput): Promise<ChatResult>;
  /** Files API upload that expires by itself after `ttlSeconds`. */
  uploadFile(
    name: string,
    data: Buffer,
    mediaType: string,
    ttlSeconds: number,
  ): Promise<UploadedFile>;
  /** Best effort: never throws (a file not deleted still expires). */
  deleteFile(id: string): Promise<void>;
}

/** The request (all the files and the text together) is larger than the model accepts. */
export function isTooLarge(err: unknown): boolean {
  if (!(err instanceof Anthropic.APIError)) return false;
  if (err.status === 413) return true;
  return (
    err.status === 400 && /prompt is too long|too many pages|maximum.*pages/i.test(err.message)
  );
}

export const REVIEW_MAX_TOKENS = 64000;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** Safety net only: files are deleted in `finally`; if that fails they still expire. */
const FILE_TTL_SECONDS = 6 * 60 * 60;
/**
 * Deadline of a whole review (uploads + generation): with the ≤ 5-min conversion it stays below the
 * worker's 25-minute lease (`AI_REVIEW_LEASE_MINUTES`), so a row is never re-claimed while its call
 * is still running (that would pay for two calls). The SDK's own timeout only covers each attempt
 * until the response headers arrive, not the streamed body.
 */
export const REVIEW_DEADLINE_MS = 17 * 60 * 1000;
export const CHAT_MAX_TOKENS = 8000;
/**
 * Deadline of one chat answer (the call only; the uploads have their own timeout): it leaves room
 * for the uploads and the writes inside the 3 minutes a question may wait (`CHAT_TIMEOUT_MINUTES`).
 */
export const CHAT_DEADLINE_MS = 150 * 1000;
const UPLOAD_TIMEOUT_MS = 60_000;
/** One SDK retry per call (429/5xx/connection); the worker itself retries the review 3 times. */
const REQUEST_OPTIONS = { maxRetries: 1 } as const;
const DELETE_OPTIONS = { maxRetries: 1, timeout: 30_000 } as const;

/** The parts of the SDK client the review uses (injected, so tests can stub it). */
export interface AnthropicLike {
  files: Pick<Anthropic['files'], 'upload' | 'delete'>;
  beta: { messages: Pick<Anthropic['beta']['messages'], 'stream'> };
}

/** Files API names: 1–255 chars, none of < > : " | ? * \ / or control characters. */
function uploadName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[<>:"|?*\\/\u0000-\u001f]/g, '_').trim();
  return (clean || 'arquivo').slice(-200);
}

interface UsageRow {
  model?: string | null;
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** The attempts of the call (a declined one included), each billed at its own model's price. */
function attempts(usage: BetaUsage): UsageRow[] {
  return (usage.iterations ?? []).filter(
    (it) => it.type === 'message' || it.type === 'fallback_message',
  );
}

function countsOf(rows: UsageRow[]): TokenUsage {
  const sum = (pick: (r: UsageRow) => number | null | undefined) =>
    rows.reduce((n, r) => n + (pick(r) ?? 0), 0);
  return {
    inputTokens: sum((r) => r.input_tokens),
    cacheWriteTokens: sum((r) => r.cache_creation_input_tokens),
    cacheReadTokens: sum((r) => r.cache_read_input_tokens),
    outputTokens: sum((r) => r.output_tokens),
  };
}

/** All attempts of the call, else the top-level usage; four counts. */
function tokens(usage: BetaUsage): TokenUsage {
  const rows = attempts(usage);
  return countsOf(rows.length ? rows : [usage]);
}

/** One part per attempt; an attempt without a model ran on the requested one. */
function usageParts(usage: BetaUsage, requested: string): UsagePart[] {
  return attempts(usage).map((r) => ({ model: r.model || requested, usage: countsOf([r]) }));
}

/**
 * The JSON answer. After a fallback mid-answer the fallback model continues the declined model's
 * text, so the text blocks are joined; if that does not parse, the last block alone is tried.
 */
function answerJson(message: BetaMessage): unknown {
  const texts = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : []));
  for (const candidate of [texts.join(''), texts[texts.length - 1]]) {
    if (candidate === undefined) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      /* try the next candidate */
    }
  }
  throw new AiReviewError('INVALID_OUTPUT', 'Model output is not valid JSON');
}

/**
 * Claude review: uploads the PDFs/images (Files API), asks with the fixed system prompt and the
 * findings JSON Schema (structured outputs), streams to `finalMessage()`, and deletes every
 * uploaded file in `finally`. Refusal / max_tokens / unusable output / deadline → `AiReviewError`;
 * API and network failures propagate as the SDK's typed errors. Logs ids, status and tokens only.
 */
export class AnthropicAiClient implements AiClient {
  private readonly logger = new Logger(AnthropicAiClient.name);

  constructor(
    private readonly client: AnthropicLike,
    private readonly deadlineMs = REVIEW_DEADLINE_MS,
    private readonly chatDeadlineMs = CHAT_DEADLINE_MS,
  ) {}

  /**
   * Runs the review under one overall deadline: when it passes, every request in flight is aborted
   * (the signal goes to the uploads and the stream) and the review fails with a retryable
   * `AiReviewError('TIMEOUT')`. The race guarantees the deadline even if a request ignored the
   * signal; the uploaded files are still deleted when the aborted run settles.
   */
  async review(input: ReviewInput): Promise<ReviewResult> {
    const controller = new AbortController();
    const timedOut = () => new AiReviewError('TIMEOUT', `AI review exceeded ${this.deadlineMs} ms`);
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(timedOut());
      }, this.deadlineMs);
    });
    const run = this.run(input, controller.signal).catch((err: unknown) => {
      // The material of the earlier steps is only reference: without it rather than no review.
      const own = input.attachments.filter((a) => !a.step);
      if (!isTooLarge(err) || own.length === input.attachments.length) throw err;
      this.logger.warn('AI review request too large: asking again without the earlier steps');
      return this.run({ ...input, attachments: own }, controller.signal);
    });
    try {
      return await Promise.race([run, deadline]);
    } catch (err) {
      if (controller.signal.aborted) throw timedOut();
      throw err;
    } finally {
      clearTimeout(timer);
      run.catch(() => undefined); // settled later when the deadline won the race
    }
  }

  async uploadFile(
    name: string,
    data: Buffer,
    mediaType: string,
    ttlSeconds: number,
  ): Promise<UploadedFile> {
    const fileName =
      mediaType === 'application/pdf' && !/\.pdf$/i.test(name) ? `${name}.pdf` : name;
    const file = await this.client.files.upload(
      {
        file: await toFile(data, uploadName(fileName), { type: mediaType }),
        expires_in_seconds: ttlSeconds,
      },
      { ...REQUEST_OPTIONS, timeout: UPLOAD_TIMEOUT_MS },
    );
    return { id: file.id, expiresAt: new Date(Date.now() + ttlSeconds * 1000) };
  }

  async deleteFile(id: string): Promise<void> {
    try {
      await this.client.files.delete(id, {}, DELETE_OPTIONS);
    } catch {
      this.logger.warn('chat: an uploaded file was not deleted (it expires)');
    }
  }

  /**
   * One Rollup Bot answer: plain text, adaptive thinking, the premises cached. Streams to
   * `finalMessage()` under `CHAT_DEADLINE_MS` (aborted → `AiReviewError('TIMEOUT')`). Refusal and
   * max_tokens → `AiReviewError` with the usage; API errors propagate as the SDK's typed errors.
   */
  async chat(input: ChatInput): Promise<ChatResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.chatDeadlineMs);
    try {
      const stream = this.client.beta.messages.stream(
        {
          model: input.model,
          max_tokens: CHAT_MAX_TOKENS,
          betas: [FALLBACK_BETA],
          fallbacks: 'default',
          thinking: { type: 'adaptive' },
          output_config: { effort: 'medium' },
          system: CHAT_SYSTEM_PROMPT,
          messages: buildChatMessages(input),
        },
        { ...REQUEST_OPTIONS, signal: controller.signal },
      );
      const message = await stream.finalMessage();
      const usage = tokens(message.usage);
      const parts = usageParts(message.usage, input.model);
      this.logger.log(
        `chat response ${message.id}: model=${message.model} stop=${message.stop_reason} ` +
          `in=${usage.inputTokens} cw=${usage.cacheWriteTokens} cr=${usage.cacheReadTokens} ` +
          `out=${usage.outputTokens}`,
      );
      if (message.stop_reason === 'refusal')
        throw new AiReviewError('REFUSAL', 'Model declined', usage, message.model, parts);
      if (message.stop_reason === 'max_tokens')
        throw new AiReviewError('MAX_TOKENS', 'Answer hit max_tokens', usage, message.model, parts);
      // After a fallback mid-answer the fallback model continues the declined model's text.
      const text = message.content
        .flatMap((b) => (b.type === 'text' ? [b.text] : []))
        .join('')
        .trim();
      if (message.stop_reason !== 'end_turn' || !text)
        throw new AiReviewError(
          'STOP_REASON',
          `Unexpected stop reason: ${message.stop_reason}`,
          usage,
          message.model,
          parts,
        );
      return { text, model: message.model, usage, parts };
    } catch (err) {
      if (controller.signal.aborted)
        throw new AiReviewError('TIMEOUT', `Chat answer exceeded ${this.chatDeadlineMs} ms`);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  private async run(input: ReviewInput, signal: AbortSignal): Promise<ReviewResult> {
    const uploaded: string[] = [];
    const upload = async (name: string, data: Buffer, type: string): Promise<string> => {
      // The Pré-Solução arrives as "x.xlsm" but its bytes are the converted PDF.
      const fileName = type === 'application/pdf' && !/\.pdf$/i.test(name) ? `${name}.pdf` : name;
      const file = await this.client.files.upload(
        {
          file: await toFile(data, uploadName(fileName), { type }),
          expires_in_seconds: FILE_TTL_SECONDS,
        },
        { ...REQUEST_OPTIONS, signal },
      );
      uploaded.push(file.id);
      return file.id;
    };

    try {
      const content: BetaContentBlockParam[] = [];
      const own = input.attachments.filter((a) => !a.step);
      const previous = input.attachments.filter((a) => a.step);
      const attach = async (a: ReviewAttachment, title: string) => {
        const id = await upload(a.name, a.data, a.mediaType);
        if (a.kind === 'pdf') {
          content.push({ type: 'document', source: { type: 'file', file_id: id }, title });
        } else {
          content.push({ type: 'text', text: `Imagem: ${title}` });
          content.push({ type: 'image', source: { type: 'file', file_id: id } });
        }
      };

      content.push({
        type: 'text',
        text: `Premissas do projeto (${input.premises.length} arquivo(s)):`,
      });
      for (const p of input.premises) {
        const id = await upload(p.name, p.pdf, 'application/pdf');
        content.push({ type: 'document', source: { type: 'file', file_id: id }, title: p.name });
      }

      content.push({
        type: 'text',
        text: own.length
          ? `Anexos de entrada do site (${own.length} arquivo(s)):`
          : 'Anexos de entrada do site: nenhum PDF ou imagem no pacote.',
      });
      for (const a of own) await attach(a, a.name);
      if (previous.length) {
        content.push({
          type: 'text',
          text: `Material das etapas anteriores do site, só como referência (${previous.length} arquivo(s)):`,
        });
        for (const a of previous) await attach(a, `${a.step} - ${a.name}`);
      }

      content.push({
        type: 'text',
        text: `Ficha do site:\n<ficha_do_site>\n${input.scopeSheet}\n</ficha_do_site>`,
      });

      const docId = await upload(input.document.name, input.document.pdf, 'application/pdf');
      content.push({ type: 'text', text: `Documento do executor (${input.deliverableName}):` });
      content.push({
        type: 'document',
        source: { type: 'file', file_id: docId },
        title: input.document.name,
      });

      content.push({
        type: 'text',
        text: input.topics.length
          ? `Temas já usados:\n<temas>\n${input.topics.map((t) => `- ${t}`).join('\n')}\n</temas>`
          : 'Temas já usados: nenhum ainda.',
      });

      content.push({
        type: 'text',
        text: reviewInstruction(input.deliverableName, input.document.name),
      });

      this.logger.log(`AI review request: ${uploaded.length} file(s) uploaded`);
      const stream = this.client.beta.messages.stream(
        {
          model: input.model,
          max_tokens: REVIEW_MAX_TOKENS,
          betas: [FALLBACK_BETA],
          fallbacks: 'default',
          thinking: { type: 'adaptive' },
          output_config: {
            effort: 'high',
            format: { type: 'json_schema', schema: FINDINGS_JSON_SCHEMA },
          },
          system: buildSystemPrompt(input.documentDescription),
          messages: [{ role: 'user', content }],
        },
        { ...REQUEST_OPTIONS, signal },
      );
      const message = await stream.finalMessage();
      const usage = tokens(message.usage);
      const parts = usageParts(message.usage, input.model);
      this.logger.log(
        `AI review response ${message.id}: model=${message.model} stop=${message.stop_reason} ` +
          `in=${usage.inputTokens} cw=${usage.cacheWriteTokens} cr=${usage.cacheReadTokens} ` +
          `out=${usage.outputTokens}`,
      );

      if (message.stop_reason === 'refusal') {
        const category = message.stop_details?.category ?? 'none';
        throw new AiReviewError(
          'REFUSAL',
          `Model declined the review (category: ${category})`,
          usage,
          message.model,
          parts,
        );
      }
      if (message.stop_reason === 'max_tokens') {
        throw new AiReviewError(
          'MAX_TOKENS',
          'Model output hit max_tokens',
          usage,
          message.model,
          parts,
        );
      }
      if (message.stop_reason !== 'end_turn') {
        throw new AiReviewError(
          'STOP_REASON',
          `Unexpected stop reason: ${message.stop_reason}`,
          usage,
          message.model,
          parts,
        );
      }

      let parsed: ParsedReview;
      try {
        parsed = parseFindings(answerJson(message));
      } catch (err) {
        if (err instanceof AiReviewError)
          throw new AiReviewError(err.reason, err.message, usage, message.model, parts);
        throw err;
      }
      return { parsed, model: message.model, usage, parts };
    } finally {
      // Not tied to the deadline's signal: the files must go even after a timeout.
      const results = await Promise.allSettled(
        uploaded.map((id) => this.client.files.delete(id, {}, DELETE_OPTIONS)),
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      if (failed)
        this.logger.warn(`AI review: ${failed} uploaded file(s) not deleted (they expire)`);
    }
  }
}

/**
 * Local/tests double (spec §9): no suggestions when the document name has `SEM_SUGESTOES`, else two
 * fixed ones (one in the task scope section), with fixed topics and zero usage. `failures` makes the next N calls throw
 * `AiReviewError`, to exercise the worker's retries.
 */
export class FakeAiClient implements AiClient {
  /** Ids handed out by `uploadFile` and the ones deleted since (tests read them). */
  readonly uploaded: string[] = [];
  readonly deleted: string[] = [];
  /** Every chat request received (tests read them). */
  readonly chats: ChatInput[] = [];

  constructor(public failures = 0) {}

  uploadFile(
    _name: string,
    _data: Buffer,
    _type: string,
    ttlSeconds: number,
  ): Promise<UploadedFile> {
    const id = `fake-file-${this.uploaded.length + 1}`;
    this.uploaded.push(id);
    return Promise.resolve({ id, expiresAt: new Date(Date.now() + ttlSeconds * 1000) });
  }

  deleteFile(id: string): Promise<void> {
    this.deleted.push(id);
    return Promise.resolve();
  }

  /** A fixed answer citing the first premise; a question with `FALHAR_CHAT` fails (paid). */
  chat(input: ChatInput): Promise<ChatResult> {
    this.chats.push(input);
    const usage = { inputTokens: 1200, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 80 };
    const question = input.turns[input.turns.length - 1]?.text ?? '';
    if (question.toUpperCase().includes('FALHAR_CHAT'))
      return Promise.reject(
        new AiReviewError('STOP_REASON', 'Simulated chat failure', usage, input.model, []),
      );
    const premise = input.premises[0]?.name ?? 'premissas';
    const files = input.attachments.length
      ? ` Recebi ${input.attachments.length === 1 ? '1 anexo' : `${input.attachments.length} anexos`}.`
      : '';
    return Promise.resolve({
      text:
        `Pelas premissas do projeto, a **BBU** usa disjuntor de 25 ou 32 A (${premise}, seção 4).${files}\n\n` +
        '- Confira o modelo no pacote de entrada\n- Se não achar, fale com a equipe Rollup.',
      model: input.model,
      usage,
      parts: [],
    });
  }

  review(input: ReviewInput): Promise<ReviewResult> {
    if (this.failures > 0) {
      this.failures -= 1;
      return Promise.reject(new AiReviewError('INVALID_OUTPUT', 'Simulated AI failure'));
    }
    const none = input.document.name.toUpperCase().includes('SEM_SUGESTOES');
    const parsed = parseFindings({
      summary: none
        ? 'Nenhuma sugestão: o documento segue as premissas e o escopo da tarefa.'
        : 'Duas sugestões: uma divergência de escopo e uma premissa da BBU.',
      findings: none
        ? []
        : [
            {
              severity: 'IMPORTANT',
              section: 'Escopo da tarefa',
              topic: 'Tecnologia da capa diverge da tarefa',
              location: 'aba Capa, página 1',
              problem: 'A tarefa pede a instalação de N3500; a capa indica L2600.',
              premise: null,
              suggestion: 'Confirme com o escopo vigente e, se for o caso, corrija a capa.',
            },
            {
              severity: 'RECOMMENDED',
              section: '2. Solução BBU',
              topic: 'Bayface futuro sem legenda',
              location: 'aba DIAGRAMA DE RF E BBU, página 6',
              problem: 'O bayface futuro não tem a legenda de existente, a instalar e swap.',
              premise: 'Bayface atual e futuro, com legenda de existente, a instalar e swap.',
              suggestion: 'Incluir a legenda no bayface futuro.',
            },
          ],
    });
    return Promise.resolve({
      parsed,
      model: input.model,
      usage: { inputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 0 },
      parts: [],
    });
  }
}

/**
 * `AI_REVIEW_DRIVER`: `fake` → the fake; `anthropic` → Claude, and a missing `ANTHROPIC_API_KEY`
 * is an error (never a silent fake: each fake result would use up the executor's only review);
 * empty → Claude with a key, the fake without one (local development and tests).
 */
export function createAiClient(env: Record<string, string | undefined> = process.env): AiClient {
  const driver = env.AI_REVIEW_DRIVER?.trim() || '';
  const key = env.ANTHROPIC_API_KEY?.trim();
  if (driver === 'fake') return new FakeAiClient();
  if (driver !== '' && driver !== 'anthropic')
    throw new Error(`Unknown AI_REVIEW_DRIVER "${driver}" (use anthropic or fake)`);
  if (!key) {
    if (driver === 'anthropic')
      throw new Error('AI_REVIEW_DRIVER=anthropic needs ANTHROPIC_API_KEY (it is empty)');
    return new FakeAiClient();
  }
  return new AnthropicAiClient(new Anthropic({ apiKey: key }));
}
