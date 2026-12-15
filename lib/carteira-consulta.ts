/**
 * Motor de consulta da IA sobre a carteira já carregada (749 do Delphi + 749 do
 * WEB, ver `lib/carteira-unir.ts`). Nunca busca dado novo em banco nenhum: só lê
 * as linhas que o dashboard já tem.
 *
 * Duas partes:
 * - `catalogoColunas`: lista as colunas que existem, com o tipo de cada uma
 *   (número, data ou texto) e exemplos de valor, para a IA saber o que pode perguntar;
 * - `consultarCarteira`: filtra, agrupa e calcula (contar linhas, contar títulos,
 *   contar distintos, soma, média, mínimo, máximo), ordena e limita, ou lista linhas.
 *
 * "Títulos" conta "Nr. Título" distinto (com a Origem), exatamente como o card
 * de títulos do dashboard (`chaveTitulo` em `lib/carteira-metricas.ts`), porque a
 * 749 pode trazer mais de uma linha por título.
 *
 * Puro, sem `fs`/`mssql`, para ser testável direto.
 */

import { chaveTitulo, paraNumeroBr, type LinhaCarteira } from './carteira-metricas';

export type TipoColuna = 'numero' | 'data' | 'texto';

export interface ColunaCatalogo {
  nome: string;
  tipo: TipoColuna;
  /** Quantos valores diferentes a coluna tem (até o teto de contagem). */
  valoresDistintos: number;
  /** Valores possíveis, só para colunas com poucos valores (ex.: Posição, Status, Origem). */
  exemplos?: string[];
}

const MAX_EXEMPLOS = 15;
const TETO_CONTAGEM_DISTINTOS = 5000;
const DATA_BR = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})/;

/** Colunas que parecem número mas são identificadores (código, número de título, CNPJ...):
 * somar ou tirar média delas não faz sentido, então ficam como texto. */
const PARECE_IDENTIFICADOR = /(c[oó]d|nr\.|n[uú]mero|cnpj|cpf|processo|remessa|^emp$)/i;

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

function textoDe(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor).trim();
}

/** Data dd/mm/aaaa ou aaaa-mm-dd → número aaaammdd (comparável). `null` se não for data. */
export function paraDataComparavel(valor: unknown): number | null {
  const texto = textoDe(valor);
  let m = DATA_BR.exec(texto);
  if (m) return Number(`${m[3]}${m[2]}${m[1]}`);
  m = DATA_ISO.exec(texto);
  if (m) return Number(`${m[1]}${m[2]}${m[3]}`);
  return null;
}

function pareceNumero(valor: unknown): boolean {
  if (typeof valor === 'number') return Number.isFinite(valor);
  if (typeof valor !== 'string') return false;
  return /^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$|^-?\d+(\.\d+)?$/.test(valor.trim());
}

/** Lista as colunas das linhas com o tipo de cada uma. Olha todas as linhas (a
 * carteira pode ter colunas vazias nas primeiras linhas, como as do Delphi nas linhas do WEB). */
export function catalogoColunas(linhas: LinhaCarteira[]): ColunaCatalogo[] {
  const estatisticas = new Map<string, { preenchidos: number; numeros: number; datas: number; distintos: Set<string> }>();

  for (const linha of linhas) {
    for (const [coluna, valor] of Object.entries(linha)) {
      let est = estatisticas.get(coluna);
      if (!est) {
        est = { preenchidos: 0, numeros: 0, datas: 0, distintos: new Set() };
        estatisticas.set(coluna, est);
      }
      const texto = textoDe(valor);
      if (texto === '') continue;
      est.preenchidos += 1;
      if (paraDataComparavel(valor) !== null) est.datas += 1;
      else if (pareceNumero(valor)) est.numeros += 1;
      if (est.distintos.size < TETO_CONTAGEM_DISTINTOS) est.distintos.add(texto);
    }
  }

  return Array.from(estatisticas.entries()).map(([nome, est]) => {
    let tipo: TipoColuna = 'texto';
    if (est.preenchidos > 0 && est.datas / est.preenchidos >= 0.9) tipo = 'data';
    else if (est.preenchidos > 0 && est.numeros / est.preenchidos >= 0.9 && !PARECE_IDENTIFICADOR.test(nome)) tipo = 'numero';

    const coluna: ColunaCatalogo = { nome, tipo, valoresDistintos: est.distintos.size };
    if (tipo === 'texto' && est.distintos.size > 0 && est.distintos.size <= MAX_EXEMPLOS) {
      coluna.exemplos = Array.from(est.distintos).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    }
    return coluna;
  });
}

