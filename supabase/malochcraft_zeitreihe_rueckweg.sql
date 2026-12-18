-- Rueckweg zu malochcraft_zeitreihe.sql (Verlaufsdaten gehen verloren).
drop function if exists public.mc_zeitreihe_schreiben(text, text, timestamptz, jsonb);
drop function if exists public.mc_zeitreihe_lesen(text, text[]);
drop function if exists public.mc_karte_pfad(text);
drop table if exists public.mc_zeitreihe;
drop table if exists public.mc_karte;
