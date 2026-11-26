'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type Ref } from 'react';
import ReactGridLayout, { WidthProvider, type Layout, type ResizeHandleAxis } from 'react-grid-layout/legacy';
import { BarChart3, ChevronDown, Gauge, LayoutGrid, Maximize2, Plus, Table2 } from 'lucide-react';
import type { TipoWidget, Widget } from '@/lib/tipos-board';
import { COLUNAS_GRID, COLUNAS_GRID_MOBILE, LARGURA_MINIMA_DESKTOP, TAMANHO_MINIMO, empilharParaMobile } from '@/lib/grid-helpers';
import type { DadosCarteiraWidget } from './widget-conteudo';
import { WidgetCard } from './widget-card';

const GridComLargura = WidthProvider(ReactGridLayout);

const OPCOES_WIDGET: { tipo: TipoWidget; rotulo: string; Icone: typeof Gauge }[] = [
  { tipo: 'kpi', rotulo: 'KPI', Icone: Gauge },
  { tipo: 'grafico', rotulo: 'Gráfico', Icone: BarChart3 },
  { tipo: 'tabela', rotulo: 'Tabela', Icone: Table2 },
];

/** Shift+seta → passo de 1 célula na dimensão correspondente (resize). */
const PASSO_RESIZE_POR_TECLA: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export const QuadroWidgets = memo(function QuadroWidgets({
  widgets,
  onLayoutChange,
  onRemover,
  onAdicionar,
  onOrganizar,
  onMover,
  onRedimensionar,
  dadosCarteira,
}: {
  widgets: Widget[];
  onLayoutChange: (layout: Layout) => void;
  onRemover: (id: string) => void;
  onAdicionar: (tipo: TipoWidget) => void;
  onOrganizar: () => void;
  onMover: (id: string, dx: number, dy: number) => void;
  onRedimensionar: (id: string, dw: number, dh: number) => void;
  dadosCarteira?: DadosCarteiraWidget;
}) {
  const [menuAberto, setMenuAberto] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const botaoAdicionarRef = useRef<HTMLButtonElement>(null);

  // Inicializa como desktop pra bater com o HTML renderizado no servidor;
  // o useEffect corrige assim que o cliente consegue medir o viewport.
  const [desktop, setDesktop] = useState(true);

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(min-width: ${LARGURA_MINIMA_DESKTOP}px)`);
    setDesktop(mediaQuery.matches);

    function aoMudar(evento: MediaQueryListEvent) {
      setDesktop(evento.matches);
    }

    mediaQuery.addEventListener('change', aoMudar);
    return () => mediaQuery.removeEventListener('change', aoMudar);
  }, []);

  // Fecha o menu com Escape e devolve o foco pro botão que o abriu (só enquanto aberto).
  useEffect(() => {
    if (!menuAberto) return;

    function aoTeclar(evento: KeyboardEvent) {
      if (evento.key !== 'Escape') return;
      setMenuAberto(false);
      botaoAdicionarRef.current?.focus();
    }

    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [menuAberto]);

  /** Alça de redimensionar custom — precisa manter a classe `react-resizable-handle`:
   * é o seletor que o próprio react-grid-layout usa internamente para não
   * iniciar também um arrasto de mover quando o gesto começa nela. Vive
   * dentro do componente pra fechar sobre `widgets`/`onRedimensionar`. */
  const alcaRedimensionar = useCallback(
    (axis: ResizeHandleAxis, ref: Ref<HTMLElement>) => {
      function encaminharRef(elemento: HTMLSpanElement | null) {
        if (typeof ref === 'function') ref(elemento);
        else if (ref) ref.current = elemento;

        // Rótulo acessível depende do título do widget — descoberto pelo id no ancestral.
        const id = elemento?.closest('[data-widget-id]')?.getAttribute('data-widget-id');
        const widget = widgets.find((w) => w.id === id);
        elemento?.setAttribute(
          'aria-label',
          widget
            ? `Redimensionar widget ${widget.titulo}. Use Shift+setas para redimensionar.`
            : 'Redimensionar widget. Use Shift+setas para redimensionar.',
        );
      }

      // Em mobile o layout é derivado (empilharParaMobile) e não é persistido:
      // um resize feito nesse modo gravaria coordenadas de 2 colunas de volta
      // no layout canônico de 6 colunas. Por isso a alça sai do modo mobile
      // inerte — sem tecla, sem foco e escondida — e não só sem o mouse.
      function aoTeclar(evento: ReactKeyboardEvent<HTMLSpanElement>) {
        if (!desktop || !evento.shiftKey) return;
        const id = evento.currentTarget.closest('[data-widget-id]')?.getAttribute('data-widget-id');
        const passo = PASSO_RESIZE_POR_TECLA[evento.key];
        if (!id || !passo) return;
        evento.preventDefault();
        onRedimensionar(id, passo[0], passo[1]);
      }

      return (
        <span
          ref={encaminharRef}
          role="button"
          tabIndex={desktop ? 0 : -1}
          aria-hidden={desktop ? undefined : 'true'}
          onKeyDown={aoTeclar}
          className={`react-resizable-handle react-resizable-handle-${axis} absolute bottom-1 right-1 z-10 flex h-5 w-5 cursor-nwse-resize items-center justify-center rounded-md text-muted-foreground/50 transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card ${desktop ? '' : 'hidden'}`}
        >
          <Maximize2 className="h-3 w-3 rotate-90" strokeWidth={2} />
        </span>
      );
    },
    [widgets, onRedimensionar, desktop],
  );

  // Mobile usa um layout DERIVADO (coluna única), nunca o salvo: migrar para o
  // `Responsive` + `layouts` por breakpoint obrigaria mudar `Widget`/`Visao` e
  // migrar as visões já gravadas no localStorage, e o bug era só corte visual.
  // `onLayoutChange` fica desligado aqui de propósito: o `correctBounds` da lib
  // clampa `w` para caber em 2 colunas e emitiria esse layout esmagado de volta,
  // destruindo o arranjo de 6 colunas do usuário.
  const widgetsParaLayout = useMemo(
    () => (desktop ? widgets : empilharParaMobile(widgets)),
    [desktop, widgets],
  );

  const layout: Layout = useMemo(
    () =>
      widgetsParaLayout.map((widget) => ({
        i: widget.id,
        x: widget.x,
        y: widget.y,
        w: widget.w,
        h: widget.h,
        minW: TAMANHO_MINIMO[widget.tipo].w,
        minH: TAMANHO_MINIMO[widget.tipo].h,
      })),
    [widgetsParaLayout],
  );

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <div className="flex flex-none items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold text-foreground">Seu quadro</h2>

        <div className="flex items-center gap-2">
          {widgets.length > 0 && (
            <button
              type="button"
              data-testid="botao-organizar"
              onClick={onOrganizar}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
            >
              <LayoutGrid className="h-4 w-4" strokeWidth={2} />
              Organizar automaticamente
            </button>
          )}

          <div ref={menuRef} className="relative">
            <button
              ref={botaoAdicionarRef}
              type="button"
              data-testid="botao-adicionar-widget"
              aria-haspopup="menu"
              aria-expanded={menuAberto}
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
                <div role="menu" className="absolute right-0 z-20 mt-2 w-44 rounded-xl border border-border bg-card p-1.5 shadow-card">
                  {OPCOES_WIDGET.map(({ tipo, rotulo, Icone }) => (
                    <button
                      key={tipo}
                      type="button"
                      role="menuitem"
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
          <div className="md:min-w-[46rem]">
            <GridComLargura
              className="layout"
              layout={layout}
              cols={desktop ? COLUNAS_GRID : COLUNAS_GRID_MOBILE}
              rowHeight={96}
              margin={[16, 16]}
              containerPadding={[0, 0]}
              // Default da própria lib — explícito aqui só pra deixar a intenção clara:
              // resolve buraco vertical, não horizontal (por isso existe "Organizar automaticamente").
              // Consequência: na alça de mover, Shift à parte, ArrowUp/ArrowDown alteram
              // o `y`, mas a compactação puxa o widget de volta pro topo — sem efeito
              // visível. Isso tem paridade com o mouse (arrastar verticalmente faz o
              // mesmo), então não é bug: a ordem vertical é efeito da compactação, não
              // da posição solta de cada widget.
              compactType="vertical"
              isDraggable={desktop}
              isResizable={desktop}
              draggableHandle=".widget-drag-handle"
              draggableCancel=".widget-remove-btn"
              resizeHandles={['se']}
              resizeHandle={alcaRedimensionar}
              onLayoutChange={desktop ? onLayoutChange : undefined}
            >
              {widgets.map((widget) => (
                <div
                  key={widget.id}
                  data-widget-id={widget.id}
                  className="widget-card overflow-hidden rounded-2xl border border-border bg-card p-3.5 shadow-card"
                >
                  <WidgetCard
                    widget={widget}
                    onRemover={onRemover}
                    onMover={onMover}
                    editavel={desktop}
                    dadosCarteira={dadosCarteira}
                  />
                </div>
              ))}
            </GridComLargura>
          </div>
        )}
      </div>
    </section>
  );
});
