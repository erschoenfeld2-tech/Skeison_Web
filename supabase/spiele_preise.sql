-- Skeison Games, Richtwerte (Entscheidung Eric 08.12.2026): Preise schreibt nur noch der Server, und sie werden monatlich
-- neu geprueft. Baut auf spiele_sammlung.sql auf (danach einspielen). Braucht pg_cron und pg_net (wie wunschliste_deals.sql)
-- und die Edge Function sc-prices.
--
-- Vorher durfte jeder angemeldete Nutzer den Tageswert in sc_prices eintragen, also auch beliebige Werte (Richtwerte
-- verfaelschen). Jetzt:
--   - sc_prices ist fuer Nutzer nur lesbar; schreiben darf nur service_role (Edge Function sc-prices).
--   - sc-prices holt Preise auf Anfrage (neue Karte ohne Richtwert oder Richtwert aelter als ein Monat, nur eigene Karten)
--     und einmal im Monat fuer alle Karten in Sammlungen (pg_cron, in Portionen).
--   - Einen eigenen Preis kann jeder fuer seine Karten in sc_cards.manual_price eintragen (alle Kartenarten); der gilt nur
--     fuer die eigene Sammlung und aendert den gemeinsamen Richtwert nicht.
-- Abwaertskompatibel: die alte Seite liest weiter; ihr Eintragen scheitert still (war schon in try/catch).

drop policy if exists "Preise: Tageswert eintragen" on public.sc_prices;
drop policy if exists "Preise: Tageswert erneuern" on public.sc_prices;
revoke insert, update, delete on public.sc_prices from authenticated, anon;
comment on column public.sc_prices.fetched_on is 'Stand des Richtwerts (Tag des Abrufs durch sc-prices)';
comment on column public.sc_cards.manual_price is 'Eigener Preis des Besitzers (alle Kartenarten), ueberschreibt den Richtwert nur in der eigenen Sammlung';

-- Karten, deren Richtwert fehlt oder aelter als ein Monat ist (je Quelle, Karte und Variante einmal).
-- p_owner: nur Karten dieses Nutzers (Abruf auf Anfrage), null = alle Sammlungen (Monatslauf).
create or replace function public.sc_price_queue(p_limit integer, p_owner uuid default null)
returns table (source text, ref text, variant text, lang text)
language sql stable security definer set search_path = '' as $$
  select k.source, k.ref, k.variant, min(k.lang)
  from public.sc_cards k
  left join public.sc_prices p on p.source = k.source and p.ref = k.ref and p.variant = k.variant
  where k.source in ('tcgdex', 'scryfall', 'ygoprodeck') and (p_owner is null or k.owner = p_owner)
    and (p.fetched_on is null or p.fetched_on <= current_date - interval '1 month')
  group by k.source, k.ref, k.variant, p.fetched_on
  order by p.fetched_on nulls first, k.source, k.ref
  limit greatest(0, least(p_limit, 500));
$$;

-- Ergebnisse ablegen: [{source, ref, variant, eur}], Stand = heute. eur null = Quelle kennt keinen Preis (auch das zaehlt
-- als geprueft, damit die Karte nicht jeden Tag neu angefragt wird).
create or replace function public.sc_price_store(p_rows jsonb) returns integer
language sql security definer set search_path = '' as $$
  with r as (
    insert into public.sc_prices (source, ref, variant, eur, fetched_on)
    select x.source, x.ref, x.variant, round(x.eur, 2), current_date
    from jsonb_to_recordset(p_rows) as x(source text, ref text, variant text, eur numeric)
    where x.source in ('tcgdex', 'scryfall', 'ygoprodeck') and x.ref is not null and x.variant is not null
      and (x.eur is null or x.eur between 0 and 100000)
    on conflict (source, ref, variant) do update set eur = excluded.eur, fetched_on = excluded.fetched_on
    returning 1)
  select count(*)::int from r;
$$;
revoke all on function public.sc_price_queue(integer, uuid) from public, anon, authenticated;
revoke all on function public.sc_price_store(jsonb) from public, anon, authenticated;
grant execute on function public.sc_price_queue(integer, uuid) to service_role;
grant execute on function public.sc_price_store(jsonb) to service_role;

-- Monatslauf: Geheimnis fuer den Aufruf aus pg_cron (wie price_check_secret)
insert into public.app_config values ('sc_price_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (key) do nothing;

-- Startet eine Portion (die Function arbeitet im Hintergrund weiter); nichts zu tun = kein Aufruf
create or replace function private.sc_price_run() returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://pumdupjmmvimlxqvuymg.supabase.co/functions/v1/sc-prices',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-webhook-secret', (select value from public.app_config where key = 'sc_price_secret')),
    body := '{"mode": "monat"}'::jsonb, timeout_milliseconds := 10000)
  where exists (select 1 from public.sc_price_queue(1));
$$;
revoke all on function private.sc_price_run() from public, anon, authenticated;

-- Zeitplan (UTC): am 1. bis 3. jedes Monats zwischen 3 und 5 Uhr deutscher Zeit alle 10 Minuten eine Portion
-- (je Portion bis 150 Karten, also bis ~5000 Karten im Monat; danach sind alle Richtwerte juenger als ein Monat und der Lauf ruht)
select cron.unschedule('sc-prices-monthly') where exists (select 1 from cron.job where jobname = 'sc-prices-monthly');
select cron.schedule('sc-prices-monthly', '*/10 2-3 1-3 * *', $$select private.sc_price_run()$$);
