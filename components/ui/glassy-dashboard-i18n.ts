/**
 * Dicionário de tradução da "casca" do GlassyDashboard em modo `institucional`
 * (ver `painel-relatorios.tsx`). Cobre só navegação, botões, badges estruturais,
 * títulos/subtítulos de view, textos de estado da carteira, cabeçalhos de tabela,
 * nomes de lane do quadro Operations e o filtro de período — nunca o conteúdo
 * fictício individual (itens do Operations board, linhas de "Recent activity",
 * nomes de empresas, dias/datas de gráfico, badges de status de item).
 *
 * O seletor de idioma (`glassy-dashboard.tsx`) só existe em modo `institucional`;
 * o demo (`glassy-dashboard-demo.tsx`) nunca lê este arquivo.
 */

export type Idioma = 'pt' | 'en' | 'es';

export const CHAVE_IDIOMA_LOCALSTORAGE = 'relatorios-abe-idioma';

export interface Dicionario {
  // Views (nome, nome curto pro dock mobile, descrição, prompt de busca)
  viewCommandLabel: string;
  viewCommandShort: string;
  viewCommandDescription: string;
  viewCommandPrompt: string;
  viewTrendsLabel: string;
  viewTrendsShort: string;
  viewTrendsDescription: string;
  viewTrendsPrompt: string;
  viewMetricsLabel: string;
  viewMetricsShort: string;
  viewMetricsDescription: string;
  viewMetricsPrompt: string;
  viewOperationsLabel: string;
  viewOperationsShort: string;
  viewOperationsDescription: string;
  viewOperationsPrompt: string;

  // Botões
  botaoVerTendencias: string;
  botaoVerMetricas: string;
  botaoExportarCsv: string;

  // Filtro de período
  periodo7: string;
  periodo30: string;
  periodo90: string;

  // Busca / placeholders
  ariaBuscarViews: (workspaceName: string) => string;
  /** Rótulo do botão de busca quando ele abre a assistente de IA (texto e voz). */
  ariaPerguntarIA: string;
  tituloBuscarDialog: (workspaceName: string) => string;
  placeholderEncontrarView: string;
  ariaEncontrarView: string;
  placeholderBuscarAtividade: string;
  ariaBuscarAtividade: string;

  // Tema
  ariaTemaParaEscuro: string;
  ariaTemaParaClaro: string;

  // Notificações
  ariaNotificacoes: string;
  tituloNotificacoes: string;
  tudoEmDia: string;
  marcarRevisado: string;

  // Idioma
  ariaIdioma: string;

  // Diálogo de item de trabalho
  fatoSistema: string;
  fatoResponsavel: string;
  fatoReferencia: string;

  // Tabela de atividade
  colAtividade: string;
  colOrigem: string;
  colStatus: string;
  colHorario: string;
  todosOsStatus: string;

  // Quadro Operations (lanes = estrutura, nunca os itens individuais)
  laneRevisao: string;
  laneAgendado: string;
  laneExecucao: string;
  laneExcecoes: string;
  todasAsColunas: string;
  ariaFiltrarColunas: string;
  tituloQuadroTrabalho: string;
  subtituloQuadroTrabalho: string;

  // Painel "Reporting snapshot"
  tituloResumoRelatorios: string;
  receitaECustos: string;
  ariaBaixarCsv: string;

  // Badge de dados fictícios
  dadosDemonstracao: string;

  // Estado da carteira (ADR-0005 / DEC-0088)
  carregueDados: string;
  carregandoCliente: string;
  carteiraCarregada: string;
  falhaCarregarCliente: string;
  falhaCarregarDados: string;
  erroCurto: string;
  carregandoCurto: string;
  semDadosPosicao: string;
  porPosicao: string;
  saldoDevedorTotal: string;
  valorPago: string;
  titulosLabel: string;
  devolvidos: string;
  receitaMetrica: string;
  visitantesMetrica: string;
}

