# Update-Sammlung Freitag 11.12.2026

Sammelort für Erics größeres Update am Freitagabend. Worktree `C:\Users\tiny-lab\skeison-dev\update-sammlung-2026-12-11`,
Branch `lokal/update-2026-12-11` (von origin/main 637cfdf). Nur lokal, nicht gepusht, nichts live.

## Inhalt

| Branch | Commits | Was | SQL |
|---|---|---|---|
| `lokal/feedback-2026-12-09` | a10e1f1, 424dd47 (Merge aa0ddfb) | Games-Sammlung: Freundesliste bricht um, Suche zeigt alle Treffer (Mehr laden) und ignoriert Akzente/Bindestrich, gleiche Karten als Stapel ×N, Pokédex-Sortierung; autocomplete-Wert am Anzeigenamen (Wunschliste, Gaming). Details: `FEEDBACK-2026-12-09.md` | nein |
| (direkt auf `lokal/update-2026-12-11`) | siehe `git log --grep Watchlist` | **Watchlist** auf `/gruppen/` (Reiter neben Kalender): Dashboard, 15 Reihen (351 Titel) mit eigenem Theme, Zeitstränge, Filmabend planen; Kalender auf /gruppen/ im Grau der Hauptseite. Details unten | **ja:** `supabase/watchlist.sql` (Rückweg `watchlist_rueckweg.sql`) |
| (direkt auf `lokal/update-2026-12-11`) | siehe `git log --grep Feedback-Status` | **Feedback „Bearbeitet“**: Feedback-Fenster (alle Seiten) zeigt „Deine Feedbacks“ mit Status-Chip und Antwort; Admin-Verwaltung der Wunschliste mit Knöpfen Bearbeitet/Geplant/Ablehnen. Details unten | **ja:** `supabase/1_feedback_bearbeitet.sql` + `1b_feedback_admin_recht.sql` (vor der Seite), `2_feedback_abhaken_nach_livegang.sql` (erst NACH dem Livegang) |

## Live-Gang (Reihenfolge)

1. SQL in Live-Supabase einspielen, vor dem Push (abwärtskompatibel, die alte Seite läuft weiter), in dieser Reihenfolge:
   1. `supabase/1_feedback_bearbeitet.sql`
   2. `supabase/1b_feedback_admin_recht.sql`
   3. `supabase/watchlist.sql` (als letzte)
   Erst **nach** dem Livegang: `supabase/2_feedback_abhaken_nach_livegang.sql`.
2. Branch pushen, PR auf main, mergen (lädt die Seite hoch).
3. Kurz live prüfen (Games → Sammlung, Suche; Gruppen → Watchlist).

## Weitere Branches nachtragen

Im Worktree: `git merge --no-ff lokal/<branch>` (Commit mit `-c user.name=erschoenfeld2-tech -c user.email=318616840+erschoenfeld2-tech@users.noreply.github.com`), Konflikte lösen, Zeile in der Tabelle ergänzen (Commits, SQL ja/nein mit Dateiname), Tests laufen lassen.

## Watchlist

