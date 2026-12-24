# Hosting auf dem Tiny-PC (Betriebsanleitung)

Skeison Web läuft heute über GitHub Pages (`.github/workflows/pages.yml`). Dieser Ordner beschreibt und enthält alles, damit die Seite künftig zusätzlich von einem eigenen Rechner ausgeliefert wird, mit **Produktion** und **Staging**. GitHub Pages bleibt bis zur Umstellung unverändert live.

Stand: **Phase 6 begonnen (Wächter läuft, Backup auf tiny-lab eingerichtet)**. Domain und Cloudflare Tunnel folgen mit Phase 5, Backup und Umstellung mit Phase 6.

## Aufbau

| | |
|---|---|
| Rechner | TINY-BACKUP, Lenovo ThinkCentre Tiny, i5-7400T, 16 GB, 128 GB NVMe |
| System | **Windows 11 Pro, nativ** (kein WSL: Virtualisierung ist im BIOS aus) |
| Netz | LAN `192.168.178.82` (Fritz!Box), Tailscale `100.98.62.103`. Keine Ports im Router, von außen später nur über Cloudflare Tunnel |
| Verzeichnisse | `C:\srv\skeison\` (statt `/srv/skeison/`): `repo\`, `releases\`, `prod`, `staging`, `cache\`, `logs\`, `caddy\`, `backup\` |
| Webserver | Caddy als Dienst `caddy` (Konto `NT SERVICE\caddy`, kein Admin): Produktion `http://192.168.178.82:8080/`, Staging `http://192.168.178.82:8081/` (mit Passwort) |
| Dienst-Benutzer | `skeison`: kein Admin, darf sich weder lokal noch per RDP, Netz oder SSH anmelden; Aufgaben laufen mit einem Zufallskennwort, das nur die Aufgabenplanung kennt |
| Skripte | `hosting/windows/*.ps1` (Einrichtung, als Administrator), Build, Deploy und Rauchtest als Bash-Skripte (Git Bash, wie `pages.yml`), Vorschau und Rauchtest in Node |

Die PowerShell-Skripte enthalten nur ASCII (Windows PowerShell 5.1 liest Dateien ohne BOM sonst falsch), Kommentare also wie im übrigen Code ohne Umlaute.

## Phase 1: Grundabsicherung

Alle Skripte in einer PowerShell **als Administrator** im Ordner `hosting\windows` ausführen. Jedes kann erneut laufen.

| Schritt | Skript | Was es tut |
|---|---|---|
| 1 | `10-zeit-updates.ps1` | Zeitdienst automatisch, stündlicher Abgleich mit `de.pool.ntp.org`; Windows Update lädt automatisch und installiert täglich um 03:00 (Neustart dann ohne Rückfrage, Nutzungszeit 07:00–01:00), auch für andere Microsoft-Produkte; Defender-Signaturen; kein Standby |
| 2 | `20-dienstbenutzer.ps1` | Konto `skeison` mit zufälligem, nirgends gespeichertem Passwort, nur Gruppe Benutzer; Recht „Anmelden als Stapelverarbeitung“, verweigert: lokal, RDP, Netzwerk |
| 3 | `30-ssh.ps1 -Schluessel <datei.pub>` | Öffentlichen Schlüssel für Administratoren eintragen, Passwort-Anmeldung aus, `DenyUsers skeison`, Konfiguration mit `sshd -t` prüfen, sshd neu starten, Gegenprobe |
| 4 | `40-firewall.ps1` (vorher `-NurAnzeigen`) | Eingehend nur SSH, RDP und Ping aus LAN und Tailscale; Kernnetzwerk und Tailscale bleiben; alle übrigen eingehenden Erlaubnis-Regeln werden deaktiviert; Blockierungen werden protokolliert |
| – | `pruefen-grundschutz.ps1` | Zeigt den Stand aller Punkte, ändert nichts |

### Sicherheitsnetz bei SSH und Firewall

`30-ssh.ps1` und `40-firewall.ps1` rufen vorher `rueckfall.ps1` auf:

