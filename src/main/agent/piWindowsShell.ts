import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

/** 查找 PATH 中的 PowerShell 7，避免从工作区当前目录加载同名可执行文件。 */
export function resolveWindowsPowerShell(): string {
  for (const raw of (process.env.PATH ?? '').split(';')) {
    const dir = raw.trim().replace(/^"|"$/g, '')
    if (!isAbsolute(dir)) continue
    const exe = join(dir, 'pwsh.exe')
    if (existsSync(exe)) return exe
  }
  return join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  )
}

// 先设置管道编码再从 stdin 读取命令。否则 5.1 在解析整行失败时不会执行编码设置，
// 中文解析错误仍以系统代码页写入 stderr。整个命令只编译执行一次，不做失败重试。
// 5.1 将 && 和 || 解析为同一 PipelineAst 中的无效管道连接符。仅改写顶层管道
// 元素之间的连接符，保留引号、注释、普通管道及原有语句边界，从右往左保持偏移有效。
const prepareScript = String.raw`
[Console]::OutputEncoding = [Console]::InputEncoding = $OutputEncoding = [Text.UTF8Encoding]::new($false)
$source = $__aiartInput = [Console]::In.ReadToEnd()
if ($PSVersionTable.PSVersion.Major -lt 7 -and $source -match '&&|\|\|') {
  $tokens = $errors = $null
  $ast = [System.Management.Automation.Language.Parser]::ParseInput($source, [ref]$tokens, [ref]$errors)
  $statements = $ast.EndBlock.Statements
  for ($i = $statements.Count - 1; $i -ge 0; $i--) {
    $statement = $statements[$i]
    if ($statement -isnot [System.Management.Automation.Language.PipelineAst]) { continue }
    $parts = $statement.PipelineElements
    $end = $statement.Extent.EndOffset
    for ($j = $parts.Count - 1; $j -gt 0; $j--) {
      $start = $parts[$j - 1].Extent.EndOffset
      $right = $parts[$j].Extent.StartOffset
      $op = $source.Substring($start, $right - $start).Trim()
      if ($op -notin '&&', '||' -or $right -ge $end) { continue }
      $guard = if ($op -eq '&&') { '; if ($?) { ' } else { '; if (-not $?) { ' }
      $source = $source.Insert($end, ' }').Remove($start, $right - $start).Insert($start, $guard)
      $end = $start
    }
  }
}
try {
  # Check status inside the block. A separator prevents a dangling pipeline from consuming the check.
  $__aiartCode = $source + [Environment]::NewLine + '; if (-not $?) { exit 1 }'
  $command = [scriptblock]::Create($__aiartCode)
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`

export const WINDOWS_SHELL_SCRIPT = prepareScript + '\n& $command'

// A non-stopping command breakpoint observes the branch PowerShell actually took.
// Inserting status statements in the script itself would change $? and short-circuiting.
export function createWindowsShellProgress(
  source: string,
  onCommand: (source: string) => void,
  onStderr: (data: string) => void
) {
  if (!/[\r\n;]|&&|\|\|/.test(source)) return
  const id = randomUUID()
  const script =
    prepareScript +
    String.raw`
try {
  # Only reference literal source ranges. Never send expanded arguments or trace nested scripts.
  $__aiartSites = @{}
  $__rewritten = -not [object]::ReferenceEquals($source, $__aiartInput)
  foreach ($__node in $command.Ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true)) {
    $__site = $__node.Parent.Extent.StartOffset
    $__extent = $__node.Extent
    if ($__node.Parent.Parent -is [System.Management.Automation.Language.AssignmentStatementAst]) {
      # Keep the assignment target so encoding / preference setup stays hidden.
      $__extent = $__node.Parent.Parent.Extent
      $__site = $__extent.StartOffset
    }
    if ($__aiartSites.ContainsKey($__site)) { continue }
    $__offset = $__extent.StartOffset
    if ($__rewritten) {
      # Windows PowerShell 5.1 rewrites && and ||, shifting the original offsets.
      $__offset = $__aiartInput.IndexOf($__extent.Text, [StringComparison]::Ordinal)
    }
    if ($__offset -ge 0) {
      $__aiartSites[$__site] = [string][char]30 + '${id}:' + $__offset + ':' + $__extent.Text.Length + [char]31
    }
  }
  $script:__aiartTrace = @{ code = $__aiartCode; sites = $__aiartSites; last = -1 }
  $null = Set-PSBreakpoint -Command '*' -ErrorAction Stop -Action {
    $__pos = @([runspace]::DefaultRunspace.Debugger.GetCallStack())[1].Position
    if ($__pos -and $__pos.StartOffset -ne $script:__aiartTrace.last -and
        [object]::ReferenceEquals($__pos.StartScriptPosition.GetFullScript(), $script:__aiartTrace.code) -and
        $script:__aiartTrace.sites.ContainsKey($__pos.StartOffset)) {
      $script:__aiartTrace.last = $__pos.StartOffset
      [Console]::Error.Write($script:__aiartTrace.sites[$__pos.StartOffset])
    }
  }
} catch {
  # Progress is optional on hosts with debugging disabled.
}
& $command
`

  // Console writes and stream reads need not share boundaries. Preserve all other stderr.
  const frame = new RegExp(`\\x1e${id}:(\\d+):(\\d+)\\x1f`, 'g')
  let pending = ''
  function onData(chunk: string): void {
    const data = pending + chunk
    const at = data.lastIndexOf('\x1e')
    pending = at >= 0 && data.length - at < 80 && data.indexOf('\x1f', at) < 0 ? data.slice(at) : ''
    const output = data.slice(0, data.length - pending.length).replace(frame, (_, offset, size) => {
      const start = Number(offset)
      const end = start + Number(size)
      if (end <= source.length) onCommand(source.slice(start, end))
      return ''
    })
    if (output) onStderr(output)
  }
  function flush(): void {
    if (pending) onStderr(pending)
    pending = ''
  }
  return { script, onData, flush }
}
