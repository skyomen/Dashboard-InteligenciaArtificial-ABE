/**
 * Única porta de leitura/escrita de `data/ia/*` (DEC-0093) — config, widgets e log
 * de auditoria da feature de IA. Nenhuma rota lê/escreve esses arquivos direto;
 * todas passam por aqui. `data/ia/` fica fora do git (ver `.gitignore`).
 *
 * Sem Supabase, sem login de usuário nesta feature (decisão já fechada) — por isso
 * JSON em disco em vez de uma tabela. Concorrência de escrita é só uma fila em
 * memória por arquivo (não precisa de lock de arquivo de verdade: um único processo
 * Node, poucas escritas, nenhuma delas de alto throughput).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { MODELO_BEDROCK_PADRAO } from './ia-bedrock';
import type { IaConfig, LogConversaExposta, LogEntry, LogsPaginados, PerguntaSemResposta, WidgetIa } from './ia-tipos';

// `IA_DADOS_DIR_TESTE` só existe pra teste (`lib/server/ia-estado.test.ts`) apontar
// pra uma pasta temporária isolada, sem precisar de `process.chdir()` (efeito
// colateral global no processo) nem de mock de `fs` inteiro. Nunca definida fora
// de teste.
const PASTA_DADOS_IA = process.env.IA_DADOS_DIR_TESTE?.trim() || path.join(process.cwd(), 'data', 'ia');
const CAMINHO_CONFIG = path.join(PASTA_DADOS_IA, 'config.json');
const CAMINHO_WIDGETS = path.join(PASTA_DADOS_IA, 'widgets.json');
const CAMINHO_LOGS = path.join(PASTA_DADOS_IA, 'logs.jsonl');

const TAMANHO_PAGINA_LOGS = 20;
const LIMITE_PERGUNTAS_SEM_RESPOSTA = 20;

export const CONFIG_PADRAO: IaConfig = {
  // Texto e voz rodam os dois na AWS desde DEC-0100: Bedrock no texto, e no voz o
  // trio Transcribe -> Bedrock -> Polly. Um provedor só.
  provedor: 'bedrock',
  // `texto`: id do modelo no Bedrock. `BEDROCK_MODELO_ID` só SEMEIA este padrão na
  // primeira criação de `config.json`; depois disso quem manda é o painel
  // (`PUT /api/ia/config`), e `ia-bedrock.resolverModeloBedrock` é quem lê os dois.
  //
  // `voz` NÃO é mais um modelo: desde DEC-0100 é o `VoiceId` da voz do Amazon Polly
  // que lê a resposta em voz alta. 'Camila' (pt-BR) literal aqui, e não importado de
  // `ia-voz.ts` (`VOZ_POLLY_PADRAO`), porque aquele módulo importa ESTE — o import de
  // volta fecharia um ciclo logo na avaliação deste objeto. Quem resolve o valor
  // efetivo, inclusive descartando o `gpt-realtime-2.1` ainda gravado em
  // `config.json` de instalações antigas, é `ia-voz.resolverVozPolly`.
  modelo: { texto: process.env.BEDROCK_MODELO_ID?.trim() || MODELO_BEDROCK_PADRAO, voz: 'Camila' },
  instrucoes:
    'Você é a assistente de IA do dashboard de carteira do Grupo ABE. Responda de forma curta, direta ' +
    'e em português do Brasil, só com base nos dados da carteira já carregada nesta conversa.',
  dadosPermitidos:
    'Métricas e linhas da carteira do cliente já carregada na tela (saldo devedor, valor pago, ' +
    'distribuição por posição e demais colunas da consulta 749) — nada além disso.',
  ligado: true,
  limiteTextoPorDia: 200,
  limiteVozMinutosPorDia: 30,
};

/** Fila simples em memória: serializa as tarefas passadas a `enfileirar`, uma de
 * cada vez, na ordem de chegada — inclusive se uma tarefa anterior rejeitar. */
function criarFila() {
  let ultima: Promise<void> = Promise.resolve();

  return function enfileirar<T>(tarefa: () => Promise<T>): Promise<T> {
    const resultado = ultima.then(tarefa, tarefa);
    ultima = resultado.then(
      () => undefined,
      () => undefined,
    );
    return resultado;
  };
}

const enfileirarConfig = criarFila();
const enfileirarWidgets = criarFila();
const enfileirarLogs = criarFila();

async function garantirPasta(): Promise<void> {
  await fs.mkdir(PASTA_DADOS_IA, { recursive: true });
}

