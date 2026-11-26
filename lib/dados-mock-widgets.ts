/**
 * Dados fixos (fictícios) usados dentro dos cards do board — não há Supabase
 * configurado nesta sessão, então todo conteúdo de widget é mock local.
 */

export const ROTULO_EXEMPLO = '(exemplo)';

export const KPI_MOCK = {
  valor: 'R$ 1.284.500,00',
  rotulo: `Carteira ativa ${ROTULO_EXEMPLO}`,
};

export interface PontoGrafico {
  mes: string;
  valor: number;
}

export const SERIE_GRAFICO_MOCK: PontoGrafico[] = [
  { mes: 'Jun', valor: 182000 },
  { mes: 'Jul', valor: 201500 },
  { mes: 'Ago', valor: 174300 },
  { mes: 'Set', valor: 219800 },
  { mes: 'Out', valor: 248100 },
  { mes: 'Nov', valor: 231600 },
];

export interface LinhaTabela {
  credor: string;
  valor: string;
  status: 'Em aberto' | 'Em cobrança' | 'Acordo' | 'Quitado';
}

export const LINHAS_TABELA_MOCK: LinhaTabela[] = [
  { credor: 'Construtora Horizonte Ltda', valor: 'R$ 48.200,00', status: 'Em aberto' },
  { credor: 'Mercado Bom Preço S.A.', valor: 'R$ 12.900,00', status: 'Acordo' },
  { credor: 'Transportes Rota Sul', valor: 'R$ 76.450,00', status: 'Em cobrança' },
  { credor: 'Indústria Metalfer Ltda', valor: 'R$ 9.300,00', status: 'Quitado' },
  { credor: 'Distribuidora Vale Verde', valor: 'R$ 33.700,00', status: 'Em aberto' },
];
