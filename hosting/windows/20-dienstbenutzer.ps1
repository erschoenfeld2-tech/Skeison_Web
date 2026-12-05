# Phase 1: Dienst-Benutzer fuer Build, Deploy und Datenabruf (hosting/README.md). Als Administrator ausfuehren.
# Legt ein normales lokales Konto ohne Admin-Rechte an. Das Passwort wird zufaellig erzeugt und nirgends
# gespeichert oder angezeigt: Die Aufgaben laufen spaeter als "S4U" (ohne gespeichertes Passwort), Caddy und
# cloudflared als eigene virtuelle Dienstkonten.
# Rechte des Kontos:
#   darf:      als Stapelverarbeitung anmelden (Aufgabenplanung)
#   darf nicht: lokal anmelden, per RDP anmelden, ueber das Netz anmelden (SMB usw.); SSH sperrt 30-ssh.ps1
# Kann erneut laufen: ein vorhandenes Konto bleibt (Passwort unveraendert), nur die Rechte werden gesetzt.
[CmdletBinding()]
param([string]$Name = 'skeison')
$ErrorActionPreference = 'Stop'

$konto = Get-LocalUser -Name $Name -ErrorAction SilentlyContinue
if (-not $konto) {
  $b = New-Object byte[] 36
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  # Basis64 plus feste Zeichen, damit jede Komplexitaetsregel erfuellt ist
  $sec = ConvertTo-SecureString ([Convert]::ToBase64String($b) + 'aZ9!') -AsPlainText -Force
  [Array]::Clear($b, 0, $b.Length)
  $konto = New-LocalUser -Name $Name -Password $sec -FullName 'Skeison Dienst' `
    -Description 'Skeison Web: Build, Deploy, Datenabruf' `
    -PasswordNeverExpires -UserMayNotChangePassword -AccountNeverExpires
  Remove-Variable sec
  Write-Host "Konto $Name angelegt."
} else { Write-Host "Konto $Name ist schon da." }
# New-LocalUser setzt "Kennwort nicht erforderlich"; das Konto soll ohne Kennwort nie nutzbar sein
& net.exe user $Name /passwordreq:yes | Out-Null

# Nur Gruppe Benutzer, sicher nicht Administratoren
$benutzer = Get-LocalGroup -SID 'S-1-5-32-545'
if (-not (Get-LocalGroupMember -Group $benutzer | Where-Object { $_.SID -eq $konto.SID })) { Add-LocalGroupMember -Group $benutzer -Member $konto }
$admins = Get-LocalGroup -SID 'S-1-5-32-544'
if (Get-LocalGroupMember -Group $admins | Where-Object { $_.SID -eq $konto.SID }) { Remove-LocalGroupMember -Group $admins -Member $konto; Write-Host 'Aus Administratoren entfernt.' }

# Benutzerrechte per secedit: vorhandene Zuweisungen behalten, das Konto ergaenzen
$sid = '*' + $konto.SID.Value
$tmp = Join-Path $env:TEMP ('skeison-rechte-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $tmp | Out-Null
try {
  secedit /export /cfg "$tmp\alt.inf" /areas USER_RIGHTS /quiet | Out-Null
  $alt = @{}
  Get-Content "$tmp\alt.inf" | ForEach-Object { if ($_ -match '^(Se\w+)\s*=\s*(.*)$') { $alt[$Matches[1]] = $Matches[2].Trim() } }
  $rechte = 'SeBatchLogonRight', 'SeDenyInteractiveLogonRight', 'SeDenyRemoteInteractiveLogonRight', 'SeDenyNetworkLogonRight'
  # Der Export nennt manche Konten beim Namen (z. B. "skeison"), andere als *SID: alles auf *SID vereinheitlichen
  function Als-Sid([string]$e) {
    $e = $e.Trim(); if (-not $e -or $e.StartsWith('*')) { return $e }
    try { '*' + (New-Object Security.Principal.NTAccount($e)).Translate([Security.Principal.SecurityIdentifier]).Value } catch { $e }
  }
  $zeilen = foreach ($r in $rechte) {
    $liste = @(@($alt[$r] -split ',') | ForEach-Object { Als-Sid $_ } | Where-Object { $_ })
    $liste = @($liste + $sid | Select-Object -Unique)
    "$r = " + ($liste -join ',')
  }
  @('[Unicode]', 'Unicode=yes', '[Version]', 'signature="$CHICAGO$"', 'Revision=1', '[Privilege Rights]') + $zeilen |
    Set-Content "$tmp\neu.inf" -Encoding Unicode
  secedit /configure /db "$tmp\rechte.sdb" /cfg "$tmp\neu.inf" /areas USER_RIGHTS /log "$tmp\secedit.log" /quiet | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Get-Content "$tmp\neu.inf"; Get-Content "$tmp\secedit.log" -ErrorAction SilentlyContinue | Select-Object -Last 30
    throw "secedit meldet $LASTEXITCODE (Vorlage und Protokoll siehe oben)"
  }
  Write-Host 'Rechte gesetzt: Stapelverarbeitung ja; lokal, RDP und Netz nein.'
} finally { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
