-- Rueckweg zu malochcraft_favoriten.sql: Favoriten liegen danach nur noch im Geraet (localStorage).
drop function if exists public.mc_favorit_setzen(text, text, boolean);
drop function if exists public.mc_favoriten_lesen(text);
drop table if exists public.mc_favoriten;
