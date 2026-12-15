import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG_PADRAO } from './ia-estado';
import { construirInstrucoesSistema, hojeEmSaoPaulo } from './ia-instrucoes';

test('hojeEmSaoPaulo usa o fuso de São Paulo (01h UTC ainda é o dia anterior)', () => {
  assert.equal(hojeEmSaoPaulo(new Date('2026-12-16T01:00:00Z')), '15/12/2026');
});

test('instruções levam a data de hoje, o cliente e o catálogo de colunas da 749', () => {
  const texto = construirInstrucoesSistema(
    CONFIG_PADRAO,
    {
      codigoCliente: '8427',
      nomeCliente: 'LUPO',
      metricas: { totalTitulos: 1, valorTotalSaldoDevedor: 10, valorTotalPago: 0, distribuicaoPorPosicao: [] },
      linhas: [{ Origem: 'Delphi', 'Nr. Título': '1', Vencimento: '01/02/2026', 'Valor Saldo Devedor': '10,00', Posição: 'Em aberto' }],
    },
    new Date('2026-12-15T15:00:00Z'),
  );
  assert.match(texto, /Hoje é 15\/12\/2026/);
  assert.match(texto, /LUPO \(código 8427\)/);
  assert.match(texto, /- Vencimento \(data/);
  assert.match(texto, /- Valor Saldo Devedor \(numero/);
  assert.match(texto, /- Posição \(texto\) — valores: "Em aberto"/);
  assert.match(texto, /consultar_carteira/);
});
