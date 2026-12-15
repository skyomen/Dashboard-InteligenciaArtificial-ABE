/**
 * Modo TEXTO da feature de IA (DEC-0093), agora sobre **Amazon Bedrock** por mandato
 * do TI (DEC-0099): `bedrock-runtime`, região `sa-east-1`, modelo
 * `global.anthropic.claude-haiku-4-5-20251001-v1:0`, chamada pela **Converse API**
 * (não InvokeModel), autenticação por par AWS Access Key ID + Secret Access Key.
 * Substitui `lib/server/ia-openai.ts` (Chat Completions da OpenAI), mantendo o mesmo
 * contrato de injeção: `ia-perguntar.ts` recebe esta função por parâmetro, com um
 * default — testes passam um mock e nunca gastam token real.
 *
 * ---------------------------------------------------------------------------
 * SHAPE REAL DA CONVERSE API — confirmado em dezembro/2026 via WebFetch na
 * documentação oficial da AWS:
 *   - https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html
 *   - https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ContentBlock.html
 *   - https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ToolConfiguration.html
 * e conferido contra os tipos do SDK instalado (`@aws-sdk/client-bedrock-runtime`
 * 3.1189.0, `dist-types/models/models_0.d.ts` e `dist-types/models/enums.d.ts`).
 *
 *   POST /model/{modelId}/converse
 *   {
 *     "system":   [ { "text": "<system prompt>" } ],            // topo, NÃO é mensagem
 *     "messages": [ { "role": "user"|"assistant", "content": [ ContentBlock, ... ] } ],
 *     "toolConfig": {
 *       "tools": [ { "toolSpec": { "name", "description",
 *                                  "inputSchema": { "json": <JSON Schema> } } } ],
 *       "toolChoice": { "auto": {} }
 *     },
 *     "inferenceConfig": { "maxTokens", "temperature", "topP", "stopSequences" }
 *   }
 *   -> 200 {
 *     "output": { "message": { "role": "assistant", "content": [ ContentBlock, ... ] } },
 *     "stopReason": "end_turn" | "tool_use" | "max_tokens" | "stop_sequence" |
 *                   "guardrail_intervened" | "content_filtered" |
 *                   "malformed_model_output" | "malformed_tool_use" |
 *                   "model_context_window_exceeded",
 *     "usage": { "inputTokens", "outputTokens", "totalTokens" },
 *     "metrics": { "latencyMs" }
 *   }
 *
 * `ContentBlock` é UNION (um único membro por bloco). Os três que importam aqui:
 *   { "text": "..." }
 *   { "toolUse":    { "toolUseId", "name", "input": <objeto JÁ parseado> } }
 *   { "toolResult": { "toolUseId", "content": [ { "json": <objeto> } ],
 *                     "status": "success" | "error" } }
 *
 * ---------------------------------------------------------------------------
 * MAPEAMENTO DO TOOL-CALLING (OpenAI Chat Completions -> Converse):
 *
 *   system como `messages[0] {role:'system'}`  ->  campo `system: [{ text }]` no topo
 *   `{ role:'user', content: '<string>' }`     ->  `{ role:'user', content: [{ text }] }`
 *   `tools: [{type:'function', function:{name,description,parameters}}]`
 *                                              ->  `toolConfig.tools: [{ toolSpec:
 *                                                  { name, description,
 *                                                    inputSchema: { json: parameters } } }]`
 *   `tool_choice: 'auto'`                      ->  `toolConfig.toolChoice: { auto: {} }`
 *   `message.tool_calls[]` (+ `finish_reason`) ->  blocos `toolUse` no
 *                                                  `output.message.content`, sinalizados
 *                                                  por `stopReason === 'tool_use'`
 *   `chamada.function.arguments` (string JSON) ->  `toolUse.input` JÁ É OBJETO (por isso
 *                                                  `executarFerramenta` aceita os dois)
 *   N mensagens `{ role:'tool', tool_call_id }` ->  UMA mensagem `{ role:'user' }` com um
 *                                                  bloco `toolResult` por chamada: o
 *                                                  Claude exige que todo `toolUseId` do
 *                                                  turno seja respondido de uma vez, na
 *                                                  mensagem imediatamente seguinte
 *   ecoar `message` do assistente no histórico ->  idem: empurra `output.message` inteira
 *                                                  (com os blocos `toolUse`) de volta
 *
 * O resto do comportamento é o de antes: no máximo `MAX_RODADAS_FERRAMENTA` idas e
 * voltas de ferramenta, e fallback honesto (`TEXTO_FORA_DE_ESCOPO`) se o modelo nunca
 * fechar com texto.
 */

