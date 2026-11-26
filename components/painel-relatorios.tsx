'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Layout } from 'react-grid-layout/legacy';
import { AssistenteFlutuante } from '@/components/assistente-flutuante';
import { CarteiraRealPanel } from '@/components/carteira-real-panel';
import { FiltrosBar } from '@/components/board/filtros-bar';
import { MinhasVisoes } from '@/components/board/minhas-visoes';
import { QuadroWidgets } from '@/components/board/quadro-widgets';
import type { ContextoCarteira } from '@/lib/assistente-stub';
import { calcularMetricasCarteira, type ResultadoCarteiraApi } from '@/lib/carteira-metricas';
import { TAMANHO_PADRAO, compactarWidgets, encontrarPosicaoLivre, moverWidget, redimensionarWidget } from '@/lib/grid-helpers';
import { FILTROS_INICIAIS, type Filtros, type TipoWidget, type Visao, type Widget } from '@/lib/tipos-board';
import { excluirVisao, listarVisoes, salvarVisao } from '@/lib/visoes-local';

const ROTULO_POR_TIPO: Record<TipoWidget, string> = {
  kpi: 'Indicador',
  grafico: 'Gráfico',
  tabela: 'Tabela',
};

const WIDGETS_INICIAIS: Widget[] = [
  { id: 'exemplo-kpi-saldo', tipo: 'kpi', titulo: 'Indicador 1', fonteKpi: 'saldo-devedor', x: 0, y: 0, w: 2, h: 2 },
  { id: 'exemplo-kpi-pago', tipo: 'kpi', titulo: 'Indicador 2', fonteKpi: 'valor-pago', x: 0, y: 2, w: 2, h: 2 },
  { id: 'exemplo-grafico', tipo: 'grafico', titulo: 'Gráfico 1', x: 2, y: 0, w: 4, h: 4 },
  { id: 'exemplo-tabela', tipo: 'tabela', titulo: 'Tabela 1', x: 0, y: 4, w: 6, h: 5 },
];

