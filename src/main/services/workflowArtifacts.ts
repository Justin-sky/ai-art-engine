import { createHash } from 'node:crypto'
import { isUtf8 } from 'node:buffer'
import type { WorkflowArtifact } from '@shared/agentWorkflow'
import { buildUntrackedDiff, type GitChangeFile } from '@shared/git'
import { sanitizeToolCardText } from '@shared/piToolCard'
import { gitWorkspaceRoot, readGitFileDiff, readGitStatus, readGitWorkingFile } from './gitService'

const sensitive =
  /(?:^|[./_-])(?:env|secrets?|credentials?|passwords?|tokens?|api[_-]?keys?|private[_-]?keys?|service[_-]?account|id_(?:rsa|dsa|ed25519|ecdsa)|kubeconfig|keystore|auth|npmrc|netrc|pypirc|ssh|aws|gnupg|docker|kube|pem|key|crt|csr|pfx|p12|jks|der|kdbx)(?:$|[./_-])/i
const hidden = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[A-Z0-9]{16}\b|:\/\/[^\s/]+@/i
const maxFiles = 80
const maxFileChars = 16_000
const maxChars = 50_000
const maxLines = 16_384

type Contents = Awaited<ReturnType<typeof readGitWorkingFile>>
type Fingerprints = string[] | 'binary' | 'large'

function lines(data: Buffer) {
  if (data.includes(0) || !isUtf8(data)) return 'binary' as const
  const text = data.toString('utf8').replaceAll('\r\n', '\n')
  const rows = text ? text.split(/(?<=\n)/) : []
  return rows.length > maxLines ? ('large' as const) : rows
}

function hash(row: string) {
  return createHash('sha256').update(row).digest('base64')
}

// Compare the working tree, not HEAD, when this file was already dirty. Only
// fingerprints survive the start of the step. Removed private text is unavailable,
// so show deletion counts in the hunk header without inventing removed lines.
function changedLines(before: string[], rows: string[]) {
  const after = rows.map(hash)
  let start = 0,
    a = before.length,
    b = after.length
  while (start < a && start < b && before[start] === after[start]) start++
  while (a > start && b > start && before[a - 1] === after[b - 1]) {
    a--
    b--
  }
  if (start === a && start === b) return

  // Bound the longest common subsequence table for widely separated edits.
  const width = b - start + 1
  const cells = width * (a - start + 1)
  if (cells > 1_000_000) return { truncated: true }
  const lengths = new Uint16Array(cells)
  const index = (i: number, j: number) => (i - start) * width + j - start
  for (let i = a - 1; i >= start; i--) {
    for (let j = b - 1; j >= start; j--) {
      const k = index(i, j)
      lengths[k] =
        before[i] === after[j]
          ? lengths[k + width + 1] + 1
          : Math.max(lengths[k + width], lengths[k + 1])
    }
  }
  const diff: string[] = []
  let i = start,
    j = start
  while (i < a || j < b) {
    if (i < a && j < b && before[i] === after[j]) {
      i++
      j++
      continue
    }
    const old = i,
      next = j
    while ((i < a || j < b) && (i === a || j === b || before[i] !== after[j])) {
      const k = index(i, j)
      if (j === b || (i < a && lengths[k + width] >= lengths[k + 1])) i++
      else j++
    }
    diff.push(
      '@@ -' +
        (old + Number(i > old)) +
        ',' +
        (i - old) +
        ' +' +
        (next + Number(j > next)) +
        ',' +
        (j - next) +
        ' @@'
    )
    for (let line = next; line < j; line++) diff.push('+' + rows[line].replace(/\n$/, ''))
  }
  return { diff: diff.join('\n') }
}

function limited(file: WorkflowArtifact, budget: number): WorkflowArtifact {
  const { path, kind, diff } = file
  if (!diff) return file
  if (hidden.test(diff) || sanitizeToolCardText(diff) !== diff) return { path, kind }
  const size = Math.min(maxFileChars, budget)
  if (diff.length <= size) return file
  return { path, kind, ...(size > 0 ? { diff: diff.slice(0, size) } : {}), truncated: true }
}

