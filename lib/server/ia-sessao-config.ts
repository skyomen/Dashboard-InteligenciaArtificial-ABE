/**
 * Autenticação do painel de configuração da IA (DEC-0093) — senha única do
 * operador, NÃO é login de usuário. `POST /api/ia/config/entrar` compara a senha
 * recebida com `IA_CONFIG_SENHA` via `crypto.timingSafeEqual` (nunca comparação
 * direta de string, nunca loga a senha recebida nem a esperada) e, se bater, emite
 * um cookie httpOnly com um token ASSINADO (HMAC-SHA256, chave derivada de
 * `IA_CONFIG_SENHA`) e com validade embutida — sem precisar de um 4º arquivo em
 * `data/ia/` nem de um Map em memória pra guardar sessão: a verificação é stateless
 * (sobrevive a restart do servidor).
 */

import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';

export const NOME_COOKIE_SESSAO = 'ia_config_sessao';
export const VALIDADE_SESSAO_MS = 2 * 60 * 60 * 1000; // 2h, conforme o contrato

function chaveAssinatura(): Buffer | null {
  const senha = process.env.IA_CONFIG_SENHA;
  if (!senha) return null;
  return crypto.createHash('sha256').update(`${senha}:ia-config-sessao`).digest();
}

/** Compara `recebida` com `process.env.IA_CONFIG_SENHA` em tempo constante.
 * `timingSafeEqual` exige buffers do mesmo tamanho — quando o tamanho difere, ainda
 * roda um `timingSafeEqual` (contra o próprio buffer recebido) pra não vazar, pelo
 * tempo de resposta, se o tamanho bateu ou não. Sem senha configurada no servidor:
 * nunca autentica (nunca abre a porta por omissão de configuração). */
export function compararSenha(recebida: string): boolean {
  const esperada = process.env.IA_CONFIG_SENHA;
  if (!esperada) return false;

  const bufRecebida = Buffer.from(recebida, 'utf8');
  const bufEsperada = Buffer.from(esperada, 'utf8');

  if (bufRecebida.length !== bufEsperada.length) {
    crypto.timingSafeEqual(bufRecebida, bufRecebida);
    return false;
  }

  return crypto.timingSafeEqual(bufRecebida, bufEsperada);
}

/** `null` quando `IA_CONFIG_SENHA` não está configurada — rota de /entrar deve
 * tratar como falha de autenticação, nunca emitir um cookie sem assinatura válida. */
export function gerarTokenSessao(agora: () => Date = () => new Date()): string | null {
  const chave = chaveAssinatura();
  if (!chave) return null;

  const expiraEm = agora().getTime() + VALIDADE_SESSAO_MS;
  const payload = Buffer.from(JSON.stringify({ exp: expiraEm })).toString('base64url');
  const assinatura = crypto.createHmac('sha256', chave).update(payload).digest('base64url');
  return `${payload}.${assinatura}`;
}

export function tokenValido(token: string | undefined | null, agora: () => Date = () => new Date()): boolean {
  if (!token) return false;

  const chave = chaveAssinatura();
  if (!chave) return false;

  const [payload, assinatura] = token.split('.');
  if (!payload || !assinatura) return false;

  const assinaturaEsperada = crypto.createHmac('sha256', chave).update(payload).digest('base64url');
  const bufA = Buffer.from(assinatura);
  const bufB = Buffer.from(assinaturaEsperada);
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return false;

  try {
    const dados = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { exp?: unknown };
    return typeof dados.exp === 'number' && agora().getTime() < dados.exp;
  } catch {
    return false;
  }
}

export function sessaoValidaNaRequisicao(req: NextRequest): boolean {
  return tokenValido(req.cookies.get(NOME_COOKIE_SESSAO)?.value);
}
