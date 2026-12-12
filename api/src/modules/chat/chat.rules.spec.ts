import {
  conversationTitle,
  filesToResend,
  HistoryMessage,
  historyTurns,
  isChatAttachmentExtension,
} from './chat.rules';

const user = (id: string, text: string, files: string[] = []): HistoryMessage => ({
  id,
  role: 'USER',
  text,
  attachments: files.map((name) => ({ id: `f-${name}`, name })),
});
const bot = (id: string, text: string): HistoryMessage => ({
  id,
  role: 'BOT',
  text,
  attachments: [],
});

describe('isChatAttachmentExtension', () => {
  it('accepts prints, PDFs and the spreadsheets, any case', () => {
    for (const ext of ['png', 'JPG', 'jpeg', 'pdf', 'xlsx', 'XLSM'])
      expect(isChatAttachmentExtension(ext)).toBe(true);
  });

  it('refuses everything else', () => {
    for (const ext of ['webp', 'zip', 'exe', 'docx', ''])
      expect(isChatAttachmentExtension(ext)).toBe(false);
  });
});

describe('historyTurns', () => {
  it('alternates user and assistant, naming the files in the text', () => {
    expect(
      historyTurns([
        user('1', 'O que é isto?', ['bloco.png']),
        bot('2', 'É o bayface.'),
        user('3', 'E agora?'),
      ]),
    ).toEqual([
      { role: 'user', text: 'O que é isto?\n[anexo: bloco.png]' },
      { role: 'assistant', text: 'É o bayface.' },
      { role: 'user', text: 'E agora?' },
    ]);
  });

  it('merges a question that got no answer into the next one', () => {
    expect(historyTurns([user('1', 'Primeira'), user('2', 'Segunda')])).toEqual([
      { role: 'user', text: 'Primeira\n\nSegunda' },
    ]);
  });

  it('drops answers before the first question (the window cut the question off)', () => {
    expect(historyTurns([bot('1', 'Resposta solta'), user('2', 'Pergunta')])).toEqual([
      { role: 'user', text: 'Pergunta' },
    ]);
  });

  it('a question with only files still has text', () => {
    expect(historyTurns([user('1', '  ', ['a.pdf'])])).toEqual([
      { role: 'user', text: '[anexo: a.pdf]' },
    ]);
    expect(historyTurns([user('1', '')])).toEqual([{ role: 'user', text: '(sem texto)' }]);
  });
});

describe('filesToResend', () => {
  it("the question's files and the latest earlier question's files", () => {
    const history = [
      user('1', 'a', ['velho.png']),
      bot('2', 'r'),
      user('3', 'b', ['foto.png']),
      bot('4', 'r'),
    ];
    expect(filesToResend(history, user('5', 'c', ['planilha.xlsm']))).toEqual([
      'f-planilha.xlsm',
      'f-foto.png',
    ]);
  });

  it('a follow-up without files still sends the previous ones', () => {
    const history = [user('1', 'a', ['foto.png']), bot('2', 'r'), user('3', 'b'), bot('4', 'r')];
    expect(filesToResend(history, user('5', 'e o de baixo?'))).toEqual(['f-foto.png']);
  });

  it('nothing to send when nobody attached anything', () => {
    expect(filesToResend([user('1', 'a'), bot('2', 'r')], user('3', 'b'))).toEqual([]);
  });
});

describe('conversationTitle', () => {
  it('is the first question on one line, cut at 80 characters', () => {
    expect(conversationTitle('  qual disjuntor\n devo usar? ', null)).toBe(
      'qual disjuntor devo usar?',
    );
    const title = conversationTitle('a'.repeat(120), null);
    expect(title).toHaveLength(80);
    expect(title.endsWith('…')).toBe(true);
  });

  it('falls back to the first file, then to a generic name', () => {
    expect(conversationTitle('   ', 'print-20261212.png')).toBe('print-20261212.png');
    expect(conversationTitle(null, null)).toBe('Nova conversa');
  });
});
