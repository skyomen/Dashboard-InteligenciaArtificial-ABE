'use client';

import { useCallback, useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type Ref } from 'react';
import ReactGridLayout, { WidthProvider, type Layout, type ResizeHandleAxis } from 'react-grid-layout/legacy';
import { GripVertical, Maximize2, Pencil } from 'lucide-react';

// Mesma lib/versão/import do board antigo (`components/board/quadro-widgets.tsx`):
// react-grid-layout/legacy não empacota CSS próprio nem usa react-resizable como
// dependência separada — por isso o handle de resize é todo custom (ver mais abaixo).
const GridComLargura = WidthProvider(ReactGridLayout);

/** Chave de persistência do arranjo customizado da Central de Comando (só
 * institucional). Guarda apenas posição/tamanho (i, x, y, w, h) de cada card —
 * nunca o conteúdo em si. */
const CHAVE_LAYOUT_COMANDO = 'relatorios-abe-layout-comando';

/** Mesmo valor de referência numérica de `LARGURA_MINIMA_DESKTOP` em
 * `lib/grid-helpers.ts` (board antigo, tipo `Widget`) — repetido aqui como
 * constante local em vez de importar aquele arquivo, que é específico do board
 * antigo e não deve ganhar uma dependência nova vinda da Central de Comando. */
const LARGURA_MINIMA_DESKTOP = 768;

/** Grade de 12 colunas (pedido explícito), independente das `COLUNAS_GRID` (6) do
 * board antigo. */
const COLUNAS_GRID_COMANDO = 12;

export type ItemGradeComando = {
  id: string;
  node: ReactNode;
  /** Rótulo legível usado só nos `aria-label` das alças de mover/redimensionar.
   * Cai pro próprio `id` quando ausente. Campo adicionado além do pedido original
   * (que previa só id/node/minW/minH): a alça de mover precisa dizer "qual card
   * é" (pedido explícito) e ids como "valor-pago"/"automation-activity" não são
   * um texto apresentável — decisão de implementação, não mudança de escopo. */
  titulo?: string;
  minW?: number;
  minH?: number;
};

export interface GradeComandoProps {
  items: ItemGradeComando[];
  layoutPadrao: Layout;
}

/** Seta (sem Shift) → passo de 1 célula na direção correspondente (mover). Mesma
 * tabela de `components/board/widget-card.tsx`. */
const PASSO_MOVER_POR_TECLA: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Shift+seta → passo de 1 célula na dimensão correspondente (resize). Mesma
 * tabela de `components/board/quadro-widgets.tsx`. */
const PASSO_RESIZE_POR_TECLA: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function moverEntrada(layout: Layout, id: string, dx: number, dy: number, cols = COLUNAS_GRID_COMANDO): Layout {
  return layout.map(entrada => {
    if (entrada.i !== id) return entrada;
    const x = Math.min(Math.max(entrada.x + dx, 0), Math.max(0, cols - entrada.w));
    const y = Math.max(entrada.y + dy, 0);
    return { ...entrada, x, y };
  });
}

function redimensionarEntrada(layout: Layout, id: string, dw: number, dh: number, cols = COLUNAS_GRID_COMANDO): Layout {
  return layout.map(entrada => {
    if (entrada.i !== id) return entrada;
    const minimoW = entrada.minW ?? 1;
    const minimoH = entrada.minH ?? 1;
    const w = Math.min(Math.max(entrada.w + dw, minimoW), Math.max(minimoW, cols - entrada.x));
    const h = Math.max(entrada.h + dh, minimoH);
    return { ...entrada, w, h };
  });
}

/** Valida um layout lido do localStorage: precisa ser um array com exatamente os
 * mesmos ids do layout padrão (nem a mais, nem a menos, sem repetição) e campos
 * numéricos válidos em x/y/w/h. Um layout de uma versão anterior (card
 * adicionado/removido/renomeado depois) é descartado por inteiro — não dá pra
 * misturar parcialmente sem arriscar sobreposição. */
