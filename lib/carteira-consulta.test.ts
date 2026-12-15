import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogoColunas, consultarCarteira, paraDataComparavel, resolverColuna } from './carteira-consulta';
import { calcularMetricasCarteira } from './carteira-metricas';
import { unirCarteiras } from './carteira-unir';

// Carteira sintética no formato da 749: o título 100 do Delphi aparece em duas
// linhas (pagamento parcial e final), e existe um título 100 também no WEB, que é outro título.
const DELPHI = [
  { 'Nr. Título': '100', Vencimento: '10/01/2026', Estado: 'SP', 'Valor Saldo Devedor': '1.000,00', 'Valor Pago': '200,00', Posição: 'Em aberto', 'CNPJ/CPF': '11', Tipo: 'Pagamento Parcial', 'Codigo Cliente': 8427 },
  { 'Nr. Título': '100', Vencimento: '10/01/2026', Estado: 'SP', 'Valor Saldo Devedor': '0,00', 'Valor Pago': '800,00', Posição: 'Em aberto', 'CNPJ/CPF': '11', Tipo: 'Pagamento Final', 'Codigo Cliente': 8427 },
  { 'Nr. Título': '101', Vencimento: '15/02/2026', Estado: 'RJ', 'Valor Saldo Devedor': '500,50', 'Valor Pago': '0,00', Posição: 'Devolvido', 'CNPJ/CPF': '22', Tipo: '', 'Codigo Cliente': 8427 },
  { 'Nr. Título': '102', Vencimento: '20/02/2026', Estado: 'SP', 'Valor Saldo Devedor': '250,00', 'Valor Pago': '0,00', Posição: 'Em aberto', 'CNPJ/CPF': '33', Tipo: '', 'Codigo Cliente': 8427 },
];
const WEB = [
  { 'Nr. Título': '100', Vencimento: '05/03/2026', Estado: 'MG', 'Valor Saldo Devedor': '300,00', 'Valor Pago': '0,00', 'CNPJ-CPF': '44', 'Motivo Baixa': '', Tipo: '', 'Codigo Cliente': 55 },
];
const LINHAS = unirCarteiras(DELPHI, WEB);

test('unirCarteiras marca a origem e usa os nomes de coluna do Delphi', () => {
  assert.equal(LINHAS.length, 5);
  assert.equal(LINHAS[0].Origem, 'Delphi');
  assert.equal(LINHAS[4].Origem, 'WEB');
  assert.equal(LINHAS[4]['CNPJ/CPF'], '44');
  assert.ok('Motivo da Baixa' in LINHAS[4]);
  assert.ok(!('CNPJ-CPF' in LINHAS[4]));
});

test('o card conta títulos distintos por origem (100 do Delphi ≠ 100 do WEB)', () => {
  const metricas = calcularMetricasCarteira(LINHAS);
  assert.equal(metricas.totalTitulos, 4);
  assert.equal(metricas.valorTotalSaldoDevedor, 2050.5);
});

test('catalogoColunas reconhece número, data e texto, e não trata código como número', () => {
  const catalogo = new Map(catalogoColunas(LINHAS).map((c) => [c.nome, c]));
  assert.equal(catalogo.get('Vencimento')?.tipo, 'data');
  assert.equal(catalogo.get('Valor Saldo Devedor')?.tipo, 'numero');
  assert.equal(catalogo.get('Nr. Título')?.tipo, 'texto');
  assert.equal(catalogo.get('Codigo Cliente')?.tipo, 'texto');
  assert.equal(catalogo.get('CNPJ/CPF')?.tipo, 'texto');
  assert.deepEqual(catalogo.get('Origem')?.exemplos, ['Delphi', 'WEB']);
});

test('resolverColuna acha a coluna sem acento e sem maiúscula', () => {
  const nomes = Object.keys(LINHAS[0]);
  assert.equal(resolverColuna(nomes, 'posicao'), 'Posição');
  assert.equal(resolverColuna(nomes, 'saldo devedor'), 'Valor Saldo Devedor');
  assert.equal(resolverColuna(nomes, 'inexistente'), null);
});

