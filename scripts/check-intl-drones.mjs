import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
const bundle = await build({
  entryPoints: ['scripts/lib/checkIntlDrones.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  write: false,
  tsconfig: 'tsconfig.node.json'
})
const result = spawnSync(process.execPath, ['-', ...process.argv.slice(2)], {
  input: bundle.outputFiles[0].contents,
  stdio: ['pipe', 'inherit', 'inherit'],
  windowsHide: true
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
