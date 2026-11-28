# Phase 2: Zugang fuer Staging (:8081) setzen (hosting/README.md). Als Administrator ausfuehren, selbst eintippen.
#   .\65-staging-passwort.ps1                 Benutzername "vorschau"
#   .\65-staging-passwort.ps1 -Benutzer max
# Das Passwort wird verdeckt abgefragt, nur als bcrypt-Hash in C:\srv\skeison\caddy\staging-auth.caddy gespeichert
# (lesbar nur fuer Administratoren, SYSTEM und Caddy) und nirgends protokolliert. Danach wird Caddy neu geladen.
[CmdletBinding()]
param([string]$Benutzer = 'vorschau', [string]$Wurzel = 'C:\srv\skeison')
$ErrorActionPreference = 'Stop'

$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$exe = 'C:\Program Files\Caddy\caddy.exe'
$auth = "$Wurzel\caddy\staging-auth.caddy"
if (-not (Test-Path $exe)) { throw 'Caddy fehlt, zuerst 60-caddy.ps1.' }
if ($Benutzer -notmatch '^[A-Za-z0-9._-]{3,32}$') { throw 'Benutzername: 3 bis 32 Zeichen, nur Buchstaben, Ziffern, Punkt, Strich.' }

$a = Read-Host 'Neues Staging-Passwort' -AsSecureString
$b = Read-Host 'Noch einmal' -AsSecureString
$klar = { param($s) [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
$p1 = & $klar $a; $p2 = & $klar $b
if ($p1 -ne $p2) { throw 'Die Eingaben stimmen nicht ueberein, nichts geaendert.' }
if ($p1.Length -lt 12) { throw 'Mindestens 12 Zeichen, nichts geaendert.' }
Remove-Variable p2

# Ueber die Standardeingabe statt als Argument, damit es nicht in der Prozessliste steht. Kodierung ausdruecklich
# UTF-8 ohne BOM: Ist die Konsole auf UTF-8 mit BOM gestellt, landen sonst drei unsichtbare Bytes im Hash.
$altEnc = [Console]::InputEncoding; [Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
try {
  $psi = New-Object Diagnostics.ProcessStartInfo $exe, 'hash-password'
  $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true; $psi.UseShellExecute = $false
  $pr = [Diagnostics.Process]::Start($psi)
  $pr.StandardInput.Write("$p1`n"); $pr.StandardInput.Close()
  $hash = ($pr.StandardOutput.ReadToEnd() -split "`n" | Where-Object { $_ -match '^\$2' } | Select-Object -Last 1)
  $pr.WaitForExit()
} finally { [Console]::InputEncoding = $altEnc; Remove-Variable p1 }
if (-not $hash) { throw "caddy hash-password lieferte keinen Hash: $($pr.StandardError.ReadToEnd())" }

Set-Content $auth @('# Zugang fuer Staging, gesetzt mit hosting/windows/65-staging-passwort.ps1', 'basic_auth {', "	$Benutzer $($hash.Trim())", '}') -Encoding ASCII
& "$hier\50-verzeichnisse.ps1" -Wurzel $Wurzel | Out-Null   # Rechte der Datei
$ErrorActionPreference = 'Continue'
& $exe reload --config "$Wurzel\caddy\Caddyfile" --adapter caddyfile --address localhost:2019 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "caddy reload meldet $LASTEXITCODE" }
Write-Host "Staging-Zugang gesetzt fuer Benutzer $Benutzer. Test: http://192.168.178.82:8081/"
