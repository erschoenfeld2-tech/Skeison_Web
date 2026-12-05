# Phase 1: Windows-Firewall, eingehend nur aus LAN und Tailscale (hosting/README.md). Als Administrator ausfuehren.
#   .\40-firewall.ps1 -NurAnzeigen    zeigt nur, was passieren wuerde
#   .\40-firewall.ps1                 sichert, Rueckfall in 10 min scharf, wendet an
#   .\40-firewall.ps1 -NurEigeneRegeln  nur die Skeison-Regeln anlegen/erneuern, sonst nichts aendern (z. B. neue Ports)
# Erlaubt eingehend (eigene Regeln, Gruppe "Skeison"):
#   SSH 22/tcp, RDP 3389/tcp+udp, Ping   nur von LocalSubnet und Tailscale (100.64.0.0/10, fd7a:115c:a1e0::/48)
#   Caddy 8080/tcp (Produktion) und 8081/tcp (Staging), ebenso nur LAN und Tailscale (Phase 2)
# Bleibt unveraendert: Gruppe Kernnetzwerk (DHCP, IPv6-Nachbarerkennung usw.) und die Regeln von Tailscale.
# Alle anderen eingehenden Erlaubnis-Regeln werden deaktiviert (nicht geloescht). Die Liste steht in der Sicherung,
# einzeln zurueckholen: Enable-NetFirewallRule -Name <Name>
[CmdletBinding()]
param([switch]$NurAnzeigen, [switch]$NurEigeneRegeln, [int]$Rueckfall = 10)
$ErrorActionPreference = 'Stop'

$hier = Split-Path -Parent $MyInvocation.MyCommand.Path
$Gruppe = 'Skeison'
$Quellen = @('LocalSubnet', '100.64.0.0/10', 'fd7a:115c:a1e0::/48')
$Kernnetz = '@FirewallAPI.dll,-25000'   # Gruppe "Kernnetzwerk" / "Core Networking", sprachunabhaengig

$regeln = @(
  @{ Name = 'Skeison-SSH';      DisplayName = 'Skeison: SSH (LAN/Tailscale)';       Protocol = 'TCP'; LocalPort = '22' },
  @{ Name = 'Skeison-RDP-TCP';  DisplayName = 'Skeison: RDP TCP (LAN/Tailscale)';   Protocol = 'TCP'; LocalPort = '3389' },
  @{ Name = 'Skeison-RDP-UDP';  DisplayName = 'Skeison: RDP UDP (LAN/Tailscale)';   Protocol = 'UDP'; LocalPort = '3389' },
  @{ Name = 'Skeison-Ping4';    DisplayName = 'Skeison: Ping IPv4 (LAN/Tailscale)'; Protocol = 'ICMPv4'; IcmpType = '8' },
  @{ Name = 'Skeison-Ping6';    DisplayName = 'Skeison: Ping IPv6 (LAN/Tailscale)'; Protocol = 'ICMPv6'; IcmpType = '128' },
  @{ Name = 'Skeison-Web-Prod'; DisplayName = 'Skeison: Web Produktion 8080 (LAN/Tailscale)'; Protocol = 'TCP'; LocalPort = '8080' },
  @{ Name = 'Skeison-Web-Stag'; DisplayName = 'Skeison: Web Staging 8081 (LAN/Tailscale)';    Protocol = 'TCP'; LocalPort = '8081' }
)

function Wird-Abgeschaltet {
  Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow | Where-Object {
    $_.Group -ne $Kernnetz -and $_.Group -ne $Gruppe -and $_.DisplayName -notlike 'Tailscale*'
  }
}

$weg = @(Wird-Abgeschaltet)
if ($NurAnzeigen) {
  Write-Host 'Neu bzw. aktualisiert:'; $regeln | ForEach-Object { "  $($_.DisplayName)" }
  Write-Host "Bleibt: Kernnetzwerk ($(@(Get-NetFirewallRule -Group $Kernnetz -Direction Inbound -Enabled True).Count) Regeln), Tailscale"
  Write-Host "Wird deaktiviert: $($weg.Count) Regeln"
  $weg | Group-Object DisplayGroup | Sort-Object Count -Descending | ForEach-Object { "  {0,3}  {1}" -f $_.Count, $(if ($_.Name) { $_.Name } else { '(ohne Gruppe)' }) }
  return
}

& "$hier\rueckfall.ps1" -Sichern
& "$hier\rueckfall.ps1" -Scharf $Rueckfall
$sicherung = (Get-Content 'C:\srv\skeison\backup\rueckfall\letzte.txt' -TotalCount 1).Trim()

# 1. Eigene Regeln zuerst (damit RDP und SSH durchgehend erlaubt bleiben)
foreach ($r in $regeln) {
  Remove-NetFirewallRule -Name $r.Name -ErrorAction SilentlyContinue
  $p = @{ Name = $r.Name; DisplayName = $r.DisplayName; Group = $Gruppe; Direction = 'Inbound'; Action = 'Allow'
          Profile = 'Any'; Protocol = $r.Protocol; RemoteAddress = $Quellen; Enabled = 'True' }
  if ($r.LocalPort) { $p.LocalPort = $r.LocalPort }
  if ($r.IcmpType) { $p.IcmpType = $r.IcmpType }
  New-NetFirewallRule @p | Out-Null
}
Write-Host "Eigene Regeln angelegt: $($regeln.Count)"
if ($NurEigeneRegeln) {
  Write-Host "Klappt der Zugang:  $hier\rueckfall.ps1 -Entschaerfen     (sonst wird in $Rueckfall min automatisch zurueckgespielt)"
  return
}

# 2. Alles andere Eingehende abschalten, Liste aufheben
$weg | Select-Object Name, DisplayName, DisplayGroup | Export-Csv -Path "$sicherung\deaktiviert.csv" -NoTypeInformation -Encoding UTF8
$weg | Disable-NetFirewallRule
Write-Host "Deaktiviert: $($weg.Count) Regeln (Liste: $sicherung\deaktiviert.csv)"

# 3. Profile: an, eingehend blocken, ausgehend erlauben, Blockierungen protokollieren (Fehlersuche)
Set-NetFirewallProfile -All -Enabled True -DefaultInboundAction Block -DefaultOutboundAction Allow `
  -NotifyOnListen False -LogBlocked True -LogMaxSizeKilobytes 8192 `
  -LogFileName '%systemroot%\system32\LogFiles\Firewall\pfirewall.log'
Write-Host 'Profile: eingehend blocken, ausgehend erlauben, Blockierungen in pfirewall.log'
Write-Host ''
Write-Host 'Jetzt testen: neue RDP-Verbindung bzw. ssh hm_2@192.168.178.82 aus dem LAN und ueber Tailscale.'
Write-Host "Klappt es:  $hier\rueckfall.ps1 -Entschaerfen     (sonst wird in $Rueckfall min automatisch zurueckgespielt)"