import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import type { ContentBlock, ConverseCommandInput, ConverseCommandOutput, Message, ToolResultContentBlock } from '@aws-sdk/client-bedrock-runtime';
import { construirInstrucoesSistema } from './ia-instrucoes';
import { TEXTO_FORA_DE_ESCOPO } from './ia-textos';
import { executarFerramenta, ferramentasBedrock } from './ia-ferramentas';
import type { CarteiraRequisicao, IaConfig, PropostaWidgetIa } from './ia-tipos';

/** Teto de idas-e-voltas de ferramenta por pergunta — evita loop infinito se o
 * modelo insistir em chamar ferramenta sem nunca fechar com texto. */
const MAX_RODADAS_FERRAMENTA = 4;

/** Resposta de chat curta, como manda a instrução do sistema — teto só pra não
 * deixar uma resposta fugir do orçamento de token. */
const MAX_TOKENS_RESPOSTA = 1024;

/** Dado financeiro: a resposta tem que ser reprodutível, não criativa. */
const TEMPERATURA = 0;

/** Modelo e região fechados por DEC-0099 (ficha de configuração do TI). */
export const MODELO_BEDROCK_PADRAO = 'global.anthropic.claude-haiku-4-5-20251001-v1:0';
export const REGIAO_BEDROCK_PADRAO = 'sa-east-1';

