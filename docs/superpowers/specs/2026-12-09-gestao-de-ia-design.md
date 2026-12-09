# Gestão de IA — design

Data: 09/12/2026 · Depende de: [Pré-revisão da IA](2026-12-08-pre-revisao-ia-design.md) (ainda não publicada em produção)

## 1. Intenção

Dar ao admin um lugar para:
- **controlar o custo** da pré-revisão da IA: qual modelo usa, quanto já gastou, quanto resta e quanto o mês ainda vai custar;
- **medir o valor** da pré-revisão: quantos ajustes a IA pede por documento, o que os executores mais erram, e quem mais erra e mais acerta.

Também passa a ser possível ligar a pré-revisão em **qualquer tipo de atividade do Catálogo**, não só em Pré-Solução e PPI. Os filtros acompanham o cadastro de forma dinâmica.

## 2. Objetivos, não-objetivos e anti-objetivos

**Objetivos**
- Menu **"Gestão de IA"**, só para ADMIN, com:
  - modelo;
  - saldo e gasto;
  - projeções do mês;
  - efetividade;
  - rankings.
- Trocar o modelo usado nas próximas análises.
- Saldo calculado a partir das recargas que o admin informa, menos o gasto que o próprio sistema calcula.
- Duas projeções do mês: pelo que ainda falta analisar e pelo ritmo de uso atual.
- Efetividade:
  - ajustes pedidos em cada documento;
  - média de ajustes por documento;
  - % de documentos sem nenhum ajuste.
- Três rankings, escolhidos num filtro:
  - erros mais comuns;
  - executores que mais erram;
  - executores que mais acertam.
- Filtros: tipo de atividade (do Catálogo, dinâmico), período, empresa e executor.
- Configurar, no Catálogo, quais tipos de atividade podem ter pré-revisão da IA e como.

**Não-objetivos**
- Ler o saldo real na Anthropic. Não existe API para isso; o usuário escolheu informar as recargas.
- Usar o relatório oficial de custo da Anthropic, que exige chave de administrador e tem até 24 h de atraso.
- Reagrupar, com IA, as sugestões antigas por tema.
- Mostrar rankings ou custos ao PMO ou aos executores.

**Anti-objetivos (seria um fracasso se…)**
- …o ranking de pessoas punisse quem fez mais documentos. Por isso ele usa média, com um mínimo de documentos.
- …trocar a tabela de preços reescrevesse o custo de análises antigas. Por isso o custo é gravado na hora da análise.
- …o mesmo erro aparecesse espalhado em várias linhas do ranking. Por isso existe o "tema" (§6.5).

## 3. Restrições

- Mesma pilha e regras da pré-revisão: NestJS/TypeORM/Postgres, React/MUI, serviço de análise no Railway.
- Regras de estado continuam como funções puras.
- Nunca commitar nem criar branch; o usuário faz isso.
- A Anthropic cobra em dólar. Os valores são guardados em **USD** (micro-dólares, inteiro).
- Nenhum conteúdo de documento em log.
- Executores (PARTNER) não podem acessar nenhuma rota nova. As rotas entram no inventário de isolamento (I13).

## 4. Abordagens consideradas

Agrupamento do ranking "erros mais comuns":
- **A. Seção mais trecho da premissa, sem mudar a IA.** Grátis. Mas o mesmo erro se espalha quando o trecho vem escrito diferente.
- **B. A IA devolve um "tema" curto por sugestão e reaproveita os temas já existentes, que o sistema manda na chamada.** Custo extra desprezível, ranking direto. Só vale daqui para frente. **Escolhida pelo usuário.**
- **C. Uma IA barata reagrupa tudo de tempos em tempos.** Cobre o passado, mas custa mais e exige mais uma rotina. Exagero para o volume atual.

Origem do saldo:
- **Recargas informadas pelo admin menos o gasto calculado.** **Escolhida pelo usuário.**
- Relatório de custo da Anthropic (chave admin, atraso de até 24 h): descartado.
- Só gasto, sem saldo: descartado.

Cálculo dos números:
- **Agregar na hora, com SQL sobre as análises gravadas** ([minha decisão]). O volume é de centenas a poucos milhares de análises por mês.
- Tabelas pré-agregadas atualizadas por rotina: complexidade sem ganho no volume atual.

