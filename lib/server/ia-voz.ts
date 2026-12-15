/**
 * Modo VOZ da feature de IA, reconstruído como TURNO (DEC-0099 item 2, DEC-0100).
 * Substitui por inteiro a emissão de token efêmero da Realtime API da OpenAI: não
 * existe mais sessão contínua nem barge-in nativo — existe um turno, que entra pela
 * rota `POST /api/ia/voz/turno` e sai dela já respondido, com recibo de quanto cada
 * etapa demorou.
 *
 *   áudio do microfone (PCM 16-bit LE, mono)
 *     -> Amazon Transcribe Streaming   (STT)
 *     -> Amazon Bedrock / Claude Haiku (`responderComBedrockTexto`, ia-bedrock.ts —
 *        MESMO cliente, MESMAS ferramentas `recalcular_metricas`/`propor_widget` do
 *        modo texto, via `ferramentasBedrock()`; nada duplicado aqui)
 *     -> Amazon Polly                  (TTS + speech marks)
 *     -> JSON único de volta pro navegador
 *
 * =============================================================================
 * DECISÃO DE ARQUITETURA: POR QUE **TRANSCRIBE STREAMING**, E NÃO O BATCH
 * =============================================================================
 * O serviço tem duas portas de entrada, e a escolha não é de gosto:
 *
 *  - `StartTranscriptionJob` (`@aws-sdk/client-transcribe`, batch) EXIGE que o áudio
 *    já esteja num bucket S3 (`Media.MediaFileUri`) — "To make a StartTranscriptionJob
 *    request, you must first upload your media file into an Amazon S3 bucket".
 *    Fonte: https://docs.aws.amazon.com/transcribe/latest/APIReference/API_StartTranscriptionJob.html
 *    Isso significaria: provisionar bucket, política de ciclo de vida, permissão de
 *    escrita na credencial do TI, e áudio de operador parado em disco na AWS — tudo
 *    para transcrever 6 segundos de fala que o servidor já tem na mão, com polling de
 *    job por cima. Descartado.
 *
 *  - `StartStreamTranscription` (`@aws-sdk/client-transcribe-streaming`) recebe o áudio
 *    no próprio corpo da requisição (HTTP/2 event stream), sem S3, e devolve o
 *    transcrito no mesmo round-trip. A documentação diz explicitamente que o streaming
 *    serve também para mídia JÁ GRAVADA, não só para captura ao vivo: "Streaming can
 *    include pre-recorded media (movies, music, and podcasts) and real-time media".
 *    Fonte: https://docs.aws.amazon.com/transcribe/latest/dg/streaming.html
 *
 * Escolhido o streaming, alimentado pelo buffer do turno inteiro, que já chegou pronto
 * do navegador. O "stream" aqui é o buffer fatiado em blocos — não há nada ao vivo
 * atravessando o servidor, e por isso o contrato HTTP continua sendo uma rota comum do
 * Next (sem servidor customizado, sem WebSocket), como o escopo exige.
 *
 * Região `sa-east-1` suporta Transcribe Streaming — endpoint
 * `transcribestreaming.sa-east-1.amazonaws.com` está na tabela oficial.
 * Fonte: https://docs.aws.amazon.com/general/latest/gr/transcribe.html
 *
 * =============================================================================
 * FORMATO DO ÁUDIO (as duas pontas)
 * =============================================================================
 * ENTRADA (navegador -> servidor): `MediaEncoding` do Transcribe aceita só
 * `pcm | ogg-opus | flac`, e `pcm` é definido como "only signed 16-bit little-endian
 * audio formats, which does not include WAV". O `MediaRecorder` do Chrome entrega
 * `audio/webm;codecs=opus` — codec certo, CONTÊINER ERRADO (WebM, não Ogg), e não há
 * transcodificador neste servidor. Por isso o cliente captura PCM cru num AudioWorklet
 * (`public/ia-voz-captura.worklet.js`) e manda os bytes como parte binária de um
 * `multipart/form-data` — sem base64 na subida, que é o lado grande do tráfego.
 * `MediaSampleRateHertz` aceita 8000..48000; a própria AWS recomenda 16000 como o
 * melhor compromisso entre qualidade e volume, e é essa a taxa pedida ao AudioContext.
 * Fonte: https://docs.aws.amazon.com/transcribe/latest/dg/streaming.html
 *
 * SAÍDA (servidor -> navegador): MP3 do Polly em **base64 dentro do JSON do turno**.
 * Uma resposta HTTP só carrega transcrito + texto + speech marks + áudio + os tempos
 * de cada etapa; separar o áudio em outra rota exigiria guardar o arquivo em algum
 * lugar entre as duas chamadas (estado no servidor que esta feature não tem, DEC-0093).
 * O custo é os ~33% de inflação do base64 sobre um MP3 de poucas dezenas de KB — pago
 * de bom grado por não inventar armazenamento. O cliente vira isso num `blob:` antes de
 * tocar (ver `media-src` em `next.config.mjs`).
 *
 * =============================================================================
 * POLLY: A VOZ, O ENGINE E A ARMADILHA DA REGIÃO
 * =============================================================================
 * Voz escolhida: **Camila** (pt-BR, feminina). Motivo registrado: entre as vozes pt-BR,
 * Camila é a única que existe nos TRÊS engines (standard, neural e generative), e é a
 * única escolha que não quebra quando o Polly roda em `sa-east-1` — Thiago, a outra
 * sugerida em DEC-0100, SÓ existe em neural, e neural não está disponível em
 * `sa-east-1`.
 * Fontes: https://docs.aws.amazon.com/polly/latest/dg/available-voices.html
 *         https://docs.aws.amazon.com/polly/latest/dg/neural-voices.html
 *
 * DIVERGÊNCIA DECLARADA CONTRA DEC-0100 item 3 ("voz pt-BR neural"): a lista oficial de
 * regiões do engine neural NÃO inclui `sa-east-1` (inclui us-east-1, us-west-2,
 * eu-west-1 e outras — São Paulo não está lá). Como DEC-0099 fixou `sa-east-1` para o
 * Bedrock e mandou não abrir credencial nova, a implementação resolve isso sozinha, sem
 * mentir: `resolverVozPolly` pede `neural` quando a região do Polly suporta e cai para
 * `standard` quando não suporta, e o turno DEVOLVE qual engine foi usado de verdade
 * (`voz.engine`), que é o que vai pro log de auditoria. Quem quiser a voz neural muda
 * uma variável (`POLLY_REGIAO=us-east-1`) e assume que o TEXTO da resposta — nunca a
 * carteira, que não sai de `sa-east-1` — atravessa região. É decisão de política de
 * dados, por isso fica exposta como variável, não escondida numa constante.
 *
 * SPEECH MARKS (DEC-0100: sincronizar a varredura de leitura) são uma SEGUNDA chamada
 * ao Polly, com `OutputFormat: 'json'` e `SpeechMarkTypes: ['word']`; a resposta é
 * JSON-lines, um objeto por linha, com `time` (ms), `type`, `start`, `end`, `value` —
 * e `start`/`end` são offsets em **BYTES** do texto de entrada, "not characters",
 * literalmente. Como a resposta é em português e tem acento em quase toda frase, byte
 * e caractere NÃO coincidem: esta camada converte os offsets para índice de caractere
 * antes de mandar pro cliente, pra varredura (`clip-path`) não escorregar na primeira
 * cedilha. Funcionam com engine neural e standard.
 * Fonte: https://docs.aws.amazon.com/polly/latest/dg/speechmarks.html
 *
 * =============================================================================
 * SDK conferido: `@aws-sdk/client-transcribe-streaming` 3.1189.0 e
 * `@aws-sdk/client-polly` 3.1189.0 (mesma linha do `@aws-sdk/client-bedrock-runtime`
 * já instalado). Os shapes acima foram verificados contra os `.d.ts` instalados, não
 * só contra a documentação: `StartStreamTranscriptionCommandInput.AudioStream` é
 * `AsyncIterable<AudioStream>`, `AudioStream.AudioEventMember` é
 * `{ AudioEvent: { AudioChunk } }` com "maximum duration of 1 second" por bloco, e
 * `SynthesizeSpeechCommandOutput.AudioStream` é `StreamingBlobPayloadOutputTypes`
 * (tem `transformToByteArray()`).
 */