- **SQL-Reihenfolge:** `supabase/watchlist.sql` als letzte SQL-Datei vor dem Push (nach `1_feedback_bearbeitet.sql` und `1b_feedback_admin_recht.sql`; `gruppen_kalender_kategorien.sql` ist schon auf main), hängt nur von `auth.users` ab, nur eine neue Tabelle, nichts Bestehendes geändert. Lokal eingespielt, **nicht live**. Rückweg: `watchlist_rueckweg.sql` (löscht alle Häkchen).
- **Code:** `site/shared/watchlist.js`, `watchlist.css`, Daten `site/shared/watchlist-daten/` (Erzeuger `tools/watchlist-daten.mjs`, Quellen `QUELLEN.md`); `site/gruppen/` (Reiter, CSP `connect-src` um 'self' ergänzt für die JSON-Dateien); `site/shared/kalender.js`: `newEvent` nimmt jetzt auch `note` (abwärtskompatibel).
- **Feedback Eric 09.12. abends:** ganz im Grau der Hauptseite (Seitengrund #0f0f0e, Karten #161615, Themes nur noch als Akzent und waagerechter Verlauf), eigene freistehende Symbole je Unterreihe statt Kürzel-Kreisen (37 Zeichnungen, keine Logos), Farbverlauf waagerecht über die ganze Zeile, neue Ansicht **Zeitstränge** (Gleisplan: Spur je Unterreihe, Knoten klickbar, Pfeile nur für belegte Abhängigkeiten, Handy waagerecht scrollbar mit stehenbleibenden Titeln). Info-Popup zeigt „Vorher“ und „Geht weiter“. Keine SQL-Änderung.
- **Neue Reihen (Eric 09.12. abends):** DC (DCEU + DCU, 23 Titel), MonsterVerse (8), Conjuring-Universum (9), Fast & Furious (11); zusammen jetzt 9 Reihen mit 200 Titeln. Gleiche Regeln: nur erschienene Titel, Quellen und Unsicheres in `QUELLEN.md`, eigene Motive, Zeitstränge nur mit belegten Verbindungen.
- **Noch mehr Reihen (Eric 09.12. spät):** Transformers (8, One optional), Vampire Diaries & The Originals & Legacies (17 Staffeln, Crossover und Backdoor-Piloten im Hinweis), James Bond (25 Eon-Filme, Darsteller als Stränge, Craig-Neustart verbunden). Laufzeiten für DC und Conjuring nachgetragen. Jetzt 12 Reihen, 250 Titel.
- **Letzte Runde (Eric 09.12. spät):** DC Elseworlds (Joker, Joker: Folie à Deux, The Batman, The Penguin) als optionaler Abschnitt in DC; Star Trek (64: alle Serien je Staffel und alle 14 Filme, Prime-Zeitlinie nach Jahrhunderten, Kelvin-Filme als eigener Strang); Jurassic Park & World (16, Camp Cretaceous und Chaos Theory optional); Alien & Predator (17, AvP optional, Badlands ohne Einordnung).
- **Alle Reihen (15, 351 Titel):** MCU 65 · DC 27 (davon 4 Elseworlds) · Star Wars 49 · X-Men 14 · Harry Potter/Wizarding World 11 · Mittelerde 10 · MonsterVerse 8 · Conjuring 9 · Fast & Furious 11 · Transformers 8 · Vampire Diaries/Originals/Legacies 17 · James Bond 25 · Star Trek 64 · Jurassic 16 · Alien & Predator 17.
- **Kalender auf /gruppen/ grau:** Seite und Kalender (auch Fenster) immer im Grau der Hauptseite, auch mit Konto-Design (`Kalender.ohneDesign(true)` in `gruppen.js`, neue Funktion in `shared/kalender.js`). Wunschliste („Besorgen“) und Games zeigen den Kalender weiter im Design des Kontos. `kalender-design-lokal.mjs` prüft auf /gruppen/ jetzt „bleibt grau“ statt des Designs. Nebenbei: `--bg/--panel` der Seite griffen auf Wurzelebene nicht (`:root` aus main.css war stärker), dadurch war die Leiste beim Scrollen blau.
- **Tests:** `watchlist-tests.sql` alle ok (Transaktion, zurückgerollt), `watchlist-lokal.mjs` 83/83 ok (Stand Schluss 09.12.), siehe „Tests (Schlusslauf 09.12. spät)“ unten. Screenshots: `.screens/watchlist/` (nicht committet), Kopie in `abholen/watchlist-2026-12-09/`.
- **Unsichere Daten:** siehe `QUELLEN.md` (u. a. Zeitstränge zeigen bewusst nur belegte Verbindungen, keine BBY/ABY-Jahre, MCU-Jahre teils nur aus Zusammenfassung, X-Men-Chronologie umstritten, keine Kalenderjahre bei Harry Potter/Mittelerde).

## Feedback „Bearbeitet“

- **SQL-Reihenfolge:**
  1. `supabase/1_feedback_bearbeitet.sql` **vor** der Seite (Spalte `erledigt_am`, `wl_feedback_update` setzt sie bei erledigt/abgelehnt, Leserichtlinie blendet nach 7 Tagen aus, Cron-Job `wl_feedback_aufraeumen` 03:15 UTC löscht). Rückweg: `1_feedback_bearbeitet_rueckweg.sql`.
  2. `supabase/1b_feedback_admin_recht.sql` direkt danach: `grant execute on private.wl_is_admin() to authenticated`. Ohne das bricht das Lesen mit 403 ab, sobald die Richtlinie die Admin-Prüfung auswerten muss (Admin liest fremde Zeilen; Nutzer hat einen über 7 Tage erledigten Eintrag, bis der Job ihn löscht). Lokal war das Recht nicht vergeben (auch `wunschliste.sql` vergibt es nicht). Vorher prüfen: `select has_function_privilege('authenticated', 'private.wl_is_admin()', 'execute');` – bei `true` ist die Datei unnötig.
  3. `supabase/2_feedback_abhaken_nach_livegang.sql` erst **NACH** dem Livegang 11.12. (hakt die Fixes vom 09.12. ab, Erwartung steht in der Datei).
- **Code:** `site/shared/feedback.js` + `konto.css` (Bereich „Deine Feedbacks“ im Feedback-Fenster, liest ohne `erledigt_am`, falls die Spalte noch fehlt); `site/wunschliste/app.js` + `style.css` (Status-Texte Neu/Geplant/Bearbeitet/Abgelehnt, Lösch-Hinweis, Admin-Schnellknöpfe in `?seite=admin` → Abschnitt Feedback).
- **Test:** `hosting/dev/lokal-db/feedback-bearbeitet-lokal.mjs` 22/22 ok (Server `testlab/serve.mjs` auf 5652). Screenshots: `abholen/feedback-bearbeitet-2026-12-09/`.

## Offene Punkte

- Haushalt-Maschinen „Dauernd“: Konzept in `KONZEPT-haushalt-maschinen.md`, wartet auf Erics Antworten zu 5 Fragen, nicht gebaut.
- `/gaming/`: Suchfeld `.team-q` ohne id/name (Chrome-Hinweis), nicht geändert.

- Watchlist: Mockup-Bild lag auf dieser Maschine nicht vor, gebaut nach der Beschreibung im Auftrag.
- Schon vor der Watchlist rot (gleiches Ergebnis auf dem Stand 1edeeb0 ohne Watchlist): `kalender-vorschau-lokal.mjs` (PC: 7 Spalten, 1 Fehler). `kalender-kategorien-lokal.mjs` ist im Schlusslauf grün.
- `haushalt-lokal.mjs`: 29 ok, 1 Fehler (Fenster mit Maschinen-Auswahl `#dlg [data-wm]` erscheint nicht). Gleicher Fehler auf 7838ec0, also vor Kalender-Grau und neuen Reihen; hat mit der Watchlist nichts zu tun, nicht untersucht.

## Tests (Schlusslauf 09.12. spät, auf bc30aee + letzte Runde)

- `watchlist-lokal.mjs`: 83/83 ok · `gruppen-kalender-lokal.mjs`: ok (45) · `kalender-fundament-test.mjs`: ok (113) · `kalender-fundament-ui-lokal.mjs`: 19/19 · `kalender-kategorien-lokal.mjs`: ok (50) · `games-kalender-hub-lokal.mjs`: ok (24) · `kalender-design-lokal.mjs`: 241/241
- rot, schon vorher: `kalender-vorschau-lokal.mjs` (1 Fehler), `haushalt-lokal.mjs` (1 Fehler), siehe Offene Punkte

## Tests (Stand 09.12.)

- `games-lokal.mjs`: 24/24 ok
- `games-sammlung-lokal.mjs`: 46/46 ok
- `watchlist-tests.sql`: alle ok · `watchlist-lokal.mjs`: 44/44 ok · `gruppen-kalender-tests.sql`, `gruppen-kalender-lokal.mjs`, `kalender-fundament-ui-lokal.mjs` (19/19), `games-lokal.mjs`: ok
