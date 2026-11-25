import sql from 'mssql';

/**
 * Conexão `mssql` com os bancos legados ABEWEB e ABE Delphi — mesmo padrão de
 * `scripts/lib/legado-cliente.mjs` (monorepo `Painel-Gerencial-GrupoABE`),
 * reimplementado aqui em TypeScript server-only porque este projeto não
 * referencia arquivos de fora do próprio repo (DEC-0088).
 *
 * Nunca importar este módulo de um Client Component: ele só deve ser usado em
 * Route Handlers / outras funções server-only (ex. `lib/server/carteira-cliente.ts`).
 */

/** Lançado quando falta uma variável de ambiente obrigatória — nunca retorna string vazia em silêncio. */
export class CredencialAusenteError extends Error {
  readonly variavel: string;

  constructor(variavel: string) {
    super(`Variável de ambiente ${variavel} não definida. Preencha o .env.local (veja o README).`);
    this.name = 'CredencialAusenteError';
    this.variavel = variavel;
  }
}

function requireEnv(nome: string): string {
  const valor = process.env[nome]?.trim();
  if (!valor) {
    throw new CredencialAusenteError(nome);
  }
  return valor;
}

function envInt(nome: string, padrao: number): number {
  const bruto = process.env[nome]?.trim();
  if (!bruto) return padrao;
  const numero = Number(bruto);
  return Number.isFinite(numero) ? numero : padrao;
}

function envBool(nome: string, padrao: boolean): boolean {
  const bruto = process.env[nome]?.trim().toLowerCase();
  if (bruto === undefined || bruto === '') return padrao;
  return bruto === 'true' || bruto === '1';
}

export function abeWebConfig(): sql.config {
  return {
    server: requireEnv('ABEWEB_DB_HOST'),
    port: envInt('ABEWEB_DB_PORT', 1433),
    database: requireEnv('ABEWEB_DB_NAME'),
    user: requireEnv('ABEWEB_DB_USER'),
    password: requireEnv('ABEWEB_DB_PASSWORD'),
    options: {
      encrypt: true,
      trustServerCertificate: envBool('ABEWEB_DB_TRUST_CERT', true),
    },
    connectionTimeout: envInt('ABEWEB_CONNECTION_TIMEOUT_MS', 15_000),
    requestTimeout: envInt('ABEWEB_REQUEST_TIMEOUT_MS', 120_000),
  };
}

export function abeDelphiConfig(): sql.config {
  return {
    server: requireEnv('ABEDELPHI_DB_HOST'),
    port: envInt('ABEDELPHI_DB_PORT', 1433),
    database: requireEnv('ABEDELPHI_DB_NAME'),
    user: requireEnv('ABEDELPHI_DB_USER'),
    password: requireEnv('ABEDELPHI_DB_PASSWORD'),
    options: {
      // ADR-0005: SQL Server 2005 do Delphi — sem encrypt por padrão (compatibilidade legada).
      encrypt: envBool('ABEDELPHI_DB_ENCRYPT', false),
      trustServerCertificate: envBool('ABEDELPHI_DB_TRUST_CERT', true),
      enableArithAbort: true,
    },
    connectionTimeout: envInt('ABEDELPHI_CONNECTION_TIMEOUT_MS', 15_000),
    requestTimeout: envInt('ABEDELPHI_REQUEST_TIMEOUT_MS', 120_000),
  };
}

export async function conectarAbeWeb(): Promise<sql.ConnectionPool> {
  const pool = new sql.ConnectionPool(abeWebConfig());
  await pool.connect();
  return pool;
}

export async function conectarAbeDelphi(): Promise<sql.ConnectionPool> {
  const pool = new sql.ConnectionPool(abeDelphiConfig());
  await pool.connect();
  return pool;
}
