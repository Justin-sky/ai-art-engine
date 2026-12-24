import { isAbsolute, join, relative } from 'node:path'
import { lstat, open } from 'node:fs/promises'
import type { GameNativeAction, GameNativeRun, GameNativeTests } from '@shared/gameNative'
import { sanitizeToolCardText } from '@shared/piToolCard'
import { stripVTControlCharacters } from 'node:util'
import { inFolder, nativePath, type NativeProject } from './gameNativeProject'

const maxLogBytes = 64 * 1024
const diagnosticLine =
  /\berror CS\d+:|^SCRIPT ERROR:|^ERROR:|: Error:|Scripts have compiler errors|Aborting batchmode due to failure/i

/** Only fixed argument lists. User-provided presets must be present in the project. */
export function nativeCommand(
  project: NativeProject,
  action: GameNativeAction,
  report: string,
  preset?: string
) {
  const output = join(report, 'output')
  switch (action) {
    case 'compile':
    case 'editMode':
    case 'playMode': {
      const args = [
        '-batchmode',
        '-projectPath',
        project.dir,
        '-logFile',
        join(report, 'Editor.log')
      ]
      if (action === 'compile') return [...args, '-nographics', '-quit']
      // -quit would interrupt the asynchronous test runner before it writes its NUnit report.
      return [
        ...args,
        '-nographics',
        '-runTests',
        '-testPlatform',
        action === 'editMode' ? 'EditMode' : 'PlayMode',
        '-testResults',
        join(report, 'tests.xml')
      ]
    }
    case 'import':
      return ['--headless', '--path', project.dir, '--import']
    case 'exportDebug': {
      const file = preset && project.presets.get(preset)
      if (!preset || !file) throw Error('NATIVE_PRESET')
      return ['--headless', '--path', project.dir, '--export-debug', preset, join(output, file)]
    }
    case 'buildWeb':
      if (/[;\r\n]/.test(output)) throw Error('NATIVE_PROJECT')
      return ['--project', project.dir, '--build', 'platform=web-desktop;buildPath=' + output]
    case 'validate':
      return [
        project.entry,
        '-run=DataValidation',
        '-unattended',
        '-nop4',
        '-nullrhi',
        '-nosplash',
        '-stdout',
        '-FullStdOutLogOutput'
      ]
    default:
      throw Error('NATIVE_ACTION')
  }
}

