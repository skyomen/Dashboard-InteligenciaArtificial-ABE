import type { Metadata, Viewport } from 'next';
import { Inter, Sora } from 'next/font/google';
import { cookies } from 'next/headers';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const sora = Sora({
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
      className={`${inter.variable} ${sora.variable} ${theme === 'dark' ? 'dark' : ''}`}
      suppressHydrationWarning
    >
      <body>{children}</body>
    </html>
  );
}
