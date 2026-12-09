# Rollup Bot — chat com IA sobre as premissas do projeto

Data: 2026-12-09 · Status: aprovado (usuário pediu para construir tudo e rodar o /code-review no fim)

## Por que

O executor erra ou trava ao preencher os documentos (Pré-Solução, PPI…) porque as regras estão espalhadas nas premissas de cada projeto. A pré-revisão da IA aponta os erros **depois** que o documento está pronto; o Rollup Bot ajuda **durante** a execução: o executor pergunta, manda um print de um bloco ou o próprio documento, e a IA responde com base nas premissas do projeto.

Sucesso = o executor tira a dúvida sozinho, na hora, com a regra citada, sem esperar a equipe Rollup.

## Decisões do usuário

1. **Premissas do projeto.** O bot usa só as premissas já enviadas pelo admin em Configuração do projeto (arquivos `PREMISES`, as mesmas da pré-revisão). Não existe um segundo lugar de upload.
2. **Item próprio no menu lateral: "Chat com IA".** Ao abrir, a pessoa escolhe sobre qual projeto vai conversar. A escolha fica salva (na próxima vez já abre nele) e se troca pela setinha no topo do chat. Projetos não se misturam.
3. **Quem usa:** executores e admins (todos os admins, não só o superadmin). PMO não vê o item.
4. **Conversas particulares.** Cada pessoa vê só a própria conversa; admins não leem as dos executores. A Gestão de IA mostra só números (perguntas e custo).
5. **Arquitetura A:** a mensagem entra numa fila e o serviço de análise no Railway (o mesmo worker da pré-revisão) monta o pedido e chama o Claude; a tela mostra "Rollup Bot está digitando…" até a resposta chegar inteira.
6. **Leitura das premissas inteiras** a cada pergunta (sem recortar/RAG), com o material guardado em cache durante a conversa para as perguntas seguintes ficarem baratas.
7. **Visual de WhatsApp**, com o robô enviado pelo usuário como foto do bot e o nome **Rollup Bot**.

## Objetivos

- Responder dúvidas de preenchimento com base nas premissas do projeto escolhido, citando a regra (arquivo e, quando possível, seção/página).
- Aceitar anexos na mensagem: foto/print (png, jpg, jpeg, webp), PDF e planilha (xlsx, xlsm).
- Print solto, fora de contexto: explicar como preencher aquele bloco e **como descobrir** a resposta (onde olhar, que regra se aplica), sem chutar valores.
- Documento completo: pode dar a resposta concreta (o valor, o texto a preencher).
- Quando a premissa não cobre a dúvida: dizer isso claramente e sugerir falar com a equipe Rollup. Nunca inventar regra.

## Fora do escopo

- Admin ler conversas de executores.
- Upload de premissas específico do chat (biblioteca geral).
- Resposta aparecendo palavra por palavra (streaming). Pode vir depois sem refazer (arquitetura C).
- Busca por trechos (RAG). Pode vir depois se algum projeto tiver premissas gigantes.
- O bot agir no sistema (entregar, alterar tarefa). Ele só conversa.
- Notificação por e-mail das respostas.

## Anti-objetivos (seria fracasso mesmo funcionando)

- O bot afirmar uma regra que não está nas premissas, ou misturar premissas de outro projeto.
- Uma conversa custar caro sem ninguém perceber (cada pergunta precisa aparecer na Gestão de IA).
- Uma pessoa conseguir ler a conversa de outra.

## Como funciona (visão do usuário)

```
┌──────────────────────────────────────────────────────┐
│ (robô) Rollup Bot                Expansão Litoral ▾   │
│        premissas: 2 arquivos                          │
├──────────────────────────────────────────────────────┤
│                     Como preencho o disjuntor? [print]│
│ (robô) Pela premissa "Premissas NE", a BBU usa        │
│        disjuntor de 25 ou 32 A…              15:42    │
│ (robô) Rollup Bot está digitando…                     │
├──────────────────────────────────────────────────────┤
│ 📎  Escreva sua dúvida…                          ➤    │
└──────────────────────────────────────────────────────┘
```

