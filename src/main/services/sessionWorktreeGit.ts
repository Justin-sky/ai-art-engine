import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { copyFile, lstat, realpath, rm, stat, utimes } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { defErrSimple, fail } from '@shared/errors/appError'
import { ensureGitBin } from './gitExecutable'

export const invalidWorkspace = defErrSimple(
  'worktree.invalid',
  '工作区路径或 Git 工作树已更改。请检查原工程和会话目录。',
  'The workspace or its Git worktree changed. Check the original project and session directory.'
)
export const outdated = defErrSimple(
  'worktree.outdated',
  '预览后文件或分支已变化，请刷新预览再合并。',
  'Files or branches changed since the preview. Refresh before merging.'
)
const unavailable = defErrSimple(
  'worktree.noGit',
  '无法访问 Git 仓库，请检查 Git 安装及仓库状态。',
  'Cannot access this Git repository. Check the Git installation and repository state.'
)
const unmerged = defErrSimple(
  'worktree.unmerged',
  'Git 暂存区有未解决的冲突，请先处理。',
  'Resolve the existing Git index conflicts first.'
)
const unsafeChange = defErrSimple(
  'worktree.unsupported',
  '检测到工程目录外的改动、链接或子模块变更，已停止自动合并。',
  'Changes outside the project, links or submodules prevent an automatic merge.'
)

