import { BarChart3, Gauge, Table2, X } from 'lucide-react';
import type { Widget } from '@/lib/tipos-board';
import { WidgetConteudo } from './widget-conteudo';

const ICONE_POR_TIPO = {
  kpi: Gauge,
  grafico: BarChart3,
  tabela: Table2,
} as const;

/**
 * Conteúdo interno de um card do board. O `<div>` que vira item de grade de
 * verdade (com `react-grid-item`, drag, resize) é o pai direto no board —
 * aqui dentro é só cabeçalho + corpo, sem nenhum papel na posição/tamanho.
 */
export function WidgetCard({ widget, onRemover }: { widget: Widget; onRemover: (id: string) => void }) {
  const Icone = ICONE_POR_TIPO[widget.tipo];

  return (
    <div className="flex h-full flex-col gap-2.5">
      <div className="widget-drag-handle flex flex-none cursor-grab items-start gap-2 active:cursor-grabbing">
        <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icone className="h-4 w-4" strokeWidth={1.8} />
        </span>
        <h3 className="min-w-0 flex-1 truncate pt-1 text-sm font-semibold text-foreground" title={widget.titulo}>
          {widget.titulo}
        </h3>
        <button
          type="button"
          onClick={() => onRemover(widget.id)}
          aria-label={`Remover widget ${widget.titulo}`}
          className="widget-remove-btn flex h-7 w-7 flex-none items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger"
        >
          <X className="h-4 w-4" strokeWidth={1.8} />
        </button>
      </div>

      <div className="min-h-0 flex-1">
        <WidgetConteudo tipo={widget.tipo} />
      </div>
    </div>
  );
}
