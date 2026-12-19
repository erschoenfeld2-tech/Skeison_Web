-- Jahreskalender der Wunschliste: wl_sale_days wird zu Terminen mit Vorlauf, Aktion und Nachlauf.
-- Abwaertskompatibel (nur neue Spalten, Tabellen, Funktionen). Die alte Seite liest nur Zeilen mit notify = true,
-- das bleibt den Angebots-Terminen vorbehalten. Einspiel-Reihenfolge: 1_wl_termine, dann 2_wl_preise.
begin;

alter table public.wl_sale_days
  add column end_day date,                                   -- letzter Aktionstag, leer = nur der Tag selbst
  add column lead_days integer not null default 0 check (lead_days between 0 and 90),
  add column tail_days integer not null default 0 check (tail_days between 0 and 30),
  add column kind text not null default 'angebote' check (kind in ('angebote', 'erinnerung')),
  add column offen boolean not null default false,           -- Datum steht noch nicht fest: nicht anzeigen
  add column quelle text,                                    -- 'steam' = wird automatisch nachgefuehrt
  add constraint wl_sale_days_ende check (end_day is null or end_day >= day);

update public.wl_sale_days set lead_days = 7, tail_days = 1 where day = '2026-11-27';

insert into public.wl_sale_days (day, title, emoji, notify, kind, lead_days, tail_days, offen) values
  ('2026-12-24', 'Weihnachten', '🎄', false, 'erinnerung', 28, 0, false),
  ('2027-02-14', 'Valentinstag', '💝', false, 'erinnerung', 14, 0, false),
  ('2027-03-28', 'Ostern', '🐣', false, 'erinnerung', 14, 1, false),
  ('2027-05-06', 'Vatertag', '🧔', false, 'erinnerung', 10, 0, false),
  ('2027-05-09', 'Muttertag', '💐', false, 'erinnerung', 14, 0, false),
  ('2027-07-13', 'Prime Day', '📦', false, 'angebote', 3, 1, true),
  ('2027-11-11', 'Singles Day', '🛒', true, 'angebote', 3, 0, false),
  ('2027-11-26', 'Black Friday', '🛍️', true, 'angebote', 7, 1, false),
  ('2027-11-29', 'Cyber Monday', '💻', true, 'angebote', 1, 1, false),
  ('2027-12-06', 'Nikolaus', '🎅', false, 'erinnerung', 10, 0, false),
  ('2027-12-24', 'Weihnachten', '🎄', false, 'erinnerung', 28, 0, false)
on conflict (day) do nothing;

-- Steam-Sales mit den von Steam veroeffentlichten Daten (partner.steamgames.com, Stand 18.12.2026). Der Herbst-Sale
-- 2027 hat noch kein Datum; wl-price-check traegt ihn nach, sobald Steam es nennt.
insert into public.wl_sale_days (day, end_day, title, emoji, notify, kind, lead_days, quelle) values
  ('2026-12-17', '2027-01-04', 'Steam Winter-Sale', '🎮', true, 'angebote', 3, 'steam'),
  ('2027-03-18', '2027-03-25', 'Steam Frühlings-Sale', '🎮', true, 'angebote', 3, 'steam'),
  ('2027-06-24', '2027-07-08', 'Steam Sommer-Sale', '🎮', true, 'angebote', 3, 'steam')
on conflict (day) do nothing;

-- Von wl-price-check gelesene Steam-Termine uebernehmen. Was ein Admin angelegt oder geaendert hat (quelle leer),
-- bleibt unangetastet; je Name und Jahr gibt es nur einen Termin.
create function public.wl_term_steam(p_rows jsonb) returns integer language plpgsql security definer set search_path = '' as $$
declare r record; alt record; n integer := 0; c integer;
begin
  for r in select x->>'title' title, (x->>'day')::date d, (x->>'end')::date e from jsonb_array_elements(p_rows) x loop
    continue when r.title is null or r.d is null or r.e is null or r.e < r.d or r.e - r.d > 31;
    select day, end_day, quelle into alt from public.wl_sale_days
      where title = r.title and extract(year from day) = extract(year from r.d) order by day limit 1;
    if found then
      continue when alt.quelle is distinct from 'steam' or (alt.day = r.d and alt.end_day = r.e);
      continue when r.d <> alt.day and exists (select 1 from public.wl_sale_days where day = r.d);
      update public.wl_sale_days set day = r.d, end_day = r.e where day = alt.day;
    else
      insert into public.wl_sale_days (day, end_day, title, emoji, notify, kind, lead_days, quelle)
      values (r.d, r.e, r.title, '🎮', true, 'angebote', 3, 'steam') on conflict (day) do nothing;
    end if;
    get diagnostics c = row_count;
    n := n + c;
  end loop;
  return n;
end $$;
revoke all on function public.wl_term_steam(jsonb) from public, anon, authenticated;
grant execute on function public.wl_term_steam(jsonb) to service_role;

-- Einstellungen je Kategorie (ohne Zeile ist alles an)
create table public.wl_prefs (
  user_id uuid primary key references public.wl_profiles on delete cascade,
  angebote boolean not null default true,
  erinnerungen boolean not null default true,
  geburtstage boolean not null default true
);
alter table public.wl_prefs enable row level security;
create policy "Einstellungen: nur eigene lesen" on public.wl_prefs for select to authenticated using (user_id = (select auth.uid()));
grant select on public.wl_prefs to authenticated;

create function public.wl_prefs_save(p_angebote boolean, p_erinnerungen boolean, p_geburtstage boolean)
returns void language sql security definer set search_path = '' as $$
  insert into public.wl_prefs (user_id, angebote, erinnerungen, geburtstage)
  values (auth.uid(), p_angebote, p_erinnerungen, p_geburtstage)
  on conflict (user_id) do update set angebote = excluded.angebote, erinnerungen = excluded.erinnerungen, geburtstage = excluded.geburtstage;
