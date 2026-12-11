@echo off
rem Startet den Rueckblick-Worker (siehe rb-worker.js). Nutzt das angemeldete Claude Code wie ki-bot.bat.
"C:\MinecraftHosting\panel\mcsmanager\daemon\node_app.exe" "%~dp0rb-worker.js"
