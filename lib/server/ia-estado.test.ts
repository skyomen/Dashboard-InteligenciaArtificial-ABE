/**
 * Testes do módulo de armazenamento da feature de IA (DEC-0093). Cada arquivo de
 * teste roda em processo próprio sob `node --test` — por isso é seguro apontar
 * `IA_DADOS_DIR_TESTE` pra uma pasta temporária isolada ANTES do primeiro import
 * (dinâmico, de propósito: import estático seria avaliado antes de qualquer linha
 * deste arquivo rodar, e o módulo leria `process.cwd()` cedo demais).
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

let pastaTemp: string;
let estado: typeof import('./ia-estado');

before(async () => {
  pastaTemp = await fs.mkdtemp(path.join(os.tmpdir(), 'ia-estado-teste-'));
  process.env.IA_DADOS_DIR_TESTE = pastaTemp;
  estado = await import('./ia-estado');
});

after(async () => {
  delete process.env.IA_DADOS_DIR_TESTE;
  await fs.rm(pastaTemp, { recursive: true, force: true });
});

test('lerConfig cria config.json com padrão quando o arquivo não existe', async () => {
  const config = await estado.lerConfig();
  // Provedor do modo texto migrado para Amazon Bedrock (DEC-0099).
  assert.equal(config.provedor, 'bedrock');
  assert.ok(config.modelo.texto.includes('.'), 'modelo.texto padrão tem que ser um id de modelo do Bedrock');
  assert.equal(config.ligado, true);

  const noDisco = JSON.parse(await fs.readFile(path.join(pastaTemp, 'config.json'), 'utf8'));
  assert.equal(noDisco.provedor, 'bedrock');
});

test('salvarConfig persiste e lerConfig volta a ler o que foi salvo', async () => {
  const atual = await estado.lerConfig();
  await estado.salvarConfig({ ...atual, ligado: false, limiteTextoPorDia: 5 });

  const lido = await estado.lerConfig();
  assert.equal(lido.ligado, false);
  assert.equal(lido.limiteTextoPorDia, 5);

  await estado.salvarConfig(atual); // restaura pros testes seguintes
});

test('adicionarWidget / listarWidgets / removerWidget', async () => {
  const antes = await estado.listarWidgets();

  const widget = await estado.adicionarWidget({ tipo: 'kpi', titulo: 'Teste', dados: { valor: 1 }, x: 0, y: 44, w: 2, h: 2 });
  assert.ok(widget.id);
  assert.equal(widget.titulo, 'Teste');

  const depoisDeAdicionar = await estado.listarWidgets();
  assert.equal(depoisDeAdicionar.length, antes.length + 1);

  const removeu = await estado.removerWidget(widget.id);
  assert.equal(removeu, true);

  const depoisDeRemover = await estado.listarWidgets();
  assert.equal(depoisDeRemover.length, antes.length);

  const removeuDeNovo = await estado.removerWidget('id-que-nunca-existiu');
  assert.equal(removeuDeNovo, false, 'remover id inexistente é idempotente, não deve lançar nem "achar" nada');
});

test('escritas concorrentes de widgets não se perdem (fila em memória)', async () => {
  const antes = await estado.listarWidgets();

  await Promise.all(
    Array.from({ length: 10 }, (_, indice) =>
      estado.adicionarWidget({ tipo: 'kpi', titulo: `Concorrente ${indice}`, dados: {}, x: 0, y: 44, w: 2, h: 2 }),
    ),
  );

  const depois = await estado.listarWidgets();
  assert.equal(depois.length, antes.length + 10, 'nenhuma escrita concorrente pode ter se perdido');
});

test('registrarLog grava e lerLogsPaginado devolve mais recente primeiro', async () => {
  await estado.registrarLog({
    conversaId: 'c1',
    modo: 'texto',
    pergunta: 'primeira pergunta',
    resposta: 'r1',
    tipo: 'resposta',
    quando: '2026-01-01T00:00:00.000Z',
  });
  await estado.registrarLog({
    conversaId: 'c1',
    modo: 'texto',
    pergunta: 'segunda pergunta',
    resposta: 'r2',
    tipo: 'resposta',
    quando: '2026-01-02T00:00:00.000Z',
  });

  const { conversas } = await estado.lerLogsPaginado(null);
  assert.ok(conversas.length >= 2);
  assert.equal(conversas[0].pergunta, 'segunda pergunta', 'página sem cursor começa pelo log mais recente');
});

test('lerPerguntasSemResposta agrupa por texto normalizado e ignora tipo "resposta"', async () => {
  const agora = new Date().toISOString();
  await estado.registrarLog({ conversaId: 'c2', modo: 'texto', pergunta: 'Pergunta Fora', resposta: 'x', tipo: 'fora_de_escopo', quando: agora });
  await estado.registrarLog({ conversaId: 'c2', modo: 'texto', pergunta: 'pergunta fora', resposta: 'x', tipo: 'fora_de_escopo', quando: agora });
  await estado.registrarLog({ conversaId: 'c2', modo: 'texto', pergunta: 'Pergunta Respondida Ok', resposta: 'ok', tipo: 'resposta', quando: agora });

  const semResposta = await estado.lerPerguntasSemResposta();
  const item = semResposta.find((p) => p.pergunta.toLowerCase() === 'pergunta fora');
  assert.ok(item, 'as duas variações de capitalização devem cair no mesmo grupo');
  assert.equal(item?.vezes, 2);
  assert.ok(!semResposta.some((p) => p.pergunta === 'Pergunta Respondida Ok'), 'tipo "resposta" nunca entra em perguntasSemResposta');
});

test('usoTextoHoje só conta modo texto com tipo resposta/fora_de_escopo de hoje', async () => {
  const agora = new Date();
  const antes = await estado.usoTextoHoje(agora);

  await estado.registrarLog({ conversaId: 'ut1', modo: 'texto', pergunta: 'q1', resposta: 'r', tipo: 'resposta', quando: agora.toISOString() });
  await estado.registrarLog({ conversaId: 'ut1', modo: 'texto', pergunta: 'q2', resposta: 'r', tipo: 'fora_de_escopo', quando: agora.toISOString() });
  await estado.registrarLog({ conversaId: 'ut1', modo: 'texto', pergunta: 'q3', resposta: 'r', tipo: 'sem_dado_carregado', quando: agora.toISOString() });
  await estado.registrarLog({ conversaId: 'ut1', modo: 'texto', pergunta: 'q4', resposta: 'r', tipo: 'indisponivel', quando: agora.toISOString() });
  await estado.registrarLog({ conversaId: 'ut1', modo: 'voz', pergunta: 'q5', resposta: 'r', tipo: 'resposta', quando: agora.toISOString() });

  const depois = await estado.usoTextoHoje(agora);
  assert.equal(depois - antes, 2, 'só as 2 entradas modo texto + tipo resposta/fora_de_escopo contam contra a cota');
});

test('usoTextoHoje ignora entrada de ontem', async () => {
  const agora = new Date();
  const ontem = new Date(agora.getTime() - 25 * 60 * 60 * 1000);
  const antes = await estado.usoTextoHoje(agora);

  await estado.registrarLog({ conversaId: 'ut2', modo: 'texto', pergunta: 'pergunta de ontem', resposta: 'r', tipo: 'resposta', quando: ontem.toISOString() });

  const depois = await estado.usoTextoHoje(agora);
  assert.equal(depois, antes);
});

test('usoVozMinutosHoje soma metadados.minutosConcedidos só de emissão bem-sucedida (tipo resposta)', async () => {
  const agora = new Date();
  const antes = await estado.usoVozMinutosHoje(agora);

  await estado.registrarLog({
    conversaId: 'uv1',
    modo: 'voz',
    pergunta: '(início de sessão de voz)',
    resposta: 'token emitido',
    tipo: 'resposta',
    quando: agora.toISOString(),
    metadados: { minutosConcedidos: 10 },
  });
  await estado.registrarLog({
    conversaId: 'uv1',
    modo: 'voz',
    pergunta: '(início de sessão de voz)',
    resposta: 'bloqueado',
    tipo: 'indisponivel',
    quando: agora.toISOString(),
    metadados: { minutosConcedidos: 10 },
  });

  const depois = await estado.usoVozMinutosHoje(agora);
  assert.equal(depois - antes, 10, 'só a emissão bem-sucedida conta; a recusada não deve somar minutos');
});
