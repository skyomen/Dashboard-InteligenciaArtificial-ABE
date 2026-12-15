/**
 * Chamadas HTTP para `app/api/ia/*` (DEC-0093, passo 3 do briefing). Essa
 * pasta é implementada por outra frente, em paralelo nesta mesma sessão — os
 * endpoints podem responder 404/erro de rede enquanto não for mergeada. Toda
 * função aqui lança `IaIndisponivelError` nesse caso (rede fora do ar, HTTP
 * não-2xx, ou corpo que não é o JSON esperado), e é isso que o painel
 * (`components/assistente-flutuante.tsx`) usa para cair no estado visível
 * "indisponível" — nunca tela branca ou exceção não tratada.
 */

import type {
  CarteiraContextoIA,
  CriarWidgetIARequest,
  ModoConversaIA,
  PerguntarRequestIA,
  RespostaIA,
  WidgetIA,
} from '@/lib/ia-tipos';

export class IaIndisponivelError extends Error {}

async function requisitar<T>(url: string, init?: RequestInit): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(url, init);
  } catch {
    throw new IaIndisponivelError('Não foi possível falar com o assistente agora.');
  }
  if (!resposta.ok) {
    throw new IaIndisponivelError(`O assistente está indisponível no momento (HTTP ${resposta.status}).`);
  }
  try {
    return (await resposta.json()) as T;
  } catch {
    throw new IaIndisponivelError('O assistente devolveu uma resposta que não entendi.');
  }
}

function postJson<T>(url: string, corpo: unknown): Promise<T> {
  return requisitar<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
}

export function perguntarIA(
  mensagem: string,
  modo: ModoConversaIA,
  conversaId: string,
  carteira: CarteiraContextoIA | null,
): Promise<RespostaIA> {
  const body: PerguntarRequestIA = { mensagem, modo, conversaId, carteira };
  return postJson<RespostaIA>('/api/ia/perguntar', body);
}

export function criarWidgetIA(proposta: CriarWidgetIARequest): Promise<WidgetIA> {
  return postJson<WidgetIA>('/api/ia/widgets', proposta);
}

export async function listarWidgetsIA(): Promise<WidgetIA[]> {
  const corpo = await requisitar<{ widgets: WidgetIA[] }>('/api/ia/widgets');
  return corpo.widgets;
}

export async function removerWidgetIA(id: string): Promise<void> {
  let resposta: Response;
  try {
    resposta = await fetch(`/api/ia/widgets/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    throw new IaIndisponivelError('Não foi possível remover o widget agora.');
  }
  if (!resposta.ok) {
    throw new IaIndisponivelError(`Não foi possível remover o widget (HTTP ${resposta.status}).`);
  }
}

/**
 * NÃO existe função de voz aqui. `obterSessaoVozIA` (que abria a sessão da Realtime
 * API da OpenAI em `POST /api/ia/voz/sessao`) foi removida em DEC-0100 junto com o
 * próprio conceito de sessão.
 *
 * O modo voz agora é um turno: `POST /api/ia/voz/turno` recebe `multipart/form-data`
 * com o áudio PCM e devolve NDJSON em pedaços, um evento por etapa. Nada disso cabe no
 * `requisitar`/`postJson` daqui, que só sabem falar JSON-entra/JSON-sai — então a
 * chamada mora junto da máquina de estados que a consome, em `lib/ia-voz.ts`.
 */