import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';
import type { Engine, VoiceId } from '@aws-sdk/client-polly';
import { StartStreamTranscriptionCommand, TranscribeStreamingClient } from '@aws-sdk/client-transcribe-streaming';
import type { AudioStream } from '@aws-sdk/client-transcribe-streaming';
import { lerCredenciaisBedrock, responderComBedrockTexto, type ChamarConverse, type CredenciaisBedrock } from './ia-bedrock';
import { lerConfig, registrarLog, usoVozMinutosHoje } from './ia-estado';
import { TEXTO_FORA_DE_ESCOPO, TEXTO_SEM_DADO_CARREGADO } from './ia-textos';
import type { CarteiraRequisicao, IaConfig, PropostaWidgetIa, TipoRespostaIa } from './ia-tipos';

// ---------------------------------------------------------------------------
// Constantes do turno
// ---------------------------------------------------------------------------

/** Teto de duração de UM turno de fala, em segundos (DEC-0100 item 3: "limite de
 * turno proposto: 60s, ajustável depois"). Vive aqui como constante nomeada, com uma
 * cópia no cliente (`lib/ia-voz.ts`) para o relógio regressivo da tela; quando virar
 * campo de config, este é o ponto único a trocar por `config.limiteTurnoSegundos`. */
export const LIMITE_TURNO_SEGUNDOS = 60;

/** Taxa que o cliente tenta usar na captura e que a AWS recomenda explicitamente
 * ("best compromise between quality and data volume"). O cliente manda a taxa REAL
 * que conseguiu — alguns navegadores ignoram o pedido — e é essa que vai no comando. */
