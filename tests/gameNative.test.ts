import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  symlinkSync,
  rmSync,
  realpathSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import type { GameNativeRun, GameNativeAction } from '@shared/gameNative'
import { nativeEditor, nativeProject } from '../src/main/services/gameNativeProject'
import {
  nativeCommand,
  nativeLog,
  finishNativeRun,
  parseUnityTests
} from '../src/main/services/gameNativeReport'
import { gameNative, gameNativeJob, stopNativeJobs } from '../src/main/services/gameNativeService'

const fixture = vi.hoisted(() => ({
  directory: '',
  approve: vi.fn(),
  pick: vi.fn(),
  spawn: vi.fn(),
  terminate: vi.fn(),
  reveal: vi.fn()
}))
vi.mock('electron', () => ({
  app: { getPath: () => fixture.directory },
  dialog: { showOpenDialog: fixture.pick, showMessageBox: fixture.approve },
  shell: { showItemInFolder: fixture.reveal }
}))
vi.mock('node:child_process', () => ({ spawn: fixture.spawn }))
vi.mock('../src/main/agent/externalTransportProcess', () => ({ terminate: fixture.terminate }))

let root: string
let dir: string
let editor: string
let proc: EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough }
const write = (path: string, body: string) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body, { mode: 0o700 })
}
const unity = () => ({ workspace: root, path: 'My Game', engine: 'unity' as const })
const projectFile = (path: string, text = '') => write(join(dir, path), text)
const report = (action: GameNativeAction, code = 0): GameNativeRun => ({
  id: 'example',
  status: 'running',
  locations: [],
  log: '',
  startedAt: Date.now(),
  action,
  code,
  reportDir: fixture.directory
})
beforeEach(() => {
  vi.resetAllMocks()
  fixture.directory = realpathSync.native(mkdtempSync(join(tmpdir(), 'native-engine-')))
  root = join(fixture.directory, 'root')
  dir = join(root, 'My Game')
  projectFile('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 2022.3.1f1\n')
  projectFile('Assets/Logic/Battle.cs')
  editor = join(fixture.directory, process.platform === 'win32' ? 'Unity.exe' : 'Unity')
  write(editor, 'stub')
  vi.stubEnv('UNITY_EDITOR', editor)
  proc = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough()
  })
  fixture.spawn.mockReturnValue(proc)
  fixture.approve.mockResolvedValue({ response: 1 })
})
afterEach(() => {
  stopNativeJobs()
  vi.unstubAllEnvs()
  rmSync(fixture.directory, { recursive: true, force: true })
})

it('inspects a real marker without running the editor, and enforces native confirmation', async () => {
  expect(await gameNative({ ...unity(), operation: 'inspect' })).toMatchObject({
    version: '2022.3.1f1',
    editor
  })
  expect(fixture.approve).not.toHaveBeenCalled()
  fixture.approve.mockResolvedValueOnce({ response: 0 })
  const result = await gameNative({ ...unity(), operation: 'run', action: 'compile' })
  expect(result.run).toBeUndefined()
  expect(fixture.approve).toHaveBeenCalledWith(
    expect.objectContaining({ detail: expect.stringContaining(dir), defaultId: 0, cancelId: 0 })
  )
  expect(fixture.spawn).not.toHaveBeenCalled()
})

it.each(['../outside', 'My Game/../My Game', 'My Game\\..', '/tmp', 'C:/Temp', 'My Game/.'])(
  'rejects out-of-scope folder %s',
  async (path) => {
    await expect(
      gameNative({ ...unity(), path, operation: 'run', action: 'compile' })
    ).rejects.toThrow('NATIVE_PROJECT')
    expect(fixture.spawn).not.toHaveBeenCalled()
  }
)

it('rejects mismatched actions, editor scripts and editors shipped inside the workspace', async () => {
  await expect(gameNative({ ...unity(), operation: 'run', action: 'validate' })).rejects.toThrow(
    'NATIVE_ACTION'
  )
  const project = await nativeProject(unity())
  write(join(dir, 'Unity.exe'), 'bad')
  write(editor + '.cmd', 'bad')
  expect(await nativeEditor(project, join(dir, 'Unity.exe'))).toBeUndefined()
  expect(await nativeEditor(project, editor + '.cmd')).toBeUndefined()
  expect(fixture.spawn).not.toHaveBeenCalled()
})

it('rechecks the project after confirmation and rejects a version changed during the dialog', async () => {
  fixture.approve.mockImplementationOnce(async () => {
    projectFile('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 2022.3.2f1\n')
    return { response: 1 }
  })
  await expect(gameNative({ ...unity(), operation: 'run', action: 'compile' })).rejects.toThrow(
    'NATIVE_PROJECT'
  )
  expect(fixture.spawn).not.toHaveBeenCalled()
})

