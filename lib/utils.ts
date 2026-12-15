/**
 * Util mínimo de composição de classes — este projeto NÃO usa shadcn/Radix
 * (sem `components.json`, sem `class-variance-authority`), então em vez de
 * instalar o pacote `clsx` só pra isto, um `cn()` simples: filtra valores
 * falsy e junta o resto com espaço. Único consumidor hoje:
 * `components/ui/assistente-ia-orb-voz.tsx` (orb WebGL do estado "falando").
 */
export function cn(...valores: Array<string | false | null | undefined>): string {
  return valores.filter(Boolean).join(' ');
}
