import type { Metadata, Viewport } from 'next';
import { Manrope } from 'next/font/google';
import { cookies } from 'next/headers';
import './globals.css';

/**
 * Manrope é a família do site inteiro (DEC-0100 item 4): `docs/design/
 * PROJECT-DESIGN.md` já mandava `"Manrope Variable", Manrope, system-ui,
 * sans-serif` desde o começo, mas este arquivo nunca aplicou — ficou em
 * Inter (`--font-sans`) + Sora (`--font-display`) enquanto a Central
 * (`components/ui/glassy-dashboard.tsx`) e a config da IA já importavam
 * `@fontsource-variable/manrope` por conta própria. A divergência foi
 * corrigida na direção do documento, não do código.
 *
 * As DUAS custom properties (`--font-sans` e `--font-display`) apontam para a
 * mesma família de propósito: `tailwind.config.ts` resolve `font-sans` e
 * `font-display` por elas, e o contrato de tipografia do projeto é de uma
 * família só com pesos diferentes — não de duas famílias. Manrope é variável
 * (400..800), então os pesos de display (`font-semibold`/`font-bold` dos
 * componentes de board) continuam existindo sem um segundo arquivo de fonte.
 */
const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const manropeDisplay = Manrope({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Relatórios ABE',
  description: 'Página de relatórios do Grupo ABE.',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f9fc' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0f1e' },
  ],
};

/**
 * RootLayout: fontes via next/font/google + tema claro/escuro lido do cookie
 * `theme` para evitar flash (mesma estratégia do portal, sem a lógica de
 * pathname/login específica do monorepo).
 */
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const cookieStore = await cookies();
  const savedTheme = cookieStore.get('theme')?.value;
  const theme = savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : 'light';

  return (
    <html
      lang="pt-BR"
      className={`${manrope.variable} ${manropeDisplay.variable} ${theme === 'dark' ? 'dark' : ''}`}
      suppressHydrationWarning
    >
      <body>{children}</body>
    </html>
  );
}
