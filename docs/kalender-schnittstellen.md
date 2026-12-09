# Kalender-Schnittstellen (Fundament)

Stand: 08.12.2026, Branch `lokal/kalender-fundament`. **Noch nicht live.** Dieses Dokument beschreibt Abschnitt 1
(Fundament: Datenbank, Verschlüsselung, Oberfläche) und legt die Regeln für die späteren Importer (Abschnitte 2–5) fest.

Grundsätze:

- Andere sehen nur **„belegt“** (graue Zeitblöcke, auf 15 Minuten gerundet), nie Titel, Ort oder Quelle.
- Titel und Ort werden nur gespeichert, wenn die Person **„Details nur für mich“** einschaltet, und dann mit AES-256-GCM
  verschlüsselt. Den Schlüssel kennt nur die Edge Function `kalender-privat`; die Datenbank sieht nur Chiffrat.
- Drei **getrennte Einwilligungen**, jede nur mit Bestätigung „mindestens 16 Jahre“: `import`, `andere_sehen_belegt`,
  `details_fuer_mich`. Ein Widerruf räumt sofort auf (Trigger, siehe unten).
- Zeitfenster überall **−14 bis +60 Tage**; verschlüsselte Details werden 7 Tage nach Terminende gelöscht.

## Datenbank (`supabase/kalender_fundament.sql`)

Idempotent, kann mehrfach eingespielt werden. Voraussetzung: `gruppen_kalender.sql` (für `grp_*`) und die Erweiterungen
`pg_cron` und `supabase_vault` (im Live-Projekt vorhanden).

| Tabelle | Inhalt | Browser darf |
| --- | --- | --- |
| `calendar_consents` | je Person und Art: erteilt/widerrufen, `ab16`, Zeitpunkte | nur lesen (Änderung über RPC) |
| `calendar_sources` | Quellen: `art` (`ics_datei`, `ics_abo`, `stundenplan`, `google`, `microsoft`), Name, Status, `mit_details`, `last_sync_at`, `secret_id` | lesen ohne `secret_id`; anlegen, Name/Status (`aktiv`/`pausiert`)/`mit_details` ändern; höchstens 10 je Person |
| `calendar_group_visibility` | je Person und Gruppe: Belegt-Anzeige an/aus (`sichtbar`, ohne Eintrag an) und `private_blocker_zeigen` (Standard **aus**) | über RPC |
| `busy_blocks` | Zeitblöcke ohne Text (`start_at`, `end_at`, `ganztags`), Besitzer kommt aus der Quelle | eigene lesen; im Browser nur im Fenster und höchstens 3000 |
| `timetable_rules` | Stundenplan-Regeln (Wochentag, Zeit, Zeitzone, gültig von/bis); höchstens 100 | eigene, nur Quellen der Art `stundenplan` |
| `calendar_events_private` | `titel_enc`/`ort_enc` (bytea), `schluessel_version` | nur lesen (eigene); schreiben nur service_role |

Rechte: RLS mit `(select auth.uid())`, Spalten-GRANTs (`secret_id` weder lesbar noch setzbar), `anon` hat keine Rechte.
Funktionen mit `set search_path = ''`. Öffentliche RPCs sind schlanke `security invoker`-Hüllen um `private.rpc_*`
(`security definer`), damit der Supabase-Advisor keine neue Warnung zeigt.

Trigger:

- `kal_consent_widerruf`: Widerruf `andere_sehen_belegt` → alle Gruppen aus; Widerruf `details_fuer_mich` → alle
  verschlüsselten Termine löschen, `mit_details = false`; Widerruf `import` → alle Quellen löschen (Kaskade auf Blöcke,
  Regeln, Details, Vault).
- `kal_source_pruefen`: Einwilligungen vorhanden, Grenzen, unveränderliche Spalten (`user_id`, `art`, `secret_id`).
- `kal_source_secret_weg`: löscht beim Löschen einer Quelle ihr Vault-Secret.
- `kal_block_pruefen`, `kal_regel_pruefen`, `kal_regel_ausrollen`, `kal_termin_pruefen`: Besitzer, Rundung, Fenster.
- Browser-Erkennung über `private.kal_browser()` (`current_user in ('authenticated','anon')`).

