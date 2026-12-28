/**
 * Git 变更预览服务（只读）。
 *
 * 用途：AI 对话中展示「这一轮 agent 到底改了工程里的哪些文件、改了什么」。
 *
 * 约束与取舍：
 * - 只跑只读子命令（rev-parse / status / diff），绝不写仓库（不 add / commit / stash）；
 * - 一律 execFile 直调、不经 shell，且路径只接受工程内相对路径并二次 resolve 校验，
 *   外部传入的路径无法越出工程目录；
 * - 找不到 git、不在仓库内、命令失败都作为**正常结果**返回（GitStatusResult.reason），
 *   不抛异常——对话卡只做展示，不该因为预览失败打断会话；
 * - `core.quotepath=false` 关掉路径转义，中文 / 空格路径原样送出；
 * - `GIT_TERMINAL_PROMPT=0` + `GIT_OPTIONAL_LOCKS=0`：预览是旁路行为，
 *   不允许弹凭据输入、也不抢仓库锁（避免干扰用户同时在跑的 git 操作）。
 */
import { execFile } from 'child_process'
import { createHash } from 'crypto'
import { lstat, open, realpath, stat } from 'fs/promises'
import { isAbsolute, parse, relative, resolve, sep } from 'path'
import { promisify } from 'util'
import {
  buildUntrackedDiff,
  isSafeRelativePath,
  mergeGitChangeFiles,
  parseGitNumstat,
  parseGitStatusPorcelain,
  type GitFileDiffInput,
  type GitFileDiffResult,
  type GitNumstat,
  type GitReason,
  type GitStatusEntry,
  type GitStatusResult
} from '@shared/git'
import { projectService } from './projectService'

const execFileAsync = promisify(execFile)
/** 单条 git 命令超时（大仓库 status 可能偏慢，但不应拖住对话） */
const GIT_TIMEOUT_MS = 8_000
const GIT_MAX_BUFFER = 8 * 1024 * 1024
/** 单文件 diff 文本上限（超出截断并提示，避免大文件把 IPC / localStorage 撑爆） */
const DIFF_MAX_CHARS = 240_000
/** 未跟踪文件读取上限（超过按二进制/过大处理） */
const UNTRACKED_MAX_BYTES = 512 * 1024
/** 指纹内联计算的体积上限：超过改用「体积 + mtime」近似（避免读大媒体文件） */
const FINGERPRINT_INLINE_MAX_BYTES = 4 * 1024 * 1024

/** git 可执行文件探测结果缓存（undefined = 尚未探测） */
let gitBinCache: string | null | undefined

function gitArgs(args: string[]): string[] {
  return [
    '--literal-pathspecs',
    '-c',
    'core.quotepath=false',
    '-c',
    'core.fsmonitor=false',
    ...args
  ]
}

async function ensureGitBin(): Promise<string | null> {
  if (gitBinCache !== undefined) return gitBinCache
  const candidates = [
    process.env.GIT_PATH?.trim() ?? '',
    'git',
    ...(process.platform === 'win32'
      ? [
          'git.exe',
          'C:\\Program Files\\Git\\cmd\\git.exe',
          'C:\\Program Files (x86)\\Git\\cmd\\git.exe'
        ]
      : [])
  ].filter(Boolean)
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, ['--version'], { timeout: 4_000, windowsHide: true })
      gitBinCache = bin
      return bin
    } catch {
      // 试下一个候选（未安装 / 路径失效）
    }
  }
  gitBinCache = null
  return null
}

async function runGit(
  args: string[],
  cwd: string
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const bin = await ensureGitBin()
  if (!bin) return { ok: false, stdout: '', stderr: 'git-not-found' }
  try {
    const env = { ...process.env }
    // A parent Git process must not redirect commands to another working tree or index.
    for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE'])
      delete env[key]
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: GIT_MAX_BUFFER,
      windowsHide: true,
      encoding: 'utf8',
      env: {
        ...env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_OPTIONAL_LOCKS: '0',
        GIT_NO_LAZY_FETCH: '1',
        GIT_PAGER: 'cat',
        GIT_EDITOR: 'true'
      }
    })
    return { ok: true, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }
  } catch (err) {
    const failure = err as { stdout?: string; stderr?: string; message?: string }
    return {
      ok: false,
      stdout: String(failure.stdout ?? ''),
      stderr: String(failure.stderr ?? failure.message ?? '')
    }
  }
}

