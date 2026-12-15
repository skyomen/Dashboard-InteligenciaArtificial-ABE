import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarCarteiraRequisicao, validarConfigIa, validarNovoWidget, validarRequisicaoPerguntar } from './ia-validacao';

test('validarRequisicaoPerguntar aceita carteira null', () => {
  const resultado = validarRequisicaoPerguntar({ mensagem: 'oi', modo: 'texto', conversaId: 'c1', carteira: null });
  assert.ok(resultado);
  assert.equal(resultado?.carteira, null);
});

test('validarRequisicaoPerguntar rejeita mensagem vazia, modo inválido e conversaId ausente', () => {
  assert.equal(validarRequisicaoPerguntar({ mensagem: '', modo: 'texto', conversaId: 'c1', carteira: null }), null);
  assert.equal(validarRequisicaoPerguntar({ mensagem: 'oi', modo: 'video', conversaId: 'c1', carteira: null }), null);
  assert.equal(validarRequisicaoPerguntar({ mensagem: 'oi', modo: 'texto', carteira: null }), null);
  assert.equal(validarRequisicaoPerguntar({ mensagem: 'oi', modo: 'texto', conversaId: 'c1' }), null, 'corpo sem a chave "carteira" é inválido');
});

test('validarCarteiraRequisicao exige codigoCliente/nomeCliente string e metricas presente', () => {
  assert.ok(validarCarteiraRequisicao({ codigoCliente: '1', nomeCliente: 'X', metricas: {} }));
  assert.equal(validarCarteiraRequisicao({ codigoCliente: 1, nomeCliente: 'X', metricas: {} }), null);
  assert.equal(validarCarteiraRequisicao({ nomeCliente: 'X', metricas: {} }), null);
  assert.equal(validarCarteiraRequisicao({ codigoCliente: '1', nomeCliente: 'X', metricas: {}, linhas: 'nao-array' }), null);
});

test('validarNovoWidget exige tipo válido, título não vazio e chave "dados" presente', () => {
  assert.ok(validarNovoWidget({ tipo: 'kpi', titulo: 'Saldo', dados: { valor: 1 } }));
  assert.equal(validarNovoWidget({ tipo: 'grafico-pizza', titulo: 'X', dados: {} }), null);
  assert.equal(validarNovoWidget({ tipo: 'kpi', titulo: '   ', dados: {} }), null);
  assert.equal(validarNovoWidget({ tipo: 'kpi', titulo: 'X' }), null);
});

test('validarConfigIa exige todos os campos do contrato com os tipos certos', () => {
  const valido = {
    provedor: 'bedrock',
    // `texto`: id do modelo no Amazon Bedrock (DEC-0099). `voz`: VoiceId do Amazon
    // Polly desde DEC-0100 — deixado aqui com o valor LEGADO de propósito, porque é
    // o que ainda está gravado em `config.json` de instalações antigas e a validação
    // tem que continuar aceitando (quem descarta o resquício é `resolverVozPolly`,
    // na hora de montar a chamada, não este portão de formato).
    modelo: { texto: 'global.anthropic.claude-haiku-4-5-20251001-v1:0', voz: 'gpt-realtime-2.1' },
    instrucoes: 'Seja direta.',
    dadosPermitidos: 'Carteira carregada em tela.',
    ligado: true,
    limiteTextoPorDia: 100,
    limiteVozMinutosPorDia: 20,
  };
  assert.ok(validarConfigIa(valido));
  assert.equal(validarConfigIa({ ...valido, ligado: 'sim' }), null);
  assert.equal(validarConfigIa({ ...valido, limiteTextoPorDia: -1 }), null);
  assert.equal(validarConfigIa({ ...valido, modelo: { texto: 'global.anthropic.claude-haiku-4-5-20251001-v1:0' } }), null);
});
