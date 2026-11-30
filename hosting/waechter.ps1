# Waechter (hosting/README.md, Phase 6). Laeuft alle 5 Minuten als Aufgabe \Skeison\Waechter unter SYSTEM
# (eingerichtet mit hosting/windows/90-waechter.ps1) und prueft den Betrieb: Caddy, Produktion, Staging, Speicher,
# SSD, Aufgaben, SSH, Tailscale, unerwartete Abschaltungen.
#   logs\waechter-status.txt   aktueller Stand aller Pruefungen (auch in "deploy status")
#   logs\waechter.log          nur Zustandswechsel (ok -> fehler usw.)
# Ist in geheim\waechter.env NTFY_URL eingetragen (92-ntfy.ps1), schickt er Zustandswechsel an ntfy auf tiny-lab
# (Handy) und bei jedem Lauf ein Lebenszeichen; bleibt das aus, meldet der Pruefer auf tiny-lab.
# Ist HEALTHCHECK_URL eingetragen (optional), meldet er sich zusaetzlich dort: "ok" bzw. ".../fail" mit der Liste
# der Pruefungen. Uebermittelt wird nur dieser Text (Release-Namen, freier Speicher usw.), keine Daten der Seite.
# Von Hand: powershell -File C:\srv\skeison\bin\waechter.ps1 [-OhneMeldung]
[CmdletBinding()]
param([string]$Wurzel = 'C:\srv\skeison', [switch]$OhneMeldung,
  # nur zum Testen anders setzen:
  [string]$ProdUrl = 'http://127.0.0.1:8080/', [string]$StagingUrl = 'http://127.0.0.1:8081/', [string]$EnvDatei = '', [string]$Logs = '')
$ErrorActionPreference = 'Stop'
$logs = if ($Logs) { $Logs } else { Join-Path $Wurzel 'logs' }
$zustandDatei = Join-Path $logs '.waechter-zustand.json'
$jetzt = Get-Date

# Letzter Zustand: je Pruefung Stufe und seit wann sie nicht ok ist
$alt = @{}
if (Test-Path $zustandDatei) {
  try { (Get-Content $zustandDatei -Raw | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $alt[$_.Name] = $_.Value } } catch { }
}

$ergebnis = New-Object System.Collections.Generic.List[object]
# Pruefe <name> <test> [eskalation]: test liefert @(stufe, text) mit stufe ok|warnung|fehler.
# Eine Warnung, die laenger als <eskalation> Minuten besteht, zaehlt als Fehler (0 = nie).
function Pruefe([string]$name, [scriptblock]$test, [int]$eskalation = 0) {
  try { $r = @(& $test) } catch { $r = @('fehler', "Pruefung selbst fehlgeschlagen: $($_.Exception.Message)") }
  $stufe = $r[0]; $text = $r[1]
  $seit = $jetzt
  if ($stufe -ne 'ok' -and $alt[$name] -and $alt[$name].Stufe -ne 'ok' -and $alt[$name].Seit) { $seit = [datetime]$alt[$name].Seit }
  $dauer = [int]($jetzt - $seit).TotalMinutes
  if ($stufe -eq 'warnung' -and $eskalation -gt 0 -and $dauer -ge $eskalation) { $stufe = 'fehler'; $text = "$text (seit $dauer Minuten)" }
  $ergebnis.Add([pscustomobject]@{ Name = $name; Stufe = $stufe; Text = $text; Seit = $seit })
}

function Abruf([string]$url) {   # Status, Kopfzeilen und Anfang des Inhalts, auch bei 401/500 ohne Ausnahme
  $anf = [Net.HttpWebRequest]::Create($url); $anf.Timeout = 10000; $anf.AllowAutoRedirect = $false
  try { $antw = $anf.GetResponse() } catch {
    $x = $_.Exception; while ($x.InnerException -and -not ($x -is [Net.WebException])) { $x = $x.InnerException }
    $antw = if ($x -is [Net.WebException]) { $x.Response } else { $null }
    if (-not $antw) { return [pscustomobject]@{ Status = 0; Kopf = @{}; Text = ''; Fehler = $x.Message } }
  }
  try {
    $leser = New-Object IO.StreamReader($antw.GetResponseStream())
    $puffer = New-Object char[] 65536; $n = $leser.Read($puffer, 0, $puffer.Length)
    [pscustomobject]@{ Status = [int]$antw.StatusCode; Kopf = $antw.Headers; Text = (New-Object string($puffer, 0, [Math]::Max($n, 0))) }
  } finally { $antw.Close() }
}

