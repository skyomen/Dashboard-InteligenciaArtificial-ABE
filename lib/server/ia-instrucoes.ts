/**
 * Monta o system prompt / instructions enviado ao modelo — compartilhado entre o
 * modo texto (Amazon Bedrock/Claude Haiku via Converse API, `ia-bedrock.ts`) e o
 * modo voz (pipeline Amazon Transcribe → Bedrock/Claude Haiku → Amazon Polly,
 * `ia-voz.ts`), pra não divergir regra de negócio entre os dois modos (DEC-0093;
 * provedor migrado de OpenAI para Bedrock em DEC-0099).
 */

import { TEXTO_FORA_DE_ESCOPO } from './ia-textos';
import type { CarteiraRequisicao, IaConfig } from './ia-tipos';

export function construirInstrucoesSistema(config: IaConfig, carteira: CarteiraRequisicao | null): string {
  if (!carteira) {
    return [config.instrucoes, '', 'Nenhuma carteira foi carregada ainda nesta conversa — não há dado de cliente disponível.'].join('\n');
  }

  const linhas = carteira.linhas;

  return [
    config.instrucoes,
    '',
    `Dados que você pode usar: ${config.dadosPermitidos}`,
    '',
    `Cliente atual: ${carteira.nomeCliente} (código ${carteira.codigoCliente}).`,
    `Métricas já calculadas da carteira deste cliente (JSON): ${JSON.stringify(carteira.metricas)}`,
    linhas && linhas.length > 0
      ? `Também há ${linhas.length} linha(s) detalhada(s) disponível(is) — use a ferramenta recalcular_metricas para agrupar/filtrar por qualquer coluna delas.`
      : 'Não há linhas detalhadas disponíveis nesta conversa — só as métricas já agregadas acima.',
    '',
    'Regras obrigatórias:',
    '- Responda só com base nos dados acima e no resultado das ferramentas disponíveis. Nunca invente números.',
    '- Nunca busque nem suponha dado novo fora do que foi fornecido nesta conversa (nenhuma consulta nova a banco nenhum).',
    `- Se a pergunta estiver fora do que você consegue responder com os dados e ferramentas disponíveis, responda EXATAMENTE e só com o texto: "${TEXTO_FORA_DE_ESCOPO}"`,
    '- Use a ferramenta propor_widget quando a resposta ficar mais clara como um card, gráfico ou tabela novo — mas sempre feche com uma frase em texto resumindo o resultado para quem está perguntando.',
  ].join('\n');
}
