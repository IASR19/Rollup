import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';

import {
  AiReviewError,
  AnthropicAiClient,
  type AnthropicLike,
  CHAT_MAX_TOKENS,
  type ChatInput,
  createAiClient,
  FakeAiClient,
  REVIEW_DEADLINE_MS,
  type ReviewInput,
} from './ai-client';
import { CHAT_SYSTEM_PROMPT } from './chat-prompt';
import { FINDINGS_JSON_SCHEMA } from './findings-schema';
import { buildSystemPrompt, reviewInstruction } from './review-prompt';

const DESCRIPTION = 'Relatório X feito em planilha, convertido em PDF.';

const REVIEW = {
  summary: 'Uma divergência de escopo.',
  findings: [
    {
      severity: 'IMPORTANT',
      section: 'Escopo da tarefa',
      topic: 'Tecnologia da capa diverge da tarefa',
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
    model: 'claude-opus-5-5',
    documentDescription: DESCRIPTION,
    topics: [],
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
      usage: { inputTokens: 1000, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 200 },
      parts: [],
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
      model: 'claude-opus-5-5',
      max_tokens: 64000,
      thinking: { type: 'adaptive' },
      output_config: {
        effort: 'high',
        format: { type: 'json_schema', schema: FINDINGS_JSON_SCHEMA },
      },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: buildSystemPrompt(DESCRIPTION),
    });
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

  it('material of the earlier steps goes apart, named by step, and is dropped when the request is too large', async () => {
    const previous = {
      name: 'UTU_PRE_REV01.xlsm.pdf',
      kind: 'pdf' as const,
      mediaType: 'application/pdf',
      data: Buffer.from('%PDF-'),
      step: 'Vistoria',
    };
    const withPrevious = input({ attachments: [...input().attachments, previous] });
    const s = stub({});
    await new AnthropicAiClient(s.client).review(withPrevious);
    const texts = (call: number) =>
      JSON.stringify(s.stream.mock.calls[call][0].messages[0].content);
    expect(texts(0)).toContain('Anexos de entrada do site (2 arquivo(s))');
    expect(texts(0)).toContain('Material das etapas anteriores do site');
    expect(texts(0)).toContain('Vistoria - UTU_PRE_REV01.xlsm.pdf');

    const tooLong = Anthropic.APIError.generate(
      400,
      { type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long' } },
      undefined,
      new Headers(),
    );
    s.stream.mockClear();
    s.stream.mockImplementationOnce(() => ({ finalMessage: () => Promise.reject(tooLong) }));
    const out = await new AnthropicAiClient(s.client).review(withPrevious);
    expect(out.parsed).toEqual(REVIEW);
    expect(s.stream).toHaveBeenCalledTimes(2);
    expect(texts(1)).not.toContain('etapas anteriores');
    await expectAllDeleted(s);

    // Nothing to drop: the error goes on as before, with no second request.
    s.stream.mockClear();
    s.stream.mockImplementationOnce(() => ({ finalMessage: () => Promise.reject(tooLong) }));
    await expect(new AnthropicAiClient(s.client).review(input())).rejects.toBe(tooLong);
    expect(s.stream).toHaveBeenCalledTimes(1);
  });

  it('passes the per-request model to the SDK', async () => {
    const s = stub({});
    await new AnthropicAiClient(s.client).review(input({ model: 'claude-sonnet-5-5' }));
    expect(s.stream.mock.calls[0][0].model).toBe('claude-sonnet-5-5');
  });

  it('reports the four token counts separately, summed per iteration', async () => {
    const s = stub({
      msg: message({
        usage: {
          input_tokens: 1,
          output_tokens: 1,
          iterations: [
            {
              type: 'message',
              input_tokens: 100,
              output_tokens: 10,
              cache_creation_input_tokens: 20,
              cache_read_input_tokens: 30,
            },
            {
              type: 'message',
              input_tokens: 1,
              output_tokens: 2,
              cache_creation_input_tokens: null,
              cache_read_input_tokens: 4,
            },
          ],
        },
      }),
    });
    const out = await new AnthropicAiClient(s.client).review(input());
    expect(out.usage).toEqual({
      inputTokens: 101,
      cacheWriteTokens: 20,
      cacheReadTokens: 34,
      outputTokens: 12,
    });
  });

  it('lists the existing topics in the message, or says none yet', async () => {
    const s = stub({});
    await new AnthropicAiClient(s.client).review(input({ topics: ['Tema A', 'Tema B'] }));
    const texts = (s.stream.mock.calls[0][0].messages[0].content as any[])
      .filter((b) => b.type === 'text')
      .map((b) => b.text as string);
    expect(texts).toContain('Temas já usados:\n<temas>\n- Tema A\n- Tema B\n</temas>');

    const s2 = stub({});
    await new AnthropicAiClient(s2.client).review(input());
    const texts2 = (s2.stream.mock.calls[0][0].messages[0].content as any[])
      .filter((b) => b.type === 'text')
      .map((b) => b.text as string);
    expect(texts2).toContain('Temas já usados: nenhum ainda.');
    // before the closing instruction
    expect(texts2[texts2.length - 2]).toBe('Temas já usados: nenhum ainda.');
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
    expect((err as AiReviewError).model).toBe('claude-opus-5-5');
    expect((err as AiReviewError).usage).toEqual({
      inputTokens: 1000,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 200,
    });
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
    expect((err as AiReviewError).usage?.outputTokens).toBe(200);
    expect((err as AiReviewError).model).toBe('claude-opus-5-5');
  });

  it('JSON outside the schema -> AiReviewError', async () => {
    const bad = { summary: 'x', findings: [{ ...REVIEW.findings[0], severity: 'CRITICAL' }] };
    const s = stub({ msg: message({ content: [{ type: 'text', text: JSON.stringify(bad) }] }) });
    const err = await new AnthropicAiClient(s.client).review(input()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiReviewError);
    expect((err as AiReviewError).reason).toBe('INVALID_OUTPUT');
    expect((err as AiReviewError).usage?.inputTokens).toBe(1000);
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
    expect((err as AiReviewError).usage).toBeUndefined();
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
    expect(out.usage).toEqual({
      inputTokens: 1900,
      cacheWriteTokens: 0,
      cacheReadTokens: 100,
      outputTokens: 160,
    });
    // Each attempt keeps its model: the declined one ran on the requested model.
    expect(out.parts).toEqual([
      {
        model: input().model,
        usage: { inputTokens: 1000, cacheWriteTokens: 0, cacheReadTokens: 0, outputTokens: 10 },
      },
      {
        model: 'claude-opus-4-8',
        usage: { inputTokens: 900, cacheWriteTokens: 0, cacheReadTokens: 100, outputTokens: 150 },
      },
    ]);
  });
});

