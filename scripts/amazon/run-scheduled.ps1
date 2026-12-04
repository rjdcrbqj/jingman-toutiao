param(
    [Parameter(Mandatory=$true)][string]$Node,
    [Parameter(Mandatory=$true)][string]$Config
)
$ErrorActionPreference = 'Stop'
$entry = Join-Path $PSScriptRoot 'daily.mjs'
$arguments = @('"' + $entry + '"', '"' + $Config + '"')
$process = Start-Process -FilePath $Node -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
exit $process.ExitCode

