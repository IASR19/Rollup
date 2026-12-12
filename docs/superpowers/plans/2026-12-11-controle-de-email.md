# Controle de e-mail Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Superadmin edits a per-project e-mail template; any admin downloads a ready Outlook draft (.eml) of an executor's demand with the team in Cc.

**Architecture:** New API module `email-signal` (pure rules file + templates service/controller for the superadmin + signal service/controller for admins). The server renders the template with the real task data and returns a preview (JSON) or the `.eml`. Front: a superadmin page and one shared dialog used from the task, the site flow and the two bulk assigns.

**Tech Stack:** NestJS 11 + TypeORM (raw SQL), Jest/Supertest; React 19 + MUI 7 + TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-controle-de-email-design.md`

## Global Constraints
- Template tab and `/email-templates/*`: superadmin only (`@RequireAdmin() @RequireSuperAdmin()`). `/email-signal/*`: admin only (no OVERSIGHT_READ, PMO 403).
- One e-mail per executor: only tasks whose `partner_id = partnerId` enter; others are silently left out.
- Column keys and titles exactly: SIGLA Sigla · CLIENT_CODE Código do cliente · SITE Site · CITY_UF Cidade/UF · TARGET Meta · DOCUMENT Documento · SCOPE Escopo · WORK_TYPE Tipo de obra · DEADLINE Deadline.
- Default subject `[{projeto}] Demanda de {documento} - Site {site}`; default body `Olá, {executor}.\n\nSegue a demanda:\n\n{tabela}\n\nQualquer dúvida, estamos à disposição.`
- Limits: subject ≤ 300, body ≤ 10000, cc ≤ 50 valid e-mails, columns 1–9 distinct keys, ids ≤ 200.
- All user text is HTML-escaped in the e-mail. No commit/push (the user commits). Code in English, UI in pt-BR.

## Review Focus
- Template text with `<`, `&`, quotes or accents → appears literally in Outlook (escaped HTML; UTF-8 encoded subject). Test in Task 1.
- Executor without login → preview `missingRecipient: true`, `.eml` with empty `To:`. Test in Task 3.
- Mixed selection (tasks of two executors) → only the chosen executor's tasks. Test in Task 3.
- Site with no PMO link and no "Tipo de obra" in the scope text → empty cell, no crash. Test in Task 1 (`workTypeFrom`).
- Task without deadline / site without target → "—". Test in Task 1.

---

### Task 1: Pure rules (render, table, eml)

**Files:**
- Create: `api/src/modules/email-signal/email-signal.rules.ts`
- Test: `api/src/modules/email-signal/email-signal.rules.spec.ts`

**Interfaces — Produces:**
- `EMAIL_COLUMNS: readonly { key: EmailColumn; title: string }[]`, `type EmailColumn`
- `DEFAULT_TEMPLATE: { subject: string; body: string; cc: string[]; columns: EmailColumn[] }`
- `interface SignalRow { siteCode; clientCode: string|null; siteName: string|null; city: string|null; uf: string|null; target: string|null /* YYYY-MM */; document; scope: string|null; workType: string|null; deadline: string|null /* YYYY-MM-DD */ }`
- `interface SignalVars { projeto; codinome; executor; rows: SignalRow[] }`
- `renderSubject(tpl: string, v: SignalVars): string`
- `renderBody(tpl: string, v: SignalVars, columns: EmailColumn[]): { html: string; text: string }`
- `buildEml(m: { to: string[]; cc: string[]; subject: string; html: string; text: string }): string`
- `workTypeFrom(scope: unknown, scopeDetail: string|null): string|null`
- `emlFileName(rows: SignalRow[]): string`

- [ ] Tests: `{site}` = clientCode (siteCode fallback) for one row, `"3 sites"` for three; `{documento}` distinct joined with ", " and " e " last; unknown `{x}` kept; `{tabela}` in body → `<table` with header cells in column order and `jan/2027` for target `2027-01`, `15/01/2027` for deadline, `—` for nulls, `Cidade/UF` = `Campinas/SP`; text part has a plain table; `<b>&` in body escaped to `&lt;b&gt;&amp;`; newlines → `<br>`; `buildEml` has `X-Unsent: 1`, `To:` joined by `, `, `Cc:`, subject `=?UTF-8?B?…?=` decoding back to the accented original, multipart/alternative with both parts base64; `workTypeFrom({workType:'Lógico'}, null)`='Lógico', `workTypeFrom(null,'Escopo: X; Tipo de obra: Físico; Outro: Y')`='Físico', both null → null; `emlFileName` sanitizes (`CE588624.eml`, `3-sites.eml`).
- [ ] Implement; `npx jest src/modules/email-signal` passes. Table styles inline: header bg `#a6a6a6`, color `#fff`, bold; cells centered, `1px solid #7f7f7f`; even rows `#d9d9d9`.

