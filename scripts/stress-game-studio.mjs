/** Compile the same TS modules as the editor, without starting Electron or writing a bundle. */
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    build: { type: 'string' },
    numerical: { type: 'string' },
    repeat: { type: 'string', default: '1' }
  }
})
if ((values.build === undefined) !== (values.numerical === undefined)) {
  throw new Error('Pass both --build FILE and --numerical FILE, or omit both to run the fixtures.')
}
if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat must be 1 to 5')

const root = fileURLToPath(new URL('../', import.meta.url))
const bundle = await build({
  absWorkingDir: root,
  entryPoints: ['scripts/lib/gameStudioStress.ts'],
  tsconfig: 'tsconfig.node.json',
  write: false,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22'
})
// Keep all data and engine work in a bounded child. Preserve the caller's cwd for relative paths.
const args = values.build === undefined ? [] : [values.build, values.numerical]
const child = spawnSync(
  process.execPath,
  ['--expose-gc', '--max-old-space-size=768', '-', root, values.repeat, ...args],
  {
    input: bundle.outputFiles[0].contents,
    stdio: ['pipe', 'inherit', 'inherit'],
    timeout: 180_000,
    killSignal: 'SIGKILL',
    windowsHide: true
  }
)
if (child.error) throw child.error
process.exitCode = child.status ?? 1
