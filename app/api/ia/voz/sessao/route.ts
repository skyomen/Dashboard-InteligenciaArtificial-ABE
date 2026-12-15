import { NextResponse } from 'next/server';

/**
 * `POST /api/ia/voz/sessao` — **rota aposentada** (DEC-0100).
 *
 * O cabeçalho que estava aqui afirmava que esta rota "abre uma sessão de voz do
 * pipeline Amazon Transcribe → Bedrock/Claude Haiku → Amazon Polly". Isso NUNCA foi
 * verdade: o que ela fazia era emitir um token efêmero (client secret) da Realtime API
 * da OpenAI, exatamente como antes de DEC-0099 — o comentário tinha sido escrito
 * descrevendo a migração planejada, não a implementação. A migração aconteceu agora, e
 * o conceito de "sessão" morreu com ela: não existe mais nada contínuo para abrir.
 *
 * O substituto é `POST /api/ia/voz/turno`, que recebe o áudio de UM turno e devolve
 * transcrito, resposta, speech marks e o MP3 do Polly numa resposta só.
 *
 * O 410 (em vez de apagar o arquivo) existe para que qualquer aba velha ainda aberta
 * com o JavaScript anterior receba uma resposta que explica o que houve, em vez de um
 * 404 mudo. Pode ser removida assim que não houver mais cliente antigo em uso.
 */
export function POST() {
  return NextResponse.json(
    {
      erro: true,
      tipo: 'indisponivel',
      mensagem:
        'O modo voz passou a funcionar por turnos (Transcribe → Bedrock → Polly). Recarregue a página para usar a versão nova.',
      substituto: '/api/ia/voz/turno',
    },
    { status: 410 },
  );
}