function Aktiv([string]$u) {   # Release, auf das caddy\aktiv\<u>.caddy zeigt
  $z = Get-Content (Join-Path $Wurzel "caddy\aktiv\$u.caddy") -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($z -match 'releases/([^/\s]+)\s*$') { $Matches[1] } else { $null }
}

function Aufgabe([string]$name) {
  $t = Get-ScheduledTask | Where-Object { $_.TaskPath -eq '\Skeison\' -and $_.TaskName -eq $name }
  if (-not $t) { return $null }
  [pscustomobject]@{ Zustand = "$($t.State)"; Info = ($t | Get-ScheduledTaskInfo) }
}
function Pruefe-Aufgabe([string]$name, [int]$hoechstensMin, [bool]$fehlerSofort) {
  $a = Aufgabe $name
  if (-not $a) { return @('fehler', 'Aufgabe fehlt') }
  if ($a.Zustand -eq 'Disabled') { return @('fehler', 'Aufgabe ist deaktiviert') }
  $r = $a.Info.LastTaskResult; $l = $a.Info.LastRunTime
  if ($r -eq 267011 -or -not $l -or $l.Year -lt 2000) { return @('warnung', 'noch nie gelaufen') }
  $vor = [int]($jetzt - $l).TotalMinutes
  if ($a.Zustand -ne 'Running' -and $vor -gt $hoechstensMin) { return @('fehler', "zuletzt vor $vor Minuten gelaufen (erwartet hoechstens $hoechstensMin)") }
  if ($r -eq 0 -or $r -eq 267009) { return @('ok', "zuletzt vor $vor Minuten, Ergebnis 0") }
  $stufe = if ($fehlerSofort) { 'fehler' } else { 'warnung' }
  @($stufe, ("letzter Lauf vor {0} Minuten mit Ergebnis 0x{1:X} (logs\deploy.log)" -f $vor, $r))
}

# ---- Pruefungen ----
Pruefe 'Caddy-Dienst' { $s = Get-Service caddy; if ($s.Status -eq 'Running') { @('ok', 'laeuft') } else { @('fehler', "Zustand $($s.Status)") } }

Pruefe 'Produktion' {
  $id = Aktiv 'prod'
  if (-not $id -or -not (Test-Path (Join-Path $Wurzel "releases\$id\.release"))) { return @('fehler', "aktives Release fehlt ($id)") }
  $a = Abruf $ProdUrl
  if ($a.Status -eq 0) { return @('fehler', "keine Antwort von ${ProdUrl}: $($a.Fehler)") }
  if ($a.Status -ne 200) { return @('fehler', "HTTP $($a.Status) auf $ProdUrl") }
  if ($a.Text -notmatch '<h1') { return @('fehler', 'Startseite ohne Ueberschrift') }
  if ($a.Kopf['X-Content-Type-Options'] -ne 'nosniff') { return @('warnung', "Sicherheits-Kopfzeilen fehlen ($id)") }
  @('ok', "HTTP 200, $id")
}

Pruefe 'Staging' {
  $id = Aktiv 'staging'
  if (-not $id -or -not (Test-Path (Join-Path $Wurzel "releases\$id\.release"))) { return @('fehler', "aktives Release fehlt ($id)") }
  $a = Abruf $StagingUrl
  if ($a.Status -eq 0) { return @('fehler', "keine Antwort von ${StagingUrl}: $($a.Fehler)") }
  if ($a.Status -eq 401) { return @('ok', "HTTP 401 (Passwort verlangt), $id") }
  if ($a.Status -eq 200) { return @('warnung', "HTTP 200 ohne Passwort ($id)") }
  @('fehler', "HTTP $($a.Status) auf $StagingUrl")
}

Pruefe 'Speicher' {
  $frei = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
  if ($frei -lt 5) { @('fehler', "nur noch $frei GB frei auf C:") } elseif ($frei -lt 10) { @('warnung', "nur noch $frei GB frei auf C:") } else { @('ok', "$frei GB frei auf C:") }
}

Pruefe 'SSD' {
  $d = @(Get-PhysicalDisk)
  $krank = @($d | Where-Object { "$($_.HealthStatus)" -ne 'Healthy' })
  if ($krank.Count) { return @('fehler', "Zustand: $(($krank | ForEach-Object { "$($_.FriendlyName) $($_.HealthStatus)" }) -join ', ')") }
  $temp = ($d | Get-StorageReliabilityCounter -ErrorAction SilentlyContinue | Measure-Object Temperature -Maximum).Maximum
  if ($temp -ge 70) { return @('warnung', "Healthy, aber $temp Grad") }
  @('ok', "Healthy, $temp Grad")
}

Pruefe 'Staging-Auto' { Pruefe-Aufgabe 'Staging-Auto' 10 $false } 30   # einzelne Netzfehler sind normal
Pruefe 'Daten' { Pruefe-Aufgabe 'Daten' 400 $true }                      # alle 6 Stunden; 1 = Build oder Rauchtest fehlgeschlagen

if (Aufgabe 'Backup') {   # erst, wenn das Backup eingerichtet ist (85-backup.ps1, 70-aufgaben.ps1)
  Pruefe 'Backup' {
    $f = Join-Path $logs 'backup-zuletzt.txt'
    if (-not (Test-Path $f)) { return @('warnung', 'noch kein erfolgreiches Backup (logs\backup.log)') }
    $h = [int]($jetzt - (Get-Item $f).LastWriteTime).TotalHours
    $snap = ((Get-Content $f) -match '^snapshot=') -replace '^snapshot=', ''
    if ($h -ge 168) { @('fehler', "letztes Backup vor $h Stunden, Snapshot $snap (tiny-lab aus? logs\backup.log)") }
    elseif ($h -ge 72) { @('warnung', "letztes Backup vor $h Stunden, Snapshot $snap (tiny-lab aus? logs\backup.log)") }
    else { @('ok', "letztes Backup vor $h Stunden, Snapshot $snap") }
  } 10080   # "noch kein Backup" nach 7 Tagen als Fehler
}

Pruefe 'Deploy-Sperre' {
  $s = Join-Path $logs '.sperre'
  if (-not (Test-Path $s)) { return @('ok', 'frei') }
  $min = [int]($jetzt - (Get-Item $s).CreationTime).TotalMinutes
  $wer = (Get-Content (Join-Path $s 'wer') -ErrorAction SilentlyContinue) -join ' '
  if ($min -gt 90) { @('warnung', "seit $min Minuten gesperrt: $wer") } else { @('ok', "Deploy laeuft ($min Minuten): $wer") }
}

Pruefe 'SSH' { $s = Get-Service sshd; if ($s.Status -eq 'Running') { @('ok', 'laeuft') } else { @('fehler', "Zustand $($s.Status)") } }
Pruefe 'Tailscale' { $s = Get-Service Tailscale; if ($s.Status -eq 'Running') { @('ok', 'laeuft') } else { @('fehler', "Zustand $($s.Status)") } }

Pruefe 'Abschaltungen' {
  $e = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Id = 41; StartTime = $jetzt.AddHours(-24) } -ErrorAction SilentlyContinue)
  $boot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
  if ($e.Count) { @('warnung', "unerwartet abgeschaltet (Strom?) vor dem Start um $($e[0].TimeCreated.ToString('dd.MM. HH:mm')), laeuft seit $($boot.ToString('dd.MM. HH:mm'))") }
  else { @('ok', "laeuft seit $($boot.ToString('dd.MM. HH:mm'))") }
}

