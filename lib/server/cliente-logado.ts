/**
 * PONTO ÚNICO DE INTEGRAÇÃO com o sistema interno do Grupo ABE que sabe qual
 * cliente está logado.
 *
 * O dashboard mostra (e a IA analisa) só a carteira deste cliente. Hoje a
 * documentação do sistema interno ainda não chegou, então o cliente vem das
 * variáveis `CLIENTE_TESTE_*` do `.env.local` (ver `.env.example`). Quando a
 * documentação chegar, troque SÓ o corpo de `obterClienteLogado` (ler o cookie,
 * o token ou o cabeçalho que o sistema interno mandar) e mantenha o retorno no
 * formato `ClienteLogado`. Nada mais no projeto precisa mudar: `/api/carteira` e
 * as rotas da IA já chamam esta função.
 *
 * Regra de segurança: o código do cliente NUNCA vem do navegador (corpo,
 * query string ou campo da tela). Vem sempre daqui, do servidor.
 */

export interface ClienteLogado {
  /** Nome exibido no dashboard e passado à IA. */
  nome: string;
  /** Código do cliente no Delphi (`@CodCliente` da 749 do Delphi). Vazio se o cliente não existe lá. */
  codigoDelphi?: string;
  /** Código do cliente no ABEWEB (`@idCliente` da 749 do WEB). Vazio se o cliente não está cadastrado lá. */
  codigoWeb?: string;
}

const SO_DIGITOS = /^\d{1,10}$/;

function codigoValido(valor: string | undefined): string | undefined {
  const texto = (valor ?? '').trim();
  return SO_DIGITOS.test(texto) ? texto : undefined;
}

/** Monta um `ClienteLogado` a partir de valores crus, descartando código que não seja só dígitos
 * (as duas consultas 749 recebem o código como inteiro). Devolve `null` se não sobrar nenhum código. */
export function montarClienteLogado(entrada: { nome?: string; codigoDelphi?: string; codigoWeb?: string }): ClienteLogado | null {
  const codigoDelphi = codigoValido(entrada.codigoDelphi);
  const codigoWeb = codigoValido(entrada.codigoWeb);
  if (!codigoDelphi && !codigoWeb) return null;

  return {
    nome: (entrada.nome ?? '').trim() || `Cliente ${codigoDelphi ?? codigoWeb}`,
    ...(codigoDelphi ? { codigoDelphi } : {}),
    ...(codigoWeb ? { codigoWeb } : {}),
  };
}

/** Cliente de teste definido no `.env.local` (`CLIENTE_TESTE_NOME`, `CLIENTE_TESTE_CODIGO_DELPHI`,
 * `CLIENTE_TESTE_CODIGO_WEB`). Serve só até a integração com o sistema interno existir. */
export function clienteDeTesteDoAmbiente(env: NodeJS.ProcessEnv = process.env): ClienteLogado | null {
  return montarClienteLogado({
    nome: env.CLIENTE_TESTE_NOME,
    codigoDelphi: env.CLIENTE_TESTE_CODIGO_DELPHI,
    codigoWeb: env.CLIENTE_TESTE_CODIGO_WEB,
  });
}

/**
 * Devolve o cliente logado nesta requisição, ou `null` se ninguém estiver logado.
 *
 * INTEGRAÇÃO: substitua o corpo abaixo pela leitura da sessão do sistema
 * interno. O parâmetro `_requisicao` já chega aqui justamente para isso
 * (cookies e cabeçalhos da requisição original).
 */
export async function obterClienteLogado(_requisicao: Request): Promise<ClienteLogado | null> {
  return clienteDeTesteDoAmbiente();
}

/** Código mostrado na tela e usado para conferir se a carteira enviada à IA é deste cliente. */
export function codigoPrincipal(cliente: ClienteLogado): string {
  return cliente.codigoDelphi ?? cliente.codigoWeb ?? '';
}

/** `true` se `codigo` é um dos códigos (Delphi ou WEB) do cliente logado. */
export function pertenceAoCliente(cliente: ClienteLogado, codigo: string): boolean {
  const alvo = codigo.trim();
  return alvo !== '' && (alvo === cliente.codigoDelphi || alvo === cliente.codigoWeb);
}

export const MENSAGEM_SEM_CLIENTE_LOGADO =
  'Nenhum cliente identificado nesta sessão. Entre pelo sistema do Grupo ABE (ou, em teste, preencha CLIENTE_TESTE_* no .env.local).';

export const MENSAGEM_CARTEIRA_DE_OUTRO_CLIENTE =
  'Os dados enviados não são do cliente logado nesta sessão. Recarregue a página e carregue os dados de novo.';

/**
 * Conferência usada pelas rotas da IA (texto e voz): só existe resposta para um
 * cliente logado, e a carteira enviada pela tela tem de ser a dele.
 * `codigoCarteira` é `null` quando a tela ainda não carregou dado nenhum.
 */
export async function conferirClienteDaCarteira(
  requisicao: Request,
  codigoCarteira: string | null,
  obter: (requisicao: Request) => Promise<ClienteLogado | null> = obterClienteLogado,
): Promise<{ ok: true; cliente: ClienteLogado } | { ok: false; mensagem: string }> {
  const cliente = await obter(requisicao);
  if (!cliente) return { ok: false, mensagem: MENSAGEM_SEM_CLIENTE_LOGADO };
  if (codigoCarteira !== null && !pertenceAoCliente(cliente, codigoCarteira)) {
    return { ok: false, mensagem: MENSAGEM_CARTEIRA_DE_OUTRO_CLIENTE };
  }
  return { ok: true, cliente };
}