$$;

-- Termine pflegen (nur Admins). p_alt = bisheriges Datum beim Aendern, leer bei neuem Termin.
create function public.wl_term_save(p_alt date, p_day date, p_end date, p_title text, p_emoji text, p_kind text,
  p_lead integer, p_tail integer, p_offen boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.wl_is_admin() then raise exception 'not_admin'; end if;
  if p_day is null or btrim(coalesce(p_title, '')) = '' then raise exception 'bad_term'; end if;
  if exists (select 1 from public.wl_sale_days where day = p_day and day is distinct from p_alt) then raise exception 'term_exists'; end if;
  if p_alt is not null then delete from public.wl_sale_days where day = p_alt; end if;
  insert into public.wl_sale_days (day, end_day, title, emoji, notify, kind, lead_days, tail_days, offen)
  values (p_day, nullif(p_end, p_day), btrim(p_title), coalesce(nullif(btrim(p_emoji), ''), '🏷️'), p_kind = 'angebote' and not p_offen,
    p_kind, coalesce(p_lead, 0), coalesce(p_tail, 0), coalesce(p_offen, false));
end $$;
create function public.wl_term_delete(p_day date) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.wl_is_admin() then raise exception 'not_admin'; end if;
  delete from public.wl_sale_days where day = p_day;
end $$;

-- Laeuft an diesem Tag eine Aktion? (dann werden alle Links taeglich geprueft)
create function private.wl_sale_active(p_day date) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.wl_sale_days where kind = 'angebote' and not offen and p_day between day and coalesce(end_day, day));
$$;

-- Erinnerung an den naechsten Termin: hoechstens eine Nachricht je Nutzer und Woche, jeder Termin nur einmal
create function private.wl_term_remind(p_day date) returns integer language plpgsql security definer set search_path = '' as $$
declare s record; n integer;
begin
  select * into s from public.wl_sale_days
    where kind = 'erinnerung' and not offen and p_day between day - lead_days and day order by day limit 1;
  if not found then return 0; end if;
  insert into public.wl_notices (user_id, tag, kind, title, body, href, data)
  select p.id, 'termin-' || s.day, 'termin', s.emoji || ' ' || s.title,
    case s.day - p_day when 0 then 'Heute ist es so weit.' when 1 then 'Schon morgen.' else 'Noch ' || (s.day - p_day) || ' Tage.' end
      || ' Sind alle Geschenke besorgt?', './?seite=geschenke', jsonb_build_object('day', s.day)
  from public.wl_profiles p
  left join public.wl_prefs e on e.user_id = p.id
  where coalesce(e.erinnerungen, true)
    and not exists (select 1 from public.wl_notices w where w.user_id = p.id and w.kind = 'termin' and w.created_at > now() - interval '7 days')
  on conflict (user_id, tag) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Angebots-Nachricht nur noch an Nutzer, die Angebote nicht abgeschaltet haben
create or replace function private.wl_deal_notify(p_day date) returns integer language plpgsql security definer set search_path = '' as $$
declare s record; u record; n integer := 0; cnt integer; save numeric; people integer; top jsonb; v_tag text; v_body text;
begin
  select * into s from public.wl_sale_days where day = p_day and notify;
  if not found then return 0; end if;
  v_tag := 'deals-' || p_day;
  for u in select p.id from public.wl_profiles p left join public.wl_prefs e on e.user_id = p.id where coalesce(e.angebote, true) loop
    select count(*), coalesce(sum((d.price - d.price_now) * greatest(d.open_qty, 1)) filter (where d.currency = 'EUR'), 0), count(distinct d.owner_id)
      into cnt, save, people from private.wl_deal_items(u.id) d;
    continue when cnt = 0;
    select coalesce(jsonb_agg(x), '[]'::jsonb) into top from (
      select jsonb_build_object('title', d.title, 'owner', d.owner_name, 'pct', d.pct, 'list', d.list_id, 'price', d.price, 'now', d.price_now, 'currency', d.currency) x
      from private.wl_deal_items(u.id) d order by d.pct desc limit 3) t;
    v_body := 'Auf den Listen deiner Freunde und Bekannten ' || case when cnt = 1 then 'ist gerade 1 Wunsch' else 'sind gerade ' || cnt || ' Wünsche' end
      || ' reduziert' || case when save > 0 then '. Du kannst bis zu ' || private.wl_eur(save) || ' sparen.' else '.' end;
    insert into public.wl_notices as w (user_id, tag, kind, title, body, href, data)
      values (u.id, v_tag, 'deals', s.emoji || ' ' || s.title, v_body, './?seite=angebote',
        jsonb_build_object('count', cnt, 'save', round(save, 2), 'people', people, 'day', p_day, 'top', top))
      on conflict (user_id, tag) do update set body = excluded.body, data = excluded.data, title = excluded.title;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.wl_prefs_save(boolean, boolean, boolean), public.wl_term_save(date, date, date, text, text, text, integer, integer, boolean),
  public.wl_term_delete(date) from public, anon;
grant execute on function public.wl_prefs_save(boolean, boolean, boolean), public.wl_term_save(date, date, date, text, text, text, integer, integer, boolean),
  public.wl_term_delete(date) to authenticated;
revoke all on function private.wl_sale_active(date), private.wl_term_remind(date) from public, anon, authenticated;

select cron.schedule('wl-term-remind', '30 7 * * *', $$select private.wl_term_remind((now() at time zone 'Europe/Berlin')::date)$$);
commit;
