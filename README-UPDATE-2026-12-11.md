# Update-Sammlung Freitag 11.12.2026

Sammelort für Erics größeres Update am Freitagabend. Worktree `C:\Users\tiny-lab\skeison-dev\update-sammlung-2026-12-11`,
Branch `lokal/update-2026-12-11` (von origin/main 637cfdf). Nur lokal, nicht gepusht, nichts live.

## Inhalt

| Branch | Commits | Was | SQL |
|---|---|---|---|
| `lokal/feedback-2026-12-09` | a10e1f1, 424dd47 (Merge aa0ddfb) | Games-Sammlung: Freundesliste bricht um, Suche zeigt alle Treffer (Mehr laden) und ignoriert Akzente/Bindestrich, gleiche Karten als Stapel ×N, Pokédex-Sortierung; autocomplete-Wert am Anzeigenamen (Wunschliste, Gaming). Details: `FEEDBACK-2026-12-09.md` | nein |

## Live-Gang (Reihenfolge)

1. SQL-Dateien der Tabelle oben, falls vorhanden, in Live-Supabase einspielen (Reihenfolge wie in der Tabelle; abwärtskompatibel, die alte Seite läuft weiter).
2. Branch pushen, PR auf main, mergen (lädt die Seite hoch).
3. Kurz live prüfen (Games → Sammlung, Suche).

## Weitere Branches nachtragen

Im Worktree: `git merge --no-ff lokal/<branch>` (Commit mit `-c user.name=erschoenfeld2-tech -c user.email=318616840+erschoenfeld2-tech@users.noreply.github.com`), Konflikte lösen, Zeile in der Tabelle ergänzen (Commits, SQL ja/nein mit Dateiname), Tests laufen lassen.

## Offene Punkte

- Haushalt-Maschinen „Dauernd“: Konzept in `KONZEPT-haushalt-maschinen.md`, wartet auf Erics Antworten zu 5 Fragen, nicht gebaut.
- `/gaming/`: Suchfeld `.team-q` ohne id/name (Chrome-Hinweis), nicht geändert.

## Tests (Stand 09.12.)

- `games-lokal.mjs`: 24/24 ok
- `games-sammlung-lokal.mjs`: 46/46 ok
