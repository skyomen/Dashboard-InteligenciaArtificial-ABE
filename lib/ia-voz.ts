'use client';

/**
 * Cliente do modo VOZ — TURNO A TURNO (DEC-0100). Substitui inteiramente o cliente
 * WebRTC da Realtime API da OpenAI que morava aqui: não há mais `RTCPeerConnection`,
 * data channel `oai-events`, troca de SDP nem sessão aberta por tempo indeterminado.
 *
 * O que existe agora, por turno:
 *   1. microfone local (`getUserMedia`) -> AudioWorklet (`/ia-voz-captura.worklet.js`)
 *      que devolve PCM 16-bit LE e o RMS de cada bloco;
 *   2. o RMS alimenta DUAS coisas: o `--amp` do caret-medidor/orb (agora o microfone
 *      do OPERADOR, corrigindo o defeito antigo de medir o áudio remoto justamente
 *      enquanto quem falava era o operador) e a detecção de silêncio que fecha o turno
 *      sozinho;
 *   3. o buffer do turno sobe em `multipart/form-data` para `POST /api/ia/voz/turno`;
 *   4. a resposta é NDJSON em pedaços — uma linha por etapa concluída — e é ela que
 *      move a máquina de estados V3 -> V4 -> V5, com tempo medido de verdade;
 *   5. o MP3 do Polly chega em base64, vira `blob:` e toca; as speech marks dizem,
 *      palavra por palavra, até onde a varredura de leitura já chegou.
 *
 * MÁQUINA DE ESTADOS (os 11 estados do protótipo aprovado):
 *   V0  Pronta           V1  Preparando o microfone   V2  Gravando você
 *   V3  Transcrevendo    V4  Pensando                 V5  Sintetizando
 *   V6  Falando          V7  Parado                   V8  Erro por etapa
 *   V9  Sem rede         V10 Limite do dia
 *
 * REGRAS DE INTERAÇÃO FECHADAS PELO USUÁRIO (DEC-0100 item 2), implementadas aqui:
 *   - gravação HÍBRIDA: `falar()` começa, o silêncio de 1,2 s fecha sozinho, e
 *     `pararEEnviar()` existe sempre como saída manual;
 *   - pós-resposta volta a V0 e ESPERA. O microfone nunca reabre sozinho entre turnos;
 *   - `falar()` durante V6 para o áudio E abre gravação na mesma ação — é o substituto
 *     mais próximo do barge-in que a Realtime API dava de graça.
 */

import type { CarteiraContextoIA, PropostaWidgetIA, TipoRespostaIA } from '@/lib/ia-tipos';

// ---------------------------------------------------------------------------
// Constantes do turno
// ---------------------------------------------------------------------------

/** Teto de UM turno de fala (DEC-0100 item 3). Cópia consciente da constante de mesmo
 * nome em `lib/server/ia-voz.ts`: o servidor recusa o que passar disso, e o cliente
 * precisa do número para o relógio regressivo da tela — importar o módulo server-only
 * puxaria `fs`/SDK da AWS para dentro do bundle do navegador. Quando virar campo de
 * config, as duas viram leitura de `config.limiteTurnoSegundos`. */
export const LIMITE_TURNO_SEGUNDOS = 60;

/** Taxa pedida ao `AudioContext`. A AWS recomenda 16 kHz como o melhor compromisso
 * entre qualidade e volume; se o navegador recusar, vale a taxa que ele devolver e é
 * ela que viaja para o Transcribe. */
const TAXA_ALVO_HZ = 16_000;

/** Silêncio que fecha o turno sozinho. É o número que o protótipo mostra em tela
 * ("Paro sozinho depois de 1,2 s de silêncio") — mudar aqui obriga a mudar lá. */
const SILENCIO_PARA_FECHAR_MS = 1_200;

/** Só arma a parada automática depois de ter ouvido fala de verdade: sem isto, o
 * silêncio do primeiro segundo (antes de a pessoa começar) fecharia o turno vazio. */
const FALA_MINIMA_MS = 400;

/** RMS abaixo disto conta como silêncio. Calibrado para sala de escritório — a cena de
 * uso declarada no PROJECT-DESIGN (mesa, escritório interno, colegas por perto). */
const LIMIAR_SILENCIO_RMS = 0.015;

/** RMS que já satura o medidor em 1. Mantém o caret e o orb reagindo em fala normal
 * sem precisar gritar. */