it('rejects a nested folder alias', async ({ skip }) => {
  try {
    symlinkSync(dir, join(root, 'redirect'), 'junction')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return skip()
    throw error
  }
  await expect(nativeProject({ ...unity(), path: 'redirect' })).rejects.toThrow('NATIVE_PROJECT')
})

// The report path exists as soon as writeFile opens it, before the job publishes its result.
function waitForReport(id: string, reportDir: string) {
  return vi.waitFor(async () => {
    const result = await gameNativeJob({ id, operation: 'status' })
    expect(result.status).not.toBe('running')
    expect(existsSync(join(reportDir, 'report.json'))).toBe(true)
    return result
  })
}

it('emits line targets for compiler errors and reattaches to the latest job', async () => {
  vi.stubEnv('NATIVE_TEST_API_KEY', 'dummy')
  vi.stubEnv('ELECTRON_RUN_AS_NODE', '1')
  const { run } = await gameNative({ ...unity(), operation: 'run', action: 'compile' })
  expect(run?.status).toBe('running')
  const [file, args, opts] = fixture.spawn.mock.calls[0]
  expect(file).toBe(editor)
  expect(args).toEqual(expect.arrayContaining(['-quit', '-projectPath', dir]))
  expect([opts.shell, opts.windowsHide, opts.cwd]).toEqual([false, true, dir])
  expect(opts.env.NATIVE_TEST_API_KEY).toBeUndefined()
  expect(opts.env.ELECTRON_RUN_AS_NODE).toBeUndefined()
  const id = run!.id
  expect((await gameNative({ ...unity(), operation: 'inspect' })).run?.id).toBe(id)
  await expect(gameNative({ ...unity(), operation: 'run', action: 'compile' })).rejects.toThrow(
    'NATIVE_BUSY'
  )
  const log = join(run!.reportDir, 'Editor.log')
  write(
    log,
    'Assets/Logic/Battle.cs(27,3): error CS0103: unknown name\n../outside.cs(3,1): error CS0420\n'
  )
  expect((await gameNativeJob({ id, operation: 'status' })).log).toContain('error CS0103')
  proc.emit('close', 0)
  const result = await waitForReport(id, run!.reportDir)
  expect(result.status).toBe('failed')
  expect(result.locations).toEqual([{ path: 'My Game/Assets/Logic/Battle.cs', line: 27 }])
  await gameNativeJob({ id, operation: 'reveal' })
  expect(fixture.reveal).toHaveBeenCalledWith(run?.reportDir)
  expect(readFileSync(join(dir, 'Assets/Logic/Battle.cs'), 'utf8')).toBe('')
})

it('stops only the requested process and waits for actual exit', async () => {
  const { run } = await gameNative({ ...unity(), operation: 'run', action: 'compile' })
  const id = run!.id
  await expect(gameNativeJob({ id: 'unknown', operation: 'cancel' })).rejects.toThrow('NATIVE_JOB')
  await gameNativeJob({ id, operation: 'cancel' })
  expect(fixture.terminate).toHaveBeenCalledWith(proc)
  proc.emit('close', null)
  expect((await waitForReport(id, run!.reportDir)).status).toBe('cancelled')
})

it('does not report a silent compilation as successful or lose earlier compiler diagnostics', async () => {
  const project = await nativeProject(unity())
  const missing = report('compile')
  await finishNativeRun(project, missing)
  expect(missing.status).toBe('unverified')
  const diagnostic = report('compile')
  diagnostic.log = nativeLog(
    'Assets/Logic/Battle.cs(5,2): error CS0103: missing\n' + 'noise\n'.repeat(18_000)
  )
  await finishNativeRun(project, diagnostic)
  expect(diagnostic.status).toBe('failed')
  expect(diagnostic.locations[0]).toEqual({ path: 'My Game/Assets/Logic/Battle.cs', line: 5 })
})

it('preserves existing reports and flags a failed report save separately from the compiler result', async () => {
  const { run } = await gameNative({ ...unity(), operation: 'run', action: 'compile' })
  const { id, reportDir } = run!
  write(join(reportDir, 'Editor.log'), 'Exiting batchmode successfully now!')
  const file = join(reportDir, 'report.json')
  write(file, 'existing')
  proc.emit('close', 0)
  await vi.waitFor(async () => {
    expect(await gameNativeJob({ id, operation: 'status' })).toMatchObject({
      status: 'passed',
      reportUnsaved: true
    })
  })
  expect(readFileSync(file, 'utf8')).toBe('existing')
})

it.each(['editMode', 'playMode'] as const)(
  'waits for the %s runner and verifies NUnit evidence',
  async (action) => {
    const project = await nativeProject(unity())
    const job = report(action)
    const args = nativeCommand(project, action, job.reportDir)
    expect(args).toEqual(
      expect.arrayContaining([
        '-runTests',
        '-testPlatform',
        action === 'editMode' ? 'EditMode' : 'PlayMode',
        '-testResults'
      ])
    )
    expect(args).not.toContain('-quit')
    await finishNativeRun(project, job)
    expect(job.status).toBe('unverified')
    write(
      join(job.reportDir, 'tests.xml'),
      '<?xml version="1.0"?><test-run result="Passed" total="2" passed="2" failed="0" skipped="0"></test-run>'
    )
    const next = report(action)
    await finishNativeRun(project, next)
    expect(next.status).toBe('passed')
    expect(next.tests?.passed).toBe(2)
  }
)

