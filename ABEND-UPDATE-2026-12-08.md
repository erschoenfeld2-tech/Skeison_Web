# Abend-Update 08.12.2026

Branch `abend-update-2026-12-08` (lokal `lokal/abend-update-2026-12-08`, Worktree `C:\Users\tiny-lab\skeison-dev\wt-abend-update-2026-12-07`), aufgesetzt auf `main` f8f9224 (= Abend-Update 07.12., live).
Enthalten: `lokal/abend-2026-12-08` bis `8cc7d0e` aus der Games-Sitzung. Details zu den Live-Schritten: `LIVE-CHECKLISTE.md`.

## Inhalt

- **Games-Hotfix** (`3a4a0db`):
  - Treffen-Schutz: Trigger `private.sp_meeting_guard`. Ersteller, Beginn und Beitrittscode bleiben fest, ein beendetes Treffen bleibt beendet.
  - Richtwerte: Preise schreibt nur der Server (Edge Function `sc-prices`), monatlicher Lauf per pg_cron. Einen eigenen Preis gibt es je Nutzer nur in der eigenen Sammlung.
  - Scan: Kanten und Entzerren, Nachbarziffern per Bildvergleich.
  - QR-Code im offenen Spieler-Fenster, Offline über `sw.js`.
  - In der App öffnet `openExternal` nur http/https/mailto/tel.
- **Indizes nach Supabase-Advisor** (`c6df3f3`): `supabase/spiele_advisor.sql` legt 14 Indizes auf Fremdschlüssel an.
- **Konto löschen** (`c6df3f3`): Edge Function `wl-account` (Aktion `admin-delete`) löscht vorher die Kartenfotos in `sc-photos/<konto-id>/`. Test: `konto-loeschen-lokal.mjs`.
- **Webcam-Scan am Rechner** (`8cc7d0e`): volle Auflösung bis 4K, Tests robuster.

## Datenbank

Schon live (laut Thread am 08.12. eingespielt): `spiele_review.sql`, `spiele_preise.sql`, Edge Functions `sc-prices` und `sc-ref-image`.
Noch einzuspielen: nur `supabase/spiele_advisor.sql`. Die Datei enthält nur Indizes (`create index if not exists`) und lässt sich beliebig oft ausführen.
Die sechs Dateien vom 07.12. sind in diesem Branch unverändert: `git diff f8f9224 -- supabase/` zeigt nur `spiele_review.sql`, `spiele_preise.sql`, `spiele_advisor.sql`, `functions/sc-prices` und `functions/wl-account`.

## Livegehen

1. `supabase/spiele_advisor.sql` im SQL-Editor ausführen.
2. Edge Function `wl-account` neu deployen. Verify JWT bleibt wie bisher eingestellt.
3. PR mergen, Seite deployen.
4. APKs: Weil sich `android-app/games/.../MainActivity.java` ändert (`openExternal`), baut der Android-Workflow nach dem Merge alle drei Apps neu und erneuert `app-latest`, `haushalt-latest` und `games-latest`. Für SK Games ist das ein echtes Update, Wunschliste und Haushalt bekommen nur eine neue Versionsnummer.

## Getestet

Eigene Kopie der lokalen Datenbank mit eigenem API-Stack, danach wieder gelöscht. Erics Testumgebung wurde nicht angefasst.

- **Migrationen:** die 6 Live-Dateien, danach `spiele_review`, `spiele_preise` und `spiele_advisor` in einem Stand wie live: alle fehlerfrei. pg_cron gibt es nur in der Datenbank `postgres`, deshalb lief es mit einem Ersatz für `cron.schedule`; der Monatslauf selbst ist also nicht getestet.
- **SQL-Tests:** Haushalt 80, Gruppen-Kalender 73, Spiele 62, Statistik 82, Sammlung 75 und Spiele-Kalender 22 ok.
- **Browser-Tests:**
  - games-lokal 24, games-statistik 35, games-kalender-hub 24, games-design 32, games-nutzertest 10, gruppen-kalender 45 und haushalt 37 ok.
  - games-preise 17 ok in 3 von 4 Läufen. Ein Lauf scheiterte am Scryfall-Abstand (gemessen 56 ms statt mindestens 80 ms), ein Lauf hing beim Start.
- **Nicht gelaufen:**
  - `games-sammlung-lokal.mjs` (braucht die Edge Function `sc-ref-image` und Storage)
  - `konto-loeschen-lokal.mjs` (schreibt in den Storage der Haupt-Datenbank)
- **Seitenrundgang** am Computer und am Handy (9 Seiten): ohne Fehler.
- **Gradle:** alle drei Apps bauen.
