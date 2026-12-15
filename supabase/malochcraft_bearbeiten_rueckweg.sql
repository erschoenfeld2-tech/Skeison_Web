-- Rueckweg zu malochcraft_bearbeiten.sql: entfernt Funktionen und Tabellen (auch alle von den Admins gespeicherten Inhalte und den Verlauf).
-- Die Seite faellt danach auf data/brett.json und die festen Texte in index.html zurueck.
drop function if exists public.mc_bearbeiter_setzen(text, text, boolean);
drop function if exists public.mc_bearbeiter_liste(text);
drop function if exists public.mc_verlauf_inhalt(bigint);
drop function if exists public.mc_verlauf_liste(text);
drop function if exists public.mc_seite_speichern(text, jsonb, timestamptz);
drop function if exists public.mc_meine_rechte(text);
drop function if exists public.mc_seite_lesen(text);
drop function if exists private.mc_darf(text);
drop table if exists public.mc_bearbeiter;
drop table if exists public.mc_verlauf;
drop table if exists public.mc_seiten;
