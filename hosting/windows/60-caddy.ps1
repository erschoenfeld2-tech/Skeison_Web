# Phase 2: Caddy installieren bzw. aktualisieren und als Windows-Dienst betreiben (hosting/README.md). Als Administrator.
#   .\60-caddy.ps1 -Zip <caddy_X_windows_amd64.zip> -Pruefsummen <caddy_X_checksums.txt>   installieren/aktualisieren
#   .\60-caddy.ps1                                                                           nur Caddyfile uebernehmen
# Ablauf: SHA-512 gegen die Pruefsummen-Datei des Releases pruefen -> caddy.exe nach C:\Program Files\Caddy
#         -> Dienst "caddy" als virtuelles Konto NT SERVICE\caddy (kein Admin, kein Passwort) -> Rechte (50-verzeichnisse.ps1)
#         -> Caddyfile aus dem Repo kopieren, mit "caddy validate" pruefen -> Dienst starten bzw. neu laden
# Fehlen noch aktiv\prod.caddy, aktiv\staging.caddy oder staging-auth.caddy, werden Platzhalter angelegt:
#   prod/staging zeigen dann eine Hinweisseite, Staging ist mit einem unbekannten Zufallspasswort gesperrt.
[CmdletBinding()]
param([string]$Zip, [string]$Pruefsummen, [string]$Wurzel = 'C:\srv\skeison')
$ErrorActionPreference = 'Stop'

$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$ziel = 'C:\Program Files\Caddy'
$exe = "$ziel\caddy.exe"
$cfg = "$Wurzel\caddy\Caddyfile"
# Caddy schreibt sein Protokoll nach stderr; mit 'Stop' wertete PowerShell 5.1 jede Zeile als Abbruch
function Rufe-Caddy { $ErrorActionPreference = 'Continue'; & $exe @args 2>&1 | ForEach-Object { "$_" } }

# 1. Programm (nur mit -Zip)
if ($Zip) {
  if (-not $Pruefsummen) { throw '-Pruefsummen fehlt (caddy_X_checksums.txt aus demselben Release).' }
  $name = Split-Path -Leaf $Zip
  $soll = Get-Content $Pruefsummen | Where-Object { $_ -match "^([0-9a-f]{128})\s+\*?$([regex]::Escape($name))$" } | ForEach-Object { $Matches[1] } | Select-Object -First 1
  if (-not $soll) { throw "Keine SHA-512-Pruefsumme fuer $name in $Pruefsummen." }
  $ist = (Get-FileHash $Zip -Algorithm SHA512).Hash.ToLower()
  if ($ist -ne $soll) { throw "Pruefsumme falsch fuer $name. Datei nicht verwenden." }
  Write-Host "Pruefsumme ok: $name"
  $tmp = Join-Path $env:TEMP ('caddy-' + [guid]::NewGuid().ToString('N'))
  Expand-Archive $Zip $tmp
  $lief = [bool](Get-Service caddy -ErrorAction SilentlyContinue | Where-Object Status -eq 'Running')
  if ($lief) { Stop-Service caddy }
  New-Item -ItemType Directory -Force $ziel | Out-Null
  Copy-Item "$tmp\caddy.exe" $exe -Force
  Remove-Item -Recurse -Force $tmp
  Rufe-Caddy version
}
if (-not (Test-Path $exe)) { throw "$exe fehlt. Zuerst mit -Zip und -Pruefsummen installieren." }

# 2. Dienst als virtuelles Konto; Caddy speichert seine Daten unter caddy-daten statt im Profil
if (-not (Get-Service caddy -ErrorAction SilentlyContinue)) {
  # New-Service statt "sc create": PowerShell 5.1 verstuemmelt die Anfuehrungszeichen im binPath fuer sc.exe
  New-Service -Name caddy -BinaryPathName "`"$exe`" run --config `"$cfg`"" -DisplayName 'Caddy (Skeison Web)' `
    -Description 'Skeison Web: Produktion :8080, Staging :8081 (hosting/README.md)' -StartupType Automatic | Out-Null
  & sc.exe config caddy start= delayed-auto obj= 'NT SERVICE\caddy' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "sc config meldet $LASTEXITCODE" }
  Write-Host 'Dienst caddy angelegt (NT SERVICE\caddy).'
}
& sc.exe failure caddy reset= 86400 actions= restart/5000/restart/10000/restart/60000 | Out-Null
Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Services\caddy' -Name Environment -Type MultiString `
  -Value @("XDG_DATA_HOME=$Wurzel\caddy-daten", "XDG_CONFIG_HOME=$Wurzel\caddy-daten")

# 3. Rechte (jetzt mit Caddy-Konto)
& "$hier\50-verzeichnisse.ps1" -Wurzel $Wurzel

# 4. Platzhalter, falls noch kein Release und kein Staging-Passwort gesetzt sind
$aktiv = "$Wurzel\caddy\aktiv"
foreach ($u in 'prod', 'staging') {
  if (-not (Test-Path "$aktiv\$u.caddy")) {
    New-Item -ItemType Directory -Force "$Wurzel\releases\_leer" | Out-Null
    Set-Content "$Wurzel\releases\_leer\index.html" '<!doctype html><meta charset="utf-8"><title>Skeison</title><p>Noch kein Release ausgeliefert.</p>' -Encoding UTF8
    Set-Content "$aktiv\$u.caddy" "root * $($Wurzel -replace '\\','/')/releases/_leer" -Encoding ASCII
  }
}
$auth = "$Wurzel\caddy\staging-auth.caddy"
if (-not (Test-Path $auth)) {
  $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  $hash = (Rufe-Caddy hash-password --plaintext ([Convert]::ToBase64String($b)) | Where-Object { $_ -match '^\$2' } | Select-Object -Last 1).Trim()
  Set-Content $auth @('# Platzhalter: unbekanntes Zufallspasswort. Eigenes setzen mit hosting/windows/65-staging-passwort.ps1', 'basic_auth {', "	gesperrt $hash", '}') -Encoding ASCII
  & "$hier\50-verzeichnisse.ps1" -Wurzel $Wurzel | Out-Null
  Write-Host 'Staging ist gesperrt, bis 65-staging-passwort.ps1 ein Passwort setzt.'
}

# 5. Caddyfile uebernehmen, pruefen, starten oder neu laden
$neu = "$cfg.neu"
Copy-Item (Join-Path $hier '..\caddy\Caddyfile') $neu -Force
Rufe-Caddy validate --config $neu --adapter caddyfile | Select-String -Pattern 'error|Error|Valid' | ForEach-Object { '  ' + $_.Line }
if ($LASTEXITCODE -ne 0) { Remove-Item $neu; throw 'caddy validate lehnt das Caddyfile ab, nichts geaendert.' }
Move-Item $neu $cfg -Force
$d = Get-Service caddy
if ($d.Status -eq 'Running') {
  Rufe-Caddy reload --config $cfg --adapter caddyfile --address localhost:2019 | Select-Object -Last 3
  if ($LASTEXITCODE -ne 0) { throw "caddy reload meldet $LASTEXITCODE" }
  Write-Host 'Caddyfile neu geladen.'
} else {
  Start-Service caddy
  Write-Host 'Dienst caddy gestartet.'
}
Start-Sleep -Seconds 2
Get-NetTCPConnection -State Listen -LocalPort 8080, 8081, 2019 -ErrorAction SilentlyContinue |
  Select-Object LocalAddress, LocalPort | Sort-Object LocalPort | Format-Table -AutoSize
