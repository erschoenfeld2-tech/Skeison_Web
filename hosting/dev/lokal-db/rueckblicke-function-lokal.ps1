# Prueft die Edge Function rb-auslesen gegen die lokale Supabase (NUR lokal).
# Voraussetzung: Stack laeuft, rb_rueckblicke.sql und rb_worker.sql eingespielt, in einem zweiten Fenster
#   npx supabase@3.5.0 functions serve rb-auslesen --env-file <datei mit RB_TESTMODUS=1>   (Phase "test")
#   npx supabase@3.5.0 functions serve rb-auslesen                                        (Phase "limit": Warteschlange)
# Im Limit-Teil liest niemand aus: der Worker wird nur per Lebenszeichen in rb_worker vorgetaeuscht.
#   .\rueckblicke-function-lokal.ps1 -Phase test
#   .\rueckblicke-function-lokal.ps1 -Phase limit
param([ValidateSet('test', 'limit')][string]$Phase = 'test')
$ErrorActionPreference = 'Stop'
$env:Path += ';C:\Program Files\nodejs;C:\Program Files\Docker\Docker\resources\bin'
$repo = (Resolve-Path "$PSScriptRoot\..\..\..").Path
Set-Location $repo
$ErrorActionPreference = 'Continue'   # die CLI schreibt Hinweise nach stderr
$wd = if ($env:SUPABASE_WORKDIR) { @('--workdir', $env:SUPABASE_WORKDIR) } else { @() }   # Ordner mit supabase/config.toml des laufenden Stacks
$npx = if (Test-Path 'C:\Program Files\nodejs\npx.cmd') { 'C:\Program Files\nodejs\npx.cmd' } else { 'npx' }
$st = (& $npx --yes supabase@3.5.0 status -o json @wd 2>$null | Out-String) | ConvertFrom-Json
$ErrorActionPreference = 'Stop'
$api = $st.API_URL; $anon = $st.ANON_KEY; $svc = $st.SERVICE_ROLE_KEY
$fehler = 0
function Test-Ok([bool]$c, [string]$msg) { if ($c) { Write-Host "ok  $msg" } else { Write-Host "FEHLER: $msg" -ForegroundColor Red; $script:fehler++ } }
function Invoke-Sql([string]$q) { ($q | docker exec -i supabase_db_skeison psql -U postgres -d postgres -tA 2>&1 | Out-String).Trim() }
function Invoke-Fn($token, $body) {
  $h = @{ apikey = $anon }; if ($token) { $h.Authorization = "Bearer $token" }
  try { $r = Invoke-WebRequest "$api/functions/v1/rb-auslesen" -Method Post -Headers $h -ContentType 'application/json' -Body ($body | ConvertTo-Json -Compress) -UseBasicParsing
    return @{ status = [int]$r.StatusCode; body = ($r.Content | ConvertFrom-Json) } }
  catch { $resp = $_.Exception.Response; if (-not $resp) { throw }
    $t = if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $_.ErrorDetails.Message } else { (New-Object IO.StreamReader($resp.GetResponseStream())).ReadToEnd() }
    return @{ status = [int]$resp.StatusCode; body = $(try { $t | ConvertFrom-Json } catch { $t }) } }
}
function Get-Token([string]$name) {
  $b = @{ email = "$name@skeison.test"; password = 'lokal-test-1' } | ConvertTo-Json
  (Invoke-RestMethod "$api/auth/v1/token?grant_type=password" -Method Post -Headers @{ apikey = $anon } -ContentType 'application/json' -Body $b).access_token
}
function Send-Bild([string]$pfad) {
  $bytes = [byte[]](0xFF, 0xD8, 0xFF, 0xE0) + [byte[]](1..60)
  Invoke-RestMethod "$api/storage/v1/object/rb-bilder/$pfad" -Method Post -Headers @{ apikey = $svc; Authorization = "Bearer $svc"; 'x-upsert' = 'true' } -ContentType 'image/jpeg' -Body $bytes | Out-Null
}
function Test-Datei([string]$pfad) { [int](Invoke-Sql "select count(*) from storage.objects where bucket_id = 'rb-bilder' and name = '$pfad'") -eq 1 }

