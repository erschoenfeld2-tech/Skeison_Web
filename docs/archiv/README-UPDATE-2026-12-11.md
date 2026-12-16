# Freitags-Update 11.12.2026 (Integration)

Alles, was seit dem letzten Update (main 637cfdf, Abend-Update 08.12. (2), live seit 09.12.) auf tiny-lab, tiny-server und tiny-backup gebaut wurde.
Worktree `C:\Users\tiny-lab\skeison-dev\update-sammlung-2026-12-11`, Branch `lokal/update-2026-12-11` (von 637cfdf). **Nur lokal, nicht gepusht, nichts live.** Livegang nur nach Erics Ja.

## Inhalt

| Teil | Herkunft / Commits | Was | SQL / Server |
|---|---|---|---|
| Feedback 09.12. (Games-Sammlung) | tiny-lab `lokal/feedback-2026-12-09` a10e1f1, 424dd47 | Freundesliste bricht um, Suche alle Treffer und tolerant, Stapel ×N, Pokédex-Sortierung, autocomplete. Details `FEEDBACK-2026-12-09.md` | nein |
| Feedback „Bearbeitet“ | tiny-lab 6f96739 | „Deine Feedbacks“ im Feedback-Fenster, Admin-Knöpfe Bearbeitet/Geplant/Ablehnen (jetzt im gemeinsamen Admin-Panel, s. u.) | ja (1, 1b, nach Livegang 2) |
| Watchlist | tiny-lab a2363b1..5150917 | Reiter auf `/gruppen/`, 15 Reihen / 351 Titel, Zeitstränge, Filmabend planen; Kalender auf /gruppen/ grau | ja: `watchlist.sql` |
| Essensplaner | tiny-lab `lokal/essensplaner` f243178 | Haushalt-Reiter „Essen“: Gerichte-Karten, Wochen-Shuffle, Einkaufsliste Brauchen/Haben | ja: `haushalt_essen.sql` |
| Profil-Bündelung + Scrollleisten | tiny-server `claude/konto-profil-buendeln` 2689620 (Merge 188c0b0) | Ein Profil-Fenster für alle Bereiche (Konto, Personen, Admin-Panel als Popups, `shared/konto-profil.js`), Grautöne der Hauptseite, Scrollleisten im Skeison-Design auf allen Seiten (`shared/scroll.css`) | nein |
| Fortnite + Gaming-Einstellungen | tiny-server `lokal/gaming-fortnite` c48955f (Merge 100dbce) | Fortnite verknüpfen, Skins, Outfit groß auf der Bühne, Konto-Umschalter mit Hauptkonto (bis 5 je Spiel), Fortnite-Kontowert (Schätzung), Valorant-Playercard, Gaming ganz grau | ja: `gaming_fortnite.sql`, Deploy `gp-sync` |
| Rückblicke (Wrapped) | tiny-server `lokal/rueckblicke` 611451b (Merge e1af09c) | Reiter „Rückblicke“ mit Scan per Claude, Freigabe Freunde/Bekannte/Privat, Ausstellung `gaming/rueckblicke/` | ja: `rb_rueckblicke.sql`, Deploy `rb-auslesen`, Secret `ANTHROPIC_API_KEY` |
| Kleinkram | 3e0079f, ac76344, Test-Fixes | Übersicht 08.12. (2) nachgetragen; scroll.css in der Rückblicke-Ausstellung; Tests an Profil-Bündelung angepasst | nein |

**Beim Zusammenführen geändert:** Konflikt in `shared/konto.css` (beide Blöcke behalten). Die Profil-Bündelung leitet `wunschliste/?seite=admin` ins neue Admin-Panel um; die Feedback-Knöpfe Bearbeitet/Geplant/Ablehnen, die Status-Texte und der Lösch-Hinweis sind deshalb dorthin übertragen (`shared/konto-profil.js`). Tests: `feedback-bearbeitet-lokal.mjs` prüft jetzt das Admin-Panel, `watchlist-tests.sql` hatte einen Tippfehler (`o /dev/null`), `rueckblicke-tests.sql` legt die nötigen Freundschaften in der Transaktion selbst an.

**Nicht dabei:** Malocha Craft (nur Entwürfe, nicht gebaut). Haushalt-Maschinen „Dauernd“ (nur Konzept). 3D-Druck-Ausbau auf tiny-backup (`claude/3d-druck-ausbau`, große uncommittete Arbeit, unfertig). Alte Branches `lokal/spiele-hotfix` (Test-Toleranz, auf main schon anders gelöst) und `lokal/test-gesamt` (nur Test-Merges). Alle übrigen Branches auf tiny-lab, tiny-server und tiny-backup sind schon in main.

## Live-Gang (Reihenfolge)

