/**
 * Textos fixos de fallback da feature de IA (DEC-0093) — EXATOS, não parafraseie.
 * `TEXTO_FORA_DE_ESCOPO` dobra como sentinela: o system prompt (`ia-instrucoes.ts`)
 * instrui o modelo a responder com esse texto, caractere por caractere, quando a
 * pergunta estiver fora do que ele consegue responder — e `ia-bedrock.ts` compara a
 * resposta final do modelo com esta constante pra decidir `tipo: 'fora_de_escopo'`
 * sem precisar de um campo de saída estruturado extra.
 */

export const TEXTO_FORA_DE_ESCOPO = 'Não tenho essa informação disponível no momento.';

export const TEXTO_SEM_DADO_CARREGADO = 'Estou aguardando meus servidores para buscar os dados.';
