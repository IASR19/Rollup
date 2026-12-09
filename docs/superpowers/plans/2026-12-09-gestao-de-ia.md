# Gestão de IA — Plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans para executar tarefa por tarefa. Passos com checkbox (`- [ ]`).

**Objetivo:** o admin ganha o menu "Gestão de IA" (modelo, saldo, gasto, projeções, efetividade e rankings), e a
pré-revisão da IA passa a valer para qualquer tipo de atividade do Catálogo marcado como capaz.

**Arquitetura:** o worker grava um lançamento de custo por chamada à IA (`ai_usage_entries`), calculado na hora
com a tabela de preços de `app_settings`. Também grava um tema por sugestão (`ai_finding_topics`) e o executor e
a empresa de cada análise. Um módulo novo da API, `ai-admin` (só ADMIN), agrega tudo em SQL na hora da leitura;
as contas que não são SQL ficam em funções puras (`ai-admin.rules.ts`). As constantes fixas de Pré-Solução/PPI
passam a ser colunas de `deliverable_types`.

**Stack:** NestJS 11 + TypeORM + PostgreSQL; `@anthropic-ai/sdk`; React 19 + MUI 7 + TanStack Query + Recharts.

**Spec:** `docs/superpowers/specs/2026-12-09-gestao-de-ia-design.md`. Leia junto; as seções §6.x são citadas
abaixo. Depende do que já existe da pré-revisão (`docs/superpowers/plans/2026-12-08-pre-revisao-ia.md`).

## Restrições globais

- **Nunca commitar nem dar push** (o usuário faz). Nunca criar ou trocar branch. Os passos "Conferir"
  substituem o commit.
- **Dinheiro em micro-dólares inteiros** (US$ 1 = 1.000.000) em todas as colunas e respostas da API. Colunas
  `bigint` voltam do `pg` como string: converter com `Number()` ao ler. O front converte para exibir.
- **Preço = micro-dólares por milhão de tokens.** `custo = round((in×pIn + cw×pCw + cr×pCr + out×pOut) / 1e6)`.
- **Datas e meses no fuso `America/Sao_Paulo`**, como `PeriodDto`. Um lançamento às 23:30 de 31/12 (horário de
  Brasília) é de dezembro.
- **Modelo padrão:** `claude-opus-5-5`. A lista selecionável fica em `AI_MODELS` (Tarefa 1). Ninguém mais
  escreve o id do modelo no código.
- **Preços padrão** (US$ por milhão de tokens, confirmar na página de preços da Anthropic, Tarefa 5):
  `claude-opus-5-5` entrada 4, escrita de cache 5, leitura de cache 0,20, saída 20;
  `claude-sonnet-5-5` entrada 2, escrita de cache 2,50, leitura de cache 0,10, saída 10.
  **Claude Haiku 5.5 fica fora da lista:** a documentação da Anthropic diz que um pedido com `fallbacks` dá 400
  nesse modelo, e a chamada não muda (§6.3). Além disso, o preço dele é em faixas (≤ 100 mil tokens / acima),
  e a tabela de 4 preços não representa isso.
- **Extensões que a IA pode analisar:** `pdf`, `xlsx`, `xlsm` (`AI_FILE_EXTENSIONS`). Planilha → conversor com
  as abas do tipo; sem abas no tipo, todas as abas visíveis. PDF → direto.
- **Rotas `/ai-admin/*` só ADMIN.** O controller usa `@RequireAdmin()` sem `OVERSIGHT_READ`. O PMO e o PARTNER
  recebem 403.
- **O admin nunca recebe o texto das sugestões** (`problem`, `premise`, `suggestion`, `location`, `summary`). Só
  temas, seções e contagens.
- **Nenhum conteúdo de documento em log.** O tema também não vai para o log.
- **Auditoria** (`AuditService.record`): `ai_settings.update` (campos), `ai_topup.create`, `ai_topup.delete`
  (com `reason`), `ai_topic.rename` (`from`, `to`), `ai_topic.merge` (`intoId`, `moved`) e
  `deliverable_type.update` (passa a incluir `aiProjectsChanged`).
- Textos de tela em pt-BR; nomes de código em inglês. Visual: seguir a skill `design-anti-ia` e, nos gráficos,
  a skill `dataviz`; reusar o padrão de `front/src/features/overview/charts.tsx` (Recharts).
- Registrar as decisões novas em `docs/DECISOES.md` (a partir de I91).

## Foco da revisão

1. **Executor que trocou de empresa:** as análises antigas continuam na empresa antiga no filtro e no ranking
   (teste na Tarefa 7).
2. **Renomear tema para um nome que só difere por acento ou maiúscula** ("Disjuntor" × "disjuntor") → 409 com a
   mensagem do spec (teste na Tarefa 7).
3. **A IA respondeu com o modelo reserva**, que não está na tabela: o lançamento usa o preço do modelo
   configurado, sai marcado `price_estimated`, e a Visão geral lista o modelo sem preço (testes nas Tarefas 6
   e 7).
4. **Capacidade desligada com análise na fila:** a tarefa deixa de exigir a pré-revisão na hora (`DELIVER`
   passa), e a análise que já estava na fila continua rodando (teste na Tarefa 4).
5. **Virada do mês:** um lançamento às 23:30 de 31/12 em Brasília (já 1º/01 em UTC) conta em dezembro no gasto
   do mês, no gasto por dia e no filtro de período (teste na Tarefa 7).

---

### Task 1: Regras puras de custo, projeção, tema e ranking

**Arquivos:**
- Criar: `api/src/modules/ai-admin/ai-admin.rules.ts`
- Teste: `api/src/modules/ai-admin/ai-admin.rules.spec.ts`