export const TAXA_AMOSTRAGEM_PADRAO = 16_000;

/** Faixa aceita por `MediaSampleRateHertz`. Fora dela a chamada morre em validação. */
const TAXA_MINIMA = 8_000;
const TAXA_MAXIMA = 48_000;

/** `AudioEvent.AudioChunk` tem "maximum duration of 1 second" (tipo do SDK). 100ms é o
 * meio da faixa de 50–200ms que a AWS recomenda como tamanho de bloco. */
const DURACAO_BLOCO_MS = 100;

/** Atraso entre blocos ao alimentar o stream. Zero: o áudio JÁ está gravado, não há
 * nada a esperar, e segurar o buffer só somaria latência ao turno. A AWS recomenda
 * manter o stream "as close to real-time as possible" como boa prática de qualidade,
 * não como requisito — este é o botão a girar se a conta começar a ver
 * `BadRequestException` por alimentar rápido demais. */
const ATRASO_ENTRE_BLOCOS_MS = 0;

export const IDIOMA_TRANSCRIBE = 'pt-BR';

/** Voz institucional do Polly (ver cabeçalho para o porquê de Camila e não Thiago). */
export const VOZ_POLLY_PADRAO = 'Camila';

/** Formato do áudio de volta: MP3 é o menor dos formatos com compressão que o Polly
 * entrega e toca em todo navegador sem transcodificar. */
const FORMATO_AUDIO_POLLY = 'mp3';
const MIME_AUDIO_POLLY = 'audio/mpeg';

/**
 * Regiões em que o engine `neural` do Polly existe, copiadas da lista oficial
 * (https://docs.aws.amazon.com/polly/latest/dg/neural-voices.html, conferida em
 * dezembro/2026). `sa-east-1` NÃO está aqui — é esse o fato que obriga o fallback
 * para `standard` descrito no cabeçalho. Se a AWS liberar São Paulo, basta acrescentar
 * a região nesta lista.
 */
export const REGIOES_POLLY_NEURAL: readonly string[] = [
  'us-east-1', 'us-west-2', 'af-south-1',
  'ap-northeast-1', 'ap-northeast-2', 'ap-northeast-3', 'ap-south-1',
  'ap-southeast-1', 'ap-southeast-2', 'ap-southeast-5', 'ap-southeast-7',
  'ca-central-1', 'eu-central-1', 'eu-central-2',
  'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-south-2',
  'us-gov-west-1',
];

// ---------------------------------------------------------------------------
// Contrato do turno
// ---------------------------------------------------------------------------

/** As 5 etapas da régua do painel (DEC-0100 item 1), na ordem. `tocar` acontece no
 * navegador — o servidor só a declara para a régua existir inteira dos dois lados. */
export type EtapaTurno = 'captar' | 'transcrever' | 'pensar' | 'sintetizar' | 'tocar';

/** Uma palavra falada, já no relógio do áudio do Polly. `inicio`/`fim` são índices de
 * CARACTERE no texto da resposta (o Polly entrega byte; a conversão é feita aqui). */
export interface MarcaFala {
  tempoMs: number;
  inicio: number;
  fim: number;
  valor: string;
}

export interface TurnoVozRequisicao {
  /** PCM 16-bit little-endian, mono, na taxa declarada. */
  audio: Uint8Array;
  taxaAmostragem: number;
  conversaId: string;
  carteira: CarteiraRequisicao | null;
}

export interface VozUsada {
  id: string;
  engine: Engine;
  regiao: string;
}

/**
 * O turno é emitido como SEQUÊNCIA de eventos, não como um objeto no fim.
 *
 * Esse é o ponto do protótipo aprovado: V3 (Transcrevendo), V4 (Pensando) e V5
 * (Sintetizando) são estados SEPARADOS com tempo decorrido visível, e a tese de
 * DEC-0100 é "honestidade sobre a latência das quatro chamadas" em vez da ilusão de
 * continuidade. Se o servidor respondesse um JSON só no fim, a tela só poderia FINGIR
 * essas transições com temporizadores — reproduzindo exatamente a ilusão que a decisão
 * recusa. Então cada etapa anuncia o seu começo e o seu fim enquanto acontece, e o
 * cliente troca de estado quando o evento chega, nunca quando um `setTimeout` manda.
 *
 * O transporte disso é uma resposta HTTP comum em `application/x-ndjson` (uma linha
 * JSON por evento) numa rota normal do Next — resposta em pedaços, não socket: nada de
 * WebSocket, nada de servidor customizado.
 */
