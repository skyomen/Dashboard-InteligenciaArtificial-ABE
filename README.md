# Relatórios ABE

Página de relatórios do Grupo ABE, extraída do portal `Painel-Gerencial-GrupoABE` como
projeto standalone (fora do monorepo pnpm/turborepo). Ver `DEC-0082` na cápsula
`grupo-abe` para o contexto da decisão, e `DEC-0088` para a saída do Supabase (login e
persistência) e a conexão direta com os bancos legados ABEWEB/Delphi.

Sem login nesta página por enquanto (DEC-0088 reverte a DEC-0086) — "Minhas Visões"
persiste em `localStorage` do próprio navegador (`lib/visoes-local.ts`).

## Rodando localmente

```
pnpm install
cp .env.example .env.local   # preencha com as credenciais necessárias
pnpm dev
```

## Antes de rodar com dados reais

O botão "Carregar dados do cliente" (carregamento manual, nunca automático — ver
ADR-0005 do portal sobre o risco de consultar o Delphi em tempo real) busca a carteira
do cliente de teste fixo LUPO (código `8427`) direto nos bancos legados, via a consulta
"749" (`sql/749-ABEDELPHI.sql` / `sql/749-ABEWEB.sql`).

1. Preencha `.env.local` com `ABEWEB_DB_*` e `ABEDELPHI_DB_*` — **as mesmas credenciais
   que o portal `Painel-Gerencial-GrupoABE` já usa para o sync legado** (ver
   `scripts/lib/legado-cliente.mjs` naquele repo). Peça a quem administra o Grupo ABE.
2. Sem essas variáveis preenchidas, o botão continua aparecendo, mas o clique devolve um
   erro claro na tela (HTTP 503) em vez de travar a página ou derrubar o servidor.
3. Esta é uma integração de teste: o código do cliente (`8427`) está hardcoded em
   `app/api/carteira/route.ts` por pedido explícito do usuário — a forma definitiva de
   escolher o cliente é um item futuro, fora do escopo da DEC-0088.
