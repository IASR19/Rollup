# Rollup

Plataforma de controle do rollout de documentação de engenharia de sites de telecomunicações.
*Cada etapa. Sob controle.*

```
api/     NestJS 11 + TypeORM + PostgreSQL (função serverless na Vercel)
front/   React 19 + Vite + MUI 7 (estático na Vercel)
docs/    DECISOES.md — registro de decisões
```

Perfis: **Administrador** (tudo), **Parceiro** (só as atividades da própria empresa), **PMO** (somente leitura de painéis e relatórios).
O cliente nunca acessa a plataforma.

## Rodar localmente

Pré-requisitos: Node 22+, PostgreSQL (nativo), Docker (só a partir da fase 3, para o MinIO).

1. **Banco** (uma vez, como superusuário do Postgres):
   ```sql
   CREATE ROLE rollup LOGIN PASSWORD '<senha forte>';
   CREATE DATABASE "rollup-local" OWNER rollup ENCODING UTF8;
   ```
2. **API**
   ```bash
   cd api
   cp env.example .env          # preencha DATABASE_PASSWORD e gere os segredos:
   # node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   npm install
   npm run migration:run
   npm run seed:dev             # dados FICTÍCIOS de demonstração
   npm run start:dev            # http://localhost:3000/api  (Swagger em /api/docs)
   ```
3. **Front**
   ```bash
   cd front
   npm install
   npm run dev                  # http://localhost:5173
   ```

### Contas de demonstração (só desenvolvimento, dados fictícios)

| Perfil | E-mail | Senha |
|---|---|---|
| Superadmin | admin@rollup.local | Admin12345 |
| Administrador | admin2@rollup.local | Admin12345 |
| PMO | pmo@rollup.local | Pmo12345678 |
| Parceiro — Vértice Projetos | diego@vertice.local, lia@vertice.local | Parceiro123 |
| Parceiro — Norte Sinal Engenharia | rafael@nortesinal.local | Parceiro123 |
| Parceiro — Helena Duarte (PJ) | helena@duarte.local | Parceiro123 |

O seed só roda contra banco em `localhost`.

O **superadmin** é um administrador com três poderes a mais: a Gestão de IA, as opções de pré-revisão da IA no Catálogo e a criação de projetos. Só um superadmin marca ou desmarca outro (e só em contas de administrador). O primeiro vem da migration `SuperAdmin` (em produção) ou do `bootstrap-admin`. Veja a decisão I103 em `docs/DECISOES.md`.

## Testes

```bash
cd api
npm test                 # unitários
npm run test:e2e         # e2e contra o Postgres local, schema isolado "e2e"
npm run migration:generate -- src/migrations/Drift --check   # sem divergência entre entidades e migrations

cd front
npx tsc -b && npm run lint && npm test && npm run build
```

## Convite e acesso

Usuários são criados sem senha. O admin convida em **Usuários → Convidar usuário**; a pessoa recebe um link de uso único
(7 dias) para criar a senha. Se o envio de e-mail estiver desligado (`MAIL_DRIVER=log`), a tela mostra o link para copiar.
Esqueceu a senha ou foi bloqueado (5 tentativas erradas → 15 min): o admin gera um novo **Link de acesso**.

E-mail em produção: `MAIL_DRIVER=resend`, `RESEND_API_KEY` e `MAIL_FROM` de um domínio verificado no Resend.

## Implantação e backup

O roteiro completo de produção (Railway, Vercel Pro, Cloudflare R2, Resend, segredos do GitHub e backup do banco) é escrito na fase 8.
Resumo da infraestrutura: um projeto na Vercel (front + API), PostgreSQL no Railway, migrations aplicadas pelo GitHub Actions antes de cada deploy.

## Serviço de análise (pré-revisão da IA)

A pré-revisão da IA roda num **serviço separado** (processo Node do mesmo monorepo, `npm run start:worker`), porque precisa do
LibreOffice para converter a Pré-Solução em PDF e a Vercel não comporta isso. Ele consulta a fila (tabela `ai_reviews`) a cada
`WORKER_POLL_SECONDS` segundos. Projeto de produção: **um serviço novo na Railway**, ao lado do banco.

**Railway** (Novo serviço → a partir do repositório do GitHub):

- Diretório raiz (Root Directory): `api`
- Dockerfile: `Dockerfile.worker` (Settings → Build → Dockerfile Path)
- Réplicas: **1**, por custo. Mais réplicas seriam seguras (cada uma pega uma linha diferente com `FOR UPDATE SKIP LOCKED`),
  mas a fila é pequena e uma réplica basta.
- Tempo de espera do SIGTERM (drain): variável **`RAILWAY_DEPLOYMENT_DRAINING_SECONDS=1500`** (25 minutos). Ao receber SIGTERM
  o serviço para de consultar a fila, termina a análise que está rodando e sai. O pior caso de uma análise é ~24 minutos
  (conversão até 5 + IA até 17 + gravação; a trava da linha é de 25). A imagem roda `node` direto com o `tini -s` (repassa o sinal e recolhe os processos do LibreOffice), então o
  SIGTERM chega ao processo. Se a Railway limitar esse tempo a um valor menor, um deploy no meio de uma análise mata o serviço
  antes do fim: a linha fica em análise até o vigia de 30 minutos marcar `TIMEOUT` e o admin clica em **Tentar de novo**
  (a chance do executor não é gasta).