**Interfaces (produz, usadas pelas Tarefas 2, 5, 6 e 7):**
```ts
export interface ModelPrice { inputMicroUsd: number; cacheWriteMicroUsd: number; cacheReadMicroUsd: number; outputMicroUsd: number } // por milhão de tokens
export type PriceTable = Record<string, ModelPrice>;
export interface TokenUsage { inputTokens: number; cacheWriteTokens: number; cacheReadTokens: number; outputTokens: number }
export const AI_MODELS: readonly { id: string; label: string }[];  // Opus 5.5 ("Claude Opus 5.5"), Sonnet 5.5 ("Claude Sonnet 5.5")
export const DEFAULT_AI_MODEL = 'claude-opus-5-5';
export const DEFAULT_AI_PRICES: PriceTable;                        // valores das Restrições globais
export const AI_FILE_EXTENSIONS = ['pdf', 'xlsx', 'xlsm'] as const;
export const SPREADSHEET_EXTENSIONS = ['xlsx', 'xlsm'] as const;
export const TOPIC_MAX = 80;
export const DEFAULT_RANKING_MIN_DOCS = 3;
export function costMicroUsd(usage: TokenUsage, price: ModelPrice): number;
export function priceFor(responded: string, configured: string, prices: PriceTable): { price: ModelPrice | null; estimated: boolean };
export function monthWindow(month: string, today: string): { from: string; to: string; daysInMonth: number; elapsedDays: number };
export function paceProjectionMicroUsd(monthSpent: number, elapsedDays: number, daysInMonth: number): number;
export function pendingProjectionMicroUsd(monthSpent: number, pending: { typeId: string; count: number }[], avgByType: Record<string, number>, overallAvg: number | null): number | null;
export function overBalanceMicroUsd(projections: (number | null)[], monthSpent: number, balance: number): number | null;
export function normalizeTopicName(name: string): string;
export function cleanTopic(raw: string, fallback: string): string;
export interface PersonRow { partnerId: string; partnerName: string; companyName: string | null; docs: number; important: number; recommended: number; zeroDocs: number }
export interface RankedPerson extends PersonRow { importantPerDoc: number; recommendedPerDoc: number; zeroPct: number }
export function rankPeople(rows: PersonRow[], kind: 'worst' | 'best', minDocs: number): { items: RankedPerson[]; excluded: number };
```
Semântica:
- `priceFor`: preço do modelo que respondeu (`estimated: false`). Sem esse preço, o do configurado
  (`estimated: true`). Sem nenhum dos dois, `{ price: null, estimated: true }`, e o custo é 0.
- `monthWindow('2026-12', '2026-12-09')` → `{ from: '2026-12-01', to: '2026-12-31', daysInMonth: 31,
  elapsedDays: 9 }`. Mês passado → `elapsedDays = daysInMonth`. Mês futuro → 0.
- `paceProjection`: `elapsedDays = 0` → 0. Caso contrário `round(monthSpent / elapsedDays × daysInMonth)`.
- `pendingProjection` = `monthSpent + Σ count × (avgByType[typeId] ?? overallAvg)`. Se algum tipo com
  `count > 0` ficar sem média e `overallAvg` for `null`, devolve `null` ("sem histórico").
- `overBalance` = `max(projeções não nulas) − monthSpent − balance`, quando maior que 0; senão `null`.
- `normalizeTopicName`: sem acento (NFD sem marcas), minúsculo, espaços seguidos viram um, `trim`.
- `cleanTopic`: tira espaços sobrando, corta em `TOPIC_MAX`. Se ficar vazio, usa o `fallback` cortado.
- `rankPeople`: fica de fora quem tem `docs < minDocs` (conta em `excluded`). Ordem `worst`:
  `importantPerDoc` desc, depois a % com ajuste desc (`1 − zeroPct`), depois `docs` desc, depois `partnerName`
  asc. Ordem `best`: `importantPerDoc` asc, depois `zeroPct` desc, depois `docs` desc, depois `partnerName` asc.
  `zeroPct` vai de 0 a 1.

- [ ] **Passo 1: testes que falham.**
  - `costMicroUsd({inputTokens:100_000, cacheWriteTokens:0, cacheReadTokens:0, outputTokens:10_000},
    DEFAULT_AI_PRICES['claude-opus-5-5']) === 600_000` (US$ 0,40 + US$ 0,20).
  - Arredondamento: 1 token de entrada no Opus → 4.
  - `priceFor('claude-opus-5', 'claude-opus-5-5', DEFAULT_AI_PRICES)` → preço do Opus 5.5 com
    `estimated: true`.
  - `monthWindow` nos três casos (corrente, passado, futuro) e em fevereiro de 2028 (29 dias).
  - `paceProjection(17_600_000, 9, 31) === 60_622_222`; com 0 dias → 0.
  - `pendingProjection(10, [{typeId:'a',count:2},{typeId:'b',count:1}], {a:5}, 7) === 27`.
  - Mesma conta sem `overallAvg` → `null`; lista de pendentes vazia → `monthSpent`.
  - `overBalance([50, null, 80], 10, 60) === 10`; com saldo 100 → `null`.
  - `normalizeTopicName('  Disjuntor   da BBU ÁÉ ') === 'disjuntor da bbu ae'`.
  - `cleanTopic('', 'Escopo da tarefa') === 'Escopo da tarefa'`; tema de 120 caracteres → 80.
  - `rankPeople`: ordem e desempates dos dois tipos, `excluded` com `minDocs = 3`, e empate total desfeito pelo
    nome.
- [ ] **Passo 2:** `cd api && npx jest src/modules/ai-admin` → FALHA.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** `npx jest src/modules/ai-admin` → PASSA.
- [ ] **Passo 5: Conferir** `git diff --stat`.

### Task 2: Modelo de dados e migration

**Arquivos:**
- Criar: `api/src/modules/ai-admin/entities/ai-credit-topup.entity.ts`,
  `ai-usage-entry.entity.ts`, `ai-finding-topic.entity.ts`
- Modificar: `api/src/modules/catalog/entities/catalog.entities.ts` (`DeliverableType`, `AppSetting`),
  `api/src/modules/ai-reviews/entities/ai-review.entity.ts`, `ai-review-finding.entity.ts`,
  `api/src/modules/projects/entities/project.entities.ts` (remove `aiReportSheets`),
  `api/src/modules/projects/dto/project.dto.ts` e `projects.service.ts` (remove `aiReportSheets`),
  `api/src/worker/ai-review.processor.ts` (troca `pr.ai_report_sheets` por `dt.ai_report_sheets`, só para
  continuar compilando e passando)
- Criar: `api/src/migrations/<timestamp>-AiAdmin.ts` (gerada e completada à mão)
- Teste: checagem de divergência (drift) + `api/test/projects.e2e-spec.ts` (sai o caso de `aiReportSheets`)

