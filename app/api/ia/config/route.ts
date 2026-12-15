import { NextResponse, type NextRequest } from 'next/server';
import { lerConfig, salvarConfig } from '@/lib/server/ia-estado';
import { sessaoValidaNaRequisicao } from '@/lib/server/ia-sessao-config';
import { validarConfigIa } from '@/lib/ia-validacao';

/** `GET`/`PUT /api/ia/config` (DEC-0093) — exigem o cookie de sessão do painel de
 * configuração válido, senão 401. `lerConfig` cria `data/ia/config.json` com
 * valores padrão na primeira leitura se o arquivo não existir. */
export async function GET(req: NextRequest) {
  if (!sessaoValidaNaRequisicao(req)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const config = await lerConfig();
  return NextResponse.json(config);
}

export async function PUT(req: NextRequest) {
  if (!sessaoValidaNaRequisicao(req)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: 'Corpo inválido' }, { status: 400 });
  }

  const config = validarConfigIa(corpo);
  if (!config) {
    return NextResponse.json({ erro: 'Corpo inválido' }, { status: 400 });
  }

  const salvo = await salvarConfig(config);
  return NextResponse.json(salvo);
}