- **Primeira vez:** sem projeto salvo, o chat abre pedindo para escolher o projeto (lista).
- **Projetos que aparecem:** executor → projetos em que ele tem pelo menos uma tarefa; admin → todos os projetos ativos. Em ambos, só projetos com premissas prontas (`PREMISES`, `READY`). Sem nenhum, o chat explica que ainda não há premissas cadastradas.
- **Conversa:** uma por pessoa e por projeto, contínua (como um contato do WhatsApp). Trocar o projeto troca a conversa.
- **Mensagem:** texto e/ou anexos (até 5 por mensagem). Enquanto a resposta não chega, o campo de envio fica bloqueado e aparece "Rollup Bot está digitando…". Pode sair da tela; ao voltar, a resposta está lá.
- **Resposta:** texto curto e direto, estilo conversa, com formatação simples (negrito, listas) e a regra citada.
- **Falha:** a bolha do bot mostra "Não consegui responder agora." com botão "Tentar de novo". Sem resposta, sem custo registrado além do que a API efetivamente cobrou.
- **Limite diário:** ao atingir o limite de perguntas do dia, o campo mostra "Você chegou ao limite de N perguntas de hoje. Volta amanhã." (admins também têm limite).
- **Aviso fixo no topo da conversa (primeira vez):** "O Rollup Bot responde com base nas premissas do projeto. Confira sempre o documento final; ele não substitui a revisão."

## Gestão de IA (superadmin)

- **Visão geral:** o gasto passa a separar **Pré-revisão** e **Chat** (no total do mês, no gráfico por dia e na projeção pelo ritmo).
- **Nova seção "Chat":** perguntas no mês, custo no mês, custo médio por pergunta, e tabela por pessoa (nome, perfil, perguntas, custo) e por projeto. Só números.
- **Configuração:** "Limite diário de perguntas por pessoa" (padrão 30, de 1 a 500).
- O saldo é um só (a mesma chave): o chat consome o mesmo saldo da pré-revisão.

## Proposta técnica (decisões já tomadas + chamadas minhas)

### Dados (chamadas minhas)
- `chat_conversations`: `user_id`, `project_id`, único por (usuário, projeto). Soft delete conforme o padrão do projeto.
- `chat_messages`: `conversation_id`, `role` (USER | BOT), `text`, `status` da resposta (QUEUED | PROCESSING | DONE | FAILED), `error_code`, `model`, tokens, `premises_file_ids` usados, datas (`requested_at`, `started_at`, `finished_at`), `attempts`/`locked_until` para a fila (mesmo padrão de `ai_reviews`). A pergunta (USER) é a linha que entra na fila; a resposta (BOT) é criada quando o worker termina.
- Anexos: novo `file_kind` `CHAT_ATTACHMENT` em `files`, ligado à mensagem; o CHECK de escopo de `files` passa a aceitar esse tipo sem `site_id` (com `project_id`). Upload pelo mesmo fluxo de upload existente (UploadBox / storage). Visíveis só para o dono da conversa.
- `ai_usage_entries`: `ai_review_id` vira opcional e entra `chat_message_id` opcional, com CHECK de exatamente um dos dois. A Gestão de IA soma os dois.
- `users.chat_project_id` (opcional): o projeto lembrado. Salvo no servidor para valer em qualquer aparelho.
- `app_settings.ai_chat_daily_limit` (padrão 30, CHECK 1..500).

### API (Vercel)
- Rotas do chat para ADMIN e PARTNER (PMO recebe 403): listar projetos disponíveis, ler/trocar projeto lembrado, ler a conversa (paginada, mais recentes), enviar mensagem (texto + ids dos anexos já enviados), tentar de novo uma mensagem que falhou, e consultar o status da última pergunta.
- Enviar valida: projeto acessível pela pessoa e com premissas; nenhuma pergunta da mesma conversa ainda pendente; limite diário (contado por usuário, dia de São Paulo); anexos do próprio usuário, prontos, tipos permitidos.
- Uma conversa só é lida por quem é dono dela (inclusive para admins). Auditoria registra envio e falha sem o conteúdo da mensagem.

### Worker (Railway)
- O mesmo processo da pré-revisão atende as duas filas; **a do chat tem prioridade** (é interativa).
- Monta o pedido: premissas do projeto (PDFs), histórico recente da conversa (últimas 20 mensagens, com os anexos delas), a pergunta e os anexos atuais. Planilhas passam pelo conversor de PDF que já existe (todas as abas visíveis, com teto de páginas; chamada do construtor).
- Chama o Claude com o modelo da Gestão de IA, pensamento adaptativo, resposta em texto, prompt de sistema próprio do chat (pt-BR, citar premissa, regras de print × documento, não inventar, ser breve).
- **Custo:** as premissas e o histórico vão em cache (prompt caching). Requisito: perguntas seguintes na mesma conversa dentro da janela do cache cobram o material repetido como leitura de cache, não como entrada nova. Isso exige não reenviar arquivos com identificadores novos a cada pergunta (reaproveitar os arquivos já enviados à Anthropic enquanto válidos). Como guardar e renovar esses identificadores fica com o construtor.
- Registra o uso em `ai_usage_entries` (com `chat_message_id`), como na pré-revisão.
- Tempo máximo por resposta: 3 minutos; passou disso → FAILED (TIMEOUT), também aplicado na leitura como em `ai_reviews`.
- O `FakeAiClient` ganha uma resposta fixa de chat para desenvolvimento e testes.

