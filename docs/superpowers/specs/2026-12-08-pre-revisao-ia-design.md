# Pré-revisão da IA — design

Data: 08/12/2026 · Status: aprovado pelo líder de projetos (08/12/2026)

## 1. Intenção e por quê

Hoje o executor entrega a Pré-Solução ou a PPI e só descobre os erros na revisão interna (ou na devolução do
cliente), o que gera REV01, REV02… e atraso. A empresa tem **premissas por fabricante** (hoje: "Premissas NE",
Huawei, regional Nordeste — capa e escopo, BBU, RRU, AAU/antenas, diagrama de RF e TX, gabinete, energia,
disjuntores, tabela de carregamento, visadas, responsabilidades Vivo × vendor) que os documentos precisam seguir.

A ideia: antes de entregar, o documento do executor passa **uma única vez** por uma IA que o confere contra as
premissas do projeto e contra os anexos de entrada do site, e devolve **sugestões de correção**. O executor corrige
e entrega. É uma ajuda ao executor para chegar mais certo na revisão interna — não um revisor automático.

## 2. Objetivos, não-objetivos, anti-objetivos

**Objetivos**
- Pré-revisão **obrigatória** antes da **primeira** entrega da Pré-Solução e da PPI de cada site.
- **No máximo uma análise por documento do site** (uma para a Pré-Solução, uma para a PPI), garantida no banco —
  nem a tela nem a API permitem uma segunda.
- Processamento em segundo plano: o executor pede, pode fechar a tela e é avisado (sino + e-mail) quando termina.
- Sugestões objetivas, em português, ligadas a uma premissa e a um ponto do documento (aba/página).

**Não-objetivos**
- A IA **não** aprova nem reprova; não altera o arquivo do executor; não gera documento corrigido.
- O revisor interno **não** usa a IA e **não** vê as sugestões. O fluxo de revisão (checklist, reprovação, cliente)
  não muda.
- Arquivo de visadas, DWG e qualquer outro anexo da entrega **não** são analisados.
- Troca do logo do template (Huawei → NG Solutions) é assunto à parte.

**Anti-objetivos (seria fracasso mesmo funcionando)**
- O executor conseguir pular a etapa ou pedir uma segunda análise.
- Uma falha da IA travar para sempre a entrega de um site.
- Sugestões genéricas ou inventadas (premissa que não existe, página errada) — o executor deixa de ler.
- O PDF/Excel do cliente vazar para fora do fluxo (link público, log com conteúdo).

## 3. Restrições do sistema atual

- API NestJS como **função serverless na Vercel** (tempo de execução limitado); banco PostgreSQL no **Railway**;
  arquivos no **R2** (upload direto do navegador, I30); e-mail pelo Resend; cron diário da Vercel.
- Estados e transições ficam **só** em `api/src/modules/pipeline/pipeline.rules.ts` (funções puras);
  `DELIVER` hoje exige entrega liberada + arquivo da revisão atual (`SUBMISSION_REQUIRED`).
- Arquivos de entrega são `files.kind = SUBMISSION`, ligados a `activity_id` + `revision`; vários arquivos na
  mesma revisão ganham `_2`, `_3` (I31). O pacote de entrada são arquivos do site por campo de anexo (I46).
- Tipos de documento do catálogo: `PRE-SOLUCAO` e `PPI` (migration de dados), dentro do pipeline do projeto
  (`project_deliverables`).
- **O que cada executor sobe**: Pré-Solução = **só o Excel `.xlsm`**; PPI = **PDF + DWG**.
- O `.xlsm` de exemplo tem 22 abas (só ~6 formam o relatório: Capa, SetUp, Energia, GABINETE…, Tabela de
  Carregamento, DIAGRAMA DE RF E BBU — esta oculta no template), 36 fotos, 46 formas desenhadas (o diagrama) e
  macros. Nenhum modelo lê isso bem direto: precisa virar PDF.
- A PPI é desenho de CAD em PDF (pouco texto): a IA precisa ler as páginas como imagem.
- Premissas variam por região/fabricante (a tabela de RRU muda por região) → ficam **por projeto**.

## 4. Abordagens consideradas

