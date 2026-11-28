# Backup-Ziel auf dem Backup-Rechner tiny-lab (HM_3) (hosting/README.md, Phase 6). DORT als Administrator ausfuehren,
# im Ordner mit den Dateien, die 85-backup.ps1 auf dem Tiny vorbereitet hat (C:\srv\skeison\backup\fuer-pc, per Taildrop):
#   .\rest-server.ps1                         Backup-Ordner C:\SkeisonBackup
#   .\rest-server.ps1 -Ordner D:\SkeisonBackup
# Richtet den restic rest-server ein:
#   - Programm nach C:\Program Files\rest-server (SHA-256 geprueft)
#   - Aufgabe \Skeison\Backup-Server: startet mit Windows, laeuft als LOKALER DIENST (kein Admin, darf nur den
#     Backup-Ordner beschreiben), Modus --append-only: der Tiny kann neue Staende ablegen, aber keine alten
#     loeschen oder ueberschreiben. --private-repos: das Konto tiny-backup sieht nur seinen eigenen Ordner.
#   - Firewall: Port 8000 nur fuer den Tiny ueber Tailscale (100.98.62.103). Es wird nur eine Regel hinzugefuegt,
#     bestehende Regeln und dein Zugang zu diesem Rechner bleiben unveraendert. Entfernen: Remove-NetFirewallRule -DisplayName Skeison-Backup
# Die Daten kommen verschluesselt vom Tiny; ohne das restic-Kennwort sind sie hier nicht lesbar.
[CmdletBinding()]
param([string]$Ordner = 'C:\SkeisonBackup', [int]$Port = 8000, [string]$TinyAdresse = '100.98.62.103')
$ErrorActionPreference = 'Stop'
$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$zipName = 'rest-server_0.14.0_windows_amd64.zip'
$soll = '98e31e33816861722e0f04c7f56811a3ff2f37e006def217ad6eda8e438c9d82'
$resticZip = 'restic_0.19.1_windows_amd64.zip'   # optional: restic fuer Wiederherstellen ohne Tiny und Aufraeumen
$resticSoll = 'da948ad707ed690426473aaba2046cd61f8f90f6f0e7dab6be0d5796531de67d'
$ziel = 'C:\Program Files\rest-server'
$lokalerDienst = '*S-1-5-19'

$istAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $istAdmin) { throw 'Bitte in einer PowerShell als Administrator ausfuehren.' }
$zip = Join-Path $hier $zipName
if (-not (Test-Path $zip)) { throw "$zipName fehlt neben diesem Skript." }
if (-not (Test-Path "$hier\.htpasswd")) { throw '.htpasswd fehlt: auf dem Tiny zuerst 85-backup.ps1 -Zugang ausfuehren und den Ordner erneut kopieren.' }
if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne $soll) { throw "Pruefsumme falsch fuer $zipName. Datei nicht verwenden." }
Write-Host "Pruefsumme ok: $zipName"

