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
export const WINDOWS_SHELL_SCRIPT = String.raw`
[Console]::OutputEncoding = [Console]::InputEncoding = $OutputEncoding = [Text.UTF8Encoding]::new($false)
$source = [Console]::In.ReadToEnd()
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
  $command = [scriptblock]::Create($source + [Environment]::NewLine + '; if (-not $?) { exit 1 }')
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
& $command
`
