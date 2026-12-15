import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executarFerramenta, ferramentasBedrock, proporWidget, recalcularMetricas } from './ia-ferramentas';
import type { CarteiraRequisicao } from './ia-tipos';

const CARTEIRA_COM_LINHAS: CarteiraRequisicao = {
  codigoCliente: '8427',
  nomeCliente: 'LUPO',
  metricas: { totalTitulos: 3, valorTotalSaldoDevedor: 300, valorTotalPago: 50, distribuicaoPorPosicao: [] },
  linhas: [
    { 'Nr. Título': '1', 'Valor Saldo Devedor': '100,00', 'Valor Pago': '10,00', Posição: 'Em aberto', UF: 'SP' },
    { 'Nr. Título': '2', 'Valor Saldo Devedor': '150,00', 'Valor Pago': '20,00', Posição: 'Em aberto', UF: 'RJ' },
    { 'Nr. Título': '3', 'Valor Saldo Devedor': '50,00', 'Valor Pago': '20,00', Posição: 'Pago', UF: 'SP' },
  ],
};

const CARTEIRA_SO_METRICAS: CarteiraRequisicao = {
  codigoCliente: '1',
  nomeCliente: 'Sem linhas',
  metricas: {
    totalTitulos: 2,
    valorTotalSaldoDevedor: 200,
    valorTotalPago: 0,
    distribuicaoPorPosicao: [{ posicao: 'Em aberto', quantidade: 2, valorSaldo: 200 }],
  },
};

test('recalcularMetricas agrupa por UF somando saldo e pago corretamente', () => {
  const resultado = recalcularMetricas(CARTEIRA_COM_LINHAS, { agrupamento: 'UF' });
  assert.ok('grupos' in resultado);
  if (!('grupos' in resultado)) return;

  const sp = resultado.grupos.find((g) => g.chave === 'SP');
  const rj = resultado.grupos.find((g) => g.chave === 'RJ');
  assert.ok(sp);
  assert.ok(rj);
  assert.equal(sp?.quantidade, 2);
  assert.equal(sp?.valorSaldo, 150); // 100 + 50
  assert.equal(sp?.valorPago, 30); // 10 + 20
  assert.equal(rj?.quantidade, 1);
  assert.equal(rj?.valorSaldo, 150);
});

test('recalcularMetricas aplica filtro campo/valor antes de agrupar', () => {
  const resultado = recalcularMetricas(CARTEIRA_COM_LINHAS, { agrupamento: 'UF', filtro: { campo: 'Posição', valor: 'aberto' } });
  assert.ok('grupos' in resultado);
  if (!('grupos' in resultado)) return;

  const totalLinhasFiltradas = resultado.grupos.reduce((soma, g) => soma + g.quantidade, 0);
  assert.equal(totalLinhasFiltradas, 2, 'só as 2 linhas "Em aberto" devem entrar no agrupamento');
});

test('recalcularMetricas sem linhas detalhadas cai pro agregado de posição, e só pra posição', () => {
  const porPosicao = recalcularMetricas(CARTEIRA_SO_METRICAS, { agrupamento: 'posição' });
  assert.ok('grupos' in porPosicao);
  if ('grupos' in porPosicao) {
    assert.equal(porPosicao.grupos[0]?.chave, 'Em aberto');
    assert.equal(porPosicao.grupos[0]?.valorSaldo, 200);
  }

  const porUf = recalcularMetricas(CARTEIRA_SO_METRICAS, { agrupamento: 'UF' });
  assert.ok('erro' in porUf, 'sem linhas cruas, agrupamento que não seja por posição deve devolver erro explicando a limitação');
});

test('proporWidget valida tipo e título obrigatórios', () => {
  const ok = proporWidget({ tipo: 'kpi', titulo: 'Saldo total', dados: { valor: 123 } });
  assert.ok('tipo' in ok);

  const semTitulo = proporWidget({ tipo: 'kpi', titulo: '  ', dados: {} });
  assert.ok('erro' in semTitulo);

  const tipoInvalido = proporWidget({ tipo: 'invalido' as never, titulo: 'X', dados: {} });
  assert.ok('erro' in tipoInvalido);
});

