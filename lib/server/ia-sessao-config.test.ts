import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compararSenha, gerarTokenSessao, tokenValido } from './ia-sessao-config';

const SENHA_ANTERIOR = process.env.IA_CONFIG_SENHA;

test.after(() => {
  if (SENHA_ANTERIOR === undefined) delete process.env.IA_CONFIG_SENHA;
  else process.env.IA_CONFIG_SENHA = SENHA_ANTERIOR;
});

test('compararSenha: sem IA_CONFIG_SENHA configurada, nunca autentica', () => {
  delete process.env.IA_CONFIG_SENHA;
  assert.equal(compararSenha('qualquer-coisa'), false);
  assert.equal(compararSenha(''), false);
});

test('compararSenha: bate só com a senha exata, inclusive tamanhos diferentes', () => {
  process.env.IA_CONFIG_SENHA = 'senha-correta-123';
  assert.equal(compararSenha('senha-correta-123'), true);
  assert.equal(compararSenha('senha-errada'), false);
  assert.equal(compararSenha('senha-correta-123-mais-longa'), false);
  assert.equal(compararSenha(''), false);
});

test('gerarTokenSessao: null sem IA_CONFIG_SENHA; token válido com ela configurada', () => {
  delete process.env.IA_CONFIG_SENHA;
  assert.equal(gerarTokenSessao(), null);

  process.env.IA_CONFIG_SENHA = 'senha-correta-123';
  const token = gerarTokenSessao();
  assert.ok(token);
  assert.equal(tokenValido(token), true);
});

test('tokenValido rejeita token adulterado, de outra senha, ou expirado', () => {
  process.env.IA_CONFIG_SENHA = 'senha-correta-123';
  const token = gerarTokenSessao();
  assert.ok(token);

  assert.equal(tokenValido(`${token}adulterado`), false);
  assert.equal(tokenValido(null), false);
  assert.equal(tokenValido(undefined), false);

  process.env.IA_CONFIG_SENHA = 'outra-senha-diferente';
  assert.equal(tokenValido(token), false, 'token assinado com a senha antiga não pode valer depois que a senha muda');

  process.env.IA_CONFIG_SENHA = 'senha-correta-123';
  const agoraNoFuturo = () => new Date(Date.now() + 3 * 60 * 60 * 1000); // +3h, passou da validade de 2h
  assert.equal(tokenValido(token, agoraNoFuturo), false);
});
