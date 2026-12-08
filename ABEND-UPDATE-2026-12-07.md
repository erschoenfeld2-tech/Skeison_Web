# Abend-Update 07.12.2026

Branch `lokal/abend-update-2026-12-07` (Worktree `C:\Users\tiny-lab\skeison-dev\wt-abend-update-2026-12-07`), auf GitHub als `abend-update-2026-12-07` mit Pull Request gegen `main`.
Basis: `origin/main` e6db7ca (= live). **Nichts ist live. Live geht es erst mit Erics ausdrücklichem OK, in der Reihenfolge unten.**

## Nachtrag 07.12.2026, 23:40

- `lokal/gruppen-kalender` bis `ba76ead` nachgemergt (ohne Konflikte): Layout-Fehler auf schmalen Handys, Formulare verschlankt, Sprung zum Kalender aus Wunschliste/Hauptseite, Kachel am kleinen Handy, Grenzfall-Daten `gruppen-kalender-stress.sql` (nur lokal). **`supabase/gruppen_kalender.sql` hat sich geändert** (neue Helfer `private.grp_forget`, `private.grp_has_wishlist`; Link-Beitritte zählen nicht mehr als Einladung). Es bleibt eine neue Datei für live, die Reihenfolge der Migrationen ist unverändert.
- Main-Server wieder unauffällig („Neuer Server“, In Vorbereitung, Version „folgt“, Adresse leer), es ist kein `[PLATZHALTER …]` mehr sichtbar. Der Hinweis `TODO Eric` steht weiter in `site/main.js` und `site/index.html`.
- Nicht enthalten: die uncommitteten Scan-Änderungen aus `wt-spiele-app`. Sie kommen ins nächste Update.
- Workflow: Veröffentlicht wird nur `games-release.apk` (als `SK-Games.apk`). Den Build-Typ `probe` (Test-App mit ts.net-Adresse) baut der Workflow gar nicht (`assembleRelease assembleDebug`), er landet also weder in `dist/` noch in einem Release.
- Gegentest des neuen Stands, wieder auf einer eigenen Kopie der Datenbank: Alle 6 Migrationen laufen frisch durch. SQL-Tests: Haushalt 80, Gruppen-Kalender 73, Spiele 58, Statistik 82, Sammlung 63, Spiele-Kalender 22 ok. Browser-Tests: `gruppen-kalender-lokal.mjs` 45 ok, `games-kalender-hub-lokal.mjs` 24 ok, `haushalt-lokal.mjs` wie vorher (35 ok, dann der bekannte Reload-Abbruch). Seitenrundgang auf 9 Seiten am Computer und am Handy ohne Fehler, Gradle-Build aller drei Apps ok.

## Enthalten

| Quelle | Stand | Inhalt |
|---|---|---|
| `lokal/hauptseite-gaming-haushalt` | `9273d6d` | Hauptseite: Gaming mit großen Kacheln (Gaming-Profil, Hub), Minecraft-Server mit Main-Server-Kasten und Archiv (Cobblemon), Absatz Haushaltsmanager mit Bildern und Popups |
| `lokal/haushalt` | `2801705` | Haushaltsmanager: `supabase/haushalt.sql`, Seite `site/haushalt/`, Android-App `android-app/haushalt` (Widget, Erinnerungen), Maschinen-Timer, Statistik, Haushaltssieger, Etagenplan mit Assistent und raumweisem Abhaken |
| `lokal/hub-design` | `a1e50de` | Hub im Design der Hauptseite, Profil und Datenschutz als Fenster |
| `lokal/hub-entwurf` | `6809d59` | `site/hub/entwurf.html`: Hub-Entwurf mit Beispieldaten (nur Ansicht, nicht verlinkt) |
| `lokal/spiele-app` | `ecdaa02` | Skeison Games Phase 1–4 (Runde, Statistik, Sammlung mit Scan, Kalender, Hub, Karten-Design), Android-App `android-app/games` („SK Games“), Testumgebung fürs Handy; enthält `lokal/gruppen-kalender` (`ae7f121`, keine weiteren Commits offen): Gruppen-Kalender `site/gruppen/`, `site/shared/kalender.*`, Kalender in der Wunschliste |

