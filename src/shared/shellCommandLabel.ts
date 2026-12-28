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
export function shellStatements(raw: string, splitPipelines = false): Generator<string> {
  return scanStatements(raw, splitPipelines, false)
}

function* scanStatements(
  raw: string,
  splitPipelines: boolean,
  display: boolean
): Generator<string> {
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
        if (!ch) {
          // Only a known interpreter and switch are safe to show for a multiline body.
          // Never feed this synthetic label to the live statement matcher.
          if (display) {
            const prefix = line
              .slice(start)
              .trim()
              .match(
                /^((?:python[0-9.]*|py|node|pwsh|powershell|bash|sh|ruby|perl)(?:\.exe)?\s+-(?:[il]*c|e|p|command))\s*["']/i
              )
            yield prefix ? prefix[1] + ' …' : ''
          }
          return
        }
        if (ch === quote) quote = ''
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        continue
      }
      if (ch === '<' && (line[i + 1] === '<' || line[i + 1] === '#')) {
        if (display) yield ''
        return
      }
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
  let directory = ''
  for (const source of scanStatements(raw.slice(0, 16_384), false, true)) {
    const part = sanitizeToolLabelLine(source)
    if (setup.some((pattern) => pattern.test(part))) continue
    // A leading directory change alone doesn't identify the work in a compound command.
    if (/^(?:cd|chdir|Set-Location|Push-Location|pushd)(?:\s|$)/i.test(part)) {
      directory = commandTarget(part)
      continue
    }
    return commandTarget(part)
  }
  return directory
}
