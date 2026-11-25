import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import type { Filtros, Visao, Widget } from '@/lib/tipos-board';

type VisaoRow = {
  id: string;
  nome: string;
  widgets: Widget[];
  filtros: Filtros;
  atualizado_em: string;
};

function mapRow(row: VisaoRow): Visao {
  return {
    id: row.id,
    nome: row.nome,
    widgets: row.widgets,
    filtros: row.filtros,
    atualizadoEm: row.atualizado_em,
  };
}

/**
 * "Minhas Visões" via Supabase (DEC-0084) — GET lista, POST cria/atualiza
 * (upsert por `id`, o mesmo `id` que o cliente já gera em
 * `components/painel-relatorios.tsx`). Sempre via client com RLS do usuário
 * (`lib/supabase/server.ts`) — nunca o client admin aqui: o isolamento por
 * tenant vem do RLS da migration `0001_relatorios_visoes.sql`, não de um
 * filtro manual nesta rota.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ title: 'Sessão expirada.' }, { status: 401 });
  }

  const { data, error } = await supabase
    .from('relatorios_visoes')
    .select('id, nome, widgets, filtros, atualizado_em')
    .order('atualizado_em', { ascending: false });

  if (error) {
    console.error('[visoes GET]', error);
    return NextResponse.json({ title: 'Não foi possível carregar as visões.' }, { status: 500 });
  }

  return NextResponse.json({ visoes: ((data ?? []) as VisaoRow[]).map(mapRow) });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ title: 'Sessão expirada.' }, { status: 401 });
  }

  const { data: profile, error: profileError } = await supabase
    .from('usuarios')
    .select('tenant_id, ativo')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError || !profile?.ativo || !profile.tenant_id) {
    return NextResponse.json({ title: 'Perfil não encontrado.' }, { status: 403 });
  }

  let body: Partial<Visao>;
  try {
    body = (await request.json()) as Partial<Visao>;
  } catch {
    return NextResponse.json({ title: 'Corpo da requisição inválido.' }, { status: 400 });
  }

  if (!body.id || !body.nome?.trim() || !body.widgets || !body.filtros) {
    return NextResponse.json({ title: 'Dados da visão incompletos.' }, { status: 400 });
  }

  const { data: credor } = await supabase
    .from('credores')
    .select('id')
    .eq('tenant_id', profile.tenant_id)
    .maybeSingle();

  const { data, error } = await supabase
    .from('relatorios_visoes')
    .upsert(
      {
        id: body.id,
        tenant_id: profile.tenant_id,
        credor_id: credor?.id ?? null,
        owner_id: user.id,
        nome: body.nome.trim(),
        widgets: body.widgets,
        filtros: body.filtros,
        atualizado_em: new Date().toISOString(),
      },
      { onConflict: 'id' },
    )
    .select('id, nome, widgets, filtros, atualizado_em')
    .single();

  if (error || !data) {
    console.error('[visoes POST]', error);
    return NextResponse.json({ title: 'Não foi possível salvar a visão.' }, { status: 500 });
  }

  return NextResponse.json({ visao: mapRow(data as VisaoRow) }, { status: 201 });
}
