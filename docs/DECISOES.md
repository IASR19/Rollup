# Registro de decisões — Rollup

Decisões tomadas durante a construção. Cada linha diz **o que** foi decidido, **por quê** e **quem** decidiu
(o líder de projetos, na etapa de dúvidas, ou a implementação, quando o documento não definia e foi escolhido o caminho mais simples).

## Etapa de dúvidas (07/12/2026) — decididas pelo líder de projetos

| # | Tema | Decisão |
|---|---|---|
| D1 | Stack | Padrão `arq-mono`: API NestJS + TypeORM + PostgreSQL, front React + Vite + MUI, **um** projeto na Vercel (front estático + API serverless no mesmo domínio), banco no Railway, CI no GitHub Actions. Substitui a stack da seção 9 do documento (Next.js/Prisma/Tailwind). Recharts, dnd-kit e a regra de pipeline em módulo único continuam. |
| D2 | Parceiro × pessoas | A atividade é atribuída à **empresa parceira**; todas as pessoas da empresa veem e trabalham nela. Profissional PJ = empresa com uma pessoa. |
| D3 | Arquivos em produção | **Cloudflare R2** (compatível com S3, sem custo de download). MinIO no desenvolvimento. |
| D4 | .zip de fotos | O .zip enviado é guardado como está e o parceiro baixa o mesmo arquivo. Para vários arquivos soltos, "baixar tudo" monta o .zip **no navegador**. Nada é descompactado no servidor. |
| D5 | E-mail | **Resend**. Enquanto não houver chave/domínio, o envio fica desligado (`MAIL_DRIVER=log`) e o link de acesso é mostrado ao admin para copiar. |
| D6 | Vercel | Plano **Pro** (uso comercial). |
| D7 | Planilha de demanda | Não há amostra do cliente: a Rollup terá um modelo próprio baixável e o mapeamento manual de colunas cobre outros formatos. |
| D8 | Banco local | PostgreSQL 18 nativo, porta 5432, usuário `rollup`, banco `rollup-local`. Os testes e2e usam o schema `e2e` do mesmo banco. |

## Decididas na implementação (caminho mais simples)