describe('FakeAiClient', () => {
  it('no suggestions when the document name has SEM_SUGESTOES', async () => {
    const out = await new FakeAiClient().review(
      input({ document: { name: 'UTU_SEM_SUGESTOES.xlsm', pdf: Buffer.from('x') } }),
    );
    expect(out.parsed.findings).toEqual([]);
    expect(out.model).toBe('claude-opus-5-5');
    expect(out.usage).toEqual({
      inputTokens: 0,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
    });
  });

  it('echoes the requested model and fixed topics', async () => {
    const out = await new FakeAiClient().review(input({ model: 'claude-sonnet-5-5' }));
    expect(out.model).toBe('claude-sonnet-5-5');
    expect(out.parsed.findings.map((f) => f.topic)).toEqual([
      'Tecnologia da capa diverge da tarefa',
      'Bayface futuro sem legenda',
    ]);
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

const REVIEW_SYSTEM_PROMPT = buildSystemPrompt(DESCRIPTION);

describe('buildSystemPrompt', () => {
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

  it('puts the description in "# O documento", the topic section before "# Resposta"', () => {
    const p = buildSystemPrompt(DESCRIPTION);
    expect(p).toContain(`# O documento\n\n${DESCRIPTION}`);
    expect(p).not.toContain('# Os documentos');
    expect(p).not.toContain('Pré-Solução: relatório feito no Excel');
    expect(p.indexOf('# Tema')).toBeGreaterThan(0);
    expect(p.indexOf('# Tema')).toBeLessThan(p.indexOf('# Resposta'));
    expect(p).toContain('um rótulo curto (até 80 caracteres)');
  });
});

describe('AnthropicAiClient chat', () => {
  const chatInput = (over: Partial<ChatInput> = {}): ChatInput => ({
    model: 'claude-opus-5-5',
    premises: [{ name: 'Premissas NE.pdf', fileId: 'file_p1', kind: 'pdf' }],
    turns: [{ role: 'user', text: 'Como preencho o disjuntor?' }],
    attachments: [],
    previousAttachments: [],
    ...over,
  });
  const answer = (over: Record<string, unknown> = {}) =>
    message({
      content: [
        { type: 'thinking', thinking: '', signature: 'sig' },
        { type: 'text', text: 'Pela premissa, ' },
        { type: 'text', text: 'use 32 A.' },
      ],
      ...over,
    });

  it('asks in text with the chat prompt, adaptive thinking and the premises cached', async () => {
    const s = stub({ msg: answer() });
    const result = await new AnthropicAiClient(s.client).chat(chatInput());

    expect(result.text).toBe('Pela premissa, use 32 A.');
    expect(result.usage.inputTokens).toBe(1000);
    const params = s.stream.mock.calls[0][0];
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: CHAT_MAX_TOKENS,
      thinking: { type: 'adaptive' },
      system: CHAT_SYSTEM_PROMPT,
    });
    expect(params.output_config.format).toBeUndefined();
    expect(JSON.stringify(params.messages)).toContain('"cache_control":{"type":"ephemeral"}');
    // The chat uploads nothing by itself: the processor owns the files.
    expect(s.upload).not.toHaveBeenCalled();
  });

  it('a refusal or a cut answer fails with the usage (it was paid for)', async () => {
    for (const stop_reason of ['refusal', 'max_tokens']) {
      const s = stub({ msg: answer({ stop_reason }) });
      const err = await new AnthropicAiClient(s.client).chat(chatInput()).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AiReviewError);
      expect((err as AiReviewError).usage?.outputTokens).toBe(200);
    }
  });

  it('an answer without text fails', async () => {
    const s = stub({
      msg: answer({ content: [{ type: 'thinking', thinking: '', signature: 's' }] }),
    });
    await expect(new AnthropicAiClient(s.client).chat(chatInput())).rejects.toBeInstanceOf(
      AiReviewError,
    );
  });

  it('past the deadline the call is aborted and fails with TIMEOUT', async () => {
    const s = stub({ hangStream: true });
    const err = await new AnthropicAiClient(s.client, REVIEW_DEADLINE_MS, 20)
      .chat(chatInput())
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiReviewError);
    expect((err as AiReviewError).reason).toBe('TIMEOUT');
  });

  it('uploadFile names a converted spreadsheet .pdf and sets the expiry', async () => {
    const s = stub({});
    const file = await new AnthropicAiClient(s.client).uploadFile(
      'pre.xlsm',
      Buffer.from('%PDF'),
      'application/pdf',
      3600,
    );
    expect(file.id).toBe('file_1');
    const params = s.upload.mock.calls[0][0];
    expect(params.file.name).toBe('pre.xlsm.pdf');
    expect(params.expires_in_seconds).toBe(3600);
    expect(file.expiresAt.getTime()).toBeGreaterThan(Date.now() + 3500 * 1000);
  });

  it('deleteFile never throws', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const s = stub({ deleteFails: true });
    await expect(new AnthropicAiClient(s.client).deleteFile('file_x')).resolves.toBeUndefined();
    expect(s.del).toHaveBeenCalledWith('file_x', {}, expect.anything());
  });
});