### Task 2: Template storage + superadmin API

**Files:**
- Create: `api/src/modules/email-signal/entities/project-email-template.entity.ts` (table `project_email_templates`: project_id uuid unique FK RESTRICT, subject varchar(300), body text, cc text[] default '{}', columns text[])
- Create: `api/src/modules/email-signal/dto/email-signal.dto.ts`, `email-templates.service.ts`, `email-signal.controller.ts`, `email-signal.module.ts`; register in `app.module.ts`
- Create: migration via `npm run migration:generate -- src/migrations/ProjectEmailTemplates`
- Test: `api/test/email-signal.e2e-spec.ts`

**Interfaces — Produces:** `GET /email-templates` → `{ items: {id,name,active,custom}[] }`; `GET /email-templates/:projectId` → `{ projectId, custom, subject, body, cc, columns }`; `PUT /email-templates/:projectId` (body `{subject, body, cc, columns}`) → same view; audit `email_template.update`.

- [ ] e2e: another admin gets 403 on all three; superadmin GET of a fresh project returns `custom:false` + defaults; PUT saves and GET returns it; PUT with invalid e-mail in cc, unknown column, repeated column, empty columns → 400; unknown project → 404.
- [ ] Implement; migration has only the new table; `migration:generate --check` clean.

### Task 3: Signal preview and .eml

**Files:**
- Create: `api/src/modules/email-signal/email-signal.service.ts` (+ controller routes in the same controller file, class `EmailSignalController`, `@RequireAdmin()`)
- Test: same e2e file

**Interfaces:** query `SignalQuery { partnerId: uuid; activityIds?: uuid[] (comma list); siteIds?: uuid[]; projectDeliverableId?: uuid }` exactly one of activityIds/siteIds. `GET /email-signal/preview` → `{ to, cc, subject, html, count, executor, missingRecipient }`; `GET /email-signal/eml` → `message/rfc822`, attachment, `Cache-Control: no-store`.

- [ ] e2e: tasks of executor A and B on the same project; preview with all ids + partnerId A → count = A's only, `to` = A's login e-mail, cc from the template, subject rendered; executor without login → `missingRecipient:true`, `to:[]`; siteIds path returns A's tasks on those sites; ids of two projects → 400; nothing for that executor → 404; both or neither of activityIds/siteIds → 400; PMO 403; eml response has content-type `message/rfc822` and `X-Unsent: 1`.
- [ ] Implement with one SQL: activities + sites + projects + deliverable_types + targets + `LEFT JOIN pmo_site_links/pmo_sites` for workType, `to_char(dueDateSql(),'YYYY-MM-DD')`, ordered by site_code, deliverable position.

### Task 4: Front — Controle de e-mail page

**Files:**
- Create: `front/src/features/email-signal/api.ts` (types + query hooks), `front/src/pages/admin/EmailControlPage.tsx`
- Modify: `front/src/App.tsx` (route `email` under the superAdmin guard), `front/src/components/shells/AppShell.tsx` (item "Controle de e-mail", `/admin/email`, icon `Mail`, hidden like `/admin/ia`, in `NOT_FOR_PMO`)
- Test: `front/src/pages/admin/EmailControlPage.test.tsx`

- [ ] Test: renders form for a selected project, toggling a column and moving it up changes the PUT payload order; cc split by `;`, `,`, spaces and newlines.
- [ ] Implement: project select; subject; body (multiline); cc textarea; columns list with checkbox + up/down; "Restaurar padrão"; placeholders help; save.

### Task 5: Front — dialog and buttons

**Files:**
- Create: `front/src/features/email-signal/EmailSignalDialog.tsx` (props `{ open; onClose; partnerId; activityIds?: string[]; siteIds?: string[]; projectDeliverableId?: string|null }`)
- Modify: `ActivityPage.tsx` (ExecutorPanel, admin with partner), `SitePage.tsx` (StepFlow step with partner, canEdit), `BoardPage.tsx` and `SitesTab.tsx` (after a successful assign with a partner, a Note with the button)
- Test: `front/src/features/email-signal/EmailSignalDialog.test.tsx`

- [ ] Test: shows Para/Cc/Assunto from the preview, warning when `missingRecipient`, button calls `download('/email-signal/eml', query, …)`.
- [ ] Implement; preview in `<iframe sandbox="" srcDoc>`.

### Task 6: Docs and verification
- [ ] `docs/DECISOES.md` row I109.
- [ ] API: tsc, lint, unit, e2e, build. Front: tsc -b, lint, vitest, build.
- [ ] Browser (local): superadmin edits a template; admin opens the dialog from a task, downloads the .eml; check file headers.
- [ ] `/code-review`.
