import { sanitizeToolLabelLine } from './piToolCard'

const setup = [
  /^\$(?:(?:global|script|local):)?(?:(?:ErrorAction|Progress|Warning|Verbose|Debug|Information)Preference|PSNativeCommandUseErrorActionPreference)\s*=/i,
  /^(?:\[(?:System\.)?Console\]::(?:Output|Input)Encoding|\$OutputEncoding|\$env:PYTHON(?:IOENCODING|UTF8))\s*=/i,
  /^(?:Set-StrictMode\b|chcp(?:\.com)?\s+65001\b)/i,
  /^set\s+(?:-[a-z]+(?:\s+|$))+(?:pipefail|errexit|nounset)?$/i
]

function commandTarget(part: string): string {
  // PowerShell can capture a command's output in a variable. Only surface
  // an identifiable invocation, never a literal, expression or environment value.
  let command = part.replace(/^\$\w+\s*=\s*(?=[a-z][\w.-]*\s+\S)/i, '')
  if (/^(?:[$@{(]|[\w:]+\s*=|(?:export|local|declare|Invoke-Expression|iex|eval)\b)/i.test(command))
    return ''
  command = command.replace(/(\s+(?:@?\{|-ScriptBlock\s)).*/i, '$1…')
  if (
    /\b(?:pwsh|powershell|(?:ba|z|k)?sh|cmd|node|python[0-9.]*|py|ruby|perl|php|deno|bun)(?:\.exe)?\b/i.test(
      command
    )
  ) {
    command = command.replace(
      /(\s(?:-[eilux]*c|-e|-p|\/c|-command|-enc(?:odedcommand)?|--eval|--execute)(?:\s|=|(?=["']))).*/i,
      '$1…'
    )
  }
  if (/\bcurl(?:\.exe)?\s/i.test(command)) {
    command = command.replace(
      /(\s(?:-[udhb]|--user|--header|--cookie|--data(?:-raw|-binary|-urlencode)?|--json)(?:=|\s|(?=["']))).*/i,
      '$1…'
    )
  }
  return command
}

/** Unredacted source fragments for status matching only. Bail out on ambiguous
 * multiline syntax instead of interpreting arbitrary data as runnable statements. */
export function* shellStatements(raw: string, splitPipelines = false): Generator<string> {
  for (const line of raw.split(/[\r\n\u2028\u2029]/)) {
    let quote = ''
    let start = 0
    for (let i = 0; i <= line.length; i++) {
      const ch = line[i]
      if (quote !== "'" && (ch === '\x60' || ch === '\\')) {
        if (i + 1 === line.length) return
        i++
        continue
      }
      if (quote) {
        if (!ch) return
        if (ch === quote) quote = ''
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        continue
      }
      if (ch === '<' && (line[i + 1] === '<' || line[i + 1] === '#')) return
      const comment = ch === '#' && (i === start || /\s/.test(line[i - 1]))
      const chain = (ch === '&' || ch === '|') && line[i + 1] === ch
      if (ch && !comment && !chain && ch !== ';' && !(splitPipelines && ch === '|')) continue
      const part = line.slice(start, i).trim()
      if (part) yield part
      if (comment) break
      if (chain) i++
      start = i + 1
    }
  }
}

/** Pick a single command from unexpanded shell source for display only.
 * The tool's original command remains available for execution and approval. */
export function shellCommandLabel(raw: string): string {
  for (const source of shellStatements(raw.slice(0, 16_384))) {
    const part = sanitizeToolLabelLine(source)
    if (part && !setup.some((pattern) => pattern.test(part))) return commandTarget(part)
  }
  return ''
}
