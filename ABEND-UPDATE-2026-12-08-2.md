# Abend-Update 08.12.2026 (zweiter Teil)

Branch `lokal/abend-update-2026-12-08-2`, Worktree `C:\Users\tiny-lab\skeison-dev\wt-abend-update-2026-12-08`, aufgesetzt auf `main` 3b3b5d5 (= Abend-Update 08.12. #47, live).
Der Name `lokal/abend-update-2026-12-08` ist schon vergeben: Dieser Branch steckt in #47 und ist live.
**Noch nicht gepusht, nichts live, nichts in Supabase eingespielt.**

## Inhalt

Merge von `lokal/haushalt-rhythmus`:

| Commit | Inhalt |
| --- | --- |
| `d741174` | Haushalt: Ein Popup schließt nur, wenn man auf dem Hintergrund drückt **und** loslässt. Markieren über den Rand schließt es nicht mehr. Wintergarten steht in der Raum-Vorauswahl. |
| `ca64edb` | Derselbe Popup-Fix überall, wo das alte Muster noch steckte: Games, Hub, Hauptseite, Gruppen-Kalender (`shared/kalender.js`), Meine Leute, Gaming-Profile, Cobblemon. |
| `32be9cf` | Datenbank `supabase/haushalt_rhythmus.sql` mit Rückweg und Tests. |
| `aa7ecbb` | Oberfläche Haushalt und Kalender, README. |

Was neu ist:

1. **Eigene Reihenfolge beim Abwechseln:** Die Reihenfolge lässt sich ziehen, am Handy gibt es zusätzlich ↑↓. Gewechselt wird nach jedem Erledigen (wie bisher) oder alle n Tage bzw. n Wochen. Bei Wochen wechselt es immer montags.
2. **Zuteilung „Nach Plan“:** Die Wochentage werden auf Personen verteilt, z. B. Mo/Mi/Fr Cara, Di/Do Dora und das Wochenende abwechselnd. Die Daten liegen in `hh_task_slots`, die Funktion dazu ist `hh_who_on`.
3. **Maschinen als Aufgaben:**
   - „Anstellen, alle n Tage“ und „Ausräumen, sobald sie fertig ist“ lassen sich als Aufgaben anlegen.
   - Wer startet, hakt „Anstellen“ ab. Das Ausräumen wird fällig, wenn der Timer abläuft, und zeigt bis dahin „läuft noch bis …“.
   - Wer dran ist, folgt aus 1 und 2.
4. **Haushalts-Gruppe im Kalender:**
   - Wer zusammen in einem Haushalt ist, bekommt im Haushalt und im Gruppen-Kalender eine Gruppe vorgeschlagen (`hh_calendar_group`). Wer sie anlegt, wird Admin, die anderen werden nur eingeladen.
   - Die Gruppe zeigt die Aufgaben der nächsten 60 Tage mit der Person, die dran ist (`hh_calendar_chores`). Ein Klick darauf führt in den Haushalt.
   - Geburtstage kommen über die Gruppe.
   - Zu sehen ist das nur für Personen, die in der Gruppe **und** im Haushalt sind. Jede Person kann den Vorschlag ausblenden (`hh_members.cal_hint_off`).

Abwärtskompatibel:
- Alte Aufgaben (Modus abwechselnd, fest oder wer Zeit hat) laufen unverändert.
- `hh_widget`, `hh_widget_done` und `hh_machine_*` haben dieselben Signaturen. Das Android-Widget und der MachineWorker brauchen deshalb **kein APK-Update**, und am Ordner `android-app/` hat sich nichts geändert.

Nicht enthalten:
- Den Grundriss mit freien Formen und Zeichen-Modus trägt ein eigener Thread nach.
- ~~Private, nur vorübergehend gespeicherte Termine~~: jetzt enthalten, siehe „Kalender-Fundament“ unten.

### Steam-Einrichtung einmalig (Merge von `lokal/steam-einrichtung-einmalig`, `63eeaab`)

- **Fehler:** Unter „+ Neue Liste“ stand der Kasten „Steam-Wunschliste übernehmen“ immer, auch wenn die Steam-Liste schon da war. Ein Klick meldete trotzdem „übernommen“.
- **Jetzt:** Der Kasten erscheint nur, solange es keine eigene Liste mit `source = 'steam'` gibt. Ist der Kasten noch offen und die Liste entsteht inzwischen anderswo (z. B. in der App), öffnet ein Klick die vorhandene Liste mit „Deine Steam-Wunschliste ist schon eingerichtet“.
- **Datenbank:** `wunschliste_steam.sql` (live) erlaubt schon nur eine Steam-Liste je Konto (Index `wl_lists_one_steam`, `wl_steam_start` gibt die vorhandene zurück). Neu vorbereitet ist `supabase/wunschliste_steam_einmalig.sql`: eine Prüfabfrage auf Doppelte (je Konto, je Steam-ID, gestoppt und neu übernommen), der Index nur falls er fehlt und keine Doppelten da sind, und `wl_steam_start` mit Sperre gegen gleichzeitige Klicks. Die Datei löscht nichts. Sie ist optional, die Seite braucht sie nicht.
- **App:** Die Android-App lädt dieselbe Seite von skeison.de. Ein APK-Update ist nicht nötig.
- **Getestet:** Browser gegen die lokale DB mit Dora: vorher 1 Fehler, nachher 5/5. Nur Doras Steam-Liste wurde angelegt und wieder entfernt. Die SQL-Datei lief in einer Transaktion, die zurückgerollt wurde: Zweimal `wl_steam_start` ergibt dieselbe Liste. Screenshots: `C:\Users\tiny-lab\skeison-dev\.screens\steam-einmalig\`.

### Kalender-Fundament (Merge von `lokal/kalender-fundament`, `a07258f`, `9137feb`, `cf635af`)

- **Kalenderquellen** unter Einstellungen → „Kalenderquellen“. Drei getrennte Einwilligungen ab 16: Zeiten holen, Details nur für mich, andere sehen „belegt“. Verknüpft werden kann noch nichts (Platzhalter „Bald: ICS, Stundenplan, Google, Microsoft“), das Fundament steht.
- **Andere sehen nur grau „belegt“** (`busy_fuer_gruppe`), pro Quelle und pro Gruppe abschaltbar, nie Titel, Ort oder Quelle. Private Einträge 🔒 nur mit eigenem Schalter je Gruppe (Standard aus). `grp_availability` hat einen optionalen 5. Parameter `p_group`. Ohne ihn verhält sie sich wie bisher.
- **Eigene Termine nur für mich:** Titel und Ort AES-256-GCM-verschlüsselt (Edge Function `kalender-privat`), in „Mein Kalender“ mit „nur für dich“.
- **Fristen:** Zeitblöcke 14 Tage zurück bis 60 Tage voraus, Titel bis 7 Tage nach Ende (pg_cron `kalender-aufraeumen` täglich 03:15 UTC).
- **Datenschutz:** neuer Abschnitt „Kalender-Verknüpfung, Stundenplan und Frei/Belegt-Anzeige“ (`site/datenschutz/index.html#kalender`). Mit TODO für Eric zum Gegenlesen.
- **Sicherheit:** `scripts/secret-check.mjs` mit Allowlist (nur SHA-256), `.gitignore` für Kalenderdateien und Schlüssel. Doku, Live-Schritte und Prüfung: `docs/kalender-schnittstellen.md`.
- **Beim Merge:** Konflikte in `README.md`, `kalender.css` und `kalender.js`. Beide Seiten bleiben erhalten (Haushalts-Aufgaben `.kal-item.chore`, `.kal-banner.hh`, `hh_calendar_*` und Kalenderquellen). Eigene Termine haben die CSS-Klasse `.kal-item.privat`, weil `.mine` beim Haushalt schon eigene Aufgaben markiert.

## Datenbank

Reihenfolge: nach `haushalt.sql` und `gruppen_kalender.sql` (beide live) folgt

1. `supabase/haushalt_rhythmus.sql`
2. optional `supabase/wunschliste_steam_einmalig.sql` (zuerst die Prüfabfrage oben in der Datei)
3. `supabase/kalender_fundament.sql`, als letzte Datei. Eric spielt sie selbst ein. Sie braucht `gruppen_kalender.sql`, `supabase_vault` und `pg_cron` und ist idempotent. SHA-256 (LF, ohne BOM): `526a67a5ca302208aeee299175752124a66476a3f85404ef7824561b8c0e7bac`, 689 Zeilen.

Die Datei ist idempotent und ergänzt nur: neue Spalten mit Standardwerten, die Tabelle `hh_task_slots` und Funktionen, die per `create or replace` ersetzt werden.
Rückweg: `supabase/haushalt_rhythmus_rueckweg.sql`. Er stellt die alten Funktionen aus `haushalt.sql` wieder her und entfernt alles Neue.

**Wichtig:** Zuerst das SQL einspielen, dann die Seite deployen. Die neue `haushalt.js` ruft `hh_task_save` mit den neuen Parametern auf und nutzt `hh_machine_tasks` und `hh_calendar_*`. Der Kalender kommt ohne das SQL aus, weil seine Aufrufe abgefangen werden. Im Haushalt dagegen würde ohne das SQL das Speichern von Aufgaben scheitern.

## Livegehen

1. `supabase/haushalt_rhythmus.sql` im SQL-Editor ausführen.
2. `supabase/kalender_fundament.sql` im SQL-Editor ausführen. Danach den Advisor prüfen: Neu sein darf nichts außer den bekannten `grp_*`- und `hh_calendar_*`-Hinweisen.
3. **Eric** setzt unter Edge Functions → Secrets `KALENDER_TITEL_KEY` (32 zufällige Bytes als Base64, auf dem eigenen Rechner erzeugt, z. B. `openssl rand -base64 32`). Der Wert kommt nie in den Chat oder ins Repo. `KALENDER_CORS_URSPRUENGE` live **nicht** setzen.
4. Edge Function `kalender-privat` deployen (`index.ts` plus `../_shared/kalender_crypto.ts`), **Verify JWT AN**.
5. Pushen, PR anlegen, mergen und die Seite deployen.
3. Android: nichts zu tun.

## Getestet

Alles auf der lokalen Datenbank und aus diesem Worktree nach dem Merge (Seite über `testlab/serve.mjs` auf Port 5598):

- **SQL:**
  - `haushalt-rhythmus-tests.sql` 53/53
  - `haushalt-tests.sql` 80/80, auf geleerten hh-Tabellen in einer Transaktion, die zurückgerollt wird
  - `gruppen-kalender-tests.sql` 73/73
  - Vorher im Branch geprüft: Rückweg einspielen, danach laufen die alten Tests weiterhin durch.
- **Browser (Playwright, Edge):**
  - Rhythmus-Oberfläche 25/25 am Computer und am Handy, ohne Seitenfehler. Die Test-WG Lindenhof wird danach wieder gelöscht, die WG Sonnenweg bleibt unberührt.
  - Popups in 8 Bereichen 16/16.
- **Nach dem Merge von `lokal/kalender-fundament`:**
  - `kalender-fundament-test.mjs` 113/113 (Datenbank und Edge Function in einem eigenen Container mit einem Wegwerf-Schlüssel, CORS)
  - `kalender-fundament-ui-lokal.mjs` 19/19 am Computer und am Handy
  - `gruppen-kalender-lokal.mjs` alles ok
  - `gruppen-kalender-tests.sql`, `haushalt-rhythmus-tests.sql`, `haushalt-tests.sql` und `spiele-kalender-tests.sql` bestanden
  - `haushalt-lokal.mjs` scheitert wie bekannt am Neuladen nach „Pause: Fortschritt 2/4“, genauso auf `lokal/haushalt-rhythmus` ohne den Merge.
- **Nicht gelaufen:** `haushalt-lokal.mjs`. Der Test scheitert laut den Notizen vom 07.12. reproduzierbar schon auf `lokal/haushalt` allein, beim Neuladen nach „Pause: Fortschritt 2/4“.
- Die lokale Datenbank hat `haushalt_rhythmus.sql` eingespielt. Sicherung von vorher: `C:\Users\tiny-lab\skeison-dev\lokal-db-sicherung-2026-12-08\vor-haushalt-rhythmus.dump`.

Screenshots:
- `C:\Users\tiny-lab\skeison-dev\.screens\abend-update-2026-12-08-2\`: Lauf nach dem Merge, Computer `desktop-01` bis `desktop-09`, Handy `handy-01` bis `handy-05`
- `C:\Users\tiny-lab\skeison-dev\.screens\haushalt-rhythmus\`: Lauf im Branch