| # | Fase | Decisão | Motivo |
|---|---|---|---|
| I1 | 0 | A etapa do site no pipeline será **calculada** a partir dos entregáveis, não guardada. | Evita duas fontes de verdade. |
| I2 | 0 | "Entregar" exigirá subir um arquivo. | Toda entrega tem revisão rastreável. |
| I3 | 0 | A data planejada será sugerida pelo SLA e editável pelo admin. | Seção 6 diz que as datas são definidas pelo admin. |
| I4 | 0 | Uma única empresa usa a plataforma (sem multi-inquilino). | Não há requisito de vários clientes da plataforma. |
| I5 | 0 | Permissões por **capacidade** (`common/auth/permissions.ts`), não por papel. Rota sem declaração = só ADMIN. | Futuro "revisor interno" = uma linha no mapa de papéis, sem mexer em rotas. |
| I6 | 0 | Usuários são criados **sem senha**; recebem um link de uso único (convite 7 dias). Esqueceu a senha → o admin gera um novo link (48 h). Não há "esqueci minha senha" self-service. | Menos superfície pública; o admin controla quem entra. |
| I7 | 0 | Bloqueio após **5 senhas erradas seguidas, por 15 minutos**. Usar um novo link de acesso desbloqueia. | Requisito "bloqueio após tentativas repetidas". |
| I8 | 0 | A mensagem de conta bloqueada é específica (revela que o e-mail existe). | Ferramenta interna com poucos usuários; ajuda o usuário a saber o que fazer. |
| I9 | 0 | Inativar uma empresa parceira derruba na hora a sessão de todas as pessoas dela e impede novos logins. | Isolamento do parceiro. |
| I10 | 0 | PMO não vê nenhuma rota de parceiros nem `/partners/me`. | "Não vê dados individuais de parceiros". |
| I11 | 0 | O armazenamento em banco (bytea) do template foi removido; arquivos entram na fase 3 via S3/R2 com URL assinada. | Limite de ~4,5 MB por requisição na Vercel não comporta pastas de fotos. |
| I12 | 0 | Logo redesenhado em SVG a partir do guia de identidade (só havia PNG). | Substituir pelo SVG oficial quando existir (`front/src/components/brand/Logo.tsx` e `front/public/favicon.svg`). |
| I13 | 0 | Teste de "inventário de rotas": toda rota acessível a PARCEIRO ou PMO precisa estar listada de propósito em `api/test/isolation.e2e-spec.ts`. | Uma rota nova aberta por engano quebra o teste. |
| I14 | 1 | **Ajusta a I1**: a etapa do site é derivada dos entregáveis, mas fica **guardada em cache** (`sites.stage`) e é recalculada na mesma transação de toda mudança de estado. | Filtros, funil e painéis sobre milhares de sites sem recalcular a cada consulta. Continua havendo uma única fonte de verdade (as atividades). |
| I15 | 1 | A planilha é lida **no navegador** (exceljs) e enviada como linhas JSON já mapeadas; limite de 5.000 linhas por importação e corpo JSON de 4 MB. | A Vercel limita o corpo da requisição a ~4,5 MB; ler o .xlsx no servidor exigiria upload de arquivo. |
| I16 | 1 | Na reimportação, **célula vazia mantém o valor atual** (nunca apaga). Para apagar um campo, edite o site na tela. | Planilhas parciais do cliente não podem destruir dados já tratados. |
| I17 | 1 | A chave da importação é projeto + código do cliente, comparado **exatamente** (sem ignorar maiúsculas). Códigos repetidos na mesma planilha invalidam as linhas repetidas. | Regra simples e previsível; o código vem do sistema do cliente. |
| I18 | 1 | Uma meta (mês) citada na planilha e ainda inexistente é **criada automaticamente** no projeto; a prévia avisa quais serão criadas. | Evita o passo manual de cadastrar metas antes de importar. |
| I19 | 1 | Com linhas inválidas, a importação é recusada; o admin pode optar por **importar só as válidas** (as demais vão para o relatório de erros). | Corrigir 3 linhas não deve travar 1.997. |
| I20 | 1 | A atribuição do parceiro é por **atividade** (documento do site). Na ação em massa, sem escolher documento, vale para todos os documentos do site. Só muda o parceiro de atividades bloqueadas, a fazer ou em andamento; as demais são puladas e contadas. | Pré-Solução e PPI podem ser feitos por empresas diferentes; uma entrega já feita não muda de dono. |
| I21 | 1 | Excluir site (lógico) só é possível se nenhuma atividade dele começou. | Preserva histórico e arquivos de produção. |
| I22 | 1 | Escopos, tipos de documento (TSSR, Pré-Solução, PPI, PDI), feriados nacionais 2026–2028 e a configuração inicial vêm de uma **migration de dados**; o admin edita depois. Feriados estaduais/municipais são cadastrados à mão. | Todo ambiente nasce utilizável. |
| I23 | 1 | Pipeline padrão de projeto novo: Pré-Solução (SLA 5 dias úteis) → PPI (10). Categorias de reprovação padrão: Energia, Estrutura, Equipamento, Transmissão, Desenho, Preenchimento, Outro. | Ponto de partida editável. |
| I24 | 1 | Remover um documento do pipeline só é permitido se nenhuma atividade dele saiu de "bloqueado/a fazer"; as atividades intocadas são excluídas logicamente. Incluir um documento cria as atividades em todos os sites. | Mudança de pipeline no meio do projeto sem perder trabalho. |
| I25 | 2 | O prazo de SLA (`sla_due_date`) é fixado quando a atividade fica disponível (A fazer + pacote pronto): data disponível + N dias úteis, pulando fins de semana e a tabela de feriados. A data planejada nasce igual a esse prazo e o admin pode mudar. Prazo efetivo = replanejada → planejada → SLA. | Uma definição única de "atrasado" para Kanban, filtros e painéis. |
| I26 | 2 | Se o pacote de entrada volta a "não pronto" antes de a atividade começar, o relógio do SLA é zerado (e a data planejada, se só espelhava o SLA). | O parceiro não pode ser cobrado por um prazo que começou sem material. |
| I27 | 2 | Toda mudança de estado envia o estado que a pessoa viu (`expectedState`); se a atividade mudou nesse meio tempo, a API responde 409 e a tela recarrega. A linha é travada (`FOR UPDATE`) durante a transição. | Dois usuários arrastando o mesmo cartão. |
| I28 | 2 | Reprovação interna e devolução do cliente abrem a revisão seguinte (REV01, REV02…), limpam a data real e exigem um arquivo novo para entregar de novo. | Cada entrega fica ligada a uma revisão. |
| I29 | 2 | O parceiro vê o histórico da própria atividade, mas pessoas internas aparecem como "Equipe Rollup" e trocas de empresa aparecem sem os nomes. Projetos sigilosos mostram só o apelido. | Isolamento do parceiro. |
| I30 | 3 | Os arquivos vão **direto do navegador para o bucket** (multipart com URL assinada, partes de 16 MB, até 2 GB). A API só cria o envio, assina as partes e confere o tamanho final. Um envio interrompido continua de onde parou. | A função serverless não recebe arquivos grandes. |
| I31 | 3 | Nome padrão gerado pelo sistema: `<SITE>_<DOCUMENTO>_REVnn.<ext>`; vários arquivos na mesma revisão ganham `_2`, `_3`… O nome original fica guardado. | Padronização sem depender do parceiro. |
| I32 | 3 | Link de download expira em 5 minutos e todo download é auditado. Para outra empresa, um arquivo que não é dela responde 404 (igual a inexistente). | Não revela a existência de arquivos alheios. |
| I33 | 3 | Excluir arquivo é lógico e só para admin: o objeto continua no bucket. Envios abandonados há 7 dias são cancelados pelo cron diário. | Regra "nenhum arquivo é apagado de verdade". |
| I34 | 3 | Em desenvolvimento e testes, sem Docker, os arquivos ficam no disco (`STORAGE_DRIVER=local`, links assinados com HMAC apontando para a própria API). Em produção esse modo é recusado; usa-se R2. | Rodar tudo localmente sem MinIO. |
| I35 | 2 | Atividade **bloqueada** nunca conta como atrasada: o atraso aparece no documento anterior, que é quem trava. | O parceiro não pode agir sobre o que está bloqueado; contar duas vezes infla os números. |
| I36 | 4 | Cada decisão (aprovar/reprovar internamente, aprovação/devolução do cliente) grava uma **revisão** imutável com categoria, motivo e o checklist respondido (com o texto do item congelado). | Histórico de qualidade por revisão e base para os painéis de reprovação. |
| I37 | 4 | Se o projeto tem checklist para aquele tipo de documento, a revisão interna precisa responder todos os itens; **aprovar exige todos ok**. Sem checklist cadastrado, a decisão não pede checklist. A resposta do cliente não usa checklist. | Regra simples e verificável no servidor. |
| I38 | 4 | Anexos da revisão (arquivo marcado) são enviados pelo admin antes de decidir e ficam ligados à decisão quando ela é registrada; o parceiro só os vê depois disso. | O parceiro não vê rascunho de revisão. |
| I39 | 4 | Pendência pertence a um site (e opcionalmente a um documento) e tem um responsável: Parceiro, Equipe Rollup ou Cliente. O parceiro abre pendências só nas próprias atividades e resolve só as que são dele; o admin resolve e reabre qualquer uma. | Isolamento do parceiro e clareza de quem age. |
| I40 | 4 | Notificações no sino para tudo; **e-mail imediato** só quando há ação do parceiro (atividade atribuída, reprovação, devolução do cliente, pendência para a empresa). O resto vai no **resumo diário** (um e-mail por pessoa, só se houver algo; no máximo um por dia). E-mails saem depois que a transação confirma. | Evita excesso de e-mail e e-mail de algo que não aconteceu. |
| I41 | 1 | **Executor no lugar de empresa parceira** (pedido do usuário): a atividade é atribuída ao executor, que é uma pessoa (normalmente contrato PJ) com um único login. Cada executor vê **só as próprias atividades**. A **empresa** é um cadastro opcional (nome + CNPJ) para agrupar executores e não dá acesso a nada. Executor sem empresa = contrato direto com a pessoa. Substitui a decisão "a empresa inteira vê". | Pedido explícito; isolamento mais restrito e simples. |
| I42 | 1 | O executor é cadastrado junto com o login (nome + e-mail) na página Executores, que gera o link de acesso. Renomear o executor renomeia o login. A tabela interna continua `partners` (perfil PARTNER); na tela tudo se chama "Executor". | Um cadastro só, sem dois nomes para a mesma pessoa. |
| I43 | 2 | **Etapas em paralelo** (pedido do usuário): o executor pode **iniciar** uma etapa que ainda aguarda a anterior e enviar arquivos, mas só **entrega** quando a entrega estiver **liberada**. A liberação é automática quando a etapa anterior é aprovada (conforme o gatilho do projeto) e pode ser feita à mão pelo admin antes disso (na atividade, no site ou em massa). O executor é avisado. Substitui o bloqueio estrito da fase 2. | Pedido explícito: "pode executar o PPI, mas só submete quando eu autorizar". |
| I44 | 2 | O prazo de SLA começa na **liberação** (com o pacote de entrada pronto), não no início antecipado. Etapa não liberada nunca conta como atrasada. A liberação automática de uma etapa ainda **não iniciada** é desfeita se a anterior voltar (ex.: devolvida pelo cliente); a manual e a de etapa já iniciada permanecem. | O executor não é cobrado por trabalho antecipado voluntário. |
| I45 | 2 | **Fluxo por site**: cada etapa pode ser marcada como **"Já concluída"** (feita antes do Rollup: libera a próxima, não gera trabalho nem pagamento) ou **"Não se aplica"** (sai do fluxo; a dependência pula para a etapa anterior). Só etapas sem nenhuma entrega mudam. A etapa atual do site é a primeira pendente. O estado "Bloqueado" passou a se chamar "Aguardando liberação". | Pedido explícito: dizer quais etapas já foram concluídas e qual é a atual. |
| I46 | 3 | **Campos de anexo por projeto** ("Projeto antigo", "TSSR", "Pasta de fotos"…), editados na Configuração do projeto. Cada anexo do pacote de entrada vai para um campo (ou "Outros") e vale para o **site inteiro** ou **só para uma tarefa**. O executor vê, na tarefa, os anexos do site inteiro e os da própria tarefa, agrupados por campo; anexos de outra tarefa não chegam a ele (nem por download direto). | Pedido explícito: o executor abre a tarefa e vê todos os anexos dela, com nomes de campo definidos pelo admin. |