1. **Sichern:** Firewall (`netsh advfirewall export`) und `sshd_config` nach `C:\srv\skeison\backup\rueckfall\<zeit>\`.
2. **Scharf:** Eine einmalige Aufgabe `Skeison-Rueckfall` (als SYSTEM) spielt die Sicherung nach **10 Minuten** automatisch zurück.
3. Zugang testen (neue RDP-Verbindung, `ssh hm_2@192.168.178.82`, über Tailscale `ssh hm_2@100.98.62.103`).
4. Klappt alles: `.\rueckfall.ps1 -Entschaerfen`, und zwar **vor Ablauf der Zeit**, sonst wird trotz erfolgreichem Test zurückgespielt. Klappt etwas nicht: nichts tun, nach 10 Minuten ist der alte Stand zurück. Mehr Zeit zum Testen: `-Rueckfall 30`.

### Wieder reinkommen, falls etwas schiefgeht

In dieser Reihenfolge:

1. **Abwarten:** Der Rückfall-Timer stellt nach 10 Minuten Firewall und SSH wie vorher her.
2. **RDP** aus dem LAN oder über Tailscale. RDP wird nie abgeschaltet, nur auf LAN und Tailscale beschränkt.
3. **Claude-Code-Sitzung** auf dem Tiny (Desktop-App, Remote): Sie baut ihre Verbindung von innen nach außen auf und ist von eingehenden Regeln nicht betroffen. Dort `rueckfall.ps1 -Jetzt` ausführen lassen.
4. **Am Gerät** (Monitor und Tastatur), PowerShell als Administrator:
   - `C:\Users\HM_2\skeison-dev\hosting\windows\rueckfall.ps1 -Jetzt` (letzte Sicherung)
   - oder ganz zurück auf Windows-Standard: `netsh advfirewall reset` und in `C:\ProgramData\ssh\sshd_config` den Block „Skeison“ oben löschen, dann `Restart-Service sshd`.

### Bekannte Eigenheiten

- **Tailscale** legt eigene Regeln an (`Tailscale-In`, `Tailscale-Process`) und erneuert sie bei jedem Start. `Tailscale-In` erlaubt aus dem eigenen Tailnet **alle Ports** auf die Tailscale-Adresse. Wer das enger will, setzt die ACLs in der Tailscale-Verwaltung.
- **Neue Programme** können beim Start eine eigene Firewall-Regel anlegen lassen. `pruefen-grundschutz.ps1` listet solche Regeln auf. Abschalten mit `Disable-NetFirewallRule -Name <Name>` oder erneut `40-firewall.ps1`.
- **Neustart um 03:00** beendet eine offene RDP-Sitzung. Dienste (später Caddy, cloudflared, Aufgaben) starten danach von selbst.

### Selbst erledigen (nicht per Skript)

- Fritz!Box: **feste IP** (DHCP-Reservierung) für TINY-BACKUP auf `192.168.178.82`.
- BIOS: **„After Power Loss: Power On“**, damit der Tiny nach einem Stromausfall wieder startet (gesetzt, laut Besitzer am 30.11.2026). Für die lokale Supabase in Phase 4 zusätzlich **Intel Virtualization Technology (VT-x)** einschalten.
- Öffentlichen SSH-Schlüssel vom eigenen PC bereitstellen (z. B. `ssh-keygen -t ed25519`, dann den Inhalt von `id_ed25519.pub`). Der öffentliche Teil ist nicht geheim, der private bleibt auf dem PC.

## Phase 2: Webserver mit Produktion und Staging

Skripte wieder als Administrator in `hosting\windows`:

| Schritt | Skript | Was es tut |
|---|---|---|
| 1 | `50-verzeichnisse.ps1` | Ordner unter `C:\srv\skeison`, Rechte (Tabelle unten), Klon des Repos nach `repo\` |
| 2 | `60-caddy.ps1 -Zip <caddy_X_windows_amd64.zip> -Pruefsummen <caddy_X_checksums.txt>` | SHA-512 prüfen, `caddy.exe` nach `C:\Program Files\Caddy`, Dienst `caddy` als `NT SERVICE\caddy`, Caddyfile aus `hosting/caddy/` kopieren, mit `caddy validate` prüfen, starten. Ohne Parameter: nur das Caddyfile übernehmen und neu laden |
| 3 | `40-firewall.ps1 -NurEigeneRegeln -Rueckfall 30` | Eingehend zusätzlich 8080 und 8081, nur LAN und Tailscale |
| 4 | `65-staging-passwort.ps1` | Zugang für Staging selbst setzen (Benutzer `vorschau`, Passwort verdeckt, nur der bcrypt-Hash wird gespeichert). Bis dahin ist Staging mit einem unbekannten Zufallspasswort gesperrt |

Caddy aktualisieren: neues Release (Zip und `checksums.txt`) von github.com/caddyserver/caddy herunterladen und Schritt 2 mit den neuen Dateien wiederholen.

### Ordner und Rechte

| Ordner | Inhalt | `skeison` | Caddy |
|---|---|---|---|
| `repo\` | Klon von GitHub (öffentlich, anonym über HTTPS, nur lesen; erst bei einem privaten Repo braucht es einen Deploy-Schlüssel) | ändern (Besitzer) | – |
| `releases\` | fertige Stände `<datum>-<zeit>-<commit>`, je mit `.release` (Commit, Zeit, Art) | ändern | lesen |
| `cache\` | Steam-, Valorant- und Statistik-Stand zwischen den Builds | ändern | – |
| `logs\` | Caddy (`caddy.log`, `prod-zugriffe.log`, `staging-zugriffe.log`, je 10 MB, rotiert) und später Build/Deploy | ändern | ändern |
| `caddy\` | `Caddyfile`, `staging-auth.caddy` (nur Admins und Caddy) | lesen | lesen |
| `caddy\aktiv\` | `prod.caddy`, `staging.caddy`: welches Release gilt | ändern | lesen |
| `prod`, `staging` | Junctions auf das aktive Release, nur zum Nachsehen | ändern | – |

Als Administrator im Repo arbeiten: `git -c safe.directory=* -C C:\srv\skeison\repo …` (der Ordner gehört `skeison`). Im Explorer ohne Administratorrechte ist `C:\srv\skeison` gesperrt, das ist gewollt.

### Was Caddy ausliefert

- **Umschalten:** Welches Release gilt, steht in `caddy\aktiv\*.caddy` (`root * C:/srv/skeison/releases/<id>`). Neu schreiben, dann `caddy reload` lädt ohne Unterbrechung neu (Phase 3 macht das per `deploy`).
- **Beide:** `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` (Kamera, Mikrofon, Standort, Zahlung, USB aus; Zwischenablage und Teilen bleiben), kein `Server`-Header, auch auf Fehlerseiten. zstd/gzip. Content-Typen fest (nicht aus der Windows-Registry).
- **Cache:** mit `?v=<commit>` ein Jahr `immutable`; HTML, JSON und Manifest `no-cache` (Prüfung per ETag); alles andere 10 Minuten wie bei GitHub Pages.
- **Staging zusätzlich:** Basic-Auth, `X-Robots-Tag: noindex`, eigene `robots.txt` (alles gesperrt), `Content-Security-Policy-Report-Only`. Verstöße stehen in der Browser-Konsole. `'unsafe-inline'` für Skripte bleibt, bis `build.sh` Hashes für die kleinen Inline-Skripte erzeugt.
- **HSTS** erst, wenn HTTPS über die eigene Domain läuft (Phase 5).
- Die Seite läuft unter `/` (auf Pages unter `/Skeison_Web/`). Der Code nutzt nur relative Pfade, Änderungen waren nicht nötig.

### Fehlersuche

| Problem | Nachsehen |
|---|---|
| Seite nicht erreichbar | `Get-Service caddy`; `Get-NetTCPConnection -State Listen -LocalPort 8080,8081`; Firewall: `pruefen-grundschutz.ps1` und `C:\Windows\System32\LogFiles\Firewall\pfirewall.log` |
| Caddy startet nicht | `C:\srv\skeison\logs\caddy.log`; Ereignisanzeige, Windows-Protokolle → System (Quelle Service Control Manager); `& 'C:\Program Files\Caddy\caddy.exe' validate --config C:\srv\skeison\caddy\Caddyfile` |
| „Zugriff verweigert“ in `caddy.log` | Rechte neu setzen: `50-verzeichnisse.ps1` |
| Falsches Release | `Get-Content C:\srv\skeison\caddy\aktiv\*.caddy`, Release-Infos in `releases\<id>\.release` |
| Staging-Passwort vergessen | `65-staging-passwort.ps1` neu ausführen |
| Staging-Passwort wird nicht angenommen | Vor dem 28.11.2026 konnte `65-staging-passwort.ps1` bei einer auf UTF-8 gestellten Konsole drei unsichtbare Bytes (BOM) mit hashen. Das Skript mit dem aktuellen Stand erneut ausführen |

## Phase 3: Build, Deploy, Rollback

### Einrichten

| Schritt | Skript | Was es tut |
|---|---|---|
| 1 | `75-node.ps1 -Zip <node-vX-win-x64.zip> -Pruefsummen <SHASUMS256.txt>` | Node.js (24 LTS) nach `C:\Program Files\nodejs`, SHA-256 geprüft, ohne PATH-Eintrag |
| 2 | `70-aufgaben.ps1` (**selbst ausführen**) | `build.sh`, `deploy.sh`, `deploy.cmd` nach `C:\srv\skeison\bin` (skeison darf sie nur lesen), `.env`-Vorlage, Verlauf für Rollback, Aufgaben anlegen. Setzt dafür ein neues Zufallskennwort für `skeison`, das nur die Aufgabenplanung speichert. Nach jeder Änderung an `build.sh`/`deploy.sh` erneut ausführen (oder mit `-OhneAufgaben` nur die Skripte kopieren) |
| 3 | `C:\srv\skeison\geheim\.env` ausfüllen | `STEAM_API_KEY`, `HENRIK_API_KEY`, `VALORANT_RIOT_ID`, `VALORANT_REGION` wie in den GitHub-Secrets und -Variablen. Bearbeiten in einer Administrator-Sitzung, z. B. `notepad C:\srv\skeison\geheim\.env`. Nie ins Repo, in den Chat oder in Logs |

Warum nicht S4U (Aufgabe ohne gespeichertes Kennwort): Windows lehnt das für ein anderes Konto als das eigene mit „Zugriff verweigert“ ab, auch als SYSTEM und unabhängig von den Anmeldesperren. Mit der Anmeldeart „Kennwort“ bleiben die Sperren (lokal, RDP, Netz, SSH) bestehen; das Konto darf nur als Stapelverarbeitung laufen.

### Aufgaben (Aufgabenplanung, Ordner `\Skeison\`, als `skeison`)

| Aufgabe | Wann | Befehl |
|---|---|---|
| `Staging-Auto` | alle 2 Minuten | `deploy auto`: neuer Commit auf `main` → bauen → Staging. Still, wenn nichts Neues da ist |
| `Daten` | alle 6 Stunden (00:17, 06:17, …) | `deploy daten`: gleicher Commit, Daten neu abrufen, neues Release für Staging und Produktion. Produktion nur nach bestandenem Rauchtest, sonst bleibt sie auf dem alten Stand (Eintrag in `logs\deploy.log`) |

Produktion bekommt neuen **Code** nur über `deploy prod`.

### Deployen

Alle Befehle als Administrator (SSH als `hm_2` reicht):

```powershell
C:\srv\skeison\bin\deploy.cmd status
C:\srv\skeison\bin\deploy.cmd staging main            # oder ein Branch bzw. Commit
C:\srv\skeison\bin\deploy.cmd prod                    # Release von Staging unverändert übernehmen
C:\srv\skeison\bin\deploy.cmd rollback prod           # bzw. staging
C:\srv\skeison\bin\deploy.cmd daten
C:\srv\skeison\bin\deploy.cmd aufraeumen
```

- **`staging <ref>`:** holt `origin`, baut den Stand (`build.sh`) und stellt ihn auf Staging. Ein Branch-Deploy bleibt stehen, bis der nächste Commit auf `main` kommt.
- **`prod`:** übernimmt **genau das Release von Staging** (gleiche Dateien, gleiche Daten). Zeigt vorher Commit, neue Commits und geänderte Dateien, warnt bei einem Rückschritt und fragt „ja/nein“. `--ja` überspringt die Frage (nur nach Zustimmung im Chat). Vorher läuft der Rauchtest (Phase 4); schlägt er fehl, bleibt Produktion unverändert.
- **`rollback`:** zurück auf das vorige Release laut `logs\verlauf-<umgebung>.txt`. Zweimal hintereinander springt wieder vor.
- **Umschalten:** `caddy\aktiv\<umgebung>.caddy` neu schreiben, `caddy reload` (ohne Unterbrechung). Scheitert das Neuladen, bleibt der alte Stand.
- **Sperre:** Läuft schon ein Deploy, bricht ein zweiter mit Code 3 ab (`logs\.sperre`, nach 2 Stunden als verwaist freigegeben).
- **Releases:** die letzten 10 bleiben, dazu immer die aktiven von Produktion und Staging.

### Build (`hosting/build.sh`)

Entspricht `pages.yml`: `site/` und `tools/` des Commits (Bytes unverändert) → Steam, Valorant, Skins, Statistik abrufen (je höchstens 5 Minuten; der letzte Stand liegt in `cache\` statt im Actions-Cache) → `?v=<commit>` an CSS/JS → Prüfungen (Hauptseiten vorhanden, Versionsnummern gesetzt, alle JSON gültig) → `.release` (Commit, Zeit, Betreff, Datenstand) → in einem Schritt nach `releases\<datum>-<zeit>-<commit>` umbenennen. Ein Fehler beim Datenabruf blockiert nie, eine fehlgeschlagene Prüfung verhindert das Release.

### Protokolle

| Datei | Inhalt |
|---|---|
| `logs\deploy.log` | jeder Deploy, Rollback, Build-Ergebnis, Fehler (ab 5 MB rotiert, 5 alte Dateien) |
| `logs\build.log` | Ausgabe der Builds samt Zusammenfassung der Datenabrufe (ebenso rotiert) |
| `logs\verlauf-prod.txt`, `verlauf-staging.txt` | welches Release wann aktiv wurde (Grundlage für Rollback) |
| Aufgabenplanung | letzter Lauf und Ergebnis: `Get-ScheduledTask \| Where-Object TaskPath -eq '\Skeison\' \| Get-ScheduledTaskInfo` |