export function PainelRelatorios() {
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_INICIAIS);
  const [widgets, setWidgets] = useState<Widget[]>(WIDGETS_INICIAIS);
  const [visoes, setVisoes] = useState<Visao[]>([]);
  const [resultadoCarteira, setResultadoCarteira] = useState<ResultadoCarteiraApi | null>(null);
  const [carregandoCarteira, setCarregandoCarteira] = useState(false);

  // Delphi é a fonte usada para o cliente de teste fixo (LUPO, 8427); `web`
  // fica de reserva para quando o código vier de um cliente só-ABEWEB.
  const linhasCarteira = resultadoCarteira?.delphi ?? resultadoCarteira?.web ?? [];

  // linhasCarteira é derivado do mesmo resultadoCarteira, não precisa entrar nas deps.
  const metricasCarteira = useMemo(
    () =>
      resultadoCarteira && !resultadoCarteira.erro && linhasCarteira.length > 0
        ? calcularMetricasCarteira(linhasCarteira)
        : null,
    [resultadoCarteira],
  );

  const contextoCarteira: ContextoCarteira | undefined =
    metricasCarteira && resultadoCarteira
      ? {
          nome: resultadoCarteira.nome,
          totalTitulos: metricasCarteira.totalTitulos,
          valorTotalSaldo: metricasCarteira.valorTotalSaldoDevedor,
        }
      : undefined;

  // Espelham o estado mais recente de filtros/widgets em refs, para
  // `salvarVisaoAtual` poder lê-los sem precisar deles como dependência do
  // useCallback — senão essa função (passada como `onSalvar` pro
  // `MinhasVisoes` memoizado) mudaria de identidade a cada letra digitada em
  // um filtro ou a cada arrasto de widget, anulando o React.memo do filho.
  const filtrosRef = useRef(filtros);
  const widgetsRef = useRef(widgets);

  useEffect(() => {
    filtrosRef.current = filtros;
  }, [filtros]);

  useEffect(() => {
    widgetsRef.current = widgets;
  }, [widgets]);

  useEffect(() => {
    setVisoes(listarVisoes());
  }, []);

  const atualizarFiltros = useCallback((patch: Partial<Filtros>) => {
    setFiltros((atual) => ({ ...atual, ...patch }));
  }, []);

  const aoMudarLayout = useCallback((layout: Layout) => {
    setWidgets((atual) =>
      atual.map((widget) => {
        const item = layout.find((l) => l.i === widget.id);
        if (!item) return widget;
        // Preserva a referência quando nada mudou: `onLayoutChange` da lib
        // devolve o layout inteiro a cada arrasto/resize, não só o item
        // mexido — sem este early-return todo widget ganharia um objeto novo
        // a cada evento, e o React.memo do `WidgetCard` (que vive em lista)
        // nunca bateria, mesmo memoizado.
        if (item.x === widget.x && item.y === widget.y && item.w === widget.w && item.h === widget.h) {
          return widget;
        }
        return { ...widget, x: item.x, y: item.y, w: item.w, h: item.h };
      }),
    );
  }, []);

  const adicionarWidget = useCallback((tipo: TipoWidget) => {
    setWidgets((atual) => {
      const { w, h } = TAMANHO_PADRAO[tipo];
      const { x, y } = encontrarPosicaoLivre(atual, w, h);
      const numero = atual.filter((widget) => widget.tipo === tipo).length + 1;
      const novo: Widget = {
        id: crypto.randomUUID(),
        tipo,
        titulo: `${ROTULO_POR_TIPO[tipo]} ${numero}`,
        x,
        y,
        w,
        h,
        ...(tipo === 'kpi' ? { fonteKpi: 'saldo-devedor' as const } : {}),
      };
      return [...atual, novo];
    });
  }, []);

  const removerWidget = useCallback((id: string) => {
    setWidgets((atual) => atual.filter((widget) => widget.id !== id));
  }, []);

  const organizarWidgets = useCallback(() => {
    setWidgets((atual) => compactarWidgets(atual));
  }, []);

  const moverWidgetTeclado = useCallback((id: string, dx: number, dy: number) => {
    setWidgets((atual) => moverWidget(atual, id, dx, dy));
  }, []);

  const redimensionarWidgetTeclado = useCallback((id: string, dw: number, dh: number) => {
    setWidgets((atual) => redimensionarWidget(atual, id, dw, dh));
  }, []);

  const salvarVisaoAtual = useCallback(() => {
    const nome = window.prompt('Nome da visão:');
    if (!nome || !nome.trim()) return;

    salvarVisao({
      id: crypto.randomUUID(),
      nome: nome.trim(),
      widgets: widgetsRef.current,
      filtros: filtrosRef.current,
      atualizadoEm: new Date().toISOString(),
    });
    setVisoes(listarVisoes());
  }, []);

  const carregarVisao = useCallback((visao: Visao) => {
    setWidgets(visao.widgets);
    setFiltros(visao.filtros);
  }, []);

  const excluirVisaoAtual = useCallback(
    (id: string) => {
      const visao = visoes.find((v) => v.id === id);
      const confirmou = window.confirm(`Excluir a visão "${visao?.nome ?? ''}"? Esta ação não pode ser desfeita.`);
      if (!confirmou) return;

      excluirVisao(id);
      setVisoes(listarVisoes());
    },
    [visoes],
  );

  return (
    // Shell de altura travada (`h-dvh`/`overflow-hidden`) só a partir de `md`: em
    // tela estreita não sobra espaço pro quadro depois do cabeçalho/filtros, e ele
    // fica espremido a ponto de esconder widget — abaixo de `md` a página rola.
    // `pb-24` (abaixo de `md`) reserva espaço pro botão flutuante do assistente,
    // que é `position: fixed` e senão sobrepõe o fim do conteúdo ao rolar.
    <div className="flex min-h-dvh flex-col gap-4 bg-background p-4 pb-24 sm:p-6 sm:pb-24 md:h-dvh md:overflow-hidden md:pb-6">
      <header className="flex flex-none flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-semibold text-primary sm:text-2xl">Relatórios ABE</h1>
          <p className="text-sm text-muted-foreground">
            Monte seu próprio quadro de indicadores — arraste, redimensione e salve suas visões.
          </p>
        </div>
      </header>

      <FiltrosBar filtros={filtros} onChange={atualizarFiltros} />

      <CarteiraRealPanel onCarregando={setCarregandoCarteira} onResultado={setResultadoCarteira} />

      <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
        <QuadroWidgets
          widgets={widgets}
          onLayoutChange={aoMudarLayout}
          onRemover={removerWidget}
          onAdicionar={adicionarWidget}
          onOrganizar={organizarWidgets}
          onMover={moverWidgetTeclado}
          onRedimensionar={redimensionarWidgetTeclado}
          dadosCarteira={{ metricas: metricasCarteira, linhas: linhasCarteira, carregando: carregandoCarteira }}
        />

        <MinhasVisoes
          visoes={visoes}
          onSalvar={salvarVisaoAtual}
          onCarregar={carregarVisao}
          onExcluir={excluirVisaoAtual}
        />
      </div>

      <AssistenteFlutuante contextoCarteira={contextoCarteira} />
    </div>
  );
}
