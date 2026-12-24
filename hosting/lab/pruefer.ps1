# Pruefer auf tiny-lab (hosting/README.md, Phase 6, Alarm ueber ntfy). Laeuft alle 5 Minuten als Aufgabe
# \Skeison\Pruefer unter SYSTEM (eingerichtet mit hosting/lab/ntfy-einrichten.ps1) und schaut von aussen auf den
# Web-Tiny. Der Waechter dort meldet seine eigenen Fehler selbst; hier geht es um den Fall, dass er das nicht mehr
# kann (Tiny aus, Netz weg, Waechter steht):
#   Webseite   Produktion (http://<Web-Tiny>:8080/) antwortet mit 200 und Ueberschrift
#   Skeison.de die oeffentliche Seite (Hetzner) antwortet mit 200 und Ueberschrift
#   Datenbank  Supabase nimmt Anfragen an (Anmeldedienst, ohne Daten zu lesen)
#   Sicherung  die Datenbank wurde in den letzten 30 Stunden gesichert (erst ab eingerichteter db-sicherung.ps1)
#   Puls       der Waechter hat in den letzten 20 Minuten ein Lebenszeichen an ntfy (Thema skeison-puls) geschickt
# Alarm (Thema skeison-alarm) erst, wenn eine Pruefung 10 Minuten lang nicht ok ist (Neustart nach Updates),
# Entwarnung, sobald sie wieder ok ist. Sonntags ab 10 Uhr eine leise Wochenmeldung, damit klar ist, dass der
# Alarmweg funktioniert.
#   pruefer.ps1          normaler Lauf
#   pruefer.ps1 -Test    Probemeldung an skeison-alarm schicken
[CmdletBinding()]
param([switch]$Test,
  [string]$Ordner = 'C:\ProgramData\skeison-pruefer',
  [string]$WebUrl = 'http://100.98.62.103:8080/',
  [string]$LiveUrl = 'https://skeison.de/',
  [string]$DbUrl = 'https://pumdupjmmvimlxqvuymg.supabase.co/auth/v1/health',
  [string]$DbSicherung = 'C:\ProgramData\skeison-dbsicherung',
  [string]$Ntfy = 'http://127.0.0.1:8090',
  [int]$PulsMinuten = 20, [int]$AlarmNachMinuten = 10)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$jetzt = Get-Date
$utf8 = New-Object Text.UTF8Encoding($false)
$log = Join-Path $Ordner 'pruefer.log'
$zustandDatei = Join-Path $Ordner 'zustand.json'
function Log([string]$t) { [IO.File]::AppendAllText($log, ('{0} {1}' -f $jetzt.ToString('yyyy-MM-dd HH:mm:ss'), $t) + "`r`n", $utf8) }
if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) { Move-Item $log "$log.1" -Force }

