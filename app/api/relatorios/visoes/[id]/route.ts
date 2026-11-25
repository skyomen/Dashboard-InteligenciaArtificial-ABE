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

type Params = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ title: 'Sessão expirada.' }, { status: 401 });
  }

  let body: Partial<Visao>;
  try {
    body = (await request.json()) as Partial<Visao>;
  } catch {
    return NextResponse.json({ title: 'Corpo da requisição inválido.' }, { status: 400 });
  }

  if (!body.nome?.trim() || !body.widgets || !body.filtros) {
    return NextResponse.json({ title: 'Dados da visão incompletos.' }, { status: 400 });
  }

  // RLS (`relatorios_visoes_tenant_write`) garante que só o dono, dentro do
  // próprio tenant, consegue atualizar a linha — sem filtro manual aqui.
  const { data, error } = await supabase
    .from('relatorios_visoes')
    .update({
      nome: body.nome.trim(),
      widgets: body.widgets,
      filtros: body.filtros,
      atualizado_em: new Date().toISOString(),
    })
    .eq('id', id)
    .select('id, nome, widgets, filtros, atualizado_em')
    .maybeSingle();

  if (error) {
    console.error('[visoes PUT]', error);
    return NextResponse.json({ title: 'Não foi possível atualizar a visão.' }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ title: 'Visão não encontrada.' }, { status: 404 });
  }

  return NextResponse.json({ visao: mapRow(data as VisaoRow) });
}

export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ title: 'Sessão expirada.' }, { status: 401 });
  }

  const { error } = await supabase.from('relatorios_visoes').delete().eq('id', id);

  if (error) {
    console.error('[visoes DELETE]', error);
    return NextResponse.json({ title: 'Não foi possível excluir a visão.' }, { status: 500 });
  }

  return new NextResponse(null, { status: 204 });
}
