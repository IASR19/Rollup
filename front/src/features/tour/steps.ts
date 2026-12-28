import type { Role } from '@/shared/api/client';

import { navTarget, type TourSegment } from './tour';

/**
 * The guided tour of each role: one segment per page, in order. The way to the next page and the
 * last step ("Ver tutorial") are added by stepsOf (tour.ts). Targets are data-tour names.
 */
export const TOURS: Record<Role, TourSegment[]> = {
  ADMIN: [
    {
      key: 'home',
      path: '/admin',
      label: 'Visão geral',
      steps: [
        {
          title: 'Bem-vindo ao Rollup',
          body: 'Em uns 2 minutos você vê onde fica cada coisa: projetos, quadro de tarefas, Painel PMO, executores e pagamentos. Use “Próximo” para avançar ou “Pular” para sair quando quiser.',
        },
        {
          target: 'admin-stats',
          title: 'O rollout num relance',
          body: 'Os números da última planilha do PMO: quantos PMTS estão prontos para a nossa Pré-Solução (WR pendente), e o projeto executivo deles: quantos temos, quantos estão pendentes (cobrar) e quantos ainda falta conferir. No fim, as tarefas atrasadas em todos os projetos.',
        },
        {
          target: 'home-sheet',
          title: 'Cada projeto da planilha',
          body: 'Uma linha por mega projeto da planilha, com a barra do que falta para nós. Dá para agrupar de outro jeito (objetivo, programa, tipo de PMTS, onda). Clique numa linha para ver a fila de Pré-Solução só dela, mês a mês.',
        },
        {
          target: 'home-projects',
          title: 'Os projetos no Rollup',
          body: 'Cada projeto do Rollup com os sites por etapa, as tarefas atrasadas, as que esperam revisão e a próxima meta.',
        },
        {
          target: 'nav-menu',
          title: 'O menu',
          body: 'Cada área do Rollup fica aqui. O tutorial passa pelas principais, uma tela por vez.',
        },
      ],
    },
    {
      key: 'projects',
      path: '/admin/projetos',
      label: 'Projetos e sites',
      steps: [
        {
          target: 'projects-list',
          title: 'Os projetos',
          body: 'Cada projeto tem o seu pipeline de documentos, prazos (SLA), valores, metas mensais e sites. Clique num projeto para abrir.',
        },
        {
          target: 'projects-new',
          superAdminOnly: true,
          title: 'Novo projeto',
          body: 'Comece por aqui: nome, cliente e a regra que libera o próximo documento do site (aprovação interna ou do cliente).',
        },
        {
          title: 'Dentro de um projeto',
          body: '“Sites”: a lista dos sites e o executor de cada etapa. “Importar planilha”: traz sites em lote. “Importar do Painel PMO”: traz os PMTS da planilha do PMO. “Configuração”: pipeline, SLA, valores e motivos de reprovação.',
        },
      ],
    },
    {
      key: 'board',
      path: '/admin/quadro',
      label: 'Quadro',
      steps: [
        {
          target: 'board-filters',
          title: 'Filtros do quadro',
          body: 'Escolha o projeto e, se quiser, um documento ou um executor. O quadro mostra uma tarefa por site e etapa.',
        },
        {
          target: 'board-columns',
          title: 'Arraste para avançar',
          body: 'Cada coluna é uma situação da tarefa. Arraste o cartão para a próxima: só as colunas permitidas aceitam, e reprovar pede categoria e motivo. Tarefa parada por um problema vai para Pendência, com o prazo pausado. Clique no cartão para abrir a tarefa.',
        },
        {
          target: 'board-select',
          title: 'Selecionar tarefas',
          body: 'Marque vários cartões de uma vez para atribuir a um executor, remover o executor ou excluir. Nos entregues, em revisão e enviados ao cliente, para aprovar ou reprovar todos juntos.',
        },
      ],
    },
    {
      key: 'pmo',
      path: '/admin/pmo',
      label: 'Painel PMO',
      steps: [
        {
          target: 'pmo-import',
          title: 'A planilha do PMO',
          body: 'Importe aqui a planilha diária do PMO. O Rollup lê a aba BASE e o recorte do Painel (abas SN e AS).',
        },
        {
          target: 'pmo-tabs',
          title: 'Duas visões',
          body: '“Visão do Rollup”: números, funil e o que falta para nós. “Como no Excel”: o Painel igual ao da planilha, com a esteira SN e AS.',
        },
        {
          target: 'pmo-slicers',
          title: 'Filtros do Painel',
          body: 'Funcionam como as segmentações do Excel: um clique mostra só o item, Ctrl+clique soma ou tira itens, Shift+clique pega um intervalo e o funil limpa. Valem para a página inteira.',
        },
      ],
    },
    {
      key: 'docs',
      path: '/admin/docs',
      label: 'Docs auxiliares',
      steps: [
        {
          target: 'docs-projects',
          title: 'Templates e premissas',
          body: 'Os documentos de apoio de cada projeto. Escolha o projeto e arraste arquivos ou pastas inteiras do computador; cada arquivo mostra quem enviou e quando. Os executores do projeto só baixam.',
        },
      ],
    },
    {
      key: 'partners',
      path: '/admin/parceiros',
      label: 'Executores',
      steps: [
        {
          target: 'partners-new',
          title: 'Novo executor',
          body: 'Cadastre quem produz os documentos. Você informa nome e e-mail e o Rollup gera uma senha provisória, ou manda um link para a pessoa se cadastrar.',
        },
        {
          target: 'partners-list',
          title: 'Os executores',
          body: 'Quem está ativo, quem ainda não tem login e a empresa de cada um. Em “Projetos” você libera um projeto para a pessoa acompanhar mesmo sem tarefa: ela vê os docs auxiliares, mas continua vendo só as tarefas dela.',
        },
      ],
    },
    {
      key: 'finance',
      path: '/admin/financeiro',
      label: 'Financeiro',
      steps: [
        {
          target: 'finance-partners',
          title: 'Valores por executor',
          body: 'Um documento vira “a receber” quando o cliente aprova. Aqui está quanto cada executor tem a receber.',
        },
        {
          target: 'finance-close',
          title: 'Fechar o mês',
          body: 'No fim do mês, o fechamento junta o que cada executor tem a receber e marca como pago.',
        },
        {
          target: 'finance-closings',
          title: 'Fechamentos',
          body: 'Os fechamentos de cada mês. Clique em um para ver os documentos pagos ou cancelá-lo.',
        },
        {
          target: navTarget('/admin/usuarios'),
          title: 'Usuários e Cadastros',
          body: 'Em “Usuários” você cria as contas do PMO e de outros admins. Em “Cadastros” ficam os documentos e escopos que os projetos usam.',
        },
      ],
    },
  ],
  PARTNER: [
    {
      key: 'activities',
      path: '/parceiro',
      label: 'Minhas atividades',
      steps: [
        {
          title: 'Bem-vindo ao Rollup',
          body: 'Aqui você recebe os sites e documentos que precisa entregar. Em 1 minuto você vê onde fica cada coisa. Use “Próximo” para avançar ou “Pular” para sair.',
        },
        {
          target: 'partner-stats',
          title: 'Seus números',
          body: 'O que está a fazer, em andamento, esperando liberação, atrasado e em revisão pela equipe Rollup.',
        },
        {
          target: 'partner-views',
          title: 'Filtrar a lista',
          body: '“Para fazer” mostra o que precisa de você agora. Também dá para ver só as atrasadas, as que estão em revisão ou todas. A busca acha um site ou uma cidade.',
        },
        {
          target: 'partner-list',
          title: 'Cada linha é um documento de um site',
          body: 'Clique na linha para abrir a atividade: lá você baixa o pacote de entrada, envia o arquivo, informa a sua previsão de entrega e responde pendências.',
        },
      ],
    },
    {
      key: 'dashboard',
      path: '/parceiro/painel',
      label: 'Meu painel',
      steps: [
        {
          target: 'partner-receivable',
          title: 'A receber',
          body: 'Documentos que o cliente já aprovou e que ainda não entraram num fechamento do mês.',
        },
        {
          target: 'partner-payments',
          title: 'Pagamentos recebidos',
          body: 'Um fechamento por mês. Clique para ver os documentos pagos.',
        },
      ],
    },
    {
      key: 'docs',
      path: '/parceiro/docs',
      label: 'Docs auxiliares',
      steps: [
        {
          target: 'docs-projects',
          title: 'Templates e premissas',
          body: 'Templates, premissas e documentos de apoio dos seus projetos. Escolha o projeto e clique em um arquivo para baixar; uma pasta inteira sai em .zip.',
        },
      ],
    },
  ],
  // The PMO reads the admin pages under /pmo (no Financeiro): the same places, read-only.
  PMO: [
    {
      key: 'home',
      path: '/pmo',
      label: 'Visão geral',
      steps: [
        {
          title: 'Bem-vindo ao Rollup',
          body: 'Você acompanha todo o rollout: projetos, sites, quem está fazendo cada documento, o quadro de tarefas e o Painel PMO. É só consulta: criar e alterar fica com a equipe Rollup. Use “Próximo” para avançar ou “Pular” para sair.',
        },
        {
          target: 'admin-stats',
          title: 'O rollout num relance',
          body: 'Os números da última planilha do PMO: quantos PMTS estão prontos para a nossa Pré-Solução (WR pendente), e o projeto executivo deles: quantos temos, quantos estão pendentes (cobrar) e quantos ainda falta conferir. No fim, as tarefas atrasadas em todos os projetos.',
        },
        {
          target: 'home-sheet',
          title: 'Cada projeto da planilha',
          body: 'Uma linha por mega projeto da planilha, com a barra do que falta para nós. Dá para agrupar de outro jeito (objetivo, programa, tipo de PMTS, onda). Clique numa linha para ver a fila de Pré-Solução só dela, mês a mês.',
        },
        {
          target: 'home-projects',
          title: 'Os projetos no Rollup',
          body: 'Cada projeto do Rollup com os sites por etapa, as tarefas atrasadas, as que esperam revisão e a próxima meta.',
        },
        {
          target: 'nav-menu',
          title: 'O menu',
          body: 'Cada área do Rollup fica aqui. O tutorial passa pelas principais, uma tela por vez.',
        },
      ],
    },
    {
      key: 'projects',
      path: '/pmo/projetos',
      label: 'Projetos e sites',
      steps: [
        {
          target: 'projects-list',
          title: 'Os projetos',
          body: 'Cada projeto tem o seu pipeline de documentos, prazos (SLA), metas mensais e sites. Clique num projeto para abrir.',
        },
        {
          title: 'Dentro de um projeto',
          body: '“Sites”: a lista dos sites e o executor de cada etapa; clique num site para ver os documentos, o pacote de entrada e o histórico. “Configuração”: o pipeline, os prazos e as metas. “Exportar para reunião” gera os gráficos e a planilha do projeto.',
        },
      ],
    },
    {
      key: 'board',
      path: '/pmo/quadro',
      label: 'Quadro',
      steps: [
        {
          target: 'board-filters',
          title: 'Filtros do quadro',
          body: 'Escolha o projeto e, se quiser, um documento ou um executor. O quadro mostra uma tarefa por site e etapa.',
        },
        {
          target: 'board-columns',
          title: 'Onde cada tarefa está',
          body: 'Cada coluna é uma situação da tarefa, com quem está fazendo e o prazo. Clique no cartão para ver a tarefa: entregas, revisões, prazos, histórico e os arquivos para baixar.',
        },
      ],
    },
    {
      key: 'pmo',
      path: '/pmo/pmo',
      label: 'Painel PMO',
      steps: [
        {
          target: 'pmo-tabs',
          title: 'Duas visões',
          body: '“Visão do Rollup”: números, funil e o que falta para nós. “Como no Excel”: o Painel igual ao da planilha, com a esteira SN e AS.',
        },
        {
          target: 'pmo-slicers',
          title: 'Filtros do Painel',
          body: 'Funcionam como as segmentações do Excel: um clique mostra só o item, Ctrl+clique soma ou tira itens, Shift+clique pega um intervalo e o funil limpa. Valem para a página inteira.',
        },
      ],
    },
    {
      key: 'docs',
      path: '/pmo/docs',
      label: 'Docs auxiliares',
      steps: [
        {
          target: 'docs-projects',
          title: 'Templates e premissas',
          body: 'Os templates, as premissas e os documentos de apoio de cada projeto, com quem enviou cada arquivo e quando. Clique para baixar.',
        },
      ],
    },
    {
      key: 'partners',
      path: '/pmo/parceiros',
      label: 'Executores',
      steps: [
        {
          target: 'partners-list',
          title: 'Os executores',
          body: 'Quem produz os documentos: quem está ativo, quem já tem login e a empresa de cada um.',
        },
        {
          target: navTarget('/pmo/usuarios'),
          title: 'Usuários e Cadastros',
          body: 'Em “Usuários” você vê quem tem acesso ao Rollup. Em “Cadastros” ficam os documentos, os escopos e os feriados que os projetos usam.',
        },
      ],
    },
  ],
};
