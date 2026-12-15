import { NextResponse, type NextRequest } from 'next/server';
import { executarTurnoVoz, LIMITE_TURNO_SEGUNDOS, TAXA_AMOSTRAGEM_PADRAO } from '@/lib/server/ia-voz';
import { validarCarteiraRequisicao } from '@/lib/ia-validacao';
import { conferirClienteDaCarteira } from '@/lib/server/cliente-logado';

/**
 * `POST /api/ia/voz/turno` — UM turno de voz inteiro, do áudio gravado até o áudio da
 * resposta (DEC-0100). Substitui `POST /api/ia/voz/sessao`, que emitia um token efêmero
 * da Realtime API da OpenAI e foi removido junto com o conceito de sessão: não há mais
 * nada contínuo para abrir, e manter uma rota chamada "sessão" seria descrever errado o
 * que o sistema faz.
 *
 * REQUISIÇÃO — `multipart/form-data`, duas partes:
 *   `audio`  (binário)  PCM 16-bit little-endian, mono, na taxa declarada em `dados`.
 *                       Binário mesmo, sem base64: é o lado grande do tráfego (até
 *                       ~1,9 MB num turno de 60 s a 16 kHz) e inflar 33% na subida só
 *                       para caber em JSON seria desperdício.
 *   `dados`  (texto)    JSON `{ taxaAmostragem, conversaId, carteira }` — `carteira` é
 *                       o MESMO shape de `/api/ia/perguntar`, validado pelo MESMO
 *                       `validarCarteiraRequisicao`, ou `null`.
 *
 * RESPOSTA 200 — `application/x-ndjson`: UMA LINHA JSON POR EVENTO, emitida enquanto o
 * turno acontece (`EventoTurnoVoz` em `lib/server/ia-voz.ts`):
 *
 *   {"evento":"etapa","etapa":"transcrever"}
 *   {"evento":"transcricao","texto":"..."}            <- fecha V3, acende V4
 *   {"evento":"etapa","etapa":"pensar"}
 *   {"evento":"resposta","resposta":"...","tipo":"resposta"}   <- fecha V4, acende V5
 *   {"evento":"etapa","etapa":"sintetizar"}
 *   {"evento":"audio","audioBase64":"...","marcas":[...],...}  <- fecha V5, acende V6
 *
 * Por que em pedaços e não um JSON só no fim: V3/V4/V5 são estados SEPARADOS com tempo
 * decorrido visível no protótipo aprovado, e a tese de DEC-0100 é honestidade sobre a
 * latência. Com uma resposta única, a tela só poderia fingir essas transições com
 * temporizador. Isto continua sendo uma rota HTTP comum do Next (resposta em pedaços),
 * não um socket: sem WebSocket, sem servidor customizado.
 *
 * O MP3 vem em base64 na linha `audio` (ver `lib/server/ia-voz.ts` pro porquê de não
 * ser uma segunda rota), e `marcas` são os speech marks do Polly já convertidos de byte
 * para índice de caractere — é o relógio da varredura de leitura da tela.
 *
 * FALHA DE TURNO — não vira status HTTP: o cabeçalho já foi enviado quando a primeira
 * etapa começou. Vira a linha `{"evento":"erro","etapa":...,"status":...,"mensagem":...}`,
 * e `etapa` nomeia qual das cinco falhou, pra tela refazer só aquilo (V8 do protótipo)
 * em vez de jogar o turno inteiro fora. `status` 429 é o limite do dia (V10). Mesma
 * filosofia do `/api/ia/perguntar`, que também responde 200 e carrega o estado no corpo.
 * Só requisição MALFORMADA (multipart quebrado, partes ausentes) responde 400 — aí
 * nenhuma etapa chegou a começar.
 */

/** Teto de corpo aceito. O turno máximo (60 s a 16 kHz, 16-bit mono) dá ~1,9 MB; o
 * dobro cobre taxa de amostragem maior que a pedida sem virar porta aberta pra upload
 * de qualquer tamanho. */
