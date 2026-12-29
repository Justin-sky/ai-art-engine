import { app } from 'electron'
import { realpathSync } from 'node:fs'
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rmdir,
  unlink,
  writeFile
} from 'node:fs/promises'
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { defErrSimple, fail } from '@shared/errors/appError'
import type { SessionWorktreeInput, SessionWorktreeState } from '@shared/sessionWorktree'
import {
  applyMerge,
  baseRef,
  commitTree,
  digest,
  exists,
  git,
  invalidWorkspace,
  outdated,
  planMerge,
  repoFor,
  snapshot,
  type Checkout
} from './sessionWorktreeGit'

const busy = defErrSimple(
  'worktree.busy',
  '会话还在运行，请等待完成后再合并。',
  'Wait for the session to finish before merging.'
)
const localBusy = defErrSimple(
  'worktree.localBusy',
  '另一个会话正在写入此非 Git 目录，请等待它完成后重试。',
  'Another session is writing to this non-Git directory. Retry when it finishes.'
)
const branchChanged = defErrSimple(
  'worktree.branchChanged',
  '原目录已切换分支，请切回创建会话时的分支后再合并。',
  'Switch the original checkout back to the starting branch before merging.'
)

type Identity = Pick<SessionWorktreeInput, 'sessionId' | 'workspace'>
type BeginInput = Identity & { writable: boolean }
type Owner = { source: string; common: string; branch: string }

function key(path: string) {
  return process.platform === 'win32' ? path.toLowerCase() : path
}

function inside(parent: string, path: string) {
  const part = relative(parent, path)
  return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep)
}

async function directory(path: string) {
  if (!isAbsolute(path) || /^[\\/]{2}/.test(path) || /[\0\r\n]/.test(path))
    throw fail(invalidWorkspace)
  const root = await realpath(path)
  if (
    parse(root).root === root ||
    root.split(sep).some((part) => part.toLowerCase() === '.git') ||
    !(await lstat(root)).isDirectory()
  )
    throw fail(invalidWorkspace)
  return root
}

function sessionKey(sessionId: string) {
  if (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 512)
    throw fail(invalidWorkspace)
  // Git for Windows also limits the length of its worktree administrative paths.
  return digest(sessionId.trim()).slice(0, 16)
}

function state(
  source: string,
  status: SessionWorktreeState['status'],
  workspace = source
): SessionWorktreeState {
  return { source, workspace, status, files: [], conflicts: [] }
}

async function createCheckout(checkout: Checkout, common: string) {
  const { root, tree, scratch, source } = checkout
  await mkdir(scratch, { recursive: true })
  if (relative(scratch, await directory(scratch))) throw fail(invalidWorkspace)
  const start = await snapshot(root, scratch, source)
  const clean = start.head && (await git(root, ['rev-parse', 'HEAD^{tree}'])).text === start.tree
  const base = clean ? start.head : await commitTree(root, start.tree, start.head)
  await git(root, ['worktree', 'add', '--quiet', '--detach', tree, base])
  await git(tree, ['update-ref', baseRef, base])
  const owner: Owner = { source, common, branch: start.branch }
  await writeFile(join(scratch, 'owner.json'), JSON.stringify(owner), { flag: 'wx', mode: 0o600 })
  return owner
}

async function verifyCheckout(checkout: Checkout, common: string) {
  const { tree, scratch, source } = checkout
  if (relative(scratch, await directory(scratch)) || relative(tree, await directory(tree)))
    throw fail(invalidWorkspace)
  const owner: Owner = JSON.parse(await readFile(join(scratch, 'owner.json'), 'utf8'))
  const [linked, admin] = await Promise.all([
    repoFor(tree),
    git(tree, ['rev-parse', '--absolute-git-dir'])
  ])
  if (
    !linked ||
    relative(tree, linked.root) ||
    relative(common, linked.common) ||
    relative(common, owner.common) ||
    relative(source, owner.source) ||
    !(await lstat(join(tree, '.git'))).isFile() ||
    !inside(join(common, 'worktrees'), await realpath(admin.text)) ||
    relative(join(tree, '.git'), (await readFile(join(admin.text, 'gitdir'), 'utf8')).trimEnd())
  )
    throw fail(invalidWorkspace)
  return owner
}

