import type { Visao } from './tipos-board';

/**
 * Persistência de "Minhas Visões" em `localStorage` — volta ao formato de
 * antes da DEC-0086 (login/Supabase revertidos pela DEC-0088). Mesma
 * assinatura das três funções que `lib/visoes-api.ts` tinha, agora SÍNCRONA
 * (sem `Promise`): não há rede aqui, só o navegador do próprio usuário.
 */

const CHAVE_STORAGE = 'relatorios-abe:visoes';

function lerStorage(): Visao[] {
  if (typeof window === 'undefined') return [];

  try {
    const bruto = window.localStorage.getItem(CHAVE_STORAGE);
    if (!bruto) return [];
    const dados = JSON.parse(bruto) as unknown;
    return Array.isArray(dados) ? (dados as Visao[]) : [];
  } catch {
    // JSON inválido, quota de armazenamento ou modo privado: trata como vazio.
    return [];
  }
}

function escreverStorage(visoes: Visao[]): void {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(CHAVE_STORAGE, JSON.stringify(visoes));
  } catch {
    // Quota excedida ou modo privado: a visão não persiste, mas a UI segue
    // funcionando normalmente (o estado em memória do componente não muda).
  }
}

/** Visões salvas, mais recente primeiro. */
export function listarVisoes(): Visao[] {
  return [...lerStorage()].sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
}

/** Cria uma visão nova ou atualiza a existente de mesmo `id` (upsert). */
export function salvarVisao(visao: Visao): void {
  const atuais = lerStorage();
  const indice = atuais.findIndex((v) => v.id === visao.id);

  if (indice >= 0) {
    atuais[indice] = visao;
  } else {
    atuais.push(visao);
  }

  escreverStorage(atuais);
}

export function excluirVisao(id: string): void {
  escreverStorage(lerStorage().filter((visao) => visao.id !== id));
}
