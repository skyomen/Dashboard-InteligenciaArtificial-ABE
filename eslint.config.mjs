import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

/**
 * Configuração base de ESLint (flat config), inline aqui porque este projeto
 * é standalone (não tem acesso ao pacote `@abe/config` do monorepo irmão).
 * Espelha `packages/config/eslint.base.mjs` + `apps/web/eslint.config.mjs`
 * do portal Painel-Gerencial-GrupoABE.
 */
export default tseslint.config(
  {
    ignores: ['**/.next/**', '**/node_modules/**', 'next-env.d.ts'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  prettier,
);
