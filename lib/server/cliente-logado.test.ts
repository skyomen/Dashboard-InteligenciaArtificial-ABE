import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteDeTesteDoAmbiente,
  conferirClienteDaCarteira,
  MENSAGEM_CARTEIRA_DE_OUTRO_CLIENTE,
  MENSAGEM_SEM_CLIENTE_LOGADO,
  montarClienteLogado,
  pertenceAoCliente,
} from './cliente-logado';

const REQ = new Request('http://localhost/api/ia/perguntar');

test('cliente de teste vem do .env.local e só aceita código com dígitos', () => {
  assert.deepEqual(clienteDeTesteDoAmbiente({ CLIENTE_TESTE_NOME: 'LUPO', CLIENTE_TESTE_CODIGO_DELPHI: '8427' } as NodeJS.ProcessEnv), {
    nome: 'LUPO',
    codigoDelphi: '8427',
  });
  assert.equal(clienteDeTesteDoAmbiente({} as NodeJS.ProcessEnv), null);
  assert.equal(montarClienteLogado({ nome: 'X', codigoDelphi: '84;27' }), null);
});

test('cliente só no WEB também funciona', () => {
  const cliente = montarClienteLogado({ codigoWeb: '55' });
  assert.deepEqual(cliente, { nome: 'Cliente 55', codigoWeb: '55' });
  assert.ok(cliente && pertenceAoCliente(cliente, '55'));
});

test('a IA recusa quando não há cliente logado', async () => {
  const r = await conferirClienteDaCarteira(REQ, null, async () => null);
  assert.deepEqual(r, { ok: false, mensagem: MENSAGEM_SEM_CLIENTE_LOGADO });
});

test('a IA recusa carteira de outro cliente e aceita a do cliente logado', async () => {
  const obter = async () => ({ nome: 'LUPO', codigoDelphi: '8427', codigoWeb: '55' });
  assert.deepEqual(await conferirClienteDaCarteira(REQ, '9999', obter), { ok: false, mensagem: MENSAGEM_CARTEIRA_DE_OUTRO_CLIENTE });
  assert.equal((await conferirClienteDaCarteira(REQ, '8427', obter)).ok, true);
  assert.equal((await conferirClienteDaCarteira(REQ, '55', obter)).ok, true);
  assert.equal((await conferirClienteDaCarteira(REQ, null, obter)).ok, true);
});
