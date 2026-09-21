import { globSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

// Keep the Node suites during migration, including nested or colocated files.
// TS/JS tests go through Vitest; application E2E has its own built-binary runner.
const files = globSync(['tests/**/*.{test,spec}.mjs', 'src/**/*.{test,spec}.mjs'])
  .filter((file) => !file.startsWith('tests/e2e/'))
  .sort()
if (files.length === 0) throw new Error('No legacy tests discovered')
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' })
if (result.error) throw result.error
process.exit(result.status ?? 1)