## 5. Decisões do usuário

1. Saldo = recargas informadas pelo admin − gasto calculado pelo sistema.
2. Rankings: erros mais comuns, quem mais erra e quem mais acerta, escolhidos num filtro. O ranking desce até a pessoa (o executor).
3. Os filtros de tipo de atividade vêm do Catálogo, de forma dinâmica.
4. Um tipo novo cadastrado no Catálogo também pode ter pré-revisão da IA, configurável no cadastro.
5. Temas de erro gerados pela IA (abordagem B).

## 6. Desenho

### 6.1 Tela "Gestão de IA" (ADMIN)

Novo item no menu do admin, com rota `/admin/ia`. São quatro abas.

```
Gestão de IA
[Visão geral] [Efetividade] [Rankings] [Configuração]

Visão geral                                                   Dezembro/2026
┌ Saldo ─────────────┐ ┌ Gasto no mês ────┐ ┌ Projeção (pendentes) ┐ ┌ Projeção (ritmo) ┐
│ US$ 82,40          │ │ US$ 17,60        │ │ US$ 41,00            │ │ US$ 58,90        │
│ ≈ R$ 451 (cotação) │ │ 31 análises      │ │ 24 docs a analisar   │ │ 9 de 31 dias     │
└────────────────────┘ └──────────────────┘ └──────────────────────┘ └──────────────────┘
⚠ A projeção do mês passa o saldo em US$ 17,50.   (só aparece quando acontece)
Gasto por dia (barras) · Gasto por tipo de atividade · Modelo atual: Claude Opus 5.5
```

**Visão geral**
- **Saldo** = soma das recargas − soma do custo de todas as análises. O valor em R$ aparece se houver cotação cadastrada.
- **Gasto no mês**: soma do custo das análises do mês corrente, com a quantidade de análises.
- **Projeção pelos pendentes** = gasto no mês + Σ, por tipo de atividade, de (documentos a analisar no mês × custo médio de uma análise daquele tipo).
  - "Documentos a analisar no mês" são as tarefas em que a pré-revisão é obrigatória (`isRequiredSql`) e que estão:
    - sem análise;
    - ou em QUEUED/PROCESSING;
    - ou em FAILED com motivo FILE_UNREADABLE, porque o executor ainda pode pedir de novo;

    desde que a data prevista caia até o fim do mês. A data prevista é `replanned_date`, senão `planned_date`, senão `sla_due_date`.
  - Tarefas sem nenhuma data prevista não entram, e a tela mostra quantas ficaram de fora.
  - Também não entram, por definição, as tarefas excluídas e as que estão em NOT_APPLICABLE ou PRE_COMPLETED.
  - Ainda entram as tarefas sem arquivo enviado. A projeção é um **teto** para orçamento, e a tela diz isso ([minha decisão]).
  - Custo médio de um tipo: média das análises DONE desse tipo nos últimos 90 dias. Sem histórico do tipo, usa a média geral. Sem nenhum histórico, mostra "sem histórico".
- **Projeção pelo ritmo** = gasto no mês ÷ dias corridos do mês (incluindo hoje) × dias do mês.
- Aviso quando a maior das duas projeções, somada ao que já foi gasto, ultrapassa o saldo.

**Efetividade**
- Lista de documentos analisados, com os mesmos filtros dos rankings. Colunas:
  - site;
  - tipo de atividade;
  - revisão;
  - executor e empresa;
  - data;
  - ajustes (importantes / recomendados);
  - entregue automaticamente (sim/não);
  - custo.
- No topo:
  - média de ajustes por documento (total e só importantes);
  - % de documentos sem nenhum ajuste;
  - total de documentos analisados.
- Só análises DONE contam. As FAILED e WAIVED aparecem num contador à parte.
- O admin **não vê o texto das sugestões**, só as contagens. Isso mantém a regra da pré-revisão: só o executor lê as sugestões.

**Rankings**
- Um seletor escolhe o ranking: "Erros mais comuns", "Quem mais erra" ou "Quem mais acerta".
- Filtros:
  - tipo de atividade, com a lista do Catálogo, só os tipos com pré-revisão;
  - período (padrão: mês corrente);
  - empresa;
  - executor (só no ranking de erros).