### Fehlersuche Build und Deploy

| Problem | Nachsehen |
|---|---|
| Staging bekommt neue Commits nicht | `deploy.cmd status` (main, zuletzt geholt), `logs\deploy.log`, Ergebnis der Aufgabe `Staging-Auto` |
| Build fehlgeschlagen | `logs\build.log` (letzter Block `=====`); Umgebungen bleiben unverändert |
| Daten fehlen oder sind alt | `deploy.cmd status` zeigt je Release `steam:ok` usw.; `.env` prüfen; letzter Stand in `cache\` |
| „Ein anderer Deploy läuft gerade“ | `logs\.sperre\wer`; hängt ein Lauf wirklich, den Ordner `logs\.sperre` löschen |
| Aufgabe startet nicht (Ergebnis 0x8007052E o. ä.) | Kennwort ungültig: `70-aufgaben.ps1` erneut ausführen || Rauchtest schlägt fehl | `logs\rauchtest.log` (letzter Block `=====`), Bildschirmfotos in `logs\rauchtest\` |

## Phase 4: Entwicklung und Rauchtest

### Entwicklungsumgebung

Der Dev-Klon liegt unter `C:\Users\HM_2\skeison-dev` (Konto `hm_2`), getrennt vom Repo des Dienstes unter `C:\srv\skeison\repo`. Dort wird gearbeitet, committet und gepusht; der Dienst holt nur.

**Vorschau mit Live-Reload** (`hosting/dev/vorschau.mjs`, nur Node-Bordmittel, keine Pakete):

```powershell
& 'C:\Program Files\nodejs\node.exe' C:\Users\HM_2\skeison-dev\hosting\dev\vorschau.mjs
```

- liefert `site/` unter `http://localhost:5500/` aus (wie Caddy unter `/`), lädt bei jeder Änderung neu
- nur auf dem Tiny selbst erreichbar (`127.0.0.1`), keine Firewall-Regel nötig. Vom eigenen PC über einen SSH-Tunnel: `ssh -L 5500:localhost:5500 hm_2@192.168.178.82`, dann `http://localhost:5500/`
- Optionen: anderer Ordner als erstes Argument, `--port N`, `--ohne-reload`
- Daten (`gaming/*.json` usw.) sind im Dev-Klon der Stand aus dem Repo; frische Daten gibt es auf Staging

