/**
 * Leitura defensiva de `PropostaWidgetIA.dados`/`WidgetIA.dados` — o
 * contrato (`docs/design/PROJECT-DESIGN.md`, passo 3 do briefing da tarefa)
 * só fixa `{ tipo, titulo, dados }`; o formato interno de `dados` por `tipo`
 * não está fechado do lado do back-end (outra frente, em paralelo, pode
 * ainda mudar). Em vez de confiar num shape rígido e quebrar a prévia/o
 * card quando o back-end mandar algo um pouco diferente, cada forma tenta
 * ler `dados` de alguns jeitos razoáveis e devolve `null` quando não dá —
 * quem renderiza decide o que fazer com `null` (ex.: desabilitar aquela
 * forma no radiogroup da pré-visualização).
 */

export interface KpiDerivado {
  valor: string;
  rotulo?: string;
}

export interface PontoGraficoDerivado {
  rotulo: string;
  valor: number;
}

export interface TabelaDerivada {
  colunas: string[];
  linhas: Record<string, string | number>[];
}

function ehRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function numeroDe(valor: unknown): number | null {
  if (typeof valor === 'number' && Number.isFinite(valor)) return valor;
  if (typeof valor === 'string' && valor.trim() !== '') {
    const normalizado = valor.includes(',') ? valor.replace(/\./g, '').replace(',', '.') : valor;
    const numero = Number(normalizado);
    if (Number.isFinite(numero)) return numero;
  }
  return null;
}

function rotuloDe(linha: Record<string, unknown>, indice: number): string {
  const chave = ['rotulo', 'label', 'nome', 'categoria', 'faixa'].find((c) => typeof linha[c] === 'string');
  return chave ? String(linha[chave]) : `Item ${indice + 1}`;
}

function valorDe(linha: Record<string, unknown>): number | null {
  const chave = ['valor', 'value', 'total', 'quantidade'].find((c) => c in linha);
  return chave ? numeroDe(linha[chave]) : null;
}

/** Linhas cruas em formato de lista — aceita `dados` como array direto, ou
 * `dados.pontos`/`dados.linhas` como array. */
function linhasBrutas(dados: unknown): Record<string, unknown>[] | null {
  if (Array.isArray(dados)) return dados.filter(ehRegistro);
  if (ehRegistro(dados)) {
    const candidata = dados.pontos ?? dados.linhas ?? dados.itens;
    if (Array.isArray(candidata)) return candidata.filter(ehRegistro);
  }
  return null;
}

export function derivarKpi(dados: unknown, tituloFallback?: string): KpiDerivado | null {
  if (typeof dados === 'number') return { valor: formatarNumero(dados) };
  if (typeof dados === 'string' && dados.trim() !== '') return { valor: dados };

  if (ehRegistro(dados)) {
    if ('valor' in dados) {
      const bruto = dados.valor;
      const numero = numeroDe(bruto);
      return {
        valor: numero !== null ? formatarNumero(numero) : String(bruto),
        rotulo: typeof dados.rotulo === 'string' ? dados.rotulo : tituloFallback,
      };
    }
  }

  // Sem valor único explícito: tenta agregar uma lista (soma dos valores).
  const linhas = linhasBrutas(dados);
  if (linhas && linhas.length > 0) {
    const numeros = linhas.map(valorDe).filter((v): v is number => v !== null);
    if (numeros.length > 0) {
      const soma = numeros.reduce((total, atual) => total + atual, 0);
      return { valor: formatarNumero(soma), rotulo: tituloFallback };
    }
  }
  return null;
}

export function derivarGrafico(dados: unknown): PontoGraficoDerivado[] | null {
  const linhas = linhasBrutas(dados);
  if (!linhas || linhas.length === 0) return null;
  const pontos = linhas
    .map((linha, indice) => {
      const valor = valorDe(linha);
      if (valor === null) return null;
      return { rotulo: rotuloDe(linha, indice), valor };
    })
    .filter((p): p is PontoGraficoDerivado => p !== null);
  return pontos.length > 0 ? pontos : null;
}

export function derivarTabela(dados: unknown): TabelaDerivada | null {
  if (ehRegistro(dados) && Array.isArray(dados.colunas) && Array.isArray(dados.linhas)) {
    const colunas = dados.colunas.filter((c): c is string => typeof c === 'string');
    const linhas = dados.linhas.filter(ehRegistro) as Record<string, string | number>[];
    if (colunas.length > 0 && linhas.length > 0) return { colunas, linhas };
  }

  const linhas = linhasBrutas(dados);
  if (linhas && linhas.length > 0) {
    const colunas = Array.from(new Set(linhas.flatMap((linha) => Object.keys(linha))));
    if (colunas.length > 0) {
      return {
        colunas,
        linhas: linhas.map((linha) => {
          const linhaFormatada: Record<string, string | number> = {};
          for (const coluna of colunas) {
            const bruto = linha[coluna];
            linhaFormatada[coluna] = typeof bruto === 'number' ? bruto : String(bruto ?? '');
          }
          return linhaFormatada;
        }),
      };
    }
  }
  return null;
}

/** Mesmo padrão pt-BR de `lib/carteira-metricas.ts#formatarMoeda`, mas sem
 * presumir que todo número de widget da IA é moeda — a IA pode responder
 * contagem de títulos, por exemplo. Número puro, separador de milhar pt-BR. */
export function formatarNumero(valor: number): string {
  return valor.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}