export interface CredenciaisBedrock {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

/**
 * Lê o par de credenciais AWS do ambiente. `null` quando falta qualquer uma das
 * duas — quem chama (`ia-perguntar.ts`) trata isso como indisponibilidade de
 * produto, nunca como 500. Região tem default (`sa-east-1`, DEC-0099) porque é
 * decisão de arquitetura, não segredo; as duas chaves não têm default nenhum.
 *
 * Os nomes são os padrão da AWS de propósito (`AWS_ACCESS_KEY_ID`,
 * `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`): mesmo assim as credenciais são passadas
 * EXPLICITAMENTE ao cliente, para a ausência delas virar uma recusa clara aqui em
 * vez de o SDK sair procurando credencial em perfil/metadata da máquina.
 */
export function lerCredenciaisBedrock(ambiente: NodeJS.ProcessEnv = process.env): CredenciaisBedrock | null {
  const accessKeyId = ambiente.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = ambiente.AWS_SECRET_ACCESS_KEY?.trim();
  if (!accessKeyId || !secretAccessKey) return null;

  return { accessKeyId, secretAccessKey, region: ambiente.AWS_REGION?.trim() || REGIAO_BEDROCK_PADRAO };
}

/**
 * Qual `modelId` vai na chamada. Quem manda é `config.modelo.texto` (editável no
 * painel, DEC-0093 item 7) — mas só quando ele parece um id de Bedrock (todo id/ARN
 * de Bedrock tem ponto: `global.anthropic.claude-...`, `anthropic.claude-...`).
 * Config antiga de quando isto rodava na OpenAI (`gpt-4o-mini`, sem ponto) já está
 * gravada em `data/ia/config.json` de instalações existentes e faria toda chamada
 * morrer em `ValidationException`; nesse caso cai no `BEDROCK_MODELO_ID` do ambiente
 * e, por fim, no padrão de DEC-0099.
 */
export function resolverModeloBedrock(config: IaConfig, ambiente: NodeJS.ProcessEnv = process.env): string {
  const doConfig = config.modelo?.texto?.trim();
  if (doConfig && doConfig.includes('.')) return doConfig;

  return ambiente.BEDROCK_MODELO_ID?.trim() || MODELO_BEDROCK_PADRAO;
}

/** Uma chamada à Converse API. Existe como tipo próprio pra poder ser injetada em
 * teste sem subir cliente, rede nem credencial de verdade. */
export type ChamarConverse = (entrada: ConverseCommandInput) => Promise<ConverseCommandOutput>;

export interface ParametrosRespostaTexto {
  credenciais: CredenciaisBedrock;
  config: IaConfig;
  mensagem: string;
  carteira: CarteiraRequisicao;
  /** Injetável só para teste — por padrão abre um `BedrockRuntimeClient` de verdade. */
  chamarConverse?: ChamarConverse;
}

export interface ResultadoRespostaTexto {
  resposta: string;
  propostaWidget?: PropostaWidgetIa;
}

function criarChamadaConverse(credenciais: CredenciaisBedrock): ChamarConverse {
  const cliente = new BedrockRuntimeClient({
    region: credenciais.region,
    credentials: { accessKeyId: credenciais.accessKeyId, secretAccessKey: credenciais.secretAccessKey },
  });

  return (entrada) => cliente.send(new ConverseCommand(entrada));
}

/** Junta os blocos de texto da resposta do modelo. Claude pode devolver texto E
 * `toolUse` no mesmo turno; aqui só interessa o texto. */
function textoDosBlocos(blocos: ContentBlock[]): string {
  return blocos
    .flatMap((bloco) => (typeof bloco.text === 'string' ? [bloco.text] : []))
    .join('\n')
    .trim();
}

export async function responderComBedrockTexto(params: ParametrosRespostaTexto): Promise<ResultadoRespostaTexto> {
  const chamarConverse = params.chamarConverse ?? criarChamadaConverse(params.credenciais);
  const modelId = resolverModeloBedrock(params.config);

  const mensagens: Message[] = [{ role: 'user', content: [{ text: params.mensagem }] }];

  let propostaWidget: PropostaWidgetIa | undefined;
  // Montado uma vez só: o catálogo de colunas percorre todas as linhas da carteira.
  const instrucoesSistema = construirInstrucoesSistema(params.config, params.carteira);

  for (let rodada = 0; rodada < MAX_RODADAS_FERRAMENTA; rodada++) {
    const resposta = await chamarConverse({
      modelId,
      system: [{ text: instrucoesSistema }],
      messages: mensagens,
      toolConfig: { tools: ferramentasBedrock(), toolChoice: { auto: {} } },
      inferenceConfig: { maxTokens: MAX_TOKENS_RESPOSTA, temperature: TEMPERATURA },
    });

    const mensagemModelo = resposta.output?.message;
    if (!mensagemModelo) break;

    const blocos = mensagemModelo.content ?? [];
    const chamadasFerramenta = blocos.flatMap((bloco) => (bloco.toolUse ? [bloco.toolUse] : []));

    if (resposta.stopReason !== 'tool_use' || chamadasFerramenta.length === 0) {
      return { resposta: textoDosBlocos(blocos) || TEXTO_FORA_DE_ESCOPO, propostaWidget };
    }

    // Eco obrigatório: o turno do assistente (com os blocos `toolUse`) precisa voltar
    // no histórico antes dos `toolResult`, senão o Claude recusa a próxima chamada.
    mensagens.push({ role: mensagemModelo.role ?? 'assistant', content: blocos });

    const blocosResultado: ContentBlock[] = [];
    for (const chamada of chamadasFerramenta) {
      const resultado = executarFerramenta(chamada.name ?? '', chamada.input, params.carteira);

      if (chamada.name === 'propor_widget' && 'tipo' in resultado) {
        propostaWidget = resultado;
      }

      // `json` é tipado como `DocumentType` (JSON recursivo) pelo SDK, e
      // `PropostaWidgetIa.dados` é `unknown` por contrato (DEC-0093) — o cast é só
      // pra atravessar essa diferença; o valor já é JSON serializável por construção.
      const conteudo: ToolResultContentBlock[] = [{ json: resultado } as unknown as ToolResultContentBlock];

      blocosResultado.push({
        toolResult: {
          toolUseId: chamada.toolUseId,
          content: conteudo,
          status: 'erro' in resultado ? 'error' : 'success',
        },
      });
    }

    // Todos os `toolUseId` do turno respondidos numa única mensagem de usuário.
    mensagens.push({ role: 'user', content: blocosResultado });
  }

  // Esgotou as rodadas de ferramenta sem o modelo fechar com texto — melhor
  // devolver o fallback honesto do que travar a resposta.
  return { resposta: TEXTO_FORA_DE_ESCOPO, propostaWidget };
}
