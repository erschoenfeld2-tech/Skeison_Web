-- Rueckweg zu malochcraft_stats.sql: Die Seite liest danach wieder data/stats.json und data/ticker.json.
drop function if exists public.mc_stats_schreiben(text, text, jsonb, jsonb);
drop function if exists public.mc_stats_lesen(text);
drop table if exists public.mc_stats;
drop table if exists private.mc_stats_token;
