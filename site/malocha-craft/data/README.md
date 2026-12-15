# Daten der Seite Malocha Craft 4

Die Seite (`site/malocha-craft/`) ist statisch und liest nur diese JSON-Dateien. Fehlt eine Datei oder ist sie kaputt, zeigt die Seite einen Hinweis statt Werten.

| Datei | Quelle | Wer schreibt sie |
|---|---|---|
| `status.json` | Server List Ping | `node tools/malocha/ping.mjs --write` |
| `stats.json` | `world/stats`, `world/advancements`, `usercache.json` | Collector (folgt, braucht Lesezugriff der Admins). Bis dahin `node tools/malocha/beispieldaten.mjs` |
| `ticker.json` | `logs/latest.log` | Collector (folgt). Bis dahin Beispiel |
| `brett.json` | von Hand | Admins/Skeison: angepinnte Hinweise und Termine |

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

## brett.json

`termine.nether.datum` (JJJJ-MM-TT, `uhrzeit` optional „18:00“) steuert den Countdown. `hinweise[]` mit `angepinnt: true` stehen oben.
