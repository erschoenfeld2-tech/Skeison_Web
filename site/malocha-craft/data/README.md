# Daten der Seite Malochcraft 4

Die Seite (`site/malocha-craft/`) liest zuerst die Datenbank (Inhalte: `mc_seite_lesen`, Statistik: `mc_stats_lesen`) und nur, wenn die fehlt, diese JSON-Dateien. Fehlt eine Datei oder ist sie kaputt, zeigt die Seite einen Hinweis statt Werten.

| Datei | Quelle | Wer schreibt sie |
|---|---|---|
| `status.json` | Server List Ping | `node tools/malocha/ping.mjs --write` |
| `stats.json` | `<welt>/players/stats`, `<welt>/players/advancements` (vor 26.x ohne `players/`), `usercache.json` | `node tools/malocha/collector.mjs` (FTP, nur lesend; Zugang in `~/.malochcraft/ftp.txt`, nie ins Repo). Beispiel: `node tools/malocha/beispieldaten.mjs` |
| `koepfe/<uuid>.png`, `koepfe/steve.png` | Skin über die Mojang-API (sessionserver, je UUID) | Collector: Gesicht + Hut-Ebene, 64×64; der 8×8-Kopf steht zusätzlich als data-URL in `stats.json` (`spieler[].kopf`), die Seite braucht also keinen Extra-Abruf und keinen Fremddienst. Profil höchstens alle 24 h, Skin nur bei neuer Textur (Cache `~/.malochcraft/koepfe.json`) |
| `namen-de.json` | `de_de.json` der Minecraft-Version (Mojang) | `node tools/malocha/sprache.mjs`: deutsche Namen für Blöcke, Items, Kreaturen und Statistiken (Seite „Alle Statistiken“, `alle.js`) |
| `ticker.json` | `logs/latest.log` (Beitritte, Advancements, Tode; kein Chat) | Collector |
| `brett.json` | Ersatz für `mc_seiten` | ganzer Seiteninhalt (termine, regeln, hinweise, mods, modsHinweis, handbuch, handbuchEntwurf), gleiches Format wie die Datenbank; bearbeitet wird auf der Seite |

## status.json

```json
{ "host": "maloche-nummer-vier.g-portal.game", "ziel": "host:port nach SRV", "srv": true, "geprueft": "ISO-Zeit",
  "online": true, "version": "26.4", "protokoll": 778, "motd": "Malochcraft 4",
  "spieler": { "online": 2, "max": 20, "sample": ["Name"] }, "latenzMs": 13 }
```
Bei Fehler: `"online": false, "fehler": "…"`. Die Seite zeigt den Stand von `geprueft`; ist er älter als 2 Stunden, steht „zuletzt geprüft …“ dabei.

## stats.json

```json
{
  "beispiel": true,                      // true = Banner "Beispieldaten" auf der Seite; der echte Collector schreibt false
  "stand": "ISO-Zeit der Auswertung",
  "zeitraeume": { "gesamt": "seit Weltstart", "woche": "seit Montag …", "heute": "seit heute 00:00" },
  "advancementsMax": { "story": 16, "nether": 24, "end": 9, "adventure": 46, "husbandry": 30 },
  "spieler": [{
    "uuid": "…", "name": "aus usercache.json", "zuletztOnline": "ISO-Zeit (Dateizeit der stats-Datei)",
    "zeitraeume": {
      "gesamt": { "stats": { …Inhalt von "stats" aus world/stats/<uuid>.json… }, "abgeleitet": { "platziert": 1234 } },
      "woche":  { "stats": { …Differenz zum Schnappschuss vom Wochenanfang… }, "abgeleitet": { … } },
      "heute":  { "stats": { …Differenz zum Schnappschuss von 00:00… }, "abgeleitet": { … } }
    },
    "advancements": { "kategorien": { "story": 9, … }, "neueste": [{ "id": "minecraft:story/mine_diamond", "zeit": "ISO" }] }
  }]
}
```

### So entsteht das (Collector, Plan)

1. **Rohdaten:** `world/stats/<uuid>.json` hat die Form `{ "stats": { "minecraft:custom": {…}, "minecraft:mined": {…}, "minecraft:used": {…}, "minecraft:killed": {…}, "minecraft:killed_by": {…}, … }, "DataVersion": … }`. Der Block `stats` wird unverändert übernommen (die Seite rechnet selbst: Spielzeit in Ticks/72000 = Stunden, Strecken in cm, Schaden in Zehntel-Punkten → /20 = Herzen).
2. **Namen:** `usercache.json` (`[{ "name", "uuid", "expiresOn" }]`) ordnet UUID → Name zu.
3. **Advancements:** `world/advancements/<uuid>.json`; zählen nur Einträge mit `"done": true`, ohne `minecraft:recipes/…`. Kategorie = Teil nach `minecraft:` bis `/`. `neueste` = die 5 jüngsten nach dem spätesten Kriterium-Zeitstempel.
4. **Blöcke platziert:** Vanilla zählt das nicht direkt. `abgeleitet.platziert` = Summe von `minecraft:used` über alle Items, die Blöcke sind (Blockliste des Collectors).
5. **Woche / Heute:** Der Collector legt um 00:00 und montags 00:00 einen Schnappschuss ab; `woche`/`heute` = aktueller Wert minus Schnappschuss (Zähler, die es im Schnappschuss nicht gab, zählen voll).

## ticker.json

```json
{ "beispiel": true, "hinweis": "…", "eintraege": [{ "zeit": "ISO", "art": "beitritt|tod|advancement", "text": "…" }] }
```
Quelle später: Zeilen aus `logs/latest.log` (joined/left the game, Todesmeldungen, „has made the advancement“).

## Collector

`node tools/malocha/collector.mjs` holt alles nur lesend (erlaubt sind nur USER/PASS/TYPE/EPSV/PASV/MLSD/LIST/RETR/QUIT) und schreibt `stats.json` und `ticker.json`. „Diese Woche“ und „Heute“ sind Zuwächse seit Schnappschüssen in `~/.malochcraft/snapshots/` (Montag bzw. Tagesbeginn, erster Lauf). `--pruefen` zeigt nur, was auf dem Server liegt, `--lokal <ordner>` liest einen heruntergeladenen Server-Ordner, `--hochladen` schreibt per `mc_stats_schreiben` in die Datenbank (`supabase/malochcraft_stats.sql`, Token in `~/.malochcraft/supabase.json`). Test ohne Server: `node tools/malocha/collector-test.mjs`.

## brett.json

`termine.nether.datum` (JJJJ-MM-TT, `uhrzeit` optional „18:00“) steuert den Countdown. `hinweise[]` mit `angepinnt: true` stehen oben.