**Interfaces (produz):**
- **`DeliverableType`:**
  - `aiReviewCapable` (`ai_review_capable` bool, padrão false);
  - `aiFileExtensions` (`ai_file_extensions` text[], padrão `{}`);
  - `aiReportSheets` (`ai_report_sheets` text[], padrão `{}`);
  - `aiDocumentDescription` (`ai_document_description` text, aceita null);
  - `@Check('CHK_deliverable_types_ai', "NOT ai_review_capable OR (cardinality(ai_file_extensions) > 0 AND length(btrim(coalesce(ai_document_description, ''))) > 0)")`;
  - `@Check('CHK_deliverable_types_ai_ext', "ai_file_extensions <@ ARRAY['pdf','xlsx','xlsm']::text[]")`.
- **`AppSetting`:**
  - `aiModel` (`ai_model` varchar 60, padrão `'claude-opus-5-5'`);
  - `aiPrices` (`ai_prices` jsonb, padrão = `DEFAULT_AI_PRICES` serializado);
  - `usdBrlRate` (`usd_brl_rate` numeric(10,4), aceita null; a entidade lê como string e o serviço converte);
  - `aiRankingMinDocs` (`ai_ranking_min_docs` int, padrão 3), com
    `@Check('CHK_app_settings_ranking_min', 'ai_ranking_min_docs BETWEEN 1 AND 50')`.
- **`AiCreditTopup`** (`ai_credit_topups`, estende `BaseEntity`):
  - `topupDate` (`topup_date` date);
  - `amountMicroUsd` (`amount_micro_usd` bigint, `CHECK > 0`);
  - `note` (varchar 200, aceita null);
  - `deletedReason` (`deleted_reason` text, aceita null).
- **`AiUsageEntry`** (`ai_usage_entries`, estende `ImmutableEntity`; `created_at` é a data do lançamento):
  - `aiReviewId` (FK `ai_reviews`, índice `IDX_ai_usage_entries_review`);
  - `model` (varchar 60);
  - `inputTokens`, `cacheWriteTokens`, `cacheReadTokens`, `outputTokens` (int, padrão 0);
  - `costMicroUsd` (bigint);
  - `priceEstimated` (bool, padrão false);
  - índice `IDX_ai_usage_entries_created` em `created_at`.
- **`AiFindingTopic`** (`ai_finding_topics`, estende `ImmutableEntity`):
  - `name` (varchar 80);
  - `normalizedName` (varchar 80, índice único `UQ_ai_finding_topics_normalized`).
- **`AiReview`:** `partnerId` (`partner_id` uuid null, FK `partners`) e `companyId` (`company_id` uuid null,
  FK `companies`), com índices.
- **`AiReviewFinding`:** `topicId` (`topic_id` uuid null, FK `ai_finding_topics`, índice).

- [ ] **Passo 1:** escrever as entidades e alterações. Registrar as entidades novas onde as demais são
  registradas. Remover `aiReportSheets` do projeto, da DTO, do serviço e do teste e2e.
- [ ] **Passo 2:** `npm run migration:generate -- src/migrations/AiAdmin`. Na migration gerada, acrescentar o
  backfill, nesta ordem:
  1. **`PRE-SOLUCAO`:**
     - `ai_review_capable = true`;
     - extensões `{xlsm,xlsx}`;
     - abas `{Capa,SetUp,Energia,GABINETE*,"Tabela de Carregamento","DIAGRAMA DE RF E BBU*"}`;
     - descrição = o texto do item "Pré-Solução:" da seção "# Os documentos" de
       `api/src/worker/review-prompt.ts`, sem o prefixo "- Pré-Solução: ".
  2. **`PPI`:** capaz, extensões `{pdf}`, descrição = o item "PPI:", sem o prefixo.
  3. **`ai_reviews`:** `partner_id` = `activities.partner_id` atual; `company_id` = `partners.company_id` desse
     executor.
  4. **Um `ai_usage_entries` por `ai_reviews` DONE** que tenha `input_tokens`:
     - data = `finished_at`;
     - modelo = `ai_reviews.model`, ou `'claude-opus-5-5'` se for null;
     - custo com os preços de `ai_prices` do modelo, senão do Opus 5.5 (com `price_estimated` verdadeiro);
     - `input_tokens` no lugar da entrada e saída em `output_tokens`; os tokens de cache ficam 0.
  
  O `down` desfaz na ordem inversa e recria `projects.ai_report_sheets` com o padrão antigo.
- [ ] **Passo 3:** `npm run migration:run && npm run migration:generate -- src/migrations/Drift --check` → sem
  divergência. `npm run typecheck && npm test && npm run test:e2e -- projects ai-review-worker` → PASSA.
- [ ] **Passo 4: Conferir.**

### Task 3: A pré-revisão segue o tipo de atividade (API)

**Arquivos:**
- Modificar: `api/src/modules/ai-reviews/ai-reviews.service.ts`, `api/src/modules/files/files.service.ts`,
  `api/src/modules/projects/projects.service.ts`
- Teste: `api/test/ai-reviews.e2e-spec.ts`, `api/test/projects.e2e-spec.ts`

**Interfaces:**
- Consome: as colunas da Tarefa 2.
- **Sai** o `AI_REVIEW_EXTENSIONS`, e nenhuma referência a `'PRE-SOLUCAO'`/`'PPI'` fica nesses três arquivos.
- `AiReviewsService.isRequiredSql`: troca `dt.code IN (…)` por `dt.ai_review_capable`.
- `TaskRow` ganha `extensions: string[]`, vindo de `dt.ai_file_extensions`. `eligibleFile` usa essa lista. A
  mensagem `AI_REVIEW_FILE_MISSING` monta as extensões a partir dela.
- `request()` (INSERT e reabertura) e `waive()` (INSERT) gravam o executor e a empresa da tarefa no momento do
  pedido:
  - `partner_id = a.partner_id`;
  - `company_id = (SELECT company_id FROM partners WHERE id = a.partner_id)`.
  
  O `retry` não muda os dois.
- `FilesService.turnOnAiReviewOnFirstPremises`: troca `dt.code = ANY($2)` por `dt.ai_review_capable`.
- `ProjectsService`:
  - um item novo do pipeline nasce com `aiReviewEnabled = tipo.aiReviewCapable`;
  - a visão do projeto devolve `aiReviewCapable` em cada item do pipeline.

