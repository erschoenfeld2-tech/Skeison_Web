-- Rueckweg zu watchlist.sql: Tabelle entfernen. Alle gespeicherten Haekchen gehen dabei verloren (die Seite zeigt danach
-- angemeldet einen Ladefehler in der Watchlist; ohne Anmeldung bleibt localStorage unberuehrt).
drop table if exists public.watchlist_gesehen;
