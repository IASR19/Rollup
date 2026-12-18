# Colunas do Quadro configuráveis e coluna Pendência

Data: 2026-12-17. Pedido do Itamar, a partir do Quadro do projeto VIVO Sirius.

## Intenção
- O superadmin cria, edita, ordena e exclui colunas do Quadro **sem depender de programação**, dizendo quem
  coloca, quem vê, quem mexe e o que precisa ser informado. Primeiro uso: "Aguardar para envio".
- Uma tarefa travada vai para **Pendência** com o registro do problema (qual, quando foi levantado, para quem foi
  reportado) e só volta com o registro da solução (quem, quando, como).

## Decisões do usuário
1. Pendência: admins e o executor (na própria tarefa) abrem; **só admins** resolvem.
2. Prazo: **pausa e continua**. Ao resolver, anda os mesmos dias úteis em que ficou parada.
3. Colunas e ordem: **cada projeto tem o seu quadro**.
4. Permissões: **por perfil** (superadmin, admin, PMO, executor) **e, se quiser, pessoas**.

## Abordagens
| Abordagem | Troca | Escolha |
|---|---|---|
| Coluna ligada a uma etapa do fluxo (`base_state`); Pendência é um estado do sistema | Prazo, pagamento, liberação e relatórios não mudam | **Sim** |
| Cada coluna vira um estado novo do fluxo | Exigiria definir o efeito de cada uma em prazo, pagamento e próxima etapa | Não |
| Só etiqueta no cartão | Sem regra nem permissão | Não |

## Colunas configuráveis
- `board_columns` (por projeto): título, `base_state` (qualquer coluna do fluxo menos Pendência), quem **coloca**,
  quem **vê**, quem **mexe** (perfis + pessoas em cada um), exigências (executor, arquivo da entrega, prazo) e
  até 10 **campos a preencher** ao colocar (texto, data, lista de opções, confirmação; obrigatório ou não).
- `project_boards`: a ordem de todas as colunas do projeto, as do sistema e as criadas. Só exibição.
- `activities.board_column_id`: onde o cartão está. Vale só enquanto o estado é o da coluna: ao mudar de
  estado, é limpo. Em Pendência é mantido, e o cartão volta para a mesma coluna.
- **Mexer** = tirar o cartão da coluna, inclusive avançando a tarefa. Quem não pode, recebe o aviso.
- O superadmin sempre **vê** (precisa configurar), mas só coloca e mexe se a regra o incluir.
- Quem não vê a coluna vê o cartão na etapa do fluxo; a API não manda o nome da coluna nem o histórico dela.
- Um admin pode arrastar de uma etapa anterior direto para a coluna: vale como mover para a etapa dela e,
  em seguida, colocar, com a mesma confirmação de hoje.
- Executor e PMO mudam de coluna pela página da tarefa (o executor não tem Quadro); o PMO também arrasta.
- Excluir (ou trocar a etapa de) uma coluna devolve os cartões para a etapa do fluxo.
- "Copiar de outro projeto": traz colunas (sem repetir título) e a ordem.

## Pendência
- Novo estado `PENDING`. Entra de **A fazer** ou **Em andamento**; volta para o estado de onde saiu.
- Registro na tabela `issues` (já existia): `title`, `description`, `owner`, mais `raised_on`, `reported_to`,
  `solved_by`, `solved_on` e `paused_state` (de onde a tarefa saiu; nulo = pendência antiga, que não para a tarefa).
- Enquanto está em Pendência: não inicia, não entrega, não atrasa, não sai do fluxo. Executor e datas podem mudar.
- Ao resolver, as datas (SLA, planejada, replanejada) andam os dias úteis entre a entrada e a resolução
  **registradas no sistema** (as datas digitadas são informativas).
- Avisos (sino e e-mail): aberta pelo executor → admins; aberta ou resolvida pelo admin → executor.
- Projeto confidencial: o executor não vê "reportada para" nem "resolvida por", e o nome do cliente é removido dos textos.
- As rotas antigas `/issues/:id/resolve` e `/reopen` recusam pendência que parou a tarefa.

## Fora do escopo
Esconder ou renomear colunas do sistema; campos ao **tirar** de uma coluna criada; anexos na pendência.
