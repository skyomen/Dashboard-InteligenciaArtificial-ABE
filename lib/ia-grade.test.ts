import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLUNAS_GRID_COMANDO, encontrarPosicaoLivreComando } from './ia-grade';

test('primeiro widget de IA cai abaixo dos 9 cards fixos, nunca sobre eles', () => {
  const { x, y } = encontrarPosicaoLivreComando([], 4, 3);
  // y=44 é o fim do card mais baixo (recent-activity: y=22,h=22 => 44) entre os 9
  // fixos de LAYOUT_PADRAO_COMANDO — nenhuma posição livre pode ficar acima disso.
  assert.equal(y, 44);
  assert.ok(x >= 0 && x + 4 <= COLUNAS_GRID_COMANDO);
});

test('segundo widget de IA não colide com o primeiro', () => {
  const primeiro = encontrarPosicaoLivreComando([], 4, 3);
  const widgetsOcupados = [{ ...primeiro, w: 4, h: 3 }];
  const segundo = encontrarPosicaoLivreComando(widgetsOcupados, 4, 3);

  const colide =
    segundo.x < primeiro.x + 4 && segundo.x + 4 > primeiro.x && segundo.y < primeiro.y + 3 && segundo.y + 3 > primeiro.y;
  assert.equal(colide, false);
});

test('nunca devolve x fora da grade de 12 colunas', () => {
  const { x } = encontrarPosicaoLivreComando([], 8, 3);
  assert.ok(x + 8 <= COLUNAS_GRID_COMANDO);
});

test('preenche a linha antes de pular pra próxima (varredura linha a linha)', () => {
  // 12 colunas / w=4 => cabem 3 widgets de 4x3 lado a lado na mesma linha y=44
  // antes de qualquer um cair em y=47.
  let ocupados: { x: number; y: number; w: number; h: number }[] = [];
  const posicoes: { x: number; y: number }[] = [];
  for (let i = 0; i < 3; i++) {
    const posicao = encontrarPosicaoLivreComando(ocupados, 4, 3);
    posicoes.push(posicao);
    ocupados = [...ocupados, { ...posicao, w: 4, h: 3 }];
  }
  assert.deepEqual(
    posicoes.map((p) => p.y),
    [44, 44, 44],
  );
  assert.deepEqual(
    posicoes.map((p) => p.x).sort((a, b) => a - b),
    [0, 4, 8],
  );
});
