import { shellStatements } from '@shared/shellCommandLabel'

const maxRecord = 2048

// Leave the script alone if it controls tracing or uses fd 3. In particular,
// background jobs could keep the progress pipe open after the shell has exited.
const unsupported = [
  /\b(?:trap|DEBUG|BASH_COMMAND|BASH_EXECUTION_STRING|BASH_XTRACEFD|xtrace|extdebug)\b/,
  /\bset\s+(?:-\w+\s+)*-\w*x|\b3[<>]|[<>]&\s*3\b|\/fd\/3\b/,
  /(?:^|[^&<>])&(?![&>])|<<|\\\r?\n|\x60|\$\(|\b(?:for|while|until)\b/
]

// DEBUG fires before expansion and only for commands Bash actually reaches.
// Keep the original line numbers, streams and failure handling (including set -e).
const preamble = 'trap \'builtin printf "%s\\0" "$BASH_COMMAND" 2>/dev/null >&3 || :\' DEBUG; '

/** Optional tracing for simple Bash chains. The caller owns fd 3 and sanitizes
 * each matched source statement with the same formatter as the initial label. */
export function createBashProgress(
  command: string,
  onCommand: (source: string) => void
): { command: string; onData: (data: string) => void } | undefined {
  if (
    command.length > 16_384 ||
    !/[;\n|]|&&/.test(command) ||
    unsupported.some((pattern) => pattern.test(command))
  )
    return

  const statements = new Set(shellStatements(command, true))
  if (statements.size < 2) return

  // Child processes can also write to fd 3. Only accept exact statements from
  // the original script. Discard oversized records through their NUL terminator.
  let pending: string | undefined = ''
  let previous = ''
  function onData(data: string): void {
    let start = 0
    while (start < data.length) {
      const end = data.indexOf('\0', start)
      const part = data.slice(start, end < 0 ? data.length : end)
      if (pending !== undefined) {
        pending = pending.length + part.length <= maxRecord ? pending + part : undefined
      }
      if (end < 0) return
      const source = pending
      pending = ''
      start = end + 1
      if (source && source !== previous && statements.has(source)) {
        previous = source
        onCommand(source)
      }
    }
  }
  return { command: preamble + command, onData }
}
