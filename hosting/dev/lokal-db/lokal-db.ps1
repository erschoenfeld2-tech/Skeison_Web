# Lokale Supabase (Docker) aus den Dokumentations-Dateien unter supabase/ aufbauen. NUR lokal, nie gegen das echte Projekt.
# Voraussetzungen: Docker Desktop laeuft (WSL 2), Node (Supabase CLI ueber npx).
#   .\lokal-db.ps1            Migrationen erzeugen, Stack starten, Datenbank neu aufsetzen (inkl. Testdaten), Tests
#   .\lokal-db.ps1 -OhneV2    wie oben, aber ohne freunde_bekannte_v2.sql (alter Stand)
#   .\lokal-db.ps1 -NurTests  nur tests.sql gegen die laufende Datenbank
#   .\lokal-db.ps1 -Stopp     Stack anhalten
#   .\lokal-db.ps1 -RueckwegTesten   Rueckweg (supabase/freunde_bekannte_v2_rueckweg.sql) in einer Transaktion auf dem
#                                    v2-Stand ausfuehren, pruefen, alte Funktionen mit dem Stand ohne v2 vergleichen, zurueckrollen
#   .\lokal-db.ps1 -OhneV2 -RueckwegErzeugen   alte Funktionen fuer die Rueckweg-Datei ausgeben (Stand vor v2)
param([switch]$OhneV2, [switch]$NurTests, [switch]$Stopp, [switch]$RueckwegTesten, [switch]$RueckwegErzeugen)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot\..\..\..").Path
# Supabase CLI ueber npx (feste Version); Docker und Node auch ohne aktualisierten PATH finden
$env:Path += ';C:\Program Files\nodejs;C:\Program Files\Docker\Docker\resources\bin'
function Invoke-Supabase { $ErrorActionPreference = 'Continue'; & 'C:\Program Files\nodejs\npx.cmd' --yes supabase@3.5.0 @args 2>&1 | % { "$_" }; if ($LASTEXITCODE) { throw "supabase $args fehlgeschlagen" } }
Set-Location $repo

if ($Stopp) { Invoke-Supabase stop; return }

function Invoke-Psql([string]$datei) {
  # psql im Datenbank-Container, Datei ueber stdin
  $ErrorActionPreference = 'Continue'
  Get-Content $datei -Raw -Encoding utf8 | docker exec -i supabase_db_skeison psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q 2>&1 | % { "$_" }
  if ($LASTEXITCODE) { throw "psql-Fehler in $datei" }
}

# Alte Funktionen, die v2 ersetzt (Definition aus der Datenbank, fuer Rueckweg und Vergleich)
$altFunktionen = @"
select string_agg(pg_get_functiondef(p.oid) || ';', E'\n\n' order by n.nspname, p.proname)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where (n.nspname = 'private' and p.proname in ('wl_can_view','wl_is_friend_level','gp_known_ok'))
   or (n.nspname = 'public' and p.proname in ('wl_set_level','wl_remove_friend','wl_add_friend','wl_accept_friend','wl_redeem',
     'wl_friends_of','wl_request_via','wl_friend_link_preview','wl_friend_link_redeem','gp_redeem','gp_known_request',
     'gp_known_answer','gp_known_remove','gp_known_list','gp_view'));
