# Phase 3: Node.js fuer den Datenabruf beim Build (hosting/README.md). Als Administrator.
#   .\75-node.ps1 -Zip <node-vX-win-x64.zip> -Pruefsummen <SHASUMS256.txt>
# Prueft SHA-256 gegen die Pruefsummen-Datei des Releases (nodejs.org/dist/<version>/), entpackt nach
# C:\Program Files\nodejs (ersetzt eine vorhandene Fassung). Kein Eintrag in PATH: build.sh ruft node.exe mit
# vollem Pfad auf. Aktualisieren: neue Dateien laden und das Skript erneut ausfuehren.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Zip, [Parameter(Mandatory)][string]$Pruefsummen)
$ErrorActionPreference = 'Stop'
$ziel = 'C:\Program Files\nodejs'

$name = Split-Path -Leaf $Zip
$soll = Get-Content $Pruefsummen | Where-Object { $_ -match "^([0-9a-f]{64})\s+\*?$([regex]::Escape($name))$" } | ForEach-Object { $Matches[1] } | Select-Object -First 1
if (-not $soll) { throw "Keine SHA-256-Pruefsumme fuer $name in $Pruefsummen." }
if ((Get-FileHash $Zip -Algorithm SHA256).Hash.ToLower() -ne $soll) { throw "Pruefsumme falsch fuer $name. Datei nicht verwenden." }
Write-Host "Pruefsumme ok: $name"

$tmp = Join-Path $env:TEMP ('node-' + [guid]::NewGuid().ToString('N'))
Expand-Archive $Zip $tmp
$inhalt = Get-ChildItem $tmp -Directory | Select-Object -First 1
if (-not (Test-Path "$($inhalt.FullName)\node.exe")) { throw 'node.exe nicht im Archiv gefunden.' }
if (Test-Path $ziel) { Remove-Item -Recurse -Force $ziel }
Move-Item $inhalt.FullName $ziel
Remove-Item -Recurse -Force $tmp
# Verschobene Dateien behalten die Rechte aus dem Temp-Ordner (nur dieser Admin); auf die von Program Files zuruecksetzen,
# sonst kann skeison node.exe nicht starten
& icacls.exe $ziel /reset /T /C /Q | Out-Null
Write-Host "Installiert: $(& "$ziel\node.exe" --version) in $ziel"