1. **SQL in Live-Supabase, vor dem Push** (alles abwärtskompatibel, die alte Seite läuft weiter):
   1. `supabase/1_feedback_bearbeitet.sql`
   2. `supabase/1b_feedback_admin_recht.sql` (vorher prüfen: `select has_function_privilege('authenticated', 'private.wl_is_admin()', 'execute');` bei `true` überspringen)
   3. `supabase/watchlist.sql`
   4. `supabase/haushalt_essen.sql`
   5. `supabase/gaming_fortnite.sql`
   6. `supabase/rb_rueckblicke.sql` (braucht `freunde_bekannte_v2.sql`, live seit 05.12.; legt den privaten Bucket `rb-bilder` an)
2. **Edge Functions deployen:** `gp-sync` (Fortnite, Playercard) und `rb-auslesen` (neu; JWT-Prüfung macht die Function selbst wie `gp-sync`, also gleiche Einstellung wie dort).
3. **Secrets:** `ANTHROPIC_API_KEY` neu (setzt Eric selbst; ohne läuft `rb-auslesen` im Testmodus mit Beispieldaten). `FORTNITE_API_KEY` laut tiny-server schon gesetzt, kurz prüfen.
4. Branch pushen, PR auf main, mergen (lädt die Seite hoch).
5. **Nach dem Livegang:** `supabase/2_feedback_abhaken_nach_livegang.sql`.
6. Kurz live prüfen: Profil-Fenster und Admin-Panel, Gaming → Fortnite und Rückblicke, Haushalt → Essen, Gruppen → Watchlist, Games → Sammlung.

Rückwege: `1_feedback_bearbeitet_rueckweg.sql`, `watchlist_rueckweg.sql`, `haushalt_essen_rueckweg.sql`, `gaming_fortnite_rueckweg.sql`, `rb_rueckblicke_rueckweg.sql`.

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

## Offene Punkte (Freitags-Update)

- **Profil-Bündelung:** Gaming verliert den Editor-Reiter „Skeison Account“, den Abschnitt „Bekannte“ und den eigenen „Personen“-Knopf (alles jetzt im gemeinsamen Profil-Fenster). So war es im Vorschlag geplant und von Eric abgehakt (10.12.), beim Live-Check kurz ansehen.
- **Fortnite:** Erics Durchsicht der letzten Runde (Outfit groß) stand laut tiny-server noch aus.
- **`rb-auslesen`:** kostet pro Scan Claude-Aufrufe (höchstens 10 je Person und Jahr). Ohne `ANTHROPIC_API_KEY` Testmodus.
- **`lokal-db.ps1`** kennt die neuen SQL-Dateien noch nicht (Liste veraltet); lokal per psql eingespielt.
- **3D-Druck-Ausbau** auf tiny-backup: große uncommittete Arbeit in `.wt\3d-druck-ausbau`, nicht Teil dieses Updates.
- Rot schon vor dem Freitags-Update (gleiches Ergebnis auf 3e0079f ohne tiny-server-Stände): `games-sammlung-lokal.mjs` (Yu-Gi-Oh! von Hand: `.sc-one` erscheint nicht), `haushalt-lokal.mjs` und `kalender-vorschau-lokal.mjs` (je 1 Fehler, siehe unten).

## Tests (Gesamtlauf 11.12. nachmittags, auf dem integrierten Stand)

- Datenbank: `rueckblicke-tests.sql` 57 ok · `watchlist-tests.sql` 17 ok · `haushalt-essen-tests.sql` 28 ok (Demo-Haushalt „WG Sonnenweg“ für den Lauf ausgeblendet, sonst schlägt „geplanter Tag frei“ an den Demo-Daten an)
- Seiten: `feedback-bearbeitet-lokal.mjs` (jetzt mit Admin-Panel) alles ok · `watchlist-lokal.mjs` alles ok · `haushalt-essen-lokal.mjs` alles ok · `games-lokal.mjs` ok · `gruppen-kalender-lokal.mjs` ok (Sichtbarkeit jetzt im Profil-Fenster) · `kalender-fundament-ui-lokal.mjs` 19/19 · `kalender-kategorien-lokal.mjs` ok · `games-kalender-hub-lokal.mjs` ok · `kalender-design-lokal.mjs` 241/241
- Rauchtest als Eric, PC und Handy (Hauptseite, Gaming, Fortnite, Rückblicke + Ausstellung, Haushalt, Gruppen, Wunschliste, Games, Hub, Admin, Profil): 24/24 ohne JS-Fehler, nirgends waagerechtes Scrollen. Bilder: `skeison-dev\abholen\freitags-2026-12-11\rauch\`
- Rot, schon vorher: `games-sammlung-lokal.mjs` (s. o.)

## Offene Punkte (Stand 09.12.)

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