const pt: Dicionario = {
  viewCommandLabel: 'Central de Comando',
  viewCommandShort: 'Comando',
  viewCommandDescription: 'Receita, automações e o que precisa da sua atenção.',
  viewCommandPrompt: 'Mostre o que precisa de atenção.',
  viewTrendsLabel: 'Tendências',
  viewTrendsShort: 'Tendências',
  viewTrendsDescription: 'Compare custos operacionais e receita ao longo do tempo.',
  viewTrendsPrompt: 'Como está a tendência de receita este mês?',
  viewMetricsLabel: 'Métricas',
  viewMetricsShort: 'Métricas',
  viewMetricsDescription: 'Acompanhe pedidos, tráfego e desempenho por dispositivo.',
  viewMetricsPrompt: 'Mostre o tráfego por dispositivo.',
  viewOperationsLabel: 'Operações Premium',
  viewOperationsShort: 'Operações',
  viewOperationsDescription: 'Gerencie aprovações, agendamentos e exceções entre sistemas.',
  viewOperationsPrompt: 'Quais ações estão esperando revisão?',

  botaoVerTendencias: 'Ver tendências',
  botaoVerMetricas: 'Ver métricas',
  botaoExportarCsv: 'Exportar CSV',

  periodo7: 'Últimos 7 dias',
  periodo30: 'Últimos 30 dias',
  periodo90: 'Últimos 90 dias',

  ariaBuscarViews: ws => `Pesquisar visões do ${ws}`,
  ariaPerguntarIA: 'Perguntar à assistente de IA sobre a carteira, por texto ou voz',
  tituloBuscarDialog: ws => `Pesquisar ${ws}`,
  placeholderEncontrarView: 'Encontre uma visão ou relatório',
  ariaEncontrarView: 'Encontrar uma visão do painel',
  placeholderBuscarAtividade: 'Buscar atividade',
  ariaBuscarAtividade: 'Buscar atividade',

  ariaTemaParaEscuro: 'Mudar para tema escuro',
  ariaTemaParaClaro: 'Mudar para tema claro',

  ariaNotificacoes: 'Notificações',
  tituloNotificacoes: 'Notificações',
  tudoEmDia: 'Você está em dia.',
  marcarRevisado: 'Marcar como revisado',

  ariaIdioma: 'Idioma',

  fatoSistema: 'Sistema',
  fatoResponsavel: 'Responsável',
  fatoReferencia: 'Referência',

  colAtividade: 'Atividade',
  colOrigem: 'Origem',
  colStatus: 'Status',
  colHorario: 'Horário',
  todosOsStatus: 'Todos os status',

  laneRevisao: 'Precisa de revisão',
  laneAgendado: 'Agendado',
  laneExecucao: 'Em execução',
  laneExcecoes: 'Exceções',
  todasAsColunas: 'Todas as colunas',
  ariaFiltrarColunas: 'Filtrar colunas das operações',
  tituloQuadroTrabalho: 'Quadro de trabalho ativo',
  subtituloQuadroTrabalho: 'Acompanhe ações na fila, aprovações e exceções de conectores.',

  tituloResumoRelatorios: 'Resumo de relatórios',
  receitaECustos: 'Receita e custos operacionais',
  ariaBaixarCsv: 'Baixar CSV de receita e despesas',

  dadosDemonstracao: 'Dados de demonstração',

  carregueDados: 'Carregue os dados do cliente',
  carregandoCliente: 'Carregando dados do cliente…',
  carteiraCarregada: 'Carteira carregada',
  falhaCarregarCliente: 'Falha ao carregar os dados do cliente.',
  falhaCarregarDados: 'Falha ao carregar os dados',
  erroCurto: 'Erro',
  carregandoCurto: 'Carregando…',
  semDadosPosicao: 'Sem dados de posição',
  porPosicao: 'Por posição',
  saldoDevedorTotal: 'Saldo devedor total',
  valorPago: 'Valor pago',
  titulosLabel: 'Títulos',
  devolvidos: 'Devolvidos',
  receitaMetrica: 'Receita',
  visitantesMetrica: 'Visitantes',
};

