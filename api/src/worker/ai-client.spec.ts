import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';

import {
  AiReviewError,
  AnthropicAiClient,
  type AnthropicLike,
  createAiClient,
  FakeAiClient,
  REVIEW_DEADLINE_MS,
  REVIEW_MODEL,
  type ReviewInput,
} from './ai-client';
import { FINDINGS_JSON_SCHEMA } from './findings-schema';
import { REVIEW_SYSTEM_PROMPT, reviewInstruction } from './review-prompt';

const REVIEW = {
  summary: 'Uma divergência de escopo.',
  findings: [
    {
      severity: 'IMPORTANT',
      section: 'Escopo da tarefa',
      location: 'aba Capa, página 1',
      problem: 'A tarefa pede N3500; a capa diz L2600.',
      premise: null,
      suggestion: 'Confirme com o escopo vigente e ajuste a capa.',
    },
  ],
};

function input(over: Partial<ReviewInput> = {}): ReviewInput {
  return {
    deliverableName: 'Pré-Solução',
    document: { name: 'UTU_PRE-SOLUCAO_REV00.xlsm', pdf: Buffer.from('%PDF-doc') },
    premises: [
      { name: 'Premissas NE.pdf', pdf: Buffer.from('%PDF-p1') },
      { name: 'Guia Premissas NE.pdf', pdf: Buffer.from('%PDF-p2') },
    ],
    attachments: [
      { name: 'WL.pdf', kind: 'pdf', mediaType: 'application/pdf', data: Buffer.from('%PDF-wl') },
      { name: 'setor1.jpg', kind: 'image', mediaType: 'image/jpeg', data: Buffer.from('jpg') },
    ],
    scopeSheet: 'Sigla: UTU\nUF: MG',
    ...over,
  };
}

function message(over: Record<string, unknown> = {}) {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    stop_details: null,
    content: [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'text', text: JSON.stringify(REVIEW) },
    ],
    usage: {
      input_tokens: 1000,
      output_tokens: 200,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      iterations: null,
    },
    ...over,
  };
}

function stub(opts: {
  msg?: unknown;
  streamError?: Error;
  uploadFailAt?: number;
  deleteFails?: boolean;
  /** The stream never ends by itself; it rejects like the SDK when its signal aborts. */
  hangStream?: boolean;
  /** This upload never settles and ignores the signal. */
  hangUploadAt?: number;
}) {
  let n = 0;
  const upload = jest.fn(
    (params: { file: File; expires_in_seconds?: number }, _options?: { signal?: AbortSignal }) => {
      n += 1;
      if (opts.hangUploadAt === n) return new Promise<never>(() => undefined);
      if (opts.uploadFailAt === n) return Promise.reject(new Error('upload failed'));
      return Promise.resolve({ id: `file_${n}`, filename: params.file.name });
    },
  );
  const del = jest.fn((id: string) =>
    opts.deleteFails
      ? Promise.reject(new Error('gone'))
      : Promise.resolve({ id, type: 'file_deleted' }),
  );
  const stream = jest.fn(
    (_params: Record<string, any>, options?: { signal?: AbortSignal; maxRetries?: number }) => ({
      finalMessage: () => {
        if (opts.hangStream) {
          return new Promise((_, reject) =>
            options?.signal?.addEventListener('abort', () =>
              reject(new Anthropic.APIUserAbortError()),
            ),
          );
        }
        return opts.streamError
          ? Promise.reject(opts.streamError)
          : Promise.resolve(opts.msg ?? message());
      },
    }),
  );
  const client = { files: { upload, delete: del }, beta: { messages: { stream } } };
  return { client: client as unknown as AnthropicLike, upload, del, stream };
}

const uploadedIds = (upload: jest.Mock) =>
  upload.mock.results.map((r) => r.value as Promise<{ id: string }>);

async function expectAllDeleted(s: ReturnType<typeof stub>) {
  const ids: string[] = [];
  for (const p of uploadedIds(s.upload)) {
    try {
      ids.push((await p).id);
    } catch {
      /* failed upload: nothing to delete */
    }
  }
  expect(s.del.mock.calls.map((c) => c[0]).sort()).toEqual(ids.sort());
}

