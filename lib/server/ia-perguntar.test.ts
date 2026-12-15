/**
 * Testes da lógica de decisão de `POST /api/ia/perguntar` (DEC-0093):
 * sem_dado_carregado / indisponivel (kill switch, sem credencial, limite
 * diário, erro de rede) / resposta / fora_de_escopo. A chamada ao Amazon Bedrock
 * (DEC-0099) é SEMPRE mockada via `deps.responderComBedrock` — nenhum teste aqui
 * gasta token real nem precisa de credencial AWS de verdade.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CarteiraRequisicao } from './ia-tipos';

let pastaTemp: string;
let perguntar: typeof import('./ia-perguntar');
let estadoIa: typeof import('./ia-estado');
let textos: typeof import('./ia-textos');

const CARTEIRA_EXEMPLO: CarteiraRequisicao = {
  codigoCliente: '8427',
  nomeCliente: 'LUPO',
  metricas: { totalTitulos: 10, valorTotalSaldoDevedor: 1000, valorTotalPago: 500, distribuicaoPorPosicao: [] },
};

function bedrockNuncaDeveRodar() {
  return async () => {
    throw new Error('O Bedrock não deveria ter sido chamado neste cenário.');
  };
}

/** Par de credenciais AWS falso — só pra passar pela checagem de "credencial
 * configurada" de `processarPergunta`; nenhuma chamada real sai daqui. */
function definirCredenciaisFalsas() {
  process.env.AWS_ACCESS_KEY_ID = 'AKIA-FAKE-DE-TESTE';
  process.env.AWS_SECRET_ACCESS_KEY = 'segredo-fake-de-teste';
}

before(async () => {
  pastaTemp = await fs.mkdtemp(path.join(os.tmpdir(), 'ia-perguntar-teste-'));
  process.env.IA_DADOS_DIR_TESTE = pastaTemp;
  perguntar = await import('./ia-perguntar');
  estadoIa = await import('./ia-estado');
  textos = await import('./ia-textos');
});

after(async () => {
  delete process.env.IA_DADOS_DIR_TESTE;
  await fs.rm(pastaTemp, { recursive: true, force: true });
});

test('carteira null -> tipo sem_dado_carregado, sem chamar o Bedrock', async () => {
  const resultado = await perguntar.processarPergunta(
    { mensagem: 'Qual o saldo?', modo: 'texto', conversaId: 'c1', carteira: null },
    { responderComBedrock: bedrockNuncaDeveRodar() },
  );
  assert.equal(resultado.tipo, 'sem_dado_carregado');
  assert.equal(resultado.resposta, textos.TEXTO_SEM_DADO_CARREGADO);
});

