# Alarm ueber ntfy auf tiny-lab (hosting/README.md, Phase 6). AUF TINY-LAB als Administrator ausfuehren, im Ordner
# mit den Dateien, die 92-ntfy.ps1 auf dem Web-Tiny vorbereitet hat (per Taildrop):
#   .\ntfy-einrichten.ps1            ntfy-Server, Zugaenge fuer Waechter und Pruefer, Pruefer-Aufgabe
#   .\ntfy-einrichten.ps1 -IPhone    zusaetzlich Weckruf ueber ntfy.sh, sonst kommen Meldungen auf dem iPhone verspaetet
#   .\ntfy-einrichten.ps1 -Handy     SELBST AUSFUEHREN: Kennwort fuer die App auf dem Handy festlegen, Probemeldung
# Richtet ein:
#   - C:\Program Files\ntfy\ntfy.exe (SHA-256 geprueft), Einstellungen und Daten in C:\ProgramData\ntfy
#   - Aufgabe \Skeison\ntfy: startet mit Windows, laeuft als LOKALER DIENST (kein Admin), Port 8090
#   - Firewall: Port 8090 nur aus dem Tailnet (100.64.0.0/10). Es wird nur eine Regel hinzugefuegt, bestehende
#     Regeln und dein Zugang zu diesem Rechner bleiben unveraendert. Entfernen: Remove-NetFirewallRule -DisplayName Skeison-ntfy
#   - Ohne Anmeldung darf niemand lesen oder schreiben. Konten: waechter (Web-Tiny, nur senden; nur der Hash kommt
#     mit), pruefer (hier, Kennwort zufaellig), handy (nur lesen, Kennwort legst du mit -Handy fest)
#   - Aufgabe \Skeison\Pruefer: alle 5 Minuten als SYSTEM (hosting/lab/pruefer.ps1)
[CmdletBinding(DefaultParameterSetName = 'Einrichten')]
param(
  [Parameter(ParameterSetName = 'Einrichten')][switch]$IPhone,
  [Parameter(ParameterSetName = 'Handy', Mandatory)][switch]$Handy,
  [int]$Port = 8090, [string]$Adresse = '100.96.103.53', [string]$WebTiny = '100.98.62.103'
)
$ErrorActionPreference = 'Stop'
$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$zipName = 'ntfy_2.37.2_windows_amd64.zip'
$soll = '72a1ad4f8976ee9986a77670d68e3d58a5b9a6b9fbbcaf43fc6dd24255b2d44c'
$prog = 'C:\Program Files\ntfy\ntfy.exe'
$daten = 'C:\ProgramData\ntfy'
$konf = "$daten\server.yml"
$pruef = 'C:\ProgramData\skeison-pruefer'
$lokalerDienst = '*S-1-5-19'
$utf8 = New-Object Text.UTF8Encoding($false)

$istAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $istAdmin) { throw 'Bitte in einer PowerShell als Administrator ausfuehren.' }

function Ntfy([string[]]$argumente, [string]$kennwort = $null, [string]$hash = $null) {   # ntfy-Befehl, Kennwort nur ueber die Umgebung
  if ($kennwort) { $env:NTFY_PASSWORD = $kennwort }
  if ($hash) { $env:NTFY_PASSWORD_HASH = $hash }
  $env:NTFY_CONFIG_FILE = $konf
  $alt = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { $aus = & $prog @argumente 2>&1 | ForEach-Object { "$_" }; $rc = $LASTEXITCODE }
  finally { $ErrorActionPreference = $alt; Remove-Item env:NTFY_PASSWORD, env:NTFY_PASSWORD_HASH, env:NTFY_CONFIG_FILE -ErrorAction SilentlyContinue }
  if ($rc -ne 0) { throw "ntfy $($argumente[0..1] -join ' ') meldet $rc`: $($aus -join ' ')" }
  $aus
}
function Konto([string]$name, [string]$kennwort, [string]$hash, [string[]]$rechte) {   # neu anlegen (vorhandenes ersetzen), dann Rechte
  if ((Ntfy @('user', 'list')) -match "^user $name ") { Ntfy @('user', 'del', $name) | Out-Null }
  Ntfy @('user', 'add', $name) $kennwort $hash | Out-Null
  foreach ($r in $rechte) { $t, $z = $r -split '=', 2; Ntfy @('access', $name, $t, $z) | Out-Null }
}

