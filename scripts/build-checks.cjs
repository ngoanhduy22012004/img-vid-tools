// Code checks that run, one step after another, before every production build.
// - `next build` (and so `npm run build` / `yarn build`) runs them from next.config.js.
// - `npm run check` runs them on their own: node scripts/build-checks.cjs
// Skip them for one build with SKIP_CODE_CHECKS=1 (PowerShell: $env:SKIP_CODE_CHECKS=1; npx next build).
'use strict'

const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const bin = rel => path.join(root, 'node_modules', rel)
const PRETTIER_CONFIGS = ['.prettierrc', '.prettierrc.json', '.prettierrc.js', '.prettierrc.cjs', 'prettier.config.js']

const STEPS = [
  {
    name: 'Prettier: formatting',
    cli: bin('prettier/bin/prettier.cjs'),
    args: ['--check', '.', '--log-level', 'warn'],
    fix: 'npm run format',
    // Without a project config Prettier would apply its defaults (double quotes, semicolons) to every file.
    skip: () => (PRETTIER_CONFIGS.some(f => fs.existsSync(path.join(root, f))) ? null : 'no .prettierrc.json yet'),
  },
  {
    name: 'ESLint: unused code, conflicts, import order, client/server imports',
    cli: bin('eslint/bin/eslint.js'),
    args: [],
    fix: 'npm run lint:fix (then fix the rest by hand)',
  },
  {
    name: 'knip: unused files, exports and dependencies',
    cli: bin('knip/bin/knip.js'),
    args: [],
    fix: 'delete what is unused, or see knip.jsonc for how to keep it on purpose',
  },
  {
    name: 'TypeScript: types, unused locals and parameters',
    cli: bin('typescript/bin/tsc'),
    args: ['--noEmit'],
    fix: 'fix the type errors above',
  },
]

const seconds = ms => `${(ms / 1000).toFixed(1)}s`

/** Runs every step in order; stops at the first failure. Returns true when all pass. */
function runCodeChecks() {
  const total = STEPS.length
  const started = Date.now()
  console.log(`\n▶ Code checks (${total} steps)`)
  for (const [i, step] of STEPS.entries()) {
    const label = `[${i + 1}/${total}] ${step.name}`
    const skipReason = step.skip && step.skip()
    if (skipReason) {
      console.log(`${label} … skipped (${skipReason})`)
      continue
    }
    console.log(`${label} …`)
    const t = Date.now()
    const result = spawnSync(process.execPath, [step.cli, ...step.args], { cwd: root, stdio: 'inherit' })
    if (result.status !== 0) {
      if (result.error) console.error(result.error.message)
      console.error(`✗ ${label} failed after ${seconds(Date.now() - t)}. To fix: ${step.fix}`)
      return false
    }
    console.log(`✓ ${label} (${seconds(Date.now() - t)})`)
  }
  console.log(`✓ All code checks passed in ${seconds(Date.now() - started)}\n`)
  return true
}

/**
 * Called from next.config.js during `next build`. Runs the checks once per build: Next.js also
 * loads the config in its worker processes, which inherit CODE_CHECKS_DONE from this process.
 */
function runBeforeBuild() {
  if (process.env.CODE_CHECKS_DONE === '1') return
  if (process.env.SKIP_CODE_CHECKS === '1') {
    console.log('\n▶ Code checks skipped (SKIP_CODE_CHECKS=1)\n')
  } else if (!runCodeChecks()) {
    console.error('Build stopped: fix the problem above, then build again.\n')
    process.exit(1)
  }
  process.env.CODE_CHECKS_DONE = '1'
}

module.exports = { runBeforeBuild }

if (require.main === module) process.exit(runCodeChecks() ? 0 : 1)
