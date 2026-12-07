# Abend-Update 07.12.2026

Lokaler Branch `lokal/abend-update-2026-12-07` (von `origin/main` e6db7ca = live, Worktree `C:\Users\tiny-lab\skeison-dev\wt-abend-update-2026-12-07`).
Hier wird gesammelt, was heute Abend ins Update kommt. Nichts ist gepusht, nichts ist live.
**Live geht es erst mit Erics ausdrücklichem OK.**

## Enthalten

| Quelle | Stand | Kurzbeschreibung | Wie |
|---|---|---|---|
| `lokal/hauptseite-gaming-haushalt` | `9273d6d` | Hauptseite: Gaming mit großen Kacheln (Gaming-Profil, Hub), Bereich Minecraft-Server (großer Main-Server-Kasten, Archiv mit Cobblemon im eigenen Design, Liste `MC_SERVERS` in `site/main.js`), neuer Absatz Haushaltsmanager unter 3D-Druck mit Stichpunkten, WebP-Vorschaubildern und Popups, „Haushalt“ in Navigation und Fußzeile, überzählige `}` in `home.css` entfernt | Merge, ohne Konflikte |

Screenshots (nicht für Git): `C:\Users\tiny-lab\skeison-dev\.screens\hauptseite-2026-12-07\` (Desktop und Handy, je 6). Eric: „Bilder sehen gut aus“.

## Nicht enthalten (lokale Branches von heute)

Diese Branches werden von ihren eigenen Aufgaben hier nachgetragen, sobald sie fertig und freigegeben sind:

| Branch | Stand | Inhalt |
|---|---|---|
| `lokal/haushalt` | `2801705` | Haushaltsmanager: Datenmodell `supabase/haushalt.sql`, Webseite `site/haushalt/`, Android-App mit Widget, Maschinen-Timer, Statistik und Haushaltssieger, Etagenplan mit Assistent und raumweisem Abhaken (Eric testet auf tiny-lab) |
| `lokal/hub-design` | `a1e50de` | Hub im Design der Hauptseite, Profil und Datenschutz als Fenster |
| `lokal/hub-entwurf` | `6809d59` | Hub-Entwurf mit Beispieldaten (nur Ansicht, nicht verlinkt) |
| `lokal/test-gesamt` | Test-Sammelstand | nur zum Testen, kommt nicht als Ganzes ins Update |

## Offene Punkte vor Live

1. **Main-Server-Kasten ist ein Platzhalter** („Neuer Server · In Vorbereitung“, Version und Adresse „folgt“, Link auf Discord). Name, Version, Adresse und Kurzbeschreibung von Eric fehlen noch. Einzutragen in `MC_SERVERS` in `site/main.js`.
2. **Haushalt-Links:** „Haushalt öffnen“ (Absatz und Popup) und „Haushalt“ in der Fußzeile zeigen auf `haushalt/`. Das gibt es erst mit `lokal/haushalt`. Kommt der Haushalt nicht mit ins Update, müssen die Links auf „Bald verfügbar“ umgestellt werden. Der Haushalt braucht außerdem die Live-Migration `supabase/haushalt.sql` (eigene Freigabe).
3. **Schild:** Der Haushaltsmanager steht auf „Neu“. Alternative bis zur Veröffentlichung: „Bald“.
4. **Gerätetimer:** Der Stichpunkt „Gerätetimer für Spül- und Waschmaschine“ hat das Schild „Bald“. `lokal/haushalt` enthält inzwischen den Maschinen-Timer (9ede497). Kommt er mit ins Update, das Schild entfernen und Statistik/Haushaltssieger ggf. als Stichpunkt ergänzen.

## Ablauf für Live (nur mit Erics ausdrücklichem OK)

1. Offene Punkte oben klären, weitere Branches hier hineinmergen und erneut testen.
2. Branch `lokal/abend-update-2026-12-07` pushen und einen Pull Request gegen `main` erstellen.
3. Falls `lokal/haushalt` dabei ist: zuerst `supabase/haushalt.sql` live einspielen, dann die Seite veröffentlichen.
4. Nach dem Merge prüfen: Hauptseite (Gaming-Kacheln, Minecraft-Server, Haushalt-Absatz, beide Popups) am Computer und am Handy.

## Lokal ansehen

```powershell
node C:\Users\tiny-lab\skeison-dev\testlab\serve.mjs C:\Users\tiny-lab\skeison-dev\wt-abend-update-2026-12-07\site 8766
```

Danach http://127.0.0.1:8766/ öffnen.

## Getestet

- `lokal/hauptseite-gaming-haushalt` einzeln (Edge, Playwright): Desktop 1366 px und Pixel 7, kein seitliches Scrollen, keine Skriptfehler; beide Popups öffnen und schließen per Esc.
- Nach dem Merge hier: Startseite lädt ohne JavaScript-Fehler (siehe Commit dieser Datei). Einziger Konsoleneintrag: 401 der Kurslot-Kursabfrage, besteht auch live.
