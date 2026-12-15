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
import {
  consultarCarteira,
  OPERACOES_METRICA,
  OPERADORES_FILTRO,
  type ErroConsulta,
  type OperacaoMetrica,
  type OperadorFiltro,
  type ParametrosConsulta,
  type ResultadoConsulta,
} from '../carteira-consulta';
import { chaveTitulo, encontrarChave, paraNumeroBr } from '../carteira-metricas';
import type { CarteiraRequisicao, PropostaWidgetIa, TipoWidgetIa } from './ia-tipos';

const TIPOS_WIDGET_VALIDOS: TipoWidgetIa[] = ['kpi', 'grafico', 'tabela'];

interface DefinicaoFerramenta {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

const DEFINICAO_CONSULTAR_CARTEIRA: DefinicaoFerramenta = {
  name: 'consultar_carteira',
  description:
    'Consulta as linhas da carteira (consulta 749 do Delphi e do WEB) JÁ carregada no dashboard; nunca busca dado novo. ' +
    'Filtra por qualquer coluna (texto, número ou data), agrupa por até 3 colunas (datas por mês ou ano), calcula ' +
    'contar_linhas, contar_titulos (Nr. Título distinto, igual ao card de títulos), contar_distintos, soma, media, ' +
    'minimo e maximo, ordena e limita (ranking/top N). Com "listarLinhas" devolve as próprias linhas (até 30) em vez ' +
    'de totais. Use os nomes de coluna do catálogo. É a ferramenta para quase toda pergunta sobre os dados.',
  parameters: {
    type: 'object',
    properties: {
      filtros: {
        type: 'array',
        description: 'Todos precisam ser verdadeiros (E). Datas em dd/mm/aaaa. Números com vírgula ou ponto decimal.',
        items: {
          type: 'object',
          properties: {
            coluna: { type: 'string' },
            operador: { type: 'string', enum: OPERADORES_FILTRO },
            valor: { type: ['string', 'number'], description: 'Valor de comparação (início, no caso de "entre").' },
            valorFinal: { type: ['string', 'number'], description: 'Só para "entre": o fim, inclusive.' },
          },
          required: ['coluna', 'operador'],
        },
      },
      agruparPor: {
        type: 'array',
        description: 'Até 3 colunas. Para colunas de data use granularidade "mes" ou "ano".',
        items: {
          type: 'object',
          properties: {
            coluna: { type: 'string' },
            granularidade: { type: 'string', enum: ['valor', 'mes', 'ano'] },
          },
          required: ['coluna'],
        },
      },
      metricas: {
        type: 'array',
        description: 'Padrão: contar_titulos e contar_linhas. soma e media só em colunas de número.',
        items: {
          type: 'object',
          properties: {
            operacao: { type: 'string', enum: OPERACOES_METRICA },
            coluna: { type: 'string', description: 'Obrigatória, exceto em contar_linhas e contar_titulos.' },
          },
          required: ['operacao'],
        },
      },
      ordenarPor: {
        type: 'string',
        description:
          'Nome da métrica como aparece no resultado (ex.: "titulos", "linhas", "soma(Valor Saldo Devedor)") ou "grupo". ' +
          'Com listarLinhas, o nome de uma coluna.',
      },
      ordem: { type: 'string', enum: ['asc', 'desc'] },
      limite: { type: 'integer', description: 'Máximo de grupos (até 100, padrão 20) ou de linhas (até 30, padrão 10).' },
      listarLinhas: {
        type: 'object',
        description: 'Devolve as linhas filtradas em vez de totais.',
        properties: { colunas: { type: 'array', items: { type: 'string' } } },
      },
    },
  },
};

const DEFINICAO_RECALCULAR_METRICAS: DefinicaoFerramenta = {
  name: 'recalcular_metricas',
  description:
    'Atalho simples: agrupa a carteira JÁ carregada por uma coluna e devolve, por grupo, títulos (Nr. Título distinto), ' +
    'linhas, saldo devedor e valor pago, com um filtro opcional "contém". Para qualquer outra coisa (datas, maior/menor, ' +
    'médias, ranking, várias colunas, listar linhas) use consultar_carteira.',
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
  return [paraToolSpec(DEFINICAO_CONSULTAR_CARTEIRA), paraToolSpec(DEFINICAO_RECALCULAR_METRICAS), paraToolSpec(DEFINICAO_PROPOR_WIDGET)];
}

export interface GrupoRecalculado {
  chave: string;
  /** Linhas da consulta 749 no grupo (um título pode ter mais de uma linha). */
  quantidade: number;
  /** Títulos distintos no grupo — mesma regra do card de títulos do dashboard. */
  titulos: number;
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
          // Sem as linhas não dá para contar títulos distintos; fica igual às linhas.
          titulos: item.quantidade,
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

