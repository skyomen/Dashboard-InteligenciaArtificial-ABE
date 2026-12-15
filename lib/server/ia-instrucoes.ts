/**
 * Monta o system prompt / instructions enviado ao modelo — compartilhado entre o
 * modo texto (Amazon Bedrock/Claude Haiku via Converse API, `ia-bedrock.ts`) e o
 * modo voz (pipeline Amazon Transcribe → Bedrock/Claude Haiku → Amazon Polly,
 * `ia-voz.ts`), pra não divergir regra de negócio entre os dois modos (DEC-0093;
 * provedor migrado de OpenAI para Bedrock em DEC-0099).
 */

import { catalogoColunas, type ColunaCatalogo } from '../carteira-consulta';
import { TEXTO_FORA_DE_ESCOPO } from './ia-textos';
import type { CarteiraRequisicao, IaConfig } from './ia-tipos';

/** Data de hoje em São Paulo (dd/mm/aaaa), para a IA entender "este mês", "vencidos" etc. */
export function hojeEmSaoPaulo(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(agora);
}

function linhaCatalogo(coluna: ColunaCatalogo): string {
  const exemplos = coluna.exemplos ? ` — valores: ${coluna.exemplos.map((v) => `"${v}"`).join(', ')}` : '';
  return `- ${coluna.nome} (${coluna.tipo}${coluna.exemplos ? '' : `, ${coluna.valoresDistintos} valores diferentes`})${exemplos}`;
}

export function construirInstrucoesSistema(config: IaConfig, carteira: CarteiraRequisicao | null, agora: Date = new Date()): string {
  if (!carteira) {
    return [config.instrucoes, '', 'Nenhuma carteira foi carregada ainda nesta conversa — não há dado de cliente disponível.'].join('\n');
  }

  const linhas = carteira.linhas;
  const temLinhas = !!linhas && linhas.length > 0;

  return [
    config.instrucoes,
    '',
    `Dados que você pode usar: ${config.dadosPermitidos}`,
    '',
    `Hoje é ${hojeEmSaoPaulo(agora)} (horário de São Paulo).`,
    `Cliente atual: ${carteira.nomeCliente} (código ${carteira.codigoCliente}). Todos os dados abaixo são só deste cliente.`,
    `Métricas já calculadas da carteira deste cliente, as mesmas dos cards do dashboard (JSON): ${JSON.stringify(carteira.metricas)}`,
    ...(temLinhas
      ? [
          '',
          `A carteira é a consulta 749 (Delphi e, quando o cliente tem cadastro lá, o WEB), com ${linhas.length} linha(s). Colunas:`,
          ...catalogoColunas(linhas).map(linhaCatalogo),
          '',
          'Como ler estes dados:',
          '- Use a ferramenta consultar_carteira para qualquer pergunta sobre as linhas: filtrar, agrupar (datas por mês ou ano), contar, somar, média, mínimo, máximo, ranking ou listar linhas. Pode chamá-la mais de uma vez.',
          '- Um título pode aparecer em mais de uma linha. "Quantos títulos" é contar_titulos (igual ao card do dashboard); "quantas linhas" é contar_linhas.',
          '- Os valores de dinheiro estão em reais. Responda em R$ no formato brasileiro (ex.: R$ 1.234,56).',
          '- Datas estão em dd/mm/aaaa. Nos filtros de data, use esse formato.',
          '- A coluna Origem diz se a linha veio do Delphi ou do WEB. Posição, EMP e Remessa só existem no Delphi.',
        ]
      : ['', 'Não há linhas detalhadas disponíveis nesta conversa — só as métricas já agregadas acima.']),
    '',
    'Regras obrigatórias:',
    '- Responda só com base nos dados acima e no resultado das ferramentas disponíveis. Nunca invente números.',
    '- Nunca busque nem suponha dado novo fora do que foi fornecido nesta conversa (nenhuma consulta nova a banco nenhum).',
    `- Se a pergunta estiver fora do que você consegue responder com os dados e ferramentas disponíveis, responda EXATAMENTE e só com o texto: "${TEXTO_FORA_DE_ESCOPO}"`,
    '- Se a pergunta for ambígua (ex.: qual valor ou qual data), escolha a leitura mais provável, diga em uma frase qual usou e responda.',
    '- Use a ferramenta propor_widget quando a resposta ficar mais clara como um card, gráfico ou tabela novo — mas sempre feche com uma frase em texto resumindo o resultado para quem está perguntando.',
  ].join('\n');
}
