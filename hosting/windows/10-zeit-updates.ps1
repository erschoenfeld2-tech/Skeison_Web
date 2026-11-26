# Phase 1: Zeitsynchronisation, Windows Update und Energie (hosting/README.md). Als Administrator ausfuehren.
# Kann beliebig oft laufen, setzt immer denselben Zustand.
#   Zeit:     w32time startet automatisch, Abgleich stuendlich mit pool.ntp.org (Rueckfall time.windows.com)
#   Updates:  automatisch laden und taeglich um 03:00 installieren, Neustart dann ohne Rueckfrage,
#             Nutzungszeit 07:00 bis 01:00 (kein Neustart in dieser Zeit ausserhalb des Termins),
#             Updates fuer weitere Microsoft-Produkte, Defender-Signaturen sofort
#   Energie:  kein Standby, kein Ruhezustand am Netz
[CmdletBinding()]
param([int]$InstallStunde = 3)
$ErrorActionPreference = 'Stop'

function Setze-Reg($pfad, $name, $wert) {
  if (-not (Test-Path $pfad)) { New-Item -Path $pfad -Force | Out-Null }
  New-ItemProperty -Path $pfad -Name $name -Value $wert -PropertyType DWord -Force | Out-Null
}

# --- Zeit ---
Set-Service w32time -StartupType Automatic
if ((Get-Service w32time).Status -ne 'Running') { Start-Service w32time }
# 0x9 = Client-Modus mit festem Intervall (SpecialPollInterval)
w32tm /config /manualpeerlist:"0.de.pool.ntp.org,0x9 1.de.pool.ntp.org,0x9 2.de.pool.ntp.org,0x9 time.windows.com,0x9" /syncfromflags:manual /update | Out-Null
Setze-Reg 'HKLM:\SYSTEM\CurrentControlSet\Services\W32Time\TimeProviders\NtpClient' 'SpecialPollInterval' 3600
Restart-Service w32time
Start-Sleep -Seconds 2
w32tm /resync /force | Out-Null
Write-Host 'Zeit:'; w32tm /query /status | Select-String -Pattern 'Quelle|Source|Letzte|Last' | ForEach-Object { '  ' + $_.Line.Trim() }

# --- Windows Update (Richtlinie "Automatische Updates konfigurieren", Option 4) ---
$wu = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate'
$au = "$wu\AU"
Setze-Reg $au 'NoAutoUpdate' 0
Setze-Reg $au 'AUOptions' 4                 # automatisch laden und zum Termin installieren
Setze-Reg $au 'ScheduledInstallDay' 0       # jeden Tag
Setze-Reg $au 'ScheduledInstallTime' $InstallStunde
Setze-Reg $au 'AllowMUUpdateService' 1      # auch andere Microsoft-Produkte
Setze-Reg $au 'AlwaysAutoRebootAtScheduledTime' 1
Setze-Reg $au 'AlwaysAutoRebootAtScheduledTimeMinutes' 15
Setze-Reg $wu 'SetActiveHours' 1
Setze-Reg $wu 'ActiveHoursStart' 7
Setze-Reg $wu 'ActiveHoursEnd' 1
Write-Host "Windows Update: taeglich um ${InstallStunde}:00, Nutzungszeit 07:00-01:00"

# Defender-Signaturen jetzt aktualisieren und nach Updates suchen lassen
try { Update-MpSignature -ErrorAction Stop; Write-Host 'Defender-Signaturen aktualisiert' } catch { Write-Warning "Defender-Update: $_" }
try { Start-Process -FilePath "$env:SystemRoot\System32\UsoClient.exe" -ArgumentList 'StartScan' -WindowStyle Hidden } catch { Write-Warning "Update-Suche: $_" }

# --- Energie: Server schlaeft nie ---
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
Write-Host 'Energie: kein Standby/Ruhezustand am Netz'