test('executarFerramenta despacha pelo nome e nunca lança em JSON inválido', () => {
  const resultado = executarFerramenta('recalcular_metricas', '{not-json', CARTEIRA_COM_LINHAS);
  assert.ok('erro' in resultado);

  const desconhecida = executarFerramenta('ferramenta_que_nao_existe', '{}', CARTEIRA_COM_LINHAS);
  assert.ok('erro' in desconhecida);

  const widget = executarFerramenta('propor_widget', JSON.stringify({ tipo: 'tabela', titulo: 'Linhas por UF', dados: [] }), CARTEIRA_COM_LINHAS);
  assert.ok('tipo' in widget && widget.tipo === 'tabela');
});

test('executarFerramenta aceita argumentos como OBJETO já parseado (toolUse.input do Bedrock)', () => {
  const porObjeto = executarFerramenta('recalcular_metricas', { agrupamento: 'UF' }, CARTEIRA_COM_LINHAS);
  const porString = executarFerramenta('recalcular_metricas', JSON.stringify({ agrupamento: 'UF' }), CARTEIRA_COM_LINHAS);
  assert.deepEqual(porObjeto, porString, 'objeto (Converse API) e string JSON (Realtime API) têm que dar o mesmo resultado');

  const widget = executarFerramenta('propor_widget', { tipo: 'kpi', titulo: 'Saldo', dados: { valor: 1 } }, CARTEIRA_COM_LINHAS);
  assert.ok('tipo' in widget && widget.tipo === 'kpi');

  // Ausência de argumentos e formatos impossíveis não podem lançar.
  assert.ok('agrupamento' in executarFerramenta('recalcular_metricas', undefined, CARTEIRA_COM_LINHAS));
  assert.ok('erro' in executarFerramenta('recalcular_metricas', 42, CARTEIRA_COM_LINHAS));
  assert.ok('erro' in executarFerramenta('recalcular_metricas', 'null', CARTEIRA_COM_LINHAS));
  assert.ok('erro' in executarFerramenta('recalcular_metricas', [1, 2], CARTEIRA_COM_LINHAS));
});

test('ferramentasBedrock traduz as definições para o toolConfig.tools da Converse API', () => {
  const ferramentas = ferramentasBedrock();
  assert.equal(ferramentas.length, 3);

  const nomes = ferramentas.map((ferramenta) => ferramenta.toolSpec?.name);
  assert.deepEqual(nomes, ['consultar_carteira', 'recalcular_metricas', 'propor_widget']);

  for (const ferramenta of ferramentas) {
    assert.ok(ferramenta.toolSpec?.description, 'toda ferramenta precisa de descrição pro modelo decidir quando usar');
    const esquema = ferramenta.toolSpec?.inputSchema?.json as { type?: string; properties?: Record<string, unknown> } | undefined;
    assert.equal(esquema?.type, 'object', 'inputSchema tem que ser { json: <JSON Schema object> }');
    assert.ok(esquema?.properties);
  }
});

test('consultar_carteira pelo despachante: filtros e agrupamento vindos do modelo', () => {
  const resultado = executarFerramenta(
    'consultar_carteira',
    {
      filtros: [{ coluna: 'posição', operador: 'igual', valor: 'Em aberto' }],
      agruparPor: [{ coluna: 'UF' }],
      metricas: [{ operacao: 'soma', coluna: 'Valor Saldo Devedor' }],
    },
    CARTEIRA_COM_LINHAS,
  );
  assert.ok('grupos' in resultado && resultado.grupos);
  assert.deepEqual(
    resultado.grupos.map((g) => [g.grupo.UF, g.valores['soma(Valor Saldo Devedor)']]),
    [
      ['RJ', 150],
      ['SP', 100],
    ],
  );
});

test('consultar_carteira devolve erro (não lança) com operador inválido ou sem linhas', () => {
  assert.ok('erro' in executarFerramenta('consultar_carteira', { filtros: [{ coluna: 'UF', operador: 'parecido' }] }, CARTEIRA_COM_LINHAS));
  assert.ok('erro' in executarFerramenta('consultar_carteira', {}, CARTEIRA_SO_METRICAS));
});

test('recalcularMetricas também informa títulos distintos', () => {
  const resultado = recalcularMetricas(CARTEIRA_COM_LINHAS, { agrupamento: 'UF' });
  assert.ok('grupos' in resultado);
  assert.equal(resultado.grupos.find((g) => g.chave === 'SP')?.titulos, 2);
});
