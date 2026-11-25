'use client';

import { useEffect, useState } from 'react';
import type { Layout } from 'react-grid-layout/legacy';
import { AssistenteFlutuante } from '@/components/assistente-flutuante';
import { FiltrosBar } from '@/components/board/filtros-bar';
import { MinhasVisoes } from '@/components/board/minhas-visoes';
import { QuadroWidgets } from '@/components/board/quadro-widgets';
import { CredorAtivoBadge } from '@/components/credor-ativo-badge';
import { TAMANHO_PADRAO, encontrarPosicaoLivre } from '@/lib/grid-helpers';
import type { CredorAtual } from '@/lib/server/credor-atual';
import { FILTROS_INICIAIS, type Filtros, type TipoWidget, type Visao, type Widget } from '@/lib/tipos-board';
import { excluirVisao, listarVisoes, salvarVisao } from '@/lib/visoes-api';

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

export function PainelRelatorios({ credorAtual }: { credorAtual: CredorAtual }) {
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_INICIAIS);
  const [widgets, setWidgets] = useState<Widget[]>(WIDGETS_INICIAIS);
  const [visoes, setVisoes] = useState<Visao[]>([]);

  useEffect(() => {
    let cancelado = false;
    listarVisoes()
      .then((lista) => {
        if (!cancelado) setVisoes(lista);
      })
      .catch(() => {
        // Falha ao carregar: o board segue funcionando sem "Minhas Visões"
        // pré-carregadas — salvar/listar de novo tenta outra vez.
      });
    return () => {
      cancelado = true;
    };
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

  async function salvarVisaoAtual() {
    const nome = window.prompt('Nome da visão:');
    if (!nome || !nome.trim()) return;

    try {
      await salvarVisao({
        id: crypto.randomUUID(),
        nome: nome.trim(),
        widgets,
        filtros,
        atualizadoEm: new Date().toISOString(),
      });
      setVisoes(await listarVisoes());
    } catch {
      window.alert('Não foi possível salvar a visão agora. Tente novamente.');
    }
  }

  function carregarVisao(visao: Visao) {
    setWidgets(visao.widgets);
    setFiltros(visao.filtros);
  }

  async function excluirVisaoAtual(id: string) {
    const visao = visoes.find((v) => v.id === id);
    const confirmou = window.confirm(`Excluir a visão "${visao?.nome ?? ''}"? Esta ação não pode ser desfeita.`);
    if (!confirmou) return;

    try {
      await excluirVisao(id);
      setVisoes(await listarVisoes());
    } catch {
      window.alert('Não foi possível excluir a visão agora. Tente novamente.');
    }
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
        <CredorAtivoBadge credor={credorAtual} />
      </header>

      <FiltrosBar filtros={filtros} onChange={atualizarFiltros} />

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

      <AssistenteFlutuante />
    </div>
  );
}
