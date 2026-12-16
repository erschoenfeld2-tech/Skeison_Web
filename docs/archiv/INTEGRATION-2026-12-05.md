# Integration 05.12.2026

Lokaler Branch `lokal/integration-2026-12-05` (von `main`, Worktree `.wt/integration-2026-12-05`). Er fasst alle Stände von heute zusammen.
Nichts ist gepusht, nichts ist live. **Live geschaltet wird erst nach Erics Wort „Freigabe“.**

> ⚠️ **SQL noch nicht freigegeben, Test läuft:** `supabase/freunde_bekannte_v2.sql` ist enthalten, aber noch nicht eingespielt.
> Der Thread „Freunde/Bekannte“ testet sie gerade mit einer lokalen Supabase.

## Was zusammengeführt wurde

| Quelle | Stand | Wie |
|---|---|---|
| `lokal/freunde-bekannte` | `0ed214f` (enthält auch `claude/hauptseite-lokales-hosting` bis `3e1ae64`) | Merge, ohne Konflikte |
| `claude/gaming-profil-bearbeiten-neu` | `bc00970` | Merge, ohne Konflikte (`site/assets/fx.css` und `site/gaming/index.html` automatisch zusammengeführt) |
| Impressum/Datenschutz (Haupt-Checkout, nicht committet) | Dateistand vom 05.12., 20:40 | übernommen als eigener Commit, **ohne** `site/index.html.bak-2026-12-05` |

**Nicht enthalten** (noch offen in anderen Threads):
- nicht committete Änderungen in `.wt/freunde-bekannte`: `hosting/dev/lokal-db/lokal-db.ps1` (geändert), `hosting/dev/lokal-db/seite-lokal.mjs` (neu). Sie gehören zum laufenden SQL-Test.
- Screenshot-Ordner `screenshots-gaming-editor/` und `screenshots-integration/` (nur zum Ansehen, nicht für Git).

## Änderungen nach Bereich

### Hauptseite
- **Impressum** (`site/impressum/index.html`, neu) und **Datenschutzerklärung** (`site/datenschutz/index.html`, neu). Erics Kontakt steht als Letztes auf der Impressumsseite.
- Fußzeile mit Links auf Impressum und Datenschutz (`site/index.html`).
- **Gaming-Kachel:** Angemeldet erscheint das Gesicht des eigenen Minecraft-Skins, sonst ein Controller. Vorher stand dort für alle der Skeison-Skin (`site/main.js`, `site/main.css`).

### Gaming
- **Bearbeiten-Fenster neu** (`site/gaming/editor.js`, `site/gaming/editor.css` neu, ein Stylesheet-Link in `site/gaming/index.html`, eine Zeile in `site/assets/fx.css`):
  - abgerundetes Fenster im Stil der Hauptseite (Anthrazit, gelbe Linien, Systemschrift), am Handy ganzer Bildschirm
  - nummerierte Bereiche in Gruppen
  - feste Leiste unten mit Speicherstand, „Ungespeicherte Änderungen“, **Abbrechen** und **Speichern**, Rückmeldung „Gespeichert ✓“ oder Fehler
  - Speicher-Aufrufe und Feldnamen unverändert
- Menü **„Dein Profil“** oben rechts im gleichen Stil.
- **Avatar-Symbole mit Farbe** aus der Wunschliste (z. B. Ethan: `☯︎|#f5f5f5`) erscheinen als farbiges Zeichen statt als Text, der über Name und Bild hinausragte (`site/gaming/gaming.js`).

### Freunde und Bekannte (Wunschliste und Gaming) – Entwurf
- Ein System für beide Seiten: eine Stufe je Verbindung (Freund/Bekannt). Freundschaft gilt nur mit Zustimmung beider, Zurückstufen auf Bekannt ist möglich (`supabase/freunde_bekannte_v2.sql`, mit Rückweg am Ende).
- Baustein **„Personen“** (`site/shared/meine-leute.js`, `.css`): Freunde, Bekannte, Anfragen; Abzeichen und Knöpfe für Profilseiten.
- **Wunschliste:** Freunde-Seite „Personen & Gruppen“ mit getrennten Abschnitten und Anfragen, Stufe auf der Freundesseite und in Auswahllisten, Schalter „Größen auch Bekannten zeigen“ (Standard aus) (`site/wunschliste/app.js`, `index.html`, `style.css`).
- **Gaming:** Knopf „Personen“, „Freundschaft anfragen“ statt „Als Bekannte anfragen“, „Alle Profile“ nach Stufe (`site/gaming/profile.js`, `profile.css`, ein Skript-Link in `site/gaming/index.html`).
- Lokale Supabase für Tests: `supabase/config.jsonc`, `supabase/.gitignore`, `hosting/dev/lokal-db/` (Testdaten, Tests).

