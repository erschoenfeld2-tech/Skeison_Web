# Live-Checkliste: Skeison Games mit Gruppen-Kalender

## Abend-Update 08.12.2026 (Branch `lokal/abend-2026-12-08`, Draft-PR)

Schon live (08.12. morgens, nicht noch einmal einspielen):
- PR 46 (main `f8f9224`): `haushalt.sql`, `gruppen_kalender.sql`, `spiele.sql`, `spiele_statistik.sql`, `spiele_sammlung.sql`, `spiele_kalender.sql`,
  Buckets `sc-photos` (privat) und `sc-ref` (öffentlich), Edge Function `sc-ref-image`.
- Hotfix:
  - `spiele_review.sql` (Trigger `sp_meeting_guard`, geprüft per Transaktion mit Rollback)
  - `spiele_preise.sql` (`sc_prices` nur lesbar, `sc_price_secret`, Cron `sc-prices-monthly`)
  - Edge Function `sc-prices` (Verify JWT aus; ohne Anmeldung 401, falsches Geheimnis 403)
  - Die alte Seite trägt bis zum Merge keine Preise mehr ein (scheitert still); Richtwerte kommen mit der neuen Seite.

Heute Abend nach Erics Freigabe, in dieser Reihenfolge:
1. [ ] `supabase/spiele_advisor.sql` einspielen (nur Indizes, beliebig oft ausführbar).
   Danach Performance-Advisor: keine „unindexed_foreign_keys“ mehr für `sp_*`, `sc_*`, `grp_*`.
2. [ ] Edge Function `wl-account` neu deployen (Verify JWT **aus** wie bisher): löscht beim Konto-Löschen auch `sc-photos/<konto-id>/`.
   Probe: Wegwerf-Konto mit einem Foto anlegen, als Admin löschen, der Ordner ist danach leer.
3. [ ] PR mergen (Seite: Scan, Richtwert-Anzeige, QR-Code, Offline).
   Danach den Spiegel `C:\srv\git\skeison.git` nachziehen (stand am 08.12. morgens noch auf `e6db7ca`).
4. [ ] Prüfen: `skeison.de/games/` lädt; in der Sammlung zeigt eine neue Karte nach kurzer Zeit „Richtwert, Stand <heute>“; Browser-Konsole ohne Fehler.
5. [x] Android: Der Workflow legt `SK-Games.apk` schon in `dist/` und als Release `games-latest` ab (seit PR 46), nichts zu tun.

Die Abschnitte unten sind die Gesamtliste vom 07.12. (Stand vor PR 46); erledigte Punkte sind abgehakt.

## 0. Vorher

- [ ] Eric gibt Kalender und Games frei (Testumgebung auf tiny-lab angesehen).
- [ ] Prüfen, ob schon live ist: `hub.sql` und `wunschliste_steam.sql` sind seit 06.12. eingespielt (PR 45, main `e6db7ca`).
  Nicht noch einmal einspielen.
- [ ] Sicherung der Live-Datenbank im Supabase-Dashboard (Database → Backups) oder per `pg_dump`.
- [ ] Branch auf den aktuellen `github/main` bringen (rebase oder merge).
  Danach laufen lassen: `hosting/dev/lokal-db/*-tests.sql` und die Playwright-Tests (Liste unten).

## 1. Datenbank (Supabase `skeison-whitelist`, SQL-Editor oder Migration), genau in dieser Reihenfolge

1. [x] `supabase/gruppen_kalender.sql`: Gruppen, Termine, Zusagen, Abstimmungen, Geburtstage, Einladungen.
   Enthält `grp_*` sowie `grp_save_event` mit `ref_app`/`ref_id`.
2. [x] `supabase/spiele.sql`: Treffen, Spieler, Runden, Spiele (`sp_*`).
3. [x] `supabase/spiele_statistik.sql`: Statistik und Abzeichen.
4. [x] `supabase/spiele_sammlung.sql`: Vitrinen, Karten, Energie, Preise, Meldungen (`sc_*`).
   Legt dabei die Storage-Buckets und deren Policies an (siehe 2).
