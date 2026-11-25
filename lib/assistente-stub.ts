/**
 * Stub local do assistente de IA do board de relatórios.
 *
 * Esta sessão não tem chave da OpenAI configurada (`.env.local` não existe,
 * só `.env.example`) — então a resposta é simulada aqui, com o mesmo atraso
 * perceptível de uma chamada real, só para a UI de chat (digitando.../typing)
 * ficar honesta sobre o que é demonstração. Nenhuma chamada de rede é feita.
 *
 * DEC-0088: quando a carteira do cliente de teste (LUPO, 8427) já foi
 * carregada via o botão "Carregar dados do cliente" (`app/api/carteira`,
 * consulta 749 direto no Delphi), o contexto com números reais é passado
 * aqui para a resposta simulada deixar de ser genérica.
 */
export interface ContextoCarteira {
  nome: string;
  totalTitulos: number;
  valorTotalSaldo?: number;
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export async function responderPerguntaStub(pergunta: string, contexto?: ContextoCarteira): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, 600));

  if (contexto) {
    const saldo = contexto.valorTotalSaldo !== undefined ? formatarMoeda(contexto.valorTotalSaldo) : 'não disponível';

    return (
      `(demonstração) Encontrei ${contexto.totalTitulos} título(s) para ${contexto.nome}, ` +
      `saldo total de ${saldo} — pergunta: "${pergunta}". A resposta real virá do mesmo ` +
      'pipeline de IA já usado no portal, quando a chave da OpenAI estiver configurada.'
    );
  }

  return (
    `(demonstração) Você perguntou: "${pergunta}". A resposta real virá do mesmo ` +
    'pipeline de IA já usado no portal, quando a chave da OpenAI estiver configurada.'
  );
}
