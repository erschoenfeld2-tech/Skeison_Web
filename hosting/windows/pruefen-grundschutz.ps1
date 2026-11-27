# Phase 1: zeigt den Stand der Grundabsicherung (aendert nichts). Als Administrator ausfuehren.
[CmdletBinding()]
param([string]$Dienstkonto = 'skeison')
$ErrorActionPreference = 'Continue'
function Zeile($ok, $text) { $m = if ($ok -eq $true) { '[ok]   ' } elseif ($ok -eq $false) { '[FEHLT]' } else { '[info] ' }; Write-Host "$m $text" }

# Dienst-Benutzer
$k = Get-LocalUser -Name $Dienstkonto -ErrorAction SilentlyContinue
Zeile ([bool]$k) "Dienst-Benutzer $Dienstkonto vorhanden"
if ($k) {
  $admin = [bool](Get-LocalGroupMember -SID 'S-1-5-32-544' | Where-Object { $_.SID -eq $k.SID })
  Zeile (-not $admin) "$Dienstkonto ist kein Administrator"
  $tmp = Join-Path $env:TEMP 'skeison-rechte-pruefen.inf'
  secedit /export /cfg $tmp /areas USER_RIGHTS /quiet | Out-Null
  $inf = Get-Content $tmp; Remove-Item $tmp -ErrorAction SilentlyContinue
  foreach ($r in 'SeBatchLogonRight', 'SeDenyInteractiveLogonRight', 'SeDenyRemoteInteractiveLogonRight', 'SeDenyNetworkLogonRight') {
    # Der Export nennt das Konto mal als *SID, mal beim Namen
    Zeile ([bool]($inf | Where-Object { $_ -match "^$r\s*=\s*(.*,\s*)?(\*$($k.SID.Value)|$([regex]::Escape($k.Name)))\s*(,|$)" })) "Recht $r"
  }
}

# SSH
$t = & "$env:SystemRoot\System32\OpenSSH\sshd.exe" -T 2>$null
$get = { param($n) (($t | Where-Object { $_ -match "^$n " }) -replace "^$n ", '') }
Zeile ((Get-Service sshd).Status -eq 'Running') 'sshd laeuft'
Zeile ((& $get 'passwordauthentication') -eq 'no') 'SSH: Passwort-Anmeldung aus'
Zeile ((& $get 'pubkeyauthentication') -eq 'yes') 'SSH: Schluessel-Anmeldung an'
$ak = 'C:\ProgramData\ssh\administrators_authorized_keys'
Zeile ((Test-Path $ak) -and @(Get-Content $ak | Where-Object { $_.Trim() }).Count -gt 0) 'SSH: Schluessel fuer Administratoren hinterlegt'

# Firewall
$prof = Get-NetFirewallProfile
Zeile (-not ($prof | Where-Object { -not $_.Enabled -or $_.DefaultInboundAction -ne 'Block' })) 'Firewall: alle Profile an, eingehend blocken'
$fremd = @(Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow | Where-Object {
  $_.Group -ne '@FirewallAPI.dll,-25000' -and $_.Group -ne 'Skeison' -and $_.DisplayName -notlike 'Tailscale*' })
Zeile ($fremd.Count -eq 0) "Firewall: keine weiteren eingehenden Erlaubnis-Regeln ($($fremd.Count))"
$fremd | Select-Object -First 10 | ForEach-Object { Write-Host "         - $($_.DisplayName)" }
Get-NetFirewallRule -Group 'Skeison' -ErrorAction SilentlyContinue | ForEach-Object { Zeile $null "Regel: $($_.DisplayName)" }
$rf = Get-ScheduledTask -TaskName 'Skeison-Rueckfall' -ErrorAction SilentlyContinue
if ($rf) { Zeile $null "Rueckfall ist SCHARF (Aufgabe Skeison-Rueckfall)" }

# Zeit und Updates
Zeile ((Get-Service w32time).Status -eq 'Running' -and (Get-Service w32time).StartType -eq 'Automatic') 'Zeitdienst laeuft automatisch'
w32tm /query /status 2>$null | Select-String 'Quelle|Source|Letzte erfolgreiche|Last Successful' | ForEach-Object { Zeile $null $_.Line.Trim() }
$au = Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -ErrorAction SilentlyContinue
Zeile ($au -and $au.AUOptions -eq 4) ("Windows Update: automatisch, taeglich um {0}:00" -f $au.ScheduledInstallTime)
$mp = Get-MpComputerStatus
Zeile ($mp.RealTimeProtectionEnabled) "Defender Echtzeitschutz (Signaturen $($mp.AntivirusSignatureAge) Tage alt)"
Zeile (-not (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired')) 'Kein Neustart ausstehend'
