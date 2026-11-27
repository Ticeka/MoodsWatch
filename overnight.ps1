param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$Task
)

$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $MyInvocation.MyCommand.Path
$taskText = ($Task -join " ").Trim()

if (-not $taskText) {
  Write-Host 'Usage: .\overnight.cmd "describe the task"'
  exit 1
}

$message = @"
Start overnight work in $repo.

Use OPENCLAW_OVERNIGHT.md, AGENTS.md, and TOOLS.md.

Task:
$taskText
"@

Push-Location $repo
try {
  openclaw agent --agent moodswatch-overnight --message $message
  exit $LASTEXITCODE
}
finally {
  Pop-Location
}
