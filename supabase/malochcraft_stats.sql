-- Malochcraft 4: Statistik fuer die Seite in der Datenbank statt als Datei. Der Collector auf tiny-lab
-- (tools/malocha/collector.mjs --hochladen) schreibt alle paar Minuten eine Zeile JSON, die Seite liest sie ohne Anmeldung.
-- Reihenfolge: unabhaengig von anderen Dateien (nach malochcraft_bearbeiten.sql empfohlen). Additiv, mehrfach ausfuehrbar.
-- Rueckweg: malochcraft_stats_rueckweg.sql.
--
-- Schreiben nur mit geheimem Token: In der Datenbank liegt nur dessen SHA-256 (private.mc_stats_token). Den Token selbst
-- kennt nur der Collector (Datei C:\Users\tiny-lab\.malochcraft\supabase.json, nie ins Repo). Token setzen (einmalig, im SQL-Editor):
--   insert into private.mc_stats_token (seite, hash) values ('malochcraft-4', encode(sha256(convert_to('<langer-zufaelliger-token>', 'UTF8')), 'hex'))
--     on conflict (seite) do update set hash = excluded.hash;
-- Lesen: mc_stats_lesen (anon). Enthaelt nur, was die Seite ohnehin zeigt (Namen, Spiel-Zahlen, Ticker ohne Chat).

create table if not exists public.mc_stats (
  seite text primary key check (seite ~ '^[a-z0-9-]{2,40}$'),
  daten jsonb not null check (jsonb_typeof(daten) = 'object'),
  ticker jsonb,
  stand timestamptz not null default now()
);
alter table public.mc_stats enable row level security;
revoke all on public.mc_stats from anon, authenticated;

create table if not exists private.mc_stats_token (
  seite text primary key,
  hash text not null check (hash ~ '^[0-9a-f]{64}$')
);
revoke all on private.mc_stats_token from public, anon, authenticated;

create or replace function public.mc_stats_lesen(p_seite text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('daten', s.daten, 'ticker', s.ticker, 'stand', s.stand) from public.mc_stats s where s.seite = p_seite;
$$;

create or replace function public.mc_stats_schreiben(p_seite text, p_token text, p_daten jsonb, p_ticker jsonb default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare h text;
begin
  select hash into h from private.mc_stats_token where seite = p_seite;
  if h is null or p_token is null or length(p_token) < 24 or encode(sha256(convert_to(p_token, 'UTF8')), 'hex') <> h then
    raise exception 'token_falsch' using errcode = '42501';
  end if;
  if p_daten is null or jsonb_typeof(p_daten) <> 'object' then raise exception 'ungueltig'; end if;
  if pg_column_size(p_daten) + coalesce(pg_column_size(p_ticker), 0) > 3000000 then raise exception 'zu_gross'; end if;
  insert into public.mc_stats (seite, daten, ticker, stand) values (p_seite, p_daten, p_ticker, now())
    on conflict (seite) do update set daten = excluded.daten, ticker = excluded.ticker, stand = excluded.stand;
  return now();
end $$;

revoke all on function public.mc_stats_lesen(text), public.mc_stats_schreiben(text, text, jsonb, jsonb) from public;
grant execute on function public.mc_stats_lesen(text) to anon, authenticated;
-- Der Collector hat kein Konto: Schreiben ist fuer anon freigegeben, geschuetzt durch den Token
grant execute on function public.mc_stats_schreiben(text, text, jsonb, jsonb) to anon;
