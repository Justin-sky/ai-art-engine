/** Generate a private project outside the source repository. Never load the game's scripts. */
import { spawnSync } from 'node:child_process'
import { mkdirSync, realpathSync, existsSync } from 'node:fs'
import { join, resolve, relative, isAbsolute, dirname } from 'node:path'
import { parseArgs } from 'node:util'
const {
  values: { repo, out, python }
} = parseArgs({
  options: {
    repo: { type: 'string' },
    out: { type: 'string' },
    python: { type: 'string', default: process.platform === 'win32' ? 'python' : 'python3' }
  }
})
if (!repo || !out)
  throw Error('Usage: npm run analyze:intl -- --repo PROJECT --out NEW_DIRECTORY [--python PYTHON]')
const root = realpathSync(repo)
const dest = resolve(out)
const inside = (path) => {
  const rel = relative(root, path)
  return !(isAbsolute(rel) || rel === '..' || rel.startsWith('../') || rel.startsWith('..\\'))
}
let parent = dest
while (!existsSync(parent) && dirname(parent) !== parent) parent = dirname(parent)
if (existsSync(dest) || inside(dest) || inside(realpathSync(parent)))
  throw Error('Choose a new output directory outside the source project.')
for (const path of ['Res/Config/INTL', 'Assets/ExcelConfig/INTL']) {
  if (realpathSync(join(root, path)) !== join(root, path))
    throw Error('Unexpected INTL source path')
}
const run = (exe, args) => {
  const result = spawnSync(exe, args, {
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, PYTHONUTF8: '1' }
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error('Generation stopped at ' + args[0])
}
mkdirSync(dest, { recursive: true })
run(python, ['-I', 'scripts/intl_inventory.py', root, dest])
run(process.execPath, ['scripts/create-intl-project.mjs', root, dest])
const name = join(dest, 'clientdev_2021.INTL')
run(process.execPath, ['scripts/standalone-analysis.mjs', name + '.analysis.json', name + '.html'])
console.log(name + '.html')
