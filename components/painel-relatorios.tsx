'use client';

import { useEffect, useState } from 'react';
import type { Layout } from 'react-grid-layout/legacy';
import { AssistenteFlutuante } from '@/components/assistente-flutuante';
import { CarteiraRealPanel } from '@/components/carteira-real-panel';
import { FiltrosBar } from '@/components/board/filtros-bar';
import { MinhasVisoes } from '@/components/board/minhas-visoes';
import { QuadroWidgets } from '@/components/board/quadro-widgets';
import type { ContextoCarteira } from '@/lib/assistente-stub';
import { TAMANHO_PADRAO, encontrarPosicaoLivre } from '@/lib/grid-helpers';
import { FILTROS_INICIAIS, type Filtros, type TipoWidget, type Visao, type Widget } from '@/lib/tipos-board';
import { excluirVisao, listarVisoes, salvarVisao } from '@/lib/visoes-local';

const ROTULO_POR_TIPO: Record<TipoWidget, string> = {
  kpi: 'Indicador',
  grafico: 'Gráfico',
  tabela: 'Tabela',
};

const WIDGETS_INICIAIS: Widget[] = [
  { id: 'exemplo-kpi', tipo: 'kpi', titulo: 'Indicador 1', x: 0, y: 0, w: 2, h: 2 },
  { id: 'exemplo-grafico', tipo: 'grafico', titulo: 'Gráfico 1', x: 2, y: 0, w: 4, h: 3 },
  { id: 'exemplo-tabela', tipo: 'tabela', titulo: 'Tabela 1', x: 0, y: 2, w: 4, h: 3 },
];

export function PainelRelatorios() {
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_INICIAIS);
  const [widgets, setWidgets] = useState<Widget[]>(WIDGETS_INICIAIS);
  const [visoes, setVisoes] = useState<Visao[]>([]);
  const [contextoCarteira, setContextoCarteira] = useState<ContextoCarteira | undefined>(undefined);

  useEffect(() => {
    setVisoes(listarVisoes());
  }, []);

  function atualizarFiltros(patch: Partial<Filtros>) {
    setFiltros((atual) => ({ ...atual, ...patch }));
  }

  function aoMudarLayout(layout: Layout) {
    setWidgets((atual) =>
      atual.map((widget) => {
        const item = layout.find((l) => l.i === widget.id);
        if (!item) return widget;
        return { ...widget, x: item.x, y: item.y, w: item.w, h: item.h };
      }),
    );
  }

  function adicionarWidget(tipo: TipoWidget) {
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
      };
      return [...atual, novo];
    });
  }

  function removerWidget(id: string) {
    setWidgets((atual) => atual.filter((widget) => widget.id !== id));
  }

  function salvarVisaoAtual() {
    const nome = window.prompt('Nome da visão:');
    if (!nome || !nome.trim()) return;

    salvarVisao({
      id: crypto.randomUUID(),
      nome: nome.trim(),
      widgets,
      filtros,
      atualizadoEm: new Date().toISOString(),
    });
    setVisoes(listarVisoes());
  }

  function carregarVisao(visao: Visao) {
    setWidgets(visao.widgets);
    setFiltros(visao.filtros);
  }

  function excluirVisaoAtual(id: string) {
    const visao = visoes.find((v) => v.id === id);
    const confirmou = window.confirm(`Excluir a visão "${visao?.nome ?? ''}"? Esta ação não pode ser desfeita.`);
    if (!confirmou) return;

    excluirVisao(id);
    setVisoes(listarVisoes());
  }

  return (
    <div className="flex h-dvh flex-col gap-4 overflow-hidden bg-background p-4 sm:p-6">
      <header className="flex flex-none flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-semibold text-primary sm:text-2xl">Relatórios ABE</h1>
          <p className="text-sm text-muted-foreground">
            Monte seu próprio quadro de indicadores — arraste, redimensione e salve suas visões.
          </p>
        </div>
      </header>

      <FiltrosBar filtros={filtros} onChange={atualizarFiltros} />

      <CarteiraRealPanel onCarregado={setContextoCarteira} />

      <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
        <QuadroWidgets
          widgets={widgets}
          onLayoutChange={aoMudarLayout}
          onRemover={removerWidget}
          onAdicionar={adicionarWidget}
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
