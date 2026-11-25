/**
 * Stub local do assistente de IA do board de relatórios.
 *
 * Esta sessão não tem chave da OpenAI configurada (`.env.local` não existe,
 * só `.env.example`) — então a resposta é simulada aqui, com o mesmo atraso
 * perceptível de uma chamada real, só para a UI de chat (digitando.../typing)
 * ficar honesta sobre o que é demonstração. Nenhuma chamada de rede é feita.
 */
export async function responderPerguntaStub(pergunta: string): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, 600));

  return (
    `(demonstração) Você perguntou: "${pergunta}". A resposta real virá do mesmo ` +
    'pipeline de IA já usado no portal, quando a chave da OpenAI estiver configurada.'
  );
}
