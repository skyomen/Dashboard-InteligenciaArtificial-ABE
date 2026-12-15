/**
 * Testes do pipeline de VOZ turno-a-turno (DEC-0100): Amazon Transcribe -> Amazon
 * Bedrock -> Amazon Polly.
 *
 * Mesma filosofia de `ia-bedrock.test.ts`: nenhum teste aqui abre cliente, rede ou
 * credencial de verdade, e os dublês GRAVAM A ENTRADA que receberam — é assim que se
 * verifica o pipeline (taxa de amostragem que chegou no Transcribe, texto e voz que
 * chegaram no Polly, `toolConfig` que chegou no Bedrock), não só o resultado final.
 *
 * O dublê do Bedrock é `chamarConverse`, O MESMO ponto de injeção que o modo texto
 * usa: isso é parte do que está sob teste. Se a voz algum dia voltar a montar uma
 * chamada própria em vez de reusar `responderComBedrockTexto`, estes testes param de
 * ver o `ConverseCommandInput` e quebram — que é o comportamento desejado.
 */

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ConverseCommandInput, ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';

let pastaTemp: string;
let voz: typeof import('./ia-voz');
let estadoIa: typeof import('./ia-estado');

const TAXA = 16_000;

/** 2 segundos de PCM 16-bit mono a 16 kHz — conteúdo irrelevante, tamanho não. */
const AUDIO = new Uint8Array(TAXA * 2 * 2);

const CARTEIRA = {
  codigoCliente: '8427',
  nomeCliente: 'LUPO',
  metricas: { totalTitulos: 2, valorTotalSaldoDevedor: 250, valorTotalPago: 30, distribuicaoPorPosicao: [] },
  linhas: [
    { 'Nr. Título': '1', 'Valor Saldo Devedor': '100,00', 'Valor Pago': '10,00', Posição: 'Em aberto', UF: 'SP' },
    { 'Nr. Título': '2', 'Valor Saldo Devedor': '150,00', 'Valor Pago': '20,00', Posição: 'Em aberto', UF: 'RJ' },
  ],
};

// ---------------------------------------------------------------------------
// Dublês que gravam o que receberam
// ---------------------------------------------------------------------------

function transcribeFalso(texto: string) {
  const entradas: { taxaAmostragem: number; bytes: number }[] = [];
  return {
    entradas,
    transcrever: async (params: import('./ia-voz').ParametrosTranscricao) => {
      entradas.push({ taxaAmostragem: params.taxaAmostragem, bytes: params.audio.byteLength });
      return texto;
    },
  };
}

function bedrockFalso(texto: string) {
  const entradas: ConverseCommandInput[] = [];
  return {
    entradas,
    chamarConverse: async (entrada: ConverseCommandInput): Promise<ConverseCommandOutput> => {
      entradas.push(structuredClone(entrada));
      return {
        $metadata: {},
        output: { message: { role: 'assistant', content: [{ text: texto }] } },
        stopReason: 'end_turn',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        metrics: { latencyMs: 1 },
      };
    },
  };
}

/** Polly de mentira: devolve 3 bytes de "MP3" e speech marks em offsets de BYTE,
 * calculados de verdade sobre o texto recebido — é o que permite testar a conversão
 * byte -> caractere sem inventar número. */
function pollyFalso() {
  const entradas: { texto: string; vozId: string; engine: string; regiao: string }[] = [];
  return {
    entradas,
    sintetizar: async (params: import('./ia-voz').ParametrosSintese) => {
      entradas.push({ texto: params.texto, vozId: params.voz.id, engine: params.voz.engine, regiao: params.voz.regiao });

      const marcasBrutas: { time: number; type: string; start: number; end: number; value: string }[] = [];
      let offsetBytes = 0;
      let tempo = 0;
      for (const palavra of params.texto.split(' ')) {
        marcasBrutas.push({ time: tempo, type: 'word', start: offsetBytes, end: offsetBytes + Buffer.byteLength(palavra, 'utf8'), value: palavra });
        offsetBytes += Buffer.byteLength(`${palavra} `, 'utf8');
        tempo += 300;
      }

      return { audio: new Uint8Array([1, 2, 3]), engine: params.voz.engine, marcasBrutas };
    },
  };
}