const RMS_CHEIO = 0.25;

/** Teto de 30fps do contrato de movimento (PROJECT-DESIGN.md §Movimento, regra da
 * constelação de fala: "atualizada no máximo a 30fps"). Vale para o `--amp` tanto na
 * gravação quanto na reprodução. */
const INTERVALO_MINIMO_AMPLITUDE_MS = 1000 / 30;

const CAMINHO_WORKLET = '/ia-voz-captura.worklet.js';
const ROTA_TURNO = '/api/ia/voz/turno';

// ---------------------------------------------------------------------------
// Contrato de estado
// ---------------------------------------------------------------------------

export type EstadoVoz = 'V0' | 'V1' | 'V2' | 'V3' | 'V4' | 'V5' | 'V6' | 'V7' | 'V8' | 'V9' | 'V10';

/** As 5 etapas da régua, na ordem em que aparecem no rodapé do painel. */
export const ETAPAS_TURNO = ['captar', 'transcrever', 'pensar', 'sintetizar', 'tocar'] as const;
export type EtapaTurno = (typeof ETAPAS_TURNO)[number];

export type SituacaoEtapa = 'espera' | 'ativo' | 'feito' | 'falhou' | 'pulado';

export interface EtapaRegua {
  etapa: EtapaTurno;
  situacao: SituacaoEtapa;
  /** Milissegundos medidos; `null` enquanto não terminou. */
  ms: number | null;
}

export interface MarcaFala {
  tempoMs: number;
  inicio: number;
  fim: number;
  valor: string;
}

/** Tudo que a tela precisa para desenhar um estado. Muda POUCAS vezes por turno — é
 * seguro virar `useState` no React. O que muda a 30fps (amplitude, varredura) sai por
 * callback separado e nunca por aqui. */
export interface EstadoTurnoVoz {
  /** Contador monotônico, incrementado a cada `falar()`. Serve para quem consome
   * distinguir DOIS turnos de um turno só — o painel usa isso para não arquivar o
   * mesmo turno duas vezes no histórico. Comparar o conteúdo não serviria: a mesma
   * pergunta feita de novo dá a mesma resposta, e aí o segundo turno sumiria. */
  turnoId: number;
  estado: EstadoVoz;
  /** Transcrição já consolidada do operador. */
  transcricaoFinal: string;
  /** Pedaço ainda em revisão — a tela pinta em cinza (V2/V3). */
  transcricaoParcial: string;
  resposta: string;
  tipoResposta: TipoRespostaIA | null;
  propostaWidget?: PropostaWidgetIA;
  etapas: EtapaRegua[];
  /** Soma dos milissegundos já fechados — o "x,y s até aqui" da régua. */
  totalMs: number;
  erro: { etapa: EtapaTurno; mensagem: string } | null;
  /** Segundos que faltam para o limite do turno (só vale em V2). */
  segundosRestantes: number;
  /** Duração do áudio da resposta, em segundos — real depois que o `<audio>` carrega. */
  duracaoFalaSegundos: number;
  /** Qual voz/engine/região o servidor usou de fato neste turno. */
  voz: { id: string; engine: string; regiao: string } | null;
  /** Há gravação guardada que pode ser reenviada sem falar de novo (V8/V9). */
  podeReenviar: boolean;
}

