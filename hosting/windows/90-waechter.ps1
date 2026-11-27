# Phase 6: Waechter einrichten (hosting/README.md). Als Administrator, nach jeder Aenderung an waechter.ps1 erneut.
# Kopiert hosting\waechter.ps1 nach C:\srv\skeison\bin, legt geheim\waechter.env an (falls noch nicht da; nur
# Administratoren und SYSTEM, nicht skeison) und die Aufgabe \Skeison\Waechter (alle 5 Minuten, als SYSTEM).
# Warum SYSTEM: Der Waechter liest Dienste, Aufgaben, SSD-Zustand und Ereignisprotokoll und schreibt nur nach
# logs\. Das Skript liegt in bin\ (nur Administratoren duerfen schreiben). Als skeison braeuchte die Aufgabe ein
# Kennwort, und skeison duerfte dann auch die Ping-Adresse lesen.
[CmdletBinding()]
param([string]$Wurzel = 'C:\srv\skeison', [switch]$OhneAufgabe)
$ErrorActionPreference = 'Stop'

$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$quelle = Resolve-Path (Join-Path $hier '..')
Copy-Item "$quelle\waechter.ps1" "$Wurzel\bin\waechter.ps1" -Force
& icacls.exe "$Wurzel\bin\waechter.ps1" /reset /Q | Out-Null   # erbt die Rechte von bin
Write-Host "waechter.ps1 nach $Wurzel\bin kopiert."

$envDatei = "$Wurzel\geheim\waechter.env"
if (-not (Test-Path $envDatei)) {
  $vorlage = @(
    '# Waechter (hosting/README.md, Phase 6). Nur Administratoren und SYSTEM duerfen diese Datei lesen.',
    '# Ping-Adresse aus healthchecks.io (Check anlegen: Period 5 Minuten, Grace 15 Minuten), z. B.',
    '# HEALTHCHECK_URL=https://hc-ping.com/<uuid>',
    'HEALTHCHECK_URL=',
    '# Ab Phase 5: oeffentliche Adresse, die von hier aus durch den Tunnel erreichbar sein muss',
    'OEFFENTLICH_URL='
  )
  [IO.File]::WriteAllText($envDatei, (($vorlage -join "`r`n") + "`r`n"), (New-Object Text.UTF8Encoding($false)))
  Write-Host "Vorlage $envDatei angelegt."
}
& icacls.exe $envDatei /inheritance:r /grant:r '*S-1-5-32-544:(F)' '*S-1-5-18:(F)' /Q | Out-Null
& icacls.exe $envDatei /setowner '*S-1-5-32-544' /Q | Out-Null

if ($OhneAufgabe) { return }
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$a = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$Wurzel\bin\waechter.ps1`"" -WorkingDirectory "$Wurzel\logs"
$t = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(3) -RepetitionInterval (New-TimeSpan -Minutes 5)
$s = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 4) -StartWhenAvailable `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$p = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount
$neu = New-ScheduledTask -Action $a -Trigger $t -Settings $s -Principal $p -Description 'Skeison Web: Betrieb pruefen, Stand in logs\waechter-status.txt (hosting/README.md, Phase 6)'
Register-ScheduledTask -TaskName 'Waechter' -TaskPath '\Skeison\' -InputObject $neu -Force -ErrorAction Stop | Out-Null
$auf = Get-ScheduledTask | Where-Object { $_.TaskPath -eq '\Skeison\' -and $_.TaskName -eq 'Waechter' }
Start-ScheduledTask -InputObject $auf
Write-Host 'Aufgabe \Skeison\Waechter angelegt (alle 5 Minuten, als SYSTEM) und einmal gestartet.'
Write-Host "Stand: Get-Content $Wurzel\logs\waechter-status.txt   Ping-Adresse eintragen: notepad $envDatei"
