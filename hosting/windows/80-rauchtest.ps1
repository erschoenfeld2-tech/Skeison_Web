# Phase 4: Rauchtest fuer "deploy prod" installieren (hosting/README.md). Als Administrator.
# Kopiert rauchtest.sh, test\rauchtest.mjs, dev\vorschau.mjs und die Paketliste nach C:\srv\skeison\bin und installiert
# playwright-core genau in der Version aus package-lock.json (npm ci, ohne Install-Skripte). Einen Browser laedt
# Playwright nicht: Der Test nutzt den installierten Microsoft Edge. Ab dann laeuft der Rauchtest vor jedem
# "deploy prod"; ohne diese Installation verweigert deploy prod das Umstellen.
[CmdletBinding()]
param([string]$Wurzel = 'C:\srv\skeison')
$ErrorActionPreference = 'Stop'

$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$quelle = Resolve-Path (Join-Path $hier '..')
$npm = 'C:\Program Files\nodejs\npm.cmd'
if (-not (Test-Path $npm)) { throw 'Node fehlt, zuerst 75-node.ps1.' }
if (-not (Test-Path "$quelle\test\package-lock.json")) { throw 'hosting\test\package-lock.json fehlt.' }

function Kopiere-Lf($von, $nach) {   # Zeilenenden LF, sonst stolpert bash ueber \r
  New-Item -ItemType Directory -Force (Split-Path -Parent $nach) | Out-Null
  [IO.File]::WriteAllText($nach, ([IO.File]::ReadAllText($von) -replace "`r`n", "`n"), (New-Object Text.UTF8Encoding($false)))
}
Kopiere-Lf "$quelle\rauchtest.sh" "$Wurzel\bin\rauchtest.sh"
Kopiere-Lf "$quelle\test\rauchtest.mjs" "$Wurzel\bin\test\rauchtest.mjs"
Kopiere-Lf "$quelle\dev\vorschau.mjs" "$Wurzel\bin\dev\vorschau.mjs"
Copy-Item "$quelle\test\package.json", "$quelle\test\package-lock.json" "$Wurzel\bin\test\" -Force

Push-Location "$Wurzel\bin\test"
try {
  $ErrorActionPreference = 'Continue'   # npm schreibt Hinweise nach stderr
  & $npm ci --ignore-scripts --no-audit --no-fund --loglevel=error 2>&1 | ForEach-Object { "  $_" }
  if ($LASTEXITCODE -ne 0) { throw "npm ci meldet $LASTEXITCODE" }
} finally { Pop-Location }
& icacls.exe "$Wurzel\bin\*" /reset /T /C /Q | Out-Null   # Inhalt erbt wieder die Rechte von bin (skeison nur lesen)
Write-Host "Rauchtest installiert. Probelauf: C:\srv\skeison\bin\deploy.cmd status, dann bash C:\srv\skeison\bin\rauchtest.sh <release-id>"