### Rauchtest (`hosting/test/rauchtest.mjs`)

Prüft Hauptseite, Wunschliste, Gaming, 3D-Druck, Cobblemon und Cobblemon-Handbuch: HTTP 200, Überschrift sichtbar, Navigation vorhanden, keine unbehandelten Skriptfehler, keine fehlerhaften eigenen Dateien (CSS, JS, Bilder, JSON).

- **Supabase wird abgefangen** (wie in `CLAUDE.md`): leere Antworten, nie ein echter Aufruf, also keine Anmeldung und kein Schreiben. Bilder fremder Seiten werden nicht geladen, öffentliche Daten (GitHub, valorant-api, jsDelivr) dürfen gelesen werden.
- **Geprüft wird genau das Release**, das auf Produktion soll, über einen eigenen kleinen Server (nicht über Caddy, also ohne Staging-Passwort).
- **Browser:** `playwright-core` (Version fest in `hosting/test/package-lock.json`, ohne Abhängigkeiten und Install-Skripte) mit dem installierten **Microsoft Edge**; Playwright lädt keinen eigenen Browser.
- **Läuft automatisch** vor `deploy prod` und vor dem Umstellen von Produktion in `deploy daten`. Fehlt die Installation, verweigert `deploy prod` das Umstellen.
- Dauer etwa 15 Sekunden.

Einrichten (als Administrator, nach jeder Änderung an `rauchtest.mjs`, `vorschau.mjs`, `rauchtest.sh` oder der Paketliste erneut):

```powershell
C:\Users\HM_2\skeison-dev\hosting\windows\80-rauchtest.ps1
```

Kopiert die Skripte nach `C:\srv\skeison\bin` und installiert `playwright-core` mit `npm ci --ignore-scripts` genau in der Version aus `package-lock.json`.

Von Hand:

```powershell
& 'C:\Program Files\Git\bin\bash.exe' C:/srv/skeison/bin/rauchtest.sh <release-id>     # ein Release
cd C:\Users\HM_2\skeison-dev\hosting\test; & 'C:\Program Files\nodejs\node.exe' rauchtest.mjs ../../site   # Dev-Stand
& 'C:\Program Files\nodejs\node.exe' rauchtest.mjs --url http://localhost:8080/          # laufende Seite
```

`--bilder <ordner>` legt Bildschirmfotos fehlgeschlagener Seiten ab. Eine neue Seite kommt in die Liste `SEITEN` oben in `rauchtest.mjs`; sie braucht eine `h1` und `#navLinks`.

`playwright-core` aktualisieren: im Dev-Klon `npm install playwright-core@<version> --save-exact --ignore-scripts` in `hosting/test`, Rauchtest laufen lassen, `package.json` und `package-lock.json` committen, `80-rauchtest.ps1` ausführen.

### Lokale Supabase zum Testen (eingerichtet 05.12.2026)

VT-x ist an, WSL 2 und Docker Desktop laufen (nur solange `hm_2` angemeldet ist). Die Supabase CLI kommt über `npx` (Version fest im Skript). Alles in `hosting/dev/lokal-db/`, **nie gegen das echte Projekt**:

```powershell
C:\Users\HM_2\skeison-dev\hosting\dev\lokal-db\lokal-db.ps1                  # Migrationen aus supabase/*.sql (README-Reihenfolge), Testdaten, Tests
C:\Users\HM_2\skeison-dev\hosting\dev\lokal-db\lokal-db.ps1 -RueckwegTesten   # Rückweg in einer Transaktion prüfen, danach zurückrollen
C:\Users\HM_2\skeison-dev\hosting\dev\lokal-db\lokal-db.ps1 -Stopp
```

- `testdaten.sql`: 9 Testkonten (`<name>@skeison.test`, Passwort in der Datei) im Stand **vor** einer neuen Datei, damit auch die Übernahme des Bestands geprüft wird.
- `tests.sql`, `rueckweg-tests.sql`: Prüfungen in einer Transaktion, die zurückgerollt wird.
- `seite-lokal.mjs <anon-key>`: kopiert `site/`, stellt sie auf die lokale Supabase um und klickt die Abläufe mit Edge durch (Anon-Key aus `lokal-db.ps1`-Ausgabe, lokaler Demo-Schlüssel).
- Studio: `http://127.0.0.1:54323`, E-Mails landen in Mailpit `http://127.0.0.1:54324`.
- Neue SQL-Datei: in `$reihe` in `lokal-db.ps1` eintragen (sonst bricht das Skript ab).

### Vorschlag: lokales Supabase für Staging (noch nicht umgesetzt)

Heute spricht **auch Staging mit dem echten Supabase-Projekt** (`skeison-whitelist`). Wer auf Staging die Wunschliste ausprobiert, ändert echte Daten. Ein lokales Supabase würde das trennen.

**Voraussetzungen:**
- Supabase CLI und Docker Desktop (WSL 2). Dafür muss **im BIOS die Virtualisierung (VT-x) an** sein; heute ist sie aus.
- Platz reicht: 16 GB RAM, davon braucht der Supabase-Stack etwa 2–3 GB, dazu rund 87 GB frei auf `C:`.
- Docker Desktop läuft unter einem angemeldeten Konto, nicht als echter Dienst. Nach einem Neustart steht das lokale Supabase also erst nach einer Anmeldung von `hm_2` (oder einem Autostart mit automatischer Anmeldung) wieder.

**Aufbau:**
1. Supabase CLI installieren, im Dev-Klon `supabase init`, dann die Dateien unter `supabase/` in der Reihenfolge aus dem Haupt-`README.md` als Migrationen übernehmen. Edge Functions aus `supabase/functions/` laufen mit `supabase start` mit.
2. Nur Testdaten (Seed-Datei), **keine Kopie der echten Daten**.
3. Caddy reicht auf Staging `/supabase/*` an `localhost:54321` weiter (REST, Auth, Realtime, Storage). So braucht es **keinen neuen Port und keine Firewall-Regel**, und es funktioniert später genauso hinter dem Tunnel. Studio (`54323`) und die Datenbank (`54322`) bleiben nur lokal.
4. **Build-Schalter:**
   - `build.sh` bekommt `SUPABASE=lokal` (nur für Staging).
   - Er ersetzt im Release die fest eingetragene URL `https://pumdupjmmvimlxqvuymg.supabase.co` und den Publishable Key durch `<staging-adresse>/supabase` und den lokalen Anon-Key.
   - Betroffen sind heute: `wunschliste/api.js`, `cobblemon/app.js`, `3d/config.js`, `gaming/gaming.js` (Avatar-Bilder) und die CSP im `<meta>` von `wunschliste/index.html`.
   - Kurslot (`lkxfxsadfxrxpsxnsqnb`) ist ein anderes Projekt und bliebe unverändert.