if ($PSCmdlet.ParameterSetName -eq 'Handy') {
  if (-not (Test-Path $prog)) { throw 'Zuerst ohne -Handy einrichten.' }
  $a = Read-Host 'Kennwort fuer die ntfy-App auf dem Handy (mindestens 12 Zeichen)' -AsSecureString
  $b = Read-Host 'Noch einmal' -AsSecureString
  $klar = { param($s) [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
  $p1 = & $klar $a; $p2 = & $klar $b
  if ($p1 -ne $p2) { throw 'Die Eingaben stimmen nicht ueberein, nichts geaendert.' }
  if ($p1.Length -lt 12) { throw 'Mindestens 12 Zeichen, nichts geaendert.' }
  Remove-Variable p2
  try { Konto 'handy' $p1 $null @('skeison-alarm=read-only') } finally { Remove-Variable p1 }
  Write-Host 'Konto handy angelegt (nur lesen, Thema skeison-alarm).'
  Write-Host "In der ntfy-App: + , Thema skeison-alarm, 'Anderen Server verwenden': http://${Adresse}:$Port , Benutzer handy."
  Write-Host 'Probemeldung, sobald das Thema abonniert ist:'
  Write-Host "  powershell -NoProfile -ExecutionPolicy Bypass -File $pruef\pruefer.ps1 -Test"
  return
}

# ---- Einrichten ----
$zip = Join-Path $hier $zipName
foreach ($f in $zipName, 'ntfy-waechter.hash', 'pruefer.ps1') { if (-not (Test-Path (Join-Path $hier $f))) { throw "$f fehlt neben diesem Skript." } }
if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne $soll) { throw "Pruefsumme falsch fuer $zipName. Datei nicht verwenden." }
Write-Host "Pruefsumme ok: $zipName"
$waechterHash = (Get-Content (Join-Path $hier 'ntfy-waechter.hash') -Raw).Trim()
if ($waechterHash -notmatch '^\$2[aby]\$\d\d\$.{53}$') { throw 'ntfy-waechter.hash ist kein bcrypt-Hash.' }

# Programm (laufenden Dienst vorher anhalten)
$aufgabe = Get-ScheduledTask | Where-Object { $_.TaskPath -eq '\Skeison\' -and $_.TaskName -eq 'ntfy' }
if ($aufgabe) { Stop-ScheduledTask -InputObject $aufgabe; Start-Sleep 2 }
$tmp = Join-Path $env:TEMP ('ntfy-' + [guid]::NewGuid().ToString('N'))
Expand-Archive $zip $tmp
$exe = Get-ChildItem $tmp -Recurse -Filter 'ntfy.exe' | Select-Object -First 1
if (-not $exe) { throw 'ntfy.exe nicht im Archiv gefunden.' }
New-Item -ItemType Directory -Force (Split-Path $prog) | Out-Null
Copy-Item $exe.FullName $prog -Force
Remove-Item -Recurse -Force $tmp
& icacls.exe (Split-Path $prog) /reset /T /C /Q | Out-Null

# Daten: Administratoren, SYSTEM, lokaler Dienst (der Server schreibt Cache und Anmeldedaten)
New-Item -ItemType Directory -Force $daten | Out-Null
& icacls.exe $daten /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' "${lokalerDienst}:(OI)(CI)M" /Q | Out-Null
$k = @(
  '# ntfy auf tiny-lab, geschrieben von hosting/lab/ntfy-einrichten.ps1 (hosting/README.md, Phase 6)',
  "base-url: `"http://${Adresse}:$Port`"",
  "listen-http: `":$Port`"",
  "cache-file: `"$($daten -replace '\\','/')/cache.db`"",
  'cache-duration: "24h"',
  "auth-file: `"$($daten -replace '\\','/')/user.db`"",
  'auth-default-access: "deny-all"',
  'web-root: "disable"',
  "log-file: `"$($daten -replace '\\','/')/ntfy.log`"",
  'log-level: "info"'
)
if ($IPhone) { $k += '# Weckruf fuer das iPhone: ntfy.sh bekommt nur eine Kennung der Nachricht, keinen Inhalt'; $k += 'upstream-base-url: "https://ntfy.sh"' }
[IO.File]::WriteAllText($konf, ($k -join "`r`n") + "`r`n", $utf8)

# Firewall: Port nur aus dem Tailnet
Get-NetFirewallRule -DisplayName 'Skeison-ntfy' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName 'Skeison-ntfy' -Description 'ntfy fuer den Alarm des Web-Tiny (hosting/README.md)' `
  -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -RemoteAddress '100.64.0.0/10', 'fd7a:115c:a1e0::/48' -Program $prog -Profile Any | Out-Null

# Server als Aufgabe; starten und warten, bis er user.db angelegt hat (vorher koennen keine Konten angelegt werden)
$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'ntfy' -TaskPath '\Skeison\' -InputObject (New-ScheduledTask `
  -Action (New-ScheduledTaskAction -Execute $prog -Argument "serve --config `"$konf`"" -WorkingDirectory $daten) `
  -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $s -Principal (New-ScheduledTaskPrincipal -UserId 'S-1-5-19' -LogonType ServiceAccount) `
  -Description 'ntfy-Server fuer den Alarm des Web-Tiny (hosting/README.md)') -Force -ErrorAction Stop | Out-Null
Start-ScheduledTask -TaskPath '\Skeison\' -TaskName 'ntfy'
for ($i = 0; $i -lt 30 -and -not (Test-Path "$daten\user.db"); $i++) { Start-Sleep 1 }
if (-not (Test-Path "$daten\user.db")) { throw "ntfy startet nicht (keine user.db). Protokoll: $daten\ntfy.log" }

# Konten
Konto 'waechter' $null $waechterHash @('skeison-alarm=write-only', 'skeison-puls=write-only')
$z = New-Object byte[] 30; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($z)
$pk = ([Convert]::ToBase64String($z) -replace '[+/=]', 'x'); [Array]::Clear($z, 0, $z.Length)
Konto 'pruefer' $pk $null @('skeison-alarm=write-only', 'skeison-puls=read-only')

# Pruefer: Ordner nur fuer Administratoren und SYSTEM
New-Item -ItemType Directory -Force $pruef | Out-Null
& icacls.exe $pruef /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' /Q | Out-Null
Copy-Item (Join-Path $hier 'pruefer.ps1') "$pruef\pruefer.ps1" -Force
[IO.File]::WriteAllText("$pruef\pruefer.env", "# Zugang des Pruefers zu ntfy (ntfy-einrichten.ps1)`r`nNTFY_BENUTZER=pruefer`r`nNTFY_KENNWORT=$pk`r`n", $utf8)
Remove-Variable pk
& icacls.exe "$pruef\*" /reset /T /C /Q | Out-Null   # nur der Inhalt erbt die Rechte des Ordners; /reset am Ordner selbst wuerde ihn wieder von C:\ProgramData erben lassen (alle Benutzer lesen)

# Pruefer-Aufgabe
$s2 =New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 4) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew
$t2 = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName 'Pruefer' -TaskPath '\Skeison\' -InputObject (New-ScheduledTask `
  -Action (New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$pruef\pruefer.ps1`" -WebUrl http://${WebTiny}:8080/ -Ntfy http://127.0.0.1:$Port" -WorkingDirectory $pruef) `
  -Trigger $t2 -Settings $s2 -Principal (New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount) `
  -Description 'Prueft den Web-Tiny von aussen und meldet ueber ntfy (hosting/README.md)') -Force -ErrorAction Stop | Out-Null

# Probe: Server gesund, ohne Anmeldung kein Zugriff
function Status([string]$methode, [string]$url) {
  try { $r = [Net.HttpWebRequest]::Create($url); $r.Method = $methode; $r.Timeout = 5000; if ($methode -eq 'POST') { $r.ContentLength = 0 }; $r.GetResponse().Close(); 200 }
  catch { $x = $_.Exception; while ($x.InnerException -and -not ($x -is [Net.WebException])) { $x = $x.InnerException }; if ($x.Response) { [int]$x.Response.StatusCode } else { 0 } }
}
$g = Status 'GET' "http://127.0.0.1:$Port/v1/health"; $o = Status 'POST' "http://127.0.0.1:$Port/skeison-alarm"
if ($g -eq 200 -and $o -eq 403) { Write-Host "ntfy laeuft auf Port $Port, ohne Anmeldung gesperrt (403). Pruefer laeuft alle 5 Minuten." }
else { Write-Warning "Unerwartet: health $g, Senden ohne Anmeldung $o. Protokoll: $daten\ntfy.log" }
Write-Host 'Weiter: Handy einrichten (Tailscale, ntfy-App), dann hier selbst: .\ntfy-einrichten.ps1 -Handy'