| | Abordagem | Troca |
|---|---|---|
| **A (escolhida)** | **Serviço de análise no Railway**: converte o `.xlsm` em PDF (LibreOffice), chama a IA e grava as sugestões. | Fiel ao relatório impresso (fotos, diagrama, bayface); executor não ganha passo; sem limite de tempo de função. Custo: um serviço novo (~US$ 5–10/mês) e o LibreOffice pode desenhar formas um pouco diferente do Excel. |
| B | Ler células e fotos do Excel na própria API (Vercel). | Sem infra nova, mas o diagrama de RF vira texto solto: a seção 5 das premissas fica sem conferência. |
| C | Executor sobe também o PDF exportado. | Mais simples e fiel, mas muda o que o executor entrega e permite PDF diferente do Excel. |

Escolhida pelo líder: **A**.

**Modelo de IA**: Claude (Anthropic), `claude-opus-5-5` — lê PDF com texto e imagem por página (até 600
páginas/32 MB por pedido; acima disso, Files API), contexto de 1M tokens para documento + premissas + anexos numa
só chamada, saída estruturada (JSON validado). GPT foi considerado. **[minha decisão]** Constrói-se só para Claude (sem
camada multi-fornecedor); o teste com documentos reais (§9) serve para afinar o prompt, não para trocar de
fornecedor. As premissas atuais ("na ordem do relatório (Pré-Solução e PPI)") servem aos dois documentos.

## 5. O que foi decidido (pelo líder)

1. Obrigatória **pelo menos uma vez**; **uma** análise por documento do site (Pré-Solução e PPI contadas
   separadamente). Depois de corrigir, o executor entrega sem nova análise.
2. O registro de "já analisado" fica no banco e **não pode ser burlado**.
3. **Só o executor** vê e usa as sugestões; o revisor interno não passa pela IA.
4. Pré-Solução: a IA analisa o **Excel**. PPI: a IA analisa o **PDF** (o DWG não).
5. Caminho técnico **A** (serviço no Railway com conversão).
6. Enviar os documentos à API da Anthropic está **liberado**, inclusive para **projetos sigilosos** (todos os
   projetos passam pela pré-revisão).
7. **Um conjunto de premissas por projeto**: cada projeto é de uma regional e um fabricante. Não há premissas
   por região dentro do projeto.
8. **A IA confere o escopo da tarefa** em duas camadas (ver §6.5): (a) o documento bate com o escopo que o
   Rollup tem para o site — o que entra, o que sai, tecnologias; (b) a solução desenhada para esse escopo segue
   as premissas daquele tipo de escopo.
9. **Sem nenhuma sugestão da IA, a entrega é automática**: a tarefa vai sozinha para "Entregue pelo executor",
   sem o executor clicar em Entregar. A revisão interna continua igual (a IA não aprova internamente).
   Detalhes em §6.6.

## 6. Desenho

### 6.1 Regra (decisões minhas, marcadas para conferência)

- **[minha decisão]** "Documento do site" = a **tarefa** (`activities`: site × documento do pipeline). Uma linha
  em `ai_reviews` por tarefa, com **índice único em `activity_id`**. A linha nunca é apagada.
- **[minha decisão]** A exigência vale **só enquanto a tarefa nunca foi entregue** (`first_delivered_at IS NULL`).
  Assim: REV01/REV02 (reprovação interna ou devolução do cliente) entregam sem IA, e tarefas já entregues antes da
  função existir não ficam travadas.
- **[minha decisão]** A pré-revisão vale para os documentos do pipeline marcados com **"Pré-revisão da IA"** na
  Configuração do projeto (nasce ligada para `PRE-SOLUCAO` e `PPI` quando o projeto tem premissas cadastradas).
  Sem premissas cadastradas no projeto, a etapa não é exigida.
- **[minha decisão]** A análise é pedida por **botão** ("Pedir pré-revisão da IA"), não automaticamente no upload,
  com confirmação: *"Só existe uma pré-revisão por documento. Confirme que este é o arquivo que deve ser
  analisado."* — evita gastar a única chance com um arquivo errado.
- **[minha decisão]** Arquivo analisado: o arquivo de entrega mais recente da revisão atual com a extensão
  aceita (`.xlsm`/`.xlsx` para Pré-Solução, `.pdf` para PPI). Sem esse arquivo, o botão fica desabilitado com
  a explicação.
