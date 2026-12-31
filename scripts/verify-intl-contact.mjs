/** Offline PhysX comparison. Use an empty local workspace, never the live Unity project. */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { strict as assert } from 'node:assert'
const [op, input, work, report] = process.argv.slice(2)
if (!input || !work || !['prepare', 'check'].includes(op))
  throw Error(
    'Usage: node scripts/verify-intl-contact.mjs prepare|check <project.json> <empty project directory> [report.json]'
  )
const base = resolve(work)
const profiles = JSON.parse(readFileSync(input, 'utf8')).intl.rules.bodies
const hulls = Object.values(profiles)
const text = hulls.map((row) => row.join(',')).join('\n')
const source = new URL('./intl-contact.cs', import.meta.url)
const entry = base + '/Assets/Editor/IntlProbe.cs'
const version = '2022.3.60f1c1'
if (op === 'prepare') {
  mkdirSync(base)
  for (const k of ['/Assets/Editor', '/ProjectSettings', '/Packages'])
    mkdirSync(base + k, { recursive: true })
  copyFileSync(source, entry)
  writeFileSync(base + '/hulls.txt', text)
  writeFileSync(
    base + '/Packages/manifest.json',
    JSON.stringify({ dependencies: { 'com.unity.modules.physics': '1.0.0' } })
  )
  writeFileSync(base + '/ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: ' + version + '\n')
  console.log(
    'Unity.exe -batchmode -quit -nographics -noUpm -disable-assembly-updater -projectPath "' +
      base +
      '" -executeMethod IntlProbe.Run'
  )
} else {
  const buf = readFileSync(base + '/contacts.txt')
  const rows = buf.toString('utf8').trim().split(/\r?\n/)
  assert.equal(rows.length, hulls.length)
  assert.equal(readFileSync(base + '/hulls.txt', 'utf8'), text)
  assert.deepEqual(readFileSync(source), readFileSync(entry))
  const binary = await build({
    entryPoints: ['src/shared/gameAssets/intl/contact.ts'],
    platform: 'node',
    format: 'esm',
    bundle: true,
    write: false
  })
  const { touches } = await import(
    'data:text/javascript;base64,' + Buffer.from(binary.outputFiles[0].contents).toString('base64')
  )
  let mismatches = 0
  for (const [i, hull] of hulls.entries()) {
    assert.match(rows[i], /^[01]{2000}$/)
    for (let n = 0; n < 2000; n++) {
      const hit = touches(
        hull,
        (((n * 139) % 997) - 498) * 0.0011,
        (((n * 83) % 701) - 350) * 0.0013,
        0,
        0,
        ((n % 3) + 1) * 0.017
      )
      if (hit !== (rows[i][n] === '1')) mismatches++
    }
  }
  const result = {
    version,
    scope:
      'Isolated Physics.CheckSphere vs XZ static trigger projection. No game assemblies or gameplay.',
    fighters: Object.keys(profiles).map(Number),
    perFighter: 2000,
    comparisons: hulls.length * 2000,
    mismatches,
    physxSha256: createHash('sha256').update(buf).digest('hex')
  }
  console.log(result)
  if (report) writeFileSync(report, JSON.stringify(result, null, 2), { flag: 'wx' })
  assert.equal(mismatches, 0)
}