# Programm
$tmp = Join-Path $env:TEMP ('rest-server-' + [guid]::NewGuid().ToString('N'))
Expand-Archive $zip $tmp
$exe = Get-ChildItem $tmp -Recurse -Filter 'rest-server.exe' | Select-Object -First 1
if (-not $exe) { throw 'rest-server.exe nicht im Archiv gefunden.' }
$aufgabe = Get-ScheduledTask | Where-Object { $_.TaskPath -eq '\Skeison\' -and $_.TaskName -eq 'Backup-Server' }
if ($aufgabe) { Stop-ScheduledTask -InputObject $aufgabe; Start-Sleep 2 }
New-Item -ItemType Directory -Force $ziel | Out-Null
Copy-Item $exe.FullName "$ziel\rest-server.exe" -Force
Remove-Item -Recurse -Force $tmp
& icacls.exe $ziel /reset /T /C /Q | Out-Null
$prog = "$ziel\rest-server.exe"

# restic (nur zum Wiederherstellen und Aufraeumen hier, laeuft nicht automatisch)
$rz = Join-Path $hier $resticZip
if (Test-Path $rz) {
  if ((Get-FileHash $rz -Algorithm SHA256).Hash.ToLower() -ne $resticSoll) { throw "Pruefsumme falsch fuer $resticZip. Datei nicht verwenden." }
  $tmp = Join-Path $env:TEMP ('restic-' + [guid]::NewGuid().ToString('N'))
  Expand-Archive $rz $tmp
  $rexe = Get-ChildItem $tmp -Recurse -Filter 'restic*.exe' | Select-Object -First 1
  if (-not $rexe) { throw 'restic.exe nicht im Archiv gefunden.' }
  New-Item -ItemType Directory -Force 'C:\Program Files\restic' | Out-Null
  Copy-Item $rexe.FullName 'C:\Program Files\restic\restic.exe' -Force
  Remove-Item -Recurse -Force $tmp
  & icacls.exe 'C:\Program Files\restic' /reset /T /C /Q | Out-Null
  Write-Host "Pruefsumme ok, installiert: C:\Program Files\restic\restic.exe"
}

# Backup-Ordner: nur Administratoren, SYSTEM und der lokale Dienst
New-Item -ItemType Directory -Force $Ordner | Out-Null
& icacls.exe $Ordner /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' "${lokalerDienst}:(OI)(CI)M" /Q | Out-Null
Copy-Item "$hier\.htpasswd" "$Ordner\.htpasswd" -Force
& icacls.exe "$Ordner\.htpasswd" /inheritance:r /grant:r '*S-1-5-32-544:(F)' '*S-1-5-18:(F)' "${lokalerDienst}:(R)" /Q | Out-Null

# Firewall: nur der Tiny
Get-NetFirewallRule -DisplayName 'Skeison-Backup' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName 'Skeison-Backup' -Description 'restic rest-server fuer das Backup des Tiny (hosting/README.md)' `
  -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -RemoteAddress $TinyAdresse -Program $prog -Profile Any | Out-Null

# Aufgabe: beim Start von Windows, als lokaler Dienst, bei Absturz neu starten
$arg = "--path `"$Ordner`" --listen :$Port --append-only --private-repos --htpasswd-file `"$Ordner\.htpasswd`""
$a = New-ScheduledTaskAction -Execute $prog -Argument $arg -WorkingDirectory $Ordner
$t = New-ScheduledTaskTrigger -AtStartup
$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew
$p = New-ScheduledTaskPrincipal -UserId 'S-1-5-19' -LogonType ServiceAccount
Register-ScheduledTask -TaskName 'Backup-Server' -TaskPath '\Skeison\' -InputObject (New-ScheduledTask -Action $a -Trigger $t -Settings $s -Principal $p `
  -Description 'restic rest-server fuer das Backup des Tiny (nur anhaengen)') -Force -ErrorAction Stop | Out-Null
$aufgabe = Get-ScheduledTask | Where-Object { $_.TaskPath -eq '\Skeison\' -and $_.TaskName -eq 'Backup-Server' }
Start-ScheduledTask -InputObject $aufgabe
Start-Sleep 3

# Probe: ohne Zugang muss 401 kommen
$status = 0
try { $r = [Net.HttpWebRequest]::Create("http://127.0.0.1:$Port/tiny-backup/config"); $r.Timeout = 5000; $r.GetResponse().Close(); $status = 200 }
catch { $x = $_.Exception; while ($x.InnerException -and -not ($x -is [Net.WebException])) { $x = $x.InnerException }; if ($x.Response) { $status = [int]$x.Response.StatusCode } }
if ($status -eq 401) { Write-Host "rest-server laeuft auf Port $Port (verlangt Anmeldung). Backup-Ordner: $Ordner" }
else { Write-Warning "Unerwartete Antwort ($status). Aufgabe pruefen: Get-ScheduledTask | Where-Object TaskPath -eq '\Skeison\' | Get-ScheduledTaskInfo" }
Write-Host 'Hinweis: Schlaeft oder ruht dieser Rechner, wartet der Tiny und sichert beim naechsten Mal (alle 2 Stunden ein Versuch).'