# Oeffentliche Adresse (ab Phase 5, Eintrag OEFFENTLICH_URL in geheim\waechter.env)
$einst = @{}
$envDatei = if ($EnvDatei) { $EnvDatei } else { Join-Path $Wurzel 'geheim\waechter.env' }
if (Test-Path $envDatei) {
  Get-Content $envDatei | ForEach-Object { if ($_ -match '^\s*([A-Z_]+)\s*=\s*"?([^"]*?)"?\s*$') { $einst[$Matches[1]] = $Matches[2] } }
}
if ($einst['OEFFENTLICH_URL']) {
  Pruefe 'Oeffentlich' { $a = Abruf $einst['OEFFENTLICH_URL']; if ($a.Status -eq 200) { @('ok', 'HTTP 200') } elseif ($a.Status -eq 0) { @('warnung', "keine Antwort: $($a.Fehler)") } else { @('warnung', "HTTP $($a.Status)") } } 15
}

# ---- Auswerten ----
$gesamt = if ($ergebnis | Where-Object Stufe -eq 'fehler') { 'fehler' } elseif ($ergebnis | Where-Object Stufe -eq 'warnung') { 'warnung' } else { 'ok' }
$zeilen = @("Waechter $($jetzt.ToString('yyyy-MM-dd HH:mm:ss'))  Gesamt: $($gesamt.ToUpper())") + @($ergebnis | ForEach-Object { '{0,-8} {1,-14} {2}' -f $_.Stufe.ToUpper(), $_.Name, $_.Text })
$utf8 = New-Object Text.UTF8Encoding($false)
[IO.File]::WriteAllText((Join-Path $logs 'waechter-status.txt'), (($zeilen -join "`r`n") + "`r`n"), $utf8)