export interface EventosTurnoVoz {
  /** Baixa frequência: estado, régua, textos. Vira `useState` no painel. */
  aoAtualizar: (estado: EstadoTurnoVoz) => void;
  /** ≤30fps, 0..1 — do MICROFONE em V2/V3, do áudio do Polly em V6. Vai para `--amp`
   * em CSS e para o `amplitudeRef` do orb WebGL; nunca para `useState`. */
  aoAmplitude?: (amplitude: number) => void;
  /** Relógio da varredura de leitura (V6). `fracao` 0..1 é quanto da frase já foi dita
   * — por speech mark quando elas existem, por tempo quando não. */
  aoProgressoFala?: (progresso: { segundos: number; duracao: number; fracao: number }) => void;
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

function reguaVazia(): EtapaRegua[] {
  return ETAPAS_TURNO.map((etapa) => ({ etapa, situacao: 'espera' as SituacaoEtapa, ms: null }));
}

function estadoInicial(turnoId = 0): EstadoTurnoVoz {
  return {
    turnoId,
    estado: 'V0',
    transcricaoFinal: '',
    transcricaoParcial: '',
    resposta: '',
    tipoResposta: null,
    etapas: reguaVazia(),
    totalMs: 0,
    erro: null,
    segundosRestantes: LIMITE_TURNO_SEGUNDOS,
    duracaoFalaSegundos: 0,
    voz: null,
    podeReenviar: false,
  };
}

function base64ParaBytes(base64: string): Uint8Array {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

/** Até que caractere da frase o áudio já chegou, pela speech mark mais recente. */
function caractereLido(marcas: MarcaFala[], segundos: number): number | null {
  if (marcas.length === 0) return null;
  const ms = segundos * 1000;
  let fim = 0;
  for (const marca of marcas) {
    if (marca.tempoMs > ms) break;
    fim = marca.fim;
  }
  return fim;
}

// ---------------------------------------------------------------------------
// O turno
// ---------------------------------------------------------------------------

/**
 * Uma instância por painel aberto. `encerrar()` libera microfone, AudioContext, áudio
 * em reprodução e qualquer requisição em voo — e é chamado tanto no fechamento do
 * painel quanto no desmonte do componente.
 */
export class TurnoVozIA {
  private estado: EstadoTurnoVoz = estadoInicial();
  /** Quantos turnos este painel já abriu. Vive fora do estado porque `cancelar()`
   * zera o estado mas NÃO pode zerar a contagem — um turno cancelado continua
   * sendo um turno que já aconteceu. */
  private contadorTurno = 0;

  // --- captura ---
  private stream: MediaStream | null = null;
  private contexto: AudioContext | null = null;
  private no: AudioNode | null = null;
  private origem: MediaStreamAudioSourceNode | null = null;
  private blocos: Uint8Array[] = [];
  private bytesGravados = 0;
  private taxaReal = TAXA_ALVO_HZ;
  private gravando = false;
  private inicioGravacao = 0;
  private falouPorMs = 0;
  private silencioDesde = 0;
  private relogioTurno: ReturnType<typeof setInterval> | null = null;
  private ultimoEnvioAmplitude = 0;

  // --- envio ---
  private aborto: AbortController | null = null;
  /** Guardada para "Reenviar a gravação" (V8/V9): o operador não fala de novo à toa. */
  private gravacaoGuardada: { audio: Blob; taxa: number } | null = null;

  // --- reprodução ---
  private audio: HTMLAudioElement | null = null;
  private urlAudio: string | null = null;
  private marcas: MarcaFala[] = [];
  private quadroFala: number | null = null;
  private contextoFala: AudioContext | null = null;
  private analisadorFala: AnalyserNode | null = null;

  private carteira: CarteiraContextoIA | null = null;
  private conversaId = '';
  private encerrado = false;

  constructor(private readonly eventos: EventosTurnoVoz) {}

  // -------------------------------------------------------------------------
  // Leitura e emissão de estado
  // -------------------------------------------------------------------------

  instantaneo(): EstadoTurnoVoz {
    return this.estado;
  }

  private emitir(mudanca: Partial<EstadoTurnoVoz>) {
    if (this.encerrado) return;
    this.estado = { ...this.estado, ...mudanca };
    this.eventos.aoAtualizar(this.estado);
  }

  private irPara(estado: EstadoVoz, mudanca: Partial<EstadoTurnoVoz> = {}) {
    this.emitir({ estado, ...mudanca });
  }

  /** Marca uma etapa como em andamento e fecha as anteriores. */
  private etapaAtiva(etapa: EtapaTurno, msDaAnterior?: number) {
    const indiceAtual = ETAPAS_TURNO.indexOf(etapa);
    const etapas = this.estado.etapas.map((linha, indice) => {
      if (indice < indiceAtual) {
        const ms = linha.etapa === ETAPAS_TURNO[indiceAtual - 1] && msDaAnterior !== undefined ? msDaAnterior : linha.ms;
        return { ...linha, situacao: 'feito' as SituacaoEtapa, ms: ms ?? linha.ms };
      }
      if (indice === indiceAtual) return { ...linha, situacao: 'ativo' as SituacaoEtapa };
      return { ...linha, situacao: 'espera' as SituacaoEtapa };
    });
    this.emitir({ etapas, totalMs: etapas.reduce((soma, linha) => soma + (linha.situacao === 'feito' ? (linha.ms ?? 0) : 0), 0) });
  }

  /** Fecha todas as etapas com os tempos medidos pelo servidor. */
  private fecharRegua(tempos: Partial<Record<EtapaTurno, number>>, ate: EtapaTurno) {
    const indiceAte = ETAPAS_TURNO.indexOf(ate);
    const etapas = this.estado.etapas.map((linha, indice) => ({
      ...linha,
      situacao: indice <= indiceAte ? ('feito' as SituacaoEtapa) : indice === indiceAte + 1 ? ('ativo' as SituacaoEtapa) : ('espera' as SituacaoEtapa),
      ms: tempos[linha.etapa] ?? linha.ms,
    }));
    this.emitir({ etapas, totalMs: etapas.reduce((soma, linha) => soma + (linha.situacao === 'feito' ? (linha.ms ?? 0) : 0), 0) });
  }

  private marcarFalha(etapa: EtapaTurno) {
    const indiceFalha = ETAPAS_TURNO.indexOf(etapa);
    const etapas = this.estado.etapas.map((linha, indice) => ({
      ...linha,
      situacao:
        indice === indiceFalha
          ? ('falhou' as SituacaoEtapa)
          : indice > indiceFalha
            ? ('pulado' as SituacaoEtapa)
            : ('feito' as SituacaoEtapa),
    }));
    this.emitir({ etapas });
  }

  private amplitude(valor: number) {
    const agora = performance.now();
    if (agora - this.ultimoEnvioAmplitude < INTERVALO_MINIMO_AMPLITUDE_MS) return;
    this.ultimoEnvioAmplitude = agora;
    this.eventos.aoAmplitude?.(Math.max(0, Math.min(1, valor)));
  }

  // -------------------------------------------------------------------------
  // Contexto do turno (quem pergunta, sobre qual carteira)
  // -------------------------------------------------------------------------

  definirContexto(carteira: CarteiraContextoIA | null, conversaId: string) {
    this.carteira = carteira;
    this.conversaId = conversaId;
  }

  // -------------------------------------------------------------------------
  // V0 -> V1 -> V2: abrir o microfone e gravar
  // -------------------------------------------------------------------------

  /**
   * O gesto único do painel. De V0/V7/V8/V9 abre gravação; de V6 (IA falando) PARA o
   * áudio e abre gravação na mesma ação — a decisão de DEC-0100 item 2, substituta do
   * barge-in. Nunca é chamado sozinho pelo sistema: só por toque do operador.
   */
  async falar(): Promise<void> {
    if (this.gravando) return;
    this.pararAudio({ silencioso: true });

    this.contadorTurno += 1;
    this.irPara('V1', {
      turnoId: this.contadorTurno,
      transcricaoFinal: '',
      transcricaoParcial: '',
      resposta: '',
      tipoResposta: null,
      propostaWidget: undefined,
      erro: null,
      etapas: reguaVazia(),
      totalMs: 0,
      segundosRestantes: LIMITE_TURNO_SEGUNDOS,
      duracaoFalaSegundos: 0,
      podeReenviar: false,
    });

    try {
      await this.abrirCaptura();
    } catch (erro) {
      const semPermissao =
        erro instanceof DOMException && (erro.name === 'NotAllowedError' || erro.name === 'SecurityError');
      this.falharEtapa(
        'captar',
        semPermissao
          ? 'Permita o acesso ao microfone para este site e toque em Falar de novo.'
          : 'Não foi possível abrir o microfone agora.',
      );
      return;
    }

    this.blocos = [];
    this.bytesGravados = 0;
    this.falouPorMs = 0;
    this.silencioDesde = 0;
    this.gravando = true;
    this.inicioGravacao = performance.now();

    this.etapaAtiva('captar');
    this.irPara('V2');

    this.relogioTurno = setInterval(() => {
      const decorrido = (performance.now() - this.inicioGravacao) / 1000;
      const restante = Math.max(0, Math.ceil(LIMITE_TURNO_SEGUNDOS - decorrido));
      if (restante !== this.estado.segundosRestantes) this.emitir({ segundosRestantes: restante });
      if (decorrido >= LIMITE_TURNO_SEGUNDOS) void this.pararEEnviar();
    }, 250);
  }

  /**
   * Captura em PCM cru. O AudioWorklet é o caminho normal (thread de áudio, sem
   * disputar com o React); `ScriptProcessorNode` é a rede de segurança para navegador
   * sem `audioWorklet` ou com o módulo barrado — descontinuado, mas é a única
   * alternativa que entrega amostra a amostra, e um turno dura segundos.
   */
  private async abrirCaptura(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });

    const Contexto = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Contexto) throw new Error('AudioContext indisponível neste navegador.');