- **[minha decisão] Falhas não consomem a chance.** O serviço tenta de novo sozinho (até 3 vezes, com espera
  crescente). Se ainda falhar, a linha fica `FAILED` e o admin é avisado. Dois tipos de falha:
  - **Falha do arquivo** (`error_code` `FILE_UNREADABLE`: planilha corrompida/protegida, PDF ilegível, fora do
    modelo): o executor vê a mensagem, pode **subir outro arquivo e pedir de novo** (mesma linha volta a
    `QUEUED`, apontando o arquivo novo).
  - **Falha nossa** (IA fora do ar, erro interno, tempo esgotado): só o admin age.
- **[minha decisão] Vigia de tempo.** Linha em `QUEUED`/`PROCESSING` há mais de **30 minutos** vira `FAILED`
  (`TIMEOUT`). Isso é verificado **na leitura** (o `GET` e a transição `DELIVER` aplicam a regra antes de
  responder) e também pelo próprio serviço — não depende do serviço estar no ar.
- **[minha decisão] Poderes do admin**, em qualquer estado exceto `DONE`/`WAIVED`: **"Pedir pré-revisão"** em
  nome do executor (quando ainda não existe linha), **"Tentar de novo"** (de `FAILED` volta à fila, mesma linha) e
  **"Liberar entrega sem pré-revisão"** (`WAIVED`, cria a linha se não existir, motivo obrigatório, auditado).
  O executor nunca libera.
- **[minha decisão] Troca de executor:** a chance segue a **tarefa** (regra "uma por documento do site"). Quem
  assume vê a análise que já existe, como já vê os arquivos de entrega da tarefa. Trocar executor não dá nova
  chance.
- **[minha decisão]** O admin vê **só o status** da pré-revisão (para destravar falhas), nunca as sugestões. PMO
  não vê nada da pré-revisão.

### 6.2 Estados da pré-revisão

```
(sem linha) ──pedir──▶ QUEUED ──serviço pega──▶ PROCESSING ──ok──▶ DONE
                          ▲                          │
                          └── tentativa automática ◀─┤ erro (≤3)
                                                     └─ erro final ─▶ FAILED ──admin: tentar de novo──▶ QUEUED
                                                                        └──admin: liberar──▶ WAIVED
```

`DELIVER` passa a exigir, quando a regra se aplica: `ai_reviews.status IN (DONE, WAIVED)`. Novo código de erro
`AI_REVIEW_REQUIRED` em `pipeline.rules.ts` (o contexto da transição ganha `aiReviewRequired` e `aiReviewStatus`).
Vale para qualquer ator, inclusive o admin entregando pelo executor ou arrastando no Kanban.

### 6.3 Dados (novas tabelas/colunas)

- `ai_reviews`: `activity_id` (único), `file_id` (arquivo analisado), `revision`, `status`, `attempts`,
  `requested_by`, `requested_at`, `started_at`, `finished_at`, `locked_until` (lease do serviço), `error_code`,
  `scope_snapshot` (ficha do site enviada à IA, §6.5),
  `waived_by`/`waived_reason`, `model`, `input_tokens`/`output_tokens`, `summary`, `premises_version_id`.
- `ai_review_findings`: `ai_review_id`, `severity` (IMPORTANTE | RECOMENDADA), `section` (seção das premissas:
  "2. Solução BBU"…), `location` (aba/página), `problem`, `premise` (trecho da premissa), `suggestion`, `order`.
- Premissas por projeto: arquivos PDF enviados pelo admin na Configuração do projeto (novo `files.kind = PREMISES`,
  ligado ao projeto) + a **versão vigente**; a análise guarda qual versão usou.
- `project_deliverables.ai_review_enabled` (boolean).
- Lista de **abas do relatório** da Pré-Solução por projeto (padrão: Capa, SetUp, Energia, GABINETE*, Tabela de
  Carregamento, DIAGRAMA DE RF E BBU*). Só essas viram PDF (as abas ocultas da lista são reexibidas antes).

### 6.4 Componentes

1. **API (Vercel)**
   - `POST /activities/:id/ai-review` (executor dono da tarefa): valida regra, cria a linha `QUEUED` dentro de
     transação; conflito no índice único → 409 `AI_REVIEW_ALREADY_USED`.
   - `GET /activities/:id/ai-review` (executor dono: status + sugestões; admin: só status).
   - `POST /activities/:id/ai-review/retry` e `/waive` (só admin).
   - Rotas novas entram no teste de inventário de rotas (I13) e no isolamento do parceiro (404 para tarefa alheia).
