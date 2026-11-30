# Phase 6: Alarm ueber ntfy auf tiny-lab vorbereiten (hosting/README.md). Als Administrator.
#   .\92-ntfy.ps1 -NtfyZip <ntfy_2.37.2_windows_amd64.zip>
# Erzeugt einen zufaelligen Zugang fuer den Waechter (Konto waechter, darf nur senden) und traegt ihn in
# geheim\waechter.env ein (NTFY_URL, NTFY_BENUTZER, NTFY_KENNWORT; andere Eintraege bleiben). Das Kennwort wird nie
# angezeigt; ins Paket fuer tiny-lab (C:\srv\skeison\ntfy\fuer-lab) kommt nur sein bcrypt-Hash, dazu ntfy und die
# Skripte aus hosting/lab. Erneut ausfuehren erzeugt einen neuen Zugang (dann auf tiny-lab neu einrichten).
# Danach: Paket per Taildrop an tiny-lab, dort ntfy-einrichten.ps1.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$NtfyZip, [string]$ZielAdresse = '100.96.103.53', [string]$ZielName = 'tiny-lab',
  [int]$Port = 8090, [string]$Wurzel = 'C:\srv\skeison')
$ErrorActionPreference = 'Stop'
$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$quelle = Resolve-Path (Join-Path $hier '..')
$soll = @{ 'ntfy_2.37.2_windows_amd64.zip' = '72a1ad4f8976ee9986a77670d68e3d58a5b9a6b9fbbcaf43fc6dd24255b2d44c' }
$caddy = 'C:\Program Files\Caddy\caddy.exe'
$envDatei = "$Wurzel\geheim\waechter.env"
$paket = "$Wurzel\ntfy\fuer-lab"
$utf8 = New-Object Text.UTF8Encoding($false)

$name = Split-Path -Leaf $NtfyZip
if (-not $soll.ContainsKey($name)) { throw "Unbekannte Datei $name. Neue Version: Pruefsumme hier und in hosting/lab/ntfy-einrichten.ps1 eintragen." }
if ((Get-FileHash $NtfyZip -Algorithm SHA256).Hash.ToLower() -ne $soll[$name]) { throw "Pruefsumme falsch fuer $name. Datei nicht verwenden." }
Write-Host "Pruefsumme ok: $name"
if (-not (Test-Path $envDatei)) { throw 'geheim\waechter.env fehlt, zuerst 90-waechter.ps1.' }

# Zufaelliger Zugang und sein Hash (stdin ausdruecklich ohne BOM, siehe 65-staging-passwort.ps1)
$z = New-Object byte[] 30; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($z)
$kw = ([Convert]::ToBase64String($z) -replace '[+/=]', 'x'); [Array]::Clear($z, 0, $z.Length)
$altEnc = [Console]::InputEncoding; [Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
try {
  $psi = New-Object Diagnostics.ProcessStartInfo $caddy, 'hash-password'
  $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false
  $pr = [Diagnostics.Process]::Start($psi); $pr.StandardInput.Write("$kw`n"); $pr.StandardInput.Close()
  $hash = ($pr.StandardOutput.ReadToEnd() -split "`n" | Where-Object { $_ -match '^\$2' } | Select-Object -Last 1); $pr.WaitForExit()
} finally { [Console]::InputEncoding = $altEnc }
if (-not $hash) { throw 'caddy hash-password lieferte keinen Hash.' }

# waechter.env: NTFY_* ersetzen, Rest behalten (Rechte der Datei bleiben, nur Administratoren und SYSTEM)
$zeilen = @(Get-Content $envDatei | Where-Object { $_ -notmatch '^\s*NTFY_(URL|BENUTZER|KENNWORT)\s*=' })
$zeilen += "NTFY_URL=http://${ZielAdresse}:$Port", 'NTFY_BENUTZER=waechter', "NTFY_KENNWORT=$kw"
[IO.File]::WriteAllText($envDatei, ($zeilen -join "`r`n") + "`r`n", $utf8)
Remove-Variable kw

# Paket fuer tiny-lab
New-Item -ItemType Directory -Force $paket | Out-Null
Copy-Item $NtfyZip $paket -Force
Copy-Item "$quelle\lab\ntfy-einrichten.ps1", "$quelle\lab\pruefer.ps1" $paket -Force
[IO.File]::WriteAllText("$paket\ntfy-waechter.hash", $hash.Trim() + "`n", $utf8)

# Waechter mit ntfy-Meldungen nach bin
Copy-Item "$quelle\waechter.ps1" "$Wurzel\bin\waechter.ps1" -Force
& icacls.exe "$Wurzel\bin\waechter.ps1" /reset /Q | Out-Null

Write-Host "Zugang fuer den Waechter in geheim\waechter.env eingetragen, Paket in $paket (nur der Hash)."
Write-Host "Weiter: Paket per Taildrop an $ZielName schicken (hier, als Administrator):"
Write-Host "  Get-ChildItem -Force $paket -File | ForEach-Object { & 'C:\Program Files\Tailscale\tailscale.exe' file cp `$_.FullName ${ZielName}: }"
Write-Host "Auf $ZielName als Administrator im Ordner mit den Dateien: .\ntfy-einrichten.ps1 (iPhone: -IPhone)"