function requisicao(carteira: typeof CARTEIRA | null = CARTEIRA) {
  return { audio: AUDIO, taxaAmostragem: TAXA, conversaId: 'conversa-de-teste', carteira };
}

// ---------------------------------------------------------------------------

before(async () => {
  pastaTemp = await fs.mkdtemp(path.join(os.tmpdir(), 'ia-voz-teste-'));
  process.env.IA_DADOS_DIR_TESTE = pastaTemp;
  voz = await import('./ia-voz');
  estadoIa = await import('./ia-estado');
});

after(async () => {
  delete process.env.IA_DADOS_DIR_TESTE;
  await fs.rm(pastaTemp, { recursive: true, force: true });
});

beforeEach(() => {
  process.env.AWS_ACCESS_KEY_ID = 'AKIA-FAKE';
  process.env.AWS_SECRET_ACCESS_KEY = 'segredo-fake';
  process.env.AWS_REGION = 'sa-east-1';
  delete process.env.POLLY_REGIAO;
  delete process.env.POLLY_ENGINE;
  delete process.env.POLLY_VOZ_ID;
});

/** Dublês que explodem se forem chamados — provam que um portão barrou ANTES de gastar
 * chamada paga na AWS. */
const NUNCA_CHAMAR = {
  transcrever: async () => {
    throw new Error('O Transcribe não deveria ter sido chamado neste cenário.');
  },
  chamarConverse: async () => {
    throw new Error('O Bedrock não deveria ter sido chamado neste cenário.');
  },
  sintetizar: async () => {
    throw new Error('O Polly não deveria ter sido chamado neste cenário.');
  },
};

// ---------------------------------------------------------------------------
// Portões de produto
// ---------------------------------------------------------------------------

