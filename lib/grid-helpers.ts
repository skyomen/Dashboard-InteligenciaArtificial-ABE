import type { TipoWidget, Widget } from './tipos-board';

/** Quantidade de colunas da grade do board (react-grid-layout). */
export const COLUNAS_GRID = 6;

/** Quantidade de colunas da grade em telas estreitas (board empilhado). */
export const COLUNAS_GRID_MOBILE = 2;

/** Largura abaixo da qual o quadro vira coluna única (px). */
export const LARGURA_MINIMA_DESKTOP = 768;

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
 * "encaixar na primeira vaga" de um Tetris. Usada ao ADICIONAR um widget
 * novo e por `compactarWidgets`. Mover/redimensionar um já existente aciona
 * a compactação VERTICAL automática do react-grid-layout, mas buraco
 * HORIZONTAL (coluna vazia ao lado de um item mais baixo) não é preenchido
 * sozinho — só `compactarWidgets` resolve os dois eixos.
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

/**
 * Empilha os widgets em uma única coluna para telas estreitas: cada um passa
 * a ocupar as `COLUNAS_GRID_MOBILE` colunas inteiras, mantendo a altura `h`
 * original e empilhados na ordem de leitura (y, depois x). Não mexe no
 * layout canônico (nem nas visões salvas) — é só a projeção usada enquanto
 * o viewport está abaixo de `LARGURA_MINIMA_DESKTOP`.
 */
export function empilharParaMobile(widgets: Widget[]): Widget[] {
  const ordemLeitura = [...widgets].sort((a, b) => a.y - b.y || a.x - b.x);

  let yAcumulado = 0;
  return ordemLeitura.map((widget) => {
    const empilhado: Widget = { ...widget, x: 0, w: COLUNAS_GRID_MOBILE, y: yAcumulado };
    yAcumulado += widget.h;
    return empilhado;
  });
}

/**
 * Recompacta o quadro nos dois eixos: percorre os widgets na ordem de
 * leitura (y, depois x) e reposiciona cada um na primeira vaga livre contra
 * os já posicionados, reaproveitando `encontrarPosicaoLivre`. Devolve um
 * array NA MESMA ORDEM da entrada (só x/y mudam) para preservar as `key` do
 * React; `w`/`h` nunca são alterados.
 */
export function compactarWidgets(widgets: Widget[], cols: number = COLUNAS_GRID): Widget[] {
  const ordemLeitura = [...widgets].sort((a, b) => a.y - b.y || a.x - b.x);

  const posicionados: Widget[] = [];
  const posicaoPorId = new Map<string, { x: number; y: number }>();

  for (const widget of ordemLeitura) {
    const posicao = encontrarPosicaoLivre(posicionados, widget.w, widget.h, cols);
    posicionados.push({ ...widget, ...posicao });
    posicaoPorId.set(widget.id, posicao);
  }

  return widgets.map((widget) => ({ ...widget, ...posicaoPorId.get(widget.id)! }));
}

/**
 * Move um widget por `dx`/`dy` células (atalho de teclado), clampando `x` em
 * `0..cols-w` e `y` em `>=0`. Colisão resultante não é tratada aqui: o
 * react-grid-layout resolve ao aplicar o `layout` novo e devolve as posições
 * finais via `onLayoutChange`.
 */
export function moverWidget(widgets: Widget[], id: string, dx: number, dy: number, cols: number = COLUNAS_GRID): Widget[] {
  return widgets.map((widget) => {
    if (widget.id !== id) return widget;

    const x = Math.min(Math.max(widget.x + dx, 0), cols - widget.w);
    const y = Math.max(widget.y + dy, 0);
    return { ...widget, x, y };
  });
}

/**
 * Redimensiona um widget por `dw`/`dh` células (atalho de teclado), clampando
 * `w` em `TAMANHO_MINIMO..cols-x` e `h` em `>=TAMANHO_MINIMO` (sem máximo).
 * Mesma observação de `moverWidget`: colisão é resolvida pelo
 * react-grid-layout, não aqui.
 */
export function redimensionarWidget(
  widgets: Widget[],
  id: string,
  dw: number,
  dh: number,
  cols: number = COLUNAS_GRID,
): Widget[] {
  return widgets.map((widget) => {
    if (widget.id !== id) return widget;

    const minimo = TAMANHO_MINIMO[widget.tipo];
    const w = Math.min(Math.max(widget.w + dw, minimo.w), cols - widget.x);
    const h = Math.max(widget.h + dh, minimo.h);
    return { ...widget, w, h };
  });
}
