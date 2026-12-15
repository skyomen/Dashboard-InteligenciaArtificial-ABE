'use client';

import { memo, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { WidgetIA } from '@/lib/ia-tipos';
import { derivarGrafico, derivarKpi, derivarTabela } from '@/lib/ia-widget-dados';

/** Mesmo tempo do realce "widget adicionado" do protótipo (passo 1 do
 * briefing — 900ms decaindo; `prefers-reduced-motion` usa borda estática por
 * 2s, replicado abaixo no `<style>` deste arquivo). */
const DURACAO_REALCE_MS = 900;
const DURACAO_REALCE_REDUZIDO_MS = 2000;

/**
 * Renderiza UM widget confirmado pela IA dentro do `GradeComando` — reaproveita
 * as classes REAIS já definidas em `glassy-dashboard.tsx` (`dashboardStyles`):
 * `.gd-panel`/`.gd-panel-head`/`.gd-panel-actions`/`.gd-status`/
 * `.gd-table-scroll` (as do protótipo, `.gd-panel-topo`/`.gd-tab-wrap`/
 * `.gd-tabela`, NÃO existem na página real — são só do mock do Artifact) —
 * fica visualmente igual aos 9 cards fixos, sem precisar editar aquele
 * arquivo. O botão remover chama `aoRemover` (dono único da chamada
 * `DELETE /api/ia/widgets/:id` é `painel-relatorios.tsx` — mesmo caminho do
 * "Desfazer" do painel de chat, pra nunca disparar a mesma remoção duas
 * vezes); este card só controla o próprio estado de "removendo".
 */
export const AssistenteIaWidgetCard = memo(function AssistenteIaWidgetCard({
  widget,
  novo,
  aoRemover,
}: {
  widget: WidgetIA;
  /** Verdadeiro só na renderização seguinte à confirmação nesta sessão —
   * dispara o realce de borda (nunca para widgets hidratados via GET no load). */
  novo?: boolean;
  aoRemover: (id: string) => Promise<void>;
}) {
  const [mostrarRealce, setMostrarRealce] = useState(!!novo);
  const [removendo, setRemovendo] = useState(false);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    if (!novo) return;
    const reduzido =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timeout = window.setTimeout(
      () => setMostrarRealce(false),
      reduzido ? DURACAO_REALCE_REDUZIDO_MS : DURACAO_REALCE_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [novo]);

  async function remover() {
    setRemovendo(true);
    setErro(false);
    try {
      await aoRemover(widget.id);
    } catch {
      setErro(true);
      setRemovendo(false);
    }
  }

  return (
    <section className="gd-panel ia-widget-card" data-gd-enter data-novo={mostrarRealce ? '' : undefined}>
      <style>{estilosWidgetCard}</style>
      <header className="gd-panel-head">
        <div>
          <h2>{widget.titulo}</h2>
        </div>
        <div className="gd-panel-actions">
          <span className="gd-status" data-state="ink">
            <i aria-hidden="true" />
            Criado pela IA
          </span>
          <button
            type="button"
            className="ia-widget-remover"
            aria-label={`Remover widget "${widget.titulo}" da Central`}
            disabled={removendo}
            onClick={() => void remover()}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      </header>
      {erro && <p className="gd-empty">Não foi possível remover agora.</p>}
      <ConteudoWidgetIA widget={widget} />
    </section>
  );
});

function ConteudoWidgetIA({ widget }: { widget: WidgetIA }) {
  if (widget.tipo === 'kpi') {
    const kpi = derivarKpi(widget.dados, widget.titulo);
    return (
      <div className="ia-widget-kpi">
        <strong>{kpi?.valor ?? '—'}</strong>
        {kpi?.rotulo && <small>{kpi.rotulo}</small>}
      </div>
    );
  }

  if (widget.tipo === 'grafico') {
    const pontos = derivarGrafico(widget.dados);
    if (!pontos) return <p className="gd-empty">Sem dado suficiente para o gráfico.</p>;
    return (
      <div className="ia-widget-grafico">
        <ResponsiveContainer width="100%" height="100%" minHeight={120}>
          <BarChart data={pontos} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--gd-line)" />
            <XAxis dataKey="rotulo" tick={{ fontSize: 11, fill: 'var(--gd-muted)' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: 'var(--gd-muted)' }} axisLine={false} tickLine={false} width={48} />
            <Tooltip
              contentStyle={{
                borderRadius: 12,
                border: '1px solid var(--gd-line)',
                background: 'var(--gd-surface)',
                fontSize: 12,
              }}
            />
            <Bar dataKey="valor" fill="var(--gd-primary, var(--gd-ink))" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  const tabela = derivarTabela(widget.dados);
  if (!tabela) return <p className="gd-empty">Sem dado suficiente para a tabela.</p>;
  return (
    <div className="gd-table-scroll">
      <table>
        <thead>
          <tr>
            {tabela.colunas.map((coluna) => (
              <th key={coluna} scope="col">
                {coluna}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tabela.linhas.map((linha, indice) => (
            // Sem id estável por linha no contrato — índice como key é seguro
            // aqui porque a lista é estática por render (vem de `derivarTabela`).
            <tr key={indice}>
              {tabela.colunas.map((coluna) => (
                <td key={coluna}>{linha[coluna]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Auto-contido (mesmo padrão de `dashboardStyles` em `glassy-dashboard.tsx`):
 * só acrescenta o que `.gd-panel`/`.gd-status` ainda não cobrem (botão
 * remover, corpo do KPI/gráfico, realce de "novo" como overlay próprio, sem
 * recompor o `box-shadow` real do card) — nunca redefine `.gd-panel`/
 * `.gd-status` em si, pra não divergir do visual dos 9 cards fixos nem pisar
 * no retinte que outro despacho ainda vai fazer nesses tokens. */
const estilosWidgetCard = `
.ia-widget-card { position: relative; display: flex; flex-direction: column; }
.ia-widget-remover {
  display: grid;
  place-items: center;
  min-width: 32px;
  min-height: 32px;
  border-radius: 999px;
  border: 1px solid var(--gd-line);
  background: var(--gd-inner);
  color: var(--gd-muted);
  cursor: pointer;
}
.ia-widget-remover:hover { background: var(--gd-raised); }
.ia-widget-remover:disabled { opacity: .5; cursor: default; }
.ia-widget-remover svg { width: 15px; height: 15px; }
.ia-widget-kpi { display: flex; flex-direction: column; justify-content: center; gap: 4px; flex: 1; min-height: 80px; }
.ia-widget-kpi strong { font-size: clamp(22px, 7cqw, 40px); font-weight: 820; letter-spacing: -.04em; font-variant-numeric: tabular-nums; }
.ia-widget-kpi small { color: var(--gd-muted); font-size: 11px; font-weight: 700; }
.ia-widget-grafico { flex: 1; min-height: 140px; }
.ia-widget-card[data-novo]::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  border: 2px solid var(--gd-primary, var(--gd-ink));
  pointer-events: none;
  animation: ia-widget-realce ${DURACAO_REALCE_MS}ms ease-out both;
}
@keyframes ia-widget-realce { to { opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .ia-widget-card[data-novo]::after { animation: ia-widget-realce-fixo ${DURACAO_REALCE_REDUZIDO_MS}ms step-end both; }
  @keyframes ia-widget-realce-fixo { to { opacity: 0; } }
}
`;
