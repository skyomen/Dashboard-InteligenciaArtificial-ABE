/**
 * Ferramentas (`recalcular_metricas`, `propor_widget`) expostas ao modelo de IA —
 * DEFINIÇÃO E EXECUÇÃO compartilhadas entre o modo texto (`ia-bedrock.ts`) e o modo
 * voz (`lib/server/ia-voz.ts`): mesma validação, sem duplicar lógica (DEC-0093).
 *
 * Desde DEC-0100 há UMA tradução só, `ferramentasBedrock()`, porque há um provedor só:
 * o modo voz deixou de ser a Realtime API da OpenAI (que exigia o formato
 * `{ type: 'function', ... }` da função `ferramentasRealtime()`, removida junto) e
 * passou a chamar o MESMO `responderComBedrockTexto` do texto, que já embrulha estas
 * definições em `{ toolSpec: { ..., inputSchema: { json } } }` da Converse API. Voz e
 * texto não têm mais como divergir de ferramenta: é literalmente a mesma chamada.
 *
 * As duas só operam sobre `carteira.linhas`/`carteira.metricas` JÁ recebidos no
 * corpo da requisição — nunca buscam dado novo (nunca tocam `mssql`,
 * `ABEWEB_DB_*`/`ABEDELPHI_DB_*`). `encontrarChave`/`paraNumeroBr` vêm de
 * `lib/carteira-metricas.ts` (única fonte de cálculo monetário da carteira,
 * DEC-0088) — não reimplementa parsing de número pt-BR nem busca de coluna aqui.
 */

import type { Tool, ToolInputSchema } from '@aws-sdk/client-bedrock-runtime';
import { encontrarChave, paraNumeroBr } from '../carteira-metricas';
import type { CarteiraRequisicao, PropostaWidgetIa, TipoWidgetIa } from './ia-tipos';

const TIPOS_WIDGET_VALIDOS: TipoWidgetIa[] = ['kpi', 'grafico', 'tabela'];

