/**
 * Tipos locais do contrato `app/api/ia/*` (ver PASSO 2 do despacho da estação 7).
 *
 * A pasta `app/api/ia` é outra frente, em paralelo — estes tipos NUNCA importam
 * de `app/api/ia/*` nem de `lib/server/ia-*` (import direto criaria uma
 * dependência de build contra código que, de um `pnpm dev` pro outro, pode
 * nem existir ainda). Ainda assim, nesta máquina as rotas já estavam no
 * disco quando este despacho rodou — `requisicoes.ts` foi conferido contra o
 * JSON real que elas devolvem (leitura, não import) para não quebrar em
 * runtime contra o que está rodando de verdade. Por isso o shape abaixo já
 * reflete esse contrato real, com duas lacunas conhecidas que a API de hoje
 * não cobre (documentadas campo a campo): não há uso corrente por limite
 * (`GET /api/ia/config` só devolve o TETO configurável, não quanto já foi
 * usado) e não há identidade de operador em lugar nenhum do app
 * (`DEC-0088` revogou autenticação por usuário — não é uma omissão desta
 * tela, é a arquitetura inteira sem login).
 */

export type CanalConversa = 'texto' | 'voz';

/**
 * `GET /api/ia/config` / corpo de `PUT /api/ia/config`.
 *
 * `dadosPermitidos` é texto livre (uma descrição do que a IA pode tocar), não
 * uma lista fixa de permissões — o protótipo v2 mostrava 3 checkboxes
 * sintéticos para essa seção, mas o contrato real guarda uma frase só; ver
 * divergência registrada no relatório final deste despacho.
 */
export interface ConfigIa {
  provedor: string;
  modelo: { texto: string; voz: string };
  /** Instrução fixa / comportamento (system prompt). */
  instrucoes: string;
  dadosPermitidos: string;
  /** Kill switch. */
  ligado: boolean;
  /** Teto de perguntas por dia, modo texto. A API de hoje não devolve quanto já foi usado. */
  limiteTextoPorDia: number;
  /** Teto de minutos de voz por dia. A API de hoje não devolve quanto já foi usado. */
  limiteVozMinutosPorDia: number;
}

/** Como a IA respondeu (ou não) a uma pergunta — define o selo da linha/cartão. */
export type ResultadoResposta = 'resposta' | 'sem_dado_carregado' | 'fora_de_escopo' | 'indisponivel';

export interface ConversaLog {
  id: string;
  /** ISO 8601. */
  quando: string;
  canal: CanalConversa;
  pergunta: string;
  resposta: string;
  resultado: ResultadoResposta;
}

/** Agregado por pergunta (não por conversa) — sem `canal`: o agregado soma as duas vias. */
export interface PerguntaSemResposta {
  pergunta: string;
  vezes: number;
  /** ISO 8601 — a ocorrência mais recente. */
  quando: string;
}

/** `GET /api/ia/logs?cursor=`. */
export interface LogsIaResposta {
  conversas: ConversaLog[];
  proximoCursor: string | null;
  perguntasSemResposta: PerguntaSemResposta[];
}

/** `POST /api/ia/config/entrar`. */
export interface EntrarIaCorpo {
  senha: string;
}