### Front
- Item "Chat com IA" no menu lateral de admin e de executor (não no do PMO), com indicador quando há resposta nova não vista.
- Tela cheia de conversa com o visual descrito acima, o robô (`front/public/brand/rollup-bot.png`, a partir da imagem enviada) como foto do bot, seletor de projeto no topo, anexos com prévia (miniatura da foto, ícone para PDF/planilha), "digitando…" e consulta a cada 2 s enquanto há pergunta pendente.
- Funciona no celular (tela cheia, campo de envio fixo embaixo).
- Respostas renderizadas como markdown simples e seguro (sem HTML cru).

## Decisões técnicas (respostas à leitura do construtor; chamadas minhas)

1. **Cache das premissas.** Cada PDF de premissa é enviado à Anthropic (Files API) uma vez e o identificador é guardado (`ai_remote_files`: arquivo local, id remoto, validade). Enquanto válido e o arquivo não mudou, é reaproveitado, sempre na mesma ordem (por id), com o ponto de cache logo depois das premissas (TTL padrão de 5 min). Reaproveitar os ids é obrigatório; o acerto do cache em si é o melhor esforço (depende do tempo entre perguntas).
2. **Histórico.** Vai o texto das últimas 20 mensagens, sem cache. Anexos reenviados: os da pergunta atual e os da pergunta anterior que tinha anexo (para "e o bloco de baixo dessa foto?"). Anexos mais antigos aparecem no histórico só como "[anexo: nome]". As cópias dos anexos na Anthropic são apagadas depois de cada resposta; os originais ficam no nosso armazenamento enquanto a conversa existir.
3. **Premissas.** São PDFs (como na pré-revisão), com o mesmo critério de prontas (`PREMISES` + `READY`). Se a IA recusar por tamanho, a pergunta falha com aviso "As premissas deste projeto são grandes demais para o chat. Avise a equipe Rollup."
4. **Concorrência.** O chat roda num laço próprio dentro do mesmo processo do worker (consulta a cada 2 s), então nunca espera atrás de uma pré-revisão. Os 3 minutos contam a partir do envio da pergunta.
5. **Limite diário.** Conta cada pergunta enviada (dia de São Paulo); "Tentar de novo" não conta outra vez. O uso é registrado sempre que a API cobrou, mesmo em falha (como na pré-revisão). Anexos: até 5 por mensagem, 25 MB cada; tipos png, jpg, jpeg, pdf, xlsx, xlsm (webp fica de fora: o upload atual não aceita).
6. **Privacidade dos anexos.** `CHAT_ATTACHMENT` fica fora de todas as listagens e downloads de arquivos que já existem; só baixa pela rota do chat e só o dono da conversa. Exclusões seguem o soft delete do projeto, sem cascata.
7. **Perdeu o acesso ao projeto lembrado.** O chat volta para a escolha de projeto; a conversa antiga fica guardada, mas só volta a abrir se o acesso voltar.
8. **Resposta nova não vista.** Guardado no servidor (`last_read_at` na conversa). O indicador do menu consulta a cada 60 s; a tela do chat, a cada 2 s, só enquanto há pergunta pendente.

## Fica com o construtor

- Formato exato das rotas, DTOs e nomes de colunas (seguindo os padrões do projeto).
- Teto de páginas e de tamanho dos anexos; quantas mensagens antigas carregar por página.
- Como reaproveitar os arquivos já enviados à Anthropic (tabela de cache, validade) desde que cumpra o requisito de custo.
- O texto do prompt de sistema, respeitando as regras de comportamento acima.
- Testes: unitários e e2e no padrão do projeto, incluindo privacidade (um usuário não lê a conversa de outro, admin não lê a de executor), limite diário, projeto sem premissas, PMO barrado, e a fila do chat com o cliente fake.

## Riscos

- **Premissas grandes:** se um projeto tiver premissas muito longas, o custo da primeira pergunta sobe. Mitigação: o custo aparece na Gestão de IA; o RAG fica como evolução.
- **Print fora de contexto:** a IA pode interpretar errado o bloco. Mitigação: o prompt manda explicar como descobrir a resposta em vez de afirmar valores quando o contexto não for suficiente.
- **Worker parado:** perguntas ficam em "digitando…" até o tempo máximo e falham com aviso, sem travar a conversa.