test('paraDataComparavel aceita dd/mm/aaaa e aaaa-mm-dd', () => {
  assert.equal(paraDataComparavel('05/03/2026'), 20260305);
  assert.equal(paraDataComparavel('2026-03-05'), 20260305);
  assert.equal(paraDataComparavel('abc'), null);
});

test('totais sem agrupar batem com o card (títulos distintos, não linhas)', () => {
  const r = consultarCarteira(LINHAS, {});
  assert.ok('totais' in r && r.totais);
  assert.equal(r.totais.titulos, 4);
  assert.equal(r.totais.linhas, 5);
});

test('filtro de data "entre" e soma de saldo', () => {
  const r = consultarCarteira(LINHAS, {
    filtros: [{ coluna: 'Vencimento', operador: 'entre', valor: '01/02/2026', valorFinal: '28/02/2026' }],
    metricas: [{ operacao: 'soma', coluna: 'Valor Saldo Devedor' }, { operacao: 'contar_titulos' }],
  });
  assert.ok('totais' in r && r.totais);
  assert.equal(r.totais['soma(Valor Saldo Devedor)'], 750.5);
  assert.equal(r.totais.titulos, 2);
});

test('filtro numérico "maior" e texto "igual" sem acento', () => {
  const r = consultarCarteira(LINHAS, {
    filtros: [
      { coluna: 'saldo devedor', operador: 'maior', valor: '400' },
      { coluna: 'posicao', operador: 'igual', valor: 'em aberto' },
    ],
  });
  assert.ok('totalFiltrado' in r);
  assert.equal(r.totalFiltrado.linhas, 1);
});

test('agrupa vencimento por mês, ordena e limita', () => {
  const r = consultarCarteira(LINHAS, {
    agruparPor: [{ coluna: 'Vencimento', granularidade: 'mes' }],
    metricas: [{ operacao: 'soma', coluna: 'Valor Saldo Devedor' }],
    limite: 2,
  });
  assert.ok('grupos' in r && r.grupos);
  assert.equal(r.totalGrupos, 3);
  assert.equal(r.cortado, true);
  assert.deepEqual(r.grupos[0].grupo, { 'Vencimento (mes)': '2026-01' });
  assert.equal(r.grupos[0].valores['soma(Valor Saldo Devedor)'], 1000);
  assert.deepEqual(r.grupos[1].grupo, { 'Vencimento (mes)': '2026-02' });
});

test('média, mínimo, máximo e contar distintos', () => {
  const r = consultarCarteira(LINHAS, {
    metricas: [
      { operacao: 'media', coluna: 'Valor Saldo Devedor' },
      { operacao: 'minimo', coluna: 'Vencimento' },
      { operacao: 'maximo', coluna: 'Valor Saldo Devedor' },
      { operacao: 'contar_distintos', coluna: 'CNPJ/CPF' },
    ],
  });
  assert.ok('totais' in r && r.totais);
  assert.equal(r.totais['media(Valor Saldo Devedor)'], 410.1);
  assert.equal(r.totais['minimo(Vencimento)'], '10/01/2026');
  assert.equal(r.totais['maximo(Valor Saldo Devedor)'], 1000);
  assert.equal(r.totais['contar_distintos(CNPJ/CPF)'], 4);
});

test('listarLinhas devolve só as colunas pedidas, ordenadas e limitadas', () => {
  const r = consultarCarteira(LINHAS, {
    listarLinhas: { colunas: ['Nr. Título', 'Valor Saldo Devedor'] },
    ordenarPor: 'Valor Saldo Devedor',
    ordem: 'desc',
    limite: 2,
  });
  assert.ok('linhas' in r && r.linhas);
  assert.equal(r.linhas.length, 2);
  assert.deepEqual(r.linhas[0], { 'Nr. Título': '100', 'Valor Saldo Devedor': '1.000,00' });
  assert.equal(r.cortado, true);
});

test('erros claros: coluna inexistente traz a lista de colunas; soma em texto é recusada', () => {
  const semColuna = consultarCarteira(LINHAS, { agruparPor: [{ coluna: 'Cor favorita' }] });
  assert.ok('erro' in semColuna && semColuna.colunasDisponiveis?.includes('Vencimento'));
  const somaTexto = consultarCarteira(LINHAS, { metricas: [{ operacao: 'soma', coluna: 'Estado' }] });
  assert.ok('erro' in somaTexto);
});