// --------------------------------------------------------------------------
// Consulta
// --------------------------------------------------------------------------

export type OperadorFiltro =
  | 'igual'
  | 'diferente'
  | 'contem'
  | 'nao_contem'
  | 'maior'
  | 'maior_igual'
  | 'menor'
  | 'menor_igual'
  | 'entre'
  | 'vazio'
  | 'nao_vazio';

export const OPERADORES_FILTRO: OperadorFiltro[] = [
  'igual',
  'diferente',
  'contem',
  'nao_contem',
  'maior',
  'maior_igual',
  'menor',
  'menor_igual',
  'entre',
  'vazio',
  'nao_vazio',
];

export interface FiltroConsulta {
  coluna: string;
  operador: OperadorFiltro;
  /** Para `entre`: o início. Datas em dd/mm/aaaa ou aaaa-mm-dd; números com vírgula ou ponto. */
  valor?: string | number;
  /** Só para `entre`: o fim (inclusive). */
  valorFinal?: string | number;
}

export type Granularidade = 'valor' | 'mes' | 'ano';

export interface AgrupamentoConsulta {
  coluna: string;
  /** Para colunas de data: agrupa por mês (aaaa-mm) ou ano. Padrão: o valor como está. */
  granularidade?: Granularidade;
}

export type OperacaoMetrica = 'contar_linhas' | 'contar_titulos' | 'contar_distintos' | 'soma' | 'media' | 'minimo' | 'maximo';

export const OPERACOES_METRICA: OperacaoMetrica[] = [
  'contar_linhas',
  'contar_titulos',
  'contar_distintos',
  'soma',
  'media',
  'minimo',
  'maximo',
];

export interface MetricaConsulta {
  operacao: OperacaoMetrica;
  /** Obrigatória para tudo menos `contar_linhas` e `contar_titulos`. */
  coluna?: string;
}

export interface ParametrosConsulta {
  filtros?: FiltroConsulta[];
  agruparPor?: AgrupamentoConsulta[];
  metricas?: MetricaConsulta[];
  /** Nome da métrica (como aparece no resultado) ou "grupo". Padrão: a primeira métrica, decrescente. */
  ordenarPor?: string;
  ordem?: 'asc' | 'desc';
  /** Máximo de grupos (ou de linhas, em `listarLinhas`) devolvidos. */
  limite?: number;
  /** Em vez de agregar, devolve as linhas que passaram no filtro (só estas colunas, se informadas). */
  listarLinhas?: { colunas?: string[] };
}

export interface ResultadoConsulta {
  /** Quantas linhas e títulos passaram nos filtros (antes de agrupar/limitar). */
  totalFiltrado: { linhas: number; titulos: number };
  /** Agregação sem grupos: um valor por métrica. */
  totais?: Record<string, number | string | null>;
  grupos?: { grupo: Record<string, string>; valores: Record<string, number | string | null> }[];
  totalGrupos?: number;
  linhas?: Record<string, unknown>[];
  /** `true` quando o limite cortou grupos ou linhas — a IA deve dizer que mostrou só os primeiros. */
  cortado?: boolean;
  avisos?: string[];
}

