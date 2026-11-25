import { NextResponse } from 'next/server';
import { buscarCarteiraCliente } from '@/lib/server/carteira-cliente';

/**
 * Carregamento MANUAL (botão, DEC-0088) da carteira do cliente de teste fixo
 * LUPO — código 8427, HARDCODED por enquanto: pedido explícito do usuário
 * para este teste ("podemos até vincular um cliente específico para teste!
 * depois vincularemos isso de uma forma diferente!"). Futuramente o código
 * do cliente virá de um parâmetro (corpo da requisição, seleção na UI etc.),
 * não mais fixo aqui.
 *
 * 8427 só existe no Delphi (confirmado pelo usuário) — por isso só
 * `codigoDelphi` é passado; ABEWEB não é consultado para este cliente.
 */
export async function POST() {
  const resultado = await buscarCarteiraCliente({ nome: 'LUPO', codigoDelphi: '8427' });

  if (resultado.credenciaisAusentes) {
    return NextResponse.json(
      {
        ...resultado,
        erro: `Credenciais do Delphi não configuradas. Veja o README. (${resultado.erro ?? ''})`.trim(),
      },
      { status: 503 },
    );
  }

  return NextResponse.json(resultado);
}
