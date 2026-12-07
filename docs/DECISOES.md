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
