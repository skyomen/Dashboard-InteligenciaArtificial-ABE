/**
 * Tipos compartilhados do board "Minhas Visões" — widgets, filtros e as
 * visões salvas em `localStorage` (ver `lib/visoes-local.ts`, DEC-0088).
 */

export type TipoWidget = 'kpi' | 'grafico' | 'tabela';

/** Qual métrica real um widget `kpi` mostra (DEC-0088). Sem campo = `'saldo-devedor'`. */
export type FonteKpi = 'saldo-devedor' | 'valor-pago';

export interface Widget {
  id: string;
  tipo: TipoWidget;
  titulo: string;
  /** Posição/tamanho em unidades de célula da grade (react-grid-layout). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Só relevante quando `tipo === 'kpi'`. Widget antigo/sem o campo se comporta como `'saldo-devedor'`. */
  fonteKpi?: FonteKpi;
}

export interface Filtros {
  dataInicio: string;
  dataFim: string;
  uf: string;
}

export interface Visao {
  id: string;
  nome: string;
  widgets: Widget[];
  filtros: Filtros;
  /** ISO 8601 (new Date().toISOString()) */
  atualizadoEm: string;
}

export const FILTROS_INICIAIS: Filtros = {
  dataInicio: '',
  dataFim: '',
  uf: '',
};
