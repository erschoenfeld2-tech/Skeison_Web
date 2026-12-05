# Lokale Supabase (Docker) aus den Dokumentations-Dateien unter supabase/ aufbauen. NUR lokal, nie gegen das echte Projekt.
# Voraussetzungen: Docker Desktop laeuft (WSL 2), Node (Supabase CLI ueber npx).
#   .\lokal-db.ps1            Migrationen erzeugen, Stack starten, Datenbank neu aufsetzen (inkl. Testdaten), Tests
#   .\lokal-db.ps1 -OhneV2    wie oben, aber ohne freunde_bekannte_v2.sql (alter Stand)
#   .\lokal-db.ps1 -NurTests  nur tests.sql gegen die laufende Datenbank
#   .\lokal-db.ps1 -Stopp     Stack anhalten
param([switch]$OhneV2, [switch]$NurTests, [switch]$Stopp)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot\..\..\..").Path
$sb = "npx --yes supabase@3.5.0"
Set-Location $repo

if ($Stopp) { Invoke-Expression "$sb stop"; return }

function Invoke-Psql([string]$datei) {
  # psql im Datenbank-Container, Datei ueber stdin
  Get-Content $datei -Raw -Encoding utf8 | docker exec -i supabase_db_skeison psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q
  if ($LASTEXITCODE) { throw "psql-Fehler in $datei" }
}

if (-not $NurTests) {
  # Reihenfolge wie im Haupt-README (Wunschliste, Ergaenzungen, Gaming, 3D-Druck, zuletzt Freunde/Bekannte v2)
  $reihe = @('whitelist', 'wunschliste', 'wunschliste_sharing', 'wunschliste_profile_suggestions', 'wunschliste_fixes',
    'wunschliste_friend_links', 'wunschliste_hide_codes', 'wunschliste_hidden_lists', 'wunschliste_linked_items',
    'wunschliste_clone_prio_feedback', 'wunschliste_deals', 'gaming', 'gaming_ausbau', 'gaming_spotify', 'gaming_launcher',
    'gaming_profilbild', 'druck3d', 'druck3d_server', 'druck3d_settings', 'druck3d_host')
  $fehlt = Get-ChildItem "$repo\supabase\*.sql" | % BaseName | ? { $_ -notin $reihe -and $_ -ne 'freunde_bekannte_v2' }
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
  Invoke-Expression "$sb start"
  Invoke-Expression "$sb db reset --no-seed"
  if ($LASTEXITCODE) { throw 'db reset fehlgeschlagen' }
}

if (-not $OhneV2) { Invoke-Psql "$PSScriptRoot\tests.sql"; Write-Host 'Tests bestanden.' }
Invoke-Expression "$sb status"