Dazu in diesem Branch:
- Main-Server auf der Hauptseite als sichtbare Platzhalter (siehe unten).
- Haushalt-Absatz: Gerätetimer ohne „Bald“ (ist jetzt enthalten), neuer Stichpunkt „Etagenplan, Statistik und Haushaltssieger der Woche“.
- Datenschutz: eigene Abschnitte Gruppen-Kalender und Haushaltsmanager (Kontaktblock bleibt letzter Abschnitt).
- Android-Workflow: `Haushalt.apk` und `SK-Games.apk` landen in `dist/` (also auch in der Vorabversion `app-test`) und auf `main` in eigenen Releases `haushalt-latest` und `games-latest` (Muster wie `app-latest`).

## Aufgelöste Konflikte (beim Merge von `lokal/spiele-app`, beide Seiten erhalten)

| Datei | Lösung |
|---|---|
| `.github/labeler.yml` | Haushalt- und Gruppen-Kalender-Pfade beide unter `bereich: wunschliste` |
| `README.md` | Abschnitte Haushalt und Skeison Games beide; Rechte-Reihenfolge `hub.sql`, `haushalt.sql`, `gruppen_kalender.sql`, `spiele*.sql`; Freundescodes-Text aus `spiele-app` (neuer) |
| `android-app/settings.gradle` | `include ':haushalt'` und `include ':games'` |
| `hosting/dev/lokal-db/lokal-db.ps1` | Reihenfolge `… hub, haushalt, gruppen_kalender, spiele, spiele_statistik, spiele_sammlung, spiele_kalender` |
| `site/assets/fx.css` | `dialog.pop[open]` und `.kal-dlg[open]` beide in der Liste der einmaligen Animationen |
| `site/home.css` | `.teaser`-Stile bleiben (die Gruppen-Kalender-Kachel braucht sie), die neuen Hauptseiten-Stile unverändert |
| `site/index.html` | Navigation und Fußzeile mit „Gruppen“ und „Haushalt“ |

Impressum und Datenschutz: ohne Konflikt; Erics Kontakt ist auf beiden Seiten weiterhin der letzte Abschnitt.

## Datenbank-Migrationen (nur neue Tabellen, in dieser Reihenfolge)

1. `supabase/haushalt.sql` (alle `hh_*`-Tabellen inkl. Maschinen und Etagenplan; Etagenplan ist in derselben Datei)
2. `supabase/gruppen_kalender.sql` (`grp_*`)
3. `supabase/spiele.sql` (`sp_*`)
4. `supabase/spiele_statistik.sql`
5. `supabase/spiele_sammlung.sql` (`sc_*`, legt Buckets `sc-photos` privat und `sc-ref` öffentlich samt Storage-Policies an)
6. `supabase/spiele_kalender.sql`

Danach: Edge Function `supabase/functions/sc-ref-image` deployen, **Verify JWT an**. Details: `LIVE-CHECKLISTE.md`.

Geprüft: alle sechs Dateien laufen in dieser Reihenfolge fehlerfrei auf einer Kopie der lokalen Datenbank, aus der vorher alle `hh_/grp_/sp_/sc_`-Objekte entfernt wurden (also wie live).

## Reihenfolge fürs Livegehen

1. Datenbank-Migrationen 1–6 in der Reihenfolge oben.
2. Buckets prüfen (`sc-photos` privat, `sc-ref` öffentlich) und Edge Function `sc-ref-image` deployen (Verify JWT an).
3. Platzhalter auf der Hauptseite ersetzen, PR mergen, Seite deployen (`pages.yml`).
4. APKs: der Android-Workflow auf `main` legt `Wunschliste.apk`, `Haushalt.apk` und `SK-Games.apk` in die Releases `app-latest`, `haushalt-latest`, `games-latest` (nur mit den Signatur-Secrets).

## Platzhalter und offene Punkte für Eric

| Was | Wo | Was fehlt |
|---|---|---|
| `[PLATZHALTER: Servername]` | `site/main.js` (`MC_SERVERS`), Kommentar `<!-- TODO Eric -->` in `site/index.html` | Name des Main-Servers |
| `[PLATZHALTER: Version]` | ebenda | Minecraft-Version / Modloader |
| `[PLATZHALTER: Adresse]` | ebenda | Serveradresse (Knopf „kopieren“ kopiert sie) |
| `[PLATZHALTER: Kurzbeschreibung des Main-Servers]` | ebenda | ein bis zwei Sätze |
| Status | ebenda | steht auf `bald` („In Vorbereitung“); bei Start auf `online` |
| Datenschutz-Abschnitte Gruppen-Kalender und Haushaltsmanager | `site/datenschutz/index.html` (`<!-- TODO Eric -->`) | gegenlesen |