async function describeChange(
  root: string,
  path: string,
  prior: GitChangeFile | undefined,
  current: GitChangeFile | undefined,
  baseline: Fingerprints | undefined
): Promise<WorkflowArtifact | undefined> {
  if (prior && current && prior.hash === current.hash) return
  const wasMissing = prior
    ? prior.status === 'deleted'
    : current?.status === 'untracked' || current?.status === 'added'
  const privatePath = sensitive.test(path) || sensitive.test(current?.oldPath ?? '')
  const data: Contents = await readGitWorkingFile(root, path, privatePath)
  if (!data || (data === 'missing' && wasMissing)) return
  const file: WorkflowArtifact = {
    path,
    kind: data === 'missing' ? 'deleted' : wasMissing ? 'created' : 'modified'
  }
  if (privatePath || data === 'present') return file
  if (baseline === 'binary' || (current?.binary && current.status !== 'untracked'))
    return { ...file, binary: true }
  if (data === 'large' || baseline === 'large') return { ...file, truncated: true }
  const rows = data === 'missing' ? [] : lines(data)
  if (rows === 'binary') return { ...file, binary: true }
  if (rows === 'large') return { ...file, truncated: true }
  if (prior && !wasMissing) {
    if (!baseline) return { ...file, truncated: true }
    const changes = changedLines(baseline, rows)
    return changes ? { ...file, ...changes } : file.kind === 'deleted' ? file : undefined
  }
  if (wasMissing && data !== 'missing')
    return { ...file, diff: buildUntrackedDiff(path, data.toString('utf8')) }
  const { diff, binary, truncated } = await readGitFileDiff({ path, workspace: root }, 0)
  if (binary) return { ...file, binary: true }
  if (!diff) return { ...file, truncated: true }
  return { ...file, diff, ...(truncated ? { truncated } : {}) }
}

/** Per-step preview only. Never stage files, modify the checkout or save file copies. */
export async function captureWorkflowChanges(
  workspace: string
): Promise<() => Promise<WorkflowArtifact[]>> {
  const empty = async () => []
  try {
    const root = await gitWorkspaceRoot(workspace)
    if (!root) return empty
    const initial = await readGitStatus(root)
    if (initial.reason) return empty
    const before = new Map(initial.files.map((file) => [file.path, file]))
    const baseline = new Map<string, Fingerprints>()
    let remainingLines = 64_000
    for (const file of initial.files) {
      if (file.status === 'deleted' || sensitive.test(file.path)) continue
      if (file.binary || file.hash.startsWith('big:') || remainingLines <= 0) {
        const oversized = file.hash.startsWith('big:') && file.status === 'untracked'
        baseline.set(file.path, file.binary && !oversized ? 'binary' : 'large')
        continue
      }
      const data = await readGitWorkingFile(root, file.path)
      if (!Buffer.isBuffer(data)) continue
      const rows = lines(data)
      if (Array.isArray(rows)) remainingLines -= rows.length
      baseline.set(file.path, Array.isArray(rows) ? rows.map(hash) : rows)
    }
    return async () => {
      const result: WorkflowArtifact[] = []
      try {
        if ((await gitWorkspaceRoot(workspace)) !== root) return []
        const final = await readGitStatus(root)
        if (final.reason || final.repoRoot !== initial.repoRoot) return []
        const after = new Map(final.files.map((file) => [file.path, file]))
        let budget = maxChars
        let pathChars = 0
        for (const path of new Set([...after.keys(), ...before.keys()])) {
          if (result.length >= maxFiles) break
          if (
            path.length > 2048 ||
            pathChars + path.length > maxChars ||
            /[\p{Cc}\p{Cf}\\]/u.test(path)
          )
            continue
          const file = await describeChange(
            root,
            path,
            before.get(path),
            after.get(path),
            baseline.get(path)
          )
          if (!file) continue
          pathChars += path.length
          const artifact = limited(file, budget)
          budget -= artifact.diff?.length ?? 0
          result.push(artifact)
        }
        // Prefer recording all changed paths when large previews share a node.
        let excess = pathChars - budget
        for (let i = result.length - 1; i >= 0 && excess > 0; i--) {
          const length = result[i].diff?.length ?? 0
          if (!length) continue
          result[i] = limited(result[i], Math.max(length - excess, 0))
          excess -= length
        }
      } catch {
        /* Preview failures never invalidate a completed step. */
      }
      return result
    }
  } catch {
    return empty
  }
}