RPCs für den Browser:

| RPC | Zweck |
| --- | --- |
| `rpc_kalender_einwilligung(p_art, p_erteilen, p_ab16)` | erteilen/widerrufen; `import` zuerst. Widerruf von `import` geht nicht, solange eine Google-/Microsoft-Quelle mit Token existiert (Fehler `ueber_edge_function`) |
| `rpc_kalender_gruppe_sichtbar(p_group, p_an)` | Belegt-Anzeige je Gruppe |
| `rpc_kalender_gruppe_blocker(p_group, p_an)` | private Einträge aus dem Gruppen-Kalender (`grp_private_blocks`) in dieser Gruppe als Zeitspanne zeigen; Einschalten nur mit Einwilligung `andere_sehen_belegt` (sonst `einwilligung_fehlt`) |
| `rpc_kalender_quelle_loesen(p_source)` | Quelle samt Daten löschen (Google/Microsoft mit Token: `ueber_edge_function`) |
| `rpc_kalender_details_loeschen(p_source)` | nur die verschlüsselten Details löschen |
| `rpc_kalender_meine_daten()` | Übersicht für „Was sehen andere?“ |
| `rpc_busy_fuer_gruppe(p_group, p_from, p_to)` | Belegt-Spannen der Mitglieder (höchstens 62 Tage, nur Mitglieder, nur wer die Gruppe freigegeben hat). Private Einträge nur mit `private_blocker_zeigen` für genau diese Gruppe |

Nur `service_role`: `kalender_quelle_secret_setzen`, `kalender_quelle_secret_lesen`,
`kalender_quelle_ersetzen(p_source, p_blocks, p_events)` (atomar ersetzen, gleiche Grenzen, setzt `last_sync_at`).

Geänderte Bestandsfunktion: **`grp_availability`** hat einen 5. Parameter `p_group default null` (alte Aufrufe laufen
weiter). **Ohne `p_group` zählen importierte Blöcke gar nicht** (altes Verhalten, auch für sich selbst). Mit `p_group`
zählt nur die Freigabe genau dieser Gruppe. Private Einträge (`grp_private_blocks`) zählen dort wie bisher nur als
„belegt ja/nein“. `grp_event_detail` prüft die Belegung in der Gruppe des Events.

Aufräumen: `private.kalender_aufraeumen()` per pg_cron `kalender-aufraeumen` täglich 03:15 (Blöcke älter als 14 Tage,
Details 7 Tage nach Ende, abgelaufene Stundenplan-Regeln, Stundenplan neu ausrollen).

## Edge Function `kalender-privat`

Deploy mit **Verify JWT AN**. Prüft den Nutzer zusätzlich über `/auth/v1/user`. Secrets:
`KALENDER_TITEL_KEY` (Base64, 32 Byte), optional `KALENDER_TITEL_KEY_VERSION` und `KALENDER_TITEL_KEY_V<n>` (Rotation:
neue Version setzen, alte Werte stehen lassen, bis alle Details neu importiert oder abgelaufen sind).

CORS: nur erlaubte Ursprünge bekommen `Access-Control-Allow-Origin` (nie `*`), fremde Ursprünge bekommen 403. Standard:
`https://skeison.de` und `https://www.skeison.de`. Die Variable `KALENDER_CORS_URSPRUENGE` (kommagetrennt) ersetzt die
Liste, nur für lokale Tests (z. B. `http://127.0.0.1:5599`); live nicht setzen. Aufrufe ohne `Origin` (Server) gehen ohne CORS-Köpfe.

Format (`_shared/kalender_crypto.ts`): 1 Byte Version + 12 Byte Nonce + Chiffrat mit Tag. AAD = `user_id|source_id`,
dadurch lassen sich Chiffrate nicht in fremde Zeilen kopieren.

