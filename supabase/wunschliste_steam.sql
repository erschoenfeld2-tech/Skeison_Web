-- Steam-Wunschliste je Nutzer: die oeffentliche Steam-Wunschliste wird als Liste "Steam-Wunschliste" uebernommen
-- und alle 6 Stunden (pg_cron -> Edge Function wl-steam-sync) abgeglichen. Kein Steam-Schluessel noetig: Steam gibt
-- oeffentliche Wunschlisten (IWishlistService/GetWishlist) und Shop-Daten (IStoreBrowseService/GetItems) ohne Schluessel heraus.
-- Die Steam-ID kommt aus dem verknuepften Steam-Konto im Gaming-Profil (gp_accounts, Art steam).
-- Sichtbarkeit: nur privat oder Freunde (im Modell v2 nur Freunde, keine Bekannten); mehr laesst die Datenbank nicht zu.
-- Verschwindet ein Spiel von Steam (z. B. gekauft): ohne Reservierung wird es entfernt, mit Reservierung bleibt es als
-- "nicht mehr auf Steam" stehen. Eigene Notizen bleiben. Abwaertskompatibel: nur neue Spalten, Funktionen und ein Zeitplan.

alter table public.wl_lists add column source text check (source in ('steam'));
alter table public.wl_lists add column source_ref text check (char_length(source_ref) <= 40);   -- SteamID64 beim letzten Abgleich
alter table public.wl_lists add column sync_at timestamptz;          -- letzter Abgleich (auch fehlgeschlagen)
alter table public.wl_lists add column sync_forced_at timestamptz;   -- letzter Abgleich auf Knopfdruck (hoechstens alle 5 Minuten)
alter table public.wl_lists add column sync_error text check (char_length(sync_error) <= 40);
create unique index wl_lists_one_steam on public.wl_lists (owner) where source = 'steam';

alter table public.wl_items add column source_ref text check (char_length(source_ref) <= 40);   -- Steam-AppID
alter table public.wl_items add column source_gone boolean not null default false;              -- nicht mehr auf der Steam-Wunschliste
create unique index wl_items_source_ref on public.wl_items (list_id, source_ref) where source_ref is not null;

-- Steam-Listen hoechstens fuer Freunde (keine eigene Auswahl, keine Freigabe-Links ueber "custom")
create function private.wl_steam_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.source = 'steam' and new.visibility not in ('private', 'friends') then raise exception 'steam_friends_only'; end if;
  return new;
end $$;
create trigger wl_steam_guard before insert or update of visibility, source on public.wl_lists
  for each row execute function private.wl_steam_guard();

-- Steam-Wunschliste anlegen (oder die vorhandene zurueckgeben). Braucht ein verknuepftes Steam-Konto.
create function public.wl_steam_start() returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.gp_accounts where owner = me and kind = 'steam') then raise exception 'no_steam'; end if;
  select id into v from public.wl_lists where owner = me and source = 'steam';
  if v is null then
    insert into public.wl_lists (owner, title, description, emoji, theme, visibility, source)
      values (me, 'Steam-Wunschliste', 'Gleicht sich automatisch mit meiner Steam-Wunschliste ab.', '🎮', 'pixel', 'friends', 'steam')
      returning id into v;
  end if;
  return v;
end $$;

