'use client';

import { memo } from 'react';
import { Layers, Save, Trash2 } from 'lucide-react';
import type { Visao } from '@/lib/tipos-board';

function formatarData(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const MinhasVisoes = memo(function MinhasVisoes({
  visoes,
  onSalvar,
  onCarregar,
  onExcluir,
}: {
  visoes: Visao[];
  onSalvar: () => void;
  onCarregar: (visao: Visao) => void;
  onExcluir: (id: string) => void;
}) {
  return (
    <section className="flex max-h-full flex-none flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft lg:w-72">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-primary" strokeWidth={1.8} />
          <h2 className="text-sm font-semibold text-foreground">Minhas Visões</h2>
        </div>
        <button
          type="button"
          data-testid="botao-salvar-visao"
          onClick={onSalvar}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
        >
          <Save className="h-3.5 w-3.5" strokeWidth={1.8} />
          Salvar visão atual
        </button>
      </div>

      {/* Lista sempre no DOM (mesmo vazia): um teste automatizado que espera
          por `[data-testid="lista-visoes"]` não deve depender de já existir
          visão salva para o seletor aparecer. */}
      <ul data-testid="lista-visoes" className="flex flex-col gap-1.5 overflow-y-auto">
        {visoes.length === 0 ? (
          <li className="text-xs text-muted-foreground">
            Nenhuma visão salva ainda. Monte o quadro do jeito que quiser e clique em &ldquo;Salvar
            visão atual&rdquo;.
          </li>
        ) : (
          visoes.map((visao) => (
            <li key={visao.id}>
              <div className="group flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-2 transition-colors hover:border-primary/30 hover:bg-primary/5">
                <button
                  type="button"
                  onClick={() => onCarregar(visao)}
                  className="min-w-0 flex-1 text-left"
                  title={`Carregar visão "${visao.nome}"`}
                >
                  <p className="truncate text-sm font-medium text-foreground">{visao.nome}</p>
                  <p className="text-[11px] text-muted-foreground">{formatarData(visao.atualizadoEm)}</p>
                </button>
                <button
                  type="button"
                  aria-label={`Excluir visão ${visao.nome}`}
                  onClick={() => onExcluir(visao.id)}
                  className="flex-none rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                </button>
              </div>
            </li>
          ))
        )}
      </ul>
    </section>
  );
});