describe('AnthropicAiClient', () => {
  beforeAll(() => Logger.overrideLogger(false));
  afterAll(() => Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose']));

  it('uploads everything, calls the model as configured and parses the review', async () => {
    const s = stub({});
    const out = await new AnthropicAiClient(s.client).review(input());

    expect(out).toEqual({
      parsed: REVIEW,
      model: 'claude-opus-5-5',
      inputTokens: 1000,
      outputTokens: 200,
    });

    // 1 document + 2 premises + 2 attachments
    expect(s.upload).toHaveBeenCalledTimes(5);
    const types = s.upload.mock.calls.map((c) => c[0].file.type).sort();
    expect(types).toEqual(
      [
        'application/pdf',
        'application/pdf',
        'application/pdf',
        'application/pdf',
        'image/jpeg',
      ].sort(),
    );
    for (const c of s.upload.mock.calls)
      expect(c[0].expires_in_seconds).toBeGreaterThanOrEqual(3600);
    // The converted Pré-Solução is uploaded as a .pdf file.
    expect(s.upload.mock.calls.map((c) => c[0].file.name)).toContain(
      'UTU_PRE-SOLUCAO_REV00.xlsm.pdf',
    );

    const params = s.stream.mock.calls[0][0];
    expect(params).toMatchObject({
      model: REVIEW_MODEL,
      max_tokens: 64000,
      thinking: { type: 'adaptive' },
      output_config: {
        effort: 'high',
        format: { type: 'json_schema', schema: FINDINGS_JSON_SCHEMA },
      },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: REVIEW_SYSTEM_PROMPT,
    });
    expect(REVIEW_MODEL).toBe('claude-opus-5-5');
    await expectAllDeleted(s);
  });

  it('orders the message: premises, attachments, site sheet, document, then the instruction', async () => {
    const s = stub({});
    await new AnthropicAiClient(s.client).review(input());
    const fileIdOf = async (name: string) => {
      const i = s.upload.mock.calls.findIndex((c) => c[0].file.name.startsWith(name));
      return (await uploadedIds(s.upload)[i]).id;
    };
    const content = s.stream.mock.calls[0][0].messages[0].content as any[];
    const at = (pred: (b: any) => boolean) => content.findIndex(pred);
    const byFile = async (name: string) => {
      const id = await fileIdOf(name);
      return at((b) => b.source?.file_id === id);
    };

    const p1 = await byFile('Premissas NE');
    const p2 = await byFile('Guia Premissas NE');
    const wl = await byFile('WL');
    const img = await byFile('setor1');
    const sheet = at((b) => b.type === 'text' && b.text.includes('Sigla: UTU'));
    const doc = await byFile('UTU_PRE-SOLUCAO_REV00');

    expect(content[p1]).toMatchObject({ type: 'document', title: 'Premissas NE.pdf' });
    expect(content[img]).toMatchObject({ type: 'image', source: { type: 'file' } });
    expect(content[doc]).toMatchObject({ type: 'document' });
    expect([p1, p2, wl, img, sheet, doc]).toEqual(
      [...[p1, p2, wl, img, sheet, doc]].sort((a, b) => a - b),
    );
    expect(Math.min(p1, p2, wl, img, sheet, doc)).toBeGreaterThanOrEqual(0);
    const last = content[content.length - 1];
    expect(last.type).toBe('text');
    expect(content.length - 1).toBeGreaterThan(doc);
    expect(last.text).toContain('Pré-Solução');
  });

  it('refusal -> AiReviewError, and the uploaded files are deleted', async () => {
    const s = stub({
      msg: message({
        stop_reason: 'refusal',
        stop_details: { type: 'refusal', category: null, explanation: null },
        content: [],
      }),
    });
    const err = await new AnthropicAiClient(s.client).review(input()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiReviewError);
    expect((err as AiReviewError).reason).toBe('REFUSAL');
    await expectAllDeleted(s);
    expect(s.del).toHaveBeenCalledTimes(5);
  });

  it('max_tokens -> AiReviewError', async () => {
    const s = stub({ msg: message({ stop_reason: 'max_tokens' }) });
    const err = await new AnthropicAiClient(s.client).review(input()).catch((e: unknown) => e);
    expect((err as AiReviewError).reason).toBe('MAX_TOKENS');
    await expectAllDeleted(s);
  });

  it('unparseable JSON -> AiReviewError', async () => {
    const s = stub({
      msg: message({ content: [{ type: 'text', text: '{"summary": "x", "find' }] }),
    });
    const err = await new AnthropicAiClient(s.client).review(input()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiReviewError);
    expect((err as AiReviewError).reason).toBe('INVALID_OUTPUT');
  });

  it('JSON outside the schema -> AiReviewError', async () => {
    const bad = { summary: 'x', findings: [{ ...REVIEW.findings[0], severity: 'CRITICAL' }] };
    const s = stub({ msg: message({ content: [{ type: 'text', text: JSON.stringify(bad) }] }) });
    await expect(new AnthropicAiClient(s.client).review(input())).rejects.toBeInstanceOf(
      AiReviewError,
    );
  });

  it('API errors pass through as the SDK typed errors, and files are still deleted', async () => {
    const s = stub({ streamError: new Anthropic.APIConnectionError({ message: 'down' }) });
    const err = await new AnthropicAiClient(s.client).review(input()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Anthropic.APIConnectionError);
    expect(err).not.toBeInstanceOf(AiReviewError);
    await expectAllDeleted(s);
  });

  it('an upload that fails midway deletes what was already uploaded and never calls the model', async () => {
    const s = stub({ uploadFailAt: 3 });
    await expect(new AnthropicAiClient(s.client).review(input())).rejects.toThrow('upload failed');
    expect(s.stream).not.toHaveBeenCalled();
    expect(s.del.mock.calls.map((c) => c[0]).sort()).toEqual(['file_1', 'file_2']);
  });

  it('passes one abort signal and a single SDK retry to the uploads and the stream', async () => {
    const s = stub({});
    await new AnthropicAiClient(s.client).review(input());
    const streamOptions = s.stream.mock.calls[0][1]!;
    expect(streamOptions.maxRetries).toBe(1);
    expect(streamOptions.signal).toBeInstanceOf(AbortSignal);
    for (const c of s.upload.mock.calls) {
      expect(c[1]).toMatchObject({ maxRetries: 1, signal: streamOptions.signal });
    }
    expect(REVIEW_DEADLINE_MS).toBe(17 * 60 * 1000);
  });

  it('deadline while generating: aborts the stream -> AiReviewError TIMEOUT, files deleted', async () => {
    const s = stub({ hangStream: true });
    const err = await new AnthropicAiClient(s.client, 30).review(input()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiReviewError);
    expect((err as AiReviewError).reason).toBe('TIMEOUT');
    expect(s.stream.mock.calls[0][1]!.signal!.aborted).toBe(true);
    await new Promise((r) => setImmediate(r));
    await expectAllDeleted(s);
    expect(s.del).toHaveBeenCalledTimes(5);
  });

  it('deadline holds even when a request ignores the signal', async () => {
    const s = stub({ hangUploadAt: 2 });
    const err = await new AnthropicAiClient(s.client, 30).review(input()).catch((e: unknown) => e);
    expect((err as AiReviewError).reason).toBe('TIMEOUT');
    expect(s.stream).not.toHaveBeenCalled();
  });

  it('a failed delete does not hide the result', async () => {
    const s = stub({ deleteFails: true });
    const out = await new AnthropicAiClient(s.client).review(input());
    expect(out.parsed).toEqual(REVIEW);
  });

  it('a fallback mid-answer: joins the text around the fallback block and sums every attempt', async () => {
    const json = JSON.stringify(REVIEW);
    const s = stub({
      msg: message({
        model: 'claude-opus-4-8',
        content: [
          { type: 'text', text: json.slice(0, 20) },
          {
            type: 'fallback',
            from: { model: 'claude-opus-5-5' },
            to: { model: 'claude-opus-4-8' },
          },
          { type: 'text', text: json.slice(20) },
        ],
        usage: {
          input_tokens: 900,
          output_tokens: 150,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
          iterations: [
            {
              type: 'message',
              input_tokens: 1000,
              output_tokens: 10,
              cache_creation_input_tokens: 0,
              cache_read_input_tokens: 0,
            },
            {
              type: 'fallback_message',
              model: 'claude-opus-4-8',
              input_tokens: 900,
              output_tokens: 150,
              cache_creation_input_tokens: 0,
              cache_read_input_tokens: 100,
            },
          ],
        },
      }),
    });
    const out = await new AnthropicAiClient(s.client).review(input());
    expect(out.parsed).toEqual(REVIEW);
    expect(out.model).toBe('claude-opus-4-8');
    expect(out.inputTokens).toBe(2000);
    expect(out.outputTokens).toBe(160);
  });
});

describe('FakeAiClient', () => {
  it('no suggestions when the document name has SEM_SUGESTOES', async () => {
    const out = await new FakeAiClient().review(
      input({ document: { name: 'UTU_SEM_SUGESTOES.xlsm', pdf: Buffer.from('x') } }),
    );
    expect(out.parsed.findings).toEqual([]);
    expect(out.model).toBe('fake');
  });

  it('two fixed suggestions otherwise, one of them in the task scope section (IMPORTANT)', async () => {
    const out = await new FakeAiClient().review(input());
    expect(out.parsed.findings).toHaveLength(2);
    expect(out.parsed.findings.find((f) => f.section === 'Escopo da tarefa')?.severity).toBe(
      'IMPORTANT',
    );
  });

  it('can simulate failures before succeeding', async () => {
    const fake = new FakeAiClient(2);
    await expect(fake.review(input())).rejects.toBeInstanceOf(AiReviewError);
    await expect(fake.review(input())).rejects.toBeInstanceOf(AiReviewError);
    await expect(fake.review(input())).resolves.toBeDefined();
  });
});

describe('createAiClient', () => {
  it('fake without a key or when asked', () => {
    expect(createAiClient({})).toBeInstanceOf(FakeAiClient);
    expect(createAiClient({ ANTHROPIC_API_KEY: 'k', AI_REVIEW_DRIVER: 'fake' })).toBeInstanceOf(
      FakeAiClient,
    );
  });
  it('the real client with a key', () => {
    expect(createAiClient({ ANTHROPIC_API_KEY: 'k' })).toBeInstanceOf(AnthropicAiClient);
    expect(
      createAiClient({ ANTHROPIC_API_KEY: 'k', AI_REVIEW_DRIVER: 'anthropic' }),
    ).toBeInstanceOf(AnthropicAiClient);
  });
  it('AI_REVIEW_DRIVER=anthropic without a key throws instead of falling back to the fake', () => {
    expect(() => createAiClient({ AI_REVIEW_DRIVER: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() =>
      createAiClient({ AI_REVIEW_DRIVER: 'anthropic', ANTHROPIC_API_KEY: '   ' }),
    ).toThrow(/ANTHROPIC_API_KEY/);
  });
  it('an unknown driver throws', () => {
    expect(() => createAiClient({ AI_REVIEW_DRIVER: 'openai', ANTHROPIC_API_KEY: 'k' })).toThrow(
      /Unknown AI_REVIEW_DRIVER/,
    );
  });
});

describe('REVIEW_SYSTEM_PROMPT', () => {
  it('covers the two scope layers (§6.5) and the fixed rules', () => {
    expect(REVIEW_SYSTEM_PROMPT).toContain('Escopo da tarefa');
    expect(REVIEW_SYSTEM_PROMPT).toMatch(/confirm\w* com o escopo vigente/);
    expect(REVIEW_SYSTEM_PROMPT).toMatch(/Camada 1/);
    expect(REVIEW_SYSTEM_PROMPT).toMatch(/Camada 2/);
    expect(REVIEW_SYSTEM_PROMPT).toContain('IMPORTANT');
    expect(REVIEW_SYSTEM_PROMPT).toContain('RECOMMENDED');
    expect(REVIEW_SYSTEM_PROMPT).toMatch(/lista vazia|"findings": \[\]/);
  });

  it('partial scope still compares identification and scope type; only technologies are skipped', () => {
    expect(REVIEW_SYSTEM_PROMPT).toContain(
      'a camada 1 continua comparando a identificação do site (sigla, código PMTS, UF, município, ' +
        'endereço, coordenadas, detentora) e o tipo de escopo',
    );
    expect(REVIEW_SYSTEM_PROMPT).not.toMatch(/não faça a camada 1/);
    expect(reviewInstruction('PPI', 'x.pdf')).toContain('só a identificação e o tipo de escopo');
  });
});
