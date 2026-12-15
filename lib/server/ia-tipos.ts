/**
 * Tipos compartilhados do BACK-END da feature de IA (texto+voz) do dashboard de
 * carteira (DEC-0093). Contrato de API fechado — ver instruções da sessão que criou
 * este módulo. Usado pelas rotas em `app/api/ia/*` e pelos módulos server-only em
 * `lib/server/ia-*`; `lib/ia-validacao.ts` (puro, sem `fs`) também importa só os
 * tipos daqui (import type é apagado no build, não cria dependência de runtime
 * server-only).
 *
 * NOTA: este arquivo morava em `lib/ia-tipos.ts`, mas esse caminho colidiu com um
 * arquivo de MESMO NOME criado em paralelo por outra frente (front-end,
 * `app/configuracoes-ia/`+`components/configuracoes-ia/`+`lib/ia-cliente.ts`+
 * `lib/ia-widget-dados.ts`), que sobrescreveu o conteúdo original sem aviso prévio
 * no briefing desta tarefa ("você é o único agente trabalhando nestes arquivos
 * agora" não se confirmou). Pra não apagar o trabalho dessa outra frente nem
 * depender de um arquivo que ela está reescrevendo ao vivo, os tipos do back-end
 * foram movidos para cá (`lib/server/`, onde todo consumidor real já é
 * server-only mesmo). Os dois arquivos descrevem o MESMO contrato de rede
 * (DEC-0093) com nomes locais diferentes — isso é esperado e inofensivo (não há
 * import TypeScript atravessando fetch/HTTP), mas vale reconciliar os nomes algum
 * dia. Ver relatório final desta tarefa para mais contexto.
 */

import type { LinhaCarteira, MetricasCarteira } from '../carteira-metricas';

export type ModoConversa = 'texto' | 'voz';

export type TipoRespostaIa = 'resposta' | 'sem_dado_carregado' | 'fora_de_escopo' | 'indisponivel';

export type TipoWidgetIa = 'kpi' | 'grafico' | 'tabela';

/** Carteira do cliente já carregada pelo CLIENTE e enviada no corpo da requisição —
 * nunca buscada de novo no servidor (DEC-0093: sem sessão/estado de carteira no
 * servidor hoje). `metricas` é tipado como `unknown` no corpo bruto (o cliente manda
 * o shape real de `MetricasCarteira`), mas depois de validado (`lib/ia-validacao.ts`)
 * é tratado como `MetricasCarteira` nos módulos que calculam/leem com segurança. */
export interface CarteiraRequisicao {
  codigoCliente: string;
  nomeCliente: string;
  metricas: MetricasCarteira;
  /** `LinhaCarteira[]` cru, só quando o cliente manda — permite recálculo/agregação nova via `recalcular_metricas`. */
  linhas?: LinhaCarteira[];
}

export interface PerguntarRequisicao {
  mensagem: string;
  modo: ModoConversa;
  /** Gerado pelo cliente, agrupa o log — não é obrigatório no corpo de `/api/ia/voz/sessao`. */
  conversaId: string;
  carteira: CarteiraRequisicao | null;
}

export interface PropostaWidgetIa {
  tipo: TipoWidgetIa;
  titulo: string;
  dados: unknown;
}

export interface PerguntarResposta {
  resposta: string;
  tipo: TipoRespostaIa;
  propostaWidget?: PropostaWidgetIa;
}

/** Widget de IA confirmado e persistido (`POST/GET/DELETE /api/ia/widgets`) — tipo
 * próprio desta feature, não é o `Widget` de `lib/tipos-board.ts` (aquele é do board
 * "Minhas Visões", sistema órfão separado). */
export interface WidgetIa extends PropostaWidgetIa {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface IaConfig {
  /** Rótulo do provedor exibido/editável no painel. `'bedrock'` desde DEC-0099. */
  provedor: string;
  /**
   * `texto`: id do modelo no Amazon Bedrock usado pela Converse API (DEC-0099), ex.:
   * `global.anthropic.claude-haiku-4-5-20251001-v1:0` — quem resolve o valor efetivo
   * (com fallback para `BEDROCK_MODELO_ID`/padrão) é `ia-bedrock.resolverModeloBedrock`.
   *
   * `voz`: **não é mais um modelo** desde DEC-0100. O modo voz deixou de ter um modelo
   * próprio — quem pensa é o MESMO `modelo.texto` no Bedrock — e este campo passou a
   * guardar o `VoiceId` do Amazon Polly que LÊ a resposta em voz alta (ex.: `Camila`).
   * O nome do campo foi mantido para não quebrar `config.json` já gravado nem o
   * contrato de `PUT /api/ia/config`; quem resolve o valor efetivo, descartando o
   * `gpt-realtime-2.1` da era OpenAI, é `ia-voz.resolverVozPolly`.
   */
  modelo: { texto: string; voz: string };
  /** System prompt / comportamento. */
  instrucoes: string;
  /** Descrição textual do que a IA pode tocar. */
  dadosPermitidos: string;
  /** Kill switch. */
  ligado: boolean;
  /** Limite de PERGUNTAS por dia (modo texto). */
  limiteTextoPorDia: number;
  /** Limite de MINUTOS de voz por dia. */
  limiteVozMinutosPorDia: number;
}

/** Linha do log de auditoria (append-only em `data/ia/logs.jsonl`). Campos extras
 * em relação ao que `GET /api/ia/logs` expõe (`conversaId`, `metadados`) são uso
 * interno — a rota só devolve o subconjunto do contrato. */
export interface LogEntry {
  id: string;
  quando: string;
  modo: ModoConversa;
  pergunta: string;
  resposta: string;
  tipo: TipoRespostaIa;
  conversaId?: string;
  /** Uso interno: minutos de voz consumidos por um turno (segundos gravados pelo
   * operador + segundos sintetizados pelo Polly), que é o que alimenta
   * `limiteVozMinutosPorDia`. Desde DEC-0100 é uso MEDIDO, não reserva — ver
   * `lib/server/ia-voz.ts`. Nunca exposto por `GET /api/ia/logs`. */
  metadados?: { minutosConcedidos?: number };
}

/** Item exposto em `GET /api/ia/logs` → `conversas` (subconjunto de `LogEntry`). */
export interface LogConversaExposta {
  id: string;
  quando: string;
  modo: ModoConversa;
  pergunta: string;
  resposta: string;
  tipo: TipoRespostaIa;
}

export interface PerguntaSemResposta {
  pergunta: string;
  quando: string;
  vezes: number;
}

export interface LogsPaginados {
  conversas: LogConversaExposta[];
  proximoCursor: string | null;
  perguntasSemResposta: PerguntaSemResposta[];
}