- Migrations: **continuam pelo GitHub Actions**; o serviço não roda migration.

**Variáveis do serviço:**

| Variável | Valor |
|---|---|
| `DATABASE_URL`, `DATABASE_SSL` | as mesmas da API (banco da Railway) |
| `STORAGE_DRIVER` | `s3`, com as variáveis do R2: `S3_ENDPOINT`, `S3_REGION=auto`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |
| `MAIL_DRIVER`, `RESEND_API_KEY`, `MAIL_FROM` | os mesmos da API (o serviço envia o e-mail "pré-revisão concluída") |
| `APP_URL` | `https://rollup.eztechin.com.br` (links dos e-mails) |
| `ANTHROPIC_API_KEY` | chave da conta Anthropic |
| `AI_REVIEW_DRIVER` | `anthropic` |
| `REPORT_CONVERTER` | `libreoffice` (já é o padrão do `Dockerfile.worker`) |
| `WORKER_POLL_SECONDS` | opcional (padrão 10) |
| `CHAT_POLL_SECONDS` | opcional (padrão 2): fila do Rollup Bot |
| `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `1500` (tempo para terminar a análise em andamento num deploy) |

**`ANTHROPIC_API_KEY` vai só no serviço de análise da Railway, nunca na Vercel.** A API da Vercel não chama a IA.

Conferência depois de subir: o log de início mostra `AI client: anthropic; report converter: libreoffice`. Em produção
(`NODE_ENV=production`, já definido na imagem) o serviço **se recusa a subir** com a IA falsa ou o conversor falso
(`FAKE AI CLIENT IN PRODUCTION: refusing to start`), e com `AI_REVIEW_DRIVER=anthropic` sem `ANTHROPIC_API_KEY` ele também não
sobe: o deploy falha em vez de gastar a única pré-revisão de cada executor com um resultado inventado.

Localmente o padrão é `AI_REVIEW_DRIVER=fake` e `REPORT_CONVERTER=fake` (sem custo): `cd api && npm run start:worker`. Veja
`api/env.example`. A decisão de cada regra está em `docs/DECISOES.md` (I80 a I102).

## Gestão de IA

Fica em **Administração → Gestão de IA** (`/admin/ia`), só para o superadmin. Tem cinco abas: Visão geral (saldo, gasto do mês e
projeções, separando pré-revisão e chat), Efetividade, Rankings, Chat (uso e custo do Rollup Bot, só números) e Configuração.

O que o admin precisa cadastrar, em **Configuração**:

- **A recarga inicial** (data e valor em US$). O saldo é "recargas menos gasto"; sem recarga o saldo aparece negativo.
- **A cotação do dólar**, se quiser ver o saldo também em R$ (opcional).

O gasto é **estimado**: o sistema soma o custo de cada chamada que voltou com resposta, pela tabela de preços da Configuração.
Chamadas sem resposta (prazo estourado, erro de rede) não são contadas, então o total pode ficar um pouco abaixo do Console da
Anthropic.

O **modelo** da IA também é trocado na Configuração. A troca vale para as análises que ainda não começaram; o serviço da Railway
lê o modelo a cada análise, sem novo deploy.

A **pré-revisão da IA agora é ligada por tipo de atividade**, em **Cadastros (Catálogo)**: cada tipo tem a área "Pré-revisão da
IA" (extensões aceitas, abas do relatório e descrição do documento). Marcar ou desmarcar um tipo mostra antes quantos projetos e
tarefas são afetados. As regras estão em `docs/DECISOES.md` (I91 a I102).

## Rollup Bot (chat com IA)

Item **Chat com IA** no menu do admin e do executor (o PMO não vê). A pessoa escolhe o projeto (a escolha fica salva e troca pela
setinha no topo) e conversa com o Rollup Bot, que responde **só com base nas premissas do projeto** (os PDFs de premissas da
Configuração do projeto, os mesmos da pré-revisão). Pode mandar foto/print (PNG, JPG), PDF ou planilha (XLSX, XLSM), até 5 por
mensagem. Um print solto recebe a explicação de como descobrir o valor; um documento completo pode receber a resposta direta.

- Quem responde é o **mesmo serviço de análise da Railway**, num laço próprio que consulta a fila a cada `CHAT_POLL_SECONDS`
  (padrão 2): uma pergunta nunca espera atrás de uma pré-revisão. Não há variável nova obrigatória.
- Cada pergunta tem até **3 minutos**; passou disso ela falha e a pessoa pode **Tentar de novo**.
- As conversas são **particulares**: nem o admin lê a de outra pessoa. A Gestão de IA mostra só perguntas e custo, por pessoa e
  por projeto. O chat gasta do **mesmo saldo** da pré-revisão.
- **Limite diário** de perguntas por pessoa (padrão 30, inclusive admins), em Gestão de IA → Configuração.
- **Desabilitar chat**: botão no topo da Gestão de IA. O chat some para executores e administradores (só o superadmin continua
  usando) até ser habilitado de novo; as conversas ficam guardadas. O menu de quem está com o sistema aberto muda em até 1 minuto.
- As premissas ficam guardadas na Anthropic por até 6 horas e são reaproveitadas entre as perguntas (com cache de prompt, as
  seguintes saem bem mais baratas); os anexos são apagados de lá logo depois de cada resposta.

As regras estão em `docs/DECISOES.md` (I104, I112 e I125).
