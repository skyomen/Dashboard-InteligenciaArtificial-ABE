import type { Visao } from './tipos-board';

/**
 * Persistência local (localStorage) das "Minhas Visões" do board de
 * relatórios — sem Supabase: esta sessão não tem credencial real configurada
 * (ver `.env.example`), então o save/load de visão fica 100% no navegador.
 *
 * Chave namespaced para não colidir com outra coisa no mesmo domínio.
 */
const CHAVE_LOCALSTORAGE = 'relatorios-abe:visoes';

function lerTodas(): Visao[] {
  if (typeof window === 'undefined') return [];
  try {
    const bruto = window.localStorage.getItem(CHAVE_LOCALSTORAGE);
    if (!bruto) return [];
    const dados: unknown = JSON.parse(bruto);
    return Array.isArray(dados) ? (dados as Visao[]) : [];
  } catch {
    // localStorage indisponível (SSR, modo privado, quota) ou JSON corrompido.
    return [];
  }
}

function gravarTodas(visoes: Visao[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CHAVE_LOCALSTORAGE, JSON.stringify(visoes));
  } catch {
    // Falha silenciosa: sem localStorage não há onde persistir, mas a tela
    // continua funcionando normalmente em memória.
  }
}

/** Visões salvas, mais recente primeiro. */
export function listarVisoes(): Visao[] {
  return lerTodas().sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm));
}

/** Cria uma visão nova ou atualiza a existente de mesmo `id`. */
export function salvarVisao(visao: Visao): void {
  const atuais = lerTodas();
  const indice = atuais.findIndex((v) => v.id === visao.id);
  if (indice >= 0) {
    atuais[indice] = visao;
  } else {
    atuais.push(visao);
  }
  gravarTodas(atuais);
}

export function excluirVisao(id: string): void {
  gravarTodas(lerTodas().filter((v) => v.id !== id));
}