it('rejects empty, inconsistent or failed test reports even when Unity exits zero', async () => {
  const project = await nativeProject(unity())
  const job = report('playMode')
  const xml = join(job.reportDir, 'tests.xml')
  expect(
    parseUnityTests('<test-run total="1" passed="2" failed="0" skipped="0"></test-run>')
  ).toBeUndefined()
  write(xml, '<test-run result="Passed" total="0" passed="0" failed="0" skipped="0"></test-run>')
  await finishNativeRun(project, job)
  expect(job.status).toBe('unverified')
  const fail = report('playMode')
  write(
    xml,
    '<test-run total="1" passed="0" failed="1" skipped="0" result="Failed"><test-case fullname="Tower.Fire" result="Failed"><stack-trace><![CDATA[Fire() (at Assets/Logic/Battle.cs:9)]]></stack-trace></test-case></test-run>'
  )
  await finishNativeRun(project, fail)
  expect(fail.status).toBe('failed')
  expect(fail.tests?.failures).toEqual(['Tower.Fire'])
  expect(fail.locations).toEqual([{ path: 'My Game/Assets/Logic/Battle.cs', line: 9 }])
})

it('keeps Unity cancellable while a valid report is available during editor shutdown', async () => {
  const { run } = await gameNative({ ...unity(), operation: 'run', action: 'playMode' })
  const { id, reportDir } = run!
  write(
    join(reportDir, 'tests.xml'),
    '<test-run result="Passed" total="1" passed="1" failed="0" skipped="0"></test-run>'
  )
  expect(await gameNativeJob({ id, operation: 'status' })).toMatchObject({
    status: 'running',
    tests: { passed: 1 }
  })
  await gameNativeJob({ id, operation: 'cancel' })
  proc.emit('close', null)
  expect(await waitForReport(id, reportDir)).toMatchObject({
    status: 'cancelled',
    tests: { passed: 1 }
  })
})

it('exports Godot only with a declared preset and never to its configured destination', async () => {
  projectFile('project.godot', 'config_version=5\nconfig/features=PackedStringArray("4.3")')
  projectFile(
    'export_presets.cfg',
    '[preset.0]\nname="Web Release"\nexport_path="../../outside.html"\n[preset.0.options]\nname="Bogus"'
  )
  const project = await nativeProject({ ...unity(), engine: 'godot' })
  const job = report('exportDebug')
  expect(nativeCommand(project, 'import', job.reportDir)).toContain('--import')
  expect(() => nativeCommand(project, 'exportDebug', job.reportDir, 'Bogus')).toThrow(
    'NATIVE_PRESET'
  )
  const args = nativeCommand(project, 'exportDebug', job.reportDir, 'Web Release')
  expect(args.at(-1)).toBe(join(job.reportDir, 'output/game.html'))
  await finishNativeRun(project, job, 'Web Release')
  expect(job.status).toBe('unverified')
  write(args.at(-1)!, 'game')
  const ok = report('exportDebug')
  await finishNativeRun(project, ok, 'Web Release')
  expect(ok.status).toBe('passed')
})

it('checks Cocos exit code 36 and the new Web artifact', async () => {
  // Keep Cocos's assets separate from Unity's Assets on case-insensitive volumes.
  const path = 'Cocos Game'
  write(join(root, path, 'package.json'), '{"creator":{"version":"3.8.5"}}')
  write(join(root, path, 'assets/world.scene'), '')
  const project = await nativeProject({ workspace: root, path, engine: 'cocos' })
  const job = report('buildWeb', 36)
  expect(nativeCommand(project, 'buildWeb', job.reportDir).at(-1)).toContain(
    'platform=web-desktop;buildPath='
  )
  write(join(job.reportDir, 'output/web-desktop/index.html'), 'game')
  await finishNativeRun(project, job)
  expect(job.status).toBe('passed')
  const bad = report('buildWeb', 34)
  await finishNativeRun(project, bad)
  expect(bad.status).toBe('failed')
})

it('uses a single explicit .uproject as Unreal validation target', async () => {
  projectFile('Example.uproject', '{"EngineAssociation":"5.4"}')
  const target = { ...unity(), engine: 'unreal' as const }
  const project = await nativeProject(target)
  expect(nativeCommand(project, 'validate', root)).toEqual(
    expect.arrayContaining([join(dir, 'Example.uproject'), '-run=DataValidation'])
  )
  projectFile('Other.uproject', '{}')
  await expect(nativeProject(target)).rejects.toThrow('NATIVE_PROJECT')
})
