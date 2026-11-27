# Hosting auf dem Tiny-PC (Betriebsanleitung)

Skeison Web läuft heute über GitHub Pages (`.github/workflows/pages.yml`). Dieser Ordner beschreibt und enthält alles, damit die Seite künftig zusätzlich von einem eigenen Rechner ausgeliefert wird, mit **Produktion** und **Staging**. GitHub Pages bleibt bis zur Umstellung unverändert live.

Stand: **Phase 3 (Build und Deploy)**. Rauchtest und Entwicklungsumgebung folgen mit Phase 4.

## Aufbau

| | |
|---|---|
| Rechner | TINY-BACKUP, Lenovo ThinkCentre Tiny, i5-7400T, 16 GB, 128 GB NVMe |
| System | **Windows 11 Pro, nativ** (kein WSL: Virtualisierung ist im BIOS aus) |
| Netz | LAN `192.168.178.82` (Fritz!Box), Tailscale `100.98.62.103`. Keine Ports im Router, von außen später nur über Cloudflare Tunnel |
| Verzeichnisse | `C:\srv\skeison\` (statt `/srv/skeison/`): `repo\`, `releases\`, `prod`, `staging`, `cache\`, `logs\`, `caddy\`, `backup\` |
| Webserver | Caddy als Dienst `caddy` (Konto `NT SERVICE\caddy`, kein Admin): Produktion `http://192.168.178.82:8080/`, Staging `http://192.168.178.82:8081/` (mit Passwort) |
| Dienst-Benutzer | `skeison`: kein Admin, darf sich weder lokal noch per RDP, Netz oder SSH anmelden; Aufgaben laufen als S4U ohne gespeichertes Passwort |
| Skripte | `hosting/windows/*.ps1` (Einrichtung, als Administrator), Build und Deploy später als Bash-Skripte (Git Bash, wie `pages.yml`) |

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
- BIOS: **„After Power Loss: Power On“**, damit der Tiny nach einem Stromausfall wieder startet. Für die lokale Supabase in Phase 4 zusätzlich **Intel Virtualization Technology (VT-x)** einschalten.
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
| `Daten` | alle 6 Stunden (00:17, 06:17, …) | `deploy daten`: gleicher Commit, Daten neu abrufen, neues Release für Staging und Produktion |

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
- **`prod`:** übernimmt **genau das Release von Staging** (gleiche Dateien, gleiche Daten). Zeigt vorher Commit, neue Commits und geänderte Dateien, warnt bei einem Rückschritt und fragt „ja/nein“. `--ja` überspringt die Frage (nur nach Zustimmung im Chat). Ab Phase 4 läuft vorher der Rauchtest; schlägt er fehl, bleibt Produktion unverändert.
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
| Aufgabe startet nicht (Ergebnis 0x8007052E o. ä.) | Kennwort ungültig: `70-aufgaben.ps1` erneut ausführen |