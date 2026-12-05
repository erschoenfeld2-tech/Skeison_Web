# Phase 2: Ordner unter C:\srv\skeison, Rechte und Repo-Klon (hosting/README.md). Als Administrator ausfuehren.
# Kann erneut laufen: vorhandene Ordner und der Klon bleiben, die Rechte werden jedes Mal komplett neu gesetzt.
#   Ordner         Inhalt                                                        skeison   NT SERVICE\caddy
#   repo\          Klon von GitHub (oeffentlich, anonym ueber HTTPS: nur lesen)  aendern   -
#   releases\      fertige Staende <datum>-<commit>, die letzten 10 bleiben      aendern   lesen
#   cache\         Steam-, Valorant- und Statistik-Stand zwischen den Builds     aendern   -
#   logs\          Build-, Deploy- und Caddy-Protokolle                          aendern   aendern
#   caddy\         Caddyfile, Staging-Zugang (nur Administratoren aendern)       lesen     lesen
#   caddy\aktiv\   welches Release prod und staging zeigen                       aendern   lesen
#   caddy-daten\   Caddys eigener Speicher                                       -         aendern
#   bin\           build.sh, deploy.sh, deploy.cmd (kopiert von 70-aufgaben.ps1)  lesen     -
#   geheim\.env    Schluessel fuer den Datenabruf (Besitzer skeison)              lesen+schreiben  -
#   caddy\staging-auth.caddy  bcrypt-Hash; skeison liest ihn fuer "caddy reload"  lesen     lesen
#   prod, staging  Verknuepfungen (Junctions) auf das aktive Release, nur zum Nachsehen
#   backup\        bleibt wie in Phase 1: nur Administratoren und SYSTEM
# Das Caddy-Konto gibt es erst, wenn 60-caddy.ps1 den Dienst angelegt hat; das Skript ruft dieses danach selbst auf.
[CmdletBinding()]
param(
  [string]$Wurzel = 'C:\srv\skeison',
  [string]$Dienstkonto = 'skeison',
  [string]$RepoUrl = 'https://github.com/erschoenfeld2-tech/Skeison_Web.git'
)
$ErrorActionPreference = 'Stop'

if (-not (Get-LocalUser -Name $Dienstkonto -ErrorAction SilentlyContinue)) { throw "Konto $Dienstkonto fehlt, zuerst 20-dienstbenutzer.ps1." }
$git = (Get-Command git -ErrorAction Stop).Source
$caddy = if (Get-Service caddy -ErrorAction SilentlyContinue) { 'NT SERVICE\caddy' } else { $null }

function Setze-Rechte([string]$pfad, [string[]]$regeln) {
  # Erst alle ausdruecklichen Rechte weg, dann Vererbung von oben abschneiden und nur die genannten setzen
  # Vererbungsflags (OI)(CI) gibt es nur bei Ordnern; bei Dateien verwirft icacls sonst die ganze Zuweisung
  & icacls.exe $pfad /reset /Q | Out-Null
  $v = if (Test-Path $pfad -PathType Container) { '(OI)(CI)' } else { '' }
  $a = @($pfad, '/inheritance:r', '/grant', "*S-1-5-32-544:${v}F", "*S-1-5-18:${v}F") + @($regeln | Where-Object { $_ })
  & icacls.exe @a | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "icacls $pfad meldet $LASTEXITCODE" }
}
function Caddy([string]$recht) { if ($caddy) { "${caddy}:$recht" } }

foreach ($d in 'repo', 'releases', 'cache', 'logs', 'caddy', 'caddy\aktiv', 'caddy-daten', 'bin', 'geheim') {
  New-Item -ItemType Directory -Force (Join-Path $Wurzel $d) | Out-Null
}

# Wurzel: skeison legt hier prod und staging an (Ersteller-Besitzer darf sie wieder aendern), sonst nur lesen
Setze-Rechte $Wurzel @("${Dienstkonto}:(RX,WD,AD)", '*S-1-3-0:(OI)(CI)(IO)M', (Caddy '(RX)'))
Setze-Rechte "$Wurzel\repo"        @("${Dienstkonto}:(OI)(CI)M")
Setze-Rechte "$Wurzel\releases"    @("${Dienstkonto}:(OI)(CI)M", (Caddy '(OI)(CI)RX'))
Setze-Rechte "$Wurzel\cache"       @("${Dienstkonto}:(OI)(CI)M")
Setze-Rechte "$Wurzel\logs"        @("${Dienstkonto}:(OI)(CI)M", (Caddy '(OI)(CI)M'))
Setze-Rechte "$Wurzel\caddy"       @("${Dienstkonto}:(OI)(CI)RX", (Caddy '(OI)(CI)RX'))
Setze-Rechte "$Wurzel\caddy\aktiv" @("${Dienstkonto}:(OI)(CI)M", (Caddy '(OI)(CI)RX'))
Setze-Rechte "$Wurzel\caddy-daten" @((Caddy '(OI)(CI)M'))
Setze-Rechte "$Wurzel\bin"         @("${Dienstkonto}:(OI)(CI)RX")
Setze-Rechte "$Wurzel\geheim"      @("${Dienstkonto}:(OI)(CI)RX")
$env_ = "$Wurzel\geheim\.env"
if (Test-Path $env_) {
  # Entspricht "chmod 600, gehoert skeison": nur skeison liest und schreibt (Administratoren duerfen es immer)
  Setze-Rechte $env_ @("${Dienstkonto}:(R,W)")
  & icacls.exe $env_ /setowner $Dienstkonto /Q | Out-Null
}
$auth = "$Wurzel\caddy\staging-auth.caddy"
if (Test-Path $auth) { Setze-Rechte $auth @((Caddy '(R)'), "${Dienstkonto}:(R)") }   # bcrypt-Hash; "caddy reload" liest ihn mit
Write-Host ("Ordner und Rechte unter $Wurzel gesetzt" + $(if ($caddy) { ' (mit Caddy-Konto).' } else { ' (Caddy-Konto folgt mit 60-caddy.ps1).' }))

# Klon: alle Branches (main fuer die Seite, data fuer die Statistiken), Zeilenenden unveraendert wie bei Pages
$repo = "$Wurzel\repo"
if (-not (Test-Path "$repo\.git")) {
  & $git -c core.autocrlf=false clone --quiet $RepoUrl $repo
  if ($LASTEXITCODE -ne 0) { throw "git clone meldet $LASTEXITCODE" }
  & $git -C $repo config core.autocrlf false
  & $git -C $repo config fetch.prune true
  Write-Host "Repo geklont nach $repo"
} else { Write-Host "Repo ist schon da: $repo" }
# Besitzer skeison, sonst verweigert git ihm den Ordner ("dubious ownership")
& icacls.exe $repo /setowner $Dienstkonto /T /C /Q | Out-Null
Write-Host "Besitzer von $repo ist $Dienstkonto. Als Administrator dort: git -c safe.directory=* -C $repo ..."