2. **Serviço de análise (Railway, novo)** — processo Node no monorepo (ex.: `worker/`, reaproveitando entidades
   e o cliente de storage da API), imagem Docker com LibreOffice.
   - Fila = a própria tabela `ai_reviews`: busca a cada ~10 s com `FOR UPDATE SKIP LOCKED` + `locked_until`
     (um serviço que morre no meio libera a linha). Sem Redis.
   - Passos: baixa o arquivo do R2 → (Pré-Solução) remove as abas fora da lista, reexibe as da lista e converte em
     PDF → junta premissas do projeto + anexos de entrada do site visíveis à tarefa (PDFs e imagens; `.zip` de
     fotos: extrai imagens, reduz e limita a quantidade) → chama a IA → grava sugestões → notifica.
   - Macros do `.xlsm` **nunca** são executadas (conversão em modo sem macro).
3. **Chamada à IA** — SDK oficial `@anthropic-ai/sdk`, `claude-opus-5-5`, `thinking: adaptive`, `effort: high`,
   streaming, saída estruturada (JSON Schema das sugestões), `fallbacks: "default"` para recusas. Documentos
   grandes vão pela Files API. Prompt de sistema fixo (papel, como ler as premissas, regras: só apontar o que
   contradiz ou falta segundo as premissas; citar seção e local; não inventar; português; separar IMPORTANTE de
   RECOMENDADA; itens que dependem de informação da Vivo — criticidade, modelo de AAU, setor do Massive MIMO,
   autonomia — só são apontados se o documento contradiz o que está no pacote de entrada).
   Chave `ANTHROPIC_API_KEY` só no serviço do Railway.
4. **Notificação** — sino + e-mail imediato ao executor quando `DONE` (é ação dele, encaixa na I40): "há N
   sugestões" ou "nenhuma sugestão — documento entregue automaticamente" (§6.6); sino ao admin quando `FAILED`.
5. **Front** — bloco "Pré-revisão da IA" na página da tarefa (executor), entre o envio de arquivo e "Entregar":

```
┌ Pré-revisão da IA ─────────────────────────── obrigatória · 1 por documento ┐
│ [Pedir pré-revisão da IA]  Arquivo: UTU_PRE-SOLUCAO_REV00.xlsm              │
└─────────────────────────────────────────────────────────────────────────────┘
┌ Pré-revisão da IA ─────────────────────────────────────────────────────────┐
│ ⏳ Analisando seu documento… pode fechar esta tela, avisamos quando terminar │
└─────────────────────────────────────────────────────────────────────────────┘
┌ Pré-revisão da IA ───────────────────────────────── concluída em 08/12 14:32 ┐
│ 7 sugestões · 3 importantes · 4 recomendadas                                │
│ ● IMPORTANTE · 2. Solução BBU · aba DIAGRAMA DE RF E BBU                    │
│   Placa do N3500 está como UBBPg2. Premissa: N3500 usa UBBPg3b.             │
│   Como corrigir: trocar a placa no bayface futuro e na lista de materiais.  │
│ …                                              [Baixar sugestões em PDF]    │
└─────────────────────────────────────────────────────────────────────────────┘
```

   "Entregar" desabilitado com a explicação enquanto a regra não estiver cumprida. Admin vê um selo de status na
   tarefa e, em `FAILED`, os botões "Tentar de novo" / "Liberar sem pré-revisão". Configuração do projeto ganha:
   envio das premissas, liga/desliga por documento e a lista de abas do relatório.

### 6.5 Conferência do escopo da tarefa

O escopo já existe no Rollup: `sites.scope_id` (Site novo, Expansão, Capacidade, Swap, Modernização) e
`sites.scope_detail` — o detalhe completo trazido da planilha do PMO em "Rótulo: valor" (I67/I68: intervenção,
tecnologias existentes, tecnologia e frequências a instalar, tecnologias finais, MIMO, RRU remota, itens a
retirar, estrutura, gabinete, transmissão, objetivo…), além da identificação do site (sigla, código do cliente
/PMTS, UF, município, endereço, coordenadas, detentora).

- Junto com o documento, a IA recebe uma **ficha do site** montada desses campos. A ficha é **congelada na
  linha da análise** (`scope_snapshot`), para saber depois contra o que a IA comparou.
