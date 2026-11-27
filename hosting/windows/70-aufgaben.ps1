# Phase 3: Build- und Deploy-Skripte installieren, .env-Vorlage, geplante Aufgaben (hosting/README.md). Als Administrator.
#   .\70-aufgaben.ps1               Skripte nach C:\srv\skeison\bin kopieren, Aufgaben anlegen bzw. erneuern
#   .\70-aufgaben.ps1 -OhneAufgaben nur Skripte und .env-Vorlage (z. B. zum Testen)
# Aufgaben laufen als skeison mit S4U (kein gespeichertes Passwort, kein Netzlaufwerk; Internet geht):
#   Skeison-Staging-Auto   alle 2 Minuten   deploy auto    neuer Commit auf main -> Staging
#   Skeison-Daten          alle 6 Stunden   deploy daten   Daten fuer prod und staging neu abrufen (xx:17 wie pages.yml)
# Die Skripte unter bin\ darf skeison nur lesen: Wer den Dienst uebernimmt, kann seine eigenen Ablaeufe nicht aendern.
[CmdletBinding()]
param([string]$Wurzel = 'C:\srv\skeison', [string]$Dienstkonto = 'skeison', [switch]$OhneAufgaben)
$ErrorActionPreference = 'Stop'

$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$quelle = Resolve-Path (Join-Path $hier '..')
$bash = 'C:\Program Files\Git\bin\bash.exe'
if (-not (Test-Path $bash)) { throw "$bash fehlt (Git for Windows)." }

# 1. Ordner und Rechte, dann Skripte (Zeilenenden LF, sonst stolpert bash ueber \r)
& "$hier\50-verzeichnisse.ps1" -Wurzel $Wurzel -Dienstkonto $Dienstkonto | Out-Null
foreach ($f in 'build.sh', 'deploy.sh') {
  $t = [IO.File]::ReadAllText("$quelle\$f") -replace "`r`n", "`n"
  [IO.File]::WriteAllText("$Wurzel\bin\$f", $t, (New-Object Text.UTF8Encoding($false)))
}
Copy-Item "$quelle\deploy.cmd" "$Wurzel\bin\deploy.cmd" -Force
Write-Host "Skripte nach $Wurzel\bin kopiert."

# 2. .env aus der Vorlage, nur wenn noch keine da ist (Inhalt fuellst du selbst aus)
$env_ = "$Wurzel\geheim\.env"
if (-not (Test-Path $env_)) {
  Copy-Item "$quelle\env.vorlage" $env_
  Write-Host "Vorlage angelegt: $env_  (selbst ausfuellen, z. B. notepad $env_ in einer Administrator-Sitzung)"
}
& "$hier\50-verzeichnisse.ps1" -Wurzel $Wurzel -Dienstkonto $Dienstkonto | Out-Null   # Rechte der .env

# 3. Verlauf fuer Rollback mit dem aktuellen Stand beginnen
foreach ($u in 'prod', 'staging') {
  $v = "$Wurzel\logs\verlauf-$u.txt"
  $id = (Get-Content "$Wurzel\caddy\aktiv\$u.caddy" -ErrorAction SilentlyContinue) -replace '^root \* .*/releases/', ''
  if (-not (Test-Path $v) -and $id -and $id -ne '_leer') { Set-Content $v ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $id) -Encoding ASCII }
}
if ($OhneAufgaben) { return }

# 4. Aufgaben
$wer = New-ScheduledTaskPrincipal -UserId "$env:COMPUTERNAME\$Dienstkonto" -LogonType S4U -RunLevel Limited
function Neue-Aufgabe($name, $befehl, $ausloeser, $grenze, $text) {
  $a = New-ScheduledTaskAction -Execute $bash -Argument "`"$Wurzel\bin\deploy.sh`" $befehl" -WorkingDirectory "$Wurzel\logs"
  $s = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit $grenze -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $name -TaskPath '\Skeison\' -Action $a -Trigger $ausloeser -Principal $wer -Settings $s `
    -Description $text -Force -ErrorAction Stop | Out-Null
  Write-Host "Aufgabe \Skeison\$name angelegt."
}
$alle2 = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 2)
Neue-Aufgabe 'Staging-Auto' 'auto' $alle2 (New-TimeSpan -Minutes 30) 'Neuer Commit auf main -> Staging (hosting/README.md)'
$alle6 = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(17) -RepetitionInterval (New-TimeSpan -Hours 6)
Neue-Aufgabe 'Daten' 'daten' $alle6 (New-TimeSpan -Hours 1) 'Daten fuer prod und staging neu abrufen (hosting/README.md)'
Get-ScheduledTask | Where-Object TaskPath -eq '\Skeison\' | Get-ScheduledTaskInfo | Select-Object TaskName, NextRunTime, LastRunTime, LastTaskResult | Format-Table -AutoSize