export async function gitWorkspaceRoot(workspace?: string): Promise<string | undefined> {
  try {
    const selected =
      workspace === undefined && projectService.isOpen() ? projectService.getRoot() : workspace
    if (!selected || !isAbsolute(selected) || /^[\\/]{2}/.test(selected)) return
    if (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(selected)) return
    const root = await realpath(selected)
    if (root === parse(root).root || /^[\\/]{2}/.test(root) || !(await stat(root)).isDirectory())
      return
    return root
  } catch {
    return undefined
  }
}

function safeGitPath(path: string): boolean {
  return (
    isSafeRelativePath(path) &&
    !path.includes(':') &&
    !path.split(/[\\/]/).some((part) => !part || part === '.' || part.toLowerCase() === '.git')
  )
}

// Porcelain v1 always reports repository-relative names, even when the pathspec is ".".
function workspaceEntries(stdout: string, prefix: string): GitStatusEntry[] {
  const entries: GitStatusEntry[] = []
  for (const entry of parseGitStatusPorcelain(stdout)) {
    if (!entry.path.startsWith(prefix)) continue
    const path = entry.path.slice(prefix.length)
    if (!safeGitPath(path)) continue
    const oldPath = entry.oldPath?.startsWith(prefix) ? entry.oldPath.slice(prefix.length) : ''
    entries.push({ path, status: entry.status, ...(safeGitPath(oldPath) ? { oldPath } : {}) })
  }
  return entries
}

// Keep missing files eligible for a deletion diff, but reject directories and redirected paths.
async function gitFileTarget(root: string, path: string) {
  const abs = resolve(root, path)
  if (!abs.startsWith(root + sep)) return
  try {
    const info = await lstat(abs)
    if (!info.isFile() || relative(abs, await realpath(abs)) !== '') return
    return { abs, info }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing' as const
    return undefined
  }
}

// Read small files once, with a hard cap, and verify the opened file still matches.
async function workingFile(target: Awaited<ReturnType<typeof gitFileTarget>>, limit: number) {
  if (!target || target === 'missing') return
  const { abs, info } = target
  try {
    if (info.size > limit) return { hash: 'big:' + info.size + ':' + info.mtimeMs }
    const file = await open(abs, 'r')
    try {
      const opened = await file.stat()
      if (
        !opened.isFile() ||
        opened.dev !== info.dev ||
        opened.ino !== info.ino ||
        opened.nlink !== 1
      )
        return
      const buffer = Buffer.alloc(info.size)
      let offset = 0
      while (offset < buffer.length) {
        const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset)
        if (!bytesRead) break
        offset += bytesRead
      }
      return { bytes: buffer.subarray(0, offset) }
    } finally {
      await file.close()
    }
  } catch {
    return undefined
  }
}

/** Transient workflow comparisons must not read links or retain file contents. */
export async function readGitWorkingFile(root: string, path: string, metadataOnly = false) {
  if (!safeGitPath(path)) return
  const target = await gitFileTarget(root, path)
  if (target === 'missing') return target
  if (!target || target.info.nlink !== 1) return
  if (metadataOnly) return 'present' as const
  const file = await workingFile(target, UNTRACKED_MAX_BYTES)
  return file ? (file.bytes ?? ('large' as const)) : undefined
}

/** 未跟踪文件没有 numstat：按行数补一个「全部新增」的统计 */
function untrackedStat(bytes?: Buffer): GitNumstat {
  if (!bytes || bytes.includes(0)) return { additions: 0, deletions: 0, binary: true }
  const lines = bytes.toString('utf8').split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  return { additions: lines.length, deletions: 0, binary: false }
}

/**
 * 采集当前工程的 git 变更（相对 HEAD，含未跟踪文件，遵守 .gitignore）。
 * status 按工作区路径筛选后剥离仓库前缀，diff 使用 --relative，二者均相对工作区根目录。
 */