- [ ] **Passo 1: testes e2e que falham.**
  1. Um tipo novo `LAUDO` (capaz, `pdf`, com descrição) no pipeline de um projeto com premissa: o `DELIVER` sem
     análise dá `AI_REVIEW_REQUIRED`, e o `POST ai-review` com um `.pdf` dá 201.
  2. A linha criada tem `partner_id` igual ao executor da tarefa e `company_id` igual à empresa dele. Trocar a
     empresa do executor depois não muda a linha.
  3. A Pré-Solução com só `.pdf` continua dando `AI_REVIEW_FILE_MISSING`, e a mensagem cita `.xlsm ou .xlsx`.
  4. O `GET /projects/:id` mostra `aiReviewCapable: true` para PRE-SOLUCAO e `false` para um tipo não capaz.
- [ ] **Passo 2:** `npm run test:e2e -- ai-reviews projects` → FALHA.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** `npm run test:e2e -- ai-reviews projects attachments flow` e `npm test` → PASSA.
- [ ] **Passo 5: Conferir.**

### Task 4: Catálogo — capacidade de pré-revisão por tipo

**Arquivos:**
- Modificar: `api/src/modules/catalog/dto/catalog.dto.ts`, `catalog.service.ts`, `catalog.controller.ts`
- Teste: criar `api/test/catalog.e2e-spec.ts`

**Interfaces:**
- **`DeliverableTypeDto` e `UpdateDeliverableTypeDto`** ganham, todos opcionais:
  - `aiReviewCapable` (bool);
  - `aiFileExtensions` (array, cada item em `AI_FILE_EXTENSIONS`, minúsculo, sem repetir);
  - `aiReportSheets` (array de até 30 itens com 1 a 60 caracteres, sem repetir ignorando maiúsculas);
  - `aiDocumentDescription` (string `trim` de até 4000 caracteres, ou null).
- **`typeView`** devolve os quatro campos.
- **Validação**, no estado que resulta do PATCH: um tipo capaz precisa de pelo menos uma extensão e de descrição
  não vazia. Senão, `ValidationException` com as mensagens
  `{ aiFileExtensions: ['Escolha ao menos uma extensão.'] }` e/ou
  `{ aiDocumentDescription: ['Explique o documento para a IA.'] }`.
- **Efeito colateral**, na mesma transação do `update`:
  - `false → true`: `UPDATE project_deliverables SET ai_review_enabled = true` nos itens desse tipo cujo projeto
    tem premissa `PREMISES` READY não excluída;
  - `true → false`: `ai_review_enabled = false` em todos os itens desse tipo.
  
  A quantidade vai na auditoria como `aiProjectsChanged`. As análises não são apagadas.
- **Rota nova** `GET /catalog/deliverable-types/:id/ai-impact` (só ADMIN, sem `OVERSIGHT_READ`). Devolve
  `{ projects: number; openTasks: number }`:
  - `projects`: projetos com premissa READY e esse tipo no pipeline;
  - `openTasks`: atividades desses itens com `first_delivered_at IS NULL`, `deleted_at IS NULL` e estado fora
    de `NOT_APPLICABLE`/`PRE_COMPLETED`.

- [ ] **Passo 1: testes e2e que falham.**
  1. `PATCH` com `aiReviewCapable: true` sem extensão → 400 com a mensagem de extensão.
  2. Projeto com premissa e um tipo não capaz no pipeline (`ai_review_enabled` false): o `ai-impact` devolve
     `{ projects: 1, openTasks: n }`. Depois do `PATCH` que marca capaz, o item fica `aiReviewEnabled: true`, e
     outro projeto sem premissa continua `false`.
  3. Desmarcar → `ai_review_enabled = false` em todos.
  4. **Foco 4:** com uma análise `QUEUED`, desmarcar o tipo faz o `DELIVER` passar, e a linha continua `QUEUED`.
  5. O PMO recebe 403 no `PATCH` e no `ai-impact`, e lê `GET deliverable-types` com os campos novos.
- [ ] **Passo 2:** `npm run test:e2e -- catalog` → FALHA.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** `npm run test:e2e -- catalog isolation` → PASSA.
- [ ] **Passo 5: Conferir.**

### Task 5: Cliente da IA — modelo, uso de tokens, tema e descrição do documento

**Arquivos:**
- Modificar: `api/src/worker/ai-client.ts`, `api/src/worker/review-prompt.ts`,
  `api/src/worker/findings-schema.ts`
- Teste: `api/src/worker/ai-client.spec.ts`, `api/src/worker/findings-schema.spec.ts`

**Interfaces:**
- Consome: `TokenUsage`, `TOPIC_MAX`, `cleanTopic` e `DEFAULT_AI_MODEL` (Tarefa 1).
- **`ReviewInput`** ganha:
  - `model: string`;
  - `documentDescription: string`;
  - `topics: string[]` (nomes dos temas existentes).
- **`ReviewResult`** passa a ser `{ parsed: ParsedReview; model: string; usage: TokenUsage }`. Somem
  `inputTokens`/`outputTokens`.
- **`AiReviewError`** ganha `usage?: TokenUsage` e `model?: string`. Quando a resposta chegou, eles são
  preenchidos em `REFUSAL`, `MAX_TOKENS`, `STOP_REASON` e `INVALID_OUTPUT` (este inclui o `parseFindings` que
  falhou, embrulhado). No `TIMEOUT` ficam sem nada.
- **`tokens(usage)`** devolve os quatro campos separados (`input_tokens`, `cache_creation_input_tokens`,
  `cache_read_input_tokens`, `output_tokens`), somados por iteração, como hoje.
- **A chamada** usa `model: input.model`. Sai o `REVIEW_MODEL`. O resto não muda: pensamento adaptativo, esforço
  alto, saída estruturada, streaming e `fallbacks: 'default'`.
- **`buildSystemPrompt(documentDescription: string): string`** substitui a constante `REVIEW_SYSTEM_PROMPT`.
  - A seção "# Os documentos" vira `# O documento` com o texto da descrição.
  - Uma seção nova, `# Tema`, entra antes de "# Resposta", com este texto:
    "Cada sugestão leva um tema: um rótulo curto (até 80 caracteres) do tipo de erro, que vale para qualquer
    site (ex.: "Disjuntor da BBU fora de 25/32 A", "Tecnologia da capa diverge da tarefa"). Não ponha no tema
    dados deste site (sigla, código, endereço, nomes). Reaproveite um tema da lista enviada quando a sugestão
    for o mesmo erro; crie um novo só quando nenhum servir."
  - O resto do texto fica igual.
- **Bloco novo na mensagem,** antes da instrução final: `Temas já usados:\n<temas>\n- …\n</temas>`. Sem temas:
  `Temas já usados: nenhum ainda.`
- **`FINDINGS_JSON_SCHEMA`:** cada item ganha `topic` (string, obrigatório, com a descrição do tema).
  `ParsedFinding.topic: string`. O `parseFindings` aplica `cleanTopic(topic, section)`.
- **`FakeAiClient`:**
  - devolve `model: input.model` e uso zerado;
  - temas fixos: "Tecnologia da capa diverge da tarefa" no item de escopo e "Bayface futuro sem legenda" no
    outro.

- [ ] **Passo 1: conferir os modelos.** Ler `shared/models.md` e `shared/error-codes.md` da skill `claude-api`
  e a página de preços e de refusals/fallback indicada em `shared/live-sources.md`. Confirmar:
  - os preços padrão das Restrições globais;
  - se `claude-sonnet-5-5` aceita `fallbacks: 'default'` com `server-side-fallback-2026-07-01`, além de
    `thinking: adaptive`, `effort: 'high'` e `output_config.format`.
  
  Se o Sonnet não aceitar algum deles, ele sai de `AI_MODELS` e de `DEFAULT_AI_PRICES` (Tarefa 1). Anotar o
  resultado no relatório.
- [ ] **Passo 2: testes que falham.**
  - O stub do SDK recebe `model: 'claude-sonnet-5-5'` quando `input.model` é esse.
  - Uso com iterações e cache → os quatro números separados.
  - `stop_reason: 'refusal'` → `AiReviewError` com `usage` e `model`.
  - JSON inválido → `INVALID_OUTPUT` com `usage`.
  - O system prompt contém a descrição passada e não contém "Pré-Solução: relatório feito no Excel".
  - O bloco de temas lista os nomes, ou diz "nenhum ainda".
  - `parseFindings`: sem `topic` → rejeita; `topic` vazio → `section`; tema longo → 80 caracteres.
- [ ] **Passo 3:** `npx jest src/worker` → FALHA.
- [ ] **Passo 4:** implementar.
- [ ] **Passo 5:** `npx jest src/worker && npm run typecheck` → PASSA. Os erros de tipo no
  `ai-review.processor.ts` ficam para a Tarefa 6. Se o typecheck do pacote todo quebrar só por isso, ajustar
  o mínimo no processador, sem lógica nova.
- [ ] **Passo 6: Conferir.**

### Task 6: Worker — modelo por análise, lançamentos de custo, temas e conversão pelo tipo

**Arquivos:**
- Criar: `api/src/modules/ai-reviews/ai-topics.ts`
- Modificar: `api/src/worker/ai-review.processor.ts`, `api/worker-tools/convert_report.py`,
  `api/src/worker/report-converter.ts`
- Teste: `api/test/ai-review-worker.e2e-spec.ts`, `api/src/worker/report-converter.spec.ts`

**Interfaces:**
- Consome: Tarefas 1, 2 e 5.
- Produz, em `ai-topics.ts`, para a Tarefa 7 e o worker:
  - `topTopicNames(manager: EntityManager, limit = 200): Promise<string[]>`: os mais usados em findings dos
    últimos 12 meses (pelo `created_at` do finding), desempate por nome;
  - `resolveTopicIds(manager: EntityManager, names: string[]): Promise<Map<string, string>>`: chave =
    `normalizeTopicName(name)`. Faz `INSERT … ON CONFLICT (normalized_name) DO NOTHING` e depois um `SELECT`.
    O nome gravado é o primeiro que chegou.
- **Leitura das configurações,** a cada `processNext()` depois do `claim`: `SELECT ai_model, ai_prices FROM
  app_settings WHERE id = 1`. Sem a linha, valem `DEFAULT_AI_MODEL` e `DEFAULT_AI_PRICES`. O modelo vai em
  `ReviewInput.model`.
- **`prepare`** lê do tipo `dt.ai_report_sheets` e `dt.ai_document_description`, e do arquivo `f.extension`.
  Some o `SPREADSHEET_DELIVERABLE`.
  - Extensão em `SPREADSHEET_EXTENSIONS` → `converter.toPdf(raw, sheets)`.
  - `pdf` → confere `isPdf`.
  - Outra extensão → `FileUnreadableError`.
  - Envia `topics: await topTopicNames(…)`.
- **`recordUsage(job, model, usage, settings)`:** um `INSERT` em `ai_usage_entries` com
  `costMicroUsd(usage, priceFor(model, settings.aiModel, prices))` e `price_estimated`.
  - Roda fora da trava do lease, assim que a IA responde, e também no `catch` quando o erro tem `usage`.
  - Se esse `INSERT` falhar: `logger.warn` (sem conteúdo) e a análise segue.
- **`recordDone`:**
  - `findings` com `topic_id` de `resolveTopicIds`, na mesma transação;
  - `input_tokens` = entrada + escrita de cache + leitura de cache; `output_tokens` = saída; `model` = o que
    respondeu.
- **`convert_report.py`:** lista de padrões vazia → não mexe na visibilidade e exporta as abas visíveis. Saída
  com código 3 só quando a lista **não** está vazia e nenhuma aba casa.

- [ ] **Passo 1: testes e2e que falham** (`AI_REVIEW_DRIVER=fake`, `REPORT_CONVERTER=fake`).
  1. Análise concluída → 1 linha em `ai_usage_entries` com o `model` configurado em `app_settings` e
     `price_estimated = false`.
  2. Trocar `app_settings.ai_model` para `claude-sonnet-5-5` antes do próximo `processNext()` → o fake recebe
     esse modelo (o teste injeta um `FakeAiClient` que registra o `input.model`).
  3. **Foco 3:** fake que responde `model: 'claude-opus-5'` → `price_estimated = true` e custo pelo preço do
     Opus 5.5.
  4. Fake que lança `AiReviewError('REFUSAL')` com `usage` → 1 lançamento, linha `FAILED`. Fake que lança
     `TIMEOUT` sem `usage` → nenhum lançamento.
  5. Findings gravados com `topic_id`. Uma segunda análise com o mesmo tema escrito com outra caixa reaproveita
     o mesmo tema. `topTopicNames` devolve o tema.
  6. Tipo de planilha sem abas configuradas → o conversor recebe `[]`. Tipo `pdf` com arquivo `.pdf` →
     o conversor não é chamado.
  7. Em `report-converter.spec.ts`, a chamada do `LibreOfficeConverter` com `[]` passa `"[]"` ao script.