# Zugang zu ntfy (pruefer.env: NTFY_BENUTZER, NTFY_KENNWORT; nur Administratoren und SYSTEM)
$einst = @{}
Get-Content (Join-Path $Ordner 'pruefer.env') -ErrorAction SilentlyContinue | ForEach-Object { if ($_ -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') { $einst[$Matches[1]] = $Matches[2] } }
if (-not $einst['NTFY_BENUTZER'] -or -not $einst['NTFY_KENNWORT']) { Log 'pruefer.env fehlt oder unvollstaendig (ntfy-einrichten.ps1)'; exit 1 }
$auth = 'Basic ' + [Convert]::ToBase64String($utf8.GetBytes("$($einst['NTFY_BENUTZER']):$($einst['NTFY_KENNWORT'])"))

function Anfrage([string]$methode, [string]$url, [hashtable]$kopf = @{}, $text = $null) {   # $text ohne [string], sonst wird $null zu ''
  $a = [Net.HttpWebRequest]::Create($url); $a.Method = $methode; $a.Timeout = 10000; $a.AllowAutoRedirect = $false
  foreach ($k in $kopf.Keys) { $a.Headers[$k] = $kopf[$k] }
  if ($null -ne $text) { $b = $utf8.GetBytes($text); $a.ContentType = 'text/plain; charset=utf-8'; $s = $a.GetRequestStream(); $s.Write($b, 0, $b.Length); $s.Close() }
  try { $antw = $a.GetResponse() } catch {
    $x = $_.Exception; while ($x.InnerException -and -not ($x -is [Net.WebException])) { $x = $x.InnerException }
    $antw = if ($x -is [Net.WebException]) { $x.Response } else { $null }
    if (-not $antw) { return [pscustomobject]@{ Status = 0; Text = ''; Fehler = $x.Message } }
  }
  try { $r = New-Object IO.StreamReader($antw.GetResponseStream()); [pscustomobject]@{ Status = [int]$antw.StatusCode; Text = $r.ReadToEnd(); Fehler = '' } } finally { $antw.Close() }
}
function Melde([string]$titel, [int]$prio, [string]$tags, [string]$text) {   # Titel nur ASCII (HTTP-Kopfzeile)
  $r = Anfrage 'POST' "$Ntfy/skeison-alarm" @{ Authorization = $auth; Title = $titel; Priority = "$prio"; Tags = $tags } $text
  if ($r.Status -ne 200) { Log "Meldung an ntfy fehlgeschlagen: HTTP $($r.Status) $($r.Fehler)"; return $false }
  $true
}

if ($Test) {
  if (Melde 'Skeison: Probemeldung' 3 'test_tube' "Probemeldung von tiny-lab, $($jetzt.ToString('dd.MM.yyyy HH:mm')). Wenn du das liest, funktioniert der Alarmweg.") { 'Probemeldung gesendet.'; exit 0 } else { 'Probemeldung fehlgeschlagen, siehe pruefer.log'; exit 1 }
}

# ---- Pruefungen: @(ok|fehler, text) ----
$ergebnis = [ordered]@{}
$w = Anfrage 'GET' $WebUrl
$ergebnis['Webseite'] = if ($w.Status -eq 0) { @('fehler', "keine Antwort von ${WebUrl}: $($w.Fehler)") }
  elseif ($w.Status -ne 200) { @('fehler', "HTTP $($w.Status) auf $WebUrl") }
  elseif ($w.Text -notmatch '<h1') { @('fehler', 'Startseite ohne Ueberschrift') }
  else { @('ok', 'HTTP 200') }

$l = Anfrage 'GET' $LiveUrl
$ergebnis['Skeison.de'] = if ($l.Status -eq 0) { @('fehler', "keine Antwort: $($l.Fehler)") }
  elseif ($l.Status -ne 200) { @('fehler', "HTTP $($l.Status)") }
  elseif ($l.Text -notmatch '<h1') { @('fehler', 'Startseite ohne Ueberschrift') }
  else { @('ok', 'HTTP 200') }

# Ohne Schluessel antwortet der Dienst mit 401: auch das heisst "laeuft". Pausiert oder gestoert: 5xx, 540 oder keine Antwort
$d = Anfrage 'GET' $DbUrl
$ergebnis['Datenbank'] = if ($d.Status -in 200, 401) { @('ok', 'antwortet') } else { @('fehler', "Supabase: HTTP $($d.Status) $($d.Fehler)") }

if (Test-Path $DbSicherung) {
  $z = Join-Path $DbSicherung 'zuletzt.txt'
  $alter = if (Test-Path $z) { ($jetzt - (Get-Item $z).LastWriteTime).TotalHours } else { 999 }
  $ergebnis['Sicherung'] = if ($alter -le 30) { @('ok', "vor $([int]$alter) Stunden") } else { @('fehler', 'Datenbank seit ueber 30 Stunden nicht gesichert (sicherung.log)') }
}

$p = Anfrage 'GET' "$Ntfy/skeison-puls/json?poll=1&since=$($PulsMinuten)m" @{ Authorization = $auth }
$ergebnis['Puls'] = if ($p.Status -ne 200) { @('unklar', "ntfy hier antwortet nicht (HTTP $($p.Status) $($p.Fehler))") }
  else {
    $letzte = @($p.Text -split "`n" | Where-Object { $_ -match '"event":"message"' } | Select-Object -Last 1)
    if (-not $letzte.Count) { @('fehler', "seit $PulsMinuten Minuten kein Lebenszeichen vom Waechter (Tiny aus, Netz weg oder Waechter steht)") }
    else { $m = $letzte[0] | ConvertFrom-Json; @('ok', "zuletzt: $($m.message -split "`n" | Select-Object -First 1)") }
  }

# ---- Auswerten: Alarm erst nach $AlarmNachMinuten, Entwarnung sofort ----
$alt = @{}
if (Test-Path $zustandDatei) { try { (Get-Content $zustandDatei -Raw | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $alt[$_.Name] = $_.Value } } catch { } }
$neu = @{}; $alarme = @(); $entwarnungen = @()
foreach ($name in $ergebnis.Keys) {
  $stufe, $text = $ergebnis[$name]
  $a = $alt[$name]
  if ($stufe -eq 'unklar') { Log "${name}: $text"; if ($a) { $neu[$name] = $a }; continue }   # ohne ntfy kann hier ohnehin niemand gewarnt werden
  $seit = if ($stufe -ne 'ok' -and $a -and $a.Stufe -ne 'ok' -and $a.Seit) { [datetime]$a.Seit } else { $jetzt }
  $gemeldet = [bool]($a -and $a.Gemeldet -and $stufe -ne 'ok')
  if ($stufe -ne 'ok' -and -not $gemeldet -and ($jetzt - $seit).TotalMinutes -ge $AlarmNachMinuten) { $alarme += "${name}: $text (seit $($seit.ToString('HH:mm')))"; $gemeldet = $true }
  if ($stufe -eq 'ok' -and $a -and $a.Gemeldet) { $entwarnungen += "${name}: wieder ok ($text)" }
  if (-not $a -or $a.Stufe -ne $stufe) { Log "${name}: $(if ($a) { $a.Stufe } else { 'neu' }) -> $stufe ($text)" }
  $neu[$name] = @{ Stufe = $stufe; Seit = $seit.ToString('o'); Gemeldet = $gemeldet }
}
if ($alarme.Count) {
  if (-not (Melde 'Skeison: Stoerung' 5 'rotating_light' (($alarme -join "`n") + "`n(gemeldet von tiny-lab)"))) { foreach ($n in $neu.Keys) { if ($neu[$n].Stufe -ne 'ok') { $neu[$n].Gemeldet = $false } } }   # beim naechsten Lauf erneut
  else { Log "Alarm gesendet: $($alarme -join ' | ')" }
}
if ($entwarnungen.Count -and (Melde 'Skeison: Entwarnung' 2 'white_check_mark' (($entwarnungen -join "`n") + "`n(gemeldet von tiny-lab)"))) { Log "Entwarnung gesendet: $($entwarnungen -join ' | ')" }

# Wochenmeldung (sonntags ab 10 Uhr, einmal)
$woche = (Get-Culture).Calendar.GetWeekOfYear($jetzt, [Globalization.CalendarWeekRule]::FirstFourDayWeek, [DayOfWeek]::Monday)
$schluessel = "$($jetzt.Year)-$woche"
$letzteWoche = if ($alt['_woche']) { $alt['_woche'].Stufe } else { '' }
if ($jetzt.DayOfWeek -eq 'Sunday' -and $jetzt.Hour -ge 10 -and $letzteWoche -ne $schluessel) {
  $zusammen = ($ergebnis.Keys | ForEach-Object { "${_}: $($ergebnis[$_][1])" }) -join "`n"
  if (Melde 'Skeison: Wochenmeldung' 1 'calendar' "Alarmweg funktioniert.`n$zusammen") { $letzteWoche = $schluessel }
}
$neu['_woche'] = @{ Stufe = $letzteWoche; Seit = $jetzt.ToString('o'); Gemeldet = $false }
[IO.File]::WriteAllText($zustandDatei, ($neu | ConvertTo-Json -Depth 3), $utf8)
$ergebnis.Keys | ForEach-Object { '{0,-8} {1,-9} {2}' -f $ergebnis[$_][0].ToUpper(), $_, $ergebnis[$_][1] }
