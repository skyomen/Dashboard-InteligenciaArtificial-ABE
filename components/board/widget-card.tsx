import { BarChart3, Gauge, Table2, X } from 'lucide-react';
import { memo, type KeyboardEvent } from 'react';
import type { Widget } from '@/lib/tipos-board';
import { WidgetConteudo, type DadosCarteiraWidget } from './widget-conteudo';

const ICONE_POR_TIPO = {
  kpi: Gauge,
  grafico: BarChart3,
  tabela: Table2,
} as const;

/** Seta (sem Shift) → passo de 1 célula na direção correspondente. */
const PASSO_POR_TECLA: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * Conteúdo interno de um card do board. O `<div>` que vira item de grade de
 * verdade (com `react-grid-item`, drag, resize) é o pai direto no board —
 * aqui dentro é só cabeçalho + corpo, sem nenhum papel na posição/tamanho.
 */
export const WidgetCard = memo(function WidgetCard({
  widget,
  onRemover,
  onMover,
  editavel,
  dadosCarteira,
}: {
  widget: Widget;
  onRemover: (id: string) => void;
  onMover: (id: string, dx: number, dy: number) => void;
  editavel: boolean;
  dadosCarteira?: DadosCarteiraWidget;
}) {
  const Icone = ICONE_POR_TIPO[widget.tipo];

  // Shift+seta é do resize (ver alcaRedimensionar); sem edição, a alça de mover nem recebe foco.
  function aoTeclarMover(evento: KeyboardEvent<HTMLDivElement>) {
    if (!editavel || evento.shiftKey) return;
    const passo = PASSO_POR_TECLA[evento.key];
    if (!passo) return;
    evento.preventDefault();
    onMover(widget.id, passo[0], passo[1]);
  }

  return (
    <div className="flex h-full flex-col gap-2.5">
      <div
        className="widget-drag-handle flex flex-none cursor-grab items-start gap-2 rounded-lg active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card"
        tabIndex={editavel ? 0 : -1}
        role="button"
        aria-label={`Mover widget ${widget.titulo}. Use as setas para mover.`}
        onKeyDown={aoTeclarMover}
      >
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
        <WidgetConteudo tipo={widget.tipo} fonteKpi={widget.fonteKpi} dadosCarteira={dadosCarteira} />
      </div>
    </div>
  );
});