export function parseUnityTests(xml: string): GameNativeTests | undefined {
  const tag = /^\s*(?:<\?xml[^>]*>\s*)?<test-run\s+([^>]+)>/i.exec(xml)?.[1]
  if (!tag || !/<\/test-run>\s*$/i.test(xml)) return
  const { total, passed, failed, skipped } = Object.fromEntries(
    Array.from(tag.matchAll(/\b([a-z]+)=["'](\d{1,9})["']/gi), (m) => [m[1], Number(m[2])])
  )
  if (
    ![total, passed, failed, skipped].every(Number.isInteger) ||
    passed + failed + skipped > total
  )
    return
  const failures: string[] = []
  for (const match of xml.matchAll(/<test-case\s+([^>]+)>/gi)) {
    if (!/\bresult="Failed"/i.test(match[1])) continue
    const name =
      /\bfullname="([^"]+)"/.exec(match[1])?.[1] || /\bname="([^"]+)"/.exec(match[1])?.[1]
    if (name) failures.push(sanitizeToolCardText(name.slice(0, 256)))
    if (failures.length >= 20) break
  }
  return { total, passed, failed, skipped, failures }
}

export async function readNativeFile(
  report: string,
  filename: 'Editor.log' | 'tests.xml',
  final = false
): Promise<string> {
  const path = await nativePath(report, filename)
  const file = await open(path, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.nlink !== 1) return ''
    if (filename === 'tests.xml' && stat.size > 16 * 1024 * 1024) return ''
    const limit = final ? 4 * 1024 * 1024 : maxLogBytes
    const size = filename === 'Editor.log' ? Math.min(limit, stat.size) : stat.size
    const bytes = Buffer.alloc(size)
    const { bytesRead } = await file.read(bytes, 0, size, stat.size - size)
    return bytes.subarray(0, bytesRead).toString('utf8')
  } finally {
    await file.close()
  }
}

export function nativeLog(text: string): string {
  const tail = text.slice(-maxLogBytes)
  // Unity writes a long performance report on shutdown. Keep earlier compiler errors visible.
  const errors: string[] = []
  if (text.length > maxLogBytes) {
    for (const match of text.slice(0, -maxLogBytes).matchAll(/[^\r\n]+/g)) {
      if (diagnosticLine.test(match[0])) errors.push(match[0].slice(0, 512))
      if (errors.length >= 16) break
    }
  }
  return sanitizeToolCardText(stripVTControlCharacters([tail, ...errors].join('\n'))).trim()
}

async function locations(project: NativeProject, text: string) {
  const links = new Map<string, GameNativeRun['locations'][number]>()
  // Unity / MSBuild, Cocos TypeScript, Godot res:// and Unreal source locations.
  const pattern =
    /((?:[A-Za-z]:[\\/]|\/|res:\/\/|(?:Assets|Packages|Source|Plugins|Scripts)[\\/])[^():\r\n<>"]{1,512}?\.(?:cs|cpp|cc|h|hpp|gd|ts|js|shader|gdshader|hlsl))\s*(?:\(|:)(\d{1,8})\b/gi
  let attempts = 0
  for (const match of text.matchAll(pattern)) {
    if (++attempts > 100 || links.size >= 20) break
    const file = match[1].replace(/^res:\/\//, '').replaceAll('\\', '/')
    const path = isAbsolute(file) ? file : join(project.dir, file)
    if (!inFolder(project.dir, path)) continue
    const local = relative(project.dir, path).replaceAll('\\', '/')
    if (!(await nativePath(project.dir, local).catch(() => null))) continue
    const target = relative(project.workspace, path).replaceAll('\\', '/')
    const line = Number(match[2])
    if (line > 0) links.set(target + ':' + line, { path: target, line })
  }
  return Array.from(links.values())
}

export async function finishNativeRun(
  project: NativeProject,
  run: GameNativeRun,
  preset?: string
): Promise<void> {
  const test = run.action === 'editMode' || run.action === 'playMode'
  const xml = test ? await readNativeFile(run.reportDir, 'tests.xml').catch(() => '') : ''
  if (test) run.tests = parseUnityTests(xml)
  const failureText = Array.from(
    xml.matchAll(/<(?:message|stack-trace)>\s*<!\[CDATA\[([\s\S]*?)\]\]>/gi),
    (m) => m[1]
  )
    .join('\n')
    .slice(0, 8192)
  if (failureText) run.log = nativeLog(run.log + '\n' + failureText)
  run.locations = await locations(project, run.log)
  const successCode = run.action === 'buildWeb' ? 36 : 0
  if (
    project.engine === 'unity' &&
    /another Unity instance|project is already open|already open in another/i.test(run.log)
  ) {
    run.status = 'failed'
    run.reason = 'projectOpen'
  } else if (
    run.code !== successCode ||
    run.tests?.failed ||
    (test && /\bresult="Failed"/i.test(xml)) ||
    run.log.split(/\r?\n/).some((line) => diagnosticLine.test(line))
  ) {
    run.status = 'failed'
  } else if (run.action === 'compile' && !run.log.trim()) {
    run.status = 'unverified'
    run.reason = 'missingLog'
  } else if (test && !run.tests) {
    run.status = 'unverified'
    run.reason = 'missingReport'
  } else if (
    test &&
    (!run.tests?.passed ||
      run.tests.total !== run.tests.passed + run.tests.skipped ||
      !/<test-run\b[^>]*\bresult="Passed"/i.test(xml))
  ) {
    run.status = 'unverified'
    run.reason = 'emptySuite'
  } else if (run.action === 'buildWeb' || run.action === 'exportDebug') {
    const file =
      run.action === 'buildWeb' ? 'web-desktop/index.html' : project.presets.get(preset || '')
    const result = file
      ? await nativePath(run.reportDir, 'output/' + file, file.endsWith('.app')).catch(() => null)
      : null
    if (result && (await lstat(result)).size > 0) run.status = 'passed'
    else {
      run.status = 'unverified'
      run.reason = 'missingBuild'
    }
  } else run.status = 'passed'
}
