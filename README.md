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
| Administrador | admin@rollup.local | Admin12345 |
| PMO | pmo@rollup.local | Pmo12345678 |
| Parceiro — Vértice Projetos | diego@vertice.local, lia@vertice.local | Parceiro123 |
| Parceiro — Norte Sinal Engenharia | rafael@nortesinal.local | Parceiro123 |
| Parceiro — Helena Duarte (PJ) | helena@duarte.local | Parceiro123 |

O seed só roda contra banco em `localhost`.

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