5. **Folge für `deploy prod`:** Ein Staging-Release mit lokalem Supabase darf nicht unverändert auf Produktion. Entweder baut `deploy prod` dann denselben Commit ohne Schalter neu (Rauchtest wie gehabt), oder es werden je Commit zwei Releases gebaut. Vorschlag: neu bauen. „Genau dasselbe Release“ gilt dann für den Code, nicht mehr für die Datei mit der Supabase-Adresse.
6. **Auth:** Anmeldelinks und Redirects zeigen im lokalen Stack auf die Staging-Adresse (`supabase/config.toml`). E-Mails fängt der lokale Mail-Catcher ab (Inbucket/Mailpit), es geht nichts an echte Adressen.

**Nicht betroffen:** das echte Supabase-Projekt. Es wird dafür nicht geändert.

**Aufwand:** etwa ein halber Tag, sobald VT-x an ist. Umsetzung nur nach OK.

## Phase 6: Betrieb, Backup, Umstellung

Stand: **Wächter eingerichtet, Backup auf tiny-lab eingerichtet und getestet, Alarm über ntfy auf tiny-lab eingerichtet (Handy offen)**. Die Umstellung braucht Phase 5 (Domain, Tunnel, Ausfallsicherung mit Worker).

### Ausgangslage

- **Eine einzige SSD** (NVMe 128 GB, gesund, 45 °C), kein zweites Laufwerk. Ein Backup auf dem Tiny selbst schützt also nur vor Bedienfehlern, nicht vor einem Ausfall.
- **Was nur hier liegt:**
  - `geheim\.env`, `geheim\waechter.env` und `caddy\staging-auth.caddy`
  - später die Zugangsdaten für den Cloudflare Tunnel
  - `cache\` (letzter Datenstand) und `logs\` mit dem Verlauf
  - zusammen unter 2 MB
- **Alles andere ist aus dem Repo wiederherstellbar:** Skripte, Caddyfile, Releases.
- **Keine Nutzerdaten auf dem Tiny.** Wunschliste, Gaming-Profile und 3D-Aufträge liegen in Supabase und bleiben dort. Der kostenlose Supabase-Tarif macht davon keine Sicherungen. Deshalb gibt es `hosting/lab/db-sicherung.ps1` für tiny-lab: jede Nacht ein Stand, mit restic verschlüsselt, aufgehoben 14 Tage, 8 Wochen und 6 Monate (einmal mit `-Einrichten` als Administrator anlegen). Hochgeladene Bilder sind darin nicht enthalten.
- **Drei unerwartete Abschaltungen** im November (Ereignis 41 am 15.11. zweimal und am 16.11.), vermutlich Stromausfall oder Stecker. Danach blieb der Tiny aus, bis jemand ihn einschaltete. Deshalb ist im BIOS jetzt „After Power Loss: Power On“ gesetzt (30.11.2026).
- **Energie:** Standby ist aus.
- **Updates:** Windows Update installiert um 03:00 und startet danach automatisch neu (Phase 1). Caddy, SSH und Tailscale starten von selbst wieder.

### Wächter (eingerichtet)

`hosting/waechter.ps1`, Aufgabe `\Skeison\Waechter`: alle 5 Minuten als SYSTEM. Eingerichtet und aktualisiert mit `hosting/windows/90-waechter.ps1` als Administrator.

| Prüfung | Fehler, wenn |
|---|---|
| Caddy-Dienst, SSH, Tailscale | Dienst läuft nicht |
| Produktion | `http://127.0.0.1:8080/` nicht 200, ohne Überschrift oder aktives Release fehlt (fehlende Sicherheits-Kopfzeilen: Warnung) |
| Staging | `:8081` antwortet nicht mit 401 (200 ohne Passwort: Warnung) |
| Speicher | unter 5 GB frei auf `C:` (unter 10 GB: Warnung) |
| SSD | nicht „Healthy“ (ab 70 °C: Warnung) |
| Staging-Auto | länger als 10 Minuten nicht gelaufen, oder seit 30 Minuten Fehler (einzelne Netzfehler sind normal) |
| Daten | länger als 6 Stunden 40 Minuten nicht gelaufen, oder letzter Lauf mit Fehler (Build oder Rauchtest) |
| Backup (sobald eingerichtet) | letztes erfolgreiches Backup älter als 7 Tage (ab 3 Tagen: Warnung) |
| Deploy-Sperre | Warnung, wenn länger als 90 Minuten gesperrt |
| Abschaltungen | Warnung für 24 Stunden nach einer unerwarteten Abschaltung (Ereignis 41) |
| Öffentlich (ab Phase 5) | `OEFFENTLICH_URL` aus `geheim\waechter.env` antwortet seit 15 Minuten nicht mit 200 |