$eric = Invoke-Sql "select id from public.wl_profiles where name = 'Eric'"
$anna = Invoke-Sql "select id from public.wl_profiles where name = 'Anna'"
$tok = Get-Token 'eric'
Test-Ok ([bool]$tok) 'Anmeldung eric@skeison.test'
Invoke-Sql "delete from public.rb_scan where user_id = '$eric'; delete from public.rb_rueckblick where user_id = '$eric';" | Out-Null

# ---------------------------------------------------------------- Eingaben pruefen
$p1 = "$eric/$([guid]::NewGuid())/1-abcd1234.jpg"
Test-Ok ((Invoke-Fn $null @{ pfade = @($p1) }).status -eq 401) 'ohne Anmeldung: 401'
Test-Ok ((Invoke-Fn 'kaputt' @{ pfade = @($p1) }).status -eq 401) 'ungueltiges Token: 401'
Test-Ok ((Invoke-Fn $tok @{ pfade = @() }).status -eq 400) 'keine Bilder: 400'
Test-Ok ((Invoke-Fn $tok @{ pfade = @(1..7 | % { "$eric/$([guid]::NewGuid())/$_-abcd1234.jpg" }) }).status -eq 400) '7 Bilder: 400'
Test-Ok ((Invoke-Fn $tok @{ pfade = @("$anna/$([guid]::NewGuid())/1-abcd1234.jpg") }).status -eq 400) 'fremder Ordner: 400'
Test-Ok ((Invoke-Fn $tok @{ pfade = @("$eric/../x/1-abcd1234.jpg") }).status -eq 400) 'Pfad mit ..: 400'

if ($Phase -eq 'test') {
  # ------------------------------------------------------------ Testmodus ohne Schluessel
  $r = Invoke-Fn $tok @{ pfade = @($p1) }
  Test-Ok ($r.status -eq 200 -and $r.body.ok -and $r.body.test) 'Testmodus: 200, test = true'
  Test-Ok ($r.body.vorschlag.dienst.wert -eq 'spotify' -and $r.body.vorschlag.minuten.wert -eq 48210 -and @($r.body.vorschlag.eintraege).Count -ge 5) 'Testmodus: Beispiel-Vorschlag vollstaendig'
  Test-Ok (@($r.body.vorschlag.werte | ? { -not $_.sicher }).Count -ge 1) 'Testmodus: unsichere Felder markiert'
  Test-Ok ($r.body.scans.genutzt -eq 0 -and $r.body.scans.limit -eq 10) 'Testmodus bucht keinen Scan (0 von 10)'
  Test-Ok ([int](Invoke-Sql "select count(*) from public.rb_rueckblick where user_id = '$eric'") -eq 0) 'Testmodus speichert nichts'

  # ------------------------------------------------------------ Aufraeumen verwaister Uploads
  $alt = "$eric/$([guid]::NewGuid())/1-alt00001.jpg"; $neu = "$eric/$([guid]::NewGuid())/1-neu00001.jpg"
  $belegt = "$eric/$([guid]::NewGuid())/1-bel00001.jpg"; $fremd = "$anna/$([guid]::NewGuid())/1-fre00001.jpg"
  $alle = @($alt, $neu, $belegt, $fremd); $alle | % { Send-Bild $_ }
  $rid = Invoke-Sql "insert into public.rb_rueckblick (user_id, dienst, jahr) values ('$eric', 'twitch', 2024) returning id"; $rid = ($rid -split "`r?`n")[0].Trim()
  Invoke-Sql "insert into public.rb_bild (rueckblick_id, user_id, pfad) values ('$rid', '$eric', '$belegt')" | Out-Null
  Invoke-Sql "update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'rb-bilder' and name in ('$alt', '$belegt', '$fremd')" | Out-Null
  Test-Ok (($alle | ? { Test-Datei $_ }).Count -eq 4) 'Aufraeumen: 4 Testdateien liegen im Bucket'
  $r = Invoke-Fn $tok @{ pfade = @($p1) }
  Start-Sleep -Seconds 3
  Test-Ok (-not (Test-Datei $alt)) 'Aufraeumen: verwaister Upload (2 Tage alt) geloescht'
  Test-Ok (Test-Datei $neu) 'Aufraeumen: frischer Upload bleibt'
  Test-Ok (Test-Datei $belegt) 'Aufraeumen: Bild eines Rueckblicks bleibt, auch wenn alt'
  Test-Ok (Test-Datei $fremd) 'Aufraeumen: Ordner anderer Personen bleiben'
  # aufraeumen: Testdateien und Rueckblick wieder weg
  Invoke-Sql "set storage.allow_delete_query = 'true'; delete from storage.objects where bucket_id = 'rb-bilder' and name in ('$neu', '$belegt', '$fremd'); delete from public.rb_rueckblick where id = '$rid';" | Out-Null
}