export function digest(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

export async function exists(path: string) {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

// Never inherit another checkout's Git environment, run project hooks, or touch the real index.
export async function git(
  cwd: string,
  args: string[],
  options: { index?: string; input?: Buffer; allow?: number[] } = {}
): Promise<{ code: number; bytes: Buffer; text: string }> {
  const bin = await ensureGitBin()
  if (!bin) throw fail(unavailable)
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (
      /^GIT_/i.test(key) &&
      !/^GIT_(CONFIG_GLOBAL|CONFIG_NOSYSTEM|CEILING_DIRECTORIES)$/i.test(key)
    )
      delete env[key]
  }
  const flags = [
    '--literal-pathspecs',
    '-c',
    'core.longpaths=true',
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'core.fsmonitor=false',
    '-c',
    'core.quotePath=false',
    '-c',
    'user.name=AI Art Engine',
    '-c',
    'user.email=worktree@localhost',
    '-c',
    'commit.gpgSign=false'
  ]
  return new Promise((fulfill, reject) => {
    const child = execFile(
      bin,
      [...flags, ...args],
      {
        cwd,
        env: {
          ...env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_OPTIONAL_LOCKS: '0',
          GIT_NO_LAZY_FETCH: '1',
          GIT_NO_REPLACE_OBJECTS: '1',
          ...(options.index ? { GIT_INDEX_FILE: options.index } : {})
        },
        windowsHide: true,
        timeout: 120_000,
        maxBuffer: 64 * 1024 * 1024,
        encoding: 'buffer'
      },
      (error, stdout, stderr) => {
        const code = error ? Number(error.code) : 0
        if (error && !options.allow?.includes(code)) {
          reject(new Error((stderr.toString().trim() || error.message).slice(0, 800)))
          return
        }
        fulfill({ code, bytes: stdout, text: stdout.toString().replace(/\r?\n$/, '') })
      }
    )
    child.stdin?.on('error', (error) => {
      if ((error as NodeJS.ErrnoException).code !== 'EPIPE') reject(error)
    })
    child.stdin?.end(options.input)
  })
}

export async function repoFor(source: string) {
  // A broken repository must not silently become an unisolated checkout.
  let dir = source
  while (!(await exists(join(dir, '.git')))) {
    const parent = dirname(dir)
    if (parent === dir) return
    dir = parent
  }
  const { text } = await git(source, [
    'rev-parse',
    '--show-toplevel',
    '--path-format=absolute',
    '--git-common-dir'
  ])
  const [root, common] = text.split(/\r?\n/)
  if (!root || !common || relative(dir, await realpath(root))) throw fail(invalidWorkspace)
  return { root: dir, common: await realpath(common) }
}

/** Copying the index preserves forced additions and tracked files even after .gitignore changes.
 * git add/write-tree run only against a throwaway index. No stash, checkout or commit on source. */
export async function snapshot(root: string, scratch: string, selected = root) {
  const index = join(scratch, `i-${randomUUID().slice(0, 12)}`)
  const [head, branch, path] = await Promise.all([
    git(root, ['rev-parse', '--verify', '-q', 'HEAD'], { allow: [1] }),
    git(root, ['symbolic-ref', '-q', 'HEAD'], { allow: [1] }),
    git(root, ['rev-parse', '--path-format=absolute', '--git-path', 'index'])
  ])
  try {
    if (await exists(path.text)) {
      // Git rechecks same-size edits whose timestamp is at least as new as the index.
      // A fresh copy can hide those edits. Round down so we never move that cutoff forward.
      const { mtimeMs } = await stat(path.text)
      const cutoff = Math.max(1, Math.floor(mtimeMs) / 1000)
      await copyFile(path.text, index)
      await utimes(index, cutoff, cutoff)
    }
    if ((await git(root, ['ls-files', '--unmerged', '-z'], { index })).text) throw fail(unmerged)
    // When a subproject was selected, do not import untracked files from its siblings.
    await git(root, ['add', '--all', '--', relative(root, selected) || '.'], { index })
    const tree = (await git(root, ['write-tree'], { index })).text
    return { tree, head: head.text, branch: branch.text }
  } finally {
    await rm(index, { force: true })
    await rm(index + '.lock', { force: true })
  }
}

/** Plumbing commits for a true three-way merge, never advancing a user branch. */
export async function commitTree(root: string, tree: string, parent: string) {
  const args = [
    'commit-tree',
    tree,
    ...(parent ? ['-p', parent] : []),
    '-m',
    'Session workspace snapshot'
  ]
  return (await git(root, args)).text
}

export const baseRef = 'refs/worktree/aiart-session-base'

function projectPath(path: string, prefix: string) {
  if (
    !path.startsWith(prefix) ||
    path.includes('\\') ||
    path.includes('\uFFFD') ||
    path
      .split('/')
      .some((part) => !part || part === '..' || part === '.' || part.toLowerCase() === '.git')
  )
    throw fail(unsafeChange)
  return path.slice(prefix.length)
}

async function changedFiles(root: string, from: string, to: string, prefix: string) {
  const { text } = await git(root, [
    'diff',
    '--raw',
    '-z',
    '--no-renames',
    '--no-ext-diff',
    '--no-textconv',
    from,
    to,
    '--'
  ])
  const entries = text.split('\0')
  const files: string[] = []
  for (let i = 0; i < entries.length - 1; i += 2) {
    if (!/^:(?:000000|100644|100755) (?:000000|100644|100755) /.test(entries[i]!))
      throw fail(unsafeChange)
    files.push(projectPath(entries[i + 1]!, prefix))
  }
  return files
}

export interface Checkout {
  source: string
  root: string
  tree: string
  scratch: string
}

export async function planMerge({ source, root, tree, scratch }: Checkout) {
  const subdir = relative(root, source)
  const prefix = subdir ? subdir.split(sep).join('/') + '/' : ''
  const [base, local, session] = await Promise.all([
    git(tree, ['rev-parse', '--verify', baseRef]),
    snapshot(root, scratch, source),
    snapshot(tree, scratch)
  ])
  const files = await changedFiles(root, base.text, session.tree, prefix)
  const revision = digest(resolve(tree), base.text, JSON.stringify(local), JSON.stringify(session))
  const empty = {
    files,
    revision,
    conflicts: [] as string[],
    patch: Buffer.alloc(0),
    base: base.text,
    next: base.text
  }
  if (!files.length) return empty
  const [ours, theirs] = await Promise.all([
    commitTree(root, local.tree, base.text),
    commitTree(root, session.tree, base.text)
  ])
  const merged = await git(
    root,
    ['merge-tree', '--write-tree', '--name-only', '-z', '--no-messages', ours, theirs],
    { allow: [1] }
  )
  const [result, ...paths] = merged.text.split('\0')
  if (!result || !/^[0-9a-f]{40,64}$/.test(result)) throw fail(invalidWorkspace)
  if (merged.code) {
    const conflicts = paths.filter(Boolean).map((path) => projectPath(path, prefix))
    return { ...empty, conflicts: conflicts.length ? conflicts : files }
  }
  // Renames in the original checkout could move a session edit outside a selected subfolder.
  await changedFiles(root, local.tree, result, prefix)
  const { bytes: patch } = await git(root, [
    'diff',
    '--binary',
    '--full-index',
    '--no-renames',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    local.tree,
    result,
    '--'
  ])
  if (patch.length) {
    const check = await git(root, ['apply', '--check', '--whitespace=nowarn', '-'], {
      input: patch,
      allow: [1]
    })
    if (check.code) return { ...empty, conflicts: files }
  }
  return { ...empty, patch, next: theirs }
}

export async function applyMerge(checkout: Checkout, plan: Awaited<ReturnType<typeof planMerge>>) {
  if (plan.patch.length) {
    // Plain git apply checks the complete patch before writing. Never use --reject or --index.
    await git(checkout.root, ['apply', '--whitespace=nowarn', '-'], { input: plan.patch })
  }
  // Keep the session's independent base. Changes made by others won't become its next diff.
  await git(checkout.tree, ['update-ref', baseRef, plan.next, plan.base])
}
