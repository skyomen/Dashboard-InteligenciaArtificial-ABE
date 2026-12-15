/**
 * Tipos locais do contrato `app/api/ia/*` (DEC-0093, PROJECT-DESIGN.md "IA
 * (texto e voz) da Central de Comando"). Definidos AQUI — nunca importados de
 * `app/api/ia/*` — porque aquela pasta é outra frente, implementada em
 * paralelo nesta mesma sessão; importar de lá quebraria o build deste lado
 * enquanto os arquivos ainda não existirem (ou ainda não baterem este
 * formato). Front-end e back-end precisam concordar neste shape por
 * convenção, não por import compartilhado.
 */

import type { LinhaCarteira, MetricasCarteira } from '@/lib/carteira-metricas';

export type ModoConversaIA = 'texto' | 'voz';

/**
 * Os 4 valores são ESTADOS DE UI, não códigos de erro HTTP — `POST
 * /api/ia/perguntar` sempre responde 200 (ver briefing da tarefa, passo 3).
 */
export type TipoRespostaIA = 'resposta' | 'sem_dado_carregado' | 'fora_de_escopo' | 'indisponivel';

export type TipoWidgetIA = 'kpi' | 'grafico' | 'tabela';

/** Corpo de `carteira` em `POST /api/ia/perguntar` e `POST /api/ia/voz/sessao` —
 * sempre a carteira já carregada em tela (DEC-0093 item 2), nunca uma consulta
 * nova. `null` quando nenhuma carteira foi carregada ainda. */
export interface CarteiraContextoIA {
  codigoCliente: string;
  nomeCliente: string;
  metricas: MetricasCarteira;
  linhas?: LinhaCarteira[];
}

/** Proposta de widget que a IA devolve junto da resposta, antes de confirmado.
 * `dados` é intencionalmente `unknown` aqui: o formato exato do conteúdo por
 * `tipo` ainda não está fechado do lado do back-end (outra frente, em
 * paralelo) — `lib/ia-widget-dados.ts` faz a leitura defensiva. */
export interface PropostaWidgetIA {
  tipo: TipoWidgetIA;
  titulo: string;
  dados: unknown;
}

export interface RespostaIA {
  resposta: string;
  tipo: TipoRespostaIA;
  propostaWidget?: PropostaWidgetIA;
}

export interface PerguntarRequestIA {
  mensagem: string;
  modo: ModoConversaIA;
  conversaId: string;
  carteira: CarteiraContextoIA | null;
}

/** Widget da IA já confirmado e posicionado — devolvido por `POST
 * /api/ia/widgets` (x/y/w/h calculados pelo servidor) e por `GET
 * /api/ia/widgets` na hidratação. */
export interface WidgetIA {
  id: string;
  tipo: TipoWidgetIA;
  titulo: string;
  dados: unknown;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CriarWidgetIARequest {
  tipo: TipoWidgetIA;
  titulo: string;
  dados: unknown;
}

/**
 * Os tipos de SESSÃO de voz (`SessaoVozIARequest`/`SessaoVozIAResposta`) foram
 * removidos em DEC-0100: `POST /api/ia/voz/sessao` emitia um client secret efêmero da
 * Realtime API da OpenAI (`{ value, expires_at, session }`) e não existe mais sessão
 * nenhuma para abrir.
 *
 * O contrato novo é de TURNO, e vive inteiro em `lib/ia-voz.ts` — perto da máquina de
 * estados V0..V10 que o consome, porque é um contrato de streaming NDJSON com upload
 * binário, não o JSON-entra/JSON-sai que o resto deste arquivo descreve. A rota é
 * `POST /api/ia/voz/turno`.
 */