    // Pedir a taxa aqui deixa a reamostragem com o navegador, que faz isso melhor (e
    // em C++) do que uma interpolação linear em JavaScript faria.
    let contexto: AudioContext;
    try {
      contexto = new Contexto({ sampleRate: TAXA_ALVO_HZ });
    } catch {
      contexto = new Contexto();
    }
    this.contexto = contexto;
    this.taxaReal = contexto.sampleRate;

    const origem = contexto.createMediaStreamSource(this.stream);
    this.origem = origem;

    const receber = (amostras: Int16Array, rms: number) => this.aoReceberBloco(amostras, rms);

    let usouWorklet = false;
    if (contexto.audioWorklet) {
      try {
        await contexto.audioWorklet.addModule(CAMINHO_WORKLET);
        const no = new AudioWorkletNode(contexto, 'captura-voz', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 });
        no.port.onmessage = (evento: MessageEvent<{ amostras: ArrayBuffer; rms: number }>) => {
          receber(new Int16Array(evento.data.amostras), evento.data.rms);
        };
        origem.connect(no);
        this.no = no;
        usouWorklet = true;
      } catch {
        usouWorklet = false;
      }
    }

    if (!usouWorklet) {
      const no = contexto.createScriptProcessor(2048, 1, 1);
      no.onaudioprocess = (evento) => {
        const canal = evento.inputBuffer.getChannelData(0);
        const amostras = new Int16Array(canal.length);
        let soma = 0;
        for (let i = 0; i < canal.length; i += 1) {
          const v = Math.max(-1, Math.min(1, canal[i]!));
          soma += v * v;
          amostras[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
        }
        receber(amostras, Math.sqrt(soma / canal.length));
      };
      origem.connect(no);
      // `ScriptProcessorNode` só dispara se estiver ligado a um destino. O ganho zero
      // evita devolver o microfone pelos alto-falantes (microfonia na mesa do operador).
      const mudo = contexto.createGain();
      mudo.gain.value = 0;
      no.connect(mudo);
      mudo.connect(contexto.destination);
      this.no = no;
    }

    if (contexto.state === 'suspended') await contexto.resume();
  }

  private aoReceberBloco(amostras: Int16Array, rms: number) {
    if (!this.gravando) return;

    this.blocos.push(new Uint8Array(amostras.buffer.slice(0)));
    this.bytesGravados += amostras.byteLength;
    this.amplitude(rms / RMS_CHEIO);

    const duracaoBlocoMs = (amostras.length / this.taxaReal) * 1000;
    if (rms >= LIMIAR_SILENCIO_RMS) {
      this.falouPorMs += duracaoBlocoMs;
      this.silencioDesde = 0;
      return;
    }

    // Parada automática: só arma depois de ter ouvido fala de verdade, para o silêncio
    // inicial (a pessoa ainda levando a mão ao teclado) não fechar um turno vazio.
    if (this.falouPorMs < FALA_MINIMA_MS) return;
    if (this.silencioDesde === 0) this.silencioDesde = performance.now();
    else if (performance.now() - this.silencioDesde >= SILENCIO_PARA_FECHAR_MS) void this.pararEEnviar();
  }

  // -------------------------------------------------------------------------
  // V2 -> V3...: fechar a gravação e mandar o turno
  // -------------------------------------------------------------------------

  /** O botão "Parar e enviar", sempre visível em V2 — e o mesmo caminho que a parada
   * automática por silêncio usa. */
  async pararEEnviar(): Promise<void> {
    if (!this.gravando) return;
    this.gravando = false;
    if (this.relogioTurno) clearInterval(this.relogioTurno);
    this.relogioTurno = null;

    const duracaoSegundos = this.bytesGravados / (this.taxaReal * 2);
    const audio = new Blob(this.blocos as BlobPart[], { type: 'application/octet-stream' });
    const taxa = this.taxaReal;
    this.fecharCaptura();
    this.amplitude(0);

    if (duracaoSegundos < 0.3) {
      this.falharEtapa('captar', 'Não deu tempo de gravar nada. Toque em Falar e diga a pergunta inteira.');
      return;
    }

    this.gravacaoGuardada = { audio, taxa };
    await this.enviarTurno();
  }

  /** "Reenviar a gravação" de V8/V9: refaz só o envio, sem pedir para falar de novo. */
  async reenviar(): Promise<void> {
    if (!this.gravacaoGuardada) return;
    this.emitir({ erro: null, etapas: reguaVazia(), totalMs: 0, resposta: '', tipoResposta: null });
    await this.enviarTurno();
  }

  private async enviarTurno(): Promise<void> {
    const guardada = this.gravacaoGuardada;
    if (!guardada) return;

    this.irPara('V3', { podeReenviar: true });
    this.etapaAtiva('transcrever', Math.round((guardada.audio.size / (guardada.taxa * 2)) * 1000));

    const formulario = new FormData();
    formulario.append('audio', guardada.audio, 'turno.pcm');
    formulario.append(
      'dados',
      JSON.stringify({ taxaAmostragem: guardada.taxa, conversaId: this.conversaId, carteira: this.carteira }),
    );

    this.aborto?.abort();
    const aborto = new AbortController();
    this.aborto = aborto;

    let resposta: Response;
    try {
      resposta = await fetch(ROTA_TURNO, { method: 'POST', body: formulario, signal: aborto.signal });
    } catch (erro) {
      if (aborto.signal.aborted) return;
      // Falha de `fetch` é o navegador não ter conseguido SAIR daqui: é V9 (sem rede),
      // não falha de etapa. A gravação fica guardada para reenviar.
      this.semRede(erro);
      return;
    }

    if (!resposta.ok || !resposta.body) {
      // Só requisição malformada responde não-2xx nesta rota (ver o cabeçalho dela);
      // qualquer outro não-2xx é servidor fora do ar.
      const corpo = (await resposta.json().catch(() => null)) as { mensagem?: string } | null;
      this.falharEtapa('transcrever', corpo?.mensagem ?? `O servidor de voz recusou o turno (HTTP ${resposta.status}).`);
      return;
    }

    try {
      await this.consumirEventos(resposta.body);
    } catch (erro) {
      if (aborto.signal.aborted) return;
      // Conexão caiu NO MEIO do turno: o servidor pode ter cobrado as etapas que já
      // rodaram, então isto é falha de etapa (V8), não "não saiu daqui" (V9).
      this.falharEtapa(this.etapaEmAndamento(), 'A conexão caiu no meio do turno.');
      void erro;
    }
  }

  private etapaEmAndamento(): EtapaTurno {
    return this.estado.etapas.find((linha) => linha.situacao === 'ativo')?.etapa ?? 'transcrever';
  }

  /** Lê o NDJSON linha a linha, movendo a máquina de estados a cada evento. */
  private async consumirEventos(corpo: ReadableStream<Uint8Array>): Promise<void> {
    const leitor = corpo.getReader();
    const decodificador = new TextDecoder();
    let pendente = '';

    for (;;) {
      const { value, done } = await leitor.read();
      if (value) {
        pendente += decodificador.decode(value, { stream: true });
        let quebra = pendente.indexOf('\n');
        while (quebra >= 0) {
          const linha = pendente.slice(0, quebra).trim();
          pendente = pendente.slice(quebra + 1);
          if (linha) this.aplicarEvento(linha);
          quebra = pendente.indexOf('\n');
        }
      }
      if (done) break;
    }

    const resto = pendente.trim();
    if (resto) this.aplicarEvento(resto);
  }

  private aplicarEvento(linha: string) {
    let evento: Record<string, unknown>;
    try {
      evento = JSON.parse(linha) as Record<string, unknown>;
    } catch {
      return;
    }

    switch (evento.evento) {
      case 'etapa':
        // V3 -> V4 -> V5 acompanham a etapa que o servidor acabou de começar.
        if (evento.etapa === 'transcrever') this.irPara('V3');
        if (evento.etapa === 'pensar') this.irPara('V4');
        if (evento.etapa === 'sintetizar') this.irPara('V5');
        this.etapaAtiva(evento.etapa as EtapaTurno);
        break;

      case 'transcricao':
        this.emitir({ transcricaoFinal: String(evento.texto ?? ''), transcricaoParcial: '' });
        break;

      case 'resposta':
        // O texto chega ANTES do áudio: a espera do Polly vira leitura (DEC-0100).
        this.emitir({
          resposta: String(evento.resposta ?? ''),
          tipoResposta: (evento.tipo as TipoRespostaIA) ?? 'resposta',
          propostaWidget: evento.propostaWidget as PropostaWidgetIA | undefined,
        });
        break;

      case 'audio':
        this.marcas = (evento.marcas as MarcaFala[]) ?? [];
        this.emitir({
          duracaoFalaSegundos: Number(evento.duracaoEstimadaSegundos ?? 0),
          voz: (evento.voz as EstadoTurnoVoz['voz']) ?? null,
          podeReenviar: false,
        });
        this.fecharRegua((evento.tempos as Partial<Record<EtapaTurno, number>>) ?? {}, 'sintetizar');
        this.gravacaoGuardada = null;
        this.tocar(String(evento.audioBase64 ?? ''), String(evento.audioMime ?? 'audio/mpeg'));
        break;

      case 'erro': {
        const etapa = (evento.etapa as EtapaTurno) ?? 'transcrever';
        const mensagem = String(evento.mensagem ?? 'O turno falhou.');
        // 429 não é defeito: é a cota do dia (V10), com saída própria na tela.
        if (Number(evento.status) === 429) {
          this.marcarFalha(etapa);
          this.irPara('V10', { erro: { etapa, mensagem } });
          return;
        }
        this.falharEtapa(etapa, mensagem);
        break;
      }

      default:
        break;
    }
  }

  // -------------------------------------------------------------------------
  // V6 / V7: tocar a resposta, parar, ouvir de novo
  // -------------------------------------------------------------------------

  /** "Ler sem ouvir" de V5: a resposta já está em tela e o operador não quer o áudio.
   * Armado antes de o MP3 chegar, então quando ele chega o turno vai direto para V7 —
   * o áudio fica carregado e "Ouvir de novo" continua valendo. */
  lerSemOuvir() {
    this.pularReproducao = true;
    if (this.estado.estado === 'V6') this.pararAudio();
  }

  private pularReproducao = false;

  private tocar(base64: string, mime: string) {
    if (!base64) {
      // Turno sem áudio (sem carteira carregada, ou Polly fora): a resposta fica em
      // tela para leitura. "Sintetizar" vira etapa pulada, não etapa falhada.
      this.irPara('V7');
      return;
    }

    this.liberarAudio();
    const url = URL.createObjectURL(new Blob([base64ParaBytes(base64) as BlobPart], { type: mime }));
    this.urlAudio = url;

    const audio = new Audio(url);
    this.audio = audio;
    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration)) this.emitir({ duracaoFalaSegundos: audio.duration });
    });
    audio.addEventListener('ended', () => {
      // Pós-resposta volta a V0 e ESPERA — nunca mãos-livres (DEC-0100 item 2).
      this.pararQuadroFala();
      this.eventos.aoProgressoFala?.({ segundos: this.estado.duracaoFalaSegundos, duracao: this.estado.duracaoFalaSegundos, fracao: 1 });
      this.amplitude(0);
      this.irPara('V0');
    });

    this.etapaAtiva('tocar');
    this.irPara('V6');

    void audio.play().catch(() => {
      // Autoplay barrado (aba sem gesto recente): o texto está inteiro em tela e
      // "Ouvir de novo" continua disponível — nunca um turno perdido.
      this.irPara('V7');
    });

    this.medirAmplitudeDaFala(audio);
    this.seguirFala(audio);
  }

  /** "Ouvir de novo" de V7. */
  ouvirDeNovo() {
    const audio = this.audio;
    if (!audio) return;
    audio.currentTime = 0;
    this.etapaAtiva('tocar');
    this.irPara('V6');
    void audio.play().catch(() => this.irPara('V7'));
    this.seguirFala(audio);
  }

  /** "Parar" de V6 — e também o que `falar()` dispara antes de reabrir o microfone.
   * Parar a reprodução NÃO apaga o texto nem refaz o turno: não há geração incremental
   * para cancelar como havia na Realtime API, a resposta já existe inteira. */
  pararAudio(opcoes: { silencioso?: boolean } = {}) {
    this.pararQuadroFala();
    if (this.audio) {
      this.audio.pause();
    }
    this.amplitude(0);
    if (!opcoes.silencioso && this.estado.estado === 'V6') this.irPara('V7');
  }

  private seguirFala(audio: HTMLAudioElement) {
    this.pararQuadroFala();
    const quadro = () => {
      if (!this.audio || this.audio !== audio) return;
      const duracao = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : this.estado.duracaoFalaSegundos;
      const segundos = audio.currentTime;
      const porMarca = caractereLido(this.marcas, segundos);
      const total = this.estado.resposta.length || 1;
      const fracao = porMarca !== null ? Math.min(1, porMarca / total) : duracao > 0 ? Math.min(1, segundos / duracao) : 0;
      this.eventos.aoProgressoFala?.({ segundos, duracao, fracao });
      this.quadroFala = requestAnimationFrame(quadro);
    };
    this.quadroFala = requestAnimationFrame(quadro);
  }

  private pararQuadroFala() {
    if (this.quadroFala !== null) cancelAnimationFrame(this.quadroFala);
    this.quadroFala = null;
  }

  /** Em V6 o `--amp` volta a ler o áudio REMOTO (a IA falando) — é o estado em que
   * medir o áudio de saída é o certo, ao contrário de V2/V3. */
  private medirAmplitudeDaFala(audio: HTMLAudioElement) {
    try {
      const Contexto = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Contexto) return;
      const contexto = new Contexto();
      const origem = contexto.createMediaElementSource(audio);
      const analisador = contexto.createAnalyser();
      analisador.fftSize = 256;
      origem.connect(analisador);
      analisador.connect(contexto.destination);
      this.contextoFala = contexto;
      this.analisadorFala = analisador;

      const buffer = new Uint8Array(analisador.frequencyBinCount);
      const passo = () => {
        if (!this.analisadorFala || this.estado.estado !== 'V6') return;
        this.analisadorFala.getByteFrequencyData(buffer);
        let soma = 0;
        for (const v of buffer) soma += v;
        this.amplitude(soma / buffer.length / 160);
        requestAnimationFrame(passo);
      };
      requestAnimationFrame(passo);
    } catch {
      // Sem AnalyserNode: a constelação cai para a amplitude de descanso do CSS.
      // Nunca derruba o turno.
    }
  }

  // -------------------------------------------------------------------------
  // Falhas e encerramento
  // -------------------------------------------------------------------------

  private falharEtapa(etapa: EtapaTurno, mensagem: string) {
    this.fecharCaptura();
    this.marcarFalha(etapa);
    this.irPara('V8', { erro: { etapa, mensagem }, podeReenviar: this.gravacaoGuardada !== null });
  }

  private semRede(_erro: unknown) {
    this.fecharCaptura();
    this.marcarFalha('transcrever');
    this.irPara('V9', {
      erro: { etapa: 'transcrever', mensagem: 'Sem conexão. O turno não saiu deste navegador.' },
      podeReenviar: this.gravacaoGuardada !== null,
    });
  }

  /** "Cancelar"/"Cancelar turno": volta a V0 e larga tudo deste turno. */
  cancelar() {
    this.gravando = false;
    if (this.relogioTurno) clearInterval(this.relogioTurno);
    this.relogioTurno = null;
    this.aborto?.abort();
    this.aborto = null;
    this.fecharCaptura();
    this.pararAudio({ silencioso: true });
    this.liberarAudio();
    this.gravacaoGuardada = null;
    this.marcas = [];
    this.amplitude(0);
    this.estado = estadoInicial(this.contadorTurno);
    this.eventos.aoAtualizar(this.estado);
  }

  private fecharCaptura() {
    this.gravando = false;
    if (this.relogioTurno) clearInterval(this.relogioTurno);
    this.relogioTurno = null;
    if (this.no) {
      try {
        this.no.disconnect();
        if ('port' in this.no) (this.no as AudioWorkletNode).port.onmessage = null;
        else (this.no as ScriptProcessorNode).onaudioprocess = null;
      } catch {
        // Nó já desconectado pelo fechamento do contexto — nada a limpar.
      }
    }
    this.no = null;
    this.origem?.disconnect();
    this.origem = null;
    this.stream?.getTracks().forEach((faixa) => faixa.stop());
    this.stream = null;
    if (this.contexto) void this.contexto.close().catch(() => {});
    this.contexto = null;
  }

  private liberarAudio() {
    this.pararQuadroFala();
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    this.audio = null;
    if (this.urlAudio) URL.revokeObjectURL(this.urlAudio);
    this.urlAudio = null;
    this.analisadorFala = null;
    if (this.contextoFala) void this.contextoFala.close().catch(() => {});
    this.contextoFala = null;
  }

  /** Libera tudo. Chamado no fechamento do painel e no desmonte do componente — o
   * microfone nunca fica ligado "por trás" de um painel fechado. */
  encerrar() {
    this.cancelar();
    this.liberarAudio();
    this.encerrado = true;
  }
}
