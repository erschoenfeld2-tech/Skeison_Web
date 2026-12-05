# Sicherheitsnetz fuer Aenderungen an SSH und Firewall (hosting/README.md, Phase 1).
#   -Sichern        sichert Firewall (netsh-Export) und sshd_config nach C:\srv\skeison\backup\rueckfall\<zeit>\
#   -Scharf <min>   plant eine einmalige Aufgabe als SYSTEM, die nach <min> Minuten die letzte Sicherung zurueckspielt
#   -Entschaerfen   loescht diese Aufgabe (erst, wenn der Zugang nach der Aenderung getestet ist)
#   -Jetzt          spielt die letzte Sicherung sofort zurueck
#   -Ordner <pfad>  statt der letzten eine bestimmte Sicherung verwenden
# Muss als Administrator laufen. Die Skripte 30-ssh.ps1 und 40-firewall.ps1 rufen -Sichern und -Scharf selbst auf.
[CmdletBinding()]
param([switch]$Sichern, [int]$Scharf = 0, [switch]$Entschaerfen, [switch]$Jetzt, [string]$Ordner)
$ErrorActionPreference = 'Stop'

$Basis = 'C:\srv\skeison\backup\rueckfall'
$Aufgabe = 'Skeison-Rueckfall'
$SshdConfig = 'C:\ProgramData\ssh\sshd_config'

function Ordner-Anlegen {
  if (-not (Test-Path $Basis)) {
    New-Item -ItemType Directory -Force $Basis | Out-Null
    # Nur Administratoren und SYSTEM
    icacls 'C:\srv\skeison\backup' /inheritance:r /grant '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' | Out-Null
  }
}

function Letzte-Sicherung {
  if ($Ordner) { return $Ordner }
  $f = Join-Path $Basis 'letzte.txt'
  if (-not (Test-Path $f)) { throw 'Keine Sicherung vorhanden (zuerst -Sichern).' }
  return (Get-Content $f -TotalCount 1).Trim()
}

if ($Sichern) {
  Ordner-Anlegen
  $ziel = Join-Path $Basis (Get-Date -Format 'yyyyMMdd-HHmmss')
  New-Item -ItemType Directory -Force $ziel | Out-Null
  netsh advfirewall export (Join-Path $ziel 'firewall.wfw') | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Firewall-Export fehlgeschlagen.' }
  Copy-Item $SshdConfig (Join-Path $ziel 'sshd_config')
  # Zurueckspielen als eigenes Skript, damit die geplante Aufgabe nichts aus dem Repo braucht
  $log = Join-Path $ziel 'zurueck.log'
  @"
# Automatisch erzeugt von hosting/windows/rueckfall.ps1
Start-Transcript -Path '$log' -Append | Out-Null
netsh advfirewall import '$ziel\firewall.wfw'
Copy-Item '$ziel\sshd_config' '$SshdConfig' -Force
Restart-Service sshd
Unregister-ScheduledTask -TaskName '$Aufgabe' -Confirm:`$false -ErrorAction SilentlyContinue
Stop-Transcript | Out-Null
"@ | Set-Content -Path (Join-Path $ziel 'zurueck.ps1') -Encoding ASCII
  Set-Content -Path (Join-Path $Basis 'letzte.txt') -Value $ziel -Encoding ASCII
  Write-Host "Gesichert: $ziel"
}

if ($Scharf -gt 0) {
  $q = Letzte-Sicherung
  $zeit = (Get-Date).AddMinutes($Scharf)
  $akt = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$q\zurueck.ps1`""
  $ausl = New-ScheduledTaskTrigger -Once -At $zeit
  $wer = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  $einst = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  Register-ScheduledTask -TaskName $Aufgabe -Action $akt -Trigger $ausl -Principal $wer -Settings $einst -Force | Out-Null
  Write-Host ("Rueckfall scharf: um {0:HH:mm} wird {1} zurueckgespielt. Nach erfolgreichem Test: rueckfall.ps1 -Entschaerfen" -f $zeit, $q)
}

if ($Entschaerfen) {
  if (Get-ScheduledTask -TaskName $Aufgabe -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $Aufgabe -Confirm:$false
    Write-Host 'Rueckfall entschaerft, die Aenderung bleibt.'
  } else { Write-Host 'Kein Rueckfall geplant (schon ausgefuehrt oder entschaerft).' }
}

if ($Jetzt) {
  $q = Letzte-Sicherung
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$q\zurueck.ps1"
  Write-Host "Zurueckgespielt: $q"
}
