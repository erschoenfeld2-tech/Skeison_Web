# Hosting auf dem Tiny-PC (Betriebsanleitung)

Skeison Web läuft heute über GitHub Pages (`.github/workflows/pages.yml`). Dieser Ordner beschreibt und enthält alles, damit die Seite künftig zusätzlich von einem eigenen Rechner ausgeliefert wird, mit **Produktion** und **Staging**. GitHub Pages bleibt bis zur Umstellung unverändert live.

Stand: **Phase 1 (Grundabsicherung)**. Einrichten, Deployen, Rollback und Fehlersuche für Webserver und Builds folgen mit Phase 2 und 3.

## Aufbau

| | |
|---|---|
| Rechner | TINY-BACKUP, Lenovo ThinkCentre Tiny, i5-7400T, 16 GB, 128 GB NVMe |
| System | **Windows 11 Pro, nativ** (kein WSL: Virtualisierung ist im BIOS aus) |
| Netz | LAN `192.168.178.82` (Fritz!Box), Tailscale `100.98.62.103`. Keine Ports im Router, von außen später nur über Cloudflare Tunnel |
| Verzeichnisse | `C:\srv\skeison\` (statt `/srv/skeison/`): `repo\`, `releases\`, `prod`, `staging`, `cache\`, `backup\` |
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
