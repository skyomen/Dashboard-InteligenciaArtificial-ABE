/**
 * Posicionamento de widgets de IA (DEC-0093) na grade de 12 colunas da Central de
 * Comando (`components/ui/glassy-dashboard.tsx`, `GradeComando`). Mesma ideia de
 * "primeira vaga livre" de `encontrarPosicaoLivre`/`compactarWidgets` em
 * `lib/grid-helpers.ts` (hoje calibrado para 6 colunas, usado pelo sistema órfão
 * `components/board/*`), adaptada para 12 colunas e para tratar os 9 cards fixos
 * da Central de Comando como zona de exclusão.
 *
 * `LAYOUT_PADRAO_COMANDO` em `components/ui/glassy-dashboard.tsx` NÃO é exportada
 * (é `const` de módulo, arquivo `.tsx` que esta frente não edita — DEC-0093) —
 * então as 9 posições são copiadas aqui, read-only, a partir da leitura daquele
 * arquivo. Se o layout padrão dos 9 cards mudar lá, atualize `ZONA_EXCLUSAO_COMANDO`
 * manualmente (x/y/w/h, sem o campo `i`, que não interessa aqui).
 */

export const COLUNAS_GRID_COMANDO = 12;

interface RetanguloGrade {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Cópia read-only de `LAYOUT_PADRAO_COMANDO` (glassy-dashboard.tsx, linhas ~1408-1418,
 * lida em dezembro/2026). */
const ZONA_EXCLUSAO_COMANDO: RetanguloGrade[] = [
  { x: 0, y: 0, w: 4, h: 18 }, // balance
  { x: 4, y: 0, w: 2, h: 8 }, // valor-pago
  { x: 6, y: 0, w: 2, h: 11 }, // subscribers
  { x: 4, y: 8, w: 2, h: 11 }, // churn-rate
  { x: 6, y: 11, w: 2, h: 11 }, // open-tickets
  { x: 8, y: 0, w: 4, h: 17 }, // automation-activity
  { x: 0, y: 18, w: 4, h: 7 }, // automation-capacity
  { x: 0, y: 25, w: 4, h: 9 }, // approvals
  { x: 4, y: 22, w: 8, h: 22 }, // recent-activity
];

/** Primeira linha (y) livre abaixo de TODOS os 9 cards fixos — ponto de partida da
 * varredura, pra nunca considerar uma vaga "livre" que colida com um card fixo. */
const LINHA_INICIAL_LIVRE = ZONA_EXCLUSAO_COMANDO.reduce((maximo, retangulo) => Math.max(maximo, retangulo.y + retangulo.h), 0);

function colide(a: RetanguloGrade, x: number, y: number, w: number, h: number): boolean {
  return x < a.x + a.w && x + w > a.x && y < a.y + a.h && y + h > a.y;
}

/**
 * Primeira posição livre (sem colisão com os 9 cards fixos nem com nenhum widget de
 * IA já existente) para um retângulo w×h, varrendo linha a linha a partir da primeira
 * linha livre abaixo da zona de exclusão — mesmo algoritmo de "encaixar na primeira
 * vaga" de `encontrarPosicaoLivre` (lib/grid-helpers.ts), com `cols` fixado em 12 e os
 * 9 cards fixos sempre tratados como obstáculo adicional.
 */
export function encontrarPosicaoLivreComando(
  widgetsIa: RetanguloGrade[],
  w: number,
  h: number,
  colunas: number = COLUNAS_GRID_COMANDO,
): { x: number; y: number } {
  const ocupados = [...ZONA_EXCLUSAO_COMANDO, ...widgetsIa];
  const colideComAlgum = (x: number, y: number) => ocupados.some((obstaculo) => colide(obstaculo, x, y, w, h));

  const alturaMaxima = ocupados.reduce((maximo, obstaculo) => Math.max(maximo, obstaculo.y + obstaculo.h), 0) + h;

  for (let y = LINHA_INICIAL_LIVRE; y <= alturaMaxima; y++) {
    for (let x = 0; x <= colunas - w; x++) {
      if (!colideComAlgum(x, y)) return { x, y };
    }
  }

  return { x: 0, y: alturaMaxima };
}
