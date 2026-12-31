/** Run after electron-builder, before publishing. Check every unpacked application in the build. */
import { extractFile, listPackage } from '@electron/asar'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { closeSync, openSync, readFileSync, readdirSync, readSync } from 'node:fs'
import { dirname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = resolve(process.argv[2] ?? 'dist')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const platforms = {
  win32: ['win32-x64'],
  darwin: ['darwin-arm64', 'darwin-x64'],
  linux: ['linux-x64']
}
const expected = platforms[process.platform]
assert(expected, 'Unsupported release host')

function targets(folder, depth = 0) {
  if (depth > 5) return []
  return readdirSync(folder, { withFileTypes: true }).flatMap((item) => {
    const path = join(folder, item.name)
    if (item.isFile() && item.name === 'app.asar') return [path]
    if (!item.isDirectory() || item.name.endsWith('.asar.unpacked')) return []
    return targets(path, depth + 1)
  })
}

/** Check executable headers, so two copies of an arm64 bundle cannot satisfy the Mac matrix. */
function architecture(resources) {
  const exe = { win32: 'AIArtEngine.exe', darwin: 'MacOS/AIArtEngine', linux: manifest.name }
  const fd = openSync(join(resources, '..', exe[process.platform]), 'r')
  const bytes = Buffer.alloc(4096)
  try {
    assert.equal(readSync(fd, bytes, 0, bytes.length, 0), bytes.length)
  } finally {
    closeSync(fd)
  }
  if (process.platform === 'darwin') {
    assert.equal(bytes.readUInt32LE(), 0xfeedfacf)
    const cpu = bytes.readUInt32LE(4)
    assert([0x0100000c, 0x01000007].includes(cpu), 'Unexpected macOS executable architecture')
    return cpu === 0x0100000c ? 'darwin-arm64' : 'darwin-x64'
  }
  if (process.platform === 'win32') {
    const offset = bytes.readUInt32LE(60)
    assert.equal(bytes.readUInt32LE(offset), 0x4550)
    assert.equal(bytes.readUInt16LE(offset + 4), 0x8664)
    return 'win32-x64'
  }
  assert.equal(bytes.readUInt32BE(), 0x7f454c46)
  assert.equal(bytes.readUInt16LE(18), 62)
  return 'linux-x64'
}

const packages = targets(output)
assert.equal(
  packages.length,
  expected.length,
  'Missing or extra packaged applications under ' + output
)
const architectures = packages.map((archive) => {
  const resources = dirname(archive)
  const target = architecture(resources)
  const paths = listPackage(archive).map((s) => s.replaceAll('\\', '/').replace(/^\//, ''))
  for (const name of paths) {
    assert(
      /^(?:node_modules|out)(?:\/|$)|^(?:LICENSE|package\.json)$/.test(name),
      'Unexpected package entry: ' + name
    )
    if (name.startsWith('out/')) {
      assert(/^out\/(?:main|preload|renderer)(?:\/|$)/.test(name), 'Unexpected output: ' + name)
    }
  }
  const app = JSON.parse(extractFile(archive, 'package.json').toString())
  assert.equal(app.version, manifest.version)
  assert.equal(app.name, manifest.name)
  const files = ['out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html']
  for (const worker of [
    'build',
    'activation',
    'replay',
    'numerical',
    'analysis',
    'levels',
    'levelTrial',
    'draft'
  ]) {
    const matches = paths.filter(
      (p) => p.startsWith('out/renderer/assets/' + worker + '.worker-') && p.endsWith('.js')
    )
    assert.equal(matches.length, 1, target + ' missing or duplicate ' + worker + ' worker')
    files.push(matches[0])
  }
  for (const file of files) {
    assert(
      extractFile(archive, normalize(file)).equals(readFileSync(join(root, file))),
      'Stale bundle: ' + file
    )
  }
  for (const path of [
    'icon.png',
    'yolo-models/yolo11n.onnx',
    'yolo-models/yolo11n-seg.onnx',
    'yolo-models/yolo11n-pose.onnx',
    'face-models/face-detect.onnx',
    'face-models/face-landmark.onnx'
  ]) {
    assert(
      readFileSync(join(resources, path)).equals(readFileSync(join(root, 'resources', path))),
      'Invalid resource: ' + path
    )
  }
  console.log(
    'Package verified:',
    target,
    app.version,
    files.length,
    'entry points and workers;',
    archive
  )
  if (process.argv.includes('--probe-workers')) {
    const electron = createRequire(import.meta.url)('electron')
    const args = [join(root, 'scripts/test-packaged-studio.cjs'), archive]
    if (process.platform === 'linux' && process.env.GITHUB_ACTIONS === 'true')
      args.push('--no-sandbox')
    const probe = spawnSync(electron, args, {
      windowsHide: true,
      stdio: 'inherit',
      timeout: 100000
    })
    if (probe.error) throw probe.error
    assert.equal(probe.status, 0, 'Packaged worker probe failed on ' + target)
  }
  return target
})
assert.deepEqual(architectures.sort(), expected)
