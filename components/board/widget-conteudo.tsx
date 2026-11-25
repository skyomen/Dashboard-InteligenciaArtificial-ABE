import { AreaChart, Area, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TipoWidget } from '@/lib/tipos-board';
import { KPI_MOCK, LINHAS_TABELA_MOCK, SERIE_GRAFICO_MOCK } from '@/lib/dados-mock-widgets';

/** Corpo de cada tipo de widget — sempre dado de exemplo (mock), nunca real. */
export function WidgetConteudo({ tipo }: { tipo: TipoWidget }) {
  if (tipo === 'kpi') return <ConteudoKpi />;
  if (tipo === 'grafico') return <ConteudoGrafico />;
  return <ConteudoTabela />;
}

function ConteudoKpi() {
  return (
    <div className="flex h-full flex-col justify-center gap-1.5">
      <p className="font-display text-2xl font-semibold tabular-nums text-primary sm:text-3xl">
        {KPI_MOCK.valor}
      </p>
      <p className="text-xs text-muted-foreground">{KPI_MOCK.rotulo}</p>
    </div>
  );
}

function ConteudoGrafico() {
  return (
    <div className="h-full min-h-[8rem] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={SERIE_GRAFICO_MOCK} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
          <defs>
            <linearGradient id="widgetGraficoCor" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
              <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis
            dataKey="mes"
            tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
            axisLine={{ stroke: 'hsl(var(--border))' }}
            tickLine={false}
          />
          <YAxis hide />
          <Tooltip
            formatter={(valor) =>
              typeof valor === 'number'
                ? valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                : String(valor)
            }
            contentStyle={{
              borderRadius: '0.75rem',
              border: '1px solid hsl(var(--border))',
              background: 'hsl(var(--card))',
              fontSize: '0.75rem',
            }}
          />
          <Area
            type="monotone"
            dataKey="valor"
            stroke="hsl(var(--primary))"
            strokeWidth={2}
            fill="url(#widgetGraficoCor)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const CLASSE_STATUS: Record<string, string> = {
  'Em aberto': 'bg-warning/10 text-warning',
  'Em cobrança': 'bg-danger/10 text-danger',
  Acordo: 'bg-accent/10 text-accent',
  Quitado: 'bg-success/10 text-success',
};

function ConteudoTabela() {
  return (
    <div className="h-full overflow-auto rounded-xl border border-border">
      <table className="w-full min-w-[26rem] text-left text-xs">
        <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">
              Credor
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Valor
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {LINHAS_TABELA_MOCK.map((linha) => (
            <tr key={linha.credor} className="border-t border-border">
              <td className="px-3 py-2 text-foreground">{linha.credor}</td>
              <td className="px-3 py-2 tabular-nums text-foreground">{linha.valor}</td>
              <td className="px-3 py-2">
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${CLASSE_STATUS[linha.status]}`}
                >
                  {linha.status}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