const en: Dicionario = {
  viewCommandLabel: 'Command Center',
  viewCommandShort: 'Command',
  viewCommandDescription: 'Revenue, automations, and what needs your attention.',
  viewCommandPrompt: 'Show me what needs attention.',
  viewTrendsLabel: 'Trends',
  viewTrendsShort: 'Trends',
  viewTrendsDescription: 'Compare operating costs and revenue over time.',
  viewTrendsPrompt: 'How is revenue trending this month?',
  viewMetricsLabel: 'Metrics',
  viewMetricsShort: 'Metrics',
  viewMetricsDescription: 'Track orders, traffic, and device performance.',
  viewMetricsPrompt: 'Show me traffic by device.',
  viewOperationsLabel: 'Premium Operations',
  viewOperationsShort: 'Operations',
  viewOperationsDescription: 'Manage approvals, schedules, and exceptions across systems.',
  viewOperationsPrompt: 'Which actions are waiting for review?',

  botaoVerTendencias: 'View trends',
  botaoVerMetricas: 'View metrics',
  botaoExportarCsv: 'Export CSV',

  periodo7: 'Last 7 days',
  periodo30: 'Last 30 days',
  periodo90: 'Last 90 days',

  ariaBuscarViews: ws => `Search ${ws} views`,
  ariaPerguntarIA: 'Ask the AI assistant about the portfolio, by text or voice',
  tituloBuscarDialog: ws => `Search ${ws}`,
  placeholderEncontrarView: 'Find a view or report',
  ariaEncontrarView: 'Find a dashboard view',
  placeholderBuscarAtividade: 'Search activity',
  ariaBuscarAtividade: 'Search activity',

  ariaTemaParaEscuro: 'Switch to dark theme',
  ariaTemaParaClaro: 'Switch to light theme',

  ariaNotificacoes: 'Notifications',
  tituloNotificacoes: 'Notifications',
  tudoEmDia: "You're all caught up.",
  marcarRevisado: 'Mark reviewed',

  ariaIdioma: 'Language',

  fatoSistema: 'System',
  fatoResponsavel: 'Owner',
  fatoReferencia: 'Reference',

  colAtividade: 'Activity',
  colOrigem: 'Source',
  colStatus: 'Status',
  colHorario: 'Time',
  todosOsStatus: 'All statuses',

  laneRevisao: 'Needs review',
  laneAgendado: 'Scheduled',
  laneExecucao: 'Running',
  laneExcecoes: 'Exceptions',
  todasAsColunas: 'All lanes',
  ariaFiltrarColunas: 'Filter operations lanes',
  tituloQuadroTrabalho: 'Active work board',
  subtituloQuadroTrabalho: 'Track queued actions, approvals, and connector exceptions.',

  tituloResumoRelatorios: 'Reporting snapshot',
  receitaECustos: 'Revenue and operating costs',
  ariaBaixarCsv: 'Download revenue and expense CSV',

  dadosDemonstracao: 'Demo data',

  carregueDados: "Load the client's data",
  carregandoCliente: 'Loading client data…',
  carteiraCarregada: 'Portfolio loaded',
  falhaCarregarCliente: "Failed to load the client's data.",
  falhaCarregarDados: 'Failed to load the data',
  erroCurto: 'Error',
  carregandoCurto: 'Loading…',
  semDadosPosicao: 'No position data',
  porPosicao: 'By position',
  saldoDevedorTotal: 'Total outstanding balance',
  valorPago: 'Amount paid',
  titulosLabel: 'Invoices',
  devolvidos: 'Returned',
  // Nomes de métrica ficam em inglês mesmo na versão en (igual ao demo original).
  receitaMetrica: 'Revenue',
  visitantesMetrica: 'Visitors',
};

