# Pré-revisão da IA — Plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans para executar tarefa por tarefa. Passos com checkbox (`- [ ]`).

**Objetivo:** antes da primeira entrega da Pré-Solução e da PPI de cada site, o executor passa o documento uma
única vez por uma IA (Claude) que o confere contra as premissas do projeto, o escopo da tarefa e os anexos de
entrada, e devolve sugestões; sem sugestões, a tarefa é entregue sozinha.

**Arquitetura:** a API (Vercel) só grava pedidos na tabela `ai_reviews` e aplica a trava na transição `DELIVER`.
Um **serviço de análise** novo (mesmo pacote `api/`, segundo ponto de entrada, Nest standalone, Docker com
LibreOffice, rodando no Railway) consome a tabela como fila (`FOR UPDATE SKIP LOCKED`), converte o `.xlsm` em PDF,
chama o Claude, grava as sugestões, notifica e, sem sugestões, entrega pela mesma `ActivitiesService.transition`.

**Stack:** NestJS 11 + TypeORM + PostgreSQL; `@anthropic-ai/sdk` (TypeScript); LibreOffice headless + script
Python UNO; React 19 + MUI 7 + TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-08-pre-revisao-ia-design.md` (ler junto; as seções §6.x são citadas
abaixo).

## Restrições globais

- **Nunca commitar nem dar push** (o usuário faz). Nunca criar/trocar branch. Os passos "Conferir" substituem
  o commit.
- Toda regra de estado fica em `api/src/modules/pipeline/pipeline.rules.ts` (funções puras).
- Modelo: `claude-opus-5-5`, `thinking: { type: 'adaptive' }`, `output_config.effort: 'high'`, streaming +
  `finalMessage()`, `max_tokens: 64000`, beta `server-side-fallback-2026-07-01` com `fallbacks: 'default'`.
  Antes de escrever a chamada, ler `typescript/claude-api/README.md`, `files-api.md` e a parte de structured
  outputs de `tool-use.md` da skill `claude-api` — não adivinhar nomes do SDK.
- `ANTHROPIC_API_KEY` só no serviço de análise. Sem a chave (ou `AI_REVIEW_DRIVER=fake`), usa o cliente falso.
- Nenhum conteúdo de documento em log: só ids, status, `error_code`, tokens.
- Macros do `.xlsm` nunca executam (`MacroExecutionMode = 0`).
- Textos de tela em pt-BR; nomes de código em inglês, como o resto do projeto.
- Tempo-limite de análise: **30 minutos** (`QUEUED`/`PROCESSING` com `requested_at` mais antigo vira `FAILED`
  `TIMEOUT`). Tentativas automáticas: **3**, espera 1 min, 4 min, 9 min (`attempts²` minutos).
- Abas do relatório (padrão): `Capa`, `SetUp`, `Energia`, `GABINETE*`, `Tabela de Carregamento`,
  `DIAGRAMA DE RF E BBU*` — comparação sem diferenciar maiúsculas; `*` no fim = prefixo.
- Extensões analisadas: Pré-Solução (`PRE-SOLUCAO`) = `xlsm`, `xlsx`; PPI (`PPI`) = `pdf`.
- Toda rota nova acessível a PARTNER entra em `api/test/isolation.e2e-spec.ts` (I13).
- Registrar as decisões novas em `docs/DECISOES.md` (próximo número livre, fase 4).

## Foco da revisão

1. **Corrida no pedido**: dois cliques/abas pedindo ao mesmo tempo → um 201, outro 409
   `AI_REVIEW_ALREADY_USED`; nunca duas linhas (teste na Tarefa 4).
2. **Executor trocado entre pedir e concluir**: a entrega automática não pode acontecer em nome de quem não é mais
   o executor → vira aviso para entregar à mão (teste na Tarefa 7).
3. **Arquivo novo depois do pedido**: entrega automática não acontece (teste na Tarefa 7).
4. **Serviço fora do ar**: a linha presa vira `FAILED` `TIMEOUT` só pela leitura da API, e o admin destrava
   (teste na Tarefa 4).
5. **Executor de outra empresa** lendo `GET /activities/:id/ai-review` de tarefa alheia → 404, e o admin nunca
   recebe `findings` (teste na Tarefa 4).

---

### Task 1: Trava da entrega na regra do pipeline

**Arquivos:**
- Modificar: `api/src/modules/pipeline/pipeline.rules.ts` (tipos `TransitionContext`, `TransitionErrorCode`,
  caso `DELIVER` de `evaluateTransition`)
- Modificar: `api/src/common/constants/error-codes.ts` (`AI_REVIEW_REQUIRED`)
- Teste: `api/src/modules/pipeline/pipeline.rules.spec.ts`

**Interfaces:**
- Produz: `export type AiReviewStatus = 'QUEUED' | 'PROCESSING' | 'DONE' | 'FAILED' | 'WAIVED'` (em
  `pipeline.rules.ts`); `TransitionContext.aiReviewRequired: boolean`;
  `TransitionContext.aiReviewStatus: AiReviewStatus | null`; código `'AI_REVIEW_REQUIRED'`.

- [ ] **Passo 1: testes que falham** — no `ctx()` do spec, padrão `aiReviewRequired: false, aiReviewStatus: null`.
  Novo `describe('AI pre-review gate')`:
  - `DELIVER` com `aiReviewRequired: true` e status `null`, `QUEUED`, `PROCESSING`, `FAILED` → `ok: false`,
    `code: 'AI_REVIEW_REQUIRED'`, para `partner` **e** `admin`.
  - status `DONE` e `WAIVED` → `ok: true`.
  - `aiReviewRequired: false` → `ok: true` com status `null`.
  - `availableActions` com a trava pendente **não** inclui `DELIVER`.
  - A ordem das checagens: `DELIVERY_NOT_RELEASED` vem antes de `AI_REVIEW_REQUIRED`, que vem antes de
    `SUBMISSION_REQUIRED`.
- [ ] **Passo 2:** `cd api && npx jest src/modules/pipeline` → FALHA (propriedades inexistentes).
- [ ] **Passo 3:** implementar no caso `DELIVER`. Mensagem:
  `'Antes de entregar, peça a pré-revisão da IA e aguarde o resultado.'` (status `null`/`QUEUED`/`PROCESSING`)
  e `'A pré-revisão da IA falhou. Aguarde a equipe Rollup liberar a entrega.'` (`FAILED`).
  Ajustar `contextOf` em `activities.service.ts` só com `aiReviewRequired: false, aiReviewStatus: null` por ora
  (a Tarefa 4 liga de verdade), para compilar.
- [ ] **Passo 4:** `npx jest src/modules/pipeline && npm run typecheck` → PASSA.
- [ ] **Passo 5: Conferir** `git diff --stat` (não commitar).

### Task 2: Modelo de dados e migration

**Arquivos:**
- Criar: `api/src/modules/ai-reviews/entities/ai-review.entity.ts`,
  `api/src/modules/ai-reviews/entities/ai-review-finding.entity.ts`
- Modificar: `api/src/modules/files/entities/stored-file.entity.ts`,
  `api/src/modules/projects/entities/project.entities.ts`
- Criar: `api/src/migrations/<timestamp>-AiReviews.ts` (gerada)
- Teste: drift check

**Interfaces:**
- Produz entidade `AiReview` (tabela `ai_reviews`, estende `BaseEntity` como as demais):
  `activityId` (uuid, **índice único `UQ_ai_reviews_activity`**), `fileId` (uuid FK files, **nullable** — só
  `WAIVED` criado pelo admin sem arquivo fica sem), `revision` (int),
  `status` (enum `ai_review_status`: os 5 valores de `AiReviewStatus`), `attempts` (int, default 0),
  `nextAttemptAt` (timestamptz null), `requestedBy` (uuid FK users), `requestedAt`, `startedAt`, `finishedAt`,
  `lockedUntil` (timestamptz null), `errorCode` (varchar 40 null: `FILE_UNREADABLE` | `AI_ERROR` | `TIMEOUT` |
  `INTERNAL`), `scopeSnapshot` (text null), `premisesFileIds` (uuid[] — **substitui** o `premises_version_id` do
  spec: as premissas vigentes são os arquivos PREMISES não excluídos do projeto), `summary` (text null),
  `scopePartial` (boolean default false), `model` (varchar 60 null), `inputTokens`/`outputTokens` (int null),
  `autoDelivered` (boolean default false), `waivedBy` (uuid null), `waivedReason` (text null).
- `AiReviewFinding` (tabela `ai_review_findings`): `aiReviewId` (FK, índice), `position` (int),
  `severity` (enum `ai_finding_severity`: `IMPORTANT` | `RECOMMENDED`), `section` (varchar 120),
  `location` (varchar 200), `problem` (text), `premise` (text null), `suggestion` (text).
- `FileKind.PREMISES`; `StoredFile.projectId` (uuid null, FK projects); `siteId` passa a `nullable`; novo
  `@Check('CHK_files_scope', "(kind = 'PREMISES' AND project_id IS NOT NULL AND site_id IS NULL) OR (kind <> 'PREMISES' AND site_id IS NOT NULL)")`.
- `ProjectDeliverable.aiReviewEnabled` (boolean default false); `Project.aiReportSheets` (text[] default com a
  lista das Restrições globais).

- [ ] **Passo 1:** escrever as entidades e alterações; registrar as entidades onde as demais são registradas
  (procurar o array de entidades em `api/src/config/database.config.ts`).
- [ ] **Passo 2:** `npm run migration:generate -- src/migrations/AiReviews`; na migration gerada, acrescentar um
  `UPDATE project_deliverables pd SET ai_review_enabled = false` (explícito, nada liga sozinho em produção).
- [ ] **Passo 3:** `npm run migration:run && npm run migration:generate -- src/migrations/Drift --check` → sem
  divergência; `npm run typecheck && npm test` → PASSA (código que lê `file.siteId` como `string` precisa tratar
  `null` onde o compilador apontar).
- [ ] **Passo 4: Conferir** `git diff --stat`.

### Task 3: Premissas e configuração do projeto (API)

**Arquivos:**
- Modificar: `api/src/modules/files/dto/*.ts` (`StartUploadDto.purpose` aceita `'PREMISES'` + `projectId`),
  `api/src/modules/files/files.service.ts` (`startUpload`, `canSee`, `list`)
- Modificar: `api/src/modules/projects/dto/*.ts` (`PipelineItemDto.aiReviewEnabled?: boolean`,
  `UpdateProjectDto.aiReportSheets?: string[]`), `projects.service.ts` (gravar/devolver ambos)
- Modificar: `api/src/modules/projects/projects.controller.ts` (`GET :id/premises`)
- Teste: `api/test/projects.e2e-spec.ts`, `api/test/attachments.e2e-spec.ts`

**Interfaces:**
- Produz: `GET /projects/:id/premises` → `FileView[]` (admin e PMO); upload com
  `{ purpose: 'PREMISES', projectId, fileName, size, contentType }` só ADMIN e só `pdf`; storage key
  `projects/<projectId>/premises/<id>/<nome>`. O GET de projeto devolve `aiReportSheets` e, por item do
  pipeline, `aiReviewEnabled`.
- Produz (usado pelas Tarefas 4 e 6): `FilesService.premisesOf(manager, projectId): Promise<StoredFile[]>`
  (READY, não excluídos, por `created_at`).

- [ ] **Passo 1: testes e2e que falham**: admin sobe premissa PDF e ela aparece em `GET /projects/:id/premises`;
  parceiro recebe 403 no upload PREMISES; `.xlsm` como premissa → `FILE_TYPE_NOT_ALLOWED`; `PUT :id/pipeline`
  com `aiReviewEnabled: true` persiste e volta no GET; `PATCH :id` com `aiReportSheets: ['Capa','GABINETE*']`
  persiste; lista vazia → `VALIDATION_FAILED`.
- [ ] **Passo 2:** `npm run test:e2e -- projects attachments` → FALHA.
- [ ] **Passo 3:** implementar. `canSee`: PREMISES só `seesAll`. Excluir premissa usa o `remove` atual.
- [ ] **Passo 4:** `npm run test:e2e -- projects attachments` → PASSA.
- [ ] **Passo 5: Conferir.**

### Task 4: Serviço de pré-revisão na API e trava ligada

**Arquivos:**
- Criar: `api/src/modules/ai-reviews/ai-reviews.module.ts`, `ai-reviews.service.ts`, `ai-reviews.controller.ts`,
  `dto/ai-review.dto.ts`
- Modificar: `api/src/modules/activities/activities.service.ts` (`CARD_SELECT`, `CardRow`, `contextOf`,
  `transition`), `api/src/app.module.ts`, `api/src/common/constants/error-codes.ts`
- Teste: criar `api/test/ai-reviews.e2e-spec.ts`; modificar `api/test/isolation.e2e-spec.ts`

**Interfaces:**
- Consome: `AiReviewStatus` (T1), entidades (T2), `FilesService.premisesOf` (T3).
- Produz rotas (controller `activities/:id/ai-review`):
  - `GET` — `ASSIGNED_WORK`/`OVERSIGHT_READ`. Executor dono: `AiReviewView` completo. Admin/PMO: sem `findings`
    nem `summary`. Sem linha: `{ required, status: null, eligibleFileName }`.
  - `POST` — `ASSIGNED_WORK` (executor dono **ou** admin): cria `QUEUED`. Erros: `AI_REVIEW_ALREADY_USED` (409,
    linha existe e não é `FAILED`+`FILE_UNREADABLE`), `AI_REVIEW_NOT_REQUIRED`, `AI_REVIEW_FILE_MISSING`.
    Se existe linha `FAILED` com `FILE_UNREADABLE`, o **mesmo** POST a reabre com o arquivo novo (attempts = 0).
  - `POST retry` — só ADMIN, só de `FAILED` → `QUEUED`, `attempts = 0`.
  - `POST waive` — só ADMIN, `{ reason: string (3..500) }`, qualquer estado exceto `DONE`/`WAIVED`; cria a
    linha se não existir (`fileId` = arquivo elegível ou `null`).
- `AiReviewView = { required: boolean; status: AiReviewStatus | null; errorCode: string | null; requestedAt;
  finishedAt; autoDelivered: boolean; scopePartial: boolean; eligibleFileName: string | null;
  fileName: string | null; summary?: string | null; findings?: AiFindingView[] }`,
  `AiFindingView = { severity, section, location, problem, premise, suggestion }`.
- Produz: `AiReviewsService.isRequiredSql` (expressão SQL reutilizada no `CARD_SELECT`):
  `pd.ai_review_enabled AND a.first_delivered_at IS NULL AND EXISTS (premissa PREMISES READY não excluída do projeto)
  AND dt.code IN ('PRE-SOLUCAO','PPI')`.
- Produz: `AiReviewsService.expireStale(manager, activityId?: string): Promise<number>` — UPDATE para `FAILED`
  `TIMEOUT` das linhas `QUEUED`/`PROCESSING` com `requested_at < now() - interval '30 minutes'`; notifica
  admins (`kind: 'AI_REVIEW_FAILED'`). Chamado no `GET`, antes de `DELIVER` em `transition`, e pelo serviço (T7).
- Produz: `ActivitiesService.transition(id, dto, user, opts?: { source?: 'AI_REVIEW' })` — com `source`, o
  evento `activity_events.data` recebe `{ source: 'AI_REVIEW' }`.
- Arquivo elegível: último `files` SUBMISSION READY não excluído da revisão atual com extensão da lista da
  Restrição global, por `created_at DESC`.
- Auditoria: `ai_review.request`, `ai_review.retry`, `ai_review.waive` (com `reason`).

- [ ] **Passo 1: testes e2e que falham** (`ai-reviews.e2e-spec.ts`, mesmo padrão de setup de `flow.e2e-spec.ts`):
  1. Com premissa e `aiReviewEnabled`, executor inicia, sobe `.xlsm`, tenta `DELIVER` → erro de negócio com
     código `AI_REVIEW_REQUIRED` (mesmo status HTTP que `SUBMISSION_REQUIRED` já devolve).
  2. `POST ai-review` → 201 `QUEUED`; segundo `POST` → 409 `AI_REVIEW_ALREADY_USED`; **dois POST em paralelo
     (`Promise.all`) → exatamente um 201** e uma linha no banco.
  3. Sem `.xlsm` (só `.pdf` na Pré-Solução) → `AI_REVIEW_FILE_MISSING`.
  4. Projeto sem premissa → `GET` mostra `required: false` e `DELIVER` passa.
  5. Linha marcada `DONE` direto no banco → `DELIVER` passa; após `REJECT` (REV01) `DELIVER` passa sem nova análise.
  6. `requested_at` 31 min atrás → `GET` devolve `FAILED`/`TIMEOUT`; executor `POST retry` → 403; admin
     `retry` → `QUEUED`; admin `waive` sem motivo → 400; com motivo → `WAIVED` e `DELIVER` passa.
  7. `FAILED`/`FILE_UNREADABLE` → executor sobe outro arquivo e `POST` reabre a mesma linha (`attempts = 0`,
     `fileId` novo).
  8. Executor de outra empresa: `GET`/`POST` → 404. Admin `GET` com linha `DONE` + findings → resposta sem
     `findings`.
  9. Admin `POST waive` sem linha existente → cria `WAIVED`.
  E em `isolation.e2e-spec.ts`, listar `GET|POST /activities/:id/ai-review` como rotas de PARTNER.
- [ ] **Passo 2:** `npm run test:e2e -- ai-reviews isolation` → FALHA.
- [ ] **Passo 3:** implementar. No `CARD_SELECT`: `LEFT JOIN ai_reviews ar ON ar.activity_id = a.id` e as
  colunas `ai_review_required`, `ai_review_status`; `contextOf` passa a usá-las. O INSERT do POST é
  `INSERT … ON CONFLICT (activity_id) DO NOTHING RETURNING id` (vazio → 409). Detalhe da atividade (`get`)
  ganha `aiReview: { required, status }` para o front.
- [ ] **Passo 4:** `npm run test:e2e -- ai-reviews isolation flow activities` e `npm test` → PASSA.
- [ ] **Passo 5: Conferir.**

### Task 5: Leitura do arquivo no storage e conversão do Excel

**Arquivos:**
- Modificar: `api/src/modules/files/storage/storage.driver.ts` (+ `getObject`), `s3.driver.ts`,
  `local.driver.ts`
- Criar: `api/worker-tools/convert_report.py`, `api/src/worker/report-converter.ts`
- Teste: `api/src/worker/report-converter.spec.ts`

**Interfaces:**
- Produz: `StorageDriver.getObject(key: string): Promise<Buffer>`.
- Produz: `matchesSheet(sheetName: string, patterns: string[]): boolean` (puro) e
  `interface ReportConverter { toPdf(xlsx: Buffer, sheets: string[]): Promise<Buffer> }`,
  `LibreOfficeConverter` (chama `soffice --headless --invisible --norestore` executando
  `convert_report.py <entrada> <saída> <json-das-abas>` num diretório temporário por análise, timeout 5 min) e
  `FakeConverter` (devolve um PDF mínimo fixo). Erro de conversão → `class FileUnreadableError extends Error`.
- `convert_report.py` (Python UNO): abre com `Hidden=True`, `MacroExecutionMode=0`; para cada aba, visível se
  `matchesSheet`, oculta caso contrário (nunca remove abas — remover recalcularia fórmulas para `#REF!`); se
  nenhuma aba casar → sai com código 3 (vira `FileUnreadableError`); exporta com o filtro `calc_pdf_Export`.

- [ ] **Passo 1: testes que falham** — `matchesSheet('GABINETE T11', ['GABINETE*']) === true`,
  `matchesSheet('gabinete t11', ['GABINETE*']) === true`, `matchesSheet('LPU HUAWEI', DEFAULT) === false`,
  `matchesSheet('Capa', ['Capa']) === true`, `matchesSheet('Capa 2', ['Capa']) === false`.
- [ ] **Passo 2:** `npx jest src/worker` → FALHA.
- [ ] **Passo 3:** implementar `matchesSheet`, `getObject` nos dois drivers e o conversor.
- [ ] **Passo 4:** `npx jest src/worker` → PASSA.
- [ ] **Passo 5: verificação manual com o exemplo real** (precisa do LibreOffice instalado na máquina ou rodar
  dentro da imagem da Tarefa 7): converter
  `C:\Users\ItamarAugustoSilvaRi\Downloads\UTU_PPI_MG_MG591426_NEW_L700_L1800_MIMO_L2100_MIMO_N3500_2025_12_18_REV00_NAC\UTU_MG_PRE_SOLUTION_VIVO_NEW_L700_L1800_MIMO_L2100_MIMO_N3500_REV01.xlsm`
  com as abas padrão. Esperado: PDF com Capa, Energia, Tabela de Carregamento e o diagrama de RF/BBU; **sem**
  páginas das abas LPU/Database/BASE; abrir e olhar.
- [ ] **Passo 6: Conferir.**

### Task 6: Montagem do pedido à IA e cliente Claude

**Arquivos:**
- Criar: `api/src/worker/scope-sheet.ts`, `api/src/worker/review-prompt.ts`, `api/src/worker/findings-schema.ts`,
  `api/src/worker/ai-client.ts`
- Modificar: `api/package.json` (+ `@anthropic-ai/sdk`, + `yauzl` e `@types/yauzl`)
- Teste: `api/src/worker/scope-sheet.spec.ts`, `api/src/worker/findings-schema.spec.ts`

**Interfaces:**
- Produz: `buildScopeSheet(site: { siteCode; clientCode; name; uf; city; address; latitude; longitude;
  towerOwner; scopeName: string | null; scopeDetail: string | null }): { text: string; partial: boolean }` —
  texto "Rótulo: valor" por linha; `partial = !scopeDetail?.trim()`.
- Produz: `FINDINGS_JSON_SCHEMA` (objeto JSON Schema, `additionalProperties: false`):
  `{ summary: string, findings: Array<{ severity: 'IMPORTANT'|'RECOMMENDED', section: string, location: string,
  problem: string, premise: string|null, suggestion: string }> }` e
  `parseFindings(raw: unknown): ParsedReview` que valida e **força `IMPORTANT`** em `section === 'Escopo da tarefa'`
  (§6.5); máximo 60 findings (descarta o excedente).
- Produz: `REVIEW_SYSTEM_PROMPT` (texto fixo em `review-prompt.ts`) cobrindo: papel (pré-revisor de engenharia de
  telecom), as duas camadas de escopo (§6.5, com a seção "Escopo da tarefa" e o "confirme com o escopo vigente"),
  só apontar o que contradiz/falta segundo as premissas, citar seção das premissas e aba/página, não inventar,
  itens de responsabilidade da Vivo só quando o documento contradiz o pacote, português, IMPORTANT × RECOMMENDED,
  nenhuma sugestão = lista vazia. Para a Pré-Solução, lembrar que o PDF veio das abas do Excel.
- Produz: `interface AiClient { review(input: ReviewInput): Promise<{ parsed: ParsedReview; model: string;
  inputTokens: number; outputTokens: number }> }`, onde `ReviewInput = { deliverableName: string;
  document: { name: string; pdf: Buffer }; premises: { name: string; pdf: Buffer }[];
  attachments: { name: string; kind: 'pdf' | 'image'; mediaType: string; data: Buffer }[];
  scopeSheet: string }`. `AnthropicAiClient`: sobe documentos e imagens pela Files API, monta a mensagem
  (premissas → anexos → ficha do site → documento por último, depois a instrução), structured output com
  `FINDINGS_JSON_SCHEMA`, apaga os arquivos da Files API ao final (`finally`). `stop_reason` `refusal` ou JSON
  inválido → `class AiReviewError`. `FakeAiClient`: zero findings se o nome do documento contém `SEM_SUGESTOES`,
  senão 2 findings fixos (um "Escopo da tarefa").
- Limites do pacote de entrada (decisão do construtor, fixados aqui): até 10 PDFs e 40 imagens
  (`jpg`/`jpeg`/`png`), arquivo > 30 MB ignorado; `.zip` aberto com `yauzl`, só imagens, mesmo limite total.

- [ ] **Passo 1: testes que falham** — `buildScopeSheet` com `scopeDetail` `null` → `partial: true` e texto
  contendo `Sigla: UTU` e `UF: MG`; com detalhe → `partial: false` e as linhas do detalhe presentes;
  `parseFindings` rejeita severidade desconhecida, força IMPORTANT na seção de escopo, corta em 60, aceita
  lista vazia.
- [ ] **Passo 2:** `npx jest src/worker` → FALHA.
- [ ] **Passo 3:** implementar (ler a skill `claude-api` antes do `AnthropicAiClient`).
- [ ] **Passo 4:** `npx jest src/worker && npm run typecheck` → PASSA.
- [ ] **Passo 5: Conferir.**

### Task 7: Serviço de análise (fila, processamento, entrega automática, deploy)

**Arquivos:**
- Criar: `api/src/worker/worker.module.ts`, `api/src/worker/ai-review.processor.ts`, `api/src/worker/main.ts`,
  `api/Dockerfile.worker`
- Modificar: `api/package.json` (`"start:worker": "node dist/worker/main.js"`), `api/env.example`
  (`AI_REVIEW_DRIVER`, `ANTHROPIC_API_KEY`, `REPORT_CONVERTER=libreoffice|fake`, `WORKER_POLL_SECONDS=10`)
- Teste: `api/test/ai-review-worker.e2e-spec.ts`

**Interfaces:**
- Consome: T2–T6; `ActivitiesService.transition(..., { source: 'AI_REVIEW' })` (T4);
  `NotificationsService.notifyPartner/notifyAdmins/flush`; `AuditService.record`.
- Produz: `AiReviewProcessor.processNext(): Promise<'idle' | 'done' | 'failed' | 'retry'>` — em transação:
  `expireStale`, depois `SELECT … FROM ai_reviews WHERE status = 'QUEUED' AND (next_attempt_at IS NULL OR
  next_attempt_at <= now()) ORDER BY requested_at FOR UPDATE SKIP LOCKED LIMIT 1`, marca `PROCESSING`,
  `attempts + 1`, `locked_until = now() + 20 min`, `started_at`. Fora da transação: baixa, converte (só
  Pré-Solução), monta ficha/anexos/premissas, chama a IA. Resultado:
  - `FileUnreadableError` → `FAILED`/`FILE_UNREADABLE` imediato (sem nova tentativa); avisa executor e admins.
  - `AiReviewError` ou erro de rede: se `attempts < 3` → volta `QUEUED` com `next_attempt_at = now() +
    attempts² min`; senão `FAILED`/`AI_ERROR`, avisa admins.
  - Sucesso → grava `DONE`, findings, `summary`, `scope_snapshot`, `scope_partial`, `premises_file_ids`, tokens,
    `model`; notifica o executor (sino + e-mail, `kind: 'AI_REVIEW_DONE'`, link `/parceiro/atividades/<id>`).
- Entrega automática (§6.6), só com **zero** findings, numa chamada separada após gravar `DONE`: monta `ClsUser`
  a partir do usuário `requested_by` (tabela `users`, com `partner_id`) e chama
  `transition(activityId, { action: DELIVER, expectedState: IN_PROGRESS }, user, { source: 'AI_REVIEW' })`
  **somente se**: a tarefa está `IN_PROGRESS`; `requested_by` é PARTNER e seu `partner_id` é o executor atual; o
  arquivo elegível atual é o mesmo `file_id` analisado. Se qualquer condição falhar, ou se a transição lançar
  (ex.: `DELIVERY_NOT_RELEASED`, `STALE_STATE`), não entrega e a notificação diz "Nenhuma sugestão. Entregue
  quando puder" (variante: "…quando a entrega for liberada" para `DELIVERY_NOT_RELEASED`). Com sucesso:
  `auto_delivered = true` e notificação "Nenhuma sugestão — documento entregue automaticamente".
- Notificações e e-mails seguem a regra de projeto sigiloso (I29): usar o mesmo nome/apelido que
  `ActivitiesService.announce` usa (`site_code · deliverable_name (REVnn)`), nunca o nome do projeto sigiloso.
- `main.ts`: `NestFactory.createApplicationContext(WorkerModule)`; laço `processNext()` enquanto não for `idle`,
  depois espera `WORKER_POLL_SECONDS`; SIGTERM termina o laço depois da análise em curso.
- `Dockerfile.worker`: base `node:22-bookworm-slim`; `apt-get install libreoffice-calc-nogui python3-uno
  fonts-dejavu fonts-liberation`; `npm ci && npm run build`; `CMD ["npm","run","start:worker"]`.

- [ ] **Passo 1: testes e2e que falham** (fakes: `AI_REVIEW_DRIVER=fake`, `REPORT_CONVERTER=fake`; o teste
  instancia `AiReviewProcessor` pelo módulo de teste e chama `processNext()`):
  1. Pedido com arquivo `UTU_SEM_SUGESTOES.xlsm` → `processNext()` = `'done'`, tarefa `DELIVERED`,
     `auto_delivered = true`, evento com `data.source = 'AI_REVIEW'`, notificação ao executor.
  2. Arquivo normal → `DONE` com 2 findings, tarefa continua `IN_PROGRESS`.
  3. Zero findings, mas o executor subiu outro arquivo depois do pedido → `DONE`, **não** entrega.
  4. Zero findings, mas o admin trocou o executor da tarefa → não entrega.
  5. Zero findings com a entrega não liberada (etapa em paralelo) → não entrega; notificação cita a liberação.
  6. `FakeAiClient` configurado para lançar `AiReviewError` três vezes → `retry`, `retry`, `failed`, status
     `FAILED`/`AI_ERROR` (forçar `next_attempt_at` no passado entre chamadas).
  7. Converter lança `FileUnreadableError` → `FAILED`/`FILE_UNREADABLE` na primeira.
  8. Sem nada na fila → `'idle'`.
- [ ] **Passo 2:** `npm run test:e2e -- ai-review-worker` → FALHA.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** `npm run test:e2e -- ai-review-worker ai-reviews` e `npm run lint && npm test && npm run build`
  → PASSA. `docker build -f api/Dockerfile.worker api` → imagem constrói (se Docker disponível; senão anotar).
- [ ] **Passo 5: Conferir.**

### Task 8: Front — bloco "Pré-revisão da IA" na tarefa

**Arquivos:**
- Criar: `front/src/features/ai-review/AiReviewPanel.tsx`, `front/src/features/ai-review/queries.ts`,
  `front/src/features/ai-review/types.ts`, `front/src/features/ai-review/format.ts`
- Modificar: `front/src/pages/shared/ActivityPage.tsx` (inserir o painel entre os arquivos de entrega e as ações;
  `Entregar` desabilitado com a mensagem quando `aiReview.required && status ∉ {DONE, WAIVED}`),
  `front/src/features/activities/types.ts` (`ActivityDetail.aiReview`)
- Teste: `front/src/features/ai-review/format.test.ts`

**Interfaces:**
- Consome: rotas da T4 (`AiReviewView`).
- Produz: `aiReviewHeadline(v: AiReviewView): string` (ex.: `'7 sugestões · 3 importantes · 4 recomendadas'`,
  `'Nenhuma sugestão — documento entregue automaticamente'`, `'Nenhuma sugestão'`) e
  `groupFindings(findings): { section: string; items: AiFindingView[] }[]` com "Escopo da tarefa" primeiro.
- Comportamento (executor): sem linha → botão "Pedir pré-revisão da IA" + nome do arquivo elegível + diálogo de
  confirmação com o texto exato do spec §6.1; `QUEUED`/`PROCESSING` → texto "Analisando seu documento… pode fechar
  esta tela, avisamos quando terminar" e `refetchInterval` de 15 s; `DONE` → manchete, aviso de escopo parcial se
  `scopePartial`, lista agrupada (IMPORTANTE em destaque) e "Baixar sugestões em PDF" (`window.print()` de uma
  área imprimível — sem dependência nova); `FAILED`+`FILE_UNREADABLE` → mensagem + botão para pedir de novo;
  outros `FAILED` → "A equipe Rollup foi avisada". Admin: selo de status; em `FAILED` botões "Tentar de novo" e
  "Liberar sem pré-revisão" (diálogo com motivo obrigatório); sem linha e com a trava ativa: "Pedir pré-revisão"
  e "Liberar sem pré-revisão". PMO: só o selo.
- Seguir o visual existente (`design-anti-ia`: nada de gradiente/glass; usar as variáveis de tema).

- [ ] **Passo 1: testes que falham** em `format.test.ts`: manchete com 3 IMPORTANT + 4 RECOMMENDED; manchete com
  zero e `autoDelivered`; `groupFindings` põe "Escopo da tarefa" primeiro e mantém a ordem do resto.
- [ ] **Passo 2:** `cd front && npx vitest run src/features/ai-review` → FALHA.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** `npx tsc -b && npm run lint && npm test && npm run build` → PASSA.
- [ ] **Passo 5:** com API (`AI_REVIEW_DRIVER=fake`, `REPORT_CONVERTER=fake`) e worker (`npm run start:worker`
  após build) locais, percorrer como executor e como admin nas duas larguras (desktop e celular) usando a skill
  `run`; capturar tela de cada estado.
- [ ] **Passo 6: Conferir.**

### Task 9: Front — premissas e liga/desliga na Configuração do projeto

**Arquivos:**
- Modificar: `front/src/pages/admin/projects/SettingsTab.tsx` (nova seção "Pré-revisão da IA")
- Teste: `front/src/features/ai-review/format.test.ts` (função de parse das abas)

**Interfaces:**
- Consome: rotas da T3.
- Produz: `parseSheetList(text: string): string[]` (uma aba por linha, trim, sem vazias, sem repetidas
  ignorando maiúsculas).
- Seção: lista de premissas (PDF) com enviar (reusa `features/activities/upload.ts` com `purpose: 'PREMISES'`) e
  excluir; por documento do pipeline cujo código é `PRE-SOLUCAO` ou `PPI`, um interruptor "Pré-revisão da IA"
  (gravado pelo `PUT :id/pipeline` existente); campo de texto multilinha "Abas do relatório da Pré-Solução".
  Aviso quando há interruptor ligado e nenhuma premissa: "Sem premissas cadastradas, a pré-revisão não é exigida."

- [ ] **Passo 1: teste que falha** — `parseSheetList(' Capa \n\nGABINETE*\ncapa')` → `['Capa','GABINETE*']`.
- [ ] **Passo 2:** `npx vitest run src/features/ai-review` → FALHA.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** `npx tsc -b && npm run lint && npm test && npm run build` → PASSA; conferir a seção no
  navegador.
- [ ] **Passo 5: Conferir.**

### Task 10: Documentação, implantação e validação com documentos reais

**Arquivos:**
- Modificar: `docs/DECISOES.md`, `README.md` (seção "Serviço de análise (pré-revisão da IA)")

- [ ] **Passo 1:** em `DECISOES.md`, uma linha por decisão do spec §5 e §6 (regra uma-por-tarefa, só antes da
  primeira entrega, botão, falhas, vigia de 30 min, poderes do admin, troca de executor, escopo em duas camadas,
  entrega automática, premissas por projeto como arquivos PREMISES, abas ocultadas e não removidas).
- [ ] **Passo 2:** no README, o roteiro do Railway: novo serviço a partir do repositório, raiz `api`,
  Dockerfile `Dockerfile.worker`, variáveis (`DATABASE_URL`, `DATABASE_SSL`, `STORAGE_DRIVER=s3` + as de R2,
  `MAIL_DRIVER`/`RESEND_API_KEY`/`MAIL_FROM`, `APP_URL`, `ANTHROPIC_API_KEY`, `AI_REVIEW_DRIVER=anthropic`,
  `REPORT_CONVERTER=libreoffice`), 1 réplica; migrations continuam pelo GitHub Actions.
- [ ] **Passo 3: validação real (pede a chave da Anthropic — o usuário executa ou fornece a chave localmente;
  custa poucos reais):** com o worker local em `AI_REVIEW_DRIVER=anthropic`, projeto de teste com
  `Premissas NE_rev01.pdf` e `Premissas NE - Resumo_rev01.pdf`
  (`C:\Users\ItamarAugustoSilvaRi\Desktop\NG\Vivo WR\Huawei`), um site com escopo de expansão N3500, rodar a
  Pré-Solução UTU (`.xlsm`) e a PPI UTU (`.pdf`). Entregar ao usuário as sugestões das duas para ele julgar se
  estão corretas e úteis; ajustar `REVIEW_SYSTEM_PROMPT` conforme o retorno (sem mudar o fluxo).
- [ ] **Passo 4:** rodar tudo: `cd api && npm run lint && npm test && npm run test:e2e && npm run build` e
  `cd front && npx tsc -b && npm run lint && npm test && npm run build` → PASSA; depois a skill `code-review`.
- [ ] **Passo 5: Conferir** e avisar o usuário do que precisa ser feito no Railway e na Anthropic (conta + chave).