$log = Join-Path $logs 'waechter.log'
if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) { Move-Item $log "$log.1" -Force }
$neu = @{}
$wechsel = @()
foreach ($e in $ergebnis) {
  $vorher = if ($alt[$e.Name]) { $alt[$e.Name].Stufe } else { $null }
  if ($vorher -ne $e.Stufe -and ($vorher -or $e.Stufe -ne 'ok')) {
    $w = '{0}: {1} -> {2} ({3})' -f $e.Name, $(if ($vorher) { $vorher } else { 'neu' }), $e.Stufe, $e.Text
    [IO.File]::AppendAllText($log, $jetzt.ToString('yyyy-MM-dd HH:mm:ss') + " $w`r`n", $utf8); $wechsel += $w
  }
  $neu[$e.Name] = @{ Stufe = $e.Stufe; Seit = $e.Seit.ToString('o') }
}

# Meldung an ntfy auf tiny-lab (NTFY_URL, NTFY_BENUTZER, NTFY_KENNWORT in geheim\waechter.env, 92-ntfy.ps1):
# bei jedem Lauf ein Lebenszeichen (Thema skeison-puls, das prueft tiny-lab), bei Zustandswechseln eine Meldung
# aufs Handy (Thema skeison-alarm). Nicht zugestellte Wechsel werden beim naechsten Lauf nachgeholt.
function Sende-Ntfy([string]$thema, [string]$titel, [int]$prio, [string]$tags, [string]$text) {   # '' oder Fehlertext
  try {
    $a = [Net.HttpWebRequest]::Create("$($einst['NTFY_URL'].TrimEnd('/'))/$thema"); $a.Method = 'POST'; $a.Timeout = 10000
    $a.Headers['Authorization'] = 'Basic ' + [Convert]::ToBase64String($utf8.GetBytes("$($einst['NTFY_BENUTZER']):$($einst['NTFY_KENNWORT'])"))
    $a.Headers['Title'] = $titel; $a.Headers['Priority'] = "$prio"; $a.Headers['Tags'] = $tags
    $b = $utf8.GetBytes($text); $a.ContentType = 'text/plain; charset=utf-8'; $s = $a.GetRequestStream(); $s.Write($b, 0, $b.Length); $s.Close()
    $a.GetResponse().Close(); ''
  } catch { $x = $_.Exception; while ($x.InnerException) { $x = $x.InnerException }; $x.Message }
}
if ($einst['NTFY_URL'] -and -not $OhneMeldung) {
  $offen = @(@(if ($alt['_ntfy_offen'] -and $alt['_ntfy_offen'].Stufe) { $alt['_ntfy_offen'].Stufe -split "`n" }) + $wechsel | Select-Object -Last 30)
  if ($einst['NTFY_URL'] -notmatch '^(https://|http://(100\.\d+\.\d+\.\d+|127\.0\.0\.1)(:\d+)?/?$)') { $fehler = 'NTFY_URL muss https:// oder eine Tailscale-Adresse sein' }
  else {
    $fehler = Sende-Ntfy 'skeison-puls' 'Puls' 1 '' $zeilen[0]
    if (-not $fehler -and $offen.Count) {
      $prio, $tags = if ($offen -match '-> fehler') { 4, 'rotating_light' } elseif ($offen -match '-> warnung') { 3, 'warning' } else { 2, 'white_check_mark' }
      $fehler = Sende-Ntfy 'skeison-alarm' "Skeison Waechter: $($gesamt.ToUpper())" $prio $tags (($offen -join "`n") + "`n(gemeldet vom Web-Tiny)")
      if (-not $fehler) { $offen = @() }
    }
  }
  $meldung = if ($fehler) { "fehlgeschlagen: $fehler" } else { 'ok' }
  $vorher = if ($alt['_ntfy']) { $alt['_ntfy'].Stufe } else { 'ok' }
  if ($meldung -ne $vorher) { [IO.File]::AppendAllText($log, ('{0} Meldung an ntfy: {1}' -f $jetzt.ToString('yyyy-MM-dd HH:mm:ss'), $meldung) + "`r`n", $utf8) }
  $neu['_ntfy'] = @{ Stufe = $meldung; Seit = $jetzt.ToString('o') }
  $neu['_ntfy_offen'] = @{ Stufe = ($offen -join "`n"); Seit = $jetzt.ToString('o') }
}

