# Testumgebung Skeison Games auf tiny-lab (NUR lokal/Tailnet, nichts live).
#   .\games-testumgebung.ps1             Server starten (idempotent; so auch als geplante Aufgabe "SK Games Testumgebung")
#   .\games-testumgebung.ps1 -Einrichten geplante Aufgabe anlegen (startet den Server bei jeder Anmeldung) und starten
#   .\games-testumgebung.ps1 -Freigeben  starten und HTTPS im Tailnet einschalten (tailscale serve, einmalig, bleibt gespeichert)
#   .\games-testumgebung.ps1 -Stop       Server, Edge-Container und HTTPS-Freigabe beenden
#   .\games-testumgebung.ps1 -Entfernen  wie -Stop und dazu die geplante Aufgabe loeschen
# Teile: games-testumgebung.mjs auf 127.0.0.1:5594 (Seite + Supabase-Weiterleitung), Docker-Container sc-games-edge
# (Edge Function sc-ref-image auf 54399), "tailscale serve" HTTPS 443 -> 127.0.0.1:5594 (nur im Tailnet, kein Funnel).
# Laufzeitdaten (Log, APK, edge.env) liegen in C:\Users\tiny-lab\skeison-dev\testumgebung-games.
param([switch]$Stop, [switch]$Entfernen, [switch]$Freigeben, [switch]$Einrichten)
$ErrorActionPreference = 'Continue'
$Port = 5594
$Daten = 'C:\Users\tiny-lab\skeison-dev\testumgebung-games'
$Node = 'C:\Users\tiny-lab\tools\node\node.exe'
$Ts = 'C:\Program Files\Tailscale\tailscale.exe'
$Funcs = (Resolve-Path "$PSScriptRoot\..\..\..\supabase\functions").Path
$Aufgabe = 'SK Games Testumgebung'

function Get-ServerPid { (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess }

if ($Stop -or $Entfernen) {
  & $Ts serve --https=443 off 2>$null
  $p = Get-ServerPid; if ($p) { Stop-Process -Id $p -Force; "Server beendet (PID $p)" }
  docker rm -f sc-games-edge sc-games-prices 2>$null | Out-Null
  if ($Entfernen) { Unregister-ScheduledTask -TaskName $Aufgabe -Confirm:$false -ErrorAction SilentlyContinue; 'Geplante Aufgabe entfernt' }
  'Testumgebung gestoppt.'
  return
}

if ($Einrichten) {
  $a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  $t = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  Register-ScheduledTask -TaskName $Aufgabe -Action $a -Trigger $t -Settings (New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0 -AllowStartIfOnBatteries) -Force | Out-Null
  'Geplante Aufgabe angelegt: ' + $Aufgabe
}

New-Item -ItemType Directory -Force $Daten | Out-Null
# Docker Desktop startet bei der Anmeldung; bis zu 3 Minuten auf die lokale Supabase warten
for ($i = 0; $i -lt 36; $i++) {
  try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 'http://127.0.0.1:54321/rest/v1/' -Headers @{ apikey = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' } | Out-Null; break }
  catch { if ($_.Exception.Response) { break }; Start-Sleep 5 }
}
# Edge Function sc-ref-image (eigener Container, startet mit Docker neu)
if (-not (docker ps -a --format '{{.Names}}' | Select-String -SimpleMatch 'sc-games-edge')) {
  docker run -d --name sc-games-edge --restart unless-stopped --network supabase_network_skeison --env-file "$Daten\edge.env" `
    -v "${Funcs}:/home/deno/functions:ro" -p 127.0.0.1:54399:9000 public.ecr.aws/supabase/edge-runtime:v1.80.0 `
    start --main-service /home/deno/functions/sc-ref-image -p 9000 | Out-Null
} else { docker start sc-games-edge | Out-Null }
# Edge Function sc-prices (Richtwerte, echte Kartendienste; eigener Container)
if (-not (docker ps -a --format '{{.Names}}' | Select-String -SimpleMatch 'sc-games-prices')) {
  docker run -d --name sc-games-prices --restart unless-stopped --network supabase_network_skeison --env-file "$Daten\edge.env" `
    -v "${Funcs}:/home/deno/functions:ro" -p 127.0.0.1:54398:9000 public.ecr.aws/supabase/edge-runtime:v1.80.0 `
    start --main-service /home/deno/functions/sc-prices -p 9000 | Out-Null
} else { docker start sc-games-prices | Out-Null }
# Seite + Weiterleitung
if (-not (Get-ServerPid)) {
  Start-Process -FilePath $Node -ArgumentList "`"$PSScriptRoot\games-testumgebung.mjs`" $Port `"$Daten`"" -WindowStyle Hidden `
    -RedirectStandardOutput "$Daten\server.log" -RedirectStandardError "$Daten\server-fehler.log"
  Start-Sleep 2
}
$Name = (& $Ts status --json | ConvertFrom-Json).Self.DNSName.TrimEnd('.')
# HTTPS im Tailnet schaltet Eric einmal selbst ein (-Freigeben); Tailscale merkt sich das ueber Neustarts.
if ($Freigeben) { & $Ts serve --bg --https=443 "http://127.0.0.1:$Port" | Out-Null }
"Server laeuft auf http://127.0.0.1:$Port"
& $Ts serve status
"Im Tailnet (wenn freigegeben): https://$Name/games/   APK: https://$Name/sk-games-test.apk"
