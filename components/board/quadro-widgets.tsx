'use client';

import { useRef, useState, type Ref } from 'react';
import ReactGridLayout, { WidthProvider, type Layout, type ResizeHandleAxis } from 'react-grid-layout/legacy';
import { BarChart3, ChevronDown, Gauge, Maximize2, Plus, Table2 } from 'lucide-react';
import type { TipoWidget, Widget } from '@/lib/tipos-board';
import { COLUNAS_GRID, TAMANHO_MINIMO } from '@/lib/grid-helpers';
import { WidgetCard } from './widget-card';

const GridComLargura = WidthProvider(ReactGridLayout);

const OPCOES_WIDGET: { tipo: TipoWidget; rotulo: string; Icone: typeof Gauge }[] = [
  { tipo: 'kpi', rotulo: 'KPI', Icone: Gauge },
  { tipo: 'grafico', rotulo: 'Gráfico', Icone: BarChart3 },
  { tipo: 'tabela', rotulo: 'Tabela', Icone: Table2 },
];

/** Alça de redimensionar custom — precisa manter a classe `react-resizable-handle`:
 * é o seletor que o próprio react-grid-layout usa internamente para não
 * iniciar também um arrasto de mover quando o gesto começa nela. */
function alcaRedimensionar(axis: ResizeHandleAxis, ref: Ref<HTMLElement>) {
  return (
    <span
      ref={ref as Ref<HTMLSpanElement>}
      className={`react-resizable-handle react-resizable-handle-${axis} absolute bottom-1 right-1 z-10 flex h-5 w-5 cursor-nwse-resize items-center justify-center rounded-md text-muted-foreground/50 transition-colors hover:bg-primary/10 hover:text-primary`}
    >
      <Maximize2 className="h-3 w-3 rotate-90" strokeWidth={2} />
    </span>
  );
}

export function QuadroWidgets({
  widgets,
  onLayoutChange,
  onRemover,
  onAdicionar,
}: {
  widgets: Widget[];
  onLayoutChange: (layout: Layout) => void;
  onRemover: (id: string) => void;
  onAdicionar: (tipo: TipoWidget) => void;
}) {
  const [menuAberto, setMenuAberto] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const layout: Layout = widgets.map((widget) => ({
    i: widget.id,
    x: widget.x,
    y: widget.y,
    w: widget.w,
    h: widget.h,
    minW: TAMANHO_MINIMO[widget.tipo].w,
    minH: TAMANHO_MINIMO[widget.tipo].h,
  }));

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-none items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold text-foreground">Seu quadro</h2>

        <div ref={menuRef} className="relative">
          <button
            type="button"
            data-testid="botao-adicionar-widget"
            onClick={() => setMenuAberto((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-deep"
          >
            <Plus className="h-4 w-4" strokeWidth={2} />
            Adicionar widget
            <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
          </button>

          {menuAberto && (
            <>
              {/* Fecha o menu ao clicar fora, sem precisar de lib de outside-click. */}
              <button
                type="button"
                aria-hidden="true"
                tabIndex={-1}
                className="fixed inset-0 z-10 cursor-default"
                onClick={() => setMenuAberto(false)}
              />
              <div className="absolute right-0 z-20 mt-2 w-44 rounded-xl border border-border bg-card p-1.5 shadow-card">
                {OPCOES_WIDGET.map(({ tipo, rotulo, Icone }) => (
                  <button
                    key={tipo}
                    type="button"
                    onClick={() => {
                      onAdicionar(tipo);
                      setMenuAberto(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:bg-muted"
                  >
                    <Icone className="h-4 w-4 text-primary" strokeWidth={1.8} />
                    {rotulo}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div
        data-testid="grid-board"
        className="min-h-0 flex-1 overflow-auto rounded-2xl border border-dashed border-border bg-muted/20 p-3"
      >
        {widgets.length === 0 ? (
          <div className="flex h-full min-h-[14rem] flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm font-medium text-foreground">Seu quadro está vazio</p>
            <p className="max-w-xs text-xs text-muted-foreground">
              Use &ldquo;Adicionar widget&rdquo; para montar sua visão com KPIs, gráficos e tabelas.
            </p>
          </div>
        ) : (
          <div className="min-w-[46rem]">
            <GridComLargura
              className="layout"
              layout={layout}
              cols={COLUNAS_GRID}
              rowHeight={96}
              margin={[16, 16]}
              containerPadding={[0, 0]}
              draggableHandle=".widget-drag-handle"
              draggableCancel=".widget-remove-btn"
              resizeHandles={['se']}
              resizeHandle={alcaRedimensionar}
              onLayoutChange={onLayoutChange}
            >
              {widgets.map((widget) => (
                <div key={widget.id} className="widget-card overflow-hidden rounded-2xl border border-border bg-card p-3.5 shadow-card">
                  <WidgetCard widget={widget} onRemover={onRemover} />
                </div>
              ))}
            </GridComLargura>
          </div>
        )}
      </div>
    </section>
  );
}