export type EventoTurnoVoz =
  /** Esta etapa COMEÇOU agora. */
  | { evento: 'etapa'; etapa: EtapaTurno }
  /** O Transcribe fechou o texto do operador (fim de V3). */
  | { evento: 'transcricao'; texto: string }
  /** O Bedrock fechou a resposta (fim de V4): o texto já pode ser lido em tela,
   * ANTES do áudio existir — o ganho que DEC-0100 item 3 manda aproveitar. */
  | { evento: 'resposta'; resposta: string; tipo: TipoRespostaIa; propostaWidget?: PropostaWidgetIa }
  /** O Polly entregou áudio e speech marks (fim de V5). Último evento no caminho feliz. */
  | {
      evento: 'audio';
      /** MP3 em base64 — o cliente vira `blob:` antes de tocar. */
      audioBase64: string;
      audioMime: string;
      /** Estimativa a partir da última speech mark; o `<audio>` do cliente sabe a
       * duração real e sobrescreve esta para a barra de progresso. */
      duracaoEstimadaSegundos: number;
      marcas: MarcaFala[];
      voz: VozUsada;
      /** Milissegundos medidos por etapa — vira a régua com numeral tabular da tela. */
      tempos: Partial<Record<EtapaTurno, number>>;
    }
  /** Falhou. `etapa` nomeia QUAL falhou, pra tela refazer só ela (V8 do protótipo) em
   * vez de jogar o turno fora. Pode vir DEPOIS de `resposta` (Polly caiu mas o texto
   * existe inteiro) — nesse caso não é um turno perdido, é um turno mudo. */
  | { evento: 'erro'; etapa: EtapaTurno; status: number; mensagem: string };

export interface TurnoVozSucesso {
  ok: true;
  transcricao: string;
  resposta: string;
  tipo: TipoRespostaIa;
  propostaWidget?: PropostaWidgetIa;
  audioBase64: string;
  audioMime: string;
  duracaoEstimadaSegundos: number;
  marcas: MarcaFala[];
  voz: VozUsada;
  tempos: Partial<Record<EtapaTurno, number>>;
}

export interface TurnoVozFalha {
  ok: false;
  status: number;
  /** A etapa que falhou — a tela nomeia só ela e refaz só ela (V8 do protótipo). */
  etapa: EtapaTurno;
  motivo: string;
}

export type ResultadoTurnoVoz = TurnoVozSucesso | TurnoVozFalha;

// ---------------------------------------------------------------------------
// Pontos de injeção (teste nunca abre cliente, rede nem credencial de verdade)
// ---------------------------------------------------------------------------

export interface ParametrosTranscricao {
  credenciais: CredenciaisBedrock;
  audio: Uint8Array;
  taxaAmostragem: number;
}

export interface ParametrosSintese {
  credenciais: CredenciaisBedrock;
  texto: string;
  voz: VozUsada;
}

export interface ResultadoSintese {
  audio: Uint8Array;
  /** O engine REALMENTE usado — pode diferir do pedido quando a região recusa neural. */
  engine: Engine;
  /** Cru do Polly: offsets em BYTES. A conversão para caractere é feita no pipeline. */
  marcasBrutas: { time: number; type: string; start: number; end: number; value: string }[];
}

export interface DependenciasTurnoVoz {
  transcrever?: (params: ParametrosTranscricao) => Promise<string>;
  /** Repassado inteiro a `responderComBedrockTexto` — é o MESMO ponto de injeção que
   * `ia-bedrock.test.ts` usa, então o teste de voz inspeciona o `ConverseCommandInput`
   * de verdade (system/messages/toolConfig), não um dublê paralelo. */
  chamarConverse?: ChamarConverse;
  sintetizar?: (params: ParametrosSintese) => Promise<ResultadoSintese>;
  agora?: () => Date;
}

// ---------------------------------------------------------------------------
// Resolução de voz/engine/região
// ---------------------------------------------------------------------------

/**
 * Qual voz do Polly usar. Quem manda é `config.modelo.voz`, editável no painel — mas o
 * campo guardava um MODELO da OpenAI (`gpt-realtime-2.1`) até esta migração, e esse
 * valor continua gravado em `data/ia/config.json` de instalações existentes. Um
 * `VoiceId` do Polly é uma palavra só, em letras (Camila, Vitoria, Thiago, Ricardo);
 * qualquer coisa com ponto, hífen ou espaço é resquício da OpenAI e é ignorada em favor
 * de `POLLY_VOZ_ID` e, por fim, do padrão.
 */
export function resolverVozPolly(
  config: IaConfig,
  ambiente: NodeJS.ProcessEnv = process.env,
  regiaoBase = 'sa-east-1',
): VozUsada {
  const doConfig = config.modelo?.voz?.trim();
  const id = doConfig && /^[A-Za-zÀ-ÿ]+$/.test(doConfig) ? doConfig : ambiente.POLLY_VOZ_ID?.trim() || VOZ_POLLY_PADRAO;

  const regiao = ambiente.POLLY_REGIAO?.trim() || regiaoBase;

  const pedido = ambiente.POLLY_ENGINE?.trim();
  const engine: Engine =
    pedido === 'standard' || pedido === 'neural'
      ? (pedido as Engine)
      : REGIOES_POLLY_NEURAL.includes(regiao)
        ? ('neural' as Engine)
        : ('standard' as Engine);

  return { id, engine, regiao };
}

