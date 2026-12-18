-- Preisueberwachung: Nachtlauf auch ausserhalb der Aktionstage, Preisverlauf, "nicht pruefbar".
-- Erst 1_wl_termine.sql. Abwaertskompatibel: wl_price_queue / wl_price_store behalten ihre Signatur, die alte
-- Edge Function laeuft weiter. price_checked_at ist ab jetzt der Zeitpunkt des letzten ERFOLGREICHEN Abrufs.
begin;

alter table public.wl_items add column price_state text check (price_state in ('nicht_pruefbar'));

-- Stand je Link (nur fuer den Server)
create table public.wl_price_links (
  url text primary key,
  last_try timestamptz not null default now(),
  fails integer not null default 0,
  pending numeric(10,2)                 -- Sprung ueber 50 Prozent, wartet auf die zweite Bestaetigung
);
alter table public.wl_price_links enable row level security;

-- Preisverlauf je Wunsch, nur bei Aenderung. Kein direkter Zugriff, gelesen wird ueber wl_price_history_list.
create table public.wl_price_history (
  item_id uuid not null references public.wl_items on delete cascade,
  price numeric(10,2) not null check (price >= 0),
  currency text not null,
  checked_at timestamptz not null default now(),
  primary key (item_id, checked_at)
);
alter table public.wl_price_history enable row level security;

create or replace function private.wl_items_price_reset() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.url is distinct from old.url then
    new.price_now := null; new.price_checked_at := null; new.price_state := null;
    delete from public.wl_price_history where item_id = old.id;
  end if;
  return new;
end $$;

-- Welche Links sind heute dran? Nie: archivierte Listen, erhaltene und voll reservierte Wuensche. Je Link hoechstens
-- ein Versuch am Tag. Taeglich: Aktionstag, Liste mit Datum in den naechsten 30 Tagen, offener Sprung, frischer
-- Fehlschlag. Sonst woechentlich, "nicht pruefbar" monatlich.
create or replace function public.wl_price_queue(p_limit integer default 40)
returns table (url text, currency text, price numeric) language sql stable security definer set search_path = '' as $$
  with d as (select (now() at time zone 'Europe/Berlin')::date as heute),
  taken as (
    select coalesce(i.link_id, i.id) k, sum(r.quantity)::int q
    from public.wl_reservations r join public.wl_items i on i.id = r.item_id group by 1
  ), u as (
    select i.url, min(i.currency) cur, min(i.price) price,
      bool_or(coalesce(l.event_date between d.heute and d.heute + 30, false)) soon
    from public.wl_items i join public.wl_lists l on l.id = i.list_id cross join d
    left join taken t on t.k = coalesce(i.link_id, i.id)
    where i.url is not null and i.price is not null and not i.received and not l.archived
      and (i.group_gift or coalesce(t.q, 0) < i.quantity)
    group by i.url
  )
  select u.url, u.cur, u.price from u cross join d left join public.wl_price_links p on p.url = u.url
  where p.url is null or (
    (p.last_try at time zone 'Europe/Berlin')::date < d.heute and case
      when p.fails >= 3 then (p.last_try at time zone 'Europe/Berlin')::date <= d.heute - 30
      when u.soon or p.fails > 0 or p.pending is not null or private.wl_sale_active(d.heute) then true
      else (p.last_try at time zone 'Europe/Berlin')::date <= d.heute - 7 end)
  order by p.last_try nulls first limit p_limit;
$$;

-- Ergebnisse speichern. Ohne Preis bleibt der alte Shop-Preis stehen; dreimal ohne Preis = "nicht pruefbar".
-- Weicht der Preis um mehr als 50 Prozent ab, gilt er erst, wenn der naechste Abruf ihn bestaetigt (5 Prozent).
create or replace function public.wl_price_store(p_rows jsonb) returns integer language plpgsql security definer set search_path = '' as $$
declare r record; ref numeric; pend numeric; f integer; n integer := 0; c integer;
begin
  for r in select x->>'url' url, round(nullif(x->>'price', '')::numeric, 2) price, x->>'currency' cur from jsonb_array_elements(p_rows) x loop
    insert into public.wl_price_links (url) values (r.url) on conflict (url) do update set last_try = now();
    -- Bezug: letzter Shop-Preis, sonst der eingetragene Preis (nur gleiche Waehrung)
    select coalesce(max(i.price_now), min(i.price)) into ref from public.wl_items i where i.url = r.url and i.currency = r.cur;
    if r.price is null or r.price <= 0 or ref is null then
      update public.wl_price_links set fails = fails + 1 where url = r.url returning fails into f;
      if f >= 3 then update public.wl_items set price_state = 'nicht_pruefbar' where url = r.url; end if;
      continue;
    end if;
    select pending into pend from public.wl_price_links where url = r.url;
    if ref > 0 and abs(r.price - ref) > ref * 0.5 and (pend is null or abs(r.price - pend) > pend * 0.05) then
      update public.wl_price_links set pending = r.price, fails = 0 where url = r.url;
      continue;
    end if;
    update public.wl_price_links set pending = null, fails = 0 where url = r.url;
    insert into public.wl_price_history (item_id, price, currency)
      select i.id, r.price, r.cur from public.wl_items i
      where i.url = r.url and i.currency = r.cur
        and r.price is distinct from (select h.price from public.wl_price_history h where h.item_id = i.id order by h.checked_at desc limit 1)
      on conflict do nothing;
    update public.wl_items set price_now = r.price, price_checked_at = now(), price_state = null where url = r.url and currency = r.cur;
    get diagnostics c = row_count;
    n := n + c;
  end loop;
  return n;
end $$;

-- Verlauf der letzten 90 Tage fuer eine Liste (plus der Wert, der zu Beginn galt). Nicht fuer den Besitzer:
-- reservierte Wuensche werden nicht geprueft, der Verlauf wuerde also die Ueberraschung verraten.
create function public.wl_price_history_list(p_list uuid)
returns table (item_id uuid, price numeric, checked_at timestamptz) language sql stable security definer set search_path = '' as $$
  select h.item_id, h.price, h.checked_at
  from public.wl_price_history h join public.wl_items i on i.id = h.item_id join public.wl_lists l on l.id = i.list_id
  where i.list_id = p_list and l.owner <> auth.uid() and private.wl_can_view(p_list, auth.uid()) and h.currency = i.currency
    and (h.checked_at >= now() - interval '90 days'
      or h.checked_at = (select max(o.checked_at) from public.wl_price_history o where o.item_id = h.item_id and o.checked_at < now() - interval '90 days'))
  order by h.item_id, h.checked_at;
$$;
revoke all on function public.wl_price_history_list(uuid) from public, anon;
grant execute on function public.wl_price_history_list(uuid) to authenticated;

-- Jede Nacht (3 bis 5 Uhr bzw. 2 bis 4 Uhr deutscher Zeit) alle 5 Minuten; die Warteschlange entscheidet, was dran ist
select cron.schedule('wl-price-check', '*/5 1-2 * * *', $$select private.wl_price_run()$$);
commit;
