# Rollup Bot (chat com IA) Implementation Plan

> **For agentic workers:** executado de forma nativa (pedido do usuário: fazer tudo e rodar /code-review no fim). Nunca commitar nem criar branch.

**Goal:** chat estilo WhatsApp em que admins e executores conversam com o Claude sobre as premissas do projeto escolhido, com anexos.

**Architecture:** a API (Vercel) grava a pergunta numa fila (`chat_messages`); um laço novo no worker (Railway) monta premissas + histórico + anexos, chama o Claude e grava a resposta e o custo. O front consulta a cada 2 s enquanto há pergunta pendente.

**Tech Stack:** NestJS 11 + TypeORM + Postgres; worker Nest standalone com `@anthropic-ai/sdk`; React 19 + MUI 7 + TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-09-rollup-bot-chat-design.md`

## Global Constraints

- Perfis: ADMIN e PARTNER usam o chat (nova permissão `AI_CHAT`); PMO recebe 403 e não vê o item.
- Conversa é do dono: ninguém mais lê (nem admin). Resposta 404 para conversa/anexo de outro.
- Anexos: até 5 por mensagem, 25 MB cada, extensões `png, jpg, jpeg, pdf, xlsx, xlsm`.
- Limite diário por pessoa: `app_settings.ai_chat_daily_limit` (padrão 30, CHECK 1..500); conta perguntas enviadas no dia de São Paulo; "Tentar de novo" não conta.
- Pergunta pendente há mais de 3 min (desde `requested_at`) → FAILED `TIMEOUT`.
- Histórico: últimas 20 mensagens; anexos reenviados só da pergunta atual e da pergunta anterior com anexo.
- Premissas: arquivos `PREMISES` + `READY` do projeto; ids remotos reaproveitados (`ai_remote_files`), ordem estável, `cache_control` no último documento das premissas.
- Custo em `ai_usage_entries` com `chat_message_id` (CHECK: exatamente um entre `ai_review_id` e `chat_message_id`).
- Migration gerada por `migration:generate`; comentários e nomes em inglês, textos de UI em pt-BR.

## Review Focus

1. Executor tenta ler conversa/anexo de outro executor → 404 (e2e).
2. Admin tenta baixar anexo de chat de um executor → 404 (e2e).
3. Enviar com pergunta pendente na mesma conversa → 409 `CHAT_PENDING` (e2e).
4. Projeto sem premissas ou sem tarefa do executor → fora da lista e 404 ao enviar (e2e).
5. Limite diário atingido → 422 `CHAT_DAILY_LIMIT` e "Tentar de novo" não consome limite (e2e).

---

### Task 1: Banco (entidades + migration)

**Files:** create `api/src/modules/chat/entities/{chat-conversation,chat-message,ai-remote-file}.entity.ts`; modify `stored-file.entity.ts` (kind `CHAT_ATTACHMENT`, `chatMessageId`, CHECK de escopo), `ai-usage-entry.entity.ts` (`aiReviewId` opcional, `chatMessageId`, CHECK), `user.entity.ts` (`chatProjectId`), `catalog.entities.ts` (`aiChatDailyLimit`); generate migration `*-RollupBotChat.ts`.

- [ ] Entidades e enums (`chat_message_role` USER|BOT, `chat_message_status` QUEUED|PROCESSING|DONE|FAILED); índice único parcial (user_id, project_id) em conversas.
- [ ] `npm run migration:generate -- src/migrations/RollupBotChat`, revisar, `migration:run`, conferir drift (generate de novo sem mudanças).

### Task 2: API do chat

**Files:** create `api/src/modules/chat/{chat.module,chat.controller,chat.service,chat.rules,chat-access}.ts`, `dto/chat.dto.ts`, `chat.rules.spec.ts`; modify `permissions.ts` (`AI_CHAT`), `error-codes.ts`, `app.module.ts`, `files.service.ts` + `file.dto.ts` (purpose `CHAT_ATTACHMENT`, `canSee` só o autor), `ai-admin` (overview com gasto do chat, `GET /ai-admin/chat`, limite nas configurações).

**Interfaces (produz):** rotas `GET /chat/projects`, `PUT /chat/project`, `GET /chat/projects/:projectId/messages?before&limit`, `POST /chat/projects/:projectId/messages {text, fileIds}`, `POST /chat/messages/:id/retry`, `POST /chat/projects/:projectId/read`, `GET /chat/unread`; `chatProjectAccessible(manager, user, projectId): Promise<boolean>`; `ChatMessageView {id, role, text, status, errorCode, createdAt, finishedAt, attachments[]}`.

- [ ] Unit: `chat.rules.spec.ts` (`historyWindow`, `mergeTurns`, `saoPauloDayStart`).
- [ ] e2e `api/test/chat.e2e-spec.ts` cobrindo o Review Focus 1–5, PMO 403, troca de projeto lembrado, unread.
- [ ] Implementar até passar; `lint`, `typecheck`, `test`, `test:e2e`.

### Task 3: Worker do chat

**Files:** create `api/src/worker/chat.processor.ts`, `chat-prompt.ts`, `chat.processor.spec.ts`; modify `ai-client.ts` (`chat(input)`, `uploadFile`, `deleteFile` no `AiClient`; fake com resposta fixa e gatilho `FALHAR_CHAT`), `main.ts` (segundo laço, 2 s), `worker.module.ts`.

- [ ] Spec do processor com AiClient fake: DONE grava resposta BOT + uso; falha grava FAILED sem BOT; reaproveita id remoto da premissa na segunda pergunta.
- [ ] Implementar; rodar unit.

### Task 4: Front

**Files:** create `front/src/features/chat/{types,queries,markdown}.ts(x)`, `markdown.test.ts`, `front/src/pages/shared/ChatPage.tsx`, `front/public/brand/rollup-bot.png`; modify `App.tsx` (rotas `/admin/chat`, `/parceiro/chat`), `AppShell.tsx` (item + indicador), `upload.ts` (target `CHAT_ATTACHMENT`), Gestão de IA (visão geral, aba Chat, limite na configuração).

- [ ] Markdown seguro (negrito, itálico, listas, parágrafos) com teste.
- [ ] Tela; `lint`, `tsc`, `test`, `build`; prints locais com o cliente fake.

### Task 5: Docs e revisão

- [ ] `docs/DECISOES.md` (I104), README; rodar `/code-review` e aplicar o que for real.