// ---------------------------------------------------------------------------
// Transcribe
// ---------------------------------------------------------------------------

function* fatiar(audio: Uint8Array, bytesPorBloco: number): Generator<Uint8Array> {
  for (let inicio = 0; inicio < audio.length; inicio += bytesPorBloco) {
    yield audio.subarray(inicio, Math.min(inicio + bytesPorBloco, audio.length));
  }
}

/**
 * Alimenta o `AudioStream` do Transcribe com o buffer do turno, já gravado, em blocos
 * de `DURACAO_BLOCO_MS`. O gerador acaba quando o buffer acaba — e é esse fim que
 * fecha a sessão de streaming e faz o serviço emitir o resultado final (`IsPartial:
 * false`); sem ele a chamada ficaria pendurada esperando mais áudio.
 */
async function* blocosDeAudio(audio: Uint8Array, taxaAmostragem: number): AsyncGenerator<AudioStream> {
  // 2 bytes por amostra (16-bit), 1 canal.
  const bytesPorBloco = Math.max(2, Math.floor((taxaAmostragem * 2 * DURACAO_BLOCO_MS) / 1000));

  for (const bloco of fatiar(audio, bytesPorBloco)) {
    yield { AudioEvent: { AudioChunk: bloco } };
    if (ATRASO_ENTRE_BLOCOS_MS > 0) {
      await new Promise((resolver) => setTimeout(resolver, ATRASO_ENTRE_BLOCOS_MS));
    }
  }
}

async function transcreverComTranscribe(params: ParametrosTranscricao): Promise<string> {
  const cliente = new TranscribeStreamingClient({
    region: params.credenciais.region,
    credentials: { accessKeyId: params.credenciais.accessKeyId, secretAccessKey: params.credenciais.secretAccessKey },
  });

  try {
    const resposta = await cliente.send(
      new StartStreamTranscriptionCommand({
        LanguageCode: IDIOMA_TRANSCRIBE,
        MediaEncoding: 'pcm',
        MediaSampleRateHertz: params.taxaAmostragem,
        AudioStream: blocosDeAudio(params.audio, params.taxaAmostragem),
      }),
    );

    // Só os resultados FINAIS entram no texto do turno: `IsPartial: true` é a mesma
    // frase ainda sendo revisada e entraria duplicada se fosse concatenada.
    const partes: string[] = [];
    for await (const evento of resposta.TranscriptResultStream ?? []) {
      for (const resultado of evento.TranscriptEvent?.Transcript?.Results ?? []) {
        if (resultado.IsPartial) continue;
        const texto = resultado.Alternatives?.[0]?.Transcript?.trim();
        if (texto) partes.push(texto);
      }
    }

    return partes.join(' ').trim();
  } finally {
    cliente.destroy();
  }
}

// ---------------------------------------------------------------------------
// Polly
// ---------------------------------------------------------------------------

function ehErroDeEngine(erro: unknown): boolean {
  const nome = (erro as { name?: string } | null)?.name;
  return nome === 'EngineNotSupportedException' || nome === 'ValidationException';
}

/** O JSON-lines dos speech marks: uma linha por marca, linhas em branco ignoradas. */
function lerMarcasJsonLines(bruto: string): ResultadoSintese['marcasBrutas'] {
  const marcas: ResultadoSintese['marcasBrutas'] = [];
  for (const linha of bruto.split('\n')) {
    if (linha.trim() === '') continue;
    try {
      const marca = JSON.parse(linha) as { time?: number; type?: string; start?: number; end?: number; value?: string };
      if (marca.type !== 'word' || typeof marca.time !== 'number') continue;
      marcas.push({
        time: marca.time,
        type: marca.type,
        start: typeof marca.start === 'number' ? marca.start : 0,
        end: typeof marca.end === 'number' ? marca.end : 0,
        value: typeof marca.value === 'string' ? marca.value : '',
      });
    } catch {
      // Linha truncada no fim do stream: ignorar uma marca degrada a varredura em
      // uma palavra, nunca derruba o turno inteiro.
    }
  }
  return marcas;
}