5. [x] `supabase/spiele_kalender.sql`:
   - `sp_meetings.grp_group`/`grp_event`
   - Trigger `private.sp_grp_check`
   - `sp_meeting_json` mit Gruppe/Termin
   - `sp_profile_cards` (Hub-Profil)
6. [x] `supabase/spiele_review.sql`: Trigger `private.sp_meeting_guard` (Ersteller, Beginn und Code eines Treffens fest, beendet bleibt beendet).
7. [x] `supabase/spiele_preise.sql` (Richtwerte nur vom Server, monatlich):
   - `sc_prices` für Nutzer nur noch lesbar, `sc_price_queue`/`sc_price_store` nur `service_role`
   - Geheimnis `app_config.sc_price_secret`, `private.sc_price_run()`
   - pg_cron-Job `sc-prices-monthly` (`*/10 2-3 1-3 * *`, UTC: am 1. bis 3. nachts alle 10 Minuten eine Portion bis 150 Karten)
   - Voraussetzung: Edge Function `sc-prices` ist deployt (siehe 3), sonst laufen die Aufrufe ins Leere (schadet nicht)
8. [ ] Danach Security- und Performance-Advisor ansehen. Neue Warnungen zu `grp_*`, `sp_*`, `sc_*` klären.
9. [ ] Kurzprobe als angemeldeter Nutzer:
   - `select public.sp_state();` liefert `recent`.
   - `select public.grp_calendar(now(), now() + interval '7 days', null);` liefert `{events: …}`.
   - anon darf `sp_profile_cards` nicht aufrufen.

Rückweg, falls nötig: die Dateien in umgekehrter Reihenfolge zurücknehmen. `spiele_kalender.sql` lässt sich so zurückdrehen:

- Spalten `grp_group`/`grp_event` und Trigger droppen
- `sp_profile_cards` droppen
- `sp_meeting_json` aus `spiele.sql` neu anlegen

## 2. Storage (wird von `spiele_sammlung.sql` angelegt, nur prüfen)

- [ ] Bucket `sc-photos`:
  - **privat**, 3 MB, nur JPEG/WebP
  - Policies „Kartenfotos: …“: eigener Ordner schreiben, lesen wie die Vitrine, nur über signierte Links
- [ ] Bucket `sc-ref`: öffentlich, 2 MB, JPEG/PNG/WebP. Nur für Referenzbilder; schreiben darf nur die Edge Function.
- [x] Beim Löschen eines Kontos nimmt `wl-account` den Ordner `sc-photos/<konto-id>/` mit (ab Abend-Update 08.12.; vorher von Hand).
  Die Datenschutzerklärung sagt zu, dass die Fotos mitgehen.
  Die Tabellen löschen sich über `on delete cascade` selbst.

## 3. Edge Function

- [x] `supabase/functions/sc-ref-image` deployen, **Verify JWT an**.
  Braucht nur die Standard-Secrets `SUPABASE_URL` und `SUPABASE_SERVICE_ROLE_KEY`, die Supabase selbst setzt.
- [ ] Probe:
  1. Angemeldet eine Yu-Gi-Oh!-Karte suchen.
  2. In `sc-ref/ygo/` erscheint `<id>.jpg`.
  3. Ein zweiter Aufruf lädt nichts neu.
- [x] `supabase/functions/sc-prices` deployen, **Verify JWT aus** (der Monatslauf aus pg_cron kommt ohne Nutzer-Token,
  mit `x-webhook-secret`; Nutzer-Anfragen prüft die Function selbst per `auth.getUser`). Nur Standard-Secrets.
- [ ] Probe Richtwerte:
  1. Angemeldet eine neue Karte in die Sammlung legen: nach kurzer Zeit steht „Richtwert, Stand <heute>“ an Karte und Vitrine,
     in `sc_prices` steht eine Zeile mit `fetched_on = heute`.
  2. Als Nutzer `insert into sc_prices …` bzw. `update` versuchen: abgelehnt.
  3. Monatslauf von Hand anstoßen: `select private.sc_price_run();` (macht nur etwas, wenn ein Richtwert fehlt oder älter als ein Monat ist);
     in den Function-Logs erscheint der Aufruf, danach `select jobname, schedule from cron.job where jobname = 'sc-prices-monthly';`.