- **Erros mais comuns**: cada linha mostra o tema, a seção, a quantidade de ocorrências, em quantos documentos aparece, a % dos documentos do filtro e quantas vezes foi IMPORTANTE.
  - As sugestões sem tema (análises anteriores a esta mudança) aparecem agrupadas pela seção, numa linha marcada "sem tema".
- **Quem mais erra / Quem mais acerta**: os mesmos números, em ordem inversa. Colunas:
  - executor;
  - empresa;
  - documentos analisados;
  - média de ajustes importantes por documento (chave da ordem);
  - média de recomendados;
  - % sem nenhum ajuste.
  - Entra no ranking quem tiver **pelo menos 3 documentos** analisados no filtro. O mínimo fica configurável na aba Configuração.
  - Empate: no "mais erra", vence a maior % com ajuste; no "mais acerta", a maior % sem ajuste. Persistindo o empate, ordena por mais documentos.

```
Rankings  [Quem mais acerta ▾] [Tipo: PPI ▾] [Dez/2026 ▾] [Empresa: todas ▾]
 #  Executor            Empresa    Docs   Imp./doc   Rec./doc   Sem ajuste
 1  Fulano de Tal       Empresa X    12      0,2        0,6        58%
 2  Beltrano Silva      Empresa Y     7      0,4        0,7        43%
    3 executores com menos de 3 documentos ficaram de fora.
```

**Configuração**
- **Modelo** das próximas análises: lista com Claude Opus 5.5 (padrão), Claude Sonnet 5.5 e Claude Haiku 5.5. A troca vale só para análises que ainda não começaram.
- **Tabela de preços** por modelo: entrada e saída em US$ por milhão de tokens, editável.
  - Os valores padrão vêm da página de preços da Anthropic no momento da implementação.
  - O builder não usa valores de memória.
- **Recargas**: lista com data, valor em US$ e observação, e um botão "Registrar recarga". Uma recarga pode ser excluída com motivo, e a exclusão fica auditada. Crédito promocional entra como recarga.
- **Cotação do dólar**: opcional, só para exibir R$.
- **Mínimo de documentos** para os rankings de pessoas (padrão 3).
- **Temas**: lista dos temas com a quantidade de usos.
  - O admin pode **renomear** um tema e **juntar** um tema em outro. Juntar move as sugestões e apaga o tema de origem.
  - Isso limpa temas quase repetidos que a IA venha a criar.
  - Renomear para um nome que já existe é recusado com a mensagem "Já existe um tema com esse nome — use Juntar" ([minha decisão]).

### 6.2 Custo de cada análise

- Cada **chamada à IA que voltou com resposta** vira um lançamento numa nova tabela, `ai_usage_entries`, com data e hora da chamada ([minha decisão]).
  - Entram também as chamadas que falharam depois da resposta (REFUSAL, MAX_TOKENS, INVALID_OUTPUT, STOP_REASON) e as tentativas que serão repetidas.
  - Para isso, o cliente da IA passa a devolver o uso de tokens também nos erros com resposta.
  - Campos do lançamento: análise, modelo que respondeu, tokens de entrada, tokens de escrita de cache, tokens de leitura de cache, tokens de saída, custo em micro-dólares e data.
- **Como o custo é calculado:**
  - O custo é calculado na hora, com a tabela de preços vigente, e nunca é recalculado.
  - A fórmula é: entrada × preço de entrada + escrita de cache × preço de escrita + leitura de cache × preço de leitura + saída × preço de saída.
  - Hoje não há cache, mas as colunas ficam prontas.
  - A tabela de preços tem esses quatro preços por modelo.
  - O "gasto por dia", o "gasto no mês" e o saldo usam a data do lançamento. Uma análise que cruza a virada do mês fica com cada chamada no seu mês.
- **Preço do modelo que respondeu:** o custo usa o preço do modelo que de fato respondeu. Se a Anthropic responder com o modelo reserva, ele pode ser diferente do configurado.
  - Se esse modelo não estiver na tabela, o sistema usa o preço do modelo configurado e marca o lançamento como "preço estimado".
  - A Visão geral avisa o admin para cadastrar o preço.