- [ ] **Passo 2:** `npm run test:e2e -- ai-review-worker` → FALHA.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** `npm run test:e2e -- ai-review-worker ai-reviews` e `npm run lint && npm test && npm run
  build` → PASSA. Se o Docker estiver disponível, converter uma planilha com `[]` dentro da imagem
  (`docker build -f Dockerfile.worker -t rollup-worker-test .` e rodar o script) e anotar.
- [ ] **Passo 5: Conferir.**

### Task 7: API da Gestão de IA

**Arquivos:**
- Criar: `api/src/modules/ai-admin/ai-admin.module.ts`, `ai-admin.controller.ts`,
  `ai-admin-stats.service.ts` (visão geral, efetividade, rankings),
  `ai-admin-settings.service.ts` (configurações, recargas, temas), `dto/ai-admin.dto.ts`
- Modificar: `api/src/app.module.ts`
- Teste: criar `api/test/ai-admin.e2e-spec.ts`; modificar `api/test/isolation.e2e-spec.ts`

**Interfaces (rotas; controller `ai-admin`, `@RequireAdmin()`):**
- **`GET overview?month=YYYY-MM`** (padrão: mês corrente em Brasília) →
  ```ts
  { month; model: { id; label }; topupsMicroUsd; spentTotalMicroUsd; balanceMicroUsd; usdBrlRate: number | null;
    monthSpentMicroUsd; monthCalls; monthReviews;
    pendingProjection: { valueMicroUsd: number | null; docs: number; undatedDocs: number };
    paceProjection: { valueMicroUsd: number; elapsedDays: number; daysInMonth: number };
    overBalanceMicroUsd: number | null;            // só no mês corrente
    estimatedEntries: number; unpricedModels: string[];  // modelos de lançamentos estimados que ainda não têm preço
    dailySpend: { date: string; microUsd: number }[];    // todos os dias do mês, com zero
    byType: { typeId: string; typeName: string; microUsd: number; reviews: number }[] }
  ```
  - **Pendentes** (§6.1):
    - tarefas com `AiReviewsService.isRequiredSql` verdadeiro, `deleted_at IS NULL` e estado fora de
      `NOT_APPLICABLE`/`PRE_COMPLETED`;
    - e sem linha em `ai_reviews`, ou com linha `QUEUED`/`PROCESSING`, ou com linha `FAILED` e `error_code =
      'FILE_UNREADABLE'`;
    - e `COALESCE(replanned_date, planned_date, sla_due_date) <= fim do mês`.
    
    Sem data → conta em `undatedDocs`. A média por tipo = média do custo das análises `DONE` (soma dos
    lançamentos) nos últimos 90 dias.
- **`GET effectiveness?typeId&from&to&companyId&partnerId&page&pageSize`.** O padrão do período é o mês
  corrente. `companyId=none` filtra quem não tem empresa. Devolve:
  ```ts
  { summary: { docs; avgFindings; avgImportant; zeroPct; failed; waived };
    items: { aiReviewId; activityId; siteCode; typeName; revision; partnerName: string | null; companyName: string | null;
             finishedAt; important; recommended; autoDelivered; costMicroUsd }[];
    total; page; pageSize }
  ```
  - Só `DONE` em `items`/`summary`, pelo `finished_at` no período. `failed` e `waived` contam `FAILED` e
    `WAIVED` no mesmo período e filtros.
  - Ordem: `finished_at DESC`.
- **`GET rankings?kind=topics|worst|best&typeId&from&to&companyId&partnerId`:**
  - `topics` → `{ items: { topicId: string | null; topic: string | null; section: string; occurrences;
    docs; docsPct; important }[]; totalDocs }`. Máximo 100 itens, ordem por ocorrências desc e depois
    documentos desc. Achados sem tema são agrupados por seção, com `topic: null`.
  - `worst`/`best` → `{ items: RankedPerson[]; excluded; minDocs }`, usando `rankPeople` com
    `app_settings.ai_ranking_min_docs`. Nessas duas, o `partnerId` é ignorado.
- **`GET settings`** → `{ model; models: AI_MODELS; prices: PriceTable; usdBrlRate: number | null;
  rankingMinDocs }`.
- **`PATCH settings`**, com tudo opcional:
  - `model`: precisa estar em `AI_MODELS` e ter preço no resultado;
  - `prices`: chaves `^claude-[a-z0-9-]{1,50}$`, cada preço é um inteiro de 0 a 1e9;
  - `usdBrlRate`: número > 0 e < 100, ou null;
  - `rankingMinDocs`: de 1 a 50.
  
  Mensagens: `'Este modelo não está disponível.'` e `'Cadastre o preço do modelo escolhido.'`.
- **Recargas:**
  - `GET topups` → `{ items: { id; date; amountMicroUsd; note; createdByName; createdAt }[]; totalMicroUsd }`.
    Só as não excluídas, ordem `date DESC`.
  - `POST topups` `{ date: YYYY-MM-DD, amountMicroUsd: int 1..1e12, note?: string ≤ 200 }`.
  - `DELETE topups/:id` com corpo `{ reason: 3..500 }` → exclusão lógica com `deleted_reason`, resposta 204.
- **Temas:**
  - `GET topics` → `{ items: { id; name; uses; lastUsedAt }[] }`, ordem por usos desc.
  - `PATCH topics/:id` `{ name: 2..80 }` → `ConflictException` com
    `'Já existe um tema com esse nome — use Juntar'` quando o nome normalizado já é de outro tema.
  - `POST topics/:id/merge` `{ intoId }`: numa transação, troca o `topic_id` das findings e apaga o tema de
    origem. Juntar no mesmo id → 400.
- **Nenhuma resposta** destas rotas tem `problem`, `premise`, `suggestion`, `location` ou `summary`.

