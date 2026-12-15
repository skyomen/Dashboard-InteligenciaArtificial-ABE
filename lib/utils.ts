/**
 * Util mínimo de composição de classes — este projeto NÃO usa shadcn/Radix
 * (sem `components.json`, sem `class-variance-authority`), então em vez de
 * instalar o pacote `clsx` só pra isto, um `cn()` simples: filtra valores
 * falsy e junta o resto com espaço. Usado pelo orb da IA
 * (`components/ui/ai-orb.tsx`).
 */
export function cn(...valores: Array<string | false | null | undefined>): string {
  return valores.filter(Boolean).join(' ');
}
