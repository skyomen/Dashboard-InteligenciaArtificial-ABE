'use client';

import { useEffect, useMemo, useState } from 'react';
import { AssistenteFlutuante } from '@/components/assistente-flutuante';
import { CarteiraRealPanel } from '@/components/carteira-real-panel';
import GlassyDashboard from '@/components/ui/glassy-dashboard';
import type { ContextoCarteira } from '@/lib/assistente-stub';
import { calcularMetricasCarteira, type ResultadoCarteiraApi } from '@/lib/carteira-metricas';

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

  const contextoCarteira: ContextoCarteira | undefined =
    metricasCarteira && resultadoCarteira
      ? {
          nome: resultadoCarteira.nome,
          totalTitulos: metricasCarteira.totalTitulos,
          valorTotalSaldo: metricasCarteira.valorTotalSaldoDevedor,
        }
      : undefined;

  return (
    // Sem `bg-background`/padding aqui: qualquer margem neste wrapper (inclusive um
    // `pb-24` que existiu antes) fica FORA do fundo institucional do
    // `GlassyDashboard` (que só pinta dentro de `.gd-app`) e aparece como uma faixa
    // com o fundo puro da página por baixo — era a "borda" no tema escuro de uma
    // correção anterior, e depois a faixa de baixo que sobrou mesmo após tirar o
    // padding geral. O próprio `.gd-surround` (modo institucional) já reserva
    // espaço embaixo pra barra de navegação fixa (`padding-block-end: calc(88px +
    // safe-area)`), e essa mesma reserva também cobre o botão flutuante do
    // assistente, que é `position: fixed` e não participa do fluxo — não precisa
    // de padding nenhum aqui fora.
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
      />

      <AssistenteFlutuante contextoCarteira={contextoCarteira} />
    </div>
  );
}
