# Relatórios ABE

Página de relatórios do Grupo ABE, extraída do portal `Painel-Gerencial-GrupoABE` como
projeto standalone (fora do monorepo pnpm/turborepo). Ver `DEC-0082` na cápsula
`grupo-abe` para o contexto da decisão, e `DEC-0084` para a autenticação e o escopo
por credor restaurados.

## Rodando localmente

```
pnpm install
cp .env.example .env.local   # preencha com as credenciais Supabase do portal
pnpm dev
```

## Antes de rodar com dados reais

1. Preencha `.env.local` com as credenciais do **mesmo** projeto Supabase do portal
   `Painel-Gerencial-GrupoABE` (mesma instância, não um projeto novo — ver `DEC-0082`).
2. Rode a migration `supabase/migrations/0001_relatorios_visoes.sql` no SQL Editor do
   Supabase (ou via CLI) — ela ainda não foi aplicada, esta sessão não teve acesso ao
   banco real.
3. Garanta que seu usuário existe em `usuarios` (com `ativo = true`) e tem um `credor`
   associado em `credores` no mesmo `tenant_id` — sem isso o login funciona, mas o
   painel mostra a tela de "credor não encontrado" (`lib/server/credor-atual.ts`).
