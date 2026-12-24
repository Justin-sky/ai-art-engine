import { app, dialog, shell, type MessageBoxOptions, type OpenDialogOptions } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  gameNativeActions,
  type GameNativeAction,
  type GameNativeRequest,
  type GameNativeRun,
  type GameNativeJobRequest,
  type GameNativeStatus
} from '@shared/gameNative'
import { resolveAppErrorLocale } from '@shared/errors/appError'
import { nativeEditorPrompt } from '../errors/messages'
import { terminate } from '../agent/externalTransportProcess'
import { getMainWindowRef } from '../mainWindowRef'
import {
  detectNativeEditor,
  nativeEditor,
  nativeEnvironment,
  nativeProject,
  type NativeProject
} from './gameNativeProject'
import {
  finishNativeRun,
  nativeCommand,
  nativeLog,
  parseUnityTests,
  readNativeFile
} from './gameNativeReport'

interface Job {
  run: GameNativeRun
  child?: ChildProcessWithoutNullStreams
  output: string
  cancelled: boolean
}
const jobs = new Map<string, Job>()
const editors = new Map<string, string>()
const preparing = new Set<string>()

function folderKey(project: NativeProject) {
  return process.platform === 'win32' ? project.dir.toLowerCase() : project.dir
}

async function pickEditor(project: NativeProject): Promise<string | undefined> {
  const win = getMainWindowRef()
  const options: OpenDialogOptions = {
    title: nativeEditorPrompt[resolveAppErrorLocale()].choose,
    properties: ['openFile'],
    filters:
      process.platform === 'win32' ? [{ name: project.engine, extensions: ['exe'] }] : undefined
  }
  const selection = await (win
    ? dialog.showOpenDialog(win, options)
    : dialog.showOpenDialog(options))
  if (selection.canceled || !selection.filePaths.length) return
  const path = await nativeEditor(project, selection.filePaths[0])
  if (!path) throw Error('NATIVE_EDITOR')
  return path
}

async function approve(project: NativeProject, editor: string, action: GameNativeAction) {
  const labels = nativeEditorPrompt[resolveAppErrorLocale()]
  const win = getMainWindowRef()
  const options: MessageBoxOptions = {
    type: 'warning',
    title: labels.title,
    message: labels.message,
    detail: [project.engine + ' / ' + action, project.entry, editor].join('\n'),
    buttons: [labels.cancel, labels.allow],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  }
  const choice = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))
  return choice.response === 1
}

async function captureLog(job: Job) {
  const editor = ['editMode', 'playMode', 'compile'].includes(job.run.action)
    ? await readNativeFile(job.run.reportDir, 'Editor.log', !job.child).catch(() => '')
    : ''
  return nativeLog(job.output + (editor ? '\n' + editor : ''))
}

function launch(
  project: NativeProject,
  editor: string,
  args: string[],
  run: GameNativeRun,
  preset?: string
): Job {
  const child = spawn(editor, args, {
    cwd: project.dir,
    shell: false,
    windowsHide: true,
    detached: process.platform !== 'win32',
    env: nativeEnvironment(project)
  })
  const job: Job = { run, child, output: '', cancelled: false }
  child.stdin.on('error', () => {})
  child.stdin.end()
  function append(data: string) {
    job.output = (job.output + data).slice(-65536)
  }
  child.stdout.setEncoding('utf8').on('data', append)
  child.stderr.setEncoding('utf8').on('data', append)
  child.once('error', (err) => append(err.message))
  child.once('close', async (code) => {
    job.child = undefined
    const result = { ...run, code: code ?? undefined, finishedAt: Date.now() }
    try {
      result.log = await captureLog(job)
      await finishNativeRun(project, result, preset)
    } catch (error) {
      result.status = 'failed'
      result.reason = 'editorError'
      result.log = nativeLog(result.log + '\n' + String(error))
    }
    if (job.cancelled) {
      result.status = 'cancelled'
      result.reason = undefined
    }
    job.output = ''
    const record = {
      ...result,
      engine: project.engine,
      project: project.dir,
      version: project.version,
      editor,
      preset: run.action === 'exportDebug' ? preset : undefined
    }
    try {
      await writeFile(join(run.reportDir, 'report.json'), JSON.stringify(record, null, 2), {
        flag: 'wx'
      })
    } catch {
      result.reportUnsaved = true
    }
    job.run = result
  })
  return job
}