test('config.ligado = false -> falha sem gastar Transcribe, Bedrock nem Polly', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: false });

  try {
    const resultado = await voz.processarTurnoVoz(requisicao(), NUNCA_CHAMAR);
    assert.equal(resultado.ok, false);
    if (!resultado.ok) {
      assert.equal(resultado.status, 503);
      assert.equal(resultado.etapa, 'transcrever');
    }
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('sem credencial AWS -> falha com 503, nunca lança', async () => {
  delete process.env.AWS_ACCESS_KEY_ID;

  const resultado = await voz.processarTurnoVoz(requisicao(), NUNCA_CHAMAR);
  assert.equal(resultado.ok, false);
  if (!resultado.ok) assert.equal(resultado.status, 503);
});

test('limite diário de minutos estourado -> 429 (é V10 na tela, não erro de etapa)', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteVozMinutosPorDia: 5 });

  const agora = new Date();
  await estadoIa.registrarLog({
    conversaId: 'conversa-de-teste',
    modo: 'voz',
    pergunta: 'turno anterior',
    resposta: 'resposta anterior',
    tipo: 'resposta',
    quando: agora.toISOString(),
    metadados: { minutosConcedidos: 10 }, // já estoura o limite de 5
  });

  try {
    const resultado = await voz.processarTurnoVoz(requisicao(), { ...NUNCA_CHAMAR, agora: () => agora });
    assert.equal(resultado.ok, false);
    if (!resultado.ok) assert.equal(resultado.status, 429, '429 é o que a tela traduz em V10');
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('áudio mais longo que o limite do turno é recusado na etapa captar', async () => {
  const longoDemais = new Uint8Array(TAXA * 2 * (voz.LIMITE_TURNO_SEGUNDOS + 5));
  const resultado = await voz.processarTurnoVoz({ ...requisicao(), audio: longoDemais }, NUNCA_CHAMAR);

  assert.equal(resultado.ok, false);
  if (!resultado.ok) {
    assert.equal(resultado.etapa, 'captar');
    assert.equal(resultado.status, 400);
  }
});

test('taxa de amostragem fora da faixa do Transcribe é recusada antes de chamar a AWS', async () => {
  const resultado = await voz.processarTurnoVoz({ ...requisicao(), taxaAmostragem: 96_000 }, NUNCA_CHAMAR);

  assert.equal(resultado.ok, false);
  if (!resultado.ok) assert.equal(resultado.etapa, 'captar');
});

// ---------------------------------------------------------------------------
// O caminho feliz, etapa por etapa
// ---------------------------------------------------------------------------

test('turno completo: Transcribe recebe a taxa e o áudio; Bedrock recebe o transcrito e AS FERRAMENTAS DO TEXTO; Polly recebe a resposta', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteVozMinutosPorDia: 600, modelo: { ...configAtual.modelo, voz: 'Camila' } });

  const transcribe = transcribeFalso('Qual o saldo da carteira?');
  const bedrock = bedrockFalso('O saldo devedor total é R$ 250,00.');
  const polly = pollyFalso();

  try {
    const resultado = await voz.processarTurnoVoz(requisicao(), {
      transcrever: transcribe.transcrever,
      chamarConverse: bedrock.chamarConverse,
      sintetizar: polly.sintetizar,
    });

    assert.equal(resultado.ok, true);
    if (!resultado.ok) return;

    // 1. O que chegou no Transcribe.
    assert.equal(transcribe.entradas.length, 1);
    assert.equal(transcribe.entradas[0]!.taxaAmostragem, TAXA);
    assert.equal(transcribe.entradas[0]!.bytes, AUDIO.byteLength);

    // 2. O que chegou no Bedrock: o transcrito como mensagem, e as MESMAS duas
    //    ferramentas do modo texto — é este assert que prova que a voz reusa
    //    `responderComBedrockTexto`/`ferramentasBedrock()` em vez de duplicar.
    assert.equal(bedrock.entradas.length, 1);
    const entradaBedrock = bedrock.entradas[0]!;
    assert.deepEqual(entradaBedrock.messages, [{ role: 'user', content: [{ text: 'Qual o saldo da carteira?' }] }]);
    assert.deepEqual(
      entradaBedrock.toolConfig?.tools?.map((ferramenta) => ferramenta.toolSpec?.name),
      ['consultar_carteira', 'recalcular_metricas', 'propor_widget'],
    );
    assert.ok(entradaBedrock.system?.[0]?.text, 'o system prompt do texto tem que ir junto');

    // 3. O que chegou no Polly: a resposta do Bedrock, com a voz configurada.
    assert.equal(polly.entradas.length, 1);
    assert.equal(polly.entradas[0]!.texto, 'O saldo devedor total é R$ 250,00.');
    assert.equal(polly.entradas[0]!.vozId, 'Camila');

    // 4. O que voltou pro cliente.
    assert.equal(resultado.transcricao, 'Qual o saldo da carteira?');
    assert.equal(resultado.resposta, 'O saldo devedor total é R$ 250,00.');
    assert.equal(resultado.tipo, 'resposta');
    assert.equal(resultado.audioBase64, Buffer.from([1, 2, 3]).toString('base64'));
    assert.equal(resultado.audioMime, 'audio/mpeg');
    assert.ok(resultado.marcas.length > 0, 'speech marks têm que chegar na tela');
    assert.ok(resultado.tempos.transcrever !== undefined && resultado.tempos.pensar !== undefined && resultado.tempos.sintetizar !== undefined);
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('o turno emite as etapas na ordem, e o texto da resposta sai ANTES do áudio', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteVozMinutosPorDia: 600 });

  const transcribe = transcribeFalso('E por UF?');
  const bedrock = bedrockFalso('SP soma R$ 100,00.');
  const polly = pollyFalso();

  try {
    const nomes: string[] = [];
    for await (const evento of voz.executarTurnoVoz(requisicao(), {
      transcrever: transcribe.transcrever,
      chamarConverse: bedrock.chamarConverse,
      sintetizar: polly.sintetizar,
    })) {
      nomes.push(evento.evento === 'etapa' ? `etapa:${evento.etapa}` : evento.evento);
    }

    assert.deepEqual(nomes, [
      'etapa:transcrever',
      'transcricao',
      'etapa:pensar',
      'resposta',
      'etapa:sintetizar',
      'audio',
    ]);

    // A ordem acima é a especificação de V3 -> V4 -> V5 -> V6: se `resposta`
    // passasse para depois de `audio`, o estado V5 (texto legível antes do áudio,
    // DEC-0100 item 3) deixaria de existir.
    assert.ok(nomes.indexOf('resposta') < nomes.indexOf('audio'));
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

// ---------------------------------------------------------------------------
// Falhas por etapa
// ---------------------------------------------------------------------------

test('Transcribe fora do ar -> erro na etapa "transcrever", sem gastar Bedrock nem Polly', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteVozMinutosPorDia: 600 });

  try {
    const resultado = await voz.processarTurnoVoz(requisicao(), {
      transcrever: async () => {
        throw new Error('Falha de rede simulada');
      },
      chamarConverse: NUNCA_CHAMAR.chamarConverse,
      sintetizar: NUNCA_CHAMAR.sintetizar,
    });

    assert.equal(resultado.ok, false);
    if (!resultado.ok) assert.equal(resultado.etapa, 'transcrever');
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('transcrição vazia (só ruído) -> erro na etapa "transcrever", sem chamar o modelo', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteVozMinutosPorDia: 600 });

  try {
    const resultado = await voz.processarTurnoVoz(requisicao(), {
      transcrever: async () => '',
      chamarConverse: NUNCA_CHAMAR.chamarConverse,
      sintetizar: NUNCA_CHAMAR.sintetizar,
    });

    assert.equal(resultado.ok, false);
    if (!resultado.ok) assert.equal(resultado.etapa, 'transcrever');
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('Polly fora do ar -> o turno NÃO se perde: a resposta volta em texto, sem áudio', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteVozMinutosPorDia: 600 });

  const transcribe = transcribeFalso('Quanto está em aberto?');
  const bedrock = bedrockFalso('R$ 250,00 em aberto.');

  try {
    const resultado = await voz.processarTurnoVoz(requisicao(), {
      transcrever: transcribe.transcrever,
      chamarConverse: bedrock.chamarConverse,
      sintetizar: async () => {
        throw new Error('Polly fora do ar');
      },
    });

    assert.equal(resultado.ok, true, 'perder a voz não pode apagar o texto');
    if (resultado.ok) {
      assert.equal(resultado.resposta, 'R$ 250,00 em aberto.');
      assert.equal(resultado.audioBase64, '');
    }
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

test('sem carteira carregada: responde o texto fixo e não gasta Bedrock nem Polly', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteVozMinutosPorDia: 600 });

  const transcribe = transcribeFalso('Qual o saldo?');

  try {
    const resultado = await voz.processarTurnoVoz(requisicao(null), {
      transcrever: transcribe.transcrever,
      chamarConverse: NUNCA_CHAMAR.chamarConverse,
      sintetizar: NUNCA_CHAMAR.sintetizar,
    });

    assert.equal(resultado.ok, true);
    if (resultado.ok) {
      assert.equal(resultado.tipo, 'sem_dado_carregado');
      assert.equal(resultado.audioBase64, '');
    }
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

// ---------------------------------------------------------------------------
// Speech marks: byte -> caractere
// ---------------------------------------------------------------------------

test('speech marks em BYTE viram índice de CARACTERE (senão a varredura escorrega no acento)', () => {
  // "São" ocupa 4 bytes e 3 caracteres: é exatamente aí que byte e caractere
  // divergem, e é o caso comum em português.
  const texto = 'São 186 títulos';
  const brutas = [
    { time: 0, type: 'word', start: 0, end: 4, value: 'São' }, // 4 BYTES = 3 caracteres
    { time: 300, type: 'word', start: 5, end: 8, value: '186' },
  ];

  const marcas = voz.converterMarcas(texto, brutas);

  assert.equal(marcas[0]!.fim, 3, '"São" termina no caractere 3, não no 4');
  assert.equal(texto.slice(0, marcas[0]!.fim), 'São');
  assert.equal(texto.slice(marcas[1]!.inicio, marcas[1]!.fim), '186');
});

// ---------------------------------------------------------------------------
// Voz / engine / região
// ---------------------------------------------------------------------------

test('resolverVozPolly: config manda, mas o modelo da era OpenAI é descartado', () => {
  const base = {
    provedor: 'bedrock',
    instrucoes: '',
    dadosPermitidos: '',
    ligado: true,
    limiteTextoPorDia: 10,
    limiteVozMinutosPorDia: 10,
  };

  const comVoz = (vozConfig: string) => ({ ...base, modelo: { texto: 'global.anthropic.x', voz: vozConfig } });

  assert.equal(voz.resolverVozPolly(comVoz('Vitoria'), {} as NodeJS.ProcessEnv, 'sa-east-1').id, 'Vitoria');
  // `gpt-realtime-2.1` continua gravado em `data/ia/config.json` de instalações
  // anteriores a DEC-0100 — não pode virar VoiceId do Polly.
  assert.equal(voz.resolverVozPolly(comVoz('gpt-realtime-2.1'), {} as NodeJS.ProcessEnv, 'sa-east-1').id, voz.VOZ_POLLY_PADRAO);
  assert.equal(
    voz.resolverVozPolly(comVoz('gpt-realtime-2.1'), { POLLY_VOZ_ID: 'Thiago' } as NodeJS.ProcessEnv, 'sa-east-1').id,
    'Thiago',
  );
});

test('resolverVozPolly: engine neural só onde a AWS tem neural; sa-east-1 cai em standard', () => {
  const config = {
    provedor: 'bedrock',
    modelo: { texto: 'global.anthropic.x', voz: 'Camila' },
    instrucoes: '',
    dadosPermitidos: '',
    ligado: true,
    limiteTextoPorDia: 10,
    limiteVozMinutosPorDia: 10,
  };

  // A região do Bedrock fixada por DEC-0099 não tem Polly neural — é a divergência
  // declarada no cabeçalho de `ia-voz.ts`.
  assert.ok(!voz.REGIOES_POLLY_NEURAL.includes('sa-east-1'));
  assert.equal(voz.resolverVozPolly(config, {} as NodeJS.ProcessEnv, 'sa-east-1').engine, 'standard');
  assert.equal(voz.resolverVozPolly(config, {} as NodeJS.ProcessEnv, 'sa-east-1').regiao, 'sa-east-1');

  // Apontar o Polly para uma região com neural é o caminho documentado em .env.example.
  const emVirginia = voz.resolverVozPolly(config, { POLLY_REGIAO: 'us-east-1' } as NodeJS.ProcessEnv, 'sa-east-1');
  assert.equal(emVirginia.engine, 'neural');
  assert.equal(emVirginia.regiao, 'us-east-1');

  // E dá para forçar o engine à mão, nos dois sentidos.
  assert.equal(voz.resolverVozPolly(config, { POLLY_ENGINE: 'standard', POLLY_REGIAO: 'us-east-1' } as NodeJS.ProcessEnv, 'sa-east-1').engine, 'standard');
});

test('o engine que o Polly REALMENTE usou volta no resultado, não o que foi pedido', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteVozMinutosPorDia: 600 });
  process.env.POLLY_REGIAO = 'us-east-1'; // pede neural

  try {
    const resultado = await voz.processarTurnoVoz(requisicao(), {
      transcrever: transcribeFalso('Oi').transcrever,
      chamarConverse: bedrockFalso('Olá.').chamarConverse,
      // O dublê devolve `standard` mesmo tendo recebido `neural` — é o que acontece
      // de verdade quando o fallback por `EngineNotSupportedException` dispara.
      sintetizar: async () => ({ audio: new Uint8Array([9]), engine: 'standard' as never, marcasBrutas: [] }),
    });

    assert.equal(resultado.ok, true);
    if (resultado.ok) assert.equal(resultado.voz.engine, 'standard', 'o log de auditoria precisa do engine real, não do pedido');
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});

// ---------------------------------------------------------------------------
// Auditoria e limite medido
// ---------------------------------------------------------------------------

test('turno concluído grava no log os minutos MEDIDOS (gravados + sintetizados)', async () => {
  const configAtual = await estadoIa.lerConfig();
  await estadoIa.salvarConfig({ ...configAtual, ligado: true, limiteVozMinutosPorDia: 600 });

  const antes = await estadoIa.usoVozMinutosHoje();

  try {
    const resultado = await voz.processarTurnoVoz(requisicao(), {
      transcrever: transcribeFalso('Pergunta curta').transcrever,
      chamarConverse: bedrockFalso('Resposta curta com algumas palavras.').chamarConverse,
      sintetizar: pollyFalso().sintetizar,
    });
    assert.equal(resultado.ok, true);

    const depois = await estadoIa.usoVozMinutosHoje();
    // 2 s de gravação (AUDIO) + a duração estimada pelas speech marks, em minutos.
    assert.ok(depois > antes, 'o turno tem que consumir cota medida');
    assert.ok(depois - antes < 1, 'um turno de segundos não pode consumir um minuto inteiro — era o defeito da reserva antiga');
  } finally {
    await estadoIa.salvarConfig(configAtual);
  }
});
