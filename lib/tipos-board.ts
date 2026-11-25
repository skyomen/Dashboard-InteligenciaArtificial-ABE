/**
 * Tipos compartilhados do board "Minhas Visões" — widgets, filtros e as
 * visões salvas no Supabase (ver `lib/visoes-api.ts`, DEC-0084).
 */

export type TipoWidget = 'kpi' | 'grafico' | 'tabela';

export interface Widget {
  id: string;
  tipo: TipoWidget;
  titulo: string;
  /** Posição/tamanho em unidades de célula da grade (react-grid-layout). */
  x: number;
  y: number;
  w: number;
  h: number;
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
