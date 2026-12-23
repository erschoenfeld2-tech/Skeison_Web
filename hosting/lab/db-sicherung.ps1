# Naechtliche Sicherung der Live-Datenbank (Supabase, Free-Plan: keine eigenen Sicherungen) auf tiny-lab.
# pg_dump laeuft direkt in restic; auf der Platte liegt nie eine unverschluesselte Kopie. Nur lesend auf der Live-DB.
#   db-sicherung.ps1 -Einrichten   einmal, als Administrator: fragt Zugang und Kennwort ab, legt Ordner und Aufgabe an
#   db-sicherung.ps1               sichern (Aufgabe \Skeison\DB-Sicherung, taeglich 03:40, unter SYSTEM)
#   db-sicherung.ps1 -Pruefen      letzten Stand auflisten und das Archiv pruefen
# Wiederherstellen (in eine leere Datenbank, nie einfach ueber die Live-DB):
#   restic -r C:\SkeisonBackup\supabase dump latest /skeison.sql > skeison.sql
# Enthalten: Schemas public, private, auth (Konten) und storage (nur die Liste der Dateien, nicht die Bilder selbst).
# Voraussetzung: PostgreSQL-Client (pg_dump) in der Hauptversion der Datenbank oder neuer, restic.
[CmdletBinding()]
param([switch]$Einrichten, [switch]$Pruefen,
  [string]$Ordner = 'C:\ProgramData\skeison-dbsicherung',
  [string]$Ziel = 'C:\SkeisonBackup\supabase',
  [string]$Restic = 'C:\Program Files\restic\restic.exe',
  [string]$PgDump = '')
$ErrorActionPreference = 'Stop'
$utf8 = New-Object Text.UTF8Encoding($false)
$env_ = Join-Path $Ordner 'db.env'
$log = Join-Path $Ordner 'sicherung.log'
function Log([string]$t) { [IO.File]::AppendAllText($log, ('{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $t) + "`r`n", $utf8) }
if (-not $PgDump) {
  $PgDump = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' -ErrorAction SilentlyContinue |
    Sort-Object { [int]($_.Directory.Parent.Name -replace '\D', '') } | Select-Object -Last 1 -ExpandProperty FullName
}
if (-not (Test-Path $Restic)) { throw "restic fehlt: $Restic" }

if ($Einrichten) {
  if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Bitte als Administrator starten.' }
  if (-not $PgDump) { throw 'pg_dump fehlt: PostgreSQL-Client installieren (Installer von postgresql.org, nur "Command Line Tools").' }
  function Klartext($s) { [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
  Write-Host 'Supabase-Dashboard > Connect > Session pooler (Port 5432):'
  $h = Read-Host 'Host (aws-...pooler.supabase.com)'
  $u = Read-Host 'Benutzer (postgres.<projekt>)'
  $p = Klartext (Read-Host 'Datenbank-Passwort' -AsSecureString)
  $k = Klartext (Read-Host 'Neues Kennwort fuer die Sicherung (mindestens 16 Zeichen, auch in den Passwort-Manager)' -AsSecureString)
  if ($k.Length -lt 16) { throw 'Kennwort zu kurz.' }
  New-Item -ItemType Directory -Force $Ordner, $Ziel | Out-Null
  & icacls.exe $Ordner /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' /Q | Out-Null
  [IO.File]::WriteAllText($env_, "PGHOST=$h`r`nPGPORT=5432`r`nPGUSER=$u`r`nPGDATABASE=postgres`r`nPGSSLMODE=require`r`nPGPASSWORD=$p`r`nRESTIC_PASSWORD=$k`r`n", $utf8)
  Copy-Item $PSCommandPath (Join-Path $Ordner 'db-sicherung.ps1') -Force
  $a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$Ordner\db-sicherung.ps1`"" -WorkingDirectory $Ordner
  $s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 20)
  Register-ScheduledTask -TaskPath '\Skeison\' -TaskName 'DB-Sicherung' -Action $a -Settings $s -Trigger (New-ScheduledTaskTrigger -Daily -At '03:40') `
    -Principal (New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount) -Force | Out-Null
  Write-Host 'Eingerichtet. Jetzt einmal ohne Schalter starten und danach mit -Pruefen ansehen.'
  return
}

# Zugang nur in die Umgebung dieses Laufs, nie auf die Befehlszeile und nie ins Protokoll
foreach ($z in [IO.File]::ReadAllLines($env_)) { if ($z -match '^(PG[A-Z]+|RESTIC_PASSWORD)=(.*)$') { [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process') } }
$env:RESTIC_REPOSITORY = $Ziel
function Restic { $ErrorActionPreference = 'Continue'; $script:aus = & $Restic @args 2>&1 | ForEach-Object { "$_" }; $LASTEXITCODE }

if ($Pruefen) { [void](Restic snapshots --latest 5); $aus; $c = Restic check -q; $aus; if ($c) { throw 'Archiv fehlerhaft' }; 'Archiv in Ordnung.'; return }

if (-not $PgDump) { Log 'FEHLER: pg_dump fehlt'; exit 1 }
if (-not (Test-Path (Join-Path $Ziel 'config'))) { if (Restic init -q) { Log "FEHLER: Archiv anlegen: $($aus -join ' ')"; exit 1 } }
# --stdin-from-command: scheitert pg_dump, entsteht kein (halber) Stand
$c = Restic backup -q --tag skeison-db --stdin-filename skeison.sql --stdin-from-command '--' $PgDump --no-password --quote-all-identifiers --schema=public --schema=private --schema=auth --schema=storage
if ($c) { Log "FEHLER: Sicherung (Code $c): $(($aus | Select-Object -Last 4) -join ' | ')"; exit 1 }
$c = Restic forget -q --tag skeison-db --keep-daily 14 --keep-weekly 8 --keep-monthly 6 --prune
if ($c) { Log "Hinweis: Aufraeumen (Code $c): $(($aus | Select-Object -Last 2) -join ' | ')" }
[IO.File]::WriteAllText((Join-Path $Ordner 'zuletzt.txt'), (Get-Date).ToString('o'), $utf8)   # liest pruefer.ps1
Log 'Sicherung ok'