export interface ErroConsulta {
  erro: string;
  colunasDisponiveis?: string[];
}

const LIMITE_PADRAO = 20;
const LIMITE_MAXIMO_GRUPOS = 100;
const LIMITE_MAXIMO_LINHAS = 30;

/** Encontra a coluna pelo nome: igual (sem acento/maiúscula) primeiro, depois "contém". */
export function resolverColuna(nomesColunas: string[], pedido: string): string | null {
  const alvo = normalizar(pedido);
  if (alvo === '') return null;
  const exata = nomesColunas.find((nome) => normalizar(nome) === alvo);
  if (exata) return exata;
  const contem = nomesColunas.filter((nome) => normalizar(nome).includes(alvo));
  if (contem.length === 1) return contem[0];
  if (contem.length > 1) return contem.sort((a, b) => a.length - b.length)[0];
  return null;
}

function nomeMetrica(metrica: MetricaConsulta, coluna: string | null): string {
  if (metrica.operacao === 'contar_linhas') return 'linhas';
  if (metrica.operacao === 'contar_titulos') return 'titulos';
  return `${metrica.operacao}(${coluna ?? metrica.coluna ?? ''})`;
}

function arredondar(valor: number): number {
  return Math.round(valor * 100) / 100;
}

interface Acumulador {
  linhas: number;
  titulos: Set<string>;
  distintos: Set<string>;
  soma: number;
  contagemNumeros: number;
  minimo: number | null;
  maximo: number | null;
  /** Para mín/máx de data: guarda o texto original. */
  minimoTexto: string | null;
  maximoTexto: string | null;
}

function novoAcumulador(): Acumulador {
  return {
    linhas: 0,
    titulos: new Set(),
    distintos: new Set(),
    soma: 0,
    contagemNumeros: 0,
    minimo: null,
    maximo: null,
    minimoTexto: null,
    maximoTexto: null,
  };
}

function valorAgrupamento(linha: LinhaCarteira, coluna: string, granularidade: Granularidade | undefined): string {
  const texto = textoDe(linha[coluna]);
  if (texto === '') return '(vazio)';
  if (granularidade === 'mes' || granularidade === 'ano') {
    const data = paraDataComparavel(linha[coluna]);
    if (data === null) return texto;
    const ano = String(Math.floor(data / 10000));
    if (granularidade === 'ano') return ano;
    return `${ano}-${String(Math.floor(data / 100) % 100).padStart(2, '0')}`;
  }
  return texto;
}

function comparaFiltro(linha: LinhaCarteira, coluna: string, tipo: TipoColuna, filtro: FiltroConsulta): boolean {
  const bruto = linha[coluna];
  const texto = textoDe(bruto);

  if (filtro.operador === 'vazio') return texto === '';
  if (filtro.operador === 'nao_vazio') return texto !== '';

  const alvoTexto = normalizar(textoDe(filtro.valor));
  if (filtro.operador === 'contem') return normalizar(texto).includes(alvoTexto);
  if (filtro.operador === 'nao_contem') return !normalizar(texto).includes(alvoTexto);

  if (tipo === 'texto') {
    if (filtro.operador === 'igual') return normalizar(texto) === alvoTexto;
    if (filtro.operador === 'diferente') return normalizar(texto) !== alvoTexto;
  }

  // Comparação numérica (número ou data).
  const paraNumero = (valor: unknown): number | null => {
    if (tipo === 'data') return paraDataComparavel(valor);
    if (textoDe(valor) === '') return null;
    return paraNumeroBr(typeof valor === 'string' ? valor.trim() : valor);
  };
  const atual = paraNumero(bruto);
  const alvo = paraNumero(filtro.valor);
  if (atual === null || alvo === null) {
    // Texto comparado com maior/menor: compara como texto, sem acento.
    if (tipo === 'texto') {
      const a = normalizar(texto);
      if (filtro.operador === 'maior') return a > alvoTexto;
      if (filtro.operador === 'maior_igual') return a >= alvoTexto;
      if (filtro.operador === 'menor') return a < alvoTexto;
      if (filtro.operador === 'menor_igual') return a <= alvoTexto;
    }
    return false;
  }

  switch (filtro.operador) {
    case 'igual':
      return atual === alvo;
    case 'diferente':
      return atual !== alvo;
    case 'maior':
      return atual > alvo;
    case 'maior_igual':
      return atual >= alvo;
    case 'menor':
      return atual < alvo;
    case 'menor_igual':
      return atual <= alvo;
    case 'entre': {
      const fim = paraNumero(filtro.valorFinal);
      if (fim === null) return false;
      return atual >= Math.min(alvo, fim) && atual <= Math.max(alvo, fim);
    }
    default:
      return false;
  }
}

