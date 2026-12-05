# Umzug auf Hetzner (skeison.de, Webhosting S)

GitHub bleibt Code-Ablage und Baumaschine, ausgeliefert wird von Hetzner. GitHub Pages leitet nur noch auf skeison.de weiter (`tools/pages-redirect.js`).

## Reihenfolge (vor dem Merge nach `main`)
1. konsoleH: SSL Manager, Let's Encrypt für `skeison.de` und `www.skeison.de`.
2. konsoleH: FTP-Zugang nachsehen. Bei GitHub (Settings → Secrets and variables → Actions) anlegen:
   - Secrets `HETZNER_FTP_USER`, `HETZNER_FTP_PASSWORD`
   - Variable `HETZNER_FTP_HOST` = `www34.your-server.de`, optional `HETZNER_FTP_DIR` (Standard `public_html`)
3. konsoleH: Postfach oder Weiterleitung `impressum@skeison.de`, DKIM aktivieren.
4. Alle `AUSFUELLEN`-Stellen in `site/impressum/` und `site/datenschutz/` ersetzen. Vorher lädt der Workflow nichts hoch.
5. Supabase: Authentication → URL Configuration, Site URL `https://skeison.de`.
6. Supabase: `supabase/druck3d_warteschlange.sql` im SQL-Editor ausführen.
7. Merge nach `main`. Achtung: Das veröffentlicht auch eine neue Android-App, die nur noch skeison.de lädt.
8. Testen: Startseite, Anmeldung in der Wunschliste (einmal neu anmelden), Gaming, Cobblemon, 3D-Auftrag.

## Noch bei GitHub
Build und Zeitplan (Steam/Valorant alle 6 Stunden), Branch `data` (Minecraft-Statistiken), APK-Downloads, Projektliste, Supabase-Secrets.

## Nicht auf Webhosting S
Blender und der Python-Worker (`3d-server/`) bleiben auf einem eigenen Rechner.
