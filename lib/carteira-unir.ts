/**
 * Junta as linhas da consulta 749 do Delphi e da 749 do ABEWEB numa lista só,
 * com os mesmos nomes de coluna, para o dashboard e a IA lerem uma carteira única.
 *
 * As duas consultas têm quase as mesmas colunas, com três diferenças:
 * - o WEB chama "CNPJ-CPF" o que o Delphi chama "CNPJ/CPF";
 * - o WEB chama "Motivo Baixa" o que o Delphi chama "Motivo da Baixa";
 * - EMP, Remessa e Posição só existem no Delphi (ficam vazias nas linhas do WEB).
 *
 * Cada linha ganha a coluna "Origem" ("Delphi" ou "WEB"), porque o mesmo
 * "Nr. Título" pode existir nos dois sistemas e não é o mesmo título.
 *
 * Puro (sem `mssql`), para ficar testável direto.
 */

import type { LinhaCarteira } from './carteira-metricas';

export const COLUNA_ORIGEM = 'Origem';
export type OrigemCarteira = 'Delphi' | 'WEB';

/** Nome no WEB → nome no Delphi. O Delphi é a referência porque é a fonte do cliente de teste e do Power BI. */
const RENOMEAR_COLUNAS_WEB: Record<string, string> = {
  'CNPJ-CPF': 'CNPJ/CPF',
  'Motivo Baixa': 'Motivo da Baixa',
};

function comOrigem(linha: LinhaCarteira, origem: OrigemCarteira, renomear: Record<string, string>): LinhaCarteira {
  const nova: LinhaCarteira = { [COLUNA_ORIGEM]: origem };
  for (const [coluna, valor] of Object.entries(linha)) {
    nova[renomear[coluna] ?? coluna] = valor;
  }
  return nova;
}

export function unirCarteiras(delphi: LinhaCarteira[] | null, web: LinhaCarteira[] | null): LinhaCarteira[] {
  const linhas: LinhaCarteira[] = [];
  for (const linha of delphi ?? []) linhas.push(comOrigem(linha, 'Delphi', {}));
  for (const linha of web ?? []) linhas.push(comOrigem(linha, 'WEB', RENOMEAR_COLUNAS_WEB));
  return linhas;
}