- **Stand:** `logs\waechter-status.txt`, auch in `deploy.cmd status`.
- **Verlauf:** `logs\waechter.log`, nur Zustandswechsel wie `Produktion: ok -> fehler (…)`.
- **Von Hand:** `powershell -File C:\srv\skeison\bin\waechter.ps1 -OhneMeldung`
- Warum SYSTEM: Der Wächter liest Dienste, Aufgaben, SSD und Ereignisprotokoll. Das Skript liegt in `bin\`, wo nur Administratoren schreiben dürfen. `skeison` kann `waechter.env` nicht lesen.

### Alarm aufs Handy (ntfy auf tiny-lab)

Entscheidung vom 30.11.2026: lokal über ntfy statt healthchecks.io. Der Tiny kann seinen eigenen Ausfall nicht melden, deshalb schaut ein zweiter Rechner (tiny-lab) von außen zu.

| | |
|---|---|
| Server | **ntfy 2.37.2** auf tiny-lab (`http://100.96.103.53:8090`), Aufgabe `\Skeison\ntfy` als „Lokaler Dienst“, Daten in `C:\ProgramData\ntfy`. Firewall-Regel `Skeison-ntfy`: Port 8090 nur aus dem Tailnet. Bewusst nicht die erst 3 Tage alte 2.38.3 |
| ntfy-Update | Neue Version: Prüfsumme in `92-ntfy.ps1` und `lab/ntfy-einrichten.ps1` eintragen, dann wie beim Einrichten. **Smart App Control** kann den ersten Start der neuen `ntfy.exe` sperren (Aufgabe endet mit `0x800711C7`). Nichts tun: Die Aufgabe `\Skeison\ntfy` startet nach einer Minute selbst neu, dann läuft sie (so beim Einrichten am 30.11.2026) |
| Zugänge | Ohne Anmeldung kein Zugriff (`deny-all`). `waechter` (Web-Tiny) darf nur senden, `pruefer` (tiny-lab) sendet Alarm und liest das Lebenszeichen, `handy` darf nur lesen. Zum Web-Tiny kommt nur der bcrypt-Hash des Wächter-Kennworts; das Kennwort steht in `geheim\waechter.env` (nur Administratoren und SYSTEM) |
| Wächter (hier) | sendet bei jedem Lauf ein Lebenszeichen (Thema `skeison-puls`) und bei jedem Zustandswechsel eine Meldung (Thema `skeison-alarm`): Fehler dringend, Warnung normal, wieder ok leise. Nicht zugestellte Meldungen holt er beim nächsten Lauf nach |
| Prüfer (tiny-lab) | `\Skeison\Pruefer` alle 5 Minuten als SYSTEM (`hosting/lab/pruefer.ps1`): Produktion über Tailscale erreichbar, Lebenszeichen vom Wächter in den letzten 20 Minuten. Alarm erst nach 10 Minuten (Neustart nach Updates), dann einmal, Entwarnung sofort. Sonntags ab 10 Uhr eine leise Wochenmeldung als Zeichen, dass der Alarmweg funktioniert. Protokoll `C:\ProgramData\skeison-pruefer\pruefer.log` |
| iPhone | Ohne Weckruf über ntfy.sh kommen Meldungen auf dem iPhone teils Stunden später. `ntfy-einrichten.ps1 -IPhone` trägt `upstream-base-url: https://ntfy.sh` ein; ntfy.sh bekommt dann nur eine Kennung der Nachricht, keinen Inhalt |
| Grenze | Fällt zu Hause Strom oder Internet aus, kann keiner der beiden Tinys dein Handy erreichen (unterwegs). Ist tiny-lab aus, schweigt der Alarm; das zeigt sich am ausbleibenden Backup und an der fehlenden Wochenmeldung |

**Einrichten:**

| Schritt | Wo | Was |
|---|---|---|
| 1 | Web-Tiny, Administrator | `92-ntfy.ps1 -NtfyZip <ntfy_2.37.2_windows_amd64.zip>`: Zugang für den Wächter in `waechter.env`, Paket in `C:\srv\skeison\ntfy\fuer-lab` (ntfy, `lab\ntfy-einrichten.ps1`, `lab\pruefer.ps1`, Hash) |
| 2 | Web-Tiny | Paket per Taildrop an tiny-lab (Befehl gibt Schritt 1 aus) |
| 3 | tiny-lab, Administrator | im Ordner mit den Dateien `powershell -ExecutionPolicy Bypass -File .\ntfy-einrichten.ps1` (iPhone: `-IPhone`). Prüft die Datei, richtet Server, Konten, Firewall-Regel und Prüfer ein |
| 4 | Handy | Tailscale und ntfy-App einrichten (unten) |
| 5 | tiny-lab, **selbst** | `.\ntfy-einrichten.ps1 -Handy`: Kennwort für die App festlegen, dann Probemeldung mit `pruefer.ps1 -Test` |

**Handy:**
1. **Tailscale** aus App Store oder Play Store, mit demselben Konto wie die Tinys anmelden, VPN erlauben. In der Liste müssen `tiny-backup` und `tiny-lab` erscheinen. Dauerhaft an: iPhone in der App „VPN On Demand“; Android unter Netzwerk → VPN → Tailscale „Durchgehend aktives VPN“ und Akku-Optimierung für Tailscale aus.
2. **ntfy** (Entwickler Philipp Heckel) installieren, Mitteilungen erlauben, auf Android Akku-Optimierung aus.
3. In der App **+**, Thema `skeison-alarm`, „Anderen Server verwenden“: `http://100.96.103.53:8090`, Benutzer `handy` mit dem Kennwort aus Schritt 5.

**Zusätzlich healthchecks.io (optional):** Trägt man in `waechter.env` `HEALTHCHECK_URL=` ein, meldet sich der Wächter zusätzlich dort (Period 5, Grace 15 Minuten). Das würde auch einen Ausfall von Strom oder Internet zu Hause per E-Mail melden. Übermittelt wird nur der Text aus `waechter-status.txt`.

Ein eigener Rauchtest gegen die laufende Produktion ist nicht nötig. `deploy daten` testet alle 6 Stunden genau das Release, das danach auf Produktion geht, und der Wächter prüft die Auslieferung durch Caddy.

### Backup (über Tailscale auf tiny-lab)

