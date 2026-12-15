import { NextResponse, type NextRequest } from 'next/server';
import { processarPergunta } from '@/lib/server/ia-perguntar';
import { validarRequisicaoPerguntar } from '@/lib/ia-validacao';

/**
 * `POST /api/ia/perguntar` (DEC-0093; provedor migrado de OpenAI para Amazon
 * Bedrock/Claude Haiku pelo `DEC-0099`) — rota fina: só valida o corpo e devolve o
 * que `processarPergunta` decidir. Toda a lógica de decisão (sem_dado_carregado /
 * indisponivel / fora_de_escopo / resposta, chamada ao Bedrock com tool-calling,
 * log de auditoria) mora em `lib/server/ia-perguntar.ts` — testável sem depender
 * do runtime do Next.js.
 *
 * SEMPRE 200: "não sei responder" é estado de produto (`tipo`), não falha HTTP.
 * `corpo` malformado (campos obrigatórios ausentes/tipo errado) é a única exceção —
 * isso é erro de requisição, não estado de domínio.
 */
export async function POST(req: NextRequest) {
  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: 'Corpo inválido' }, { status: 400 });
  }

  const requisicao = validarRequisicaoPerguntar(corpo);
  if (!requisicao) {
    return NextResponse.json({ erro: 'Corpo inválido' }, { status: 400 });
  }

  const resultado = await processarPergunta(requisicao);
  return NextResponse.json(resultado);
}
