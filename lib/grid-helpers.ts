import type { TipoWidget, Widget } from './tipos-board';

/** Quantidade de colunas da grade do board (react-grid-layout). */
export const COLUNAS_GRID = 6;

/** Tamanho inicial (em células) de cada tipo de widget ao ser adicionado. */
export const TAMANHO_PADRAO: Record<TipoWidget, { w: number; h: number }> = {
  kpi: { w: 2, h: 2 },
  grafico: { w: 3, h: 3 },
  tabela: { w: 4, h: 3 },
};

/** Tamanho mínimo (em células) que cada tipo de widget pode ser redimensionado. */
export const TAMANHO_MINIMO: Record<TipoWidget, { w: number; h: number }> = {
  kpi: { w: 2, h: 2 },
  grafico: { w: 2, h: 2 },
  tabela: { w: 2, h: 2 },
};

/**
 * Primeira posição livre (sem colisão com nenhum widget existente) para um
 * retângulo w×h, varrendo linha a linha a partir do topo — mesma ideia de
 * "encaixar na primeira vaga" de um Tetris. Usada só ao ADICIONAR um widget
 * novo; mover/redimensionar um já existente fica por conta do
 * react-grid-layout (que já resolve colisão e recompactação sozinho).
 */
export function encontrarPosicaoLivre(
  widgets: Widget[],
  w: number,
  h: number,
  cols: number = COLUNAS_GRID,
): { x: number; y: number } {
  const colide = (x: number, y: number) =>
    widgets.some(
      (widget) => x < widget.x + widget.w && x + w > widget.x && y < widget.y + widget.h && y + h > widget.y,
    );

  const alturaMaxima = widgets.reduce((max, widget) => Math.max(max, widget.y + widget.h), 0) + h;

  for (let y = 0; y <= alturaMaxima; y++) {
    for (let x = 0; x <= cols - w; x++) {
      if (!colide(x, y)) return { x, y };
    }
  }

  return { x: 0, y: alturaMaxima };
}
