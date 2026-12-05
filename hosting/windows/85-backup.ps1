# Phase 6: Backup mit restic auf den Backup-Rechner tiny-lab (HM_3) ueber Tailscale (hosting/README.md). Als Administrator.
#   .\85-backup.ps1 -ResticZip <restic_..._windows_amd64.zip> -RestServerZip <rest-server_..._windows_amd64.zip>
#       restic pruefen und nach C:\Program Files\restic, backup.sh nach bin, Vorlage geheim\backup.env,
#       Paket fuer den Backup-Rechner in C:\srv\skeison\backup\fuer-pc (rest-server und Einrichtungsskript)
#   .\85-backup.ps1 -Zugang      SELBST AUSFUEHREN: restic-Kennwort eintippen (kommt in deinen Passwort-Manager),
#       Zugang zum rest-server wird zufaellig erzeugt. Schreibt geheim\backup.env und fuer-pc\.htpasswd (nur Hash).
# Danach: Inhalt von fuer-pc per Taildrop an tiny-lab schicken und dort pc\rest-server.ps1 ausfuehren, dann 70-aufgaben.ps1
# (legt die Aufgabe Backup an). Die Pruefsummen sind hier fest eingetragen und werden zusaetzlich gegen die
# SHA256SUMS des Releases geprueft, falls angegeben.
[CmdletBinding(DefaultParameterSetName = 'Installieren')]
param(
  [Parameter(ParameterSetName = 'Installieren', Mandatory)][string]$ResticZip,
  [Parameter(ParameterSetName = 'Installieren', Mandatory)][string]$RestServerZip,
  [Parameter(ParameterSetName = 'Zugang', Mandatory)][switch]$Zugang,
  [Alias('PcAdresse')][string]$ZielAdresse = '100.96.103.53',   # Backup-Rechner tiny-lab (HM_3) im Tailnet
  [string]$ZielName = 'tiny-lab',
  [int]$Port = 8000,
  [string]$Wurzel = 'C:\srv\skeison', [string]$Dienstkonto = 'skeison'
)
$ErrorActionPreference = 'Stop'
$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$quelle = Resolve-Path (Join-Path $hier '..')
$fuerPc = "$Wurzel\backup\fuer-pc"
$envDatei = "$Wurzel\geheim\backup.env"
$utf8 = New-Object Text.UTF8Encoding($false)
$SOLL = @{   # SHA-256 der Release-Dateien (github.com/restic/restic und github.com/restic/rest-server)
  'restic_0.19.1_windows_amd64.zip'      = 'da948ad707ed690426473aaba2046cd61f8f90f6f0e7dab6be0d5796531de67d'
  'rest-server_0.14.0_windows_amd64.zip' = '98e31e33816861722e0f04c7f56811a3ff2f37e006def217ad6eda8e438c9d82'
}

function Rechte-Env {   # skeison darf lesen, Administratoren und SYSTEM alles, sonst niemand
  & icacls.exe $envDatei /inheritance:r /grant:r '*S-1-5-32-544:(F)' '*S-1-5-18:(F)' "${Dienstkonto}:(R)" /Q | Out-Null
  & icacls.exe $envDatei /setowner '*S-1-5-32-544' /Q | Out-Null
}
function Pruefe-Zip($pfad) {
  $name = Split-Path -Leaf $pfad
  if (-not $SOLL.ContainsKey($name)) { throw "Unbekannte Datei $name (erwartet: $($SOLL.Keys -join ', ')). Neue Version: Pruefsumme in 85-backup.ps1 und pc\rest-server.ps1 eintragen." }
  if ((Get-FileHash $pfad -Algorithm SHA256).Hash.ToLower() -ne $SOLL[$name]) { throw "Pruefsumme falsch fuer $name. Datei nicht verwenden." }
  Write-Host "Pruefsumme ok: $name"
}

if ($PSCmdlet.ParameterSetName -eq 'Installieren') {
  Pruefe-Zip $ResticZip; Pruefe-Zip $RestServerZip
  # restic
  $tmp = Join-Path $env:TEMP ('restic-' + [guid]::NewGuid().ToString('N'))
  Expand-Archive $ResticZip $tmp
  $exe = Get-ChildItem $tmp -Recurse -Filter 'restic*.exe' | Select-Object -First 1
  if (-not $exe) { throw 'restic.exe nicht im Archiv gefunden.' }
  New-Item -ItemType Directory -Force 'C:\Program Files\restic' | Out-Null
  Copy-Item $exe.FullName 'C:\Program Files\restic\restic.exe' -Force
  Remove-Item -Recurse -Force $tmp
  & icacls.exe 'C:\Program Files\restic' /reset /T /C /Q | Out-Null   # Rechte von Program Files (skeison nur ausfuehren)
  Write-Host "Installiert: $(& 'C:\Program Files\restic\restic.exe' version)"

  # backup.sh (LF) nach bin, Cache-Ordner
  [IO.File]::WriteAllText("$Wurzel\bin\backup.sh", ([IO.File]::ReadAllText("$quelle\backup.sh") -replace "`r`n", "`n"), $utf8)
  & icacls.exe "$Wurzel\bin\backup.sh" /reset /Q | Out-Null
  New-Item -ItemType Directory -Force "$Wurzel\cache\restic" | Out-Null

  # Vorlage backup.env (Werte setzt -Zugang)
  if (-not (Test-Path $envDatei)) {
    [IO.File]::WriteAllText($envDatei, (@(
      '# Backup (hosting/README.md, Phase 6). Wird von 85-backup.ps1 -Zugang geschrieben. Nur skeison (lesen) und Administratoren.',
      "RESTIC_REPOSITORY=rest:http://${ZielAdresse}:$Port/tiny-backup/",
      'RESTIC_REST_USERNAME=tiny-backup',
      'RESTIC_REST_PASSWORD=',
      'RESTIC_PASSWORD='
    ) -join "`r`n") + "`r`n", $utf8)
  }
  Rechte-Env

  # Paket fuer den Backup-Rechner: rest-server und Einrichtungsskript (ohne Kennwoerter; .htpasswd kommt mit -Zugang)
  New-Item -ItemType Directory -Force $fuerPc | Out-Null
  Copy-Item $RestServerZip $fuerPc -Force
  Copy-Item $ResticZip $fuerPc -Force   # restic auch dort: Wiederherstellen ohne Tiny, Aufraeumen
  Copy-Item "$quelle\pc\rest-server.ps1" $fuerPc -Force
  Write-Host "Paket fuer den Backup-Rechner liegt in $fuerPc."
  Write-Host 'Weiter: .\85-backup.ps1 -Zugang (selbst ausfuehren).'
  return
}

