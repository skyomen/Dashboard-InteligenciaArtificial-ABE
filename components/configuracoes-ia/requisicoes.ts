import type { ConfigIa, EntrarIaCorpo, LogsIaResposta } from './tipos';

/**
 * Resultado tipado de uma chamada ao contrato `app/api/ia/*`. O backend ainda
 * não está mergeado nesta máquina (vai responder 404 ou falhar de rede de
 * verdade) — por isso toda chamada distingue três motivos de falha, cada um
 * com mensagem própria, em vez de um "erro genérico" só:
 *
 * - `autenticacao`: a sessão não é válida (401) — volta para a tela de senha.
 * - `credencial`: a senha enviada está errada (resposta ao login).
 * - `rede`: qualquer outra coisa — 404 (rota ainda não existe), 500, ou a
 *   `fetch` nem completou (API fora do ar). É o estado que este despacho
 *   precisa deixar visível, porque é o que vai acontecer de verdade no teste.
 */
export type ResultadoRequisicao<T> =
  | { ok: true; dados: T }
  | { ok: false; motivo: 'autenticacao' | 'credencial' | 'rede'; mensagem: string };

const MENSAGEM_REDE = 'Não foi possível falar com o servidor da IA agora. Tente de novo em instantes.';

async function lerErro(resposta: Response): Promise<string | undefined> {
  try {
    const corpo = (await resposta.clone().json()) as { erro?: string } | null;
    return corpo?.erro;
  } catch {
    return undefined;
  }
}

export async function entrarConfigIa(senha: string): Promise<ResultadoRequisicao<true>> {
  try {
    const corpo: EntrarIaCorpo = { senha };
    const resposta = await fetch('/api/ia/config/entrar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(corpo),
    });
    if (resposta.ok) {
      return { ok: true, dados: true };
    }
    if (resposta.status === 401 || resposta.status === 403) {
      return { ok: false, motivo: 'credencial', mensagem: (await lerErro(resposta)) ?? 'Senha incorreta.' };
    }
    return { ok: false, motivo: 'rede', mensagem: (await lerErro(resposta)) ?? MENSAGEM_REDE };
  } catch {
    return { ok: false, motivo: 'rede', mensagem: MENSAGEM_REDE };
  }
}

export async function buscarConfigIa(): Promise<ResultadoRequisicao<ConfigIa>> {
  try {
    const resposta = await fetch('/api/ia/config', { credentials: 'same-origin' });
    if (resposta.ok) {
      return { ok: true, dados: (await resposta.json()) as ConfigIa };
    }
    if (resposta.status === 401 || resposta.status === 403) {
      return { ok: false, motivo: 'autenticacao', mensagem: 'Sessão encerrada.' };
    }
    return { ok: false, motivo: 'rede', mensagem: (await lerErro(resposta)) ?? MENSAGEM_REDE };
  } catch {
    return { ok: false, motivo: 'rede', mensagem: MENSAGEM_REDE };
  }
}

export async function salvarConfigIa(
  config: ConfigIa,
): Promise<ResultadoRequisicao<ConfigIa>> {
  try {
    const resposta = await fetch('/api/ia/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(config),
    });
    if (resposta.ok) {
      return { ok: true, dados: (await resposta.json()) as ConfigIa };
    }
    if (resposta.status === 401 || resposta.status === 403) {
      return { ok: false, motivo: 'autenticacao', mensagem: 'Sessão encerrada.' };
    }
    return { ok: false, motivo: 'rede', mensagem: (await lerErro(resposta)) ?? MENSAGEM_REDE };
  } catch {
    return { ok: false, motivo: 'rede', mensagem: MENSAGEM_REDE };
  }
}

/** Linha de conversa como a API devolve de verdade (`modo`/`tipo`, não `canal`/`resultado`). */
interface ConversaLogBruta {
  id: string;
  quando: string;
  modo: string;
  pergunta: string;
  resposta: string;
  tipo: string;
}

function normalizarConversa(bruta: ConversaLogBruta): LogsIaResposta['conversas'][number] {
  return {
    id: bruta.id,
    quando: bruta.quando,
    canal: bruta.modo === 'voz' ? 'voz' : 'texto',
    pergunta: bruta.pergunta,
    resposta: bruta.resposta,
    resultado:
      bruta.tipo === 'sem_dado_carregado' || bruta.tipo === 'fora_de_escopo' || bruta.tipo === 'indisponivel'
        ? bruta.tipo
        : 'resposta',
  };
}

export async function buscarLogsIa(cursor: string | null): Promise<ResultadoRequisicao<LogsIaResposta>> {
  try {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const resposta = await fetch(`/api/ia/logs${query}`, { credentials: 'same-origin' });
    if (resposta.ok) {
      const bruto = (await resposta.json()) as {
        conversas: ConversaLogBruta[];
        proximoCursor: string | null;
        perguntasSemResposta: LogsIaResposta['perguntasSemResposta'];
      };
      return {
        ok: true,
        dados: {
          conversas: bruto.conversas.map(normalizarConversa),
          proximoCursor: bruto.proximoCursor,
          perguntasSemResposta: bruto.perguntasSemResposta,
        },
      };
    }
    if (resposta.status === 401 || resposta.status === 403) {
      return { ok: false, motivo: 'autenticacao', mensagem: 'Sessão encerrada.' };
    }
    return { ok: false, motivo: 'rede', mensagem: (await lerErro(resposta)) ?? MENSAGEM_REDE };
  } catch {
    return { ok: false, motivo: 'rede', mensagem: MENSAGEM_REDE };
  }
}
