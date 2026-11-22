// Build from a clean output tree so removed connector modules cannot enter npm artifacts.
import { readdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../', import.meta.url))
const dist = new URL('../dist/', import.meta.url)
for (const name of readdirSync(dist, { throwIfNoEntry: false }) ?? []) {
  if (name !== 'athenaeum-integrations.mjs') rmSync(new URL(name, dist), { recursive: true })
}
const result = spawnSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.build.json'], { cwd: root, stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
if (process.exitCode === 0) await import('./bundle.mjs')
