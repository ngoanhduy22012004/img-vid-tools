import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'
import prettier from 'eslint-config-prettier/flat'
import unusedImports from 'eslint-plugin-unused-imports'

// Files eslint-config-next registers its plugins (react, import, …) for.
const SOURCE_FILES = ['**/*.{js,jsx,mjs,ts,tsx,mts,cts}']

// Imports that clash with the Next.js App Router anywhere in the app.
const APP_ROUTER_CONFLICTS = [
  { name: 'react-router-dom', message: 'Use next/navigation and next/link: react-router does not work with the App Router.' },
]

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  {
    rules: {
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/incompatible-library': 'off',
    },
  },
  // Redundant-code rules. All are errors: `npm run lint` (and so every `next build`,
  // see scripts/build-checks.cjs) fails on them. `npm run lint:fix` auto-removes unused
  // imports, duplicate imports, useless fragments/renames/returns.
  // Escape hatch: prefix an intentionally unused variable/argument with `_`.
  {
    files: SOURCE_FILES,
    plugins: { 'unused-imports': unusedImports },
    rules: {
      // Unused imports (auto-fixable) and unused variables/args.
      '@typescript-eslint/no-unused-vars': 'off',
      'unused-imports/no-unused-imports': 'error',
      'unused-imports/no-unused-vars': [
        'error',
        {
          vars: 'all',
          varsIgnorePattern: '^_',
          args: 'after-used',
          argsIgnorePattern: '^_',
          caughtErrors: 'all',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
      'no-unused-private-class-members': 'error',
      'no-unused-labels': 'error',

      // Dead / unreachable code.
      'no-unreachable': 'error',
      'no-unreachable-loop': 'error',
      'no-self-assign': 'error',
      'no-dupe-keys': 'error',
      'no-dupe-else-if': 'error',
      'no-duplicate-case': 'error',
      'no-lone-blocks': 'error',

      // Code that does nothing.
      'no-useless-return': 'error',
      'no-useless-rename': 'error',
      'no-useless-computed-key': 'error',
      'no-useless-concat': 'error',
      'no-useless-catch': 'error',
      'no-useless-constructor': 'off',
      '@typescript-eslint/no-useless-constructor': 'error',
      '@typescript-eslint/no-useless-empty-export': 'error',

      // Imports of the same module twice (auto-fixable, understands `import type`).
      'import/no-duplicates': 'error',

      // `<>{child}</>` and similar wrappers that render nothing extra.
      'react/jsx-no-useless-fragment': ['error', { allowExpressions: true }],
    },
  },
  // Conflict rules: code that collides with other code, and import blocks that cause git merge conflicts.
  {
    files: SOURCE_FILES,
    rules: {
      // A name in an inner scope hiding the same name outside it.
      'no-shadow': 'off',
      '@typescript-eslint/no-shadow': [
        'error',
        { ignoreTypeValueShadow: true, ignoreFunctionTypeParameterNameValueShadow: true },
      ],
      'no-redeclare': 'off',
      '@typescript-eslint/no-redeclare': 'error',

      // Module conflicts: circular imports, importing yourself, one name exported twice,
      // exported `let` that other modules see change.
      'import/no-cycle': ['error', { ignoreExternal: true }],
      'import/no-self-import': 'error',
      'import/export': 'error',
      'import/no-mutable-exports': 'error',

      // One fixed, alphabetical import order (auto-fixable with `npm run lint:fix`): two branches that
      // each add an import land on different lines instead of both appending at the end.
      'import/order': [
        'error',
        {
          groups: ['builtin', 'external', 'internal', 'parent', 'sibling', 'index', 'object', 'type'],
          pathGroups: [{ pattern: '@/**', group: 'internal' }],
          pathGroupsExcludedImportTypes: ['builtin'],
          'newlines-between': 'ignore',
          alphabetize: { order: 'asc', caseInsensitive: true },
        },
      ],

      'no-restricted-imports': ['error', { paths: APP_ROUTER_CONFLICTS }],
    },
  },
  // Client/server boundary: browser code must not pull in server-only modules
  // (database, Redis, queue, headless browser, secrets).
  {
    files: ['app/components/**', 'app/hooks/**', 'app/utils/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            ...APP_ROUTER_CONFLICTS,
            ...['mongoose', 'ioredis', 'bullmq', 'playwright', 'playwright-core', 'undici', 'exceljs'].map(name => ({
              name,
              message: 'Server-only package: call an /api route from client code instead.',
            })),
          ],
          patterns: [
            {
              group: [
                '@/models/*',
                '@/lib/mongo',
                '@/lib/redis',
                '@/lib/auth',
                '@/lib/apiGuard',
                '@/lib/crawler/*',
                '!@/lib/crawler/config',
              ],
              message: 'Server-only module: call an /api route from client code instead (only @/lib/crawler/config is shared).',
            },
          ],
        },
      ],
    },
  },
  // Node scripts and config (CommonJS).
  {
    files: ['scripts/**/*.cjs', 'next.config.js'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  // Must stay last: turns off every stylistic rule that Prettier owns, so the two never fight.
  prettier,
  globalIgnores([
    // Default ignores of eslint-config-next:
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
  ]),
])

export default eslintConfig