const MAX_BYTES_AUDIO = 4 * 1024 * 1024;

function corpoInvalido(mensagem: string) {
  return NextResponse.json({ erro: true, etapa: 'captar', mensagem }, { status: 400 });
}

export async function POST(req: NextRequest) {
  let formulario: FormData;
  try {
    formulario = await req.formData();
  } catch {
    return corpoInvalido('Corpo inválido: esperado multipart/form-data com as partes "audio" e "dados".');
  }

  const parteAudio = formulario.get('audio');
  if (!(parteAudio instanceof Blob)) {
    return corpoInvalido('Corpo inválido: parte "audio" ausente.');
  }
  if (parteAudio.size === 0) {
    return corpoInvalido('Não chegou áudio nenhum neste turno.');
  }
  if (parteAudio.size > MAX_BYTES_AUDIO) {
    return corpoInvalido(`O turno passou do limite de ${LIMITE_TURNO_SEGUNDOS} segundos de áudio.`);
  }

  const parteDados = formulario.get('dados');
  if (typeof parteDados !== 'string') {
    return corpoInvalido('Corpo inválido: parte "dados" ausente.');
  }

  let dados: unknown;
  try {
    dados = JSON.parse(parteDados);
  } catch {
    return corpoInvalido('Corpo inválido: "dados" não é JSON.');
  }
  if (typeof dados !== 'object' || dados === null || Array.isArray(dados) || !('carteira' in dados)) {
    return corpoInvalido('Corpo inválido.');
  }

  const { carteira: carteiraBruta, conversaId, taxaAmostragem } = dados as {
    carteira: unknown;
    conversaId?: unknown;
    taxaAmostragem?: unknown;
  };

  const carteira = carteiraBruta === null ? null : validarCarteiraRequisicao(carteiraBruta);
  if (carteiraBruta !== null && !carteira) {
    return corpoInvalido('Corpo inválido: carteira fora do formato esperado.');
  }

  // Só responde para o cliente logado, e só sobre a carteira dele (mesma regra do texto).
  const conferencia = await conferirClienteDaCarteira(req, carteira?.codigoCliente ?? null);
  if (!conferencia.ok) {
    return NextResponse.json({ erro: true, etapa: 'captar', mensagem: conferencia.mensagem }, { status: 403 });
  }

  const eventos = executarTurnoVoz({
    audio: new Uint8Array(await parteAudio.arrayBuffer()),
    taxaAmostragem: typeof taxaAmostragem === 'number' && Number.isFinite(taxaAmostragem) ? taxaAmostragem : TAXA_AMOSTRAGEM_PADRAO,
    conversaId: typeof conversaId === 'string' && conversaId.trim() !== '' ? conversaId : '(turno de voz)',
    carteira,
  });

  const codificador = new TextEncoder();
  const corpo = new ReadableStream<Uint8Array>({
    async pull(controlador) {
      try {
        const { value, done } = await eventos.next();
        if (done) {
          controlador.close();
          return;
        }
        controlador.enqueue(codificador.encode(`${JSON.stringify(value)}\n`));
      } catch {
        // `executarTurnoVoz` não lança por contrato; se lançar mesmo assim, a aba não
        // pode ficar pendurada esperando uma linha que nunca vem.
        controlador.enqueue(
          codificador.encode(
            `${JSON.stringify({ evento: 'erro', etapa: 'pensar', status: 500, mensagem: 'O turno falhou no servidor.' })}\n`,
          ),
        );
        controlador.close();
      }
    },
    cancel() {
      // Aba fechada ou turno cancelado pelo operador: encerra o gerador para não
      // deixar chamada da AWS pendurada sem ninguém para receber o resultado.
      void eventos.return(undefined);
    },
  });

  return new NextResponse(corpo, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      // Sem isto, proxies com buffering (nginx à frente do Next em produção) seguram
      // as linhas até o fim e a régua de etapas voltaria a ser uma ilusão.
      'X-Accel-Buffering': 'no',
    },
  });
}
