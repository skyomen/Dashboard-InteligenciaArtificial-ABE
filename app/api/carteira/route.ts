import { NextResponse } from 'next/server';
import { buscarCarteiraCliente } from '@/lib/server/carteira-cliente';
import { MENSAGEM_SEM_CLIENTE_LOGADO, obterClienteLogado } from '@/lib/server/cliente-logado';

/**
 * Carregamento MANUAL (botão, DEC-0088) da carteira do CLIENTE LOGADO.
 *
 * Quem é o cliente vem só de `obterClienteLogado` (servidor), nunca do corpo da
 * requisição: assim um cliente não consegue pedir a carteira de outro. Enquanto
 * a integração com o sistema interno não existe, o cliente vem de
 * `CLIENTE_TESTE_*` no `.env.local`.
 *
 * Roda a 749 do Delphi se o cliente tem código no Delphi, a 749 do WEB se tem
 * código no WEB, e devolve as linhas das duas juntas (coluna "Origem").
 */
export async function POST(req: Request) {
  const cliente = await obterClienteLogado(req);
  if (!cliente) {
    return NextResponse.json(
      { nome: '', codigoCliente: '', linhas: null, origens: { delphi: null, web: null }, erro: MENSAGEM_SEM_CLIENTE_LOGADO },
      { status: 401 },
    );
  }

  const resultado = await buscarCarteiraCliente(cliente);

  if (resultado.credenciaisAusentes) {
    return NextResponse.json(
      {
        ...resultado,
        erro: `Credenciais do banco não configuradas no .env.local. Veja o README. (${resultado.erro ?? ''})`.trim(),
      },
      { status: 503 },
    );
  }

  return NextResponse.json(resultado);
}
