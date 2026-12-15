/**
 * Testes do modo TEXTO sobre a Converse API do Amazon Bedrock (DEC-0099). Nenhum
 * teste aqui abre cliente, rede ou credencial de verdade: `responderComBedrockTexto`
 * aceita `chamarConverse` injetado, então o que roda é um Bedrock de mentira que
 * devolve respostas roteirizadas e GRAVA a entrada recebida — é assim que se verifica
 * o mapeamento do tool-calling (system/messages/toolConfig/toolResult), não só o
 * resultado final.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ContentBlock, ConverseCommandInput, ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { lerCredenciaisBedrock, MODELO_BEDROCK_PADRAO, REGIAO_BEDROCK_PADRAO, resolverModeloBedrock, responderComBedrockTexto } from './ia-bedrock';
import { TEXTO_FORA_DE_ESCOPO } from './ia-textos';
import type { CarteiraRequisicao, IaConfig } from './ia-tipos';

const CREDENCIAIS = { accessKeyId: 'AKIA-FAKE', secretAccessKey: 'segredo-fake', region: 'sa-east-1' };

const CONFIG: IaConfig = {
  provedor: 'bedrock',
  modelo: { texto: MODELO_BEDROCK_PADRAO, voz: 'gpt-realtime-2.1' },
  instrucoes: 'Você é a assistente do Grupo ABE.',
  dadosPermitidos: 'Carteira carregada em tela.',
  ligado: true,
  limiteTextoPorDia: 100,
  limiteVozMinutosPorDia: 20,
};

const CARTEIRA: CarteiraRequisicao = {
  codigoCliente: '8427',
  nomeCliente: 'LUPO',
  metricas: { totalTitulos: 3, valorTotalSaldoDevedor: 300, valorTotalPago: 50, distribuicaoPorPosicao: [] },
  linhas: [
    { 'Nr. Título': '1', 'Valor Saldo Devedor': '100,00', 'Valor Pago': '10,00', Posição: 'Em aberto', UF: 'SP' },
    { 'Nr. Título': '2', 'Valor Saldo Devedor': '150,00', 'Valor Pago': '20,00', Posição: 'Em aberto', UF: 'RJ' },
    { 'Nr. Título': '3', 'Valor Saldo Devedor': '50,00', 'Valor Pago': '20,00', Posição: 'Pago', UF: 'SP' },
  ],
};

/** Bedrock de mentira: devolve as respostas na ordem em que foram roteirizadas e
 * guarda cada entrada recebida para inspeção. */
function bedrockFalso(respostas: ConverseCommandOutput[]) {
  const entradas: ConverseCommandInput[] = [];

  const chamarConverse = async (entrada: ConverseCommandInput): Promise<ConverseCommandOutput> => {
    entradas.push(structuredClone(entrada));
    const proxima = respostas[Math.min(entradas.length - 1, respostas.length - 1)];
    assert.ok(proxima, 'roteiro de respostas do Bedrock falso está vazio');
    return proxima;
  };

  return { chamarConverse, entradas };
}

/** Molde de resposta da Converse API — `usage`/`metrics`/`$metadata` existem no
 * retorno real e são obrigatórios no tipo do SDK, então vêm preenchidos aqui mesmo
 * sem valor pro teste. */
function respostaConverse(conteudo: ContentBlock[], stopReason: ConverseCommandOutput['stopReason']): ConverseCommandOutput {
  return {
    $metadata: {},
    output: { message: { role: 'assistant', content: conteudo } },
    stopReason,
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    metrics: { latencyMs: 1 },
  };
}

function respostaTexto(texto: string): ConverseCommandOutput {
  return respostaConverse([{ text: texto }], 'end_turn');
}

function respostaToolUse(toolUseId: string, name: string, input: Record<string, unknown>): ConverseCommandOutput {
  // `toolUse.input` é tipado como `DocumentType` (JSON recursivo) pelo SDK; o cast só
  // atravessa essa diferença — o valor é o objeto JÁ parseado que o Bedrock entrega.
  return respostaConverse([{ toolUse: { toolUseId, name, input: input as never } }], 'tool_use');
}

