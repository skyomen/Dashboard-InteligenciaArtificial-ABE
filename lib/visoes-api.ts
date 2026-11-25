import type { Visao } from './tipos-board';

/**
 * Persistência de "Minhas Visões" via Supabase (DEC-0084) — substitui
 * `lib/visoes-local.ts` (localStorage). Mesma assinatura das três funções
 * (`listarVisoes`, `salvarVisao`, `excluirVisao`), agora assíncronas porque
 * passam a depender de rede: `app/api/relatorios/visoes/route.ts` e
 * `app/api/relatorios/visoes/[id]/route.ts`, escopadas por `tenant_id` via
 * RLS (o usuário nunca escolhe o tenant, o Supabase que filtra).
 */

interface ErroApi {
  title?: string;
}

async function lerErro(resposta: Response, fallback: string): Promise<Error> {
  try {
    const corpo = (await resposta.json()) as ErroApi;
    return new Error(corpo.title ?? fallback);
  } catch {
    return new Error(fallback);
  }
}

/** Visões salvas, mais recente primeiro. */
export async function listarVisoes(): Promise<Visao[]> {
  const resposta = await fetch('/api/relatorios/visoes', { cache: 'no-store' });
  if (!resposta.ok) {
    throw await lerErro(resposta, 'Não foi possível carregar as visões.');
  }
  const corpo = (await resposta.json()) as { visoes: Visao[] };
  return corpo.visoes;
}

/** Cria uma visão nova ou atualiza a existente de mesmo `id` (upsert). */
export async function salvarVisao(visao: Visao): Promise<void> {
  const resposta = await fetch('/api/relatorios/visoes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(visao),
  });
  if (!resposta.ok) {
    throw await lerErro(resposta, 'Não foi possível salvar a visão.');
  }
}

export async function excluirVisao(id: string): Promise<void> {
  const resposta = await fetch(`/api/relatorios/visoes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!resposta.ok) {
    throw await lerErro(resposta, 'Não foi possível excluir a visão.');
  }
}
