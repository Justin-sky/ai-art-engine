/** Purely local acceptance. No project-specific imports or network. */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
const root = fileURLToPath(new URL('../', import.meta.url))
const bundle = await build({
  absWorkingDir: root,
  entryPoints: ['scripts/lib/verifyGameAdapters.ts'],
  platform: 'node',
  format: 'cjs',
  bundle: true,
  write: false,
  tsconfig: 'tsconfig.node.json'
})
const child = spawnSync(process.execPath, ['-', ...process.argv.slice(2)], {
  input: bundle.outputFiles[0].contents,
  cwd: root,
  stdio: ['pipe', 'inherit', 'inherit'],
  windowsHide: true,
  timeout: 240000
})
if (child.error) throw child.error
process.exitCode = child.status ?? 1