export function consultarCarteira(linhas: LinhaCarteira[], params: ParametrosConsulta): ResultadoConsulta | ErroConsulta {
  const catalogo = catalogoColunas(linhas);
  const nomes = catalogo.map((c) => c.nome);
  const tipoDe = new Map(catalogo.map((c) => [c.nome, c.tipo]));
  const avisos: string[] = [];

  const faltando = (pedido: string): ErroConsulta => ({
    erro: `Coluna "${pedido}" não existe nesta carteira. Use um dos nomes de colunasDisponiveis.`,
    colunasDisponiveis: nomes,
  });

  // Resolve colunas dos filtros
  const filtros: { coluna: string; tipo: TipoColuna; filtro: FiltroConsulta }[] = [];
  for (const filtro of params.filtros ?? []) {
    if (!OPERADORES_FILTRO.includes(filtro.operador)) {
      return { erro: `Operador "${String(filtro.operador)}" inválido. Use: ${OPERADORES_FILTRO.join(', ')}.` };
    }
    const coluna = resolverColuna(nomes, filtro.coluna);
    if (!coluna) return faltando(filtro.coluna);
    filtros.push({ coluna, tipo: tipoDe.get(coluna) ?? 'texto', filtro });
  }

  const filtradas = linhas.filter((linha) => filtros.every((f) => comparaFiltro(linha, f.coluna, f.tipo, f.filtro)));
  const titulosFiltrados = new Set<string>();
  for (const linha of filtradas) {
    const titulo = chaveTitulo(linha);
    if (titulo !== null) titulosFiltrados.add(titulo);
  }
  const totalFiltrado = { linhas: filtradas.length, titulos: titulosFiltrados.size };

  // Modo lista de linhas
  if (params.listarLinhas) {
    const colunas: string[] = [];
    for (const pedido of params.listarLinhas.colunas ?? []) {
      const coluna = resolverColuna(nomes, pedido);
      if (!coluna) return faltando(pedido);
      colunas.push(coluna);
    }
    const limite = Math.min(Math.max(1, Math.floor(params.limite ?? 10)), LIMITE_MAXIMO_LINHAS);
    let ordenadas = filtradas;
    if (params.ordenarPor) {
      const coluna = resolverColuna(nomes, params.ordenarPor);
      if (!coluna) return faltando(params.ordenarPor);
      const tipo = tipoDe.get(coluna) ?? 'texto';
      const chave = (linha: LinhaCarteira): number | string =>
        tipo === 'data' ? (paraDataComparavel(linha[coluna]) ?? 0) : tipo === 'numero' ? paraNumeroBr(linha[coluna]) : normalizar(textoDe(linha[coluna]));
      const direcao = params.ordem === 'asc' ? 1 : -1;
      ordenadas = [...filtradas].sort((a, b) => {
        const ca = chave(a);
        const cb = chave(b);
        return ca < cb ? -direcao : ca > cb ? direcao : 0;
      });
    }
    const escolhidas = ordenadas.slice(0, limite).map((linha) => {
      if (colunas.length === 0) return linha;
      const reduzida: Record<string, unknown> = {};
      for (const coluna of colunas) reduzida[coluna] = linha[coluna];
      return reduzida;
    });
    return { totalFiltrado, linhas: escolhidas, ...(filtradas.length > limite ? { cortado: true } : {}) };
  }

  // Métricas
  const metricasPedidas: MetricaConsulta[] =
    params.metricas && params.metricas.length > 0 ? params.metricas : [{ operacao: 'contar_titulos' }, { operacao: 'contar_linhas' }];
  const metricas: { metrica: MetricaConsulta; coluna: string | null; nome: string; tipo: TipoColuna }[] = [];
  for (const metrica of metricasPedidas) {
    if (!OPERACOES_METRICA.includes(metrica.operacao)) {
      return { erro: `Operação "${String(metrica.operacao)}" inválida. Use: ${OPERACOES_METRICA.join(', ')}.` };
    }
    let coluna: string | null = null;
    if (metrica.operacao !== 'contar_linhas' && metrica.operacao !== 'contar_titulos') {
      if (!metrica.coluna) return { erro: `A operação "${metrica.operacao}" precisa de "coluna".` };
      coluna = resolverColuna(nomes, metrica.coluna);
      if (!coluna) return faltando(metrica.coluna);
      const tipo = tipoDe.get(coluna) ?? 'texto';
      if ((metrica.operacao === 'soma' || metrica.operacao === 'media') && tipo !== 'numero') {
        return { erro: `A coluna "${coluna}" é do tipo ${tipo}; "${metrica.operacao}" só vale para colunas de número.` };
      }
    }
    metricas.push({ metrica, coluna, nome: nomeMetrica(metrica, coluna), tipo: coluna ? (tipoDe.get(coluna) ?? 'texto') : 'numero' });
  }

  // Agrupamentos
  const agrupamentos: { coluna: string; granularidade?: Granularidade; rotulo: string }[] = [];
  for (const ag of (params.agruparPor ?? []).slice(0, 3)) {
    const coluna = resolverColuna(nomes, ag.coluna);
    if (!coluna) return faltando(ag.coluna);
    const granularidade = ag.granularidade === 'mes' || ag.granularidade === 'ano' ? ag.granularidade : undefined;
    if (granularidade && tipoDe.get(coluna) !== 'data') {
      avisos.push(`A coluna "${coluna}" não é de data; agrupei pelo valor como está.`);
    }
    agrupamentos.push({ coluna, granularidade, rotulo: granularidade ? `${coluna} (${granularidade})` : coluna });
  }

  const acumuladores = new Map<string, { grupo: Record<string, string>; acc: Acumulador[] }>();

  for (const linha of filtradas) {
    const grupo: Record<string, string> = {};
    for (const ag of agrupamentos) grupo[ag.rotulo] = valorAgrupamento(linha, ag.coluna, ag.granularidade);
    const chaveGrupo = JSON.stringify(grupo);
    let item = acumuladores.get(chaveGrupo);
    if (!item) {
      item = { grupo, acc: metricas.map(() => novoAcumulador()) };
      acumuladores.set(chaveGrupo, item);
    }

    const titulo = chaveTitulo(linha);
    metricas.forEach((m, indice) => {
      const acc = item.acc[indice];
      acc.linhas += 1;
      if (m.metrica.operacao === 'contar_titulos') {
        if (titulo !== null) acc.titulos.add(titulo);
        return;
      }
      if (!m.coluna) return;
      const bruto = linha[m.coluna];
      const texto = textoDe(bruto);
      if (m.metrica.operacao === 'contar_distintos') {
        if (texto !== '') acc.distintos.add(texto);
        return;
      }
      if (texto === '') return;
      const numero = m.tipo === 'data' ? paraDataComparavel(bruto) : m.tipo === 'numero' ? paraNumeroBr(bruto) : null;
      if (numero === null) {
        // Mín/máx de texto: ordem alfabética.
        if (acc.minimoTexto === null || texto.localeCompare(acc.minimoTexto, 'pt-BR') < 0) acc.minimoTexto = texto;
        if (acc.maximoTexto === null || texto.localeCompare(acc.maximoTexto, 'pt-BR') > 0) acc.maximoTexto = texto;
        return;
      }
      acc.soma += numero;
      acc.contagemNumeros += 1;
      if (acc.minimo === null || numero < acc.minimo) {
        acc.minimo = numero;
        acc.minimoTexto = texto;
      }
      if (acc.maximo === null || numero > acc.maximo) {
        acc.maximo = numero;
        acc.maximoTexto = texto;
      }
    });
  }

  const valoresDe = (acc: Acumulador[]): Record<string, number | string | null> => {
    const valores: Record<string, number | string | null> = {};
    metricas.forEach((m, indice) => {
      const a = acc[indice];
      switch (m.metrica.operacao) {
        case 'contar_linhas':
          valores[m.nome] = a.linhas;
          break;
        case 'contar_titulos':
          valores[m.nome] = a.titulos.size;
          break;
        case 'contar_distintos':
          valores[m.nome] = a.distintos.size;
          break;
        case 'soma':
          valores[m.nome] = arredondar(a.soma);
          break;
        case 'media':
          valores[m.nome] = a.contagemNumeros > 0 ? arredondar(a.soma / a.contagemNumeros) : null;
          break;
        case 'minimo':
          valores[m.nome] = m.tipo === 'numero' ? (a.minimo === null ? null : arredondar(a.minimo)) : a.minimoTexto;
          break;
        case 'maximo':
          valores[m.nome] = m.tipo === 'numero' ? (a.maximo === null ? null : arredondar(a.maximo)) : a.maximoTexto;
          break;
      }
    });
    return valores;
  };

  if (agrupamentos.length === 0) {
    const unico = acumuladores.values().next().value;
    const totais = unico ? valoresDe(unico.acc) : valoresDe(metricas.map(() => novoAcumulador()));
    return { totalFiltrado, totais, ...(avisos.length ? { avisos } : {}) };
  }

  let grupos = Array.from(acumuladores.values()).map((item) => ({ grupo: item.grupo, valores: valoresDe(item.acc) }));

  const ordenarPor = params.ordenarPor ?? metricas[0]?.nome;
  const direcao = params.ordem === 'asc' ? 1 : -1;
  const porGrupo = ordenarPor === 'grupo' || (ordenarPor !== undefined && !metricas.some((m) => m.nome === ordenarPor));
  if (ordenarPor && ordenarPor !== 'grupo' && porGrupo) {
    avisos.push(`"${ordenarPor}" não é uma métrica desta consulta; ordenei pelo grupo.`);
  }
  grupos.sort((a, b) => {
    if (porGrupo) {
      const ga = Object.values(a.grupo).join(' | ');
      const gb = Object.values(b.grupo).join(' | ');
      return ga.localeCompare(gb, 'pt-BR') * (params.ordem === 'desc' ? -1 : 1);
    }
    const va = a.valores[ordenarPor as string];
    const vb = b.valores[ordenarPor as string];
    const na = typeof va === 'number' ? va : Number.NEGATIVE_INFINITY;
    const nb = typeof vb === 'number' ? vb : Number.NEGATIVE_INFINITY;
    return (na - nb) * direcao;
  });

  const limite = Math.min(Math.max(1, Math.floor(params.limite ?? LIMITE_PADRAO)), LIMITE_MAXIMO_GRUPOS);
  const totalGrupos = grupos.length;
  grupos = grupos.slice(0, limite);

  return {
    totalFiltrado,
    grupos,
    totalGrupos,
    ...(totalGrupos > limite ? { cortado: true } : {}),
    ...(avisos.length ? { avisos } : {}),
  };
}