/** Only the trusted host can select an editor. No arbitrary command, executable or output path in IPC. */
export async function gameNative(input: GameNativeRequest): Promise<GameNativeStatus> {
  const project = await nativeProject(input).catch((error: Error) => {
    throw Error(error.message === 'NATIVE_VERSION' ? 'NATIVE_VERSION' : 'NATIVE_PROJECT')
  })
  const key = folderKey(project)
  const selected = editors.get(key)
  let editor = selected ? await nativeEditor(project, selected).catch(() => undefined) : undefined
  if (input.operation === 'choose') {
    const picked = await pickEditor(project)
    if (picked) {
      editors.set(key, picked)
      editor = picked
    }
  }
  editor ??= await detectNativeEditor(project)
  const response = (): GameNativeStatus => ({
    editor,
    version: project.version,
    presets: [...project.presets.keys()],
    run: jobs.get(key)?.run
  })
  if (input.operation === 'choose' || input.operation === 'inspect') return response()
  if (
    input.operation !== 'run' ||
    !(gameNativeActions[project.engine] as readonly GameNativeAction[]).includes(input.action)
  )
    throw Error('NATIVE_ACTION')
  if (!editor) throw Error('NATIVE_EDITOR')
  if (preparing.has(key) || jobs.get(key)?.run.status === 'running') throw Error('NATIVE_BUSY')
  if (input.action === 'exportDebug' && !project.presets.has(input.preset || ''))
    throw Error('NATIVE_PRESET')
  preparing.add(key)
  try {
    if (!(await approve(project, editor, input.action))) return response()
    const current = await nativeProject(input)
    if (
      current.entry !== project.entry ||
      current.version !== project.version ||
      (await nativeEditor(current, editor)) !== editor
    )
      throw Error('NATIVE_PROJECT')
    const base = join(app.getPath('userData'), 'GameBuilds')
    await mkdir(base, { recursive: true })
    const reportDir = await mkdtemp(join(await realpath(base), project.engine + '-'))
    const args = nativeCommand(current, input.action, reportDir, input.preset)
    if (input.action === 'buildWeb' || input.action === 'exportDebug')
      await mkdir(join(reportDir, 'output'))
    const run: GameNativeRun = {
      id: randomUUID(),
      action: input.action,
      status: 'running',
      startedAt: Date.now(),
      log: '',
      locations: [],
      reportDir
    }
    const job = launch(current, editor, args, run, input.preset)
    jobs.set(key, job)
    // Bounded in-memory index. Run reports on disk stay inspectable after restart.
    if (jobs.size > 32) {
      for (const [dir, prior] of jobs)
        if (prior.run.status !== 'running') {
          jobs.delete(dir)
          break
        }
    }
    return response()
  } finally {
    preparing.delete(key)
  }
}

function cancel(job: Job) {
  if (!job.child || job.cancelled) return
  job.cancelled = true
  terminate(job.child)
}

export async function gameNativeJob(input: GameNativeJobRequest): Promise<GameNativeRun> {
  const job = [...jobs.values()].find((j) => j.run.id === input?.id)
  if (!job) throw Error('NATIVE_JOB')
  if (input.operation === 'cancel') cancel(job)
  else if (input.operation === 'reveal') shell.showItemInFolder(job.run.reportDir)
  else if (input.operation !== 'status') throw Error('NATIVE_ACTION')
  if (job.child) {
    const log = await captureLog(job)
    // NUnit may finish well before Unity releases the project. Surface its evidence
    // while keeping the job cancellable and the project locked until process exit.
    if (job.child && !job.run.tests && ['editMode', 'playMode'].includes(job.run.action)) {
      const xml = await readNativeFile(job.run.reportDir, 'tests.xml').catch(() => '')
      if (job.child && xml) job.run.tests = parseUnityTests(xml)
    }
    if (job.child) return { ...job.run, log }
  }
  return job.run
}

export function stopNativeJobs() {
  for (const job of jobs.values()) cancel(job)
}