"@
function Invoke-SqlText([string]$text) {
  $ErrorActionPreference = 'Continue'
  $text | docker exec -i supabase_db_skeison psql -U postgres -d postgres -v ON_ERROR_STOP=1 -tA 2>&1 | % { "$_" }
  if ($LASTEXITCODE) { throw 'psql-Fehler' }
}
if ($RueckwegErzeugen) { (Invoke-SqlText $altFunktionen) -join "`n"; return }
if ($RueckwegTesten) {
  $rw = [IO.File]::ReadAllText("$repo\supabase\freunde_bekannte_v2_rueckweg.sql") -replace '(?m)^(begin|commit);\s*$', ''
  $tests = [IO.File]::ReadAllText("$PSScriptRoot\rueckweg-tests.sql")
  $aus = Invoke-SqlText ("\set ON_ERROR_STOP 1`n\o /dev/null`nbegin;`n" + $rw + "`n" + $tests + "`n\o`n\echo ===DEF===`n" + $altFunktionen + "`nrollback;`n")
  $i = [Array]::IndexOf($aus, '===DEF===')
  $aus[0..($i - 1)] | ? { $_ -match 'ok|FEHLER|ERROR' }
  $nachher = ($aus[($i + 1)..($aus.Count - 1)] | ? { $_ -ne 'ROLLBACK' }) -join "`n"
  $erwartet = [IO.File]::ReadAllText("$PSScriptRoot\alt-funktionen.sql").Trim()
  if ($nachher.Trim() -ne $erwartet) { throw 'Rueckweg: alte Funktionen weichen vom Stand vor v2 ab' }
  Write-Host 'Rueckweg: alle 18 alten Funktionen wieder genau wie vor v2. Zurueckgerollt, Datenbank unveraendert.'
  return
}

if (-not $NurTests) {
  # Reihenfolge wie im Haupt-README (Wunschliste, Ergaenzungen, Gaming, 3D-Druck, zuletzt Freunde/Bekannte v2)
  $reihe = @('whitelist', 'wunschliste', 'wunschliste_sharing', 'wunschliste_profile_suggestions', 'wunschliste_fixes',
    'wunschliste_friend_links', 'wunschliste_hide_codes', 'wunschliste_hidden_lists', 'wunschliste_linked_items',
    'wunschliste_clone_prio_feedback', 'wunschliste_deals', 'gaming', 'gaming_ausbau', 'gaming_spotify', 'gaming_launcher',
    'gaming_profilbild', 'druck3d', 'druck3d_server', 'druck3d_settings', 'druck3d_host', 'wunschliste_steam', 'hub', 'haushalt', 'gruppen_kalender', 'spiele', 'spiele_statistik', 'spiele_sammlung', 'spiele_kalender')
  $fehlt = Get-ChildItem "$repo\supabase\*.sql" | % BaseName | ? { $_ -notin $reihe -and $_ -notin 'freunde_bekannte_v2', 'freunde_bekannte_v2_rueckweg' }
  if ($fehlt) { throw "Nicht in der Reihenfolge: $($fehlt -join ', ') (lokal-db.ps1 ergaenzen)" }

  $mig = "$repo\supabase\migrations"
  if (Test-Path $mig) { Remove-Item $mig -Recurse -Force }
  New-Item -ItemType Directory $mig | Out-Null
  $n = 0
  $utf8 = New-Object Text.UTF8Encoding $false
  function Add-Mig([string]$quelle, [string]$name) {
    $script:n++
    $ziel = Join-Path $mig ('{0:D14}_{1}.sql' -f (20260101000000 + $script:n), $name)
    [IO.File]::WriteAllText($ziel, [IO.File]::ReadAllText($quelle, [Text.Encoding]::UTF8), $utf8)
  }
  foreach ($r in $reihe) { Add-Mig "$repo\supabase\$r.sql" $r }
  Add-Mig "$PSScriptRoot\testdaten.sql" 'testdaten_alt'
  if (-not $OhneV2) { Add-Mig "$repo\supabase\freunde_bekannte_v2.sql" 'freunde_bekannte_v2' }
  Write-Host "$n Migrationen erzeugt."

  # Stack starten (erstes Mal: Images laden, dauert) und alles frisch einspielen
  Invoke-Supabase start
  Invoke-Supabase db reset --no-seed

}

if (-not $OhneV2) { Invoke-Psql "$PSScriptRoot\tests.sql"; Invoke-Psql "$PSScriptRoot\gruppen-kalender-tests.sql"; Invoke-Psql "$PSScriptRoot\spiele-tests.sql"; Invoke-Psql "$PSScriptRoot\spiele-statistik-tests.sql"; Invoke-Psql "$PSScriptRoot\spiele-sammlung-tests.sql"; Invoke-Psql "$PSScriptRoot\spiele-kalender-tests.sql"; Write-Host 'Tests bestanden.' }
Invoke-Supabase status