-- Abgleich beenden: wird zur normalen Liste (Eintraege bleiben)
create function public.wl_steam_stop(p_list uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.wl_lists set source = null, source_ref = null, sync_error = null
    where id = p_list and owner = auth.uid() and source = 'steam';
  if not found then raise exception 'no_access'; end if;
  update public.wl_items set source_ref = null, source_gone = false where list_id = p_list;
end $$;

-- Knopf "Jetzt abgleichen": nur Besitzer, hoechstens alle 5 Minuten. Danach ruft die Seite wl-steam-sync auf.
create function public.wl_steam_request(p_list uuid) returns text language plpgsql security definer set search_path = '' as $$
declare l public.wl_lists;
begin
  select * into l from public.wl_lists where id = p_list and owner = auth.uid() and source = 'steam';
  if not found then raise exception 'no_access'; end if;
  if l.sync_forced_at > now() - interval '5 minutes' then return 'wait'; end if;
  update public.wl_lists set sync_forced_at = now() where id = p_list;
  return 'ok';
end $$;

-- Warteschlange fuer wl-steam-sync (nur Service-Schluessel): faellige Listen oder genau eine (nach wl_steam_request)
create function public.wl_steam_queue(p_list uuid default null, p_limit integer default 40)
returns table (list_id uuid, owner uuid, handle text, steam_id text) language sql stable security definer set search_path = '' as $$
  select l.id, l.owner, a.handle, coalesce(c.data->>'steamId', l.source_ref)
  from public.wl_lists l
  join public.gp_accounts a on a.owner = l.owner and a.kind = 'steam'
  left join public.gp_cache c on c.owner = l.owner and c.kind = 'steam'
  where l.source = 'steam' and not l.archived
    and (case when p_list is not null then l.id = p_list
              else coalesce(l.sync_at, '-infinity') < now() - interval '5 hours 50 minutes' end)
  order by coalesce(l.sync_at, '-infinity') limit p_limit;
$$;

-- Ergebnis eines Abgleichs speichern (nur Service-Schluessel).
-- p_items: [{ appid, name, price (Euro oder null), prio (1..3), image (Titelbild von Steam, optional) }], in Steam-Reihenfolge. p_error: Grund, wenn nichts kam.
create function public.wl_steam_apply(p_list uuid, p_steam_id text, p_items jsonb, p_error text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare added int := 0; updated int := 0; removed int := 0; kept int := 0; l public.wl_lists;
begin
  select * into l from public.wl_lists where id = p_list and source = 'steam' for update;
  if not found then return jsonb_build_object('skipped', true); end if;
  if p_error is not null then
    update public.wl_lists set sync_at = now(), sync_error = left(p_error, 40) where id = p_list;
    return jsonb_build_object('error', p_error);
  end if;
  create temp table if not exists _steam (appid text primary key, name text, price numeric, prio smallint, pos int, image text) on commit drop;
  truncate _steam;
  insert into _steam
    select x->>'appid', left(btrim(coalesce(nullif(x->>'name', ''), 'Steam-Spiel ' || (x->>'appid'))), 120),
      case when x->>'price' ~ '^\d+(\.\d+)?$' then round((x->>'price')::numeric, 2) end,
      least(greatest(coalesce((x->>'prio')::int, 2), 1), 3), (ord - 1)::int,
      -- Titelbild nur von Steams Bildserver, sonst das uebliche header.jpg
      case when x->>'image' ~ '^https://shared\.cloudflare\.steamstatic\.com/store_item_assets/steam/apps/\d+/[\w/.-]+(\?t=\d+)?$' and char_length(x->>'image') <= 300
        then x->>'image' else 'https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/' || (x->>'appid') || '/header.jpg' end
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality t(x, ord)
    where x->>'appid' ~ '^\d{1,10}$'
    on conflict (appid) do nothing;
  -- vorhandene aktualisieren (Notiz, Menge, Erhalten bleiben)
  with u as (
    update public.wl_items i set title = s.name, url = 'https://store.steampowered.com/app/' || s.appid || '/',
      image_url = s.image,
      price = s.price, currency = 'EUR', priority = s.prio, source_gone = false
    from _steam s where i.list_id = p_list and i.source_ref = s.appid returning 1)
  select count(*) into updated from u;
  -- neue anlegen (in Steam-Reihenfolge)
  with n as (
    insert into public.wl_items (list_id, title, url, image_url, price, currency, priority, category, source_ref, created_at)
    select p_list, s.name, 'https://store.steampowered.com/app/' || s.appid || '/',
      s.image, s.price, 'EUR', s.prio, 'Spiele', s.appid,
      now() + make_interval(secs => s.pos)
    from _steam s where not exists (select 1 from public.wl_items i where i.list_id = p_list and i.source_ref = s.appid)
    returning 1)
  select count(*) into added from n;
  -- verschwunden: mit Reservierung stehen lassen (markiert), sonst entfernen
  with k as (
    update public.wl_items i set source_gone = true
    where i.list_id = p_list and i.source_ref is not null and not exists (select 1 from _steam s where s.appid = i.source_ref)
      and exists (select 1 from public.wl_reservations r where r.item_id = i.id) and not i.source_gone returning 1)
  select count(*) into kept from k;
  with d as (
    delete from public.wl_items i
    where i.list_id = p_list and i.source_ref is not null and not exists (select 1 from _steam s where s.appid = i.source_ref)
      and not exists (select 1 from public.wl_reservations r where r.item_id = i.id) returning 1)
  select count(*) into removed from d;
  update public.wl_lists set sync_at = now(), sync_error = null, source_ref = coalesce(nullif(p_steam_id, ''), source_ref) where id = p_list;
  return jsonb_build_object('added', added, 'updated', updated, 'removed', removed, 'kept', kept);
end $$;

revoke all on function public.wl_steam_start(), public.wl_steam_stop(uuid), public.wl_steam_request(uuid) from public, anon;
grant execute on function public.wl_steam_start(), public.wl_steam_stop(uuid), public.wl_steam_request(uuid) to authenticated;
revoke all on function public.wl_steam_queue(uuid, integer), public.wl_steam_apply(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.wl_steam_queue(uuid, integer), public.wl_steam_apply(uuid, text, jsonb, text) to service_role;

-- Geheimnis fuer den Aufruf aus pg_cron (wie price_check_secret)
insert into public.app_config values ('steam_sync_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (key) do nothing;

create function private.wl_steam_run() returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://pumdupjmmvimlxqvuymg.supabase.co/functions/v1/wl-steam-sync',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-webhook-secret', (select value from public.app_config where key = 'steam_sync_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 10000);
$$;
-- Stuendlich; je Liste greift der Abgleich hoechstens alle 6 Stunden (wl_steam_queue)
select cron.schedule('wl-steam-sync', '23 * * * *', $$select private.wl_steam_run() where exists (select 1 from public.wl_lists where source = 'steam')$$);
