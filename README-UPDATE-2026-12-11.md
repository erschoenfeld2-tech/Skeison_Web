# Update-Sammlung Freitag 11.12.2026

Sammelort für Erics größeres Update am Freitagabend. Worktree `C:\Users\tiny-lab\skeison-dev\update-sammlung-2026-12-11`,
Branch `lokal/update-2026-12-11` (von origin/main 637cfdf). Nur lokal, nicht gepusht, nichts live.

## Inhalt

| Branch | Commits | Was | SQL |
|---|---|---|---|
| `lokal/feedback-2026-12-09` | a10e1f1, 424dd47 (Merge aa0ddfb) | Games-Sammlung: Freundesliste bricht um, Suche zeigt alle Treffer (Mehr laden) und ignoriert Akzente/Bindestrich, gleiche Karten als Stapel ×N, Pokédex-Sortierung; autocomplete-Wert am Anzeigenamen (Wunschliste, Gaming). Details: `FEEDBACK-2026-12-09.md` | nein |
| (direkt auf `lokal/update-2026-12-11`) | siehe `git log --grep Watchlist` | **Watchlist** auf `/gruppen/` (Reiter neben Kalender): Dashboard, 5 Reihen mit eigenem Theme, Filmabend planen. Details unten | **ja:** `supabase/watchlist.sql` (Rückweg `watchlist_rueckweg.sql`) |

## Live-Gang (Reihenfolge)

1. SQL-Dateien der Tabelle oben, falls vorhanden, in Live-Supabase einspielen (Reihenfolge wie in der Tabelle; abwärtskompatibel, die alte Seite läuft weiter).
2. Branch pushen, PR auf main, mergen (lädt die Seite hoch).
3. Kurz live prüfen (Games → Sammlung, Suche; Gruppen → Watchlist).

## Weitere Branches nachtragen

Im Worktree: `git merge --no-ff lokal/<branch>` (Commit mit `-c user.name=erschoenfeld2-tech -c user.email=318616840+erschoenfeld2-tech@users.noreply.github.com`), Konflikte lösen, Zeile in der Tabelle ergänzen (Commits, SQL ja/nein mit Dateiname), Tests laufen lassen.

## Watchlist

- **SQL-Reihenfolge:** `supabase/watchlist.sql` zuletzt (nach `gruppen_kalender_kategorien.sql`), hängt nur von `auth.users` ab, nur eine neue Tabelle, nichts Bestehendes geändert. Lokal eingespielt, **nicht live**. Rückweg: `watchlist_rueckweg.sql` (löscht alle Häkchen).
- **Code:** `site/shared/watchlist.js`, `watchlist.css`, Daten `site/shared/watchlist-daten/` (Erzeuger `tools/watchlist-daten.mjs`, Quellen `QUELLEN.md`); `site/gruppen/` (Reiter, CSP `connect-src` um 'self' ergänzt für die JSON-Dateien); `site/shared/kalender.js`: `newEvent` nimmt jetzt auch `note` (abwärtskompatibel).
- **Tests:** `watchlist-tests.sql` alle ok (Transaktion, zurückgerollt), `watchlist-lokal.mjs` 44/44 ok. Screenshots: `.screens/watchlist/` (nicht committet).
- **Unsichere Daten:** siehe `QUELLEN.md` (u. a. keine BBY/ABY-Jahre, MCU-Jahre teils nur aus Zusammenfassung, X-Men-Chronologie umstritten, keine Kalenderjahre bei Harry Potter/Mittelerde).

## Offene Punkte

- Haushalt-Maschinen „Dauernd“: Konzept in `KONZEPT-haushalt-maschinen.md`, wartet auf Erics Antworten zu 5 Fragen, nicht gebaut.
- `/gaming/`: Suchfeld `.team-q` ohne id/name (Chrome-Hinweis), nicht geändert.

- Watchlist: Mockup-Bild lag auf dieser Maschine nicht vor, gebaut nach der Beschreibung im Auftrag.
- Schon vor der Watchlist rot (gleiches Ergebnis auf dem Stand 1edeeb0 ohne Watchlist): `kalender-kategorien-lokal.mjs` (Geburtstag-Formular, 2 Fehler) und `kalender-vorschau-lokal.mjs` (PC: 7 Spalten, 1 Fehler).

## Tests (Stand 09.12.)

- `games-lokal.mjs`: 24/24 ok
- `games-sammlung-lokal.mjs`: 46/46 ok
- `watchlist-tests.sql`: alle ok · `watchlist-lokal.mjs`: 44/44 ok · `gruppen-kalender-tests.sql`, `gruppen-kalender-lokal.mjs`, `kalender-fundament-ui-lokal.mjs` (19/19), `games-lokal.mjs`: ok
