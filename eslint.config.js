import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import eslintConfigPrettier from 'eslint-config-prettier';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    extends: [js.configs.recommended],
    files: ['scripts/**/*.mjs', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
  },
  {
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message: 'src/domain/ must remain pure TypeScript with no React imports.',
            },
            {
              name: 'react-dom',
              message: 'src/domain/ must remain pure TypeScript with no react-dom imports.',
            },
            {
              name: 'three',
              message: 'src/domain/ must remain pure TypeScript with no Three.js imports.',
            },
            {
              name: '@react-three/fiber',
              message:
                'src/domain/ must remain pure TypeScript with no @react-three/fiber imports.',
            },
            {
              name: '@react-three/drei',
              message: 'src/domain/ must remain pure TypeScript with no @react-three/drei imports.',
            },
          ],
          patterns: [
            {
              group: ['react/*', 'react-dom/*', 'three/*', '@react-three/*'],
              message: 'src/domain/ must not import React or Three.js packages.',
            },
            {
              group: ['../*', '@/*'],
              message: 'src/domain/ must not import modules outside src/domain/.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        {
          name: 'window',
          message: 'Browser DOM globals are forbidden in src/domain/.',
        },
        {
          name: 'document',
          message: 'Browser DOM globals are forbidden in src/domain/.',
        },
        {
          name: 'localStorage',
          message: 'Browser DOM globals are forbidden in src/domain/.',
        },
        {
          name: 'sessionStorage',
          message: 'Browser DOM globals are forbidden in src/domain/.',
        },
        {
          name: 'navigator',
          message: 'Browser DOM globals are forbidden in src/domain/.',
        },
      ],
    },
  },
  eslintConfigPrettier,
);