- `wl-steam-sync` ist schon live, keine Änderung.

## 4. Seite (Merge nach main → `pages.yml` lädt nach Hetzner und GitHub Pages)

- [ ] PR von `lokal/spiele-app` nach `main` (enthält den Gruppen-Kalender), Merge nur mit Erics „merge“.
  Danach den Spiegel `C:\srv\git\skeison.git` nachziehen.
- [ ] Neue und geänderte Teile:
  - `site/games/` (inkl. `karten.css`, `kalhub.js`, `vendor/tesseract/`)
  - `site/shared/kalender.js` und `kalender.css`
  - `site/gruppen/`
  - `site/wunschliste/` (Kalender unter „Besorgen“, Einladungskarte, Anleitung)
  - `site/datenschutz/` (Abschnitt „Skeison Games“, Kartendatenbanken bei den Anbietern)
  - `site/impressum/` (Fan-Hinweis)
- [ ] Nach dem Deploy prüfen:
  - [ ] `skeison.de/games/`: Anmeldung, alle fünf Reiter, hell und dunkel.
  - [ ] Treffen aus einem Zock-Termin starten, beenden: Eintrag im Gruppen-Kalender.
  - [ ] Hub-Profil öffnet sich.
  - [ ] `skeison.de/wunschliste/app.html`: Kalender unter „Besorgen“, Einladungen.
  - [ ] `skeison.de/gruppen/`: Einladungslink.
  - [ ] `skeison.de/datenschutz/#games` ist da.
  - [ ] Browser-Konsole ohne CSP-Fehler. `connect-src` erlaubt TCGdex, Scryfall und YGOPRODeck.

## 5. Android

- [ ] **Wunschliste-App** (`android-app/app`): Der Workflow `android-app.yml` baut und testet sie wie bisher.
  Die Gruppen-Änderungen betreffen nur den Debug-Origin.
- [ ] **SK Games** (`android-app/games`, noch nicht veröffentlicht):
  - Release-APK mit dem Wunschliste-Keystore bauen. Die Umgebungsvariablen sind dieselben wie im Workflow.
    `gradle -p android-app :games:assembleRelease`
  - Der Workflow legt sie seit PR 46 als `dist/SK-Games.apk` und im Release `games-latest` ab.
  - Enthält `values-night` (dunkles Thema, Statusleiste passend) und die Brücke `mode`.
    Damit folgt die App der Wahl hell/dunkel im Konto-Fenster.
  - Kamera-Berechtigung für den Scan wird beim ersten Scan abgefragt.
- [ ] Auf einem echten Handy prüfen:
  - hell/dunkel umschalten
  - Kalender und Hub
  - Scan einer Karte
  - Tagessieger landet im Kalender

## Tests (lokal, vor dem Merge noch einmal)

Datenbank (laufen in einer Transaktion, werden zurückgerollt):

- `gruppen-kalender-tests.sql`
- `spiele-tests.sql`
- `spiele-statistik-tests.sql`
- `spiele-sammlung-tests.sql`
- `spiele-kalender-tests.sql`

`tests.sql` braucht eine frisch aufgesetzte Datenbank (`lokal-db.ps1`, setzt alles zurück).

Seite (`PW_DIR=<playwright-core>`, `node <datei> <lokaler-key> [ordner]`):

- `games-lokal.mjs`
- `games-statistik-lokal.mjs`
- `games-sammlung-lokal.mjs` (mit `SC_FN`)
- `konto-loeschen-lokal.mjs` (`wl-account` im eigenen Container, Konto löschen nimmt die Kartenfotos mit)
- `games-preise-lokal.mjs` (startet `sc-prices` in einem eigenen Container mit einer Attrappe der Kartendienste)
- `games-nutzertest-lokal.mjs`
- `games-design-lokal.mjs`
- `games-kalender-hub-lokal.mjs`
- `gruppen-kalender-lokal.mjs`
