'use client';

import { useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import type { ResultadoCarteiraApi } from '@/lib/carteira-metricas';

/**
 * Carregamento MANUAL (DEC-0088) da carteira do cliente logado (quem é o
 * cliente o servidor decide, em `lib/server/cliente-logado.ts`; o navegador não
 * manda código nenhum). Nunca dispara sozinho: só ao
 * clicar no botão, por causa do risco documentado na ADR-0005 (consultar o
 * SQL Server 2005 do Delphi em tempo real pode travar a operação).
 *
 * Este painel é só o botão de carregar — o resultado (saldo, títulos,
 * devolvidos etc.) aparece diretamente nos cards reais do dashboard
 * (`components/ui/glassy-dashboard.tsx`, `MetricCarteira`), que já tratam os
 * estados pendente/carregando/erro/pronto. Por isso, tanto o erro da API
 * (`resultado.erro`) quanto o erro de rede (`catch` do fetch) são repassados
 * via `onResultado`, sem UI de erro própria aqui.
 */
export function CarteiraRealPanel({
  onCarregando,
  onResultado,
}: {
  onCarregando: (carregando: boolean) => void;
  onResultado: (resultado: ResultadoCarteiraApi | null) => void;
}) {
  const [carregando, setCarregando] = useState(false);

  async function carregar() {
    setCarregando(true);
    onCarregando(true);

    try {
      const resposta = await fetch('/api/carteira', { method: 'POST' });
      const corpo = (await resposta.json()) as ResultadoCarteiraApi;
      onResultado(corpo);
    } catch {
      onResultado({
        nome: '',
        codigoCliente: '',
        linhas: null,
        origens: { delphi: null, web: null },
        erro: 'Não foi possível falar com o servidor agora. Tente novamente.',
      });
    } finally {
      setCarregando(false);
      onCarregando(false);
    }
  }

  return (
    <button
      type="button"
      data-testid="botao-carregar-carteira"
      onClick={() => void carregar()}
      disabled={carregando}
      // Classe do próprio `GlassyDashboard` (ver `.gd-carteira-botao` em
      // `glassy-dashboard.tsx`), não do design system geral do app: este botão vive
      // dentro de `.gd-top-actions`, que tem seu próprio sistema de cor (`--gd-*`).
      // Usar classes Tailwind (`hover:bg-muted`, `border-border` etc.) misturava
      // tokens que não mudam juntos entre os temas e sumia o contraste no escuro.
      className="gd-carteira-botao"
    >
      {carregando ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
      )}
      Carregar dados do cliente
    </button>
  );
}
