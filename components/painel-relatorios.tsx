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
    const preferido = matchMedia('(prefers-color-scheme: dark)');
    const atualizar = () => {
      if (html.classList.contains('dark') || html.dataset.theme === 'dark') setEscuro(true);
      else if (html.classList.contains('light') || html.dataset.theme === 'light') setEscuro(false);
      else setEscuro(preferido.matches);
    };
    const observador = new MutationObserver(atualizar);
    observador.observe(html, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    preferido.addEventListener('change', atualizar);
    atualizar();
    return () => {
      observador.disconnect();
      preferido.removeEventListener('change', atualizar);
    };
  }, []);
  return escuro;
}

export function PainelRelatorios() {
  const [resultadoCarteira, setResultadoCarteira] = useState<ResultadoCarteiraApi | null>(null);
  const [carregandoCarteira, setCarregandoCarteira] = useState(false);
  const temaEscuro = useTemaDoWorkspace();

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
    // `pb-24` reserva espaço pro botão flutuante do assistente (`position: fixed`),
    // que senão sobrepõe o fim do conteúdo ao rolar — mesmo motivo de antes.
    <div className="flex min-h-dvh flex-col gap-4 bg-background p-4 pb-24 sm:p-6 sm:pb-24">
      <GlassyDashboard
        workspaceName="ABE"
        initialTheme={temaEscuro ? 'dark' : 'light'}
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