function ehErroArquivoAusente(erro: unknown): boolean {
  return typeof erro === 'object' && erro !== null && (erro as NodeJS.ErrnoException).code === 'ENOENT';
}

async function lerJson<T>(caminho: string): Promise<T | null> {
  try {
    const conteudo = await fs.readFile(caminho, 'utf8');
    return JSON.parse(conteudo) as T;
  } catch (erro) {
    if (ehErroArquivoAusente(erro)) return null;
    // JSON corrompido ou outro erro de leitura: trata como "ausente" (nunca derruba
    // a rota por arquivo ruim) — quem chama decide o valor padrão.
    console.warn(`[ia-estado] Falha lendo ${caminho}:`, erro);
    return null;
  }
}

async function escreverJson(caminho: string, dados: unknown): Promise<void> {
  await garantirPasta();
  await fs.writeFile(caminho, JSON.stringify(dados, null, 2), 'utf8');
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

/** Cria `config.json` com valores padrão na primeira leitura se o arquivo não
 * existir — a rota nunca quebra por arquivo ausente. */
export async function lerConfig(): Promise<IaConfig> {
  return enfileirarConfig(async () => {
    const existente = await lerJson<IaConfig>(CAMINHO_CONFIG);
    if (existente) return existente;

    await escreverJson(CAMINHO_CONFIG, CONFIG_PADRAO);
    return CONFIG_PADRAO;
  });
}

export async function salvarConfig(novaConfig: IaConfig): Promise<IaConfig> {
  return enfileirarConfig(async () => {
    await escreverJson(CAMINHO_CONFIG, novaConfig);
    return novaConfig;
  });
}

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

export async function listarWidgets(): Promise<WidgetIa[]> {
  return enfileirarWidgets(async () => (await lerJson<WidgetIa[]>(CAMINHO_WIDGETS)) ?? []);
}

export async function adicionarWidget(widget: Omit<WidgetIa, 'id'>): Promise<WidgetIa> {
  return enfileirarWidgets(async () => {
    const atuais = (await lerJson<WidgetIa[]>(CAMINHO_WIDGETS)) ?? [];
    const novo: WidgetIa = { id: crypto.randomUUID(), ...widget };
    await escreverJson(CAMINHO_WIDGETS, [...atuais, novo]);
    return novo;
  });
}

/** `true` se removeu algo; `false` se o id não existia (idempotente — a rota ainda
 * responde 204 nos dois casos, ver `app/api/ia/widgets/[id]/route.ts`). */
export async function removerWidget(id: string): Promise<boolean> {
  return enfileirarWidgets(async () => {
    const atuais = (await lerJson<WidgetIa[]>(CAMINHO_WIDGETS)) ?? [];
    const restantes = atuais.filter((widget) => widget.id !== id);
    if (restantes.length === atuais.length) return false;

    await escreverJson(CAMINHO_WIDGETS, restantes);
    return true;
  });
}

// ---------------------------------------------------------------------------
// Log de auditoria (append-only, logs.jsonl)
// ---------------------------------------------------------------------------

async function lerTodasAsLinhasDeLog(): Promise<LogEntry[]> {
  let conteudo: string;
  try {
    conteudo = await fs.readFile(CAMINHO_LOGS, 'utf8');
  } catch (erro) {
    if (ehErroArquivoAusente(erro)) return [];
    throw erro;
  }

  const entradas: LogEntry[] = [];
  for (const linha of conteudo.split('\n')) {
    if (linha.trim() === '') continue;
    try {
      entradas.push(JSON.parse(linha) as LogEntry);
    } catch {
      console.warn('[ia-estado] Linha corrompida em logs.jsonl ignorada.');
    }
  }
  return entradas;
}

/** Grava uma linha no log — OBRIGATÓRIO em toda chamada de `/perguntar` e em toda
 * emissão (ou recusa) de sessão de voz, independente do `tipo` resultante. */
export async function registrarLog(entrada: Omit<LogEntry, 'id'>): Promise<LogEntry> {
  return enfileirarLogs(async () => {
    await garantirPasta();
    const completa: LogEntry = { id: crypto.randomUUID(), ...entrada };
    await fs.appendFile(CAMINHO_LOGS, `${JSON.stringify(completa)}\n`, 'utf8');
    return completa;
  });
}

function paraConversaExposta(entrada: LogEntry): LogConversaExposta {
  const { id, quando, modo, pergunta, resposta, tipo } = entrada;
  return { id, quando, modo, pergunta, resposta, tipo };
}

/** Paginação simples por cursor opaco (o `id` do último item da página anterior) —
 * mais recente primeiro. */
export async function lerLogsPaginado(cursor: string | null): Promise<Pick<LogsPaginados, 'conversas' | 'proximoCursor'>> {
  const todas = await lerTodasAsLinhasDeLog();
  const decrescente = [...todas].reverse();

  let inicio = 0;
  if (cursor) {
    const indice = decrescente.findIndex((entrada) => entrada.id === cursor);
    inicio = indice >= 0 ? indice + 1 : 0;
  }

  const pagina = decrescente.slice(inicio, inicio + TAMANHO_PAGINA_LOGS);
  const haProximaPagina = inicio + TAMANHO_PAGINA_LOGS < decrescente.length;
  const proximoCursor = haProximaPagina ? (pagina[pagina.length - 1]?.id ?? null) : null;

  return { conversas: pagina.map(paraConversaExposta), proximoCursor };
}

/** Agrupa, por texto normalizado da pergunta, toda entrada cujo `tipo` não foi
 * `'resposta'` (ou seja: a IA não respondeu de fato — carteira ausente, fora do
 * escopo, ou indisponível) — ajuda o operador a ver padrão do que a IA não dá
 * conta hoje. */
export async function lerPerguntasSemResposta(limite: number = LIMITE_PERGUNTAS_SEM_RESPOSTA): Promise<PerguntaSemResposta[]> {
  const todas = await lerTodasAsLinhasDeLog();
  const porPergunta = new Map<string, PerguntaSemResposta>();

  for (const entrada of todas) {
    if (entrada.tipo === 'resposta') continue;
    const chave = entrada.pergunta.trim().toLowerCase();
    if (chave === '') continue;

    const atual = porPergunta.get(chave);
    if (atual) {
      atual.vezes += 1;
      if (entrada.quando > atual.quando) atual.quando = entrada.quando;
    } else {
      porPergunta.set(chave, { pergunta: entrada.pergunta, quando: entrada.quando, vezes: 1 });
    }
  }

  return Array.from(porPergunta.values())
    .sort((a, b) => b.vezes - a.vezes)
    .slice(0, limite);
}

/** Início do dia corrente (fuso do servidor) em ISO — mesmo formato de
 * `new Date().toISOString()`, então a comparação lexicográfica com `LogEntry.quando`
 * é válida. */
function inicioDoDiaIso(agora: Date): string {
  return new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).toISOString();
}

