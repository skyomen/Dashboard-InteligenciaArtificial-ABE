/**
 * Única fonte de cálculo monetário da carteira do cliente (DEC-0088). Soma e
 * agrupamento de "Valor Saldo Devedor"/"Valor Pago"/"Posição" vivem só aqui —
 * nenhum componente deve somar/parsear valor da carteira por conta própria.
 */

/** Linha crua devolvida por `buscarCarteiraDelphi`/`buscarCarteiraAbeWeb` (ver lib/server/carteira-cliente.ts). */
export type LinhaCarteira = Record<string, unknown>;

/** Shape devolvido por `POST /api/carteira` (ver `lib/server/carteira-cliente.ts#ResultadoCarteiraCliente`). */
export interface ResultadoCarteiraApi {
  nome: string;
  /** Código do cliente logado, decidido no servidor (`lib/server/cliente-logado.ts`). */
  codigoCliente: string;
  /** Linhas da 749 do Delphi e da 749 do WEB juntas, com a coluna "Origem". */
  linhas: LinhaCarteira[] | null;
  origens: { delphi: number | null; web: number | null };
  erro?: string;
}

/**
 * Chave de um título para contagem distinta: "Nr. Título", precedido da
 * "Origem" quando ela existe (o mesmo número pode existir no Delphi e no WEB
 * sem ser o mesmo título). Devolve `null` se a linha não tem "Nr. Título".
 * Usada pelo card de títulos e pelas ferramentas da IA, para os dois baterem.
 */
export function chaveTitulo(linha: LinhaCarteira): string | null {
  const chaveNrTitulo = encontrarChave(linha, 'nr. tit');
  if (!chaveNrTitulo) return null;
  const numero = String(linha[chaveNrTitulo] ?? '').trim();
  const origem = typeof linha.Origem === 'string' ? linha.Origem : '';
  return origem ? `${origem}|${numero}` : numero;
}

export interface MetricasCarteira {
  totalTitulos: number;
  valorTotalSaldoDevedor: number;
  valorTotalPago: number;
  /** Agrupado pelo campo "Posição" (só existe no Delphi; linhas do WEB não entram). Vazio se o campo não existir em nenhuma linha. */
  distribuicaoPorPosicao: { posicao: string; quantidade: number; valorSaldo: number }[];
}

/**
 * Parser de número pt-BR (vírgula decimal, ponto de milhar opcional),
 * tolerante a `number`/`string`/vazio/`null`/`undefined` — nunca lança,
 * devolve 0 em caso de dúvida. Movido de `components/carteira-real-panel.tsx`
 * (função `paraNumero`), mesma regra.
 */
export function paraNumeroBr(valor: unknown): number {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  if (typeof valor !== 'string') return 0;

  const texto = valor.trim();
  if (texto === '') return 0;

  // Números do Delphi/ABEWEB costumam vir em formato pt-BR (vírgula decimal,
  // às vezes com ponto de milhar) — normaliza antes de converter.
  if (texto.includes(',')) {
    const numero = Number(texto.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(numero) ? numero : 0;
  }

  const numero = Number(texto);
  return Number.isFinite(numero) ? numero : 0;
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/**
 * Busca case/acento-insensível (normalize NFD, strip diacríticos, lowercase,
 * `includes`) pelo nome da coluna que contenha `substring`. Movido de
 * `encontrarChaveSaldo` em `components/carteira-real-panel.tsx`, generalizado
 * para aceitar o substring como parâmetro (ex.: `'saldo devedor'`,
 * `'valor pago'`, `'posi'` — este último cobre "Posição" com e sem acento).
 */
export function encontrarChave(linha: LinhaCarteira, substring: string): string | null {
  const alvo = normalizar(substring);
  const chave = Object.keys(linha).find((nomeColuna) => normalizar(nomeColuna).includes(alvo));
  return chave ?? null;
}

/**
 * Um único loop pelas linhas (nada de vários `.filter`/`.reduce` separados —
 * a carteira pode ter dezenas de milhares de linhas): soma saldo devedor e
 * valor pago via `paraNumeroBr` + `encontrarChave`, e agrupa por posição
 * (chave achada por `encontrarChave(linha, 'posi')`). Linha sem o campo
 * "Posição" não entra no agrupamento, mas ainda conta pro total de títulos e
 * pelas somas de saldo/pago.
 *
 * `totalTitulos` é CONTAGEM DISTINTA de "Nr. Título" (`encontrarChave(linha,
 * 'nr. tit')` — substring específico o bastante pra não casar com "Valor
 * Original Título", que também contém a palavra "título"), não a contagem de
 * linhas: a consulta 749 pode trazer mais de uma linha por título (um JOIN
 * com DemonstrativoTitulo que gera uma linha por tipo de demonstrativo do
 * mesmo título — ex. "Pagamento Final" e "Pagamento Parcial" do mesmo título).
 * Contar linhas superestima o total (confirmado com dado real do cliente de
 * teste: 22.528 linhas vs. 21.562 títulos distintos — usuário já desconfiava
 * batendo com `DISTINCTCOUNT('Consulta749'[Nr. Título])` no Power BI, e
 * conferi que bate exatamente). */
export function calcularMetricasCarteira(linhas: LinhaCarteira[]): MetricasCarteira {
  let valorTotalSaldoDevedor = 0;
  let valorTotalPago = 0;
  const posicaoPorNome = new Map<string, { quantidade: number; valorSaldo: number }>();
  const titulosDistintos = new Set<string>();

  for (const linha of linhas) {
    const chaveSaldo = encontrarChave(linha, 'saldo devedor');
    const saldo = chaveSaldo ? paraNumeroBr(linha[chaveSaldo]) : 0;
    valorTotalSaldoDevedor += saldo;

    const chavePago = encontrarChave(linha, 'valor pago');
    if (chavePago) valorTotalPago += paraNumeroBr(linha[chavePago]);

    const titulo = chaveTitulo(linha);
    if (titulo !== null) titulosDistintos.add(titulo);

    const chavePosicao = encontrarChave(linha, 'posi');
    if (chavePosicao) {
      const posicao = String(linha[chavePosicao] ?? '').trim() || '(sem posição)';
      const atual = posicaoPorNome.get(posicao) ?? { quantidade: 0, valorSaldo: 0 };
      atual.quantidade += 1;
      atual.valorSaldo += saldo;
      posicaoPorNome.set(posicao, atual);
    }
  }

  const distribuicaoPorPosicao = Array.from(posicaoPorNome.entries()).map(([posicao, dados]) => ({
    posicao,
    quantidade: dados.quantidade,
    valorSaldo: dados.valorSaldo,
  }));

  return {
    totalTitulos: titulosDistintos.size > 0 ? titulosDistintos.size : linhas.length,
    valorTotalSaldoDevedor,
    valorTotalPago,
    distribuicaoPorPosicao,
  };
}

/** Mesmo padrão já usado no tooltip do gráfico mock (`components/board/widget-conteudo.tsx`). */
export function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