- [ ] **Passo 1: testes e2e que falham.** Montar os dados direto no banco, com o helper de inserção da pré-revisão
  ou SQL: análises `DONE` com findings e temas e lançamentos.
  1. A visão geral de 2026-12: o saldo é a soma das recargas menos a soma dos lançamentos, e o gasto no mês e o
     `dailySpend` estão certos.
  2. **Foco 5:** um lançamento com `created_at = '2027-01-01T02:30:00Z'` conta em dezembro, não em janeiro.
  3. Pendentes: uma tarefa com `planned_date` no mês entra; uma sem data conta em `undatedDocs`; uma
     `NOT_APPLICABLE` não entra.
  4. **Foco 3:** um lançamento estimado de `claude-opus-5` → `unpricedModels: ['claude-opus-5']`. Depois de um
     `PATCH` com o preço dele, a lista fica vazia.
  5. Efetividade: médias, `zeroPct`, `failed` e `waived`. `allKeys(body)` não tem `problem`, `suggestion`,
     `premise` nem `summary`.
  6. **Foco 1:** o executor X tinha 3 análises na empresa A e mudou para a empresa B. O ranking filtrado pela
     empresa A mostra X com 3 documentos; filtrado pela B, não mostra.
  7. Rankings `worst`/`best`: a ordem e o `excluded` com mínimo 3. Com mínimo 2 depois do `PATCH`, entra mais
     um executor.
  8. Ranking `topics`: o mesmo tema em dois documentos → `occurrences`, `docs` e `docsPct`. Um achado sem tema
     aparece agrupado pela seção.
  9. **Foco 2:** renomear "Disjuntor fora" para "disjuntor  FORA" quando o tema "Disjuntor fora" já existe
     → 409 com a mensagem exata. Juntar move as findings e apaga o tema de origem.
  10. Recargas: excluir sem motivo → 400; com motivo → some da lista e do saldo, e a auditoria
      `ai_topup.delete` traz o `reason`.
  11. `PATCH settings` com `model: 'claude-haiku-5-5'` → 400.
  
  Em `isolation.e2e-spec.ts`, na lista de URLs que o PMO recebe 403, acrescentar `/ai-admin/overview`,
  `/ai-admin/effectiveness`, `/ai-admin/rankings?kind=topics`, `/ai-admin/settings`, `/ai-admin/topups` e
  `/ai-admin/topics`. Não entram em `PARTNER_ROUTES` nem em `PMO_ROUTES`.
- [ ] **Passo 2:** `npm run test:e2e -- ai-admin isolation` → FALHA.
- [ ] **Passo 3:** implementar. A agregação é SQL na hora. Se o plano de execução mostrar necessidade, criar
  índices na migration da Tarefa 2.
- [ ] **Passo 4:** `npm run test:e2e -- ai-admin isolation` e `npm run lint && npm test` → PASSA.
- [ ] **Passo 5: Conferir.**

### Task 8: Front — menu, Visão geral e Configuração

**Arquivos:**
- Criar:
  - `front/src/features/ai-admin/types.ts` e `queries.ts`;
  - `front/src/features/ai-admin/format.ts` e `format.test.ts`;
  - `front/src/pages/admin/ai/AiAdminPage.tsx`, `OverviewTab.tsx` e `AiSettingsTab.tsx`.
- Modificar: `front/src/App.tsx` (rota `admin/ia`, dentro do bloco ADMIN, com carregamento sob demanda) e
  `front/src/components/shells/AppShell.tsx`. No item novo, `to: '/admin/ia'`, rótulo `'Gestão de IA'`,
  ícone `Cpu` do lucide, depois de "Financeiro". O filtro do `NAV.PMO` também tira `/admin/ia`.

**Interfaces:**
- Consome: as rotas da Tarefa 7.
- **Produz em `format.ts`:**
  - `formatUsd(micro: number): string` → `'US$ 82,40'`, `'US$ 0,0035'` quando é menos de 1 centavo e maior
    que zero, e `'US$ 0,00'` no zero;
  - `formatBrl(micro: number, rate: number | null): string | null` → `'≈ R$ 451'` (sem centavos) ou null;
  - `parseUsd(text: string): number | null` → micro-dólares, aceitando `'82,40'`, `'82.40'`, `'1.234,5'` e
    `'US$ 10'`, e null quando o texto é inválido ou ≤ 0;
  - `pricePerMillion(micro: number): string` → `'4,00'`.
- **Página com abas** "Visão geral", "Efetividade", "Rankings" e "Configuração". A aba fica na URL
  (`?aba=…`). Efetividade e Rankings mostram "Em construção" até a Tarefa 9.
- **Visão geral:**
  - quatro números, com os textos do mock em §6.1;
  - seletor de mês, que volta até o mês da primeira recarga ou do primeiro lançamento;
  - o aviso de saldo só quando `overBalanceMicroUsd`;
  - o aviso "Gasto estimado: chamadas sem resposta (tempo esgotado, rede) não entram; pode ficar um pouco
    abaixo do Console da Anthropic." como nota discreta;
  - "Cadastre o preço de {modelos} na Configuração" quando `unpricedModels` não está vazio;
  - a nota "Projeção pelos pendentes é um teto: conta tarefas que ainda nem têm arquivo." e
    "{n} tarefa(s) sem data prevista ficaram de fora";
  - "sem histórico" quando o valor é null;
  - barras do gasto por dia (Recharts, cor única) e a lista do gasto por tipo de atividade.
- **Configuração:**
  - modelo, com o texto "Vale para as análises que ainda não começaram.";
  - tabela de preços editável, em US$ por milhão;
  - recargas: lista, "Registrar recarga" (data, valor em US$, observação) e excluir com motivo obrigatório;
  - cotação do dólar (opcional);
  - mínimo de documentos;
  - temas: lista com usos, renomear e juntar (diálogo com a escolha do tema de destino). O 409 mostra a
    mensagem da API.

- [ ] **Passo 1: testes que falham** em `format.test.ts`, com os exemplos de `formatUsd`, `formatBrl` e
  `parseUsd` acima, incluindo `parseUsd('abc') === null` e `parseUsd('0') === null`.
- [ ] **Passo 2:** `cd front && npx vitest run src/features/ai-admin` → FALHA.
- [ ] **Passo 3:** implementar. Seguir a skill `design-anti-ia`: números grandes com peso real, sem cards com
  sombra repetida, sem gradiente. O gráfico segue a skill `dataviz`.
- [ ] **Passo 4:** `npx tsc -b && npm run lint && npm test && npm run build` → PASSA.
- [ ] **Passo 5: Conferir.**

### Task 9: Front — Efetividade e Rankings

**Arquivos:**
- Criar: `front/src/pages/admin/ai/AiFilters.tsx`, `EffectivenessTab.tsx`, `RankingsTab.tsx`
- Modificar: `front/src/features/ai-admin/format.ts` + `format.test.ts`, `AiAdminPage.tsx`