test('config.ligado = false (kill switch) -> tipo indisponivel, sem chamar o Bedrock', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: false });
  definirCredenciaisFalsas();

  try {
    const resultado = await perguntar.processarPergunta(
      { mensagem: 'Qual o saldo?', modo: 'texto', conversaId: 'c2', carteira: CARTEIRA_EXEMPLO },
      { responderComBedrock: bedrockNuncaDeveRodar() },
    );
    assert.equal(resultado.tipo, 'indisponivel');
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('credencial AWS ausente (AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY) -> tipo indisponivel, nunca lança (nunca 500)', async () => {
  const idAnterior = process.env.AWS_ACCESS_KEY_ID;
  const segredoAnterior = process.env.AWS_SECRET_ACCESS_KEY;
  delete process.env.AWS_ACCESS_KEY_ID;
  delete process.env.AWS_SECRET_ACCESS_KEY;

  try {
    const resultado = await perguntar.processarPergunta(
      { mensagem: 'Qual o saldo?', modo: 'texto', conversaId: 'c3', carteira: CARTEIRA_EXEMPLO },
      { responderComBedrock: bedrockNuncaDeveRodar() },
    );
    assert.equal(resultado.tipo, 'indisponivel');
  } finally {
    if (idAnterior === undefined) delete process.env.AWS_ACCESS_KEY_ID;
    else process.env.AWS_ACCESS_KEY_ID = idAnterior;
    if (segredoAnterior === undefined) delete process.env.AWS_SECRET_ACCESS_KEY;
    else process.env.AWS_SECRET_ACCESS_KEY = segredoAnterior;
  }
});

test('só metade do par de credenciais (sem AWS_SECRET_ACCESS_KEY) também é indisponivel', async () => {
  const segredoAnterior = process.env.AWS_SECRET_ACCESS_KEY;
  process.env.AWS_ACCESS_KEY_ID = 'AKIA-FAKE-DE-TESTE';
  delete process.env.AWS_SECRET_ACCESS_KEY;

  try {
    const resultado = await perguntar.processarPergunta(
      { mensagem: 'Qual o saldo?', modo: 'texto', conversaId: 'c3b', carteira: CARTEIRA_EXEMPLO },
      { responderComBedrock: bedrockNuncaDeveRodar() },
    );
    assert.equal(resultado.tipo, 'indisponivel');
  } finally {
    if (segredoAnterior === undefined) delete process.env.AWS_SECRET_ACCESS_KEY;
    else process.env.AWS_SECRET_ACCESS_KEY = segredoAnterior;
  }
});

test('limite diário de perguntas estourado -> tipo indisponivel, sem chamar o Bedrock', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteTextoPorDia: 1 });
  definirCredenciaisFalsas();

  const agora = new Date();
  await estadoIa.registrarLog({ conversaId: 'x', modo: 'texto', pergunta: 'já contou pra cota', resposta: 'ok', tipo: 'resposta', quando: agora.toISOString() });

  try {
    const resultado = await perguntar.processarPergunta(
      { mensagem: 'Mais uma pergunta', modo: 'texto', conversaId: 'c4', carteira: CARTEIRA_EXEMPLO },
      { responderComBedrock: bedrockNuncaDeveRodar(), agora: () => agora },
    );
    assert.equal(resultado.tipo, 'indisponivel');
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('resposta normal do modelo -> tipo resposta, repassa propostaWidget', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteTextoPorDia: 1000 });
  definirCredenciaisFalsas();

  try {
    const resultado = await perguntar.processarPergunta(
      { mensagem: 'Qual o saldo?', modo: 'texto', conversaId: 'c5', carteira: CARTEIRA_EXEMPLO },
      {
        responderComBedrock: async () => ({
          resposta: 'O saldo devedor total é R$ 1.000,00.',
          propostaWidget: { tipo: 'kpi', titulo: 'Saldo', dados: { valor: 1000 } },
        }),
      },
    );
    assert.equal(resultado.tipo, 'resposta');
    assert.equal(resultado.resposta, 'O saldo devedor total é R$ 1.000,00.');
    assert.deepEqual(resultado.propostaWidget, { tipo: 'kpi', titulo: 'Saldo', dados: { valor: 1000 } });
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('resposta do modelo igual ao texto fixo -> tipo fora_de_escopo', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteTextoPorDia: 1000 });
  definirCredenciaisFalsas();

  try {
    const resultado = await perguntar.processarPergunta(
      { mensagem: 'Qual a cor do céu?', modo: 'texto', conversaId: 'c6', carteira: CARTEIRA_EXEMPLO },
      { responderComBedrock: async () => ({ resposta: textos.TEXTO_FORA_DE_ESCOPO }) },
    );
    assert.equal(resultado.tipo, 'fora_de_escopo');
    assert.equal(resultado.resposta, textos.TEXTO_FORA_DE_ESCOPO);
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('erro ao chamar o Bedrock -> tipo indisponivel, nunca lança', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteTextoPorDia: 1000 });
  definirCredenciaisFalsas();

  try {
    const resultado = await perguntar.processarPergunta(
      { mensagem: 'Qual o saldo?', modo: 'texto', conversaId: 'c7', carteira: CARTEIRA_EXEMPLO },
      {
        responderComBedrock: async () => {
          throw new Error('Falha de rede simulada');
        },
      },
    );
    assert.equal(resultado.tipo, 'indisponivel');
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('toda chamada grava uma linha no log de auditoria, mesmo sem chamar o Bedrock', async () => {
  await perguntar.processarPergunta({ mensagem: 'Pergunta pro log', modo: 'texto', conversaId: 'c8', carteira: null }, {});

  const { conversas } = await estadoIa.lerLogsPaginado(null);
  assert.ok(conversas.some((c) => c.pergunta === 'Pergunta pro log' && c.tipo === 'sem_dado_carregado'));
});