test('resposta simples: monta system/messages/toolConfig no shape da Converse API e devolve o texto', async () => {
  const { chamarConverse, entradas } = bedrockFalso([respostaTexto('  O saldo devedor total é R$ 300,00.  ')]);

  const resultado = await responderComBedrockTexto({ credenciais: CREDENCIAIS, config: CONFIG, mensagem: 'Qual o saldo?', carteira: CARTEIRA, chamarConverse });

  assert.equal(resultado.resposta, 'O saldo devedor total é R$ 300,00.');
  assert.equal(resultado.propostaWidget, undefined);
  assert.equal(entradas.length, 1);

  const entrada = entradas[0]!;
  assert.equal(entrada.modelId, MODELO_BEDROCK_PADRAO);
  // System prompt vai no campo `system` do topo, NÃO como mensagem com role.
  assert.ok(entrada.system?.[0]?.text?.includes('Você é a assistente do Grupo ABE.'));
  assert.deepEqual(entrada.messages, [{ role: 'user', content: [{ text: 'Qual o saldo?' }] }]);
  // Tool-calling traduzido: toolSpec + inputSchema.json + toolChoice.auto.
  assert.equal(entrada.toolConfig?.tools?.length, 3);
  assert.deepEqual(
    entrada.toolConfig?.tools?.map((ferramenta) => ferramenta.toolSpec?.name),
    ['consultar_carteira', 'recalcular_metricas', 'propor_widget'],
  );
  assert.ok(entrada.toolConfig?.tools?.[0]?.toolSpec?.inputSchema?.json, 'inputSchema precisa ser { json: <JSON Schema> }');
  assert.deepEqual(entrada.toolConfig?.toolChoice, { auto: {} });
});

test('tool_use: executa a ferramenta e devolve toolResult (mesmo toolUseId) numa mensagem de usuário', async () => {
  const { chamarConverse, entradas } = bedrockFalso([
    respostaToolUse('tooluse_abc', 'recalcular_metricas', { agrupamento: 'UF' }),
    respostaTexto('SP soma R$ 150,00 e RJ soma R$ 150,00.'),
  ]);

  const resultado = await responderComBedrockTexto({ credenciais: CREDENCIAIS, config: CONFIG, mensagem: 'Soma por UF?', carteira: CARTEIRA, chamarConverse });

  assert.equal(resultado.resposta, 'SP soma R$ 150,00 e RJ soma R$ 150,00.');
  assert.equal(entradas.length, 2);

  const segunda = entradas[1]!.messages!;
  assert.equal(segunda.length, 3, 'histórico: user -> assistant(toolUse) -> user(toolResult)');

  // O turno do assistente volta inteiro, com o bloco toolUse.
  assert.equal(segunda[1]?.role, 'assistant');
  assert.equal(segunda[1]?.content?.[0]?.toolUse?.toolUseId, 'tooluse_abc');

  // Resultado volta como bloco toolResult numa mensagem role: 'user'.
  assert.equal(segunda[2]?.role, 'user');
  const toolResult = segunda[2]?.content?.[0]?.toolResult;
  assert.equal(toolResult?.toolUseId, 'tooluse_abc');
  assert.equal(toolResult?.status, 'success');

  const payload = toolResult?.content?.[0]?.json as { agrupamento?: string; grupos?: { chave: string; valorSaldo: number }[] };
  assert.equal(payload?.agrupamento, 'UF');
  assert.equal(payload?.grupos?.find((grupo) => grupo.chave === 'SP')?.valorSaldo, 150);
});

test('tool_use com input já parseado (objeto, não string) é aceito por executarFerramenta', async () => {
  const { chamarConverse, entradas } = bedrockFalso([
    respostaToolUse('tooluse_filtro', 'recalcular_metricas', { agrupamento: 'UF', filtro: { campo: 'Posição', valor: 'aberto' } }),
    respostaTexto('Só os títulos em aberto.'),
  ]);

  await responderComBedrockTexto({ credenciais: CREDENCIAIS, config: CONFIG, mensagem: 'E só os em aberto?', carteira: CARTEIRA, chamarConverse });

  const payload = entradas[1]!.messages![2]?.content?.[0]?.toolResult?.content?.[0]?.json as { grupos?: { quantidade: number }[] };
  const total = (payload?.grupos ?? []).reduce((soma, grupo) => soma + grupo.quantidade, 0);
  assert.equal(total, 2, 'o filtro do input (objeto) tem que ter sido aplicado');
});

test('propor_widget vira propostaWidget no resultado, junto da resposta em texto', async () => {
  const { chamarConverse } = bedrockFalso([
    respostaToolUse('tooluse_w', 'propor_widget', { tipo: 'kpi', titulo: 'Saldo total', dados: { valor: 300 } }),
    respostaTexto('Criei um card com o saldo total.'),
  ]);

  const resultado = await responderComBedrockTexto({ credenciais: CREDENCIAIS, config: CONFIG, mensagem: 'Faz um card do saldo', carteira: CARTEIRA, chamarConverse });

  assert.equal(resultado.resposta, 'Criei um card com o saldo total.');
  assert.deepEqual(resultado.propostaWidget, { tipo: 'kpi', titulo: 'Saldo total', dados: { valor: 300 } });
});

