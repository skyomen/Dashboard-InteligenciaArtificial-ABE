/**
 * Lógica de decisão de `POST /api/ia/perguntar` (DEC-0093), separada da rota HTTP
 * de propósito: fica testável direto (`node --import tsx --test`) sem precisar
 * construir um `NextRequest`/rodar o Next.js, e sem gastar token real — a chamada ao
 * Amazon Bedrock (DEC-0099) é injetável via `deps.responderComBedrock`.
 *
 * Resposta 200 sempre (nunca lança pra fora) — qualquer falha de rede/API vira
 * `tipo: 'indisponivel'`. Toda chamada grava uma linha de auditoria, inclusive as
 * que nunca chegam a chamar o Bedrock (sem_dado_carregado, indisponivel).
 */

import { lerCredenciaisBedrock, responderComBedrockTexto } from './ia-bedrock';
import { lerConfig, registrarLog, usoTextoHoje } from './ia-estado';
import { TEXTO_FORA_DE_ESCOPO, TEXTO_SEM_DADO_CARREGADO } from './ia-textos';
import type { PerguntarRequisicao, PerguntarResposta, TipoRespostaIa } from './ia-tipos';

export interface DependenciasPerguntar {
  /** Injetável para teste — por padrão, chama o Bedrock de verdade. */
  responderComBedrock?: typeof responderComBedrockTexto;
  agora?: () => Date;
}

export async function processarPergunta(requisicao: PerguntarRequisicao, deps: DependenciasPerguntar = {}): Promise<PerguntarResposta> {
  const responder = deps.responderComBedrock ?? responderComBedrockTexto;
  const agora = deps.agora ?? (() => new Date());
  const quando = agora().toISOString();

  const registrar = (resposta: string, tipo: TipoRespostaIa) =>
    registrarLog({
      conversaId: requisicao.conversaId,
      modo: requisicao.modo,
      pergunta: requisicao.mensagem,
      resposta,
      tipo,
      quando,
    });

  if (!requisicao.carteira) {
    await registrar(TEXTO_SEM_DADO_CARREGADO, 'sem_dado_carregado');
    return { resposta: TEXTO_SEM_DADO_CARREGADO, tipo: 'sem_dado_carregado' };
  }

  const config = await lerConfig();
  const credenciais = lerCredenciaisBedrock();

  // Kill switch OU sem credencial configurada: nunca deixa a rota derrubar com 500
  // por `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` vazias — trata como
  // indisponibilidade de produto.
  if (!config.ligado || !credenciais) {
    const resposta = !credenciais
      ? 'A assistente de IA ainda não foi configurada neste servidor (sem credencial).'
      : 'A assistente de IA está desligada no momento. Fale com o administrador do painel.';
    await registrar(resposta, 'indisponivel');
    return { resposta, tipo: 'indisponivel' };
  }

  const usoAtual = await usoTextoHoje(agora());
  if (usoAtual >= config.limiteTextoPorDia) {
    const resposta = 'O limite diário de perguntas para a assistente de IA foi atingido. Tente novamente amanhã.';
    await registrar(resposta, 'indisponivel');
    return { resposta, tipo: 'indisponivel' };
  }

  try {
    const { resposta, propostaWidget } = await responder({
      credenciais,
      config,
      mensagem: requisicao.mensagem,
      carteira: requisicao.carteira,
    });

    const tipo: TipoRespostaIa = resposta.trim() === TEXTO_FORA_DE_ESCOPO ? 'fora_de_escopo' : 'resposta';
    await registrar(resposta, tipo);
    return { resposta, tipo, ...(propostaWidget ? { propostaWidget } : {}) };
  } catch {
    const resposta = 'Não consegui falar com os servidores de IA agora. Tente novamente em instantes.';
    await registrar(resposta, 'indisponivel');
    return { resposta, tipo: 'indisponivel' };
  }
}