**Interfaces:**
- **`AiFilters`:**
  - tipo de atividade: `useDeliverableTypes`, só os `aiReviewCapable`, mais a opção "Todos";
  - período: um mês (`from`/`to` do mês), padrão o corrente;
  - empresa: a lista de `/companies` mais "Sem empresa" (`none`) e "Todas";
  - executor: só no ranking de erros.
  
  Os filtros ficam na URL.
- **Produz em `format.ts`:**
  - `excludedCaption(excluded: number, minDocs: number): string | null` →
    `'3 executores com menos de 3 documentos ficaram de fora.'`, `'1 executor com menos de 3 documentos ficou
    de fora.'`, e null no zero;
  - `perDoc(n: number): string` → `'0,2'` (uma casa decimal);
  - `percent(ratio: number): string` → `'58%'`.
- **Efetividade:**
  - no topo, a média de ajustes por documento (total e só importantes), a % sem nenhum ajuste e o total
    analisado, mais "{n} falharam · {m} liberadas sem pré-revisão";
  - a tabela com as colunas do spec §6.1, paginada (50 por página), com o link do site para a tarefa
    `/admin/atividades/:id`;
  - nunca mostra texto de sugestão.
- **Rankings:**
  - seletor "Erros mais comuns" / "Quem mais erra" / "Quem mais acerta";
  - as colunas do spec §6.1, com a linha "sem tema" marcada;
  - a legenda do `excludedCaption`.

- [ ] **Passo 1: testes que falham** com os exemplos de `excludedCaption`, `perDoc` e `percent`.
- [ ] **Passo 2:** `npx vitest run src/features/ai-admin` → FALHA.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** `npx tsc -b && npm run lint && npm test && npm run build` → PASSA.
- [ ] **Passo 5: Conferir.**

### Task 10: Front — Catálogo e Configuração do projeto

**Arquivos:**
- Modificar: `front/src/pages/admin/CatalogPage.tsx` (diálogo do tipo de atividade),
  `front/src/features/projects/types.ts` (`DeliverableTypeItem` e item do pipeline: os campos novos e
  `aiReviewCapable`), `front/src/pages/admin/projects/SettingsTab.tsx`
- Teste: `front/src/features/ai-review/format.test.ts` (o que mudar de lugar continua testado)

**Interfaces:**
- Consome: a Tarefa 4 (campos e `ai-impact`) e a Tarefa 3 (`aiReviewCapable` no pipeline).
- **Diálogo do tipo,** área "Pré-revisão da IA":
  - interruptor "Pode ter pré-revisão da IA";
  - caixas `pdf`, `xlsx`, `xlsm`;
  - "Abas do relatório (planilhas)", uma por linha, com `parseSheetList` (já existe) e a ajuda "`*` no fim =
    começa com. Vazio = todas as abas visíveis.";
  - "Como a IA deve ler este documento", multilinha.
  
  Ao salvar mudando a capacidade:
  - **ligando:** busca o `ai-impact` e confirma com "A pré-revisão passa a ser exigida em {projects}
    projeto(s) com premissas — {openTasks} tarefa(s) ainda não entregue(s). Continuar?";
  - **desligando:** confirma com "A pré-revisão deixa de ser exigida para este tipo em todos os projetos. As
    análises já feitas continuam guardadas. Continuar?".
  
  Os erros de validação da API aparecem nos campos.
- **`SettingsTab`:**
  - `AI_CODES` sai; o interruptor aparece para todo item com `aiReviewCapable`;
  - o campo "Abas do relatório da Pré-Solução" sai;
  - o subtítulo vira "O executor pede a pré-revisão dos documentos marcados abaixo contra as premissas do
    projeto antes de entregar. Só é exigida com o interruptor ligado e ao menos uma premissa cadastrada. A
    primeira premissa enviada liga os documentos que têm pré-revisão; depois disso, o que você desligar fica
    desligado.";
  - lista vazia mostra "Nenhum documento do pipeline tem pré-revisão da IA. Marque no Catálogo
    (Cadastros).".

- [ ] **Passo 1:** ajustar os testes existentes que citam as abas do projeto. Se `parseSheetList` mudar de
  lugar, o teste vai junto.
- [ ] **Passo 2:** implementar.
- [ ] **Passo 3:** `npx tsc -b && npm run lint && npm test && npm run build` → PASSA.
- [ ] **Passo 4: Conferir.**

### Task 11: Documentação, verificação no navegador e revisão

**Arquivos:**
- Modificar: `docs/DECISOES.md`, `README.md`

- [ ] **Passo 1:** em `DECISOES.md`, de I91 em diante, uma linha por decisão do spec §5/§6 e por regra deste
  plano:
  - saldo por recargas;
  - custo gravado por chamada e nunca recalculado;
  - preço do modelo que respondeu, ou estimado;
  - modelo lido a cada análise e Haiku 5.5 fora da lista;
  - capacidade por tipo, o liga/desliga e o `ai-impact`;
  - abas no tipo, e vazio = todas as visíveis;
  - temas gerados pela IA, renomear e juntar;
  - executor e empresa congelados no pedido;
  - ranking por média com mínimo configurável e os desempates;
  - as duas projeções, com o pendente como teto;
  - o admin vê só as contagens;
  - fuso de Brasília.
  
  A I90 passa a dizer que a lista de abas é do tipo de atividade.
- [ ] **Passo 2:** no README, uma seção curta "Gestão de IA": onde fica, o que o admin precisa cadastrar (a
  recarga inicial e, se quiser, a cotação) e que o gasto é estimado.
- [ ] **Passo 3: no navegador** (skill `run`), com a API e o worker locais e o driver fake. Como admin:
  - registrar uma recarga;
  - ver a Visão geral;
  - pedir e concluir duas análises (uma com sugestões);
  - ver a Efetividade, os três rankings, renomear e juntar um tema;
  - trocar o modelo;
  - marcar e desmarcar um tipo novo no Catálogo, conferindo o diálogo.
  
  Fazer em desktop e celular, com uma captura de tela de cada aba.
- [ ] **Passo 4:** rodar tudo: `cd api && npm run lint && npm test && npm run test:e2e && npm run build` e
  `cd front && npx tsc -b && npm run lint && npm test && npm run build` → PASSA. Depois, a skill
  `code-review`.
- [ ] **Passo 5: Conferir** e avisar o usuário:
  - a migration roda pelo GitHub Actions no próximo push;
  - o worker da Railway pega o modelo novo sozinho;
  - ele precisa registrar a recarga inicial na Configuração.
