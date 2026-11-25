import { createClient } from '@/lib/supabase/server';
import { buildGrupoCodigos, type CodigoClienteRow, type GrupoCodigosCredor } from '@/lib/credor-codigos';

export type MotivoCredorNaoEncontrado = 'nao_autenticado' | 'inativo' | 'sem_credor';

/**
 * Lançado por `obterCredorAtual` quando o usuário logado não autentica, está
 * inativo ou não tem credor associado ao seu tenant. Quem chama decide o que
 * fazer (mostrar mensagem, redirecionar) — esta função nunca decide sozinha.
 */
export class CredorNaoEncontradoError extends Error {
  readonly motivo: MotivoCredorNaoEncontrado;

  constructor(motivo: MotivoCredorNaoEncontrado, message: string) {
    super(message);
    this.name = 'CredorNaoEncontradoError';
    this.motivo = motivo;
  }
}

export interface CredorAtual {
  id: string;
  tenantId: string;
  razaoSocial: string;
  codigos: GrupoCodigosCredor;
}

type CredorRow = {
  id: string;
  tenant_id: string;
  cod_cliente_principal: string | null;
  abe_delphi_cliente_id: string | null;
  razao_social: string;
  codigos_cliente: CodigoClienteRow[];
};

/**
 * Resolve "qual credor é o usuário logado" — mesmo padrão em produção em
 * `apps/web/app/api/dashboard/route.ts` (portal `Painel-Gerencial-GrupoABE`,
 * DEC-0084): `auth.getUser()` → `usuarios` (tenant/ativo) → `credores`
 * (códigos WEB + Delphi do tenant). Server-only: roda em Server Component ou
 * Route Handler, nunca no browser.
 */
export async function obterCredorAtual(): Promise<CredorAtual> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new CredorNaoEncontradoError('nao_autenticado', 'Sessão expirada. Faça login novamente.');
  }

  const { data: profile, error: profileError } = await supabase
    .from('usuarios')
    .select('tenant_id, papel, ativo')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError || !profile?.ativo) {
    throw new CredorNaoEncontradoError(
      'inativo',
      'Seu usuário não está ativo. Fale com o administrador do Grupo ABE.',
    );
  }

  const { data: credor, error: credorError } = await supabase
    .from('credores')
    .select(
      `id, tenant_id, cod_cliente_principal, abe_delphi_cliente_id, razao_social,
       codigos_cliente ( cod_cliente, rotulo )`,
    )
    .eq('tenant_id', profile.tenant_id)
    .maybeSingle();

  if (credorError || !credor) {
    throw new CredorNaoEncontradoError(
      'sem_credor',
      'Não encontramos um credor associado ao seu usuário. Fale com o administrador do Grupo ABE.',
    );
  }

  const credorRow = credor as CredorRow;

  return {
    id: credorRow.id,
    tenantId: credorRow.tenant_id,
    razaoSocial: credorRow.razao_social,
    codigos: buildGrupoCodigos(credorRow),
  };
}
