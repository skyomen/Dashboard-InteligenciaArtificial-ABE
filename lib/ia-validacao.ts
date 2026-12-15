/**
 * Validação (duck-typing defensivo, sem lib de schema — o projeto não depende de
 * nenhuma) dos corpos de requisição da feature de IA (DEC-0093). Pura, sem
 * `fs`/`fetch` — por isso fica em `lib/` e não em `lib/server/`, e é testável
 * direto sem mockar nada. Só importa TIPOS de `lib/server/ia-tipos.ts` (apagados
 * no build, não criam dependência de runtime server-only) — ver o comentário no
 * topo daquele arquivo sobre por que os tipos do back-end moraram ali e não em
 * `lib/ia-tipos.ts`.
 */

import type { CarteiraRequisicao, IaConfig, ModoConversa, PerguntarRequisicao, PropostaWidgetIa, TipoWidgetIa } from './server/ia-tipos';

const MODOS_VALIDOS: ModoConversa[] = ['texto', 'voz'];
const TIPOS_WIDGET_VALIDOS: TipoWidgetIa[] = ['kpi', 'grafico', 'tabela'];

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** `carteira` do corpo da requisição: `null` é válido (carteira ainda não carregada).
 * `metricas` não é validada campo a campo (o contrato a declara como `unknown` no
 * corpo — é dado já calculado pelo cliente, lib/carteira-metricas.ts é a única fonte
 * de VERDADE do cálculo, não deste parsing); só exige que exista. */
export function validarCarteiraRequisicao(valor: unknown): CarteiraRequisicao | null {
  if (!ehObjeto(valor)) return null;
  const { codigoCliente, nomeCliente, metricas, linhas } = valor;
  if (typeof codigoCliente !== 'string' || typeof nomeCliente !== 'string') return null;
  if (metricas === undefined) return null;
  if (linhas !== undefined && !Array.isArray(linhas)) return null;

  return {
    codigoCliente,
    nomeCliente,
    metricas: metricas as CarteiraRequisicao['metricas'],
    ...(linhas !== undefined ? { linhas: linhas as CarteiraRequisicao['linhas'] } : {}),
  };
}

export function validarRequisicaoPerguntar(corpo: unknown): PerguntarRequisicao | null {
  if (!ehObjeto(corpo)) return null;

  const { mensagem, modo, conversaId } = corpo;
  if (typeof mensagem !== 'string' || mensagem.trim() === '') return null;
  if (typeof modo !== 'string' || !MODOS_VALIDOS.includes(modo as ModoConversa)) return null;
  if (typeof conversaId !== 'string' || conversaId.trim() === '') return null;
  if (!('carteira' in corpo)) return null;

  const carteiraBruta = corpo.carteira;
  if (carteiraBruta === null) {
    return { mensagem, modo: modo as ModoConversa, conversaId, carteira: null };
  }

  const carteira = validarCarteiraRequisicao(carteiraBruta);
  if (!carteira) return null;

  return { mensagem, modo: modo as ModoConversa, conversaId, carteira };
}

export function validarNovoWidget(corpo: unknown): PropostaWidgetIa | null {
  if (!ehObjeto(corpo)) return null;

  const { tipo, titulo } = corpo;
  if (typeof tipo !== 'string' || !TIPOS_WIDGET_VALIDOS.includes(tipo as TipoWidgetIa)) return null;
  if (typeof titulo !== 'string' || titulo.trim() === '') return null;
  if (!('dados' in corpo)) return null;

  return { tipo: tipo as TipoWidgetIa, titulo: titulo.trim(), dados: corpo.dados };
}

/** `modelo.texto` é o id do modelo no Amazon Bedrock desde DEC-0099 (ex.:
 * `global.anthropic.claude-haiku-4-5-20251001-v1:0`); `modelo.voz` deixou de ser um
 * modelo em DEC-0100 e passou a ser o `VoiceId` do Amazon Polly (ex.: `Camila`) — o
 * nome do campo ficou para não quebrar `config.json` já gravado. Os dois seguem
 * validados só como string de propósito: o painel precisa poder trocar modelo e voz
 * sem esta função virar um portão que trava a troca; quem resolve o valor efetivo (com
 * fallback) é `lib/server/ia-bedrock.resolverModeloBedrock` e
 * `lib/server/ia-voz.resolverVozPolly`. */
export function validarConfigIa(corpo: unknown): IaConfig | null {
  if (!ehObjeto(corpo)) return null;

  const { provedor, modelo, instrucoes, dadosPermitidos, ligado, limiteTextoPorDia, limiteVozMinutosPorDia } = corpo;
  if (typeof provedor !== 'string') return null;
  if (!ehObjeto(modelo) || typeof modelo.texto !== 'string' || typeof modelo.voz !== 'string') return null;
  if (typeof instrucoes !== 'string') return null;
  if (typeof dadosPermitidos !== 'string') return null;
  if (typeof ligado !== 'boolean') return null;
  if (typeof limiteTextoPorDia !== 'number' || !Number.isFinite(limiteTextoPorDia) || limiteTextoPorDia < 0) return null;
  if (typeof limiteVozMinutosPorDia !== 'number' || !Number.isFinite(limiteVozMinutosPorDia) || limiteVozMinutosPorDia < 0) return null;

  return {
    provedor,
    modelo: { texto: modelo.texto, voz: modelo.voz },
    instrucoes,
    dadosPermitidos,
    ligado,
    limiteTextoPorDia,
    limiteVozMinutosPorDia,
  };
}
