import { PainelRelatorios } from '@/components/painel-relatorios';

/**
 * Server Component simples — DEC-0088 reverte a autenticação (DEC-0086):
 * sem `obterCredorAtual()`, sem redirect, sem credor nenhum. A página
 * renderiza o board direto, com um cliente fixo de teste (LUPO, 8427)
 * carregado manualmente via o botão "Carregar dados do cliente".
 */
export default function Home() {
  return <PainelRelatorios />;
}
