import { buildChatMessages, type ChatRequestInput } from './chat-prompt';

const premises = [
  { name: 'Premissas NE.pdf', fileId: 'file_p1', kind: 'pdf' as const },
  { name: 'Guia.pdf', fileId: 'file_p2', kind: 'pdf' as const },
];

function input(over: Partial<ChatRequestInput> = {}): ChatRequestInput {
  return {
    premises,
    turns: [{ role: 'user', text: 'Como preencho?' }],
    attachments: [],
    previousAttachments: [],
    ...over,
  };
}

describe('buildChatMessages', () => {
  it('opens with the premises in order, the cache breakpoint on the last one', () => {
    const [first] = buildChatMessages(input());
    const blocks = first.content as any[];
    expect(blocks[0]).toEqual({ type: 'text', text: 'Premissas do projeto (2 arquivo(s)):' });
    expect(blocks[1]).toEqual({
      type: 'document',
      source: { type: 'file', file_id: 'file_p1' },
      title: 'Premissas NE.pdf',
    });
    expect(blocks[2]).toMatchObject({
      source: { file_id: 'file_p2' },
      cache_control: { type: 'ephemeral' },
    });
    expect(blocks.filter((b) => b.cache_control)).toHaveLength(1);
    expect(blocks[blocks.length - 1]).toEqual({ type: 'text', text: 'Como preencho?' });
  });

  it('the history goes as text; the files go in the last turn, before its text', () => {
    const messages = buildChatMessages(
      input({
        turns: [
          { role: 'user', text: 'O que é isto?\n[anexo: bloco.png]' },
          { role: 'assistant', text: 'É o bayface.' },
          { role: 'user', text: 'E com a planilha?' },
        ],
        attachments: [{ name: 'pre.xlsm', fileId: 'file_a', kind: 'pdf' }],
        previousAttachments: [{ name: 'bloco.png', fileId: 'file_b', kind: 'image' }],
      }),
    );
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(messages[1].content).toEqual([{ type: 'text', text: 'É o bayface.' }]);
    const last = messages[2].content as any[];
    expect(last).toEqual([
      { type: 'text', text: 'Anexos da pergunta anterior (de novo, para contexto):' },
      { type: 'text', text: 'Imagem: bloco.png' },
      { type: 'image', source: { type: 'file', file_id: 'file_b' } },
      { type: 'text', text: 'Anexos desta pergunta:' },
      { type: 'document', source: { type: 'file', file_id: 'file_a' }, title: 'pre.xlsm' },
      { type: 'text', text: 'E com a planilha?' },
    ]);
    // The premises stay in the first turn only (same prefix on every question).
    expect(JSON.stringify(messages.slice(1))).not.toContain('file_p1');
  });

  it('refuses turns that do not start and end with the person', () => {
    expect(() => buildChatMessages(input({ turns: [] }))).toThrow();
    expect(() =>
      buildChatMessages(
        input({
          turns: [
            { role: 'user', text: 'a' },
            { role: 'assistant', text: 'b' },
          ],
        }),
      ),
    ).toThrow();
  });
});