const es: Dicionario = {
  viewCommandLabel: 'Centro de Comando',
  viewCommandShort: 'Comando',
  viewCommandDescription: 'Ingresos, automatizaciones y lo que necesita tu atención.',
  viewCommandPrompt: 'Muéstrame qué necesita atención.',
  viewTrendsLabel: 'Tendencias',
  viewTrendsShort: 'Tendencias',
  viewTrendsDescription: 'Compara los costos operativos y los ingresos a lo largo del tiempo.',
  viewTrendsPrompt: '¿Cómo está la tendencia de ingresos este mes?',
  viewMetricsLabel: 'Métricas',
  viewMetricsShort: 'Métricas',
  viewMetricsDescription: 'Haz seguimiento de pedidos, tráfico y rendimiento por dispositivo.',
  viewMetricsPrompt: 'Muéstrame el tráfico por dispositivo.',
  viewOperationsLabel: 'Operaciones Premium',
  viewOperationsShort: 'Operaciones',
  viewOperationsDescription: 'Gestiona aprobaciones, programaciones y excepciones entre sistemas.',
  viewOperationsPrompt: '¿Qué acciones están esperando revisión?',

  botaoVerTendencias: 'Ver tendencias',
  botaoVerMetricas: 'Ver métricas',
  botaoExportarCsv: 'Exportar CSV',

  periodo7: 'Últimos 7 días',
  periodo30: 'Últimos 30 días',
  periodo90: 'Últimos 90 días',

  ariaBuscarViews: ws => `Buscar vistas de ${ws}`,
  ariaPerguntarIA: 'Preguntar a la asistente de IA sobre la cartera, por texto o voz',
  tituloBuscarDialog: ws => `Buscar ${ws}`,
  placeholderEncontrarView: 'Busca una vista o informe',
  ariaEncontrarView: 'Buscar una vista del panel',
  placeholderBuscarAtividade: 'Buscar actividad',
  ariaBuscarAtividade: 'Buscar actividad',

  ariaTemaParaEscuro: 'Cambiar a tema oscuro',
  ariaTemaParaClaro: 'Cambiar a tema claro',

  ariaNotificacoes: 'Notificaciones',
  tituloNotificacoes: 'Notificaciones',
  tudoEmDia: 'Estás al día.',
  marcarRevisado: 'Marcar como revisado',

  ariaIdioma: 'Idioma',

  fatoSistema: 'Sistema',
  fatoResponsavel: 'Responsable',
  fatoReferencia: 'Referencia',

  colAtividade: 'Actividad',
  colOrigem: 'Origen',
  colStatus: 'Estado',
  colHorario: 'Hora',
  todosOsStatus: 'Todos los estados',

  laneRevisao: 'Necesita revisión',
  laneAgendado: 'Programado',
  laneExecucao: 'En ejecución',
  laneExcecoes: 'Excepciones',
  todasAsColunas: 'Todas las columnas',
  ariaFiltrarColunas: 'Filtrar columnas de operaciones',
  tituloQuadroTrabalho: 'Tablero de trabajo activo',
  subtituloQuadroTrabalho: 'Haz seguimiento de las acciones en cola, aprobaciones y excepciones de conectores.',

  tituloResumoRelatorios: 'Resumen de informes',
  receitaECustos: 'Ingresos y costos operativos',
  ariaBaixarCsv: 'Descargar CSV de ingresos y gastos',

  dadosDemonstracao: 'Datos de demostración',

  carregueDados: 'Cargue los datos del cliente',
  carregandoCliente: 'Cargando datos del cliente…',
  carteiraCarregada: 'Cartera cargada',
  falhaCarregarCliente: 'No se pudieron cargar los datos del cliente.',
  falhaCarregarDados: 'No se pudieron cargar los datos',
  erroCurto: 'Error',
  carregandoCurto: 'Cargando…',
  semDadosPosicao: 'Sin datos de posición',
  porPosicao: 'Por posición',
  saldoDevedorTotal: 'Saldo total pendiente',
  valorPago: 'Monto pagado',
  titulosLabel: 'Facturas',
  devolvidos: 'Devueltos',
  // Nomes de métrica ficam em inglês mesmo na versão es (igual ao demo original).
  receitaMetrica: 'Revenue',
  visitantesMetrica: 'Visitors',
};

export const dicionarios: Record<Idioma, Dicionario> = { pt, en, es };