- **O que não entra:** chamadas abortadas sem resposta (estouro de prazo, erro de rede) não têm tokens conhecidos. A tela informa que o gasto é **estimado** e pode ficar um pouco abaixo do Console.
- **Análises antigas:** cada análise DONE que já existir no banco quando a migration rodar ganha um lançamento, com a data de término e o custo calculado pela tabela padrão.
  - A produção ainda não tem análises, porque a pré-revisão não foi publicada. Esse backfill só afeta bancos de desenvolvimento.

### 6.3 Modelo configurável

- O modelo deixa de ser uma constante do código e passa a ficar em `app_settings.ai_model`.
- O serviço de análise lê o modelo **a cada análise que pega da fila**.
- Os demais parâmetros continuam os mesmos para todos os modelos: pensamento adaptativo, esforço alto, saída estruturada, streaming.
- O builder confere na documentação da Anthropic se Sonnet 5.5 e Haiku 5.5 aceitam os mesmos parâmetros (`thinking: adaptive`, `output_config.effort`, structured outputs, PDF por Files API). Se algum não aceitar, o modelo **sai da lista**. A chamada não muda.
- `ai_reviews.model` já grava o modelo usado. Os rankings e a efetividade não filtram por modelo ([minha decisão]: YAGNI).

### 6.4 Pré-revisão por tipo de atividade (Catálogo)

`deliverable_types` ganha quatro campos:
- `ai_review_capable` (bool): o tipo pode ter pré-revisão.
- `ai_file_extensions` (text[]): extensões que a IA analisa. Permitidas: `pdf`, `xlsx`, `xlsm`, as que o conversor já suporta.
- `ai_report_sheets` (text[]): abas do relatório, só para planilhas. Usa a mesma regra de `*` no fim e não diferencia maiúsculas.
- `ai_document_description` (text): explica à IA o que é o documento e como ler. É o trecho que hoje está fixo no prompt, na seção "Os documentos".

**Migração dos tipos existentes**
- PRE-SOLUCAO: capaz, extensões `xlsm` e `xlsx`, as abas padrão atuais, e a descrição de hoje.
- PPI: capaz, extensão `pdf`, e a descrição de hoje.
- Os demais tipos: não capazes.
- `projects.ai_report_sheets` é **removido**. As abas passam a ser do tipo, porque descrevem o modelo do documento ([minha decisão]). Como a pré-revisão ainda não está em produção, não há valor personalizado a migrar.
- A seção "Pré-revisão da IA" da Configuração do projeto perde o campo de abas e mostra o interruptor para **todos os tipos capazes** do pipeline.
- "Nasce ligada quando chega a primeira premissa" vale para todos os tipos capazes.

**O que deixa de ser fixo no código**
- `AI_REVIEW_EXTENSIONS` e as referências a PRE-SOLUCAO/PPI passam a ler do tipo de atividade.
- No prompt, a seção "Os documentos" passa a ser montada só com a descrição do tipo analisado. O resto do prompt (premissas, duas camadas, severidade) continua igual.
- Na conversão, se o arquivo for planilha, converte com as abas do tipo; se o tipo não tiver abas, converte todas as abas visíveis. Se for PDF, vai direto.

**Catálogo (tela)**
- Cada tipo de atividade ganha uma área "Pré-revisão da IA" com os quatro campos.
- Tipo capaz exige pelo menos uma extensão e a descrição.
- **Marcar um tipo como capaz** liga o interruptor desse tipo nos projetos que já têm premissa e esse tipo no pipeline. É a mesma regra do "nasce ligada" ([minha decisão]).
  - Antes de salvar, um diálogo mostra quantos projetos e quantas tarefas ainda não entregues passam a exigir a pré-revisão. O admin confirma.
- **Desligar a capacidade** desliga também o interruptor do tipo em todos os projetos. Ao religar, vale de novo a regra acima.
  - Não apaga análises. As tarefas daquele tipo deixam de exigir a pré-revisão.

### 6.5 Temas de erro

- O esquema de resposta da IA ganha `topic`: um rótulo curto, de até 80 caracteres, como "Disjuntor da BBU fora de 25/32 A". Ele é obrigatório em toda sugestão.
- Nova tabela `ai_finding_topics`: id, nome, nome normalizado único (sem acento, minúsculo, espaços simples) e data de criação.
- Na chamada, o sistema envia a lista dos temas existentes: os **200 mais usados** nos últimos 12 meses. A instrução é: "reaproveite um tema da lista quando a sugestão for o mesmo erro; crie um novo só quando nenhum servir".
  - A lista vai num bloco à parte, sem nenhum conteúdo de documento.
  - O builder deve evitar que ela quebre o cache do prompt, se houver cache; hoje não há.
