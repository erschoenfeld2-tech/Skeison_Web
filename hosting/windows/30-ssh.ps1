# Phase 1: SSH nur mit Schluessel (hosting/README.md). Als Administrator ausfuehren.
#   .\30-ssh.ps1 -Schluessel C:\pfad\id_ed25519.pub      (oder den Schluessel selbst als Text)
# Ablauf: sichern -> Rueckfall in 10 min scharf -> Schluessel eintragen -> sshd_config anpassen -> pruefen (sshd -t)
#         -> sshd neu starten. Klappt die Anmeldung mit Schluessel: .\rueckfall.ps1 -Entschaerfen
# Admins (wie HM_2) nutzen unter Windows C:\ProgramData\ssh\administrators_authorized_keys, nicht ~\.ssh.
# Bestehende RDP-Sitzungen sind nicht betroffen. Welche Adressen SSH erreichen, regelt 40-firewall.ps1.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Schluessel, [int]$Rueckfall = 10, [string]$Dienstkonto = 'skeison')
$ErrorActionPreference = 'Stop'

$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfg = 'C:\ProgramData\ssh\sshd_config'
$ak = 'C:\ProgramData\ssh\administrators_authorized_keys'

# Schluessel lesen und pruefen (nur oeffentliche Schluessel)
if (Test-Path $Schluessel) { $zeilen = Get-Content $Schluessel } else { $zeilen = @($Schluessel) }
$muster = '^(ssh-ed25519|sk-ssh-ed25519@openssh\.com|ecdsa-sha2-nistp(256|384|521)|sk-ecdsa-sha2-nistp256@openssh\.com|ssh-rsa) [A-Za-z0-9+/=]{40,}( .*)?$'
$neu = @($zeilen | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith('#') })
if (-not $neu.Count) { throw 'Kein Schluessel gefunden.' }
foreach ($k in $neu) { if ($k -notmatch $muster) { throw "Das sieht nicht nach einem oeffentlichen SSH-Schluessel aus: $($k.Substring(0, [Math]::Min(30, $k.Length)))..." } }

& "$hier\rueckfall.ps1" -Sichern
& "$hier\rueckfall.ps1" -Scharf $Rueckfall

# 1. Schluessel eintragen (doppelte nicht noch einmal)
$da = @(); if (Test-Path $ak) { $da = Get-Content $ak | ForEach-Object { $_.Trim() } }
$dazu = @($neu | Where-Object { $da -notcontains $_ })
if ($dazu.Count) { Add-Content -Path $ak -Value $dazu -Encoding ASCII }
# sshd liest die Datei nur, wenn ausschliesslich Administratoren und SYSTEM Rechte haben
icacls $ak /inheritance:r /grant '*S-1-5-32-544:F' '*S-1-5-18:F' | Out-Null
Write-Host "Schluessel: $($dazu.Count) neu, $($da.Count) vorhanden"

# 2. sshd_config: eigener Block ganz oben (vor jedem Match), alte Zeilen derselben Einstellungen entfernen
$setzen = [ordered]@{
  PubkeyAuthentication         = 'yes'
  PasswordAuthentication       = 'no'
  KbdInteractiveAuthentication = 'no'
  PermitEmptyPasswords         = 'no'
  MaxAuthTries                 = '3'
  LoginGraceTime               = '30'
  DenyUsers                    = $Dienstkonto.ToLower()
}
$alt = Get-Content $cfg
$start = '# --- Skeison: hosting/windows/30-ssh.ps1 ---'; $ende = '# --- Ende Skeison ---'
$out = New-Object System.Collections.Generic.List[string]
$imBlock = $false; $imMatch = $false
foreach ($z in $alt) {
  if ($z -eq $start) { $imBlock = $true; continue }
  if ($imBlock) { if ($z -eq $ende) { $imBlock = $false }; continue }
  if ($z -match '^\s*Match\s') { $imMatch = $true }
  if (-not $imMatch -and $z -match '^\s*(\w+)\s' -and $setzen.Contains($Matches[1])) { continue }
  $out.Add($z)
}
$block = @($start) + ($setzen.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" }) + @($ende, '')
$text = ($block + $out) -join "`n"
$probe = "$cfg.skeison-probe"
[IO.File]::WriteAllText($probe, $text + "`n", (New-Object Text.UTF8Encoding($false)))

# 3. Pruefen, bevor es gilt
& "$env:SystemRoot\System32\OpenSSH\sshd.exe" -t -f $probe
if ($LASTEXITCODE -ne 0) { Remove-Item $probe; & "$hier\rueckfall.ps1" -Entschaerfen; throw 'sshd -t lehnt die neue Konfiguration ab, nichts geaendert.' }
Move-Item $probe $cfg -Force
Restart-Service sshd
Write-Host 'sshd neu gestartet. Gueltig:'
& "$env:SystemRoot\System32\OpenSSH\sshd.exe" -T 2>$null | Select-String -Pattern '^(passwordauthentication|pubkeyauthentication|kbdinteractiveauthentication|permitemptypasswords|maxauthtries|denyusers) ' | ForEach-Object { '  ' + $_.Line }

# 4. Gegenprobe: Passwort-Anmeldung muss abgelehnt werden
# ssh schreibt nach stderr; mit 'Stop' wuerde PowerShell 5.1 das als Abbruch werten
$ErrorActionPreference = 'Continue'
$p = & "$env:SystemRoot\System32\OpenSSH\ssh.exe" -o BatchMode=yes -o PreferredAuthentications=password -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL -o LogLevel=ERROR -o ConnectTimeout=5 localhost exit 2>&1 | ForEach-Object { "$_" }
if (($p -join ' ') -match 'Permission denied \(publickey') { Write-Host 'Gegenprobe ok: Passwort-Anmeldung wird abgelehnt.' } else { Write-Warning "Gegenprobe unklar: $p" }
Write-Host ''
Write-Host 'Jetzt vom eigenen PC testen:  ssh hm_2@192.168.178.82   bzw. ueber Tailscale  ssh hm_2@100.98.62.103'
Write-Host "Klappt es:  $hier\rueckfall.ps1 -Entschaerfen     (sonst wird in $Rueckfall min automatisch zurueckgespielt)"
# Exitcode der Gegenprobe (255) nicht als Fehler des Skripts melden
exit 0
