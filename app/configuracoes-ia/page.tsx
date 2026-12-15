import type { Metadata } from 'next';
import { ConfiguracoesIaApp } from '@/components/configuracoes-ia/configuracoes-ia-app';

/**
 * Rota isolada, sem link no Dock nem na navegação principal (acesso só por
 * URL direta — ver despacho da estação 7). `robots: noindex` porque é uma
 * tela administrativa, não um conteúdo do produto.
 */
export const metadata: Metadata = {
  title: 'Configuração da IA — Relatórios ABE',
  description: 'Configuração e registros do assistente de IA da Central de Comando.',
  robots: { index: false, follow: false },
};

export default function PaginaConfiguracoesIa() {
  return <ConfiguracoesIaApp />;
}