- `POST {aktion:"liste", von, bis}` (höchstens 62 Tage) → `{termine:[{id, source_id, start_at, end_at, ganztags, titel, ort}], nicht_lesbar}`. Liest mit dem JWT des Nutzers (RLS).
- `POST {aktion:"ersetzen", source_id, termine:[{start, ende, ganztags, titel, ort}]}` (höchstens 3000, Body höchstens 2 MB)
  → `{bloecke, termine, details}`. Nur Quellen der Art `ics_datei` des Aufrufers. Titel/Ort auf 200 Zeichen gekürzt,
  Steuerzeichen entfernt, Spannen über 14 Tage geteilt.
- Fehlercodes: `unauthorized`, `bad_request`, `zeitraum`, `zu_viele`, `zu_gross`, `not_found`, `falsche_art`, `pausiert`,
  `nicht_eingerichtet` (Schlüssel fehlt), `fehler`. Logs enthalten nie Titel oder Orte.

Andere Importer rufen serverseitig dieselbe Funktion `ersetzen(userId, quelle, termine)` auf.

## Oberfläche (`site/shared/kalender.js`)

Einstellungen → Kachel **„Kalenderquellen“** öffnet das Popup „Meine Kalenderquellen“ (`Kalender.openQuellen()`):
Einwilligungen mit Häkchen „mindestens 16“, Liste der Quellen mit Schaltern (pausieren, Details), „Verknüpfung lösen“,
„Details löschen“, Schalter je Gruppe, Kachel **„Was sehen andere?“** und der Platzhalter „Bald: ICS, Stundenplan, Google,
Microsoft“. In Gruppen erscheinen andere als graues „belegt“, in „Mein Kalender“ die eigenen Titel mit „nur für dich“.

## Regeln für die nächsten Abschnitte

**ICS (Datei und Abo-Link):** Datei wird im Browser gelesen, nur die Termine gehen an `ersetzen`. Abo-Links nur
serverseitig abrufen: nur `https`, Port 443, DNS auflösen und private/lokale/Link-Local-Adressen (IPv4 und IPv6)
ablehnen, keine Weiterleitungen auf andere Hosts, Zeitlimit und Größenlimit (2 MB), Abruf höchstens alle 30 Minuten.
Der Link selbst ist ein Geheimnis → Vault (`kalender_quelle_secret_setzen`), nie in Logs oder Tabellen.

**Stundenplan:** Regeln in `timetable_rules`, ausgerollt in `busy_blocks`. Foto-Erkennung: Bild nur im Speicher der
Function, nie speichern; Person prüft das Ergebnis vor dem Speichern.

**Google:** zuerst nur `freebusy` (Scope `calendar.freebusy`); `events.readonly` nur, wenn die Person „Details nur für
mich“ will. Refresh-Token in den Vault. Beim Lösen und beim Widerruf zuerst Token bei Google widerrufen, dann löschen
(deshalb verweigern die RPCs das bei Quellen mit Token mit `ueber_edge_function`). Limited-Use-Hinweis in der
Datenschutzerklärung prüfen, bevor die Google-Prüfung beantragt wird.

**Microsoft:** wie Google mit `Calendars.ReadBasic` bzw. `getSchedule`; Revoke über das Konto der Person, Token
löschen.

## Live-Schritte (erst nach Freigabe durch Eric)

1. `supabase/kalender_fundament.sql` im SQL-Editor einspielen (nach `spiele_advisor.sql`). Danach Advisor prüfen.
2. Eric setzt im Dashboard unter Edge Functions → Secrets den Wert `KALENDER_TITEL_KEY` (32 zufällige Bytes als Base64,
   z. B. `openssl rand -base64 32` auf dem eigenen Rechner). **Der Wert gehört nie in den Chat, ein Issue oder das Repo.**
3. `kalender-privat` mit **Verify JWT AN** deployen.
4. Seite mit dem neuen `kalender.js`/`kalender.css` und der Datenschutzerklärung ausliefern. Alter Code läuft bis dahin
   weiter (die neue Signatur von `grp_availability` ist abwärtskompatibel).