# Meldung an healthchecks.io
if ($einst['HEALTHCHECK_URL'] -and -not $OhneMeldung) {
  $url = $einst['HEALTHCHECK_URL'].TrimEnd('/')
  $meldung = 'ok'
  if ($url -notmatch '^(https://|http://127\.0\.0\.1:)') { $meldung = 'HEALTHCHECK_URL muss mit https:// beginnen' }
  else {
    try {
      [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
      $ziel = if ($gesamt -eq 'fehler') { "$url/fail" } else { $url }
      Invoke-WebRequest -Uri $ziel -Method Post -Body $utf8.GetBytes(($zeilen -join "`n")) -ContentType 'text/plain; charset=utf-8' -UseBasicParsing -TimeoutSec 15 | Out-Null
    } catch { $meldung = "fehlgeschlagen: $($_.Exception.Message)" }
  }
  $vorher = if ($alt['_meldung']) { $alt['_meldung'].Stufe } else { 'ok' }
  if ($meldung -ne $vorher) { [IO.File]::AppendAllText($log, ('{0} Meldung an healthchecks.io: {1}' -f $jetzt.ToString('yyyy-MM-dd HH:mm:ss'), $meldung) + "`r`n", $utf8) }
  $neu['_meldung'] = @{ Stufe = $meldung; Seit = $jetzt.ToString('o') }
}
$neu['_lauf'] = @{ Stufe = $jetzt.ToString('o'); Seit = $jetzt.ToString('o') }
[IO.File]::WriteAllText($zustandDatei, ($neu | ConvertTo-Json -Depth 3), $utf8)

$zeilen | ForEach-Object { Write-Output $_ }
if ($gesamt -eq 'fehler') { exit 1 } else { exit 0 }