async function sintetizarComPolly(params: ParametrosSintese): Promise<ResultadoSintese> {
  const cliente = new PollyClient({
    region: params.voz.regiao,
    credentials: { accessKeyId: params.credenciais.accessKeyId, secretAccessKey: params.credenciais.secretAccessKey },
  });

  try {
    const chamar = async (engine: Engine) => {
      const base = { Text: params.texto, VoiceId: params.voz.id as VoiceId, Engine: engine, LanguageCode: IDIOMA_TRANSCRIBE } as const;

      // Duas chamadas de propósito: `SpeechMarkTypes` só é aceito com
      // `OutputFormat: 'json'` (o Polly recusa com `MarksNotSupportedForFormatException`
      // qualquer outro formato), então áudio e marcas nunca saem na mesma resposta.
      const [audio, marcas] = await Promise.all([
        cliente.send(new SynthesizeSpeechCommand({ ...base, OutputFormat: FORMATO_AUDIO_POLLY })),
        cliente.send(new SynthesizeSpeechCommand({ ...base, OutputFormat: 'json', SpeechMarkTypes: ['word'] })),
      ]);

      return {
        audio: (await audio.AudioStream?.transformToByteArray()) ?? new Uint8Array(0),
        engine,
        marcasBrutas: lerMarcasJsonLines((await marcas.AudioStream?.transformToString()) ?? ''),
      };
    };

    try {
      return await chamar(params.voz.engine);
    } catch (erro) {
      // Rede de segurança para o caso da lista de regiões neural (copiada da doc)
      // envelhecer, ou de a voz configurada não existir no engine pedido: tenta
      // standard uma vez antes de declarar a etapa perdida.
      if (params.voz.engine !== ('standard' as Engine) && ehErroDeEngine(erro)) {
        return await chamar('standard' as Engine);
      }
      throw erro;
    }
  } finally {
    cliente.destroy();
  }
}

/**
 * Mapa offset-em-bytes -> offset-em-caracteres do texto sintetizado. Os speech marks
 * do Polly vêm em BYTES ("the offset in bytes (not characters)"); em português isso
 * descola do índice de `String.prototype.slice` logo na primeira palavra acentuada, e
 * a varredura de leitura (`clip-path`) passaria a cortar no lugar errado.
 */
function mapearBytesParaCaracteres(texto: string): Map<number, number> {
  const mapa = new Map<number, number>([[0, 0]]);
  let bytes = 0;
  let caracteres = 0;

  for (const simbolo of texto) {
    bytes += Buffer.byteLength(simbolo, 'utf8');
    caracteres += simbolo.length; // 2 em par substituto (emoji), 1 no resto
    mapa.set(bytes, caracteres);
  }

  return mapa;
}

export function converterMarcas(texto: string, brutas: ResultadoSintese['marcasBrutas']): MarcaFala[] {
  const mapa = mapearBytesParaCaracteres(texto);
  const limites = Array.from(mapa.keys()).sort((a, b) => a - b);

  /** Offset que não cai num limite de caractere (marca truncada) vira o limite
   * imediatamente anterior — a varredura atrasa frações de palavra, nunca quebra. */
  const paraCaractere = (offsetBytes: number): number => {
    const exato = mapa.get(offsetBytes);
    if (exato !== undefined) return exato;

    let anterior = 0;
    for (const limite of limites) {
      if (limite > offsetBytes) break;
      anterior = limite;
    }
    return mapa.get(anterior) ?? 0;
  };

  return brutas.map((marca) => ({
    tempoMs: marca.time,
    inicio: paraCaractere(marca.start),
    fim: paraCaractere(marca.end),
    valor: marca.value,
  }));
}

// ---------------------------------------------------------------------------
// O turno
// ---------------------------------------------------------------------------

const PERGUNTA_LOG_SEM_TRANSCRICAO = '(turno de voz sem transcrição)';

function duracaoDoAudio(bytes: number, taxaAmostragem: number): number {
  return bytes / (taxaAmostragem * 2);
}

/** Duração estimada da fala: o instante da última palavra mais uma cauda fixa para a
 * própria palavra ser dita. Só serve até o `<audio>` do cliente reportar a real. */
function estimarDuracao(marcas: MarcaFala[]): number {
  const ultima = marcas[marcas.length - 1];
  if (!ultima) return 0;
  return ultima.tempoMs / 1000 + 0.6;
}

/**
 * O turno, etapa por etapa. Cada `yield` é um evento que a tela consome na hora — ver
 * `EventoTurnoVoz` pro porquê de não ser um objeto só no fim.
 *
 * Nunca lança: toda falha vira um evento `erro` com a etapa nomeada, do mesmo jeito que
 * `processarPergunta` nunca deixa o modo texto cair em 500.
 */