## Geheimnisse und Commits

- `.gitignore` sperrt `.env*`, Kalenderdateien (`*.ics`, `*.ical`), Schlüsseldateien und Screenshot-Ordner mit echten Daten.
- `node scripts/secret-check.mjs` prüft die gestagten Zeilen (JWTs, Supabase-Secret-Keys, Client-Secrets, Refresh-Tokens,
  `KALENDER_TITEL_KEY` mit Wert, private Kalender-Links, ICS-Inhalte). `--alle` prüft das ganze Repo. Ausnahmen nur als
  SHA-256 in `scripts/secret-allowlist.json`.
- Pre-commit nur in diesem Worktree:
  `git config extensions.worktreeConfig true` und `git config --worktree core.hooksPath .githooks`.

## Tests (lokal)

Nur erfundene Daten und Wegwerf-Konten `t-<lauf>-*@skeison.test`. Die lokale Supabase (Port 54321) läuft mit
Standardschlüsseln und ist im Netz erreichbar: **nie echte Kalender, Links oder Tokens lokal verwenden.**

- `node hosting/dev/lokal-db/kalender-fundament-test.mjs <publishable-key> [edge.env]`: Datenbank und Function (eigener
  Edge-Runtime-Container mit Wegwerf-Schlüssel, ein zweiter prüft die CORS-Standardliste), 113 Prüfungen.
- `PW_DIR=… node hosting/dev/lokal-db/kalender-fundament-ui-lokal.mjs <publishable-key> <bilderordner>`: Oberfläche
  am PC und Handy, 19 Prüfungen, Screenshots nur mit Demo-Daten.

## Prüfung

Manuelle Sicherheitsprüfung des Fundaments (08.12.2026):

| Punkt | Bewertung |
| --- | --- |
| Titel/Ort für andere | nicht erreichbar: Tabelle nur für Besitzer lesbar, Inhalt verschlüsselt, AAD bindet an Person und Quelle |
| Tokens (später Google/Microsoft/Abo-Links) | nur im Vault, `secret_id` für den Browser gesperrt, Lesen nur service_role |
| Browser schreibt fremde Blöcke | verhindert: Besitzer kommt aus der Quelle, Trigger prüft, RLS |
| Massendaten | Grenzen: 10 Quellen, 3000 Blöcke, 100 Regeln, 62 Tage je Abfrage, 2 MB Body |
| Ausgabe in der Seite | alle Titel/Orte über `esc()` |
| Logs | nur Codes und Anzahlen |

Offene Risiken und Hinweise:

1. ~~Private Einträge als Zeitspanne~~ **behoben:** `grp_private_blocks` erscheinen in `busy_fuer_gruppe` nur, wenn der
   Besitzer `private_blocker_zeigen` für genau diese Gruppe einschaltet (Standard aus, braucht `andere_sehen_belegt`;
   Widerruf schaltet alle aus). Ohne Schalter bleibt es bei „belegt ja/nein“ beim Erwähnen.
2. ~~`grp_availability` ohne `p_group`~~ **behoben:** ohne Gruppe zählen importierte Blöcke nie, mit Gruppe nur deren Freigabe.
3. **`kal_browser()` hängt am Rollennamen** (`authenticated`/`anon`). Neue eigene Rollen müssten dort ergänzt werden.
4. **Revoke bei Google/Microsoft** ist noch nicht gebaut; die RPCs verweigern deshalb Lösen/Widerruf solcher Quellen.
5. **Schlüssel-Rotation** braucht, dass alte `KALENDER_TITEL_KEY_V<n>` stehen bleiben, sonst zählen Details als
   `nicht_lesbar`.
6. ~~CORS `*`~~ **behoben:** nur `https://skeison.de`/`https://www.skeison.de` (lokal per `KALENDER_CORS_URSPRUENGE`).
7. **Lokale Supabase offen** (Standardschlüssel): nur Testdaten, siehe oben.
