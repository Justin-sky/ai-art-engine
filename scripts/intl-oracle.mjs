// Usage: node scripts/intl-oracle.mjs REPO [cases]
// Local, standalone differential test. Only the reviewed slices below are
// compiled. Never load a game assembly, project, .props file, or plugin.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync, realpathSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const count = Number(process.argv[3] ?? 10000)
if (!process.argv[2] || !Number.isSafeInteger(count) || count < 1 || count > 100000)
  throw Error('Usage: node scripts/intl-oracle.mjs REPO [cases 1..100000]')
const repo = realpathSync(process.argv[2])
const base = join(root, '.aiartengine-tmp', 'intl-oracle')
mkdirSync(base, { recursive: true })
const work = mkdtempSync(join(base, 'run-'))
const sources = [
  {
    file: 'BattleModule/Runtime/Data/DamageCalculator.cs',
    ranges: [
      [322, 733],
      [749, 765]
    ],
    sha256: '574f1f95dd2a8e3a49488edbc869789ccacedfa824093ab0c60b57bcbddd2890',
    head: '',
    tail: '}'
  },
  {
    file: 'BattleModuleData/CombinedValues.cs',
    ranges: [
      [9, 20],
      [22, 91],
      [172, 241]
    ],
    sha256: 'bbb649217c767f9ed814dbf5abfe58bbfac6eb48d01ebd07a69f97255080382e',
    head: '',
    tail: '}'
  },
  {
    file: 'BattleModuleData/BattleConst.cs',
    ranges: [
      [31, 37],
      [46, 47],
      [50, 50]
    ],
    sha256: '9c9c727518b7b9cce37b436d018fc1b0637f87e8711be6ee08652f21d01e8809',
    head: 'public static class BattleConst {',
    tail: '}'
  },
  {
    file: 'BattleModule/Runtime/Utils/PlayerUtil.cs',
    ranges: [[173, 208]],
    sha256: 'abe517f485cfc6a3d6447c30d5053fe804fe1f18a5cacfe2dd7ab15c63daf821',
    head: 'public static class PlayerUtil {',
    tail: '}'
  },
  {
    file: 'BattleModuleData/ValueSet.cs',
    ranges: [[1011, 1025]],
    sha256: '2c82a8fd7e06a9cc2a4292eaffb8502a1264600a6ebeffd830aa3f2889145e4b',
    head: 'public static class Reductions {',
    tail: '}'
  },
  {
    file: 'BattleModuleData/BattleUnitCommon.cs',
    ranges: [[551, 707]],
    sha256: '7bfa4859ee0b4f431f9b2e88d50324a0a0195abbcd83dc7c8a8091e22eadaf46',
    head: '',
    tail: '}'
  }
]
const raw = sources
  .map(({ file, ranges, head, tail, sha256 }) => {
    const path = join(repo, 'Assets', 'Scripts', file)
    if (realpathSync(path) !== path) throw Error('Unexpected link: ' + file)
    const lines = readFileSync(path, 'utf8').replaceAll('\r', '').split('\n')
    const slices = ranges.map(([first, last]) => lines.slice(first - 1, last).join('\n'))
    const hash = createHash('sha256').update(slices.join('\n')).digest('hex')
    if (hash !== sha256) throw Error('Review changed client code before compilation: ' + file)
    if (file.endsWith('/CombinedValues.cs')) slices[1] += '\n}'
    return [head, ...slices, tail].join('\n')
  })
  .join('\n')
const source = join(work, 'reviewed.cs')
writeFileSync(source, raw, { flag: 'wx' })
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, {
    cwd: work,
    windowsHide: true,
    encoding: 'utf8',
    maxBuffer: 8192 * 1024,
    timeout: 120000,
    env: {
      ...process.env,
      DOTNET_NOLOGO: '1',
      DOTNET_CLI_TELEMETRY_OPTOUT: '1',
      DOTNET_CLI_HOME: work
    }
  })
  if (r.error) throw r.error
  if (r.status !== 0) throw Error((r.stderr + r.stdout).slice(0, 4000))
  return r.stdout.trim()
}
const last = (text, pattern) => {
  const m = text
    .split(/\r?\n/)
    .map((line) => pattern.exec(line))
    .filter(Boolean)
    .at(-1)
  if (!m) throw Error('An installed .NET 8 or newer SDK and runtime are required')
  return [join(m[2], m[1]), m[1]]
}
const [sdk] = last(run('dotnet', ['--list-sdks']), /^((?:[89]|[1-9]\d+)\.\d+\.\d+) \[(.*)\]$/)
const [runtime, version] = last(
  run('dotnet', ['--list-runtimes']),
  /^Microsoft\.NETCore\.App ((?:[89]|[1-9]\d+)\.\d+\.\d+) \[(.*)\]$/
)
const dll = join(work, 'oracle.dll')
const refs = [
  'System.Private.CoreLib',
  'System.Runtime',
  'System.Collections',
  'System.Console',
  'netstandard'
].map((name) => '-r:' + join(runtime, name + '.dll'))
run('dotnet', [
  join(sdk, 'Roslyn', 'bincore', 'csc.dll'),
  '-noconfig',
  '-nostdlib+',
  '-nologo',
  '-optimize+',
  '-target:exe',
  '-out:' + dll,
  ...refs,
  join(root, 'scripts', 'intl-oracle.cs'),
  source
])
writeFileSync(
  join(work, 'oracle.runtimeconfig.json'),
  JSON.stringify({
    runtimeOptions: {
      tfm: 'net' + version.split('.')[0] + '.0',
      framework: { name: 'Microsoft.NETCore.App', version }
    }
  }),
  { flag: 'wx' }
)
const cli = join(work, 'compare.cjs')
await build({
  entryPoints: [join(root, 'scripts', 'lib', 'intlOracle.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: cli,
  tsconfig: join(root, 'tsconfig.node.json')
})
const summary = JSON.parse(run(process.execPath, [cli, repo, dll, String(count)]))
summary.runtime = version
summary.sources = sources.map(({ file, ranges, sha256 }) => ({ file, ranges, sha256 }))
const result = join(work, 'result.json')
writeFileSync(result, JSON.stringify(summary, null, 2), { flag: 'wx' })
console.log(result)
console.log(JSON.stringify({ ...summary, sources: undefined }))
if (summary.mismatches) process.exitCode = 1
