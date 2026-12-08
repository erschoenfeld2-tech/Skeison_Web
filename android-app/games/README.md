# Skeison Games (Android, „SK Games“)

Dritte App im selben Gradle-Projekt (`:games`, Paket `de.skeison.games`), nach dem Muster der Haushalt-App. Sie zeigt
die Webseite `skeison.de/games/` (immer aktuell, wie die Wunschliste-App). Voller Name: Skeison Games; auf dem
Startbildschirm kurz „SK Games“.

| Funktion | Wie |
| --- | --- |
| Offline am Tisch | macht die Seite selbst: jeder Tipp geht zuerst in `localStorage` und wird nachgesendet (`site/games/games.js`) |
| Bildschirm bleibt an | solange ein Treffen läuft (`GamesNative.postMessage({t:'awake', on})` → `FLAG_KEEP_SCREEN_ON`) |
| Zurück-Taste | schließt offene Fenster der Seite (Verlauf), sonst geht die App in den Hintergrund |
| Links | `https://skeison.de/games/…` öffnet in der App, alles andere im Browser |

Schnittstelle Seite → App (`window.GamesNative`, nur solange `/games` geladen ist): `postMessage(json)` mit `awake`, `logout`.

## Lokal testen (tiny-lab)

```powershell
# Seite mit lokaler Supabase auf Port 5581 ausliefern (testlab\serve.mjs biegt Supabase-Adresse und Schluessel um), dann:
adb reverse tcp:5581 tcp:5581; adb reverse tcp:54321 tcp:54321
gradle -p android-app :games:assembleDebug     # Debug laedt http://localhost:5581/games/ (-PsgOrigin=… aendert das)
adb install -r android-app/games/build/outputs/apk/debug/games-debug.apk
```

Veröffentlichen ist noch **nicht** eingerichtet (kein Eintrag im Workflow `android-app.yml`, keine Release-Seite).