export async function readGitStatus(workspace?: string): Promise<GitStatusResult> {
  const base: GitStatusResult = {
    available: true,
    isRepo: false,
    repoRoot: '',
    branch: '',
    files: [],
    reason: 'no-project'
  }
  const root = await gitWorkspaceRoot(workspace)
  if (!root) return base
  if (!(await ensureGitBin())) return { ...base, available: false, reason: 'no-git' }

  const topLevel = await runGit(gitArgs(['rev-parse', '--show-toplevel', '--show-prefix']), root)
  if (!topLevel.ok) {
    return { ...base, available: true, reason: 'not-a-repo' }
  }

  const [repoRoot, prefix = ''] = topLevel.stdout.split(/\r?\n/)
  const [head, statusRes] = await Promise.all([
    runGit(gitArgs(['rev-parse', '--abbrev-ref', 'HEAD']), root),
    runGit(gitArgs(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.']), root)
  ])
  const branch = head.ok ? head.stdout.trim() : ''

  if (!statusRes.ok) {
    return {
      ...base,
      isRepo: true,
      repoRoot,
      branch,
      reason: 'failed',
      message: statusRes.stderr.trim()
    }
  }
  const entries = workspaceEntries(statusRes.stdout, prefix)

  let stats = new Map<string, GitNumstat>()
  if (head.ok && entries.some((entry) => entry.status !== 'untracked')) {
    const result = await runGit(
      gitArgs([
        'diff',
        '--numstat',
        '--relative',
        '--no-ext-diff',
        '--no-textconv',
        'HEAD',
        '--',
        '.'
      ]),
      root
    )
    if (result.ok) stats = parseGitNumstat(result.stdout)
  }

  const fingerprints = new Map<string, string>()
  const inspect = async (entry: GitStatusEntry): Promise<void> => {
    if (entry.status === 'deleted') return
    const added = entry.status === 'untracked' || (entry.status === 'added' && !head.ok)
    const limit = stats.get(entry.path)?.binary
      ? 0
      : added
        ? UNTRACKED_MAX_BYTES
        : FINGERPRINT_INLINE_MAX_BYTES
    const file = await workingFile(await gitFileTarget(root, entry.path), limit)
    if (!file) return
    fingerprints.set(entry.path, file.hash ?? createHash('sha1').update(file.bytes).digest('hex'))
    if (added) stats.set(entry.path, untrackedStat(file.bytes))
  }
  // Bound concurrent file handles and in-flight buffers for large working trees.
  for (let i = 0; i < entries.length; i += 8) {
    await Promise.all(entries.slice(i, i + 8).map(inspect))
  }

  return {
    available: true,
    isRepo: true,
    repoRoot,
    branch,
    files: mergeGitChangeFiles(
      entries.filter((entry) => entry.status === 'deleted' || fingerprints.has(entry.path)),
      stats,
      fingerprints
    ),
    reason: ''
  }
}

/**
 * 单个文件的统一 diff（相对 HEAD）。
 * 未跟踪文件 git 无法输出 diff，改由主进程读全文合成「新文件全新增」，
 * 这样对话卡里点开任何文件都能看到内容。
 */
export async function readGitFileDiff(
  input: GitFileDiffInput,
  context: 0 | 3 = 3
): Promise<GitFileDiffResult> {
  const path = String(input?.path ?? '').replace(/\\/g, '/')
  const empty: GitFileDiffResult = { path, diff: '', truncated: false, binary: false }
  if (!safeGitPath(path)) return empty
  const root = await gitWorkspaceRoot(input?.workspace)
  if (!root || !(await gitFileTarget(root, path))) return empty
  if (!(await ensureGitBin())) return empty

  const res = await runGit(
    gitArgs([
      'diff',
      '--relative',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '-U' + context,
      'HEAD',
      '--',
      path
    ]),
    root
  )
  let diff = res.ok ? res.stdout : ''
  const binary = /^Binary files .* differ$/m.test(diff)
  if (!diff.trim()) {
    // Never turn a clean, ignored, or non-repo file into a synthetic full-file diff.
    const status = await runGit(
      gitArgs(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', path]),
      root
    )
    if (!status.ok) return empty
    const [entry] = parseGitStatusPorcelain(status.stdout)
    if (entry?.status !== 'untracked' && entry?.status !== 'added') return empty
    const file = await workingFile(await gitFileTarget(root, path), UNTRACKED_MAX_BYTES)
    if (!file) return empty
    if (!file.bytes || file.bytes.includes(0)) return { ...empty, binary: true }
    diff = buildUntrackedDiff(path, file.bytes.toString('utf8'))
  }

  const truncated = diff.length > DIFF_MAX_CHARS
  return {
    path,
    diff: truncated ? diff.slice(0, DIFF_MAX_CHARS) : diff,
    truncated,
    binary
  }
}

/** 供测试 / 诊断：清掉 git 可执行文件探测缓存 */
export function resetGitBinCache(): void {
  gitBinCache = undefined
}

/** 类型再导出，便于主进程其他模块引用（避免各自 import @shared/git） */
export type { GitReason }