if ($Phase -eq 'limit') {
  # ------------------------------------------------------------ Warteschlange (Worker per Lebenszeichen vorgetaeuscht)
  Invoke-Sql "delete from public.rb_worker; delete from public.rb_auftrag where user_id = '$eric';" | Out-Null
  $r = Invoke-Fn $tok @{ pfade = @($p1) }
  Test-Ok ($r.status -eq 503 -and $r.body.error -eq 'offline') 'Worker aus: 503 offline'
  Test-Ok ([int](Invoke-Sql "select count(*) from public.rb_scan where user_id = '$eric'") -eq 0) 'Worker aus: kein Scan gebucht'
  Invoke-Sql "insert into public.rb_worker (id, gesehen) values (1, now() - interval '5 minutes')" | Out-Null
  Test-Ok ((Invoke-Fn $tok @{ pfade = @($p1) }).body.error -eq 'offline') 'Lebenszeichen 5 min alt: offline'
  Invoke-Sql "update public.rb_worker set gesehen = now()" | Out-Null
  $r = Invoke-Fn $tok @{ pfade = @($p1) }
  Test-Ok ($r.status -eq 200 -and $r.body.ok -and $r.body.auftrag -match '^[0-9a-f-]{36}$' -and $r.body.scans.genutzt -eq 1) 'Worker da: Auftrag angelegt, Scan gebucht (1 von 10)'
  Test-Ok ((Invoke-Sql "select status || ':' || array_length(pfade, 1) from public.rb_auftrag where id = '$($r.body.auftrag)'") -eq 'wartet:1') 'Auftrag wartet mit dem Bildpfad'
  # Worker scheitert am Dienst -> Scan zurueck; bei Ablehnung bleibt er
  $j = Invoke-Sql "select public.rb_auftrag_holen()->>'id'"
  Test-Ok ($j -eq $r.body.auftrag) 'Worker holt den Auftrag'
  Invoke-Sql "select public.rb_auftrag_fertig('$j', null, 'upstream')" | Out-Null
  Test-Ok ([int](Invoke-Sql "select count(*) from public.rb_scan where user_id = '$eric'") -eq 0) 'Dienst gestoert: Scan zurueckgegeben'
  $r = Invoke-Fn $tok @{ pfade = @($p1) }; $j = Invoke-Sql "select public.rb_auftrag_holen()->>'id'"
  Invoke-Sql "select public.rb_auftrag_fertig('$j', null, 'refusal')" | Out-Null
  Test-Ok ([int](Invoke-Sql "select count(*) from public.rb_scan where user_id = '$eric'") -eq 1) 'Ablehnung: Scan bleibt gezaehlt'
  Invoke-Sql "delete from public.rb_scan where user_id = '$eric'" | Out-Null

  # ------------------------------------------------------------ Limit 10 je Kalenderjahr
  Invoke-Sql "insert into public.rb_scan (user_id, jahr) select '$eric', extract(year from now() at time zone 'Europe/Berlin')::int from generate_series(1, 10)" | Out-Null
  $r = Invoke-Fn $tok @{ pfade = @($p1) }
  Test-Ok ($r.status -eq 429 -and $r.body.error -eq 'scan_limit' -and $r.body.scans.genutzt -eq 10) 'zehn Scans genutzt: 429 scan_limit'
  Test-Ok ([int](Invoke-Sql "select count(*) from public.rb_scan where user_id = '$eric'") -eq 10) 'kein elfter Scan gebucht'
  Invoke-Sql "update public.rb_scan set jahr = jahr - 1 where user_id = '$eric'" | Out-Null
  $r = Invoke-Fn $tok @{ pfade = @($p1) }
  Test-Ok ($r.status -eq 200 -and $r.body.auftrag) 'neues Jahr: Scan wieder moeglich'
  Invoke-Sql "delete from public.rb_scan where user_id = '$eric'; delete from public.rb_auftrag where user_id = '$eric'; delete from public.rb_worker;" | Out-Null
}

if ($fehler) { throw "$fehler Pruefung(en) fehlgeschlagen" }
Write-Host "rb-auslesen ($Phase): alle Pruefungen bestanden."