- Ao gravar, o worker procura o tema pelo nome normalizado. Se não achar, cria um tema novo. `ai_review_findings.topic_id` recebe o tema.
- A seção "Escopo da tarefa" também recebe tema, por exemplo "Tecnologia da capa diverge da tarefa".
- Juntar temas (§6.1) troca o `topic_id` das sugestões, dentro de uma transação, e fica auditado.

### 6.6 Quem é "o executor" de uma análise

- O executor é o **dono da tarefa** (`activities.partner_id`, o executor PJ) **no momento do pedido**. Ele é gravado em `ai_reviews.partner_id`.
  - Se o executor da tarefa mudar depois, a análise continua do executor que fez o documento.
  - Pedidos feitos pelo admin em nome do executor também contam para o dono da tarefa.
- A empresa também é gravada no pedido, em `ai_reviews.company_id`, a partir do vínculo do executor (`partners.company_id`), que é opcional ([minha decisão]).
  - Se o executor mudar de empresa, o histórico continua na empresa em que ele estava.
  - Sem empresa, aparece "sem empresa".
- Análises que já existirem recebem o `partner_id` atual da tarefa e a empresa atual desse executor.

### 6.7 Dados (resumo)

- `app_settings`: `ai_model`, `ai_prices` (jsonb: modelo → preço por milhão de tokens, em micro-dólares, de entrada, escrita de cache, leitura de cache e saída), `usd_brl_rate` (opcional) e `ai_ranking_min_docs` (padrão 3).
- `ai_credit_topups`: id, data, valor em micro-dólares, observação, criado por, exclusão lógica com motivo. O saldo é **um só**, global, para toda a organização.
- `ai_usage_entries`: um lançamento por chamada (§6.2).
- `ai_reviews`: `partner_id` e `company_id`. O custo de uma análise é a soma dos lançamentos dela.
- `ai_review_findings`: `topic_id` (nullable).
- `ai_finding_topics`: a tabela de temas (§6.5).
- `deliverable_types`: os quatro campos de §6.4.
- `projects`: remove `ai_report_sheets`.
- Tudo em **uma migration nova**, com backfill de custo e de executor. A migration da pré-revisão já foi aplicada localmente e não é editada.

### 6.8 Rotas (ADMIN)

- `GET /ai-admin/overview?month=YYYY-MM`
- `GET /ai-admin/effectiveness?…filtros&page`
- `GET /ai-admin/rankings?kind=topics|worst|best&…filtros`
- `GET|PATCH /ai-admin/settings`: modelo, preços, cotação e mínimo do ranking.
- `GET|POST /ai-admin/topups`, `DELETE /ai-admin/topups/:id` (motivo obrigatório)
- `GET /ai-admin/topics`, `PATCH /ai-admin/topics/:id` (renomear), `POST /ai-admin/topics/:id/merge` com `{ intoId }`
- O Catálogo ganha os campos novos nas rotas existentes de tipos de atividade.
- Toda alteração (modelo, preços, recarga, tema, catálogo) é auditada.

## 7. Segurança e privacidade

- Todas as rotas `/ai-admin/*` são só para ADMIN. O PMO não tem acesso. PARTNER recebe 404/403, e as rotas entram no inventário de isolamento (I13).
- Os rankings mostram nomes de executores só para o admin. Os executores não sabem da própria posição; não há tela para eles.
- O admin continua sem acesso ao texto das sugestões. Vê só temas, seções e contagens. O tema é um rótulo genérico, não um trecho do documento.

## 8. O que fica para o builder

- Layout fino das abas, gráficos (seguir a skill `dataviz` e o `design-anti-ia`) e paginação da lista de efetividade.
- Os valores da tabela de preços padrão, tirados da página de preços da Anthropic na implementação.
- Conferir se Sonnet 5.5 e Haiku 5.5 aceitam os parâmetros da chamada (§6.3).
- Índices para as agregações, se necessário.
- Texto exato da instrução de temas no prompt e o limite de tamanho do tema.