export async function* executarTurnoVoz(
  requisicao: TurnoVozRequisicao,
  deps: DependenciasTurnoVoz = {},
): AsyncGenerator<EventoTurnoVoz> {
  const agora = deps.agora ?? (() => new Date());
  const quando = agora().toISOString();
  const transcrever = deps.transcrever ?? transcreverComTranscribe;
  const sintetizar = deps.sintetizar ?? sintetizarComPolly;

  const tempos: Partial<Record<EtapaTurno, number>> = {};
  const cronometrar = async <T>(etapa: EtapaTurno, tarefa: () => Promise<T>): Promise<T> => {
    const inicio = Date.now();
    try {
      return await tarefa();
    } finally {
      tempos[etapa] = Date.now() - inicio;
    }
  };

  const registrar = (pergunta: string, resposta: string, tipo: TipoRespostaIa, minutos?: number) =>
    registrarLog({
      conversaId: requisicao.conversaId,
      modo: 'voz',
      pergunta,
      resposta,
      tipo,
      quando,
      ...(minutos !== undefined ? { metadados: { minutosConcedidos: minutos } } : {}),
    });

  // --- etapa 0: o áudio que chegou é utilizável? -----------------------------
  const segundosGravados = duracaoDoAudio(requisicao.audio.byteLength, requisicao.taxaAmostragem);
  tempos.captar = Math.round(segundosGravados * 1000);

  if (requisicao.taxaAmostragem < TAXA_MINIMA || requisicao.taxaAmostragem > TAXA_MAXIMA) {
    yield {
      evento: 'erro',
      etapa: 'captar',
      status: 400,
      mensagem: `O microfone entregou áudio a ${requisicao.taxaAmostragem} Hz, fora da faixa que o reconhecimento de fala aceita (${TAXA_MINIMA}–${TAXA_MAXIMA} Hz).`,
    };
    return;
  }
  if (requisicao.audio.byteLength === 0) {
    yield { evento: 'erro', etapa: 'captar', status: 400, mensagem: 'Não chegou áudio nenhum neste turno.' };
    return;
  }
  if (segundosGravados > LIMITE_TURNO_SEGUNDOS + 1) {
    yield {
      evento: 'erro',
      etapa: 'captar',
      status: 400,
      mensagem: `O turno passou do limite de ${LIMITE_TURNO_SEGUNDOS} segundos. Fale de novo, mais curto.`,
    };
    return;
  }

  // --- portões de produto (kill switch, credencial, limite do dia) -----------
  const config = await lerConfig();
  const credenciais = lerCredenciaisBedrock();

  if (!config.ligado || !credenciais) {
    const mensagem = !credenciais
      ? 'A assistente de voz ainda não foi configurada neste servidor (sem credencial AWS).'
      : 'A assistente de voz está desligada no momento.';
    await registrar(PERGUNTA_LOG_SEM_TRANSCRICAO, mensagem, 'indisponivel');
    yield { evento: 'erro', etapa: 'transcrever', status: 503, mensagem };
    return;
  }

  const minutosUsados = await usoVozMinutosHoje(agora());
  if (minutosUsados >= config.limiteVozMinutosPorDia) {
    // 429 é o código que a tela lê como V10 (Limite do dia), não como erro de etapa:
    // nada quebrou, a cota acabou. Agora é cota MEDIDA segundo a segundo (ver abaixo),
    // não mais reservada em bloco de 10 min por token emitido.
    const mensagem = `Limite de voz do dia atingido: ${config.limiteVozMinutosPorDia} de ${config.limiteVozMinutosPorDia} minutos. O modo texto continua liberado.`;
    await registrar(PERGUNTA_LOG_SEM_TRANSCRICAO, mensagem, 'indisponivel');
    yield { evento: 'erro', etapa: 'transcrever', status: 429, mensagem };
    return;
  }

  const voz = resolverVozPolly(config, process.env, credenciais.region);

  // --- etapa 1: Transcribe ---------------------------------------------------
  yield { evento: 'etapa', etapa: 'transcrever' };

  let transcricao: string;
  try {
    transcricao = await cronometrar('transcrever', () =>
      transcrever({ credenciais, audio: requisicao.audio, taxaAmostragem: requisicao.taxaAmostragem }),
    );
  } catch {
    const mensagem = 'A transcrição falhou. O áudio não chegou ao modelo.';
    await registrar(PERGUNTA_LOG_SEM_TRANSCRICAO, mensagem, 'indisponivel');
    yield { evento: 'erro', etapa: 'transcrever', status: 502, mensagem };
    return;
  }

  if (!transcricao) {
    const mensagem = 'Não entendi nada no que foi gravado. Tente falar mais perto do microfone.';
    await registrar(PERGUNTA_LOG_SEM_TRANSCRICAO, mensagem, 'indisponivel');
    yield { evento: 'erro', etapa: 'transcrever', status: 422, mensagem };
    return;
  }

  yield { evento: 'transcricao', texto: transcricao };

  // --- sem carteira: responde e NÃO gasta Bedrock nem Polly ------------------
  if (!requisicao.carteira) {
    await registrar(transcricao, TEXTO_SEM_DADO_CARREGADO, 'sem_dado_carregado');
    yield { evento: 'resposta', resposta: TEXTO_SEM_DADO_CARREGADO, tipo: 'sem_dado_carregado' };
    yield {
      evento: 'audio',
      audioBase64: '',
      audioMime: MIME_AUDIO_POLLY,
      duracaoEstimadaSegundos: 0,
      marcas: [],
      voz,
      tempos,
    };
    return;
  }

  // --- etapa 2: Bedrock (mesmo cliente e mesmas ferramentas do texto) --------
  yield { evento: 'etapa', etapa: 'pensar' };

  let resposta: string;
  let propostaWidget: PropostaWidgetIa | undefined;
  try {
    const saida = await cronometrar('pensar', () =>
      responderComBedrockTexto({
        credenciais,
        config,
        mensagem: transcricao,
        carteira: requisicao.carteira!,
        ...(deps.chamarConverse ? { chamarConverse: deps.chamarConverse } : {}),
      }),
    );
    resposta = saida.resposta;
    propostaWidget = saida.propostaWidget;
  } catch {
    const mensagem = 'Não consegui falar com os servidores de IA agora. Tente novamente em instantes.';
    await registrar(transcricao, mensagem, 'indisponivel');
    yield { evento: 'erro', etapa: 'pensar', status: 502, mensagem };
    return;
  }

  const tipo: TipoRespostaIa = resposta.trim() === TEXTO_FORA_DE_ESCOPO ? 'fora_de_escopo' : 'resposta';

  // O texto sai ANTES do áudio existir: é esse evento que acende V5 na tela, com a
  // resposta já legível enquanto o Polly ainda trabalha (DEC-0100 item 3).
  yield { evento: 'resposta', resposta, tipo, ...(propostaWidget ? { propostaWidget } : {}) };

  // --- etapa 3: Polly --------------------------------------------------------
  yield { evento: 'etapa', etapa: 'sintetizar' };

  let sintese: ResultadoSintese;
  try {
    sintese = await cronometrar('sintetizar', () => sintetizar({ credenciais, texto: resposta, voz }));
  } catch {
    // A resposta EXISTE inteira — perder o áudio não pode apagar o texto. O erro
    // nomeia só a etapa `sintetizar`, e a tela fica no texto, sem reprodução.
    const mensagem = 'A resposta saiu, mas o áudio não. Leia a resposta na tela.';
    await registrar(transcricao, `${resposta}\n[${mensagem}]`, tipo, segundosGravados / 60);
    yield { evento: 'erro', etapa: 'sintetizar', status: 502, mensagem };
    return;
  }

  const marcas = converterMarcas(resposta, sintese.marcasBrutas);
  const duracaoEstimadaSegundos = estimarDuracao(marcas);

  // Limite medido de verdade (DEC-0100, V10): segundos gravados pelo operador MAIS
  // segundos sintetizados pela IA — não mais uma reserva fixa de 10 min por token
  // emitido, que era o que a Realtime API obrigava a fazer por a conversa inteira
  // acontecer fora do alcance deste servidor.
  await registrar(transcricao, resposta, tipo, (segundosGravados + duracaoEstimadaSegundos) / 60);

  yield {
    evento: 'audio',
    audioBase64: Buffer.from(sintese.audio).toString('base64'),
    audioMime: MIME_AUDIO_POLLY,
    duracaoEstimadaSegundos,
    marcas,
    voz: { ...voz, engine: sintese.engine },
    tempos,
  };
}

