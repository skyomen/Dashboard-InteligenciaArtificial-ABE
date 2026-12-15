import { NextResponse, type NextRequest } from 'next/server';
import { lerLogsPaginado, lerPerguntasSemResposta } from '@/lib/server/ia-estado';
import { sessaoValidaNaRequisicao } from '@/lib/server/ia-sessao-config';

/** `GET /api/ia/logs?cursor=` (DEC-0093) — exige cookie de sessão do painel válido.
 * `proximoCursor` é o `id` do último item da página atual, ou `null` quando não há
 * mais página. `perguntasSemResposta` é agregado sobre TODO o log, não só a página
 * atual. */
export async function GET(req: NextRequest) {
  if (!sessaoValidaNaRequisicao(req)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const cursor = req.nextUrl.searchParams.get('cursor');

  const paginaPromise = lerLogsPaginado(cursor);
  const semRespostaPromise = lerPerguntasSemResposta();
  const [{ conversas, proximoCursor }, perguntasSemResposta] = await Promise.all([paginaPromise, semRespostaPromise]);

  return NextResponse.json({ conversas, proximoCursor, perguntasSemResposta });
}