/** Quantas perguntas em modo texto já consumiram cota HOJE — só conta tentativas que
 * de fato chamaram o Bedrock (`resposta`/`fora_de_escopo`); `sem_dado_carregado` e
 * `indisponivel` nunca chamaram a API, não devem contar contra o limite. */
export async function usoTextoHoje(agora: Date = new Date()): Promise<number> {
  const todas = await lerTodasAsLinhasDeLog();
  const inicio = inicioDoDiaIso(agora);
  return todas.filter(
    (entrada) => entrada.modo === 'texto' && entrada.quando >= inicio && (entrada.tipo === 'resposta' || entrada.tipo === 'fora_de_escopo'),
  ).length;
}

/** Minutos de voz usados HOJE — soma `metadados.minutosConcedidos` dos turnos
 * concluídos. Desde DEC-0100 esse número é uso MEDIDO, não reserva: cada turno grava
 * os segundos que o operador falou mais os segundos que o Polly sintetizou (ver
 * `lib/server/ia-voz.ts`). Antes disso era impossível medir — a conversa acontecia
 * direto entre o navegador e a OpenAI, fora do alcance deste servidor, e cada token
 * emitido reservava 10 minutos em bloco. */
export async function usoVozMinutosHoje(agora: Date = new Date()): Promise<number> {
  const todas = await lerTodasAsLinhasDeLog();
  const inicio = inicioDoDiaIso(agora);
  return todas
    .filter((entrada) => entrada.modo === 'voz' && entrada.quando >= inicio && entrada.tipo === 'resposta')
    .reduce((soma, entrada) => soma + (entrada.metadados?.minutosConcedidos ?? 0), 0);
}

/** Só para teste: caminho da pasta de dados, pra apontar `process.cwd()`/mocks pra
 * uma pasta temporária sem reescrever todos os caminhos aqui. */
export const _CAMINHOS_INTERNOS = { PASTA_DADOS_IA, CAMINHO_CONFIG, CAMINHO_WIDGETS, CAMINHO_LOGS };