### Hosting auf den Tinys (aus `claude/hauptseite-lokales-hosting`, schon vor heute committet)
- `hosting/`: Windows-Einrichtung (Caddy, Aufgaben, Node), Build/Deploy, Vorschau-Server, Rauchtest, Wächter mit healthchecks.io, ntfy-Alarm, Backup mit restic auf tiny-lab, Rückfall.

## Reihenfolge zum Live-Schalten (erst nach „Freigabe“)

1. **SQL:** `supabase/freunde_bekannte_v2.sql` einspielen, **erst wenn der Test im Thread Freunde/Bekannte bestanden ist**. Danach im README unter „Reihenfolge der Ergänzungen“ eintragen. Der Rückweg steht am Ende der Datei.
2. **Seite:** den Stand dieses Branches veröffentlichen (laut neuem Ablauf über Vorschau und Rauchtest auf den Tinys, nicht über GitHub).
   - Die neue Personen-/Freunde-Logik in der Seite braucht die neuen Funktionen aus Schritt 1 (`wl_my_people`, `wl_request_upgrade` …). **Seite nicht vor der SQL veröffentlichen.**
   - Editor, Impressum, Datenschutz, Hauptseiten-Kachel und Avatar-Fix brauchen keine Datenbankänderung.
3. Nach dem Live-Schalten kurz prüfen:
   - Hauptseite mit Fußzeilen-Links
   - `/impressum/` und `/datenschutz/`
   - `/gaming/`: Bearbeiten öffnen, etwas speichern
   - Ethans Profilbild
   - Wunschliste: Personen & Gruppen

## Lokal ansehen

Vorschau dieses Branches (ohne Anmeldung echt nutzbar; angemeldet spricht die Seite mit dem **echten** Supabase):

```powershell
cd C:\Users\HM_2\skeison-dev\.wt\integration-2026-12-05\site; python -m http.server 8932 --bind 127.0.0.1
```

Danach http://127.0.0.1:8932/ öffnen.

## Getestet (Playwright mit Edge, Supabase-Aufrufe nachgestellt, kein Netz)

- Hauptseite, `/impressum/`, `/datenschutz/`, `/wunschliste/`, `/gaming/`: laden mit Status 200 und ohne Konsolenfehler. Die Fußzeile verlinkt Impressum und Datenschutz.
- Gaming-Editor:
  - Öffnen; nach einer Eingabe erscheint „Ungespeicherte Änderungen“.
  - Speichern schickt dieselben Aufrufe wie vorher (`gp_profiles`, `gp_set_shares`; Konto über `gp-sync` und `gp_accounts`).
  - Ein Fehler wird rot gemeldet.
  - Abbrechen fragt nach und verwirft den Entwurf.
  - Am Handy ist die Leiste sichtbar, nichts ragt seitlich heraus.
- Avatar `☯︎|#f5f5f5` erscheint als ☯.
- Gaming-Kachel: abgemeldet Controller, angemeldet der eigene Skin.
- Der Baustein „Personen“ wird auf `/gaming/` geladen.

## Offene Tests

- `freunde_bekannte_v2.sql` gegen die lokale Supabase (Thread Freunde/Bekannte, läuft).
- Freunde/Bekannte von Ende zu Ende mit echten Funktionen: anfragen, annehmen, zurückstufen, Größen für Bekannte, Personen-Fenster auf Wunschliste und Gaming.
- Bearbeiten-Fenster mit echten Daten: Live-Prüfung von Konten, Bilder von valorant-api und Steam, Hochladen von Profilbild und Minecraft-Skins, Kreise und eigene Reiter (haben eigene Knöpfe).
- Gaming-Kachel mit einem echten Minecraft-Skin von Mojang.
- Rauchtest der Tinys (`hosting/test/rauchtest.mjs`) auf diesem Stand.
