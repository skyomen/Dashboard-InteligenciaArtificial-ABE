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
do **cliente logado** direto nos bancos legados, via a consulta "749": a do Delphi
(`sql/749-ABEDELPHI.sql`) se o cliente tem código lá, a do WEB (`sql/749-ABEWEB.sql`)
se ele está cadastrado lá, e as duas juntas se tiver os dois. As linhas das duas
chegam numa lista só, com a coluna `Origem` (Delphi ou WEB).

1. Preencha `.env.local` com `ABEWEB_DB_*` e `ABEDELPHI_DB_*` — **as mesmas credenciais
   que o portal `Painel-Gerencial-GrupoABE` já usa para o sync legado** (ver
   `scripts/lib/legado-cliente.mjs` naquele repo). Peça a quem administra o Grupo ABE.
2. Sem essas variáveis preenchidas, o botão continua aparecendo, mas o clique devolve um
   erro claro na tela (HTTP 503) em vez de travar a página ou derrubar o servidor.
3. **Cliente logado.** Quem é o cliente é decidido só no servidor, em
   `lib/server/cliente-logado.ts` (função `obterClienteLogado`); o navegador nunca manda
   código de cliente. Enquanto a integração com o sistema interno do Grupo ABE não
   existe, o cliente vem de `CLIENTE_TESTE_NOME`, `CLIENTE_TESTE_CODIGO_DELPHI` e
   `CLIENTE_TESTE_CODIGO_WEB` no `.env.local` (ex.: LUPO, `8427`). Para integrar, troque
   só o corpo de `obterClienteLogado` pela leitura da sessão do sistema interno. As rotas
   da IA usam a mesma função e recusam carteira de outro cliente.
