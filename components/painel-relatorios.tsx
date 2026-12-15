'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AssistenteFlutuante } from '@/components/assistente-flutuante';
import { CarteiraRealPanel } from '@/components/carteira-real-panel';
import GlassyDashboard from '@/components/ui/glassy-dashboard';
import { calcularMetricasCarteira, type ResultadoCarteiraApi } from '@/lib/carteira-metricas';
import { listarWidgetsIA, removerWidgetIA } from '@/lib/ia-cliente';
import type { CarteiraContextoIA, WidgetIA } from '@/lib/ia-tipos';

/** Mesmo cliente de teste fixo de `app/api/carteira/route.ts` (LUPO, código
 * 8427 — HARDCODED por enquanto, DEC-0088/ADR-0005). A IA (DEC-0093) só
 * responde sobre a carteira já carregada em tela; o "código do cliente" que
 * ela recebe é este mesmo valor, não uma nova fonte. */
const CODIGO_CLIENTE_TESTE_FIXO = '8427';

// Mesma lógica de `components/ui/glassy-dashboard-demo.tsx` (useWorkspaceTheme):
// o `GlassyDashboard` gerencia seu próprio `data-theme` internamente e só recebe o
// tema uma vez, via `initialTheme`. Sem isso ele fica sempre preso em "light", sem
// nunca saber da classe `dark` que `app/layout.tsx` já define no `<html>` a partir
// do cookie `theme` (usado pelo resto da página via Tailwind `dark:`).
function useTemaDoWorkspace() {
  const [escuro, setEscuro] = useState(false);
  useEffect(() => {
    const html = document.documentElement;
    const atualizar = () => {
      if (html.classList.contains('dark') || html.dataset.theme === 'dark') setEscuro(true);
      else if (html.classList.contains('light') || html.dataset.theme === 'light') setEscuro(false);
      // Sem classe/atributo explícito: padrão SEMPRE claro, nunca a preferência do
      // sistema (antes caía em matchMedia('prefers-color-scheme: dark'), o que abria
      // o dashboard escuro se o SO do usuário estivesse em modo escuro).
      else setEscuro(false);
    };
    const observador = new MutationObserver(atualizar);
    observador.observe(html, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    atualizar();
    return () => observador.disconnect();
  }, []);
  return escuro;
}

export function PainelRelatorios() {
  const [resultadoCarteira, setResultadoCarteira] = useState<ResultadoCarteiraApi | null>(null);
  const [carregandoCarteira, setCarregandoCarteira] = useState(false);
  const temaEscuro = useTemaDoWorkspace();

  // Painel de IA (DEC-0093): aberto/fechado pelo `gd-ask` dentro do
  // `GlassyDashboard`, mas o componente em si (`AssistenteFlutuante`) é
  // renderizado aqui, como sempre foi o FAB antigo.
  const [assistenteAberto, setAssistenteAberto] = useState(false);
  const [widgetsIA, setWidgetsIA] = useState<WidgetIA[]>([]);
  // Só os ids confirmados NESTA sessão recebem o realce de "widget novo" —
  // os hidratados pelo GET abaixo não devem piscar a cada reload de página.
  const [idsNovosWidgetsIA, setIdsNovosWidgetsIA] = useState<ReadonlySet<string>>(() => new Set());

  // Hidrata os widgets já confirmados ao carregar a página (passo 3 do
  // briefing). Falha aqui (backend ainda não mergeado, 404/erro de rede) não
  // pode quebrar a Central inteira — só fica sem widget nenhum da IA, os 9
  // cards fixos continuam normais; por isso o catch só avisa no console, sem
  // propagar pro estado "indisponível" do painel de chat (o usuário nem abriu
  // o painel ainda).
  useEffect(() => {
    let cancelado = false;
    listarWidgetsIA()
      .then((widgets) => {
        if (!cancelado) setWidgetsIA(widgets);
      })
      .catch((erro: unknown) => {
        if (!cancelado) console.warn('Não foi possível carregar os widgets da IA ainda.', erro);
      });
    return () => {
      cancelado = true;
    };
  }, []);

  function aoWidgetConfirmado(widget: WidgetIA) {
    setWidgetsIA((atual) => [...atual, widget]);
    setIdsNovosWidgetsIA((atual) => new Set(atual).add(widget.id));
  }

  // Único lugar que chama `DELETE /api/ia/widgets/:id` — tanto o "Desfazer" do
  // painel de chat quanto o botão de remover do próprio card (dentro do
  // `GradeComando`) chamam esta função, nunca a API direto, pra nunca disparar
  // a mesma remoção duas vezes.
  const removerWidgetIaDaCentral = useCallback(async (id: string) => {
    await removerWidgetIA(id);
    setWidgetsIA((atual) => atual.filter((widget) => widget.id !== id));
    setIdsNovosWidgetsIA((atual) => {
      if (!atual.has(id)) return atual;
      const copia = new Set(atual);
      copia.delete(id);
      return copia;
    });
  }, []);

  // O `GlassyDashboard` é o único controle de tema desta página (não existe outro
  // switcher que grave a classe `dark`/cookie `theme`) — sem repassar pro `<html>`,
  // o `<body>` (e a faixa do `pb-24` abaixo do dashboard, fora do `.gd-app`) ficam
  // presos no tema claro mesmo com o usuário vendo o dashboard escuro.
  function aoMudarTemaDashboard(tema: 'light' | 'dark') {
    document.documentElement.classList.toggle('dark', tema === 'dark');
  }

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

  // Contexto que vai pro back-end em toda chamada de IA (`POST
  // /api/ia/perguntar`/`voz/sessao`) — `null` enquanto nenhuma carteira foi
  // carregada (DEC-0093 item 2: a IA lê o estado já carregado, nunca dispara
  // consulta nova). `linhas` só entra quando a carteira está pronta, porque
  // é a mesma lista que pode ter dezenas de milhares de linhas — não faz
  // sentido mandar sem metricas também prontas.
  const contextoCarteiraIA: CarteiraContextoIA | null =
    metricasCarteira && resultadoCarteira
      ? {
          codigoCliente: CODIGO_CLIENTE_TESTE_FIXO,
          nomeCliente: resultadoCarteira.nome,
          metricas: metricasCarteira,
          linhas: linhasCarteira,
        }
      : null;

  return (
    // Sem `bg-background`/padding aqui: qualquer margem neste wrapper (inclusive um
    // `pb-24` que existiu antes) fica FORA do fundo institucional do
    // `GlassyDashboard` (que só pinta dentro de `.gd-app`) e aparece como uma faixa
    // com o fundo puro da página por baixo — era a "borda" no tema escuro de uma
    // correção anterior, e depois a faixa de baixo que sobrou mesmo após tirar o
    // padding geral. O próprio `.gd-surround` (modo institucional) já reserva
    // espaço embaixo pra barra de navegação fixa (`padding-block-end: calc(88px +
    // safe-area)`). O painel de IA (`AssistenteFlutuante`, DEC-0093) é um
    // `<dialog>` nativo `position: fixed` e também não participa do fluxo —
    // não precisa de padding nenhum aqui fora.
    <div className="flex min-h-dvh flex-col">
      <GlassyDashboard
        workspaceName="Dashboard Grupo ABE"
        initialTheme={temaEscuro ? 'dark' : 'light'}
        onThemeChange={aoMudarTemaDashboard}
        institucional
        logoSrc="/brand/grupo-abe-logo.png"
        // Botão de carregamento 100% manual (ADR-0005) — nunca em useEffect. Fica
        // dentro da barra superior do dashboard (gd-top-actions) em vez de solto
        // na página.
        topBarExtra={<CarteiraRealPanel onCarregando={setCarregandoCarteira} onResultado={setResultadoCarteira} />}
        carteira={{
          metricas: metricasCarteira,
          carregando: carregandoCarteira,
          erro: resultadoCarteira?.erro ?? null,
        }}
        onAskIA={() => setAssistenteAberto(true)}
        widgetsIA={widgetsIA}
        idsNovosWidgetsIA={idsNovosWidgetsIA}
        onRemoverWidgetIA={removerWidgetIaDaCentral}
      />

      <AssistenteFlutuante
        contextoCarteira={contextoCarteiraIA}
        aberto={assistenteAberto}
        aoFechar={() => setAssistenteAberto(false)}
        aoWidgetConfirmado={aoWidgetConfirmado}
        aoWidgetDesfeito={removerWidgetIaDaCentral}
      />
    </div>
  );
}