test('ferramenta que devolve erro marca o toolResult com status "error"', async () => {
  const carteiraSemLinhas: CarteiraRequisicao = { codigoCliente: '1', nomeCliente: 'Sem linhas', metricas: { totalTitulos: 0, valorTotalSaldoDevedor: 0, valorTotalPago: 0, distribuicaoPorPosicao: [] } };
  const { chamarConverse, entradas } = bedrockFalso([
    respostaToolUse('tooluse_erro', 'recalcular_metricas', { agrupamento: 'UF' }),
    respostaTexto(TEXTO_FORA_DE_ESCOPO),
  ]);

  const resultado = await responderComBedrockTexto({ credenciais: CREDENCIAIS, config: CONFIG, mensagem: 'Soma por UF?', carteira: carteiraSemLinhas, chamarConverse });

  assert.equal(resultado.resposta, TEXTO_FORA_DE_ESCOPO);
  assert.equal(entradas[1]!.messages![2]?.content?.[0]?.toolResult?.status, 'error');
});

test('modelo que só chama ferramenta: para em MAX_RODADAS_FERRAMENTA e devolve o fallback honesto', async () => {
  const { chamarConverse, entradas } = bedrockFalso([respostaToolUse('tooluse_loop', 'recalcular_metricas', { agrupamento: 'UF' })]);

  const resultado = await responderComBedrockTexto({ credenciais: CREDENCIAIS, config: CONFIG, mensagem: 'Loop?', carteira: CARTEIRA, chamarConverse });

  assert.equal(resultado.resposta, TEXTO_FORA_DE_ESCOPO);
  assert.equal(entradas.length, 4, 'teto de 4 rodadas de ferramenta, sem loop infinito');
});

test('resposta sem bloco de texto nenhum cai no texto fixo de fora de escopo', async () => {
  const { chamarConverse } = bedrockFalso([respostaConverse([], 'end_turn')]);

  const resultado = await responderComBedrockTexto({ credenciais: CREDENCIAIS, config: CONFIG, mensagem: 'E aí?', carteira: CARTEIRA, chamarConverse });
  assert.equal(resultado.resposta, TEXTO_FORA_DE_ESCOPO);
});

test('erro do Bedrock sobe pra quem chamou (ia-perguntar é quem traduz pra indisponivel)', async () => {
  const chamarConverse = async () => {
    throw new Error('ThrottlingException simulada');
  };

  await assert.rejects(() => responderComBedrockTexto({ credenciais: CREDENCIAIS, config: CONFIG, mensagem: 'Qual o saldo?', carteira: CARTEIRA, chamarConverse }));
});

test('resolverModeloBedrock: config manda, mas id legado da OpenAI cai no padrão do Bedrock', () => {
  const ambienteVazio = {} as NodeJS.ProcessEnv;

  assert.equal(resolverModeloBedrock(CONFIG, ambienteVazio), MODELO_BEDROCK_PADRAO);
  assert.equal(
    resolverModeloBedrock({ ...CONFIG, modelo: { ...CONFIG.modelo, texto: 'anthropic.claude-3-5-sonnet-20240620-v1:0' } }, ambienteVazio),
    'anthropic.claude-3-5-sonnet-20240620-v1:0',
  );
  // `gpt-4o-mini` é o default antigo, ainda gravado em data/ia/config.json de quem
  // instalou antes de DEC-0099 — não pode ir como modelId pro Bedrock.
  assert.equal(resolverModeloBedrock({ ...CONFIG, modelo: { ...CONFIG.modelo, texto: 'gpt-4o-mini' } }, ambienteVazio), MODELO_BEDROCK_PADRAO);
  assert.equal(
    resolverModeloBedrock({ ...CONFIG, modelo: { ...CONFIG.modelo, texto: '  ' } }, { BEDROCK_MODELO_ID: 'global.anthropic.outro-v1:0' } as NodeJS.ProcessEnv),
    'global.anthropic.outro-v1:0',
  );
});

test('lerCredenciaisBedrock exige o par completo e assume sa-east-1 sem AWS_REGION', () => {
  assert.equal(lerCredenciaisBedrock({} as NodeJS.ProcessEnv), null);
  assert.equal(lerCredenciaisBedrock({ AWS_ACCESS_KEY_ID: 'AKIA' } as NodeJS.ProcessEnv), null);
  assert.equal(lerCredenciaisBedrock({ AWS_SECRET_ACCESS_KEY: 'segredo' } as NodeJS.ProcessEnv), null);
  assert.equal(lerCredenciaisBedrock({ AWS_ACCESS_KEY_ID: '  ', AWS_SECRET_ACCESS_KEY: 'segredo' } as NodeJS.ProcessEnv), null);

  assert.deepEqual(lerCredenciaisBedrock({ AWS_ACCESS_KEY_ID: 'AKIA', AWS_SECRET_ACCESS_KEY: 'segredo' } as NodeJS.ProcessEnv), {
    accessKeyId: 'AKIA',
    secretAccessKey: 'segredo',
    region: REGIAO_BEDROCK_PADRAO,
  });
  assert.equal(
    lerCredenciaisBedrock({ AWS_ACCESS_KEY_ID: 'AKIA', AWS_SECRET_ACCESS_KEY: 'segredo', AWS_REGION: 'us-east-1' } as NodeJS.ProcessEnv)?.region,
    'us-east-1',
  );
});
