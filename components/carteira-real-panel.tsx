'use client';

import { useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import type { ResultadoCarteiraApi } from '@/lib/carteira-metricas';

/**
 * Carregamento MANUAL (DEC-0088) da carteira real do cliente de teste fixo
 * (LUPO, código 8427 — só existe no Delphi). Nunca dispara sozinho: só ao
 * clicar no botão, por causa do risco documentado na ADR-0005 (consultar o
 * SQL Server 2005 do Delphi em tempo real pode travar a operação).
 *
 * Este painel é só o controle de carregar (botão + status) — a tabela de
 * resultado vive no widget "Tabela 1" de "Seu quadro" (ver
 * `components/painel-relatorios.tsx` e `components/board/widget-conteudo.tsx`).
 */
export function CarteiraRealPanel({
  onCarregando,
  onResultado,
}: {
  onCarregando: (carregando: boolean) => void;
  onResultado: (resultado: ResultadoCarteiraApi | null) => void;
}) {
  const [carregando, setCarregando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoCarteiraApi | null>(null);
  const [erroRequisicao, setErroRequisicao] = useState<string | null>(null);

  async function carregar() {
    setCarregando(true);
    onCarregando(true);
    setErroRequisicao(null);

    try {
      const resposta = await fetch('/api/carteira', { method: 'POST' });
      const corpo = (await resposta.json()) as ResultadoCarteiraApi;
      setResultado(corpo);
      onResultado(corpo);
    } catch {
      setErroRequisicao('Não foi possível falar com o servidor agora. Tente novamente.');
    } finally {
      setCarregando(false);
      onCarregando(false);
    }
  }

  const linhas = resultado?.delphi ?? [];

  return (
    <section className="flex flex-none flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Carteira do cliente (dados reais)</h2>
          <p className="text-xs text-muted-foreground">
            Cliente de teste fixo: LUPO · código 8427 (Delphi) — carregamento manual, nunca automático.
          </p>
        </div>
        <button
          type="button"
          data-testid="botao-carregar-carteira"
          onClick={() => void carregar()}
          disabled={carregando}
          className="inline-flex flex-none items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
        >
          {carregando ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
          )}
          Carregar dados do cliente
        </button>
      </div>

      {erroRequisicao && (
        <p
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
        >
          {erroRequisicao}
        </p>
      )}

      {resultado && (
        <div data-testid="resultado-carteira" className="flex flex-col gap-2">
          <p className="text-sm text-foreground">
            Cliente: <span className="font-medium">{resultado.nome}</span>
            {linhas.length > 0 && (
              <span className="text-muted-foreground"> · {linhas.length} título(s) encontrados</span>
            )}
          </p>

          {resultado.erro && (
            <p
              role="alert"
              className="flex items-start gap-1.5 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" strokeWidth={1.8} />
              {resultado.erro}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
