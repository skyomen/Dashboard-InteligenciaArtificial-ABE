import { AlertTriangle } from 'lucide-react';
import { PainelRelatorios } from '@/components/painel-relatorios';
import { CredorNaoEncontradoError, obterCredorAtual } from '@/lib/server/credor-atual';

/**
 * Server Component: resolve o credor do usuário logado (DEC-0084) antes de
 * renderizar o board. Qualquer falha de autenticação/credor vira uma tela de
 * erro clara aqui — nunca um crash genérico do Next.
 */
export default async function Home() {
  try {
    const credorAtual = await obterCredorAtual();
    return <PainelRelatorios credorAtual={credorAtual} />;
  } catch (error) {
    const mensagem =
      error instanceof CredorNaoEncontradoError
        ? error.message
        : 'Não foi possível carregar os dados do seu usuário. Tente novamente em instantes.';

    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-4">
        <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-border bg-card p-8 text-center shadow-card">
          <AlertTriangle className="h-8 w-8 text-danger" strokeWidth={1.8} />
          <h1 className="font-display text-lg font-semibold text-foreground">
            Não foi possível carregar seu painel
          </h1>
          <p className="text-sm text-muted-foreground">{mensagem}</p>
        </div>
      </main>
    );
  }
}