| | |
|---|---|
| Was | Alles, was sich nicht aus dem Repo neu bauen lässt: `caddy\` (Caddyfile, aktive Releases, Staging-Zugang), `cache\` (letzter Datenstand), `logs\` (Verlauf, ohne Bildschirmfotos), `geheim\.env`, später `cloudflared\`. Unter 2 MB |
| Nicht | Releases, Repo, `bin\` (alles aus dem Repo), `caddy-daten`, `geheim\backup.env` (Zugang zum Backup selbst), `geheim\waechter.env` (liest `skeison` nicht; Zugänge lassen sich neu erzeugen) |
| Werkzeug | **restic 0.19.1** auf dem Tiny, **rest-server 0.14.0** auf dem Backup-Rechner, dort zusätzlich restic für den Notfall (bewusst nicht die erst wenige Tage alten 0.20.0 bzw. 0.15.0). Prüfsummen fest in `85-backup.ps1` und `pc/rest-server.ps1` |
| Ziel | rest-server auf dem zweiten Tiny `tiny-lab` (Benutzer HM_3, `100.96.103.53:8000`), nur über Tailscale. Geplant war zuerst der PC `hyperion-rog`; der zweite Tiny läuft durchgehend (Entscheidung vom 28.11.2026). Er läuft als „Lokaler Dienst“ (kein Admin) im Modus `--append-only`: Der Tiny kann neue Stände ablegen, aber keine alten löschen oder überschreiben. Die Firewall von tiny-lab lässt nur diesen Tiny durch |
| Verschlüsselung | restic verschlüsselt auf dem Tiny, tiny-lab sieht nur verschlüsselte Blöcke. Unterwegs zusätzlich Tailscale (WireGuard) |
| Grenze | Beide Tinys stehen am selben Ort. Gegen Brand, Diebstahl oder Überspannung hilft das nicht; dafür später gelegentlich eine Kopie von `C:\SkeisonBackup` woanders hin (verschlüsselt, kann also z. B. auf einen USB-Stick oder in einen Cloud-Speicher) |
| Zugang | `geheim\backup.env` (nur `skeison` lesen und Administratoren): Adresse, zufälliger Zugang zum rest-server, restic-Kennwort. **Das restic-Kennwort gehört zusätzlich in deinen Passwort-Manager**, ohne es ist das Backup wertlos |
| Wann | Aufgabe `\Skeison\Backup` alle 2 Stunden als `skeison`, gesichert wird höchstens einmal am Tag. Ist tiny-lab aus oder im Ruhezustand, endet der Versuch mit Code 2 und es geht beim nächsten Mal weiter. Sonntags zusätzlich `restic check` |
| Protokoll | `logs\backup.log`, letzter Erfolg in `logs\backup-zuletzt.txt`; der Wächter meldet nach 3 Tagen ohne Backup eine Warnung, nach 7 Tagen einen Fehler |

**Einrichten** (einmalig):

| Schritt | Wo | Was |
|---|---|---|
| 1 | Tiny, Administrator | `85-backup.ps1 -ResticZip <restic_0.19.1_windows_amd64.zip> -RestServerZip <rest-server_0.14.0_windows_amd64.zip>`: restic nach `C:\Program Files\restic`, `backup.sh` nach `bin`, Vorlage `geheim\backup.env`, Paket für den Backup-Rechner in `C:\srv\skeison\backup\fuer-pc` (rest-server, restic, Einrichtungsskript). Anderes Ziel: `-ZielAdresse … -ZielName …` |
| 2 | Tiny, **selbst** | `85-backup.ps1 -Zugang`: restic-Kennwort zweimal eintippen (mindestens 16 Zeichen, ohne Anführungszeichen). Der Zugang zum rest-server wird zufällig erzeugt; ins Paket kommt nur sein bcrypt-Hash (`.htpasswd`) |
| 3 | Tiny, Administrator | Paket per Taildrop an tiny-lab schicken (SSH auf diesem Tiny nimmt nur Schlüssel an, `scp` von tiny-lab ginge also nicht): `Get-ChildItem -Force C:\srv\skeison\backup\fuer-pc -File \| ForEach-Object { & 'C:\Program Files\Tailscale\tailscale.exe' file cp $_.FullName tiny-lab: }` |
| 4 | tiny-lab, **Administrator** | Die Dateien kommen über Tailscale an (Downloads, sonst `tailscale file get $env:USERPROFILE\Downloads\skeison-backup`). Im Ordner mit den Dateien `Set-ExecutionPolicy -Scope Process Bypass`, dann `.\rest-server.ps1` (oder `-Ordner D:\SkeisonBackup`). Prüft die Dateien, installiert rest-server und restic, legt Ordner, Firewall-Regel `Skeison-Backup` und Aufgabe `\Skeison\Backup-Server` an. Es kommt nur eine Regel dazu, dein Zugang zu tiny-lab bleibt unverändert. Auf tiny-lab sollten Standby aus und im BIOS „After Power Loss: Power On“ sein |
| 5 | Tiny, **selbst** | `70-aufgaben.ps1` erneut: legt die Aufgabe `Backup` an (neues Zufallskennwort für `skeison` wie gehabt) |
| 6 | Tiny | erster Lauf: `& 'C:\Program Files\Git\bin\bash.exe' C:/srv/skeison/bin/backup.sh --jetzt` legt das Backup-Ziel an und sichert. Danach Probe-Wiederherstellung (unten) |

**Wiederherstellen** (z. B. auf neuer Hardware, restic-Kennwort aus dem Passwort-Manager):

```powershell
$env:RESTIC_REPOSITORY = 'rest:http://100.96.103.53:8000/tiny-backup/'
$env:RESTIC_REST_USERNAME = 'tiny-backup'; $env:RESTIC_REST_PASSWORD = '<aus backup.env oder neu erzeugt>'
& 'C:\Program Files\restic\restic.exe' snapshots
& 'C:\Program Files\restic\restic.exe' restore latest --target C:\wiederherstellung
```

Ist der Tiny weg und damit auch `backup.env`, kannst du direkt auf tiny-lab wiederherstellen (restic ist dort installiert). restic braucht dort nur das Kennwort: `& 'C:\Program Files\restic\restic.exe' -r C:\SkeisonBackup\tiny-backup restore latest --target …`. Alternativ auf dem Tiny mit `85-backup.ps1 -Zugang` einen neuen Zugang erzeugen und das Paket neu an tiny-lab schicken.

**Aufräumen** (selten nötig, ein Stand hat unter 2 MB): Wegen `--append-only` geht das nur auf tiny-lab, z. B. einmal im Jahr: `restic -r C:\SkeisonBackup\tiny-backup forget --keep-daily 14 --keep-weekly 8 --keep-monthly 12 --prune`.

### Umstellung (nach Phase 5)

Es gibt keine DNS-Umstellung weg von GitHub: Die Seite bekommt eine neue Adresse, `erschoenfeld2-tech.github.io/Skeison_Web/` bleibt daneben bestehen.

| Wann | Schritt |
|---|---|
| vorher | Phase 5 fertig: Tunnel, Staging mit Schutz, Supabase-Auth-URLs um die Domain **ergänzt** (alte bleiben), auf dem 3D-PC `ALLOWED_ORIGINS` um `https://<DOMAIN>` **ergänzt** (alte bleibt), Wächter und Backup laufen seit ein paar Tagen grün |
| Tag 0 | Rauchtest gegen `https://<DOMAIN>/` von außen, Anmeldung, Wunschliste und 3D-Auftrag einmal von Hand. Danach neue Adresse weitergeben |
| Tag 0–14 | Beide Adressen laufen. Der Tiny bekommt neuen Code über `deploy prod`. GitHub Pages baut ab der Umstellung nur noch den freigegebenen Stand (siehe Ausfallsicherung), vorher wie heute bei jedem Merge auf `main`. Täglich `waechter.log` ansehen |
| Tag 14 | Entscheidung, wie GitHub Pages weiterläuft (siehe unten). Bis dahin ändert sich dort nichts |

**Was Nutzer merken:**
- Die neue Adresse ist ein neuer Ursprung, deshalb muss man sich dort einmal neu anmelden. Auch die installierte Wunschliste-App gehört zur alten Adresse.
- Schon geteilte Links (`?liste=…`, `?profil=…`) zeigen auf `github.io`. Sie funktionieren weiter, solange GitHub Pages läuft.

**Nach Tag 14:**
- **Vorschlag:** GitHub Pages dauerhaft als Spiegel weiterlaufen lassen. Das kostet nichts, alte Links bleiben gültig, und es ist die eingebaute Notlösung.
- **Alternative:** Pages leitet auf die Domain weiter. Dafür müsste `site/` oder `pages.yml` geändert werden, also nur mit deiner Zustimmung.