Ohne Server-Daten: in `MC_SERVERS` die alte unauffällige Variante zurückholen (Name „Neuer Server“, Version „folgt“, Adresse leer, steht im Kommentar dort).

Weitere offene Punkte:
- Konto-Löschung löscht `sc-photos/<konto-id>/` noch nicht automatisch (bis dahin von Hand; die Datenschutzerklärung verspricht, dass Fotos mit gelöscht werden).
- Docker-Ports der lokalen Supabase auf tiny-lab sind im LAN offen (`0.0.0.0:54321/54322/54323/54324/54327`).
- Rückmeldung zum Games-Karten-Design steht noch aus.
- Haushalt-Label: Haushalt und Gruppen-Kalender laufen vorerst unter `bereich: wunschliste`.
- Die Gruppen-Kalender-Kachel auf der Hauptseite ist noch eckig (altes Design), die neuen Abschnitte sind abgerundet.
- Auf der Hauptseite gibt es noch keinen Link zu `games/`.

## Getestet (07.12.2026 abends, Sammelstand)

Eigene Test-Datenbank `abend_test` im lokalen Postgres-Container (Schema-Kopie, Daten ohne `hh_/grp_/sp_/sc_`), eigener API-Stack (PostgREST, GoTrue, Kong auf 127.0.0.1:54421), danach wieder entfernt. Erics Testumgebung (Datenbank `postgres`, Port 5591, 5594, Emulator) wurde nicht angefasst, `lokal-db.ps1` nicht ausgeführt.

- SQL: Migrationen 1–6 frisch ok. `haushalt-tests.sql` 80 ok, `gruppen-kalender-tests.sql` 73 ok, `spiele-tests.sql` 58 ok, `spiele-statistik-tests.sql` 82 ok, `spiele-sammlung-tests.sql` 63 ok, `spiele-kalender-tests.sql` 22 ok (braucht `spiele-demo.sql`). Rot, nicht durch den Merge: `steam-hub-tests.sql` (26 ok, dann „nur wer den Hub einschaltet“) und `tests.sql` („Anna: Freundin bleibt Freundin“), beide hängen vom Datenstand ab (keine vorhandene Funktion wurde geändert, nur neue Dateien).
- Browser (Edge, Playwright, gegen die Test-DB): `gruppen-kalender-lokal.mjs` alles ok, `games-lokal.mjs` alles ok, `games-kalender-hub-lokal.mjs` 24 ok, `games-design-lokal.mjs` 32 ok, `games-statistik-lokal.mjs` 34 ok (erster Lauf 1 Zeitfehler, Wiederholung grün). `haushalt-lokal.mjs`: 35 ok, dann `page.reload: net::ERR_ABORTED` nach „Pause: Fortschritt 2/4“; gleicher Fehler mit der Seite aus `lokal/haushalt` allein, also vorbestehend. `games-sammlung-lokal.mjs` nicht gelaufen (braucht Edge Function und Storage).
- Seitenrundgang Desktop 1366 px und Pixel 7: Hauptseite, `hub/`, `hub/entwurf.html`, `haushalt/`, `gruppen/`, `wunschliste/`, `games/`, `datenschutz/`, `impressum/`: HTTP 200, keine Skript- oder Konsolenfehler, kein seitliches Scrollen.
- `hosting/test/rauchtest.mjs site`: alle 6 Seiten ok.
- Gradle `assembleRelease assembleDebug` (wie im Workflow): alle drei Module ok; `games-release.apk` (de.skeison.games, „SK Games“), `haushalt-release.apk` (de.skeison.haushalt), `app-release.apk`.
- Emulator: nicht gestartet. Der einzige Emulator gehört zu Erics Testumgebung, eine zweite Instanz kam nicht hoch.

Bildschirmfotos und Logs (nicht im Git): `C:\Users\tiny-lab\skeison-dev\wt-abend-update-2026-12-07\screenshots-abend-update\`.