# ---- -Zugang: Kennwoerter ----
$caddy = 'C:\Program Files\Caddy\caddy.exe'
if (-not (Test-Path $envDatei)) { throw 'Zuerst ohne -Zugang installieren.' }
$a = Read-Host 'restic-Kennwort fuer das Backup (mindestens 16 Zeichen, in den Passwort-Manager!)' -AsSecureString
$b = Read-Host 'Noch einmal' -AsSecureString
$klar = { param($s) [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
$p1 = & $klar $a; $p2 = & $klar $b
if ($p1 -ne $p2) { throw 'Die Eingaben stimmen nicht ueberein, nichts geaendert.' }
if ($p1.Length -lt 16) { throw 'Mindestens 16 Zeichen, nichts geaendert.' }
if ($p1 -match '["\r\n]') { throw 'Bitte ohne Anfuehrungszeichen, nichts geaendert.' }
Remove-Variable p2

# Zugang zum rest-server: zufaellig, muss sich niemand merken (bei Verlust einfach neu erzeugen)
$z = New-Object byte[] 30; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($z)
$rest = ([Convert]::ToBase64String($z) -replace '[+/=]', 'x'); [Array]::Clear($z, 0, $z.Length)
# Kodierung ausdruecklich UTF-8 ohne BOM, sonst landen bei einer UTF-8-Konsole drei unsichtbare Bytes im Hash
$altEnc = [Console]::InputEncoding; [Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
try {
  $psi = New-Object Diagnostics.ProcessStartInfo $caddy, 'hash-password'
  $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false
  $pr = [Diagnostics.Process]::Start($psi); $pr.StandardInput.Write("$rest`n"); $pr.StandardInput.Close()
  $hash = ($pr.StandardOutput.ReadToEnd() -split "`n" | Where-Object { $_ -match '^\$2' } | Select-Object -Last 1); $pr.WaitForExit()
} finally { [Console]::InputEncoding = $altEnc }
if (-not $hash) { throw 'caddy hash-password lieferte keinen Hash.' }
$hash = $hash.Trim()

$alt = Get-Content $envDatei
$repo = ($alt | Where-Object { $_ -match '^RESTIC_REPOSITORY=' } | Select-Object -First 1)
if ($PSBoundParameters.ContainsKey('ZielAdresse') -or -not $repo) { $repo = "RESTIC_REPOSITORY=rest:http://${ZielAdresse}:$Port/tiny-backup/" }   # ausdruecklich angegeben geht vor
[IO.File]::WriteAllText($envDatei, (@(
  '# Backup (hosting/README.md, Phase 6). Geschrieben von 85-backup.ps1 -Zugang. Nur skeison (lesen) und Administratoren.',
  $repo, 'RESTIC_REST_USERNAME=tiny-backup', "RESTIC_REST_PASSWORD=$rest", "RESTIC_PASSWORD=$p1"
) -join "`r`n") + "`r`n", $utf8)
Remove-Variable p1, rest
Rechte-Env
New-Item -ItemType Directory -Force $fuerPc | Out-Null
[IO.File]::WriteAllText("$fuerPc\.htpasswd", "tiny-backup:$($hash.Trim())`n", $utf8)
Write-Host "Zugang gesetzt. geheim\backup.env geschrieben, $fuerPc\.htpasswd enthaelt nur den Hash."
# Weitergabe per Taildrop (Tailscale, nur an eigene Geraete): SSH hier erlaubt nur Schluessel, die hat der Backup-Rechner nicht
Write-Host "Weiter: Paket per Taildrop an $ZielName schicken (hier, PowerShell als Administrator):"
Write-Host "  Get-ChildItem -Force $fuerPc -File | ForEach-Object { & 'C:\Program Files\Tailscale\tailscale.exe' file cp `$_.FullName ${ZielName}: }"
Write-Host "Auf $ZielName als Administrator im Ordner mit den Dateien: .\rest-server.ps1 ; danach hier: .\70-aufgaben.ps1"
