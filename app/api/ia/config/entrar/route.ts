import { NextResponse, type NextRequest } from 'next/server';
import { compararSenha, gerarTokenSessao, NOME_COOKIE_SESSAO, VALIDADE_SESSAO_MS } from '@/lib/server/ia-sessao-config';

/** `POST /api/ia/config/entrar` (DEC-0093) — senha única do operador, não é login
 * de usuário. Nunca loga a senha recebida nem a esperada. */
export async function POST(req: NextRequest) {
  let senha = '';
  try {
    const corpo = await req.json();
    senha = typeof corpo?.senha === 'string' ? corpo.senha : '';
  } catch {
    senha = '';
  }

  if (!compararSenha(senha)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const token = gerarTokenSessao();
  if (!token) {
    // IA_CONFIG_SENHA não configurada no servidor: nunca autentica.
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const resposta = NextResponse.json({ ok: true });
  resposta.cookies.set(NOME_COOKIE_SESSAO, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.floor(VALIDADE_SESSAO_MS / 1000),
  });
  return resposta;
}
