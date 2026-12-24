import { stripVTControlCharacters } from 'node:util'

export function truncateShellOutput(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  const gap = '\n…\n'
  if (maxChars <= gap.length) return text.slice(0, maxChars)
  const half = Math.floor((maxChars - gap.length) / 2)
  return text.slice(0, half) + gap + text.slice(half + gap.length - maxChars)
}

/** 仅保留有界的首尾日志。合并分片后再去掉 ANSI，避免颜色码在分片边界处泄漏。 */
export function createShellOutputBuffer(maxChars: number) {
  let output = ''
  return {
    append(chunk: string): void {
      output += chunk
      if (output.length > maxChars * 3) {
        output = truncateShellOutput(stripVTControlCharacters(output), maxChars * 2)
      }
    },
    text(): string {
      return truncateShellOutput(stripVTControlCharacters(output), maxChars)
    }
  }
}
