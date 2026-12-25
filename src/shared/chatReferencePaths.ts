/**
 * AI 对话中 `@路径` 引用的根目录口径。
 *
 * 粘贴 / 拖入的媒体由渲染层落盘到**当前打开的 Studio 工程**（`Assets/Images/Paste` 等），
 * 而会话可能属于工作空间里挂载的另一个工程：此时主进程按会话工程根解析 `@Assets/...`
 * 会找不到文件，图片既不会作为图像块附给模型，`read` 工具也读不到。
 * 因此引用生成时按「文件所在工程根 vs 会话工程根」决定写相对路径还是绝对路径；
 * 主进程解析相对路径时再以打开工程根兜底一次，修复旧会话里已经写入的相对引用。
 */

/** 统一斜杠、去尾部分隔符并小写（Windows 路径不区分大小写），仅用于比较两个工程根是否同一目录 */
export function normalizeProjectRoot(root: string | null | undefined): string {
  return (root ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

export function isSameProjectRoot(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const left = normalizeProjectRoot(a)
  const right = normalizeProjectRoot(b)
  return left !== '' && left === right
}

/** 本地绝对路径：Windows 盘符或 Unix 根路径（不含 URL / data: / studio-media:） */
export function isLocalAbsolutePath(path: string): boolean {
  const p = path.trim()
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('/')
}

/**
 * 把工程相对的媒体路径转成对话引用路径：
 * - 已是绝对路径：原样返回（统一为正斜杠）；
 * - 文件所在工程与会话工程相同（或无法判定）：保持相对写法 `@Assets/...`；
 * - 两者不同：返回「文件所在工程根 + 相对路径」的绝对路径，避免被解析到另一个工程。
 */
export function toChatReferencePath(
  path: string,
  roots: { fileRoot: string | null | undefined; sessionRoot: string | null | undefined }
): string {
  const clean = path.trim()
  if (!clean) return clean
  const unified = clean.replace(/\\/g, '/')
  if (isLocalAbsolutePath(unified)) return unified
  const fileRoot = (roots.fileRoot ?? '').trim()
  const sessionRoot = (roots.sessionRoot ?? '').trim()
  if (!fileRoot || !sessionRoot || isSameProjectRoot(fileRoot, sessionRoot)) return unified
  const prefix = fileRoot.replace(/\\/g, '/').replace(/\/+$/, '')
  return `${prefix}/${unified.replace(/^\/+/, '')}`
}

/**
 * `@图片路径` / `@image: 路径` 引用：相对路径不含空白；绝对路径允许空白（如 `C:/Users/John Doe/x.png`），
 * 但必须以盘符或根路径开头，并以图片扩展名结尾（惰性匹配，遇到第一个图片扩展名即停）。
 * 字符类里的引号用 \x22 / \x27 / \x60 书写，避免硬编码中文巡检脚本把正则里的引号误判为字符串起点。
 */
const IMAGE_REF =
  /@(?:image:\s*)?((?:[A-Za-z]:[\\/]|\/)[^\r\n\x22\x27<>|\x60]*?\.(?:png|jpe?g|webp|gif)|[^\s\x22\x27<>|*?\x60]+\.(?:png|jpe?g|webp|gif))/gi

/** 从任务文本里提取 `@图片路径` 引用（去重、保持出现顺序、统一为正斜杠） */
export function extractChatImageReferencePaths(text: string): string[] {
  const out: string[] = []
  for (const match of text.matchAll(IMAGE_REF)) {
    const raw = (match[1] ?? '').trim()
    if (!raw) continue
    const unified = raw.replace(/\\/g, '/')
    if (!out.includes(unified)) out.push(unified)
  }
  return out
}

/**
 * `@` 引用的候选绝对路径（按优先级）：
 * 1. 绝对路径 → 自身；
 * 2. 相对路径 → 会话工程根下的位置；
 * 3. 相对路径在会话工程根下不存在时 → 当前打开的 Studio 工程根下的位置（粘贴 / 拖入媒体的落盘位置）。
 * 调用方按顺序取第一个存在的文件。`joinPath` / `resolvePath` 由调用方注入（主进程 node:path）。
 */
export function chatReferenceCandidatePaths(
  reference: string,
  roots: { sessionRoot: string | null | undefined; openProjectRoot?: string | null | undefined },
  joinPath: (root: string, rel: string) => string,
  resolvePath: (p: string) => string
): string[] {
  const clean = reference.trim()
  if (!clean) return []
  if (isLocalAbsolutePath(clean)) return [resolvePath(clean)]
  const out: string[] = []
  const sessionRoot = (roots.sessionRoot ?? '').trim()
  if (sessionRoot) out.push(resolvePath(joinPath(sessionRoot, clean)))
  const openRoot = (roots.openProjectRoot ?? '').trim()
  if (openRoot && !isSameProjectRoot(openRoot, sessionRoot)) {
    out.push(resolvePath(joinPath(openRoot, clean)))
  }
  return out
}
