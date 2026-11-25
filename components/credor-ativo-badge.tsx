import { Building2 } from 'lucide-react';
import type { CredorAtual } from '@/lib/server/credor-atual';

function rotuloFiliais(quantidade: number): string {
  return `+${quantidade} filial${quantidade > 1 ? 'is' : ''}`;
}

/**
 * Mostra, de forma discreta, qual credor (tenant) está logado e quais
 * códigos WEB/Delphi foram resolvidos para ele (DEC-0084) — só leitura,
 * sem nenhum controle de filtro aqui.
 */
export function CredorAtivoBadge({ credor }: { credor: CredorAtual }) {
  const { web, delphi } = credor.codigos;

  return (
    <div
      data-testid="credor-ativo-badge"
      className="inline-flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-soft"
    >
      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
        <Building2 className="h-3.5 w-3.5 text-primary" strokeWidth={1.8} />
        {credor.razaoSocial}
      </span>

      {web.matriz && (
        <span>
          Código WEB: <span className="font-medium text-foreground">{web.matriz}</span>
          {web.filiais.length > 0 && ` · ${rotuloFiliais(web.filiais.length)}`}
        </span>
      )}

      {delphi.matriz && (
        <span>
          Código Delphi: <span className="font-medium text-foreground">{delphi.matriz}</span>
          {delphi.filiais.length > 0 && ` · ${rotuloFiliais(delphi.filiais.length)}`}
        </span>
      )}

      {!web.matriz && !delphi.matriz && <span>Nenhum código WEB/Delphi associado ainda.</span>}
    </div>
  );
}
