# Konzept: Spül- und Waschmaschine als Daueraufgabe (Feedback 09.12.2026)

Nur Konzept, nichts gebaut. Wunsch: Spül- und Waschmaschine als **Daueraufgabe**, die man **mehrmals am Tag abhaken** kann, Spülmaschine **mit Timer**.

## Was es heute schon gibt

- **Maschinen** (`hh_machines`, `hh_machine_runs`, `supabase/haushalt.sql`): Karte unter *Heute → Maschinen*. Antippen startet den Timer (Dauer je Haushalt, 5–600 min), Restzeit und Balken laufen mit, die App meldet „fertig“, danach „Ausgeräumt“ / „Nicht zählen“. **Jeder Lauf zählt in der Statistik, beliebig oft am Tag**, nur nicht zwei Läufe derselben Maschine gleichzeitig.
- **Maschinen-Aufgaben** (`haushalt_rhythmus.sql`, live seit 09.12.): „Anstellen alle N Tage“ (kleinster Rhythmus: 1 Tag) und „Ausräumen, sobald fertig“. Starten hakt „Anstellen“ ab, „Ausräumen“ wird mit Ende des Timers fällig.
- **Normale Aufgaben** (`hh_tasks`): nach dem Abhaken springt `next_due` weiter, sind also höchstens **einmal am Tag** abhakbar.

Die Lücke: Die Maschine kann schon mehrmals am Tag laufen, aber sie steht nicht als Aufgabe in der Liste, und eine Aufgabe „Anstellen“ verschwindet nach dem ersten Mal bis morgen.

## Vorschlag: neuer Rhythmus „Dauernd“

**Für Nutzer**
1. Aufgabe anlegen oder Maschine bearbeiten → Rhythmus **„Dauernd (mehrmals täglich)“**.
2. Die Aufgabe bleibt immer in *Heute* stehen, mit Zähler „heute 2× · zuletzt 14:10 Anna“. Abhaken zählt einen Durchgang (Punkte wie bisher), die Zeile bleibt.
3. Bei Maschinen ist das Abhaken = **Starten**: Zeile zeigt dann den Timer (wie die Maschinenkarte), danach „Ausräumen“. Erst nach dem Ausräumen kann der nächste Durchgang gestartet werden.
4. Optional: „frühestens wieder nach X Minuten“, damit niemand aus Versehen doppelt tippt (Rückgängig-Toast gibt es schon).

**Daten**
- `hh_tasks.freq_unit` bekommt den Wert `'dauer'` (Check erweitern). `next_due` bleibt heute, `hh_task_done` setzt bei `'dauer'` nur `last_done_*` und schreibt `hh_log`, verschiebt nichts.
- Für Maschinen: `machine_kind = 'start'` mit `freq_unit = 'dauer'` statt eigener Logik; `hh_machine_start` hakt die Aufgabe weiterhin ab (geht schon).
- Zähler „heute N×“ aus `hh_log` (für Maschinen aus `hh_machine_runs`) in `hh_state` mitliefern.
- Eigene Datei `supabase/haushalt_dauer.sql` + `haushalt_dauer_rueckweg.sql`, abwärtskompatibel (alte Seite kennt `'dauer'` nicht → muss sie als „täglich“ anzeigen, also vor dem Live-Gang prüfen, ob alte Seite unbekannte Werte verträgt).

**UI** (`site/haushalt/haushalt.js`, Wohnzimmer-Ansicht `ansicht/`)
- Rhythmus-Auswahl um „Dauernd“ ergänzen; Zeile mit Zähler-Badge statt Haken-Ausblenden.
- Maschinen-Zeile in *Heute* mit Start-Knopf und Timer (Baustein `machineCard` wiederverwenden).
- Statistik/Haushaltssieger: zählt jedes Abhaken; ggf. Obergrenze Punkte/Tag.

## Aufwand

Klein bis mittel: SQL ~1–2 h (Check, `hh_task_done`, Zähler in `hh_state`, Tests in `haushalt-rhythmus-tests.sql`), Seite ~2–3 h (Auswahl, Zeile, Wohnzimmer-Ansicht), Tests/Screens ~1–2 h. Gesamt etwa ein halber bis ganzer Tag.

## Offene Fragen an Eric

1. Reicht vielleicht schon die vorhandene **Maschinenkarte** (läuft beliebig oft, mit Timer)? Wenn sie nur zu weit unten steht: Maschinen in *Heute* nach oben holen wäre ein 15-Minuten-Fix.
2. Soll „Dauernd“ auch für **normale Aufgaben** gelten (z. B. „Katzenklo“), oder nur für Maschinen?
3. **Waschmaschine** auch mit Timer (heute schon möglich) oder nur abhaken?
4. **Punkte**: jedes Mal volle Punkte, oder pro Tag gedeckelt (sonst lohnt sich Spülmaschine-Spam für den Haushaltssieger)?
5. Soll „Ausräumen“ als eigener Durchgang zählen (eigene Punkte) oder nur zum Lauf gehören?
