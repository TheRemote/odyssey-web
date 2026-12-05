// ESLint (npm run lint): the recommended rules, with the idioms this code base uses on purpose.
import js from '@eslint/js';
import globals from 'globals';

export default [
  {ignores: ['node_modules/**', '.saves/**', 'originalsource/**', 'data/**', 'qa/**', 'assets/**']},
  js.configs.recommended,
  {
    languageOptions: {ecmaVersion: 'latest', sourceType: 'module'},
    rules: {
      // `const {stats, ...rest} = s` copies s without stats; a leading _ marks a name kept on purpose.
      'no-unused-vars': [
        'error',
        {ignoreRestSiblings: true, argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none'},
      ],
      // `try { ... } catch {}`: best-effort steps (removing a temporary file, browser storage).
      'no-empty': ['error', {allowEmptyCatch: true}],
    },
  },
  {files: ['public/**/*.mjs'], languageOptions: {globals: globals.browser}},
  {
    files: ['server.mjs', 'server/**/*.mjs', 'game/**/*.mjs', 'tools/**/*.mjs'],
    languageOptions: {globals: globals.node},
  },
  {files: ['tests/**/*.mjs'], languageOptions: {globals: {...globals.node, ...globals.browser}}},
];
