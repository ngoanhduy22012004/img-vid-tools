#!/usr/bin/env node
// This project uses npm only (package-lock.json is the one lockfile).
// Yarn 1 runs this file in place of itself (see "yarn-path" in .yarnrc), so a `yarn …` command
// is translated to its npm equivalent and yarn never writes a yarn.lock.
'use strict'

const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const { scripts = {} } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

const positional = list => list.filter(a => !a.startsWith('-'))
const passArgs = list => (list.length ? ['--', ...list] : [])

/** @returns {string[] | null} npm arguments, or null when there is no sensible npm equivalent. */
function translate(args) {
  if (args.length === 0) return ['install']
  const [cmd, ...rest] = args

  if (cmd === '-v' || cmd === '--version') return ['--version']
  if (cmd === 'install' || cmd === '--frozen-lockfile' || cmd === '--immutable') {
    return args.includes('--frozen-lockfile') || args.includes('--immutable') ? ['ci'] : ['install']
  }
  if (cmd === 'add') {
    const out = ['install', ...positional(rest)]
    if (rest.includes('-D') || rest.includes('--dev')) out.push('--save-dev')
    if (rest.includes('-E') || rest.includes('--exact')) out.push('--save-exact')
    return out
  }
  if (cmd === 'remove') return ['uninstall', ...positional(rest)]
  if (cmd === 'upgrade' || cmd === 'up') return ['update', ...positional(rest)]
  if (cmd === 'run') return rest.length ? ['run', rest[0], ...passArgs(rest.slice(1))] : ['run']
  if (Object.prototype.hasOwnProperty.call(scripts, cmd)) return ['run', cmd, ...passArgs(rest)]
  // `yarn next build`, `yarn eslint .` … run a local binary.
  const bin = path.join(root, 'node_modules', '.bin', cmd)
  if (fs.existsSync(bin) || fs.existsSync(`${bin}.cmd`)) return ['exec', '--', cmd, ...rest]
  return null
}

const args = process.argv.slice(2)
const npmArgs = translate(args)
if (!npmArgs) {
  console.error(`This project uses npm, not yarn. "yarn ${args.join(' ')}" has no npm equivalent here: use npm directly.`)
  process.exit(1)
}
console.error(`yarn ${args.join(' ')}`.trim() + ` → npm ${npmArgs.join(' ')}`)

// Run npm's own CLI with this node, so no shell is needed (and no argument quoting issues on Windows).
const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
const result = fs.existsSync(npmCli)
  ? spawnSync(process.execPath, [npmCli, ...npmArgs], { stdio: 'inherit', cwd: process.cwd() })
  : spawnSync('npm', npmArgs, { stdio: 'inherit', cwd: process.cwd(), shell: true })
if (result.error) console.error(result.error.message)
process.exit(result.status ?? 1)
