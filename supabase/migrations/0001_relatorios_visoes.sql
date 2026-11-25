-- =============================================================================
-- relatorios_visoes — "Minhas Visões" do board de relatorios-abe (DEC-0084)
-- =============================================================================
--
-- Migra o que antes era localStorage (ver DEC-0083, revertida) para o mesmo
-- projeto Supabase do portal Painel-Gerencial-GrupoABE (DEC-0082). Segue o
-- padrão de RLS de `supabase/migrations/017_agente_relatorios.sql` do portal:
-- tenant_id NOT NULL, RLS habilitado, policy de super admin + policy de
-- tenant, índice composto (tenant_id, coluna de data).
--
-- `is_super_admin()` e `current_tenant_id()` já existem nesta instância
-- (criadas em migrations anteriores do portal) — não recriar aqui.
--
-- Esta migration NÃO foi aplicada nesta sessão (sem acesso ao banco real).
-- Ver README.md deste projeto para o passo a passo de aplicação manual.
-- =============================================================================

create table if not exists relatorios_visoes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  credor_id uuid references credores(id) on delete set null,
  owner_id uuid not null references usuarios(id),
  nome text not null,
  widgets jsonb not null,
  filtros jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table relatorios_visoes enable row level security;

drop policy if exists relatorios_visoes_super_admin_all on relatorios_visoes;
create policy relatorios_visoes_super_admin_all on relatorios_visoes
  for all using (is_super_admin()) with check (is_super_admin());

-- Leitura: qualquer usuário do tenant pode ver as visões do próprio tenant
-- (mesmo espírito de "Minhas Visões" compartilhado dentro da casa).
drop policy if exists relatorios_visoes_tenant_read on relatorios_visoes;
create policy relatorios_visoes_tenant_read on relatorios_visoes
  for select using (tenant_id = current_tenant_id());

-- Escrita (insert/update/delete): só o próprio dono, dentro do próprio tenant.
drop policy if exists relatorios_visoes_tenant_write on relatorios_visoes;
create policy relatorios_visoes_tenant_write on relatorios_visoes
  for all using (tenant_id = current_tenant_id() and owner_id = auth.uid())
  with check (tenant_id = current_tenant_id() and owner_id = auth.uid());

create index if not exists relatorios_visoes_tenant_idx
  on relatorios_visoes (tenant_id, atualizado_em desc);
