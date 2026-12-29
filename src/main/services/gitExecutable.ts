import { execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)
/** git 可执行文件探测结果缓存（undefined = 尚未探测） */
let gitBinCache: string | null | undefined

export function resetGitBinCache(): void {
  gitBinCache = undefined
}

export async function ensureGitBin(): Promise<string | null> {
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
