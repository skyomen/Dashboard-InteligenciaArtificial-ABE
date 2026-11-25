import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const ROTAS_PUBLICAS = ['/login'];

function ehRotaPublica(pathname: string): boolean {
  return ROTAS_PUBLICAS.some((rota) => pathname === rota || pathname.startsWith(`${rota}/`));
}

function redirecionarPara(request: NextRequest, pathname: string) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  return NextResponse.redirect(url);
}

function repassarCookies(origem: NextResponse, destino: NextResponse) {
  origem.cookies.getAll().forEach((cookie) => {
    destino.cookies.set(cookie.name, cookie.value, cookie);
  });
}

/**
 * Renova a sessão Supabase e aplica a guarda deste projeto — bem mais simples
 * que a do portal (`apps/web/middleware.ts` + `lib/route-guards.ts`): aqui não
 * existe matriz de papéis, só "autenticado" → libera; "autenticado e ativo"
 * em `/login` → manda para `/`. Quem decide se há credor associado (e mostra
 * o erro correspondente) é `lib/server/credor-atual.ts`, na página, não aqui.
 */
export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Sem env vars configuradas: deixa passar (mesmo comportamento de antes do
  // DEC-0083) — não pode travar `pnpm build`/preview sem credenciais reais.
  if (!url || !key) {
    return NextResponse.next();
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const autenticado = Boolean(user);
  const emRotaPublica = ehRotaPublica(pathname);

  if (!autenticado && !emRotaPublica) {
    const resposta = redirecionarPara(request, '/login');
    repassarCookies(supabaseResponse, resposta);
    return resposta;
  }

  if (user && emRotaPublica) {
    const { data: perfil } = await supabase
      .from('usuarios')
      .select('ativo')
      .eq('id', user.id)
      .maybeSingle();

    if (perfil?.ativo) {
      const resposta = redirecionarPara(request, '/');
      repassarCookies(supabaseResponse, resposta);
      return resposta;
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|gif|ico)$).*)'],
};
