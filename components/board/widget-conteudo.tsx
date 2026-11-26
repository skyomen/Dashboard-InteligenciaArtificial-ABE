import { memo } from 'react';
import { AreaChart, Area, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { FonteKpi, TipoWidget } from '@/lib/tipos-board';
import {
  encontrarChave,
  formatarMoeda,
  paraNumeroBr,
  type LinhaCarteira,
  type MetricasCarteira,
} from '@/lib/carteira-metricas';
import { KPI_MOCK, LINHAS_TABELA_MOCK, ROTULO_EXEMPLO, SERIE_GRAFICO_MOCK } from '@/lib/dados-mock-widgets';

/** Mesmo objeto repassado por `painel-relatorios.tsx` → `QuadroWidgets` → `WidgetCard` → aqui. */
export interface DadosCarteiraWidget {
  metricas: MetricasCarteira | null;
  linhas: LinhaCarteira[];
  carregando: boolean;
}

/**
 * Corpo de cada tipo de widget. Sem `dadosCarteira.metricas` (nunca
 * carregou, deu erro, ou carteira vazia), continua mostrando o dado de
 * exemplo (mock) de sempre — isso já funciona e não muda. Com métricas reais
 * disponíveis, mostra o caminho real (DEC-0088). Memoizado porque o pai
 * (`WidgetCard`) re-renderiza a cada mudança de posição/tamanho do próprio
 * widget (arrasto) ou de `editavel` (troca desktop/mobile) — nenhuma das
 * duas muda `tipo`/`dadosCarteira`, então sem o memo aqui o gráfico
 * (recharts) seria recalculado à toa a cada frame de arrasto.
 */
export const WidgetConteudo = memo(function WidgetConteudo({
  tipo,
  fonteKpi,
  dadosCarteira,
}: {
  tipo: TipoWidget;
  fonteKpi?: FonteKpi;
  dadosCarteira?: DadosCarteiraWidget;
}) {
  if (dadosCarteira?.carregando) return <ConteudoCarregando tipo={tipo} />;

  if (tipo === 'kpi') {
    return dadosCarteira?.metricas ? (
      <ConteudoKpiReal metricas={dadosCarteira.metricas} fonteKpi={fonteKpi ?? 'saldo-devedor'} />
    ) : (
      <ConteudoKpi />
    );
  }
  if (tipo === 'grafico') {
    return dadosCarteira?.metricas ? <ConteudoGraficoReal metricas={dadosCarteira.metricas} /> : <ConteudoGrafico />;
  }
  return dadosCarteira?.metricas ? <ConteudoTabelaReal linhas={dadosCarteira.linhas} /> : <ConteudoTabela />;
});

function ConteudoCarregando({ tipo }: { tipo: TipoWidget }) {
  if (tipo === 'kpi') {
    return (
      <div className="flex h-full flex-col justify-center gap-2">
        <div className="h-7 w-28 animate-pulse rounded-md bg-muted sm:h-8 sm:w-36" />
        <div className="h-3 w-20 animate-pulse rounded-md bg-muted" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[8rem] flex-col gap-2 rounded-xl border border-border p-3">
      <div className="h-4 w-1/3 animate-pulse rounded-md bg-muted" />
      <div className="min-h-0 flex-1 animate-pulse rounded-lg bg-muted" />
    </div>
  );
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

const RECHARTS_FONT = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' };
const RECHARTS_LINE_STYLE = { stroke: 'hsl(var(--border))' };
const RECHARTS_TOOLTIP_STYLE = {
  borderRadius: '0.75rem',
  border: '1px solid hsl(var(--border))',
  background: 'hsl(var(--card))',
  fontSize: '0.75rem',
};

function ConteudoKpiReal({ metricas, fonteKpi }: { metricas: MetricasCarteira; fonteKpi: FonteKpi }) {
  const valor = fonteKpi === 'valor-pago' ? metricas.valorTotalPago : metricas.valorTotalSaldoDevedor;
  const rotulo = fonteKpi === 'valor-pago' ? 'Valor pago/recebido' : 'Saldo em aberto';

  return (
    <div className="flex h-full flex-col justify-center gap-1.5">
      <p className="font-display text-2xl font-semibold tabular-nums text-primary sm:text-3xl">
        {formatarMoeda(valor)}
      </p>
      <p className="text-xs text-muted-foreground">
        {rotulo}
        <span className="text-muted-foreground/70"> · {metricas.totalTitulos} título(s)</span>
      </p>
    </div>
  );
}

function ConteudoGrafico() {
  return (
    <div className="flex h-full min-h-[8rem] flex-col w-full">
      <div className="min-h-0 flex-1">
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
              formatter={(valor) => (typeof valor === 'number' ? formatarMoeda(valor) : String(valor))}
              contentStyle={RECHARTS_TOOLTIP_STYLE}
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
      <p className="text-xs text-muted-foreground mt-1.5">Evolução mensal {ROTULO_EXEMPLO}</p>
    </div>
  );
}

function ConteudoGraficoReal({ metricas }: { metricas: MetricasCarteira }) {
  if (metricas.distribuicaoPorPosicao.length === 0) {
    return (
      <div className="flex h-full min-h-[8rem] items-center justify-center text-center">
        <p className="text-xs text-muted-foreground">Campo &ldquo;Posição&rdquo; não disponível para este cliente.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[8rem] w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={metricas.distribuicaoPorPosicao}
            layout="vertical"
            margin={{ top: 4, right: 12, bottom: 0, left: 0 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
            <XAxis type="number" allowDecimals={false} tick={RECHARTS_FONT} axisLine={RECHARTS_LINE_STYLE} tickLine={false} />
            <YAxis
              type="category"
              dataKey="posicao"
              width={132}
              tick={RECHARTS_FONT}
              axisLine={RECHARTS_LINE_STYLE}
              tickLine={false}
              interval={0}
            />
            <Tooltip
              formatter={(valor, nome, item) => {
                if (nome !== 'quantidade') return String(valor);
                const valorSaldo = (item.payload as { valorSaldo: number }).valorSaldo;
                return [`${valor} título(s) · ${formatarMoeda(valorSaldo)}`, 'Posição'];
              }}
              contentStyle={RECHARTS_TOOLTIP_STYLE}
            />
            <Bar dataKey="quantidade" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-muted-foreground mt-1.5">Distribuição por posição</p>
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
        <caption className="text-xs text-muted-foreground text-left p-3">
          Carteira resumida {ROTULO_EXEMPLO}
        </caption>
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

const LINHAS_TABELA_REAL_EXIBIDAS = 50;

function classePosicao(posicao: string): string {
  const normalizada = posicao
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

  if (normalizada.includes('receb') && !normalizada.includes('a receber')) return 'bg-success/10 text-success';
  if (normalizada.includes('cobranca')) return 'bg-muted text-muted-foreground';
  if (normalizada.includes('acordo')) return 'bg-accent/10 text-accent';
  if (normalizada.includes('devolvido')) return 'bg-danger/10 text-danger';
  return 'bg-muted text-muted-foreground';
}

function ConteudoTabelaReal({ linhas }: { linhas: LinhaCarteira[] }) {
  const chaveDevedor = linhas.length > 0 ? encontrarChave(linhas[0], 'razao social devedor') : null;
  const chaveCidade = linhas.length > 0 ? encontrarChave(linhas[0], 'cidade') : null;
  const chaveEstado = linhas.length > 0 ? encontrarChave(linhas[0], 'estado') : null;
  const chaveTitulo = linhas.length > 0 ? encontrarChave(linhas[0], 'nr. titulo') : null;
  const chaveVencimento = linhas.length > 0 ? encontrarChave(linhas[0], 'vencimento') : null;
  const chaveSaldo = linhas.length > 0 ? encontrarChave(linhas[0], 'saldo devedor') : null;
  const chavePosicao = linhas.length > 0 ? encontrarChave(linhas[0], 'posi') : null;

  // Ordena por saldo devedor decrescente (maior primeiro) — sempre via
  // `paraNumeroBr`, único parser de dinheiro do projeto.
  const ordenadas = [...linhas].sort((a, b) => {
    const saldoA = chaveSaldo ? paraNumeroBr(a[chaveSaldo]) : 0;
    const saldoB = chaveSaldo ? paraNumeroBr(b[chaveSaldo]) : 0;
    return saldoB - saldoA;
  });

  return (
    <div className="h-full overflow-auto rounded-xl border border-border">
      <table className="w-full min-w-[40rem] text-left text-xs">
        <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">
              Devedor
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Cidade/UF
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Nr. Título
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Vencimento
            </th>
            <th scope="col" className="px-3 py-2 font-semibold">
              Saldo devedor
            </th>
            {chavePosicao && (
              <th scope="col" className="px-3 py-2 font-semibold">
                Posição
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {ordenadas.slice(0, LINHAS_TABELA_REAL_EXIBIDAS).map((linha, indice) => {
            const cidade = chaveCidade ? String(linha[chaveCidade] ?? '') : '';
            const estado = chaveEstado ? String(linha[chaveEstado] ?? '') : '';
            const posicao = chavePosicao ? String(linha[chavePosicao] ?? '') : '';

            return (
              <tr key={indice} className="border-t border-border">
                <td className="px-3 py-2 text-foreground">{chaveDevedor ? String(linha[chaveDevedor] ?? '') : ''}</td>
                <td className="px-3 py-2 text-foreground">{[cidade, estado].filter(Boolean).join('/')}</td>
                <td className="px-3 py-2 text-foreground">{chaveTitulo ? String(linha[chaveTitulo] ?? '') : ''}</td>
                <td className="px-3 py-2 text-foreground">{chaveVencimento ? String(linha[chaveVencimento] ?? '') : ''}</td>
                <td className="px-3 py-2 tabular-nums text-foreground">
                  {chaveSaldo ? formatarMoeda(paraNumeroBr(linha[chaveSaldo])) : ''}
                </td>
                {chavePosicao && (
                  <td className="px-3 py-2">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${classePosicao(posicao)}`}>
                      {posicao}
                    </span>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {linhas.length > LINHAS_TABELA_REAL_EXIBIDAS && (
        <p className="border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
          Mostrando {LINHAS_TABELA_REAL_EXIBIDAS} de {linhas.length} título(s).
        </p>
      )}
    </div>
  );
}
