import fs from 'node:fs';
import path from 'node:path';
import sql from 'mssql';
import { unirCarteiras } from '@/lib/carteira-unir';
import { CredencialAusenteError, conectarAbeDelphi, conectarAbeWeb } from '@/lib/server/legado-db';

/**
 * Busca a carteira (consulta "749") do cliente direto nos bancos legados
 * ABEWEB e ABE Delphi (DEC-0088) — sem Supabase, sem réplica: consulta ao
 * vivo, sempre disparada manualmente por quem chama (nunca em loop/automático,
 * por causa do risco documentado na ADR-0005 do portal).
 */

const CAMINHO_SQL_DELPHI = path.join(process.cwd(), 'sql', '749-ABEDELPHI.sql');
const CAMINHO_SQL_ABEWEB = path.join(process.cwd(), 'sql', '749-ABEWEB.sql');

function lerQuery(caminho: string): string {
  return fs.readFileSync(caminho, 'utf-8');
}

/** Parâmetro declarado na query: `@CodCliente` (confirmado em `sql/749-ABEDELPHI.sql`). */
export async function buscarCarteiraDelphi(codCliente: string): Promise<Record<string, unknown>[]> {
  const pool = await conectarAbeDelphi();
  try {
    const query = lerQuery(CAMINHO_SQL_DELPHI);
    const resultado = await pool.request().input('CodCliente', sql.Int, Number(codCliente)).query(query);
    return resultado.recordset;
  } finally {
    await pool.close();
  }
}

/**
 * Parâmetro declarado na query: `@idCliente` (confirmado em `sql/749-ABEWEB.sql`).
 * Só é chamada quando o cliente logado tem código no WEB (`ClienteLogado.codigoWeb`).
 */
export async function buscarCarteiraAbeWeb(idCliente: string): Promise<Record<string, unknown>[]> {
  const pool = await conectarAbeWeb();
  try {
    const query = lerQuery(CAMINHO_SQL_ABEWEB);
    const resultado = await pool.request().input('idCliente', sql.Int, Number(idCliente)).query(query);
    return resultado.recordset;
  } finally {
    await pool.close();
  }
}

export interface ResultadoCarteiraCliente {
  nome: string;
  /** Código principal do cliente logado (Delphi, ou WEB se não houver Delphi). */
  codigoCliente: string;
  /** Linhas do Delphi e do WEB juntas, com a coluna "Origem" (ver `lib/carteira-unir.ts`). `null` se alguma consulta falhou. */
  linhas: Record<string, unknown>[] | null;
  /** Quantas linhas vieram de cada sistema; `null` = sistema não consultado (cliente sem código lá). */
  origens: { delphi: number | null; web: number | null };
  /** Mensagem amigável de erro, se alguma consulta falhou (conexão ou execução). */
  erro?: string;
  /** `true` quando o erro veio de credencial/env var faltando — ajuda a rota a decidir o status HTTP. */
  credenciaisAusentes?: boolean;
}

function mensagemErro(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Chama `buscarCarteiraDelphi` só se `codigoDelphi` vier preenchido, e
 * `buscarCarteiraAbeWeb` só se `codigoWeb` vier preenchido — nunca os dois à
 * força. Nunca lança: erro de conexão/consulta vira o campo `erro`, para a
 * rota HTTP nunca quebrar com 500 genérico.
 *
 * Se uma das duas consultas falhar, não devolve linha nenhuma (`linhas: null`):
 * mostrar só metade da carteira como se fosse a carteira inteira daria números
 * errados no card e na IA sem ninguém perceber.
 */
export async function buscarCarteiraCliente(input: {
  nome: string;
  codigoDelphi?: string;
  codigoWeb?: string;
}): Promise<ResultadoCarteiraCliente> {
  let delphi: Record<string, unknown>[] | null = null;
  let web: Record<string, unknown>[] | null = null;
  const mensagensErro: string[] = [];
  let credenciaisAusentes = false;

  if (input.codigoDelphi) {
    try {
      delphi = await buscarCarteiraDelphi(input.codigoDelphi);
    } catch (error) {
      if (error instanceof CredencialAusenteError) credenciaisAusentes = true;
      mensagensErro.push(`Não foi possível conectar ao Delphi: ${mensagemErro(error)}`);
    }
  }

  if (input.codigoWeb) {
    try {
      web = await buscarCarteiraAbeWeb(input.codigoWeb);
    } catch (error) {
      if (error instanceof CredencialAusenteError) credenciaisAusentes = true;
      mensagensErro.push(`Não foi possível conectar ao ABEWEB: ${mensagemErro(error)}`);
    }
  }

  const falhou = mensagensErro.length > 0;

  return {
    nome: input.nome,
    codigoCliente: input.codigoDelphi ?? input.codigoWeb ?? '',
    linhas: falhou ? null : unirCarteiras(delphi, web),
    origens: { delphi: delphi ? delphi.length : null, web: web ? web.length : null },
    erro: falhou ? mensagensErro.join(' ') : undefined,
    credenciaisAusentes: credenciaisAusentes || undefined,
  };
}