- **Camada 1 — documento × escopo da tarefa**: identificação do site (sigla, PMTS, UF, endereço, coordenadas,
  detentora), tipo de escopo, tecnologias existentes, o que entra, o que sai/é retirado e as tecnologias finais.
  Ex.: tarefa diz "instalar N3500" e a capa diz "L2600"; tarefa lista retirada da RRU de 850 e a capa não.
- **Camada 2 — escopo do documento × premissas daquele escopo**: aplica a linha certa da tabela "Capa e escopo"
  (site novo, expansão 5G, capacidade/Massive MIMO, modernização) e as seções seguintes (placa por tecnologia,
  RRU por faixa, AAU, disjuntores, gabinete, energia…). Ex.: expansão N3500 sem UBBPg3b em slot livre; site novo
  sem antena passiva nova por setor.
- As divergências de escopo saem como sugestões da seção **"Escopo da tarefa"**, sempre **IMPORTANTE**, citando
  o valor da tarefa e o valor do documento.
- **[minha decisão]** Se a tarefa não tem detalhe de escopo (site cadastrado à mão, sem planilha do PMO), a IA
  confere só a camada 2 com o tipo de escopo, e o resultado avisa: *"Escopo da tarefa não detalhado no Rollup:
  conferência de escopo parcial."* Não é falha e não bloqueia.
- **[minha decisão]** A IA não decide quem está certo: se o documento diverge da tarefa, a sugestão diz que
  diverge e pede para o executor confirmar com o escopo vigente (a planilha pode estar desatualizada).

### 6.6 Entrega automática quando a IA não tem sugestões

Ao concluir com **zero sugestões** (o aviso de "conferência de escopo parcial" não é sugestão), o serviço aplica
a transição `DELIVER` pela mesma regra de `pipeline.rules.ts` e na mesma trava de linha (`FOR UPDATE`) das
transições manuais, registrando no histórico: *"Entregue automaticamente: pré-revisão da IA sem sugestões"*
(ator = executor da tarefa, origem = pré-revisão). Prazo, data real, notificações do admin e o resto seguem
exatamente como numa entrega manual.

**[minhas decisões]** A entrega automática **não** acontece, e o executor recebe o aviso para entregar à mão,
quando no momento da conclusão:
- a tarefa não está mais "Em execução" (ex.: admin mexeu nela);
- a entrega ainda **não foi liberada** (etapa em paralelo aguardando a anterior) — o aviso diz que ele entrega
  quando for liberada;
- o executor **subiu outro arquivo** na revisão depois de pedir a análise (o arquivo novo não foi analisado).

Com sugestões (qualquer quantidade, inclusive só RECOMENDADAS), nada muda: o executor lê, corrige e entrega.

## 7. Segurança e dados

- Documentos da Vivo vão para a API da Anthropic (não usados para treino; retenção limitada da API). Nada de
  conteúdo em log; só ids, status e tokens.
- Projetos sigilosos também são analisados (decisão 6); nas sugestões e e-mails valem as mesmas regras de
  nome/apelido já usadas (I29).
- Toda mudança de status (pedir, concluir, falhar, tentar de novo, liberar) vai para a auditoria.

## 8. Custos (estimativa)

~R$ 3–8 por análise (depende de páginas do relatório e do pacote de entrada), no máximo 2 análises por site.
Tokens gravados por análise para acompanhar. Serviço no Railway ~US$ 5–10/mês.

## 9. Fica a cargo de quem constrói

- Estrutura exata do serviço (pasta, Dockerfile, deploy no Railway pelo GitHub Actions), intervalo da fila,
  limites de imagens/páginas do pacote de entrada.
- Texto final do prompt e do JSON Schema das sugestões; **validar com os documentos de exemplo** (Pré-Solução
  UTU `.xlsm`, PPI UTU `.pdf`; a Pré-Solução GUY só existe em PDF e serve de referência de leitura) antes de
  ligar em produção. Critério: o líder de projetos lê as sugestões e confirma que são corretas e úteis.
- Geração do PDF de sugestões (pode ser no navegador).
- Ambiente local/testes: chave da IA ausente → serviço em modo "falso" que devolve sugestões fixas, para os
  testes e2e não chamarem a IA.
- Registrar as decisões novas em `docs/DECISOES.md`.
