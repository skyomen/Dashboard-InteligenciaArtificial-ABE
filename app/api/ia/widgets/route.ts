import { NextResponse, type NextRequest } from 'next/server';
import { adicionarWidget, listarWidgets } from '@/lib/server/ia-estado';
import { encontrarPosicaoLivreComando } from '@/lib/ia-grade';
import { validarNovoWidget } from '@/lib/ia-validacao';
import { TAMANHO_PADRAO } from '@/lib/grid-helpers';

/**
 * `GET /api/ia/widgets` → `{ widgets }` (todos os confirmados, pra hidratar a
 * tela) e `POST /api/ia/widgets` → confirma e persiste um widget depois que o
 * usuário aprovou a preview no cliente (DEC-0093). `x/y/w/h` são calculados aqui:
 * `TAMANHO_PADRAO` (tamanho em células por tipo) vem de `lib/grid-helpers.ts`
 * (mesma tabela do board "Minhas Visões" — tamanho de widget independe de quantas
 * colunas a grade tem); a POSIÇÃO livre vem de `lib/ia-grade.ts`
 * (`encontrarPosicaoLivreComando`, adaptação pra 12 colunas que trata os 9 cards
 * fixos da Central de Comando como zona de exclusão).
 */
export async function GET() {
  const widgets = await listarWidgets();
  return NextResponse.json({ widgets });
}

export async function POST(req: NextRequest) {
  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: 'Corpo inválido' }, { status: 400 });
  }

  const proposta = validarNovoWidget(corpo);
  if (!proposta) {
    return NextResponse.json({ erro: 'Corpo inválido' }, { status: 400 });
  }

  const existentes = await listarWidgets();
  const tamanho = TAMANHO_PADRAO[proposta.tipo];
  const posicao = encontrarPosicaoLivreComando(existentes, tamanho.w, tamanho.h);

  const salvo = await adicionarWidget({ ...proposta, ...tamanho, ...posicao });
  return NextResponse.json(salvo);
}
