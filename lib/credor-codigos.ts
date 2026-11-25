/**
 * Organiza os códigos (WEB + Delphi) de um credor em grupos matriz/filial.
 * Porta de `apps/web/lib/credor-codigos.ts` (portal `Painel-Gerencial-GrupoABE`),
 * adaptada para ler direto o formato snake_case que vem do Supabase (ver
 * `lib/server/credor-atual.ts`) em vez do tipo `Credor` específico do dashboard
 * do portal. Lógica pura, sem dependência de Next.
 */

export type CodigoLegadoRotulo = 'ABE_WEB' | 'ABE_DELPHI' | string | null;

export interface CodigoLegadoItem {
  codigo: string;
  rotulo: CodigoLegadoRotulo;
  papel: 'matriz' | 'filial';
  sistema: 'WEB' | 'Delphi';
}

export interface GrupoCodigosCredor {
  web: { matriz: string | null; filiais: string[] };
  delphi: { matriz: string | null; filiais: string[] };
  todos: CodigoLegadoItem[];
  totalCodigos: number;
}

export interface CodigoClienteRow {
  cod_cliente: string;
  rotulo: CodigoLegadoRotulo;
}

export interface CredorCodigosInput {
  cod_cliente_principal: string | null;
  abe_delphi_cliente_id: string | null;
  codigos_cliente: CodigoClienteRow[];
}

export function buildGrupoCodigos(credor: CredorCodigosInput): GrupoCodigosCredor {
  const webMatriz = credor.cod_cliente_principal?.trim() || null;
  const delphiMatriz = credor.abe_delphi_cliente_id?.trim() || null;

  const webFiliais: string[] = [];
  const delphiFiliais: string[] = [];
  const todos: CodigoLegadoItem[] = [];

  if (webMatriz) {
    todos.push({ codigo: webMatriz, rotulo: 'ABE_WEB', papel: 'matriz', sistema: 'WEB' });
  }
  if (delphiMatriz) {
    todos.push({ codigo: delphiMatriz, rotulo: 'ABE_DELPHI', papel: 'matriz', sistema: 'Delphi' });
  }

  for (const item of credor.codigos_cliente ?? []) {
    const codigo = item.cod_cliente?.trim();
    if (!codigo) continue;
    if (codigo === webMatriz || codigo === delphiMatriz) continue;

    const sistema = item.rotulo === 'ABE_DELPHI' ? 'Delphi' : 'WEB';
    todos.push({ codigo, rotulo: item.rotulo, papel: 'filial', sistema });
    if (sistema === 'Delphi') delphiFiliais.push(codigo);
    else webFiliais.push(codigo);
  }

  webFiliais.sort((a, b) => Number(a) - Number(b));
  delphiFiliais.sort((a, b) => Number(a) - Number(b));

  return {
    web: { matriz: webMatriz, filiais: webFiliais },
    delphi: { matriz: delphiMatriz, filiais: delphiFiliais },
    todos,
    totalCodigos: todos.length,
  };
}
