import type {
  BetaContentBlockParam,
  BetaImageBlockParam,
  BetaMessageParam,
  BetaRequestDocumentBlock,
  BetaTextBlockParam,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';

import type { Turn } from '../modules/chat/chat.rules';

/** Rollup Bot's fixed system prompt (pt-BR answers, premises only, print × document). */
export const CHAT_SYSTEM_PROMPT = `Você é o Rollup Bot, assistente dos executores de projetos de telecom da Rollup (documentos como Pré-Solução, PPI e relatórios de site).

Sua função é tirar dúvidas de preenchimento com base nas PREMISSAS DO PROJETO, que vêm anexadas no início da conversa. Elas são a sua única fonte de regras.

Como responder:
- Responda em português do Brasil, curto e direto, como numa conversa de WhatsApp. Use negrito e listas só quando ajudarem.
- Cite a regra em que se apoia: o nome do arquivo de premissa e, quando der, a seção ou a página. Ex.: "(Premissas NE, seção 4.2)".
- Se as premissas não cobrem a dúvida, diga isso claramente e sugira falar com a equipe Rollup. Nunca invente regra, valor, norma ou padrão que não esteja nas premissas.
- Não misture conhecimento geral com as premissas como se fosse regra do projeto. Se acrescentar algo de conhecimento geral, deixe explícito que não é premissa.

Anexos:
- Print ou foto de um trecho solto, sem o documento inteiro: explique o que aquele bloco pede, qual premissa se aplica e COMO a pessoa descobre o valor (onde olhar no site, no documento ou no pacote de entrada). Não chute valores que dependem de informação que você não tem.
- Documento completo (PDF ou planilha): você pode dar a resposta concreta (o valor, o texto a preencher), sempre com a premissa citada.
- Se não conseguir ler o anexo ou ele não tiver relação com a dúvida, diga isso e peça outro.

Você só conversa: não entrega, não altera tarefas e não vê nada do sistema além do que está nesta conversa.`;

/** A file already uploaded to the Files API. */
export interface RemoteFile {
  name: string;
  /** Files API id. */
  fileId: string;
  kind: 'pdf' | 'image';
}

export interface ChatRequestInput {
  premises: RemoteFile[];
  /** The conversation, oldest first; the last turn is the question being answered (role user). */
  turns: Turn[];
  /** Files of the question being answered. */
  attachments: RemoteFile[];
  /** Files of the latest earlier question that had any, sent again for follow-ups. */
  previousAttachments: RemoteFile[];
}

type FileBlock = BetaTextBlockParam | BetaRequestDocumentBlock | BetaImageBlockParam;

function fileBlocks(files: RemoteFile[]): FileBlock[] {
  return files.flatMap((f): FileBlock[] =>
    f.kind === 'pdf'
      ? [{ type: 'document', source: { type: 'file', file_id: f.fileId }, title: f.name }]
      : [
          { type: 'text', text: `Imagem: ${f.name}` },
          { type: 'image', source: { type: 'file', file_id: f.fileId } },
        ],
  );
}

/**
 * The messages of one chat request. The premises open the first user turn, always in the same
 * order, with the cache breakpoint right after them: the next questions of the conversation read
 * them from the cache. The history goes as text; the files (the question's and the previous
 * question's) go in the last turn, before its text.
 */
export function buildChatMessages(input: ChatRequestInput): BetaMessageParam[] {
  const { turns } = input;
  if (!turns.length || turns[turns.length - 1].role !== 'user' || turns[0].role !== 'user')
    throw new Error('A chat request starts and ends with a user turn');

  const premiseBlocks: FileBlock[] = [
    {
      type: 'text',
      text: `Premissas do projeto (${input.premises.length} arquivo(s)):`,
    },
    ...fileBlocks(input.premises),
  ];
  const last = premiseBlocks[premiseBlocks.length - 1];
  premiseBlocks[premiseBlocks.length - 1] = { ...last, cache_control: { type: 'ephemeral' } };

  return turns.map((turn, i): BetaMessageParam => {
    const content: BetaContentBlockParam[] = [];
    if (i === 0) content.push(...premiseBlocks);
    if (i === turns.length - 1) {
      if (input.previousAttachments.length) {
        content.push({
          type: 'text',
          text: 'Anexos da pergunta anterior (de novo, para contexto):',
        });
        content.push(...fileBlocks(input.previousAttachments));
      }
      if (input.attachments.length) {
        content.push({ type: 'text', text: 'Anexos desta pergunta:' });
        content.push(...fileBlocks(input.attachments));
      }
    }
    content.push({ type: 'text', text: turn.text });
    return { role: turn.role, content };
  });
}
