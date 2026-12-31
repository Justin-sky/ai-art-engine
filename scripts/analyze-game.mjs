/** Bundle only this repository's analysis code. Treat the selected directory strictly as data. */
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const bundle = await build({
  absWorkingDir: root,
  stdin: {
    contents: `import { analyzeGameCli } from './scripts/lib/gameAnalysisCli'
  analyzeGameCli(process.argv.slice(2)).then(report=>console.log(typeof report==='string'?report:JSON.stringify(report,null,2)))
    .catch(error=>{console.error(error.message);process.exitCode=1})`,
    resolveDir: root,
    loader: 'ts'
  },
  tsconfig: 'tsconfig.node.json',
  write: false,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22'
})
const child = spawnSync(
  process.execPath,
  ['--max-old-space-size=1024', '-', ...process.argv.slice(2)],
  {
    input: bundle.outputFiles[0].contents,
    stdio: ['pipe', 'inherit', 'inherit'],
    timeout: 180000,
    killSignal: 'SIGKILL',
    windowsHide: true
  }
)
if (child.error) throw child.error
process.exitCode = child.status ?? 1
