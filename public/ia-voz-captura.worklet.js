/**
 * Captura de microfone do modo VOZ (DEC-0100) — roda na thread de áudio.
 *
 * Por que um AudioWorklet e não `MediaRecorder`: o Amazon Transcribe Streaming
 * só aceita `MediaEncoding` `pcm`, `ogg-opus` ou `flac` (ver cabeçalho de
 * `lib/server/ia-voz.ts` com a fonte), e o `MediaRecorder` do Chrome entrega
 * `audio/webm;codecs=opus` — contêiner WebM, que o Transcribe não ingere. Sem
 * um transcodificador no servidor (não há ffmpeg aqui), a saída tem que ser PCM
 * cru desde a captura.
 *
 * Por que um arquivo estático em `public/` e não um `Blob` URL: a CSP deste
 * projeto é `script-src 'self' 'unsafe-inline'` (`next.config.mjs`), e módulo de
 * worklet é governado por `script-src` — um `blob:` seria recusado. Servido de
 * `/ia-voz-captura.worklet.js`, é mesma origem e passa.
 *
 * O que ele faz por bloco de 128 amostras:
 *   1. converte Float32 (-1..1) para PCM 16-bit com signed little-endian
 *      (`MediaEncoding: 'pcm'` do Transcribe), e
 *   2. calcula o RMS do bloco, que vira o `--amp` do caret-medidor e do orb e
 *      alimenta a detecção de silêncio do lado do cliente.
 *
 * Nada é acumulado aqui: cada bloco sai por `port.postMessage` com o buffer
 * transferido (zero cópia). Quem junta o turno inteiro é `lib/ia-voz.ts`.
 */
class CapturaVozProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const canal = inputs[0] && inputs[0][0];
    if (!canal || canal.length === 0) return true;

    const amostras = new Int16Array(canal.length);
    let soma = 0;
    for (let i = 0; i < canal.length; i += 1) {
      const v = Math.max(-1, Math.min(1, canal[i]));
      soma += v * v;
      // -32768..32767: o negativo usa 0x8000 e o positivo 0x7fff — multiplicar
      // os dois por 0x8000 estouraria o lado positivo em 1 LSB.
      amostras[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }

    this.port.postMessage(
      { amostras: amostras.buffer, rms: Math.sqrt(soma / canal.length), taxa: sampleRate },
      [amostras.buffer],
    );
    return true;
  }
}

registerProcessor('captura-voz', CapturaVozProcessor);