  const grupos = new Map<string, GrupoRecalculado & { conjuntoTitulos: Set<string> }>();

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

    const atual = grupos.get(valorAgrupamento) ?? {
      chave: valorAgrupamento,
      quantidade: 0,
      titulos: 0,
      valorSaldo: 0,
      valorPago: 0,
      conjuntoTitulos: new Set<string>(),
    };
    atual.quantidade += 1;
    const titulo = chaveTitulo(linha);
    if (titulo !== null) atual.conjuntoTitulos.add(titulo);
    atual.valorSaldo += saldo;
    atual.valorPago += pago;
    grupos.set(valorAgrupamento, atual);
  }

  return {
    agrupamento: params.agrupamento,
    grupos: Array.from(grupos.values()).map(({ conjuntoTitulos, ...grupo }) => ({
      ...grupo,
      titulos: conjuntoTitulos.size > 0 ? conjuntoTitulos.size : grupo.quantidade,
    })),
  };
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
export function executarFerramenta(
  nome: string,
  argumentosBrutos: unknown,
  carteira: CarteiraRequisicao,
): ResultadoRecalculo | ResultadoConsulta | ErroConsulta | PropostaWidgetIa | ErroFerramenta {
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

  if (nome === 'consultar_carteira') {
    if (!carteira.linhas || carteira.linhas.length === 0) {
      return { erro: 'As linhas da carteira não foram enviadas nesta conversa; só há as métricas já agregadas.' };
    }
    return consultarCarteira(carteira.linhas, lerParametrosConsulta(argumentos));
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

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function textoOuNumero(valor: unknown): string | number | undefined {
  return typeof valor === 'string' || typeof valor === 'number' ? valor : undefined;
}

/** Lê os argumentos do modelo para `consultar_carteira` de forma defensiva: o que vier
 * com formato errado é ignorado, e operador/operação inválidos voltam como erro da
 * própria consulta (para o modelo corrigir na rodada seguinte). */
export function lerParametrosConsulta(argumentos: Record<string, unknown>): ParametrosConsulta {
  const lista = (valor: unknown): Record<string, unknown>[] => (Array.isArray(valor) ? valor.filter(ehObjeto) : []);

  const params: ParametrosConsulta = {
    filtros: lista(argumentos.filtros).map((f) => ({
      coluna: String(f.coluna ?? ''),
      operador: String(f.operador ?? '') as OperadorFiltro,
      valor: textoOuNumero(f.valor),
      valorFinal: textoOuNumero(f.valorFinal),
    })),
    agruparPor: lista(argumentos.agruparPor).map((a) => ({
      coluna: String(a.coluna ?? ''),
      ...(a.granularidade === 'mes' || a.granularidade === 'ano' || a.granularidade === 'valor' ? { granularidade: a.granularidade } : {}),
    })),
    metricas: lista(argumentos.metricas).map((m) => ({
      operacao: String(m.operacao ?? '') as OperacaoMetrica,
      ...(typeof m.coluna === 'string' ? { coluna: m.coluna } : {}),
    })),
  };
  if (typeof argumentos.ordenarPor === 'string') params.ordenarPor = argumentos.ordenarPor;
  if (argumentos.ordem === 'asc' || argumentos.ordem === 'desc') params.ordem = argumentos.ordem;
  if (typeof argumentos.limite === 'number' && Number.isFinite(argumentos.limite)) params.limite = argumentos.limite;
  if (ehObjeto(argumentos.listarLinhas)) {
    const colunas = argumentos.listarLinhas.colunas;
    params.listarLinhas = Array.isArray(colunas) ? { colunas: colunas.filter((c): c is string => typeof c === 'string') } : {};
  }
  return params;
}
