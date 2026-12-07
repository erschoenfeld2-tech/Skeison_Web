# Haushalt-App (Android)

Zweite App im selben Gradle-Projekt (`:haushalt`, Paket `de.skeison.haushalt`). Sie zeigt die Webseite
`skeison.de/haushalt/` (immer aktuell, wie die Wunschliste-App) und ergänzt:

| Funktion | Wie |
| --- | --- |
| Homescreen-Widget „Haushalt heute“ | heute fällige Aufgaben des Favoriten-Haushalts mit Haken zum Abhaken (`TodayWidget`, `TodayWidgetService`); hinzufügen über *Konto › Erinnerungen und App › Widget auf den Startbildschirm* oder die Widget-Liste des Startbildschirms |
| Erinnerungen | morgens ab der eingestellten Uhrzeit (Standard 8:00), was heute dran ist; ab 19 Uhr, was noch offen ist (abschaltbar); je einmal am Tag, nie 21–7 Uhr (`SyncWorker`, alle 30 Minuten über WorkManager) |
| Maschine fertig | für jede selbst gestartete Maschine ein einmaliger Auftrag zum Endzeitpunkt (`MachineWorker`, beim Abgleich neu geplant, falls die Dauer geändert wurde); meldet „🧺 Waschmaschine ist fertig“, einmal je Durchgang, ohne Ruhezeit; abschaltbar unter *Erinnerungen und App* |
| Ohne Anmeldung im Hintergrund | Die Seite legt einmal je Konto einen Geräte-Schlüssel an (`hh_device_create`) und gibt ihn der App (`HaushaltNative.postMessage({t:'device'})`). Der Schlüssel darf nur die heutigen Aufgaben lesen und abhaken (`hh_widget`, `hh_widget_done`). Abmelden löscht ihn (`hh_device_forget`), „Trennen“ in den Einstellungen widerruft ihn |
| Teilen, Kopieren | Einladungen über das Teilen-Menü von Android |
| Zurück-Taste | schließt offene Fenster der Seite (Verlauf), sonst geht die App in den Hintergrund |
| Einladungslinks | `https://skeison.de/haushalt/?code=…` öffnet in der App |

Schnittstelle Seite → App (`window.HaushaltNative`, nur solange `/haushalt` geladen ist): `postMessage(json)` mit
`device`, `changed` (nach jedem Laden; App gleicht Widget ab), `share`, `copy`, `logout`, `widget`; dazu `hasDevice(user)`.

## Lokal testen (tiny-lab)

```powershell
# Seite mit lokaler Supabase auf Port 5580 ausliefern (Supabase-Adresse und Schluessel umgebogen), dann:
adb reverse tcp:5580 tcp:5580; adb reverse tcp:54321 tcp:54321
gradle -p android-app :haushalt:assembleDebug     # Debug laedt http://localhost:5580/haushalt/ (-PhhOrigin=… aendert das)
adb install -r android-app/haushalt/build/outputs/apk/debug/haushalt-debug.apk
```

Veröffentlichen ist noch **nicht** eingerichtet: Der Workflow `android-app.yml` baut die Haushalt-App zwar mit
(`assembleRelease`), lädt aber nur die Wunschliste hoch.
