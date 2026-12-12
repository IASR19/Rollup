# Controle de e-mail e "Sinalizar via e-mail" — desenho

Data: 2026-12-11. Aprovado pelo usuário na conversa.

## Por quê
Ao atribuir tarefas a um executor, o admin quer mandar, **do próprio Outlook**, um e-mail formal da
demanda para o executor com o time em cópia, para que todos tenham registro do que foi demandado.
O aviso automático do sistema (I106) continua; este é um e-mail a mais, montado pelo Rollup e
enviado pela pessoa.

## Objetivos
- Guia **Controle de e-mail**, só do superadmin: escolhe o projeto e edita o modelo de e-mail
  daquele projeto: **assunto**, **corpo**, **cópia (Cc)** e **colunas da tabela** (quais e em que ordem).
- Botão **Sinalizar via e-mail** para qualquer admin: monta o e-mail com o modelo do projeto e os
  dados reais das tarefas e baixa um arquivo **.eml** (rascunho, `X-Unsent: 1`) que o Outlook abre
  pronto para enviar: Para = executor, Cc = time, assunto, corpo com **tabela HTML de verdade**.
- **Um e-mail por executor**, com todas as tarefas dele juntas. Um executor nunca vê a demanda de outro.

## Não objetivos
- O Rollup não envia este e-mail (quem envia é a pessoa, pelo Outlook).
- Não muda o e-mail automático de atribuição (I106).
- PMO e executor não veem o botão nem a guia.

## Abordagens consideradas
| Abordagem | Troca | Escolha |
|---|---|---|
| Arquivo `.eml` gerado no servidor | Tabela HTML real, Para/Cc/assunto preenchidos; um clique a mais (abrir o download); melhor no Outlook clássico | **Escolhida pelo usuário** |
| `mailto:` + tabela copiada para colar | Abre na hora em qualquer Outlook; exige Ctrl+V | Não |
| Só `mailto:` | Mais simples; corpo só texto, sem tabela, pode ser cortado | Não |

## Desenho

### Modelo por projeto (tabela `project_email_templates`)
- Um por projeto (`project_id` único): `subject` (até 300), `body` (texto, até 10 000), `cc` (`text[]`,
  até 50 e-mails válidos), `columns` (`text[]`, 1 a 9 chaves distintas, na ordem).
- Sem modelo salvo, vale o **padrão**:
  - assunto `[{projeto}] Demanda de {documento} - Site {site}`
  - corpo `Olá, {executor}.\n\nSegue a demanda:\n\n{tabela}\n\nQualquer dúvida, estamos à disposição.`
  - cópia vazia; todas as colunas na ordem abaixo.
- Campos que se preenchem sozinhos (assunto e corpo): `{projeto}` (nome; o codinome se o projeto é confidencial, porque o e-mail vai para o executor), `{codinome}`,
  `{documento}` (nomes distintos dos documentos, "Pré-Solução e TSSR"), `{site}` (código do cliente,
  ou a sigla se não houver; com várias tarefas, "N sites"), `{sigla}`, `{executor}`, `{quantidade}`,
  `{tabela}` (só no corpo). Campo desconhecido fica como está.
- Colunas (chave → título): `SIGLA` Sigla · `CLIENT_CODE` Código do cliente · `SITE` Site ·
  `CITY_UF` Cidade/UF · `TARGET` Meta (mês, "jan/2027") · `DOCUMENT` Documento · `SCOPE` Escopo ·
  `WORK_TYPE` Tipo de obra · `DEADLINE` Deadline (DD/MM/AAAA, prazo efetivo da tarefa) · `VALUE` Valor (valor do documento pago ao executor, I61; "a definir" sem valor).
- Valores (pedido em 2026-12-11): `{valor}` = total da demanda para o executor; `{valores}` = tabela Documento × Valor de todo o pipeline do projeto. O corpo padrão mostra a demanda, os valores acordados e quanto o executor vai receber.
- Tipo de obra: `pmo_sites.scope->>'workType'` pelo vínculo `pmo_site_links`; sem vínculo, o trecho
  "Tipo de obra: X" do `scope_detail`; senão vazio.
- Visual da tabela (como a imagem do usuário): cabeçalho cinza com texto branco em negrito, tudo
  centralizado, bordas finas, linhas alternando branco e cinza claro. Estilos inline (Outlook).

### API
- `GET /email-templates` (superadmin): projetos (id, nome, ativo, se tem modelo).
- `GET /email-templates/:projectId` (superadmin): o modelo salvo ou o padrão (`custom: false`).
- `PUT /email-templates/:projectId` (superadmin): grava (upsert); auditado `email_template.update`.
- `GET /email-signal/preview` (admin) e `GET /email-signal/eml` (admin), mesmos parâmetros:
  `partnerId` (obrigatório) e **um** de `activityIds` (até 200) ou `siteIds` (até 200, com
  `projectDeliverableId` opcional). Só entram tarefas não excluídas **desse executor** (por site, só as em aberto); nenhuma → 404;
  de mais de um projeto → 400.
  - preview: `{ to[], cc[], subject, html, count, executor, missingRecipient }`.
  - eml: `message/rfc822`, `attachment; filename="<site ou N-sites>.eml"`, `no-store`.
- Para = e-mails das contas ativas do executor (`users.partner_id`). Sem conta: Para vazio e
  `missingRecipient: true`.

### Tela
- Menu **Controle de e-mail** (só superadmin, como a Gestão de IA; fora do PMO): escolher projeto;
  editar assunto, corpo, cópia (separados por `;`, vírgula ou linha), colunas (caixinha + setas);
  "Restaurar padrão"; lista dos campos automáticos.
- Diálogo **Sinalizar via e-mail**: mostra Para, Cc, assunto e a prévia do corpo (iframe sem
  scripts); aviso quando o executor não tem login; botão "Abrir no Outlook (.eml)" baixa o arquivo.
- Onde aparece (só admin): painel do executor na **tarefa**; cada etapa com executor no **fluxo da
  página do site**; depois de atribuir em massa no **Quadro** e na **lista de sites** (um aviso com o botão).

## Deixado para quem implementa
Nomes de arquivos/componentes, textos de ajuda, limites exatos de tamanho dentro do razoável.