### Ausfallsicherung mit Cloudflare Worker (Plan für Phase 5, noch nicht umgesetzt)

Entscheidung vom 01.12.2026: Fällt der Tiny aus, sehen Besucher sofort eine statische Kopie, nicht erst nach einem Alarm. Die Seite ist ohnehin statisch (Anmeldung, Wunschliste, Profile und 3D-Aufträge laufen im Browser gegen Supabase), die Kopie kann also fast alles. Es fehlt nur Staging.

| | |
|---|---|
| Kopie | GitHub Pages (`erschoenfeld2-tech.github.io/Skeison_Web/`), gebaut von `pages.yml` |
| Worker | liegt vor `<DOMAIN>/*`. Fragt zuerst den Tiny (Tunnel). Antwortet der mit 500 oder mehr (Tunnel weg: 530/Fehler 1033, Caddy weg: 502) oder nicht innerhalb von etwa 5 Sekunden, liefert er dieselbe Datei aus der Kopie. Er entscheidet bei jeder Anfrage neu, es gibt keinen Schalter zum Zurücklegen. Gleiche Domain heißt gleicher Ursprung: Anmeldungen bleiben gültig, geteilte Links zeigen weiter auf die Domain |
| `X-Quelle` | Der Worker setzt auf jede Antwort `X-Quelle: tiny` oder `X-Quelle: kopie` |
| Kosten | kostenloser Tarif: 100.000 Anfragen am Tag, jede Datei zählt |

**Geplante Änderungen** (Umsetzung nur nach OK; `pages.yml` erst am Tag 0 der Umstellung, vorher ist `github.io` die Live-Seite und soll jeden Merge bekommen):

1. **`pages.yml` baut nur den freigegebenen Stand:** `deploy prod` setzt den Branch (oder Tag) `produktion` auf den Commit, der auf Produktion geht. `pages.yml` baut nur noch davon, nicht mehr bei jedem Merge auf `main`; der Datenabruf alle 6 Stunden bleibt. So zeigt die Kopie denselben Code wie der Tiny und nie einen ungeprüften Stand. Offen:
   - Wie `produktion` zu GitHub kommt: Der Klon auf dem Tiny liest heute anonym. Entweder ein Deploy-Schlüssel mit Schreibrecht in `geheim\` (dann `main` per Regel gegen Pushes schützen), oder `pages.yml` liest den freigegebenen Commit aus `https://<DOMAIN>/build.json` (kein Schreibrecht auf dem Tiny nötig).
   - Die Umgebung `github-pages` erlaubt heute nur `main`. Entweder dort `produktion` zulassen, oder der Lauf startet auf `main` und checkt `produktion` aus.
2. **`/build.json` in jedem Stand:** `build.sh` und `pages.yml` schreiben `build.json` mit Commit, Bauzeit, Quelle (`tiny` oder `pages`) und Datenstand (`steam: ok` usw.). Caddy und Pages liefern JSON ohnehin ohne langen Cache aus.
3. **Prüfer auf tiny-lab erweitern:**
   - Kopie eingefroren: `build.json` der Kopie (direkt von `github.io`, nicht über den Worker) älter als 7 Stunden ist eine Warnung, älter als 13 Stunden ein Fehler. Grund: GitHub schaltet zeitgesteuerte Workflows in öffentlichen Repos nach 60 Tagen ohne Aktivität ab.
   - Commit der Kopie weicht länger als einen Tag von dem der Produktion ab: Warnung.
   - Öffentlich: `https://<DOMAIN>/` antwortet, und `X-Quelle` zeigt, ob gerade die Kopie einspringt (`kopie` länger als 10 Minuten: Alarm wie beim Ausfall).
4. **Wächter:** Die Prüfung `OEFFENTLICH_URL` zählt nur mit `X-Quelle: tiny` als ok. Sonst hielte er die Kopie für die eigene Seite.
5. **Worker im Detail:** nur GET und HEAD fallen auf die Kopie zurück; Weiterleitungen von GitHub Pages (Ordner ohne `/` am Ende) schreibt er auf die Domain um; `robots.txt` und Sicherheits-Kopfzeilen wie bei Caddy. Der Code kommt nach `hosting/cloudflare/`.

Die tägliche Neustartpause um 03:00 deckt der Worker gleich mit ab, ohne Alarm. Der Prüfer alarmiert erst nach 10 Minuten.

### Wenn der Tiny ausfällt

1. **Sofort:** Nichts tun, der Worker liefert die Kopie aus (siehe Ausfallsicherung). Der Prüfer auf tiny-lab meldet den Ausfall nach 10 Minuten aufs Handy. Spinnt der Worker selbst, die Route in Cloudflare abschalten; dann geht `<DOMAIN>` wieder direkt an den Tunnel. Supabase und 3D-Server kennen beide Adressen.
2. **Wiederherstellen auf neuer Hardware (1–2 Stunden):**
   - Windows 11 installieren, Repo klonen.
   - Die Skripte `hosting/windows/` in dieser Reihenfolge ausführen: `10` bis `40`, `60` (ruft `50` auf), `65`, `75`, `70`, `80`.
   - Mit `restic restore` `geheim\.env`, `staging-auth.caddy`, `cache\`, `logs\` und die Tunnel-Zugangsdaten zurückholen.
   - Dann `deploy staging main`, Rauchtest, `deploy prod`. Der Worker nimmt den Tiny von selbst wieder, sobald er antwortet. Jeder Schritt kommt mit Befehl in diese Anleitung.
3. **Ersatzrechner:** Jeder Windows-PC reicht. Der Tunnel hängt an den Zugangsdaten, nicht an der IP. DHCP-Reservierung und Firewall-Regeln sind nur fürs LAN nötig.

### Reihenfolge

1. ~~`90-waechter.ps1`: lokale Prüfungen~~ erledigt (27.11.2026).
2. Alarm über ntfy auf tiny-lab: Skripte fertig und gegen einen lokalen Test-Server geprüft (`92-ntfy.ps1`, `lab/ntfy-einrichten.ps1`, `lab/pruefer.ps1`), Zugang für den Wächter gesetzt, Paket liegt auf tiny-lab (30.11.2026). Auf tiny-lab eingerichtet: ntfy und Prüfer laufen, das Lebenszeichen vom Wächter kommt an. Offen: Handy und Probemeldung.
3. ~~Backup~~ eingerichtet (30.11.2026): erster Lauf, Probe-Wiederherstellung (13 von 13 Dateien gleich) und Sperre gegen Löschen vom Tiny aus (403) geprüft. Aufgabe `Backup` läuft als `skeison`, der Wächter prüft sie.
4. Phase 5 mit Ausfallsicherung (Worker, `build.json`, `pages.yml` auf `produktion`), dann Umstellung und Wiederherstellungsprobe.