/**
 * Mesma execução de `executarTurnoVoz`, recolhida num resultado só. Existe para quem
 * não quer o fluxo de eventos: o teste que afere o turno inteiro, e qualquer consumidor
 * futuro que prefira uma chamada simples. A rota HTTP usa o gerador, não isto.
 */
export async function processarTurnoVoz(requisicao: TurnoVozRequisicao, deps: DependenciasTurnoVoz = {}): Promise<ResultadoTurnoVoz> {
  let transcricao = '';
  let resposta = '';
  let tipo: TipoRespostaIa = 'resposta';
  let propostaWidget: PropostaWidgetIa | undefined;
  let final: Extract<EventoTurnoVoz, { evento: 'audio' }> | null = null;

  for await (const evento of executarTurnoVoz(requisicao, deps)) {
    if (evento.evento === 'transcricao') transcricao = evento.texto;
    else if (evento.evento === 'resposta') {
      resposta = evento.resposta;
      tipo = evento.tipo;
      propostaWidget = evento.propostaWidget;
    } else if (evento.evento === 'audio') final = evento;
    else if (evento.evento === 'erro') {
      // Erro DEPOIS da resposta (só o Polly caiu) não é turno perdido: o texto vale.
      if (resposta) {
        return {
          ok: true,
          transcricao,
          resposta,
          tipo,
          ...(propostaWidget ? { propostaWidget } : {}),
          audioBase64: '',
          audioMime: MIME_AUDIO_POLLY,
          duracaoEstimadaSegundos: 0,
          marcas: [],
          voz: { id: VOZ_POLLY_PADRAO, engine: 'standard' as Engine, regiao: '' },
          tempos: {},
        };
      }
      return { ok: false, status: evento.status, etapa: evento.etapa, motivo: evento.mensagem };
    }
  }

  if (!final) {
    return { ok: false, status: 500, etapa: 'sintetizar', motivo: 'O turno terminou sem resultado.' };
  }

  return {
    ok: true,
    transcricao,
    resposta,
    tipo,
    ...(propostaWidget ? { propostaWidget } : {}),
    audioBase64: final.audioBase64,
    audioMime: final.audioMime,
    duracaoEstimadaSegundos: final.duracaoEstimadaSegundos,
    marcas: final.marcas,
    voz: final.voz,
    tempos: final.tempos,
  };
}