/** Repository operations are serialized, but the model runs in each checkout independently. */
export function createSessionWorktreeService(storageDir: string) {
  const storage = resolve(storageDir)
  const queues = new Map<string, Promise<void>>()
  const running = new Set<string>()
  const localWriters = new Set<string>()

  async function exclusive<T>(name: string, task: () => Promise<T>) {
    const previous = queues.get(name)
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    queues.set(name, gate)
    await previous
    try {
      return await task()
    } finally {
      release()
      if (queues.get(name) === gate) queues.delete(name)
    }
  }

  async function locate(input: Identity) {
    const source = await directory(input.workspace)
    const scratch = join(storage, sessionKey(input.sessionId), digest(key(source)).slice(0, 16))
    if (inside(storage, source)) throw fail(invalidWorkspace)
    const repo = await repoFor(source)
    if (!repo && (await exists(join(scratch, 'owner.json')))) throw fail(invalidWorkspace)
    if (repo && inside(repo.root, storage)) throw fail(invalidWorkspace)
    const root = repo?.root ?? source
    const tree = join(scratch, 'tree')
    return { source, scratch, tree, root, common: repo?.common }
  }

  async function perform(
    input: SessionWorktreeInput,
    checkout: Awaited<ReturnType<typeof locate>>,
    isBusy?: (id: string) => boolean
  ): Promise<SessionWorktreeState> {
    const { source, root, scratch, common, tree } = checkout
    if (!common) {
      if (input.action === 'merge') throw fail(invalidWorkspace)
      return state(source, 'local')
    }
    const existing = await exists(join(scratch, 'owner.json'))
    if (!existing && ((await exists(tree)) || input.action === 'merge'))
      throw fail(invalidWorkspace)
    if (!existing && input.action !== 'prepare') return state(source, 'ready')
    const owner = existing
      ? await verifyCheckout(checkout, common)
      : await createCheckout(checkout, common)
    const workspace = join(tree, relative(root, source))
    if (!existing && !(await exists(workspace))) await mkdir(workspace, { recursive: true })
    if (relative(workspace, await directory(workspace))) throw fail(invalidWorkspace)
    const result = state(source, 'isolated', workspace)
    if (input.action === 'prepare' || input.action === 'status') return result
    const checkBusy = () => {
      if (input.action === 'merge' && (running.has(scratch) || isBusy?.(input.sessionId)))
        throw fail(busy)
    }
    checkBusy()
    const branch = await git(root, ['symbolic-ref', '-q', 'HEAD'], { allow: [1] })
    if (branch.text !== owner.branch) throw fail(branchChanged)
    const plan = await planMerge(checkout)
    const { files, conflicts, revision } = plan
    if (input.action === 'merge' && input.revision !== revision) throw fail(outdated)
    if (conflicts.length) return { ...result, status: 'conflict', files, conflicts, revision }
    if (input.action === 'preview') return { ...result, files, revision }
    checkBusy()
    if (files.length) await applyMerge(checkout, plan)
    return { ...result, status: 'merged' }
  }

  async function run(
    input: SessionWorktreeInput,
    isBusy?: (id: string) => boolean
  ): Promise<SessionWorktreeState> {
    try {
      if (!['status', 'prepare', 'preview', 'merge'].includes(input?.action))
        throw fail(invalidWorkspace)
      const checkout = await locate(input)
      return await exclusive(key(checkout.root), () => perform(input, checkout, isBusy))
    } catch (error) {
      return {
        ...state(typeof input?.workspace === 'string' ? input.workspace : '', 'error'),
        message: error instanceof Error ? error.message : String(error)
      }
    }
  }

  async function begin(input: BeginInput) {
    const checkout = await locate(input)
    const { source, scratch, root, common } = checkout
    return exclusive(key(root), async () => {
      if (running.has(scratch)) throw fail(busy)
      const local = !common && input.writable
      const result = await perform(
        { ...input, action: input.writable ? 'prepare' : 'status' },
        checkout
      )
      if (local && [...localWriters].some((path) => inside(path, source) || inside(source, path)))
        throw fail(localBusy)
      running.add(scratch)
      if (local) localWriters.add(source)
      let released = false
      return {
        workspace: result.workspace,
        source: result.source,
        isolated: result.status === 'isolated',
        release() {
          if (released) return
          released = true
          running.delete(scratch)
          if (local) localWriters.delete(source)
        }
      }
    })
  }

  // Deleting history is never permission to discard pending changes or ignored local files.
  async function cleanup(sessionId: string) {
    const parent = join(storage, sessionKey(sessionId))
    if (!(await exists(parent)) || relative(parent, await directory(parent))) return
    for (const item of await readdir(parent, { withFileTypes: true })) {
      if (!item.isDirectory() || !/^[a-f0-9]{16}$/.test(item.name)) continue
      try {
        const file = join(parent, item.name, 'owner.json')
        const { source }: Owner = JSON.parse(await readFile(file, 'utf8'))
        const checkout = await locate({ sessionId, workspace: source })
        const { root, scratch, tree, common } = checkout
        if (!common || relative(scratch, join(parent, item.name))) continue
        await exclusive(key(root), async () => {
          if (running.has(scratch)) return
          await verifyCheckout(checkout, common)
          const current = await snapshot(tree, scratch)
          if (
            current.branch ||
            current.tree !== (await git(tree, ['rev-parse', baseRef + '^{tree}'])).text
          )
            return
          if (
            (await git(tree, ['diff', '--cached', '--quiet'], { allow: [1] })).code ||
            (await git(tree, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z']))
              .text
          )
            return
          await git(root, ['worktree', 'remove', '--force', tree])
          await unlink(file)
          await rmdir(scratch)
        })
      } catch {
        // A missing project, locked worktree or incomplete metadata must be left for recovery.
      }
    }
  }
  return { run, begin, cleanup }
}

let service: ReturnType<typeof createSessionWorktreeService> | undefined
export function sessionWorktrees() {
  return (service ??= createSessionWorktreeService(
    join(realpathSync.native(app.getPath('userData')), 'session-worktrees')
  ))
}

export function beginSessionWorkspace(input: BeginInput) {
  return sessionWorktrees().begin(input)
}
