# Abend-Update 08.12.2026 (zweiter Teil)

Branch `lokal/abend-update-2026-12-08-2`, Worktree `C:\Users\tiny-lab\skeison-dev\wt-abend-update-2026-12-08`, aufgesetzt auf `main` 3b3b5d5 (= Abend-Update 08.12. #47, live).
Der Name `lokal/abend-update-2026-12-08` ist schon vergeben: Dieser Branch steckt in #47 und ist live.
**Stand 09.12.: gepusht als PR, nichts in Supabase eingespielt. Erst die SQL-Dateien (siehe „Datenbank“), dann mergen.**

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
- ~~Grundriss mit freien Formen und Zeichen-Modus~~: jetzt enthalten, siehe „Grundriss“ unten.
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

### Grundriss (Merge von `lokal/grundriss`, `b2e6879`, `c78682d`, `7cc1415`)

Umgesetzt nach dem Konzept https://claude.ai/artifact/EXJXsqq6N2CKGUKrMvtUw5. Worktree `C:\Users\tiny-lab\skeison-dev\wt-grundriss`, aufgesetzt auf `lokal/haushalt-rhythmus` (`aa7ecbb`).

- **Freie Raumformen im Raster** (`hh_rooms.cells`):
  - Räume bestehen aus vollen, halben und diagonalen Feldern.
  - Werkzeuge: Verschieben, Feld, Halb, Diagonal, Radieren.
  - Ein Raum bleibt zusammenhängend. Zerteilt Radieren ihn, kommt die Frage „In zwei Räume teilen?“.
  - Der Name steht im größten Stück des Raums.
- **Zusammenführen gleichnamiger Räume:**
  - Gleich heißt: Groß- und Kleinschreibung zählt nicht. „Kinderzimmer 2“ gilt als anderer Name.
  - Liegen zwei gleichnamige Räume aneinander, kommt eine Rückfrage mit Vorschau: „Zusammenführen“ oder „Getrennt lassen“. Nach „Getrennt lassen“ fragt der Editor für dieses Paar nicht wieder.
  - Nach dem Zusammenführen gibt es ein paar Sekunden lang „Rückgängig“.
  - Der größere Raum bleibt bestehen. `hh_plan_save` nimmt `merged` an und zieht Aufgaben, Maschinen und Raum-Häkchen (`hh_task_rooms`) auf ihn um.
- **Etagen zeichnen wie in draw.io** (`hh_floors.mode = 'zeichnen'`, `hh_floors.drawing`):
  - Werkzeuge: Wände (rasten an halben Feldern und an Wandenden ein), Türen, Fenster, gestrichelte Bereichsgrenzen, Löschen.
  - Geschlossene Flächen werden erkannt. Jede bekommt eine oder mehrere Nutzungen, z. B. eine offene Wohn-/Ess-/Küche. Jede Nutzung ist ein eigener Raum mit `hh_rooms.area`.
  - Beim Anlegen einer Etage wählt man Raster oder Zeichnen.
  - Eine Raster-Etage lässt sich in eine Zeichnung umwandeln. Vorher kommt der Hinweis, dass das nicht rückgängig zu machen ist.
  - Handy: größere Griffe, Zoomen mit zwei Fingern.
- **Ansichten:** Plan, „Raum antippen“ und Abhaken je Raum zeigen freie Formen und Zeichen-Etagen.
- **Popups:** Den Fix für das Markieren über den Popup-Rand und den Wintergarten gab es schon mit `d741174` (Haushalt-Rhythmus), deshalb hier kein zweiter Fix. Neu behoben: Tippte man schnell zweimal, schloss sich die kleine Rückfrage über dem Editor von selbst.
- **Abwärtskompatibel:**
  - Alte Pläne bleiben Rechtecke (`cells` ist null) und funktionieren unverändert.
  - Schickt ein alter Client einen Plan ohne `cells`, bleiben die gespeicherten Formen erhalten.
  - Zwei alte Rechtecke dürfen sich weiterhin überlappen.
  - Die Android-App lädt die Seite und braucht kein APK-Update. Das Widget nutzt keine Geometrie.
- **Beim Merge:** Nur in der SQL-Reihenfolge in der README gab es einen Konflikt. Beide Seiten sind erhalten.

### Skeison-Konto überall (Merge von `lokal/konto-leiste`, `f7c032d`, Merge `0bfa728`)

- **Profil-Symbol oben rechts:**
  - Seiten: Hauptseite, Hub, Gruppen, 3D-Druck, Cobblemon, Handbuch, Impressum, Datenschutz.
  - Abgemeldet steht dort „Anmelden“. Das Anmelde-Fenster öffnet sich direkt auf der Seite.
  - Angemeldet steht dort der Avatar. Er öffnet das Fenster „Dein Skeison-Konto“: Bereiche, Profil bearbeiten, Meine Apps, Feedback, Hell/Dunkel, Abmelden.
  - Gaming-Menü, Wunschliste-Link „Profil“ und die Konto-Fenster von Haushalt und Games führen in dasselbe Fenster. Abmelden dort meldet auch die Android-App ab.
  - Zwischen 761 und 1180 px klappt die Navigation ins Menü. Kein Querscrollen mehr.
- **App-Leiste am Handy:**
  - Nur auf Wunschliste, Haushalt und Games, nur auf Android/iPhone, nicht in den Apps und nicht als Web-App.
  - Weggeklickt bleibt sie 14 Tage aus.
  - „Meine Apps“ bietet alle drei APKs (`app-latest`, `haushalt-latest`, `games-latest`), auf dem iPhone die Anleitung „Zum Home-Bildschirm“.
- **Early Access und Feedback:**
  - Pill „Early Access“ neben dem Logo auf allen Seiten, mit kurzer Erklärung und Feedback-Fenster.
  - Gesendet wird über `wl_send_feedback` (live), `page` = Bereich + Pfad. Nur für Angemeldete.
- **Neue Dateien:** `site/shared/konto.js`, `konto.css`, `feedback.js`.
- **Kleine Eingriffe:**
  - `gaming/index.html`: Menü-Eintrag
  - `haushalt/haushalt.js`: meDialog
  - `games/games.js`: accountDialog
  - `games/sw.js`: Cache `sk-games-3` mit den neuen Dateien
- **Keine SQL nötig, kein APK-Update nötig.**
- **Beim Merge:** keine Konflikte.
- **Getestet nach dem Merge:**
  - Playwright gegen die lokale DB (Port 5597, Konto ben@skeison.test), 133/133 auf 12 Seiten, Computer 1280 und Handy 390 mit Android-UA, ohne Skriptfehler.
  - Die einzige Konsolenmeldung ist ein 401 auf der Hauptseite. Er kommt von `serve.mjs`, das auch den Kurs-Schlüssel ersetzt, nicht von der Konto-Leiste.
  - Screenshots: `C:\Users\tiny-lab\skeison-dev\.screens\konto-leiste\abend-merge\`.
- **Nachtrag Handy-Kopf (`93c0f4c`, Merge `9c9534e`):** Am Handy schoben Pill und Konto-Knopf den Menü-Knopf aus dem Bild (20 px Querscrollen bei 390 px; der erste Test hatte mit `isMobile` gemessen, dort wächst der Viewport mit). Jetzt: Pill bis 460 px nur „EA“, „Anmelden“ bis 560 px nur als Symbol, Logo schrumpft, Menü-Knopf nie verdrängt. Datenschutz-Überschrift trennt statt 444 px breit. Prüfung 12 Seiten × 320/360/390/414/760 px, ab- und angemeldet.
- **Nachtrag Cobblemon (`c74e5ff`, Merge `42878ec`):** Cobblemon und das Handbuch scrollten bei 320 px 6–9 px seitlich (Karten mit Mindestbreite 310 px, lange Mod-Namen im Handbuch). Jetzt `minmax(min(100%, 310px), 1fr)` und umbrechende Überschriften, kein globales `overflow: hidden`. Breiten-Prüfung danach 120/120 (12 Seiten × 320/360/390/414/760 px, ab- und angemeldet), Funktionstest 133/133.

### Gaming-Profil: Personen im Bearbeiten-Design (Merge von `lokal/gaming-personen-design`, `597a40d`)

- Das Fenster „Personen“ im Gaming-Profil hat jetzt denselben Aufbau wie „Bearbeiten“: Kopf mit „Gaming-Profil / Personen“ und „✕ Schließen“, links die Bereiche Freunde, Bekannte und Anfragen (01–03, mit Zählern; am Handy als wischbare Knöpfe), rechts Karten für die Liste und „Freund per Code hinzufügen“, Knöpfe wie bei Bearbeiten.
- Nur das Aussehen hat sich geändert. Aktionen, Rückfragen und Datenbankaufrufe sind gleich geblieben.
- Die Wunschliste nutzt denselben Baustein und behält ihr bisheriges Aussehen (Option `look: 'ged'` setzt nur das Gaming-Profil).
- 3 Dateien: `site/shared/meine-leute.js`, `site/gaming/profile.js`, `site/gaming/editor.css`. Keine SQL nötig, kein APK-Update.
- Screenshots vorher und nachher: `C:\Users\tiny-lab\skeison-dev\wt-gaming-personen-design\_screens\`.
- **Beim Merge:** keine Konflikte.

### Hauptseite breit (Merge von `lokal/hauptseite-breit`, `17f8163`, `8c3df6f`, `03fe6ad`, Merges `b78733a` und `9e40521`)

- **Neue Reihenfolge:** Wunschliste | Kalender nebeneinander, darunter Gaming (Profil und Hub | Skeison Games, dann Minecraft-Server), darunter 3D-Druck | Haushaltsmanager nebeneinander, ganz unten Projekte. Die große Hausmesse-Kachel ist weg, die kleine Raumbuchungs-Kachel unter Projekte bleibt. Ihr Knopf „Zur Hausmesse ↗“ führt jetzt zur Stand-23-Seite.
- **Breite:**
  - Neue Datei `site/home-grid.css` mit CSS Grid und Container-Queries (`container-type: inline-size` je Kachel und für `main`). Media-Queries gibt es nur als Rückfall in `@supports not`.
  - `.wrap` ist bis 2480px breit.
  - Je breiter eine Kachel, desto mehr zeigt sie (`.hg-mehr`):
    - Beispielwoche und „Als Nächstes“ im Kalender
    - Eckdaten beim 3D-Druck
    - 2 weitere Demo-Wünsche und eine Schritte-Leiste in der Wunschliste
    - 3 Haushaltsbilder in einer Reihe
  - Ab 1700px stehen Profil/Hub, Games und Minecraft in drei Spalten, die Projekte in 4 Spalten.
  - Am Handy ist alles einspaltig.
- **Skeison Games:**
  - Eigene Kachel mit Funktionen-Liste und Beispiel-Podium (je nach Breite).
  - Der Knopf „App laden“ (`games-latest/SK-Games.apk`) erscheint nur am Handy (bis 760px, Touch, wie die App-Leiste der Konto-Leiste). Auf dem iPhone blendet `main.js` ihn aus.
  - Neu: „Games“ in der Navigation (ohne Konto-Knopf zwischen 761 und 1180px ausgeblendet, im Konto-Menü sichtbar) und „Skeison Games“ in der Fußzeile.
- **Kalender-Vorschau:** `#kalVorschau` steht schon in der Kalender-Kachel. Beim späteren Merge von `lokal/kalender-vorschau` kommt nur `home-kalender.js` dazu. Falls git in `index.html` einen Konflikt meldet: `-X diff-algorithm=patience` mergt sauber.
- **Umfang:** `main.js` läuft auch ohne `#hausmesse`. Keine SQL nötig, kein APK-Update.
- **Beim Merge:** keine Konflikte (Konto-Leiste war schon drin, beide Skripte hinter `main.js` bleiben).
- **Getestet:**
  - `hosting/test/rauchtest.mjs`: 6/6 Seiten ok.
  - Hauptseite bei 390, 820, 1440 und 2560px ohne Skriptfehler, App-Knopf und Games-Link wie oben geprüft.
  - Bei 820, 1440 und 2560px scrollt die Seite nicht waagerecht.
  - **Bei 390px scrollt sie 20px waagerecht.** Das liegt am Kopf der Konto-Leiste (Early-Access-Pill und Profil-Symbol schieben den Menü-Knopf auf 410px). Es tritt genauso vor diesem Merge auf (`afb5561`). Auf `lokal/hauptseite-breit` allein scrollt nichts waagerecht.
  - Screenshots: `C:\Users\tiny-lab\skeison-dev\.screens\abend-update-2026-12-08-2\hauptseite-breit-*.png`, Vorher/Nachher aus dem Branch: `C:\Users\tiny-lab\skeison-dev\.screens\hauptseite-breit\`.

### Hotfix Profilbild (Merge von `lokal/hotfix-profilbild`, `fa4ab47`, Merge `ca4f795`)

Eric meldete: Wer im Gaming-Profil unter „Skeison Account“ ein Profilbild wählen will und den Dateidialog ohne Auswahl abbricht, dem hängt der Bildschirm. Außerdem ließen sich keine Bilder hochladen. Das waren zwei Fehler:

1. **Abbrechen sperrte die Seite** (`site/gaming/editor.js`):
   - Chrome, Edge und Android-Chrome feuern beim Abbrechen des Dateidialogs ein `cancel`-Ereignis am `<input type=file>`. Es blubbert bis zum Editor-Dialog hoch.
   - Der Editor hielt es für Escape, leerte sich (`finish()`) und blieb dabei offen. Ein leerer modaler Dialog sperrte die ganze Seite.
   - Jetzt reagiert der Editor nur auf `cancel` am Dialog selbst. Das Profilbild-Feld fängt `cancel` zusätzlich selbst ab.
   - Dieselbe Falle beim Skin-Upload (Minecraft) ist auch behoben. Cobblemon hat denselben Schutz bekommen, auch wenn es dort heute kein Datei-Feld gibt.
2. **Speichern scheiterte nach dem Hochladen** (`site/gaming/editor-extra.js`):
   - Die Datei kam im Bucket `avatars` an. Das anschließende `PATCH wl_profiles` las aber per `return=representation` alle Spalten, auch die verborgene Spalte `code` (`wunschliste_hide_codes.sql`).
   - Ergebnis: „permission denied for table wl_profiles“ (403), angezeigt als „Das hat nicht geklappt (…)“. Lokal nachgestellt, live sehr wahrscheinlich gleich (Live-Login habe ich nicht getestet).
   - Das betraf auch Name, Emoji und Farbe im selben Bereich.
   - Jetzt geht der PATCH mit `&select=id`. Dazu kommen Zeitlimits (kein ewiges „Wird hochgeladen …“), verständliche Meldungen (Bucket fehlt, 413, 415, 401, RLS), ein HEIC-Hinweis und Schutz vor doppeltem Hochladen.
- **Umfang:** keine SQL nötig. Bucket `avatars` und die Policies aus `gaming_profilbild.sql` sind live vorhanden (öffentliche Abfrage antwortet „Object not found“, nicht „Bucket not found“). **Kein APK-Update:** Wunschliste- und Games-App öffnen `/gaming/` im Browser, `onShowFileChooser` ist in beiden Apps korrekt (Abbrechen gibt `null` zurück). Die Haushalt-App hat keinen Dateiwähler, ihre Seiten haben aber auch kein Datei-Feld.
- **Beim Merge:** ein Konflikt in `site/cobblemon/app.js` (Popup-Fix aus dem Rhythmus-Branch). Ich habe beides behalten.
- **Getestet:** `hosting/dev/lokal-db/profilbild-lokal.mjs` gegen die lokale DB (Konto ben@skeison.test) am Computer 1280 und am Handy 390, 30/30 im Branch und 30/30 nach dem Merge (Port 5632). Geprüft werden Abbrechen (`cancel` + leeres `change`, echter Dateidialog ohne Datei), Skin-Abbrechen, falscher Typ, kaputtes Bild, echter Upload mit Vorschau, Entfernen, Account-Formular, Escape und Skriptfehler. Vorher (`3b3b5d5`): Der Editor ist nach dem Abbrechen leer und offen. `rauchtest.mjs` 6/6. Screenshots: `C:\Users\tiny-lab\skeison-dev\.screens\hotfix-profilbild\` (vorher: `vorher\`, nach dem Merge: `abend-update\`).
- **Kann einzeln live:** Der Hotfix hängt an nichts aus diesem Update. Falls er vorab live soll, `lokal/hotfix-profilbild` (Basis `main` 3b3b5d5) allein pushen.

### Wohnzimmer-Ansicht / Haushalt-Dashboard (Merge von `lokal/haushalt-dashboard`, `fe5aaeb`, `4156dc5`, Merge `79b5e8c`)

- Neue Seite `site/haushalt/ansicht/`: Ein Tablet zeigt im Querformat ohne Bedienelemente, was heute offen und zuletzt erledigt ist, die Woche, laufende Maschinen und die Punkte. Sie lädt die Daten alle 5 Minuten neu, hält das Display wach und dimmt nachts. Mit `?demo=1` gibt es Beispieldaten.
- Koppeln im Haushalt unter dem Popup „Ansichten“ (Link + QR-Code, nur lesen, ohne Anmeldung). Gespeichert wird nur der Hash des Geräte-Schlüssels. Ein nie geöffneter Link verfällt nach 24 Stunden, jedes Mitglied kann Geräte entkoppeln.
- Datenbank `supabase/haushalt_dashboard.sql` (Rückweg `haushalt_dashboard_rueckweg.sql`), additiv, braucht `haushalt_rhythmus.sql`.
- Beim Merge: Konflikte in README und `site/haushalt/index.html` (Script `grundriss.js` und `qrcode.js`): beides behalten.

### Kalender-Vorschau auf der Hauptseite und Wochenansicht (Merge von `lokal/kalender-vorschau`, `e416df5`, `c8ee2b2`, `50e6be3`, Merge `603fa66`)

- Gruppen-Kalender: neue Ansicht „Woche“ (Mo–So; ab 680 px Breite 7 Spalten, schmaler untereinander), dazu die Schnittstelle `opts.quellen` für weitere Terminquellen.
- Hauptseite: Wer angemeldet ist, sieht statt des Teasers „Deine Woche“ (`site/home-kalender.js`). Liste, Woche oder Monat merkt sich das Konto (`supabase/kalender_vorschau.sql`: `grp_profile.home_view`, `grp_home_view`, `grp_set_home_view`). Ohne die SQL-Datei bleibt die Wahl nur im Browser.
- Beim Merge: Konflikte in `site/shared/kalender.js` (Haushalts-Aufgaben, belegt/eigene Termine aus dem Fundament und die neuen Quellen stehen nebeneinander), README, `site/games/sw.js` (Cache um `kalender-woche.css` ergänzt) und `site/index.html` (`home-kalender.js` plus Konto-Leiste).
- In der breiten Hauptseite ist die Kalender-Kachel am PC (1280 px) schmaler als 680 px, deshalb stehen die Tage dort untereinander. Der Vorschau-Test erwartete noch 7 Spalten. Das ist gewollt und kein Fehler.

### Kalender-Kategorien: wiederholte Termine, Zusage-Popup (Merge von `lokal/kalender-kategorien`, `f2e58b2`, `a1ce077`, Merge `4f44b93`)

- Termine wiederholen sich nie, wöchentlich, monatlich oder jährlich (`grp_events.repeat`). Geburtstag ist ganztägig und jährlich vorausgewählt. Wiederholte Termine tragen ein 🔁, eine Zusage gilt für die ganze Serie.
- Wunschliste: Ein Popup fragt beim Öffnen nach offenen Zusagen zu Feiern, Draußen oder Sonstiges (`grp_open_rsvps`).
- Datenbank `supabase/gruppen_kalender_kategorien.sql` (Rückweg `_rueckweg.sql`). Sie muss **nach** `kalender_fundament.sql` laufen, weil sie dessen `grp_event_detail` ersetzt.
- Beim Merge: nur die README-Reihenfolge in Konflikt.

## Datenbank

Reihenfolge: nach `haushalt.sql` und `gruppen_kalender.sql` (beide live) folgt

1. `supabase/haushalt_rhythmus.sql`
2. `supabase/haushalt_grundriss.sql`
   - Braucht `haushalt_rhythmus.sql`. Rückweg: `supabase/haushalt_grundriss_rueckweg.sql`.
   - Neue Spalten mit Prüfungen: `hh_rooms.cells`, `hh_rooms.area`, `hh_floors.mode` (Standard `raster`), `hh_floors.drawing`.
   - Neue Prüf-Funktionen in `private`, ein neues `hh_plan_save` (mit `merged`) und `hh_state` mit den neuen Feldern.
   - Die Datei löscht nichts.
3. `supabase/haushalt_dashboard.sql`: braucht `haushalt_rhythmus.sql`, additiv, mehrfach ausführbar.
4. optional `supabase/wunschliste_steam_einmalig.sql` (zuerst die Prüfabfrage oben in der Datei)
5. `supabase/kalender_fundament.sql`. Eric spielt sie selbst ein. Sie braucht `gruppen_kalender.sql`, `supabase_vault` und `pg_cron` und ist idempotent. SHA-256 (LF, ohne BOM): `526a67a5ca302208aeee299175752124a66476a3f85404ef7824561b8c0e7bac`, 689 Zeilen.
6. `supabase/gruppen_kalender_kategorien.sql`: **nach** `kalender_fundament.sql`, mehrfach ausführbar.
7. `supabase/kalender_vorschau.sql`: braucht nur `gruppen_kalender.sql`, mehrfach ausführbar.

Die Datei ist idempotent und ergänzt nur: neue Spalten mit Standardwerten, die Tabelle `hh_task_slots` und Funktionen, die per `create or replace` ersetzt werden.
Rückweg: `supabase/haushalt_rhythmus_rueckweg.sql`. Er stellt die alten Funktionen aus `haushalt.sql` wieder her und entfernt alles Neue.

**Wichtig:** Zuerst das SQL einspielen, dann die Seite deployen. Die neue `haushalt.js` ruft `hh_task_save` mit den neuen Parametern auf und nutzt `hh_machine_tasks` und `hh_calendar_*`. Der Kalender kommt ohne das SQL aus, weil seine Aufrufe abgefangen werden. Im Haushalt dagegen würde ohne das SQL das Speichern von Aufgaben scheitern.

## Livegehen

1. `supabase/haushalt_rhythmus.sql` im SQL-Editor ausführen, danach `supabase/haushalt_grundriss.sql` (Eric sieht die Datei vorher an). Die neue Seite braucht beide, sonst scheitert „Plan speichern“.
2. `supabase/haushalt_dashboard.sql`, dann `supabase/kalender_fundament.sql`, dann `supabase/gruppen_kalender_kategorien.sql` und `supabase/kalender_vorschau.sql` im SQL-Editor ausführen. Danach den Advisor prüfen: Neu sein darf nichts außer den bekannten `grp_*`- und `hh_calendar_*`-Hinweisen.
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
- **Grundriss** (Seite aus diesem Worktree auf Port 5628, nach dem Merge):
  - `haushalt-grundriss-tests.sql` 47/47 bestanden, `haushalt-rhythmus-tests.sql` ebenfalls. Den Rückweg habe ich in einer Transaktion geprüft, die danach zurückgerollt wurde.
  - `haushalt-grundriss-lokal.mjs` 45/45 am Computer und am Handy. Geprüft sind:
    - Formen, Teilen, Zusammenführen samt Aufgaben, Maschine und Raum-Häkchen
    - Zeichnen mit Wänden, Grenze, Tür und Fenstern
    - offene Wohn-/Esszimmer-Fläche mit zwei Nutzungen
    - Ecke ziehen, Zoom, Umwandeln ohne Speichern
  - Der Test legt einen eigenen Haushalt „Grundriss-Test“ an und löscht ihn danach wieder.
  - Android-Emulator (Chrome 113 über `adb reverse`): Die Zeichen-Etage läuft in Ansicht und Editor, ohne Skriptfehler.
  - Die lokale Datenbank hat `haushalt_grundriss.sql` eingespielt. Sicherung von vorher: `C:\Users\tiny-lab\skeison-dev\lokal-db-sicherung-2026-12-08\vor-haushalt-grundriss.dump`.

Screenshots:
- `C:\Users\tiny-lab\skeison-dev\testlab\screens-grundriss\`: Grundriss `01` bis `21` (`20` und `21` aus dem Android-Emulator), der Lauf nach dem Merge liegt in `abend-merge\`
- `C:\Users\tiny-lab\skeison-dev\.screens\abend-update-2026-12-08-2\`: Lauf nach dem Merge, Computer `desktop-01` bis `desktop-09`, Handy `handy-01` bis `handy-05`
- `C:\Users\tiny-lab\skeison-dev\.screens\haushalt-rhythmus\`: Lauf im Branch
- `C:\Users\tiny-lab\skeison-dev\.screens\abend-update-2026-12-08-2\pr-09-12\`: Gesamtlauf vom 09.12. (Unterordner je Test)

### Gesamtlauf 09.12. nach den Merges von Dashboard, Kalender-Vorschau und Kalender-Kategorien

Lokale DB: `haushalt_dashboard.sql` neu eingespielt (Sicherung davor `lokal-db-sicherung-2026-12-08\vor-haushalt-dashboard-2026-12-09.dump`), `kalender_vorschau.sql` und `gruppen_kalender_kategorien.sql` waren schon eingespielt.

- **SQL:** `haushalt-dashboard-tests`, `haushalt-rhythmus-tests`, `haushalt-grundriss-tests`, `gruppen-kalender-tests`, `gruppen-kalender-kategorien-tests`, `spiele-kalender-tests`: alle bestanden.
- **Browser (Edge):**
  - `kalender-kategorien-lokal.mjs`: alles ok
  - `gruppen-kalender-lokal.mjs`: alles ok
  - `kalender-fundament-ui-lokal.mjs`: 19/19
  - `kalender-design-lokal.mjs`: 913 Prüfungen ok
  - `haushalt-grundriss-lokal.mjs`: alles ok
  - `profilbild-lokal.mjs`: 30/30
  - `rauchtest.mjs`: 6/6
  - Wohnzimmer-Ansicht (Prüfskript aus dem Dashboard-Branch, gegen diesen Stand): 35/35
- `kalender-vorschau-lokal.mjs`: alles ok bis auf „PC: 7 Spalten nebeneinander“. Das kommt von der breiten Hauptseite: Die Kalender-Kachel ist bei 1280 px schmaler als 680 px, deshalb stehen die Tage untereinander, wie vorgesehen. Die Kalenderseite selbst zeigt 7 Spalten.
- **Konsole:** Hauptseite, Wunschliste, Kalender, Haushalt, Wohnzimmer-Ansicht, Hub, Games und Gaming angemeldet bei 1440 und 390 px: keine Skriptfehler. Die Wohnzimmer-Ansicht scrollt bei 390 px quer. Sie ist für Tablets im Querformat gebaut.