interface DefinicaoFerramenta {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

const DEFINICAO_RECALCULAR_METRICAS: DefinicaoFerramenta = {
  name: 'recalcular_metricas',
  description:
    'Agrupa e soma os dados da carteira JÁ enviada nesta conversa (nunca busca dado novo em banco nenhum). ' +
    'Use para responder perguntas que exigem agrupar por um campo diferente de "posição" (ex.: UF, vencimento, ' +
    'tipo de título) ou aplicar um filtro simples sobre as linhas da carteira.',
  parameters: {
    type: 'object',
    properties: {
      agrupamento: {
        type: 'string',
        description: 'Nome (ou parte do nome) da coluna da carteira para agrupar, ex.: "posição", "UF", "vencimento".',
      },
      filtro: {
        type: 'object',
        description: 'Filtro opcional: só conta linhas cuja coluna "campo" contenha o texto "valor" (case-insensitive).',
        properties: {
          campo: { type: 'string' },
          valor: { type: 'string' },
        },
        required: ['campo', 'valor'],
      },
    },
    required: ['agrupamento'],
  },
};

const DEFINICAO_PROPOR_WIDGET: DefinicaoFerramenta = {
  name: 'propor_widget',
  description:
    'Propõe um widget novo (kpi, gráfico ou tabela) para o dashboard, formatado a partir de dados já calculados ' +
    'nesta conversa (diretamente da carteira ou do resultado de recalcular_metricas). Não salva nada no servidor — ' +
    'só devolve uma prévia para o usuário aprovar depois.',
  parameters: {
    type: 'object',
    properties: {
      tipo: { type: 'string', enum: TIPOS_WIDGET_VALIDOS },
      titulo: { type: 'string' },
      dados: { description: 'Dados já calculados para exibir no widget (números, séries, linhas de tabela etc.).' },
    },
    required: ['tipo', 'titulo', 'dados'],
  },
};

/** Tradução das definições para o `toolConfig.tools` da Converse API (DEC-0099):
 * `{ toolSpec: { name, description, inputSchema: { json: <JSON Schema> } } }`. O cast
 * é só porque o SDK tipa `json` como `DocumentType` (JSON recursivo) e as definições
 * aqui são `Record<string, unknown>` — o conteúdo é o mesmo JSON Schema dos dois lados. */
function paraToolSpec(definicao: DefinicaoFerramenta): Tool {
  return {
    toolSpec: {
      name: definicao.name,
      description: definicao.description,
      inputSchema: { json: definicao.parameters } as ToolInputSchema,
    },
  };
}

export function ferramentasBedrock(): Tool[] {
  return [paraToolSpec(DEFINICAO_RECALCULAR_METRICAS), paraToolSpec(DEFINICAO_PROPOR_WIDGET)];
}

export interface GrupoRecalculado {
  chave: string;
  quantidade: number;
  valorSaldo: number;
  valorPago: number;
}

export interface ResultadoRecalculo {
  agrupamento: string;
  grupos: GrupoRecalculado[];
}

export interface ErroFerramenta {
  erro: string;
}

export interface ParametrosRecalculo {
  agrupamento: string;
  filtro?: { campo: string; valor: string };
}

/**
 * Agrupa `carteira.linhas` pela coluna encontrada via `encontrarChave(linha,
 * agrupamento)`, somando saldo devedor/valor pago por grupo (mesmas colunas que
 * `calcularMetricasCarteira` usa). Quando o cliente não mandou `linhas` (só
 * `metricas` agregada), só consegue responder agrupamento por posição — usando
 * `metricas.distribuicaoPorPosicao` pronta — qualquer outro agrupamento devolve um
 * erro explicando a limitação (o modelo relaia isso pro usuário, geralmente como
 * `fora_de_escopo`).
 */
export function recalcularMetricas(carteira: CarteiraRequisicao, params: ParametrosRecalculo): ResultadoRecalculo | ErroFerramenta {
  const linhas = carteira.linhas;

  if (!linhas || linhas.length === 0) {
    if (/posi/i.test(params.agrupamento) && carteira.metricas?.distribuicaoPorPosicao) {
      return {
        agrupamento: params.agrupamento,
        grupos: carteira.metricas.distribuicaoPorPosicao.map((item) => ({
          chave: item.posicao,
          quantidade: item.quantidade,
          valorSaldo: item.valorSaldo,
          valorPago: 0,
        })),
      };
    }
    return {
      erro:
        'As linhas detalhadas da carteira não foram enviadas nesta conversa; só é possível usar as métricas já ' +
        'agregadas (agrupamento por posição).',
    };
  }

  const grupos = new Map<string, GrupoRecalculado>();

  for (const linha of linhas) {
    if (params.filtro) {
      const chaveFiltro = encontrarChave(linha, params.filtro.campo);
      const valorFiltro = chaveFiltro ? String(linha[chaveFiltro] ?? '') : '';
      if (!valorFiltro.toLowerCase().includes(params.filtro.valor.toLowerCase())) continue;
    }

    const chaveAgrupamento = encontrarChave(linha, params.agrupamento);
    const valorAgrupamento = chaveAgrupamento ? String(linha[chaveAgrupamento] ?? '').trim() || '(vazio)' : '(coluna não encontrada)';

    const chaveSaldo = encontrarChave(linha, 'saldo devedor');
    const saldo = chaveSaldo ? paraNumeroBr(linha[chaveSaldo]) : 0;
    const chavePago = encontrarChave(linha, 'valor pago');
    const pago = chavePago ? paraNumeroBr(linha[chavePago]) : 0;

    const atual = grupos.get(valorAgrupamento) ?? { chave: valorAgrupamento, quantidade: 0, valorSaldo: 0, valorPago: 0 };
    atual.quantidade += 1;
    atual.valorSaldo += saldo;
    atual.valorPago += pago;
    grupos.set(valorAgrupamento, atual);
  }

  return { agrupamento: params.agrupamento, grupos: Array.from(grupos.values()) };
}

export interface ParametrosWidget {
  tipo: TipoWidgetIa;
  titulo: string;
  dados: unknown;
}

export function proporWidget(params: ParametrosWidget): PropostaWidgetIa | ErroFerramenta {
  if (!TIPOS_WIDGET_VALIDOS.includes(params.tipo)) {
    return { erro: `Tipo de widget inválido: ${String(params.tipo)}` };
  }
  if (!params.titulo || !params.titulo.trim()) {
    return { erro: 'Título do widget é obrigatório.' };
  }
  return { tipo: params.tipo, titulo: params.titulo.trim(), dados: params.dados };
}

/**
 * Despacha pelo nome da ferramenta (vindo do tool-call do modelo) — mesmo ponto de
 * execução usado pelo modo texto e pelo modo voz.
 *
 * A Converse API do Bedrock manda o **objeto já parseado** (`toolUse.input`), e é esse
 * o caminho usado hoje pelos dois modos. A aceitação de **string JSON** continua aqui
 * de propósito: era o formato da Realtime API da OpenAI (`function.arguments`), e
 * manter a tolerância custa quatro linhas e protege contra qualquer provedor futuro que
 * volte a mandar string. Qualquer outra coisa (string malformada, número, null) vira um
 * erro de ferramenta — nunca lança.
 */
export function executarFerramenta(nome: string, argumentosBrutos: unknown, carteira: CarteiraRequisicao): ResultadoRecalculo | PropostaWidgetIa | ErroFerramenta {
  let argumentos: Record<string, unknown>;

  if (argumentosBrutos === undefined || argumentosBrutos === null || argumentosBrutos === '') {
    argumentos = {};
  } else if (typeof argumentosBrutos === 'string') {
    let decodificado: unknown;
    try {
      decodificado = JSON.parse(argumentosBrutos);
    } catch {
      return { erro: 'Argumentos inválidos (JSON malformado) enviados pelo modelo.' };
    }
    // `JSON.parse('null')`/`'123'`/`'[]'` não lançam, mas também não são um objeto de
    // argumentos — não podem escapar como se fossem.
    if (typeof decodificado !== 'object' || decodificado === null || Array.isArray(decodificado)) {
      return { erro: 'Argumentos inválidos (formato inesperado) enviados pelo modelo.' };
    }
    argumentos = decodificado as Record<string, unknown>;
  } else if (typeof argumentosBrutos === 'object' && !Array.isArray(argumentosBrutos)) {
    argumentos = argumentosBrutos as Record<string, unknown>;
  } else {
    return { erro: 'Argumentos inválidos (formato inesperado) enviados pelo modelo.' };
  }

  if (nome === 'recalcular_metricas') {
    const filtroBruto = argumentos.filtro;
    const filtro =
      filtroBruto && typeof filtroBruto === 'object' && !Array.isArray(filtroBruto)
        ? (filtroBruto as { campo?: unknown; valor?: unknown })
        : undefined;
    return recalcularMetricas(carteira, {
      agrupamento: String(argumentos.agrupamento ?? ''),
      ...(filtro && typeof filtro.campo === 'string' && typeof filtro.valor === 'string'
        ? { filtro: { campo: filtro.campo, valor: filtro.valor } }
        : {}),
    });
  }

  if (nome === 'propor_widget') {
    return proporWidget({
      tipo: argumentos.tipo as TipoWidgetIa,
      titulo: String(argumentos.titulo ?? ''),
      dados: argumentos.dados,
    });
  }

  return { erro: `Ferramenta desconhecida: ${nome}` };
}