function layoutSalvoValido(valor: unknown, idsEsperados: ReadonlySet<string>): valor is Layout {
  if (!Array.isArray(valor) || valor.length !== idsEsperados.size) return false;
  const vistos = new Set<string>();
  for (const entrada of valor) {
    if (!entrada || typeof entrada !== 'object') return false;
    const { i, x, y, w, h } = entrada as Record<string, unknown>;
    if (typeof i !== 'string' || !idsEsperados.has(i) || vistos.has(i)) return false;
    if (typeof x !== 'number' || typeof y !== 'number' || typeof w !== 'number' || typeof h !== 'number') return false;
    vistos.add(i);
  }
  return true;
}

/**
 * Grade livre (mover/redimensionar com animação, persistida em localStorage) da
 * Central de Comando — só usada em modo institucional (`GlassyDashboard`
 * `institucional`). Fora do modo de edição os cards ficam exatamente onde o
 * layout (padrão ou salvo) manda, sem nenhuma alça visível e sem risco de mexer
 * sem querer. Em mobile (abaixo de `LARGURA_MINIMA_DESKTOP`) cai pra uma pilha
 * simples, sem montar `react-grid-layout` — mesma ideia de
 * `components/board/quadro-widgets.tsx`.
 */
export function GradeComando({ items, layoutPadrao }: GradeComandoProps) {
  const [layout, setLayout] = useState<Layout>(layoutPadrao);
  const [editando, setEditando] = useState(false);

  // Inicializa como desktop pra bater com o HTML renderizado no servidor; o
  // useEffect corrige assim que o cliente consegue medir o viewport (mesmo
  // padrão de `quadro-widgets.tsx`, evita mismatch de hidratação).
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

  // Lê o arranjo salvo uma única vez, no cliente (evita mismatch de hidratação
  // SSR — o componente nem roda no servidor em termos de efeito). `layoutPadrao`
  // é uma constante de módulo (ver `glassy-dashboard.tsx`), com identidade
  // estável entre renders, então este efeito não refaz a leitura à toa.
  useEffect(() => {
    try {
      const bruto = localStorage.getItem(CHAVE_LAYOUT_COMANDO);
      if (!bruto) return;
      const idsEsperados = new Set(layoutPadrao.map(entrada => entrada.i));
      const parsed: unknown = JSON.parse(bruto);
      if (layoutSalvoValido(parsed, idsEsperados)) setLayout(parsed);
    } catch {
      // JSON inválido ou localStorage indisponível (ex. modo privado) — mantém o padrão.
    }
  }, [layoutPadrao]);

  const itemPorId = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);

  // minW/minH sempre vêm de `items` (fonte da verdade atual sobre o tamanho
  // mínimo legível de cada card), nunca do que foi serializado no localStorage —
  // assim um ajuste futuro nos mínimos não fica "preso" num arranjo salvo antes
  // da mudança.
  const layoutParaGrade: Layout = useMemo(
    () => layout.map(entrada => ({
      ...entrada,
      minW: itemPorId.get(entrada.i)?.minW,
      minH: itemPorId.get(entrada.i)?.minH,
    })),
    [layout, itemPorId],
  );

  const aplicarNovoLayout = useCallback((novoLayout: Layout) => {
    setLayout(novoLayout);
    try {
      localStorage.setItem(
        CHAVE_LAYOUT_COMANDO,
        JSON.stringify(novoLayout.map(({ i, x, y, w, h }) => ({ i, x, y, w, h }))),
      );
    } catch {
      // localStorage indisponível — a sessão atual segue funcionando, só não persiste.
    }
  }, []);

  const moverViaTeclado = useCallback(
    (id: string, dx: number, dy: number) => aplicarNovoLayout(moverEntrada(layout, id, dx, dy)),
    [layout, aplicarNovoLayout],
  );

  const redimensionarViaTeclado = useCallback(
    (id: string, dw: number, dh: number) => aplicarNovoLayout(redimensionarEntrada(layout, id, dw, dh)),
    [layout, aplicarNovoLayout],
  );

  /** Alça de mover: Seta (sem Shift) move 1 célula. Mesmo padrão de
   * `widget-card.tsx` (`aoTeclarMover`). */
  function aoTeclarMover(evento: ReactKeyboardEvent<HTMLSpanElement>) {
    if (!editando || evento.shiftKey) return;
    const id = evento.currentTarget.closest('[data-grade-id]')?.getAttribute('data-grade-id');
    const passo = PASSO_MOVER_POR_TECLA[evento.key];
    if (!id || !passo) return;
    evento.preventDefault();
    moverViaTeclado(id, passo[0], passo[1]);
  }

  /** Alça de redimensionar custom — precisa manter a classe `react-resizable-handle`:
   * é o seletor que o próprio react-grid-layout usa internamente para não
   * iniciar também um arrasto de mover quando o gesto começa nela. Copiado de
   * `alcaRedimensionar` em `quadro-widgets.tsx`, com Shift+setas e aria-label
   * dinâmico mantidos. */
  const alcaRedimensionar = useCallback(
    (axis: ResizeHandleAxis, ref: Ref<HTMLElement>) => {
      function encaminharRef(elemento: HTMLSpanElement | null) {
        if (typeof ref === 'function') ref(elemento);
        else if (ref) ref.current = elemento;

        const id = elemento?.closest('[data-grade-id]')?.getAttribute('data-grade-id');
        const item = id ? itemPorId.get(id) : undefined;
        const titulo = item?.titulo ?? item?.id;
        elemento?.setAttribute(
          'aria-label',
          titulo ? `Redimensionar ${titulo}. Use Shift+setas para redimensionar.` : 'Redimensionar card. Use Shift+setas para redimensionar.',
        );
      }

      function aoTeclar(evento: ReactKeyboardEvent<HTMLSpanElement>) {
        if (!editando || !evento.shiftKey) return;
        const id = evento.currentTarget.closest('[data-grade-id]')?.getAttribute('data-grade-id');
        const passo = PASSO_RESIZE_POR_TECLA[evento.key];
        if (!id || !passo) return;
        evento.preventDefault();
        redimensionarViaTeclado(id, passo[0], passo[1]);
      }

      return (
        <span
          ref={encaminharRef}
          role="button"
          tabIndex={editando ? 0 : -1}
          aria-hidden={editando ? undefined : 'true'}
          onKeyDown={aoTeclar}
          className={`react-resizable-handle react-resizable-handle-${axis}`}
          style={{ display: editando ? undefined : 'none' }}
        >
          <Maximize2 aria-hidden="true" />
        </span>
      );
    },
    [itemPorId, editando, redimensionarViaTeclado],
  );

  // Mobile: pilha simples na ordem recebida, sem grid absoluto nem drag/resize —
  // mesmo comportamento responsivo de sempre, só que sem `react-grid-layout`
  // montado (não há o que compactar/arrastar numa coluna só).
  if (!desktop) {
    return (
      <div className="gd-grade-pilha">
        {items.map(item => <div key={item.id} data-grade-id={item.id}>{item.node}</div>)}
      </div>
    );
  }

  return (
    <div className="gd-grade-comando">
      <div className="gd-grade-toolbar">
        <button
          type="button"
          className={editando ? 'gd-primary' : 'gd-secondary'}
          aria-pressed={editando}
          onClick={() => setEditando(valor => !valor)}
        >
          <Pencil aria-hidden="true" />
          {editando ? 'Concluir edição' : 'Editar layout'}
        </button>
      </div>
      <GridComLargura
        className="gd-grade-layout"
        layout={layoutParaGrade}
        cols={COLUNAS_GRID_COMANDO}
        rowHeight={32}
        margin={[12, 12]}
        containerPadding={[0, 0]}
        // Mesma observação de `quadro-widgets.tsx`: resolve buraco vertical, não
        // horizontal — suficiente aqui porque não há um botão "organizar
        // automaticamente" nesta grade (os 9 cards são fixos, não é um board
        // livre de widgets quaisquer).
        compactType="vertical"
        isDraggable={editando}
        isResizable={editando}
        draggableHandle=".gd-grade-alca"
        resizeHandles={['se']}
        resizeHandle={alcaRedimensionar}
        onLayoutChange={editando ? aplicarNovoLayout : undefined}
      >
        {items.map(item => (
          <div key={item.id} data-grade-id={item.id} className="gd-grade-item">
            <span
              className="gd-grade-alca"
              role="button"
              tabIndex={editando ? 0 : -1}
              aria-hidden={editando ? undefined : 'true'}
              aria-label={`Mover ${item.titulo ?? item.id}. Use as setas para mover.`}
              onKeyDown={aoTeclarMover}
              style={{ display: editando ? undefined : 'none' }}
            >
              <GripVertical aria-hidden="true" />
            </span>
            {item.node}
          </div>
        ))}
      </GridComLargura>
    </div>
  );
}
