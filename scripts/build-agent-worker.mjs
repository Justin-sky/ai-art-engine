import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
await build({
  absWorkingDir: root,
  entryPoints: ['src/main/agent/teamWorker.ts'],
  outfile: 'packages/agent-server/dist/worker.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  tsconfig: 'tsconfig.node.json',
  logLevel: 'info'
})
