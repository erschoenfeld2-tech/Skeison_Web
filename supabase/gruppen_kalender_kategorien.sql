-- Gruppen-Kalender: wiederholte Termine (woechentlich, monatlich, jaehrlich) und offene Zusagen fuer das Popup der Wunschliste.
-- Reihenfolge: nach gruppen_kalender.sql und kalender_fundament.sql (ersetzt deren grp_event_detail mit derselben Logik).
-- Beliebig oft ausfuehrbar (add column if not exists / create or replace / drop ... if exists). Rueckweg:
-- gruppen_kalender_kategorien_rueckweg.sql.
--
-- * grp_events.repeat: 'none' | 'weekly' | 'monthly' | 'yearly'. Gespeichert wird nur der erste Termin (starts_at/ends_at),
--   die Seite rechnet die weiteren Termine im angezeigten Zeitraum selbst aus. Die Datenbank kennt dieselbe Rechnung
--   (private.grp_occ) fuer frei/belegt, die Auswahl in grp_calendar, Erinnerungen und den naechsten Termin.
-- * Gerechnet wird in Ortszeit Europe/Berlin: 19:00 bleibt 19:00, auch ueber Sommer-/Winterzeit. Monatlich am 31. liegt in
--   kuerzeren Monaten am Monatsende (30. bzw. 28./29.), jaehrlich am 29.02. in Nicht-Schaltjahren am 28.02.
-- * Zusagen gelten fuer die ganze Serie (eine Zeile in grp_event_rsvp, wie bisher).
-- * Alte Seiten rufen grp_save_event ohne p_repeat auf: neu angelegt heisst dann 'none', beim Aendern bleibt der Wert.

alter table public.grp_events add column if not exists repeat text not null default 'none';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'grp_events_repeat_check' and conrelid = 'public.grp_events'::regclass) then
    alter table public.grp_events add constraint grp_events_repeat_check check (repeat in ('none','weekly','monthly','yearly'));
  end if;
  -- Wiederholung nur fuer feste Termine (eine Abstimmung hat noch keine Zeit)
  if not exists (select 1 from pg_constraint where conname = 'grp_events_repeat_fest' and conrelid = 'public.grp_events'::regclass) then
    alter table public.grp_events add constraint grp_events_repeat_fest check (repeat = 'none' or status = 'fest');
  end if;
end $$;
-- Serien beginnen oft weit vor dem angezeigten Zeitraum: eigener Index fuer die Auswahl in grp_calendar
create index if not exists grp_events_repeat on public.grp_events (group_id) where repeat <> 'none';

-- ---------------------------------------------------------------- Termine einer Serie
-- Alle Termine eines Eintrags, die [p_from, p_to) beruehren (bei 'none' hoechstens der eine). Dauer und Uhrzeit in Ortszeit,
-- Ende wie private.grp_end (ohne Ende 2 Stunden, ganztaegig bis Tagesende). p_max begrenzt die Zahl der Schritte.
create or replace function private.grp_occ(p_start timestamptz, p_end timestamptz, p_all_day boolean, p_repeat text,
  p_from timestamptz, p_to timestamptz, p_max integer default 400)
returns table (occ_start timestamptz, occ_end timestamptz) language sql stable set search_path = '' as $$
  with b as (
    select (p_start at time zone 'Europe/Berlin') as ls,
           (private.grp_end(p_start, p_end, p_all_day) at time zone 'Europe/Berlin') - (p_start at time zone 'Europe/Berlin') as dauer,
           (p_from at time zone 'Europe/Berlin') as lf, (p_to at time zone 'Europe/Berlin') as lt,
           case coalesce(p_repeat, 'none') when 'weekly' then interval '7 days' when 'monthly' then interval '1 month'
             when 'yearly' then interval '1 year' end as schritt
  ), r as (
    -- grober Bereich der Schritte, lieber einer zu viel auf jeder Seite (genau gefiltert wird unten)
    select b.*,
      case p_repeat
        when 'weekly' then floor(extract(epoch from ((b.lf - b.dauer) - b.ls)) / 604800)::int
        when 'monthly' then ((extract(year from b.lf - b.dauer) - extract(year from b.ls)) * 12 + extract(month from b.lf - b.dauer) - extract(month from b.ls))::int
        when 'yearly' then (extract(year from b.lf - b.dauer) - extract(year from b.ls))::int
        else 0 end - 1 as k0,
      case p_repeat
        when 'weekly' then ceil(extract(epoch from (b.lt - b.ls)) / 604800)::int
        when 'monthly' then ((extract(year from b.lt) - extract(year from b.ls)) * 12 + extract(month from b.lt) - extract(month from b.ls))::int
        when 'yearly' then (extract(year from b.lt) - extract(year from b.ls))::int
        else 0 end + 1 as k1
    from b
  )
  select o.a at time zone 'Europe/Berlin', (o.a + r.dauer) at time zone 'Europe/Berlin'
  from r
  cross join lateral generate_series(greatest(r.k0, 0), least(r.k1, greatest(r.k0, 0) + greatest(coalesce(p_max, 400), 1))) k
  -- r.ls + k Monate: PostgreSQL setzt den 31. auf das Monatsende und den 29.02. auf den 28.02.
  cross join lateral (select case when r.schritt is null then r.ls else r.ls + k * r.schritt end as a) o
  where p_start is not null and (r.schritt is not null or k = 0)
    and (o.a at time zone 'Europe/Berlin') < p_to and ((o.a + r.dauer) at time zone 'Europe/Berlin') > p_from;
$$;

-- Naechster Termin eines Eintrags ab p_from (laufender Termin zaehlt mit), sonst null
create or replace function private.grp_next(e public.grp_events, p_from timestamptz) returns timestamptz language sql stable set search_path = '' as $$
  select min(o.occ_start) from private.grp_occ(e.starts_at, e.ends_at, e.all_day, e.repeat, p_from,
    p_from + case e.repeat when 'yearly' then interval '370 days' when 'monthly' then interval '64 days' else interval '15 days' end, 8) o
  where e.status = 'fest';
$$;

-- Beruehrt ein Eintrag (auch als Serie) den Zeitraum?
create or replace function private.grp_hits(e public.grp_events, p_from timestamptz, p_to timestamptz) returns boolean language sql stable set search_path = '' as $$
  select e.starts_at < p_to and case when e.repeat = 'none' then private.grp_end(e.starts_at, e.ends_at, e.all_day) > p_from
    else exists (select 1 from private.grp_occ(e.starts_at, e.ends_at, e.all_day, e.repeat, p_from, p_to)) end;
$$;

-- ---------------------------------------------------------------- Event lesbar fuer die Seite (+ repeat, next_start)
create or replace function private.grp_event_json(e public.grp_events, p_me uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'group_id', e.group_id, 'type', e.type, 'status', e.status, 'title', e.title,
    'starts_at', e.starts_at, 'ends_at', e.ends_at, 'all_day', e.all_day, 'place', e.place, 'link', e.link, 'note', e.note,
    'repeat', e.repeat, 'next_start', case when e.repeat <> 'none' then private.grp_next(e, now()) end,
    'ref_app', e.ref_app, 'ref_id', e.ref_id, 'created_by', e.created_by, 'created_at', e.created_at, 'updated_at', e.updated_at,
    'yes', (select count(*) from public.grp_event_rsvp r where r.event_id = e.id and r.answer = 'yes'),
    'maybe', (select count(*) from public.grp_event_rsvp r where r.event_id = e.id and r.answer = 'maybe'),
    'no', (select count(*) from public.grp_event_rsvp r where r.event_id = e.id and r.answer = 'no'),
    'my', (select r.answer from public.grp_event_rsvp r where r.event_id = e.id and r.user_id = p_me),
    'mentioned', exists (select 1 from public.grp_event_mentions x where x.event_id = e.id and x.user_id = p_me),
    'can_edit', e.created_by = p_me or private.grp_is_admin(e.group_id, p_me),
    'slots', case when e.status = 'abstimmung' then (select count(*) from public.grp_slots s where s.event_id = e.id) end,
    'voted', case when e.status = 'abstimmung' then exists (select 1 from public.grp_slot_votes v join public.grp_slots s on s.id = v.slot_id
      where s.event_id = e.id and v.user_id = p_me) end);
$$;

-- ---------------------------------------------------------------- frei/belegt: zugesagte Serien zaehlen an jedem Termin
create or replace function private.grp_busy(p_user uuid, p_from timestamptz, p_to timestamptz, p_skip uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.grp_events e join public.grp_event_rsvp r on r.event_id = e.id and r.user_id = p_user
      join public.grp_members m on m.group_id = e.group_id and m.user_id = p_user and m.status = 'member'
      where r.answer in ('yes','maybe') and e.status = 'fest' and e.id is distinct from p_skip
        and private.grp_hits(e, p_from, p_to))
    or exists (
      select 1 from public.grp_private_blocks b where b.owner = p_user
        and b.starts_at < p_to and private.grp_end(b.starts_at, b.ends_at, b.all_day) > p_from);
$$;

-- ---------------------------------------------------------------- Anlegen/Aendern mit Wiederholung
-- Neue Signatur (p_repeat am Ende). Positionelle Aufrufe mit 5 bis 13 Werten (Spiele-App, Tests) laufen weiter.
drop function if exists public.grp_save_event(uuid, uuid, text, text, timestamptz, timestamptz, boolean, text, text, text, uuid[], text, uuid);
create or replace function public.grp_save_event(p_id uuid, p_group uuid, p_type text, p_title text, p_starts_at timestamptz,
  p_ends_at timestamptz default null, p_all_day boolean default false, p_place text default '', p_link text default '', p_note text default '',
  p_mentions uuid[] default '{}', p_ref_app text default null, p_ref_id uuid default null, p_repeat text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e public.grp_events; eid uuid; rep text;
begin
  if p_repeat is not null and p_repeat not in ('none','weekly','monthly','yearly') then raise exception 'invalid'; end if;
  if p_id is null then
    if not private.grp_is_member(p_group, me) then raise exception 'no_access'; end if;
    if (select count(*) from public.grp_events where group_id = p_group and created_at > now() - interval '1 day') >= 100 then raise exception 'too_many'; end if;
    rep := coalesce(p_repeat, 'none');
  else
    select * into e from public.grp_events where id = p_id;
    if not found then raise exception 'not_found'; end if;
    if not (private.grp_is_member(e.group_id, me) and (e.created_by = me or private.grp_is_admin(e.group_id, me))) then raise exception 'no_access'; end if;
    rep := case when e.status = 'fest' then coalesce(p_repeat, e.repeat) else 'none' end;
  end if;
  -- ein Termin darf nicht laenger dauern als der Abstand bis zum naechsten (sonst ueberlappt die Serie sich selbst)
  if rep <> 'none' and p_starts_at is not null and private.grp_end(p_starts_at, p_ends_at, coalesce(p_all_day, false)) - p_starts_at
       > (case rep when 'weekly' then interval '7 days' when 'monthly' then interval '28 days' else interval '365 days' end) then
    raise exception 'invalid';
  end if;
  if p_id is null then
    insert into public.grp_events (group_id, type, title, starts_at, ends_at, all_day, place, link, note, ref_app, ref_id, created_by, repeat)
      values (p_group, coalesce(p_type, 'sonstiges'), btrim(p_title), p_starts_at, p_ends_at, coalesce(p_all_day, false),
              btrim(coalesce(p_place, '')), btrim(coalesce(p_link, '')), btrim(coalesce(p_note, '')), p_ref_app, p_ref_id, me, rep)
      returning id into eid;
    -- wer anlegt, ist dabei
    insert into public.grp_event_rsvp (event_id, user_id, answer) values (eid, me, 'yes');
  else
    update public.grp_events set type = coalesce(p_type, type), title = btrim(p_title),
      starts_at = case when status = 'fest' then p_starts_at else starts_at end, ends_at = case when status = 'fest' then p_ends_at else ends_at end,
      all_day = coalesce(p_all_day, false), place = btrim(coalesce(p_place, '')), link = btrim(coalesce(p_link, '')),
      note = btrim(coalesce(p_note, '')), repeat = rep, updated_at = now() where id = p_id;
    eid := p_id; p_group := e.group_id;
  end if;
  -- Erwaehnungen abgleichen (nur Mitglieder, nicht man selbst); bestehende Antworten bleiben
  delete from public.grp_event_mentions where event_id = eid and not (user_id = any (coalesce(p_mentions, '{}')));
  insert into public.grp_event_mentions (event_id, user_id, mentioned_by, answer)
    select eid, u, me, (select r.answer from public.grp_event_rsvp r where r.event_id = eid and r.user_id = u)
    from unnest(coalesce(p_mentions, '{}')) u
    where u <> me and private.grp_is_member(p_group, u)
    on conflict do nothing;
  return eid;
end $$;

-- ---------------------------------------------------------------- Kalender lesen: Serien, die im Zeitraum einen Termin haben
-- Wie in gruppen_kalender.sql, nur die Auswahl der Events nimmt Serien mit (die Seite rechnet die Termine aus).
create or replace function public.grp_calendar(p_from timestamptz, p_to timestamptz, p_group uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d0 date := (p_from at time zone 'Europe/Berlin')::date;
  d1 date := (p_to at time zone 'Europe/Berlin')::date;
  today date := private.grp_today();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'invalid'; end if;
  if p_group is not null and not private.grp_is_member(p_group, me) then raise exception 'no_access'; end if;
  return jsonb_build_object(
    'events', coalesce((select jsonb_agg(private.grp_event_json(e, me) order by e.starts_at) from public.grp_events e
      join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member'
      where e.status = 'fest' and (p_group is null or e.group_id = p_group) and private.grp_hits(e, p_from, p_to)), '[]'::jsonb),
    'polls', coalesce((select jsonb_agg(private.grp_event_json(e, me) order by e.created_at desc) from public.grp_events e
      join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member'
      where e.status = 'abstimmung' and (p_group is null or e.group_id = p_group)), '[]'::jsonb),
    'birthdays', coalesce((select jsonb_agg(b order by b->>'date') from (
      select private.grp_person(w.id) || jsonb_build_object('date', o.d, 'me', w.id = me,
          'age', case when coalesce(gp.show_age, false) and extract(year from v.birthday) > 1900 then extract(year from o.d)::int - extract(year from v.birthday)::int end,
          'groups', (select jsonb_agg(m2.group_id) from public.grp_members m2 join public.grp_members m3 on m3.group_id = m2.group_id
            and m3.user_id = me and m3.status = 'member' where m2.user_id = w.id and m2.status = 'member' and (p_group is null or m2.group_id = p_group)),
          'wishlist', private.grp_has_wishlist(w.id, me)) as b
      from public.wl_profiles w
      left join public.grp_profile gp on gp.id = w.id
      join public.wl_profile_private v on v.id = w.id and v.birthday is not null
      cross join lateral (select private.grp_bday_in(v.birthday, y) as d
        from generate_series(extract(year from d0)::int, extract(year from d1)::int) y) o
      where o.d between d0 and d1 and private.grp_bday_visible(me, w.id, p_group)) x), '[]'::jsonb),
    'gifts', coalesce((select jsonb_agg(private.grp_person(w.id) || jsonb_build_object('birthday', nb, 'days', nb - today,
          'from', nb - 21, 'to', nb - 3, 'phase', case when nb - today >= 17 then 'start' when nb - today >= 8 then 'mitte' else 'kurz' end,
          'wishlist', private.grp_has_wishlist(w.id, me))
        order by nb)
      from public.wl_profiles w
      join public.wl_profile_private v on v.id = w.id and v.birthday is not null
      cross join lateral (select private.grp_next_bday(v.birthday, today) as nb) n
      where w.id <> me and nb - today between 3 and 21 and private.grp_bday_visible(me, w.id, p_group)), '[]'::jsonb),
    'blocks', case when p_group is null then coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'starts_at', b.starts_at,
        'ends_at', b.ends_at, 'all_day', b.all_day) order by b.starts_at)
      from public.grp_private_blocks b where b.owner = me and b.starts_at < p_to and private.grp_end(b.starts_at, b.ends_at, b.all_day) > p_from), '[]'::jsonb)
      else '[]'::jsonb end);
end $$;

-- ---------------------------------------------------------------- Event-Popup: frei/belegt der Erwaehnten am naechsten Termin der Serie
-- Wie in kalender_fundament.sql (grp_busy_in mit Gruppe), bei Serien bezogen auf den naechsten Termin statt auf den ersten.
create or replace function public.grp_event_detail(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); e public.grp_events; s0 timestamptz; s1 timestamptz;
begin
  select * into e from public.grp_events where id = p_event;
  if not found or not private.grp_is_member(e.group_id, me) then raise exception 'no_access'; end if;
  s0 := case when e.repeat <> 'none' then coalesce(private.grp_next(e, now()), e.starts_at) else e.starts_at end;
  s1 := private.grp_end(s0, case when e.ends_at is null then null else s0 + (e.ends_at - e.starts_at) end, e.all_day);
  return private.grp_event_json(e, me) || jsonb_build_object(
    'group', (select jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji) from public.grp_groups g where g.id = e.group_id),
    'creator', private.grp_person(e.created_by),
    'rsvps', public.grp_event_rsvps(p_event),
    'mentions', coalesce((select jsonb_agg(private.grp_person(x.user_id) || jsonb_build_object('answer', x.answer,
        'busy', case when e.status = 'fest' then private.grp_busy_in(x.user_id, s0, s1, e.id, e.group_id) end))
      from public.grp_event_mentions x where x.event_id = e.id), '[]'::jsonb),
    'slot_list', case when e.status = 'abstimmung' then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'starts_at', s.starts_at,
        'ends_at', s.ends_at, 'all_day', s.all_day,
        'votes', coalesce((select jsonb_agg(private.grp_person(v.user_id) || jsonb_build_object('answer', v.answer))
          from public.grp_slot_votes v where v.slot_id = s.id
            and private.grp_is_member(e.group_id, v.user_id)), '[]'::jsonb),
        'my', (select v.answer from public.grp_slot_votes v where v.slot_id = s.id and v.user_id = me),
        'free', (select count(*) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'
          and not private.grp_busy_in(m.user_id, s.starts_at, private.grp_end(s.starts_at, s.ends_at, s.all_day), e.id, e.group_id)),
        'busy_ids', coalesce((select jsonb_agg(m.user_id) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'
          and private.grp_busy_in(m.user_id, s.starts_at, private.grp_end(s.starts_at, s.ends_at, s.all_day), e.id, e.group_id)), '[]'::jsonb))
      order by s.starts_at) from public.grp_slots s where s.event_id = e.id), '[]'::jsonb) end,
    'members', (select count(*) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'));
end $$;

-- ---------------------------------------------------------------- Glocke: Serien bleiben sichtbar, Erinnerungen fuer den naechsten Termin
create or replace function public.grp_feed() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.grp_notify_settings;
  today date := private.grp_today();
  items jsonb;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into s from public.grp_notify_settings where user_id = me;
  if not found then s.invites := true; s.new_events := true; s.mentions := true; s.remind_1d := true; s.remind_1h := true;
    s.birthdays := true; s.gift_hints := true; s.seen_at := '-infinity'; end if;
  select coalesce(jsonb_agg(i order by (i->>'at')::timestamptz desc), '[]'::jsonb) into items from (
    select jsonb_build_object('kind', 'invite', 'at', m.created_at, 'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji),
      'by', private.grp_person(m.invited_by)) i
    from public.grp_members m join public.grp_groups g on g.id = m.group_id
    where s.invites and m.user_id = me and m.status = 'invited'
    union all
    select jsonb_build_object('kind', case when e.status = 'abstimmung' then 'poll' else 'event' end, 'at', e.created_at,
      'event', private.grp_event_json(e, me), 'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji), 'by', private.grp_person(e.created_by))
    from public.grp_events e join public.grp_groups g on g.id = e.group_id
    join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member' and not m.notify_muted
    where s.new_events and e.created_by is distinct from me and e.created_at > now() - interval '14 days'
      and (e.status = 'abstimmung' or e.starts_at > now() - interval '1 day' or e.repeat <> 'none')
      and not exists (select 1 from public.grp_event_mentions x where x.event_id = e.id and x.user_id = me)
    union all
    select jsonb_build_object('kind', 'mention', 'at', x.created_at, 'event', private.grp_event_json(e, me),
      'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji), 'by', private.grp_person(x.mentioned_by), 'answer', x.answer)
    from public.grp_event_mentions x join public.grp_events e on e.id = x.event_id join public.grp_groups g on g.id = e.group_id
    where s.mentions and x.user_id = me and private.grp_is_member(e.group_id, me)
      and (e.status = 'abstimmung' or e.starts_at > now() - interval '1 day' or e.repeat <> 'none')
    union all
    -- Erinnerungen: zugesagt oder vielleicht, (naechster) Termin beginnt in 24 Stunden bzw. 1 Stunde
    select jsonb_build_object('kind', 'reminder', 'at', n.ns - case when n.ns - now() <= interval '1 hour' then interval '1 hour' else interval '1 day' end,
      'soon', n.ns - now() <= interval '1 hour', 'event', private.grp_event_json(e, me), 'next', n.ns,
      'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji))
    from public.grp_events e join public.grp_groups g on g.id = e.group_id
    join public.grp_event_rsvp r on r.event_id = e.id and r.user_id = me and r.answer in ('yes','maybe')
    join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member' and not m.notify_muted
    cross join lateral (select case when e.repeat = 'none' then e.starts_at
      else (select min(o.occ_start) from private.grp_occ(e.starts_at, e.ends_at, e.all_day, e.repeat, now(), now() + interval '1 day', 4) o
            where o.occ_start > now()) end as ns) n
    where e.status = 'fest' and n.ns > now()
      and ((s.remind_1h and n.ns - now() <= interval '1 hour') or (s.remind_1d and n.ns - now() <= interval '1 day'))
    union all
    select jsonb_build_object('kind', 'birthday', 'at', (nb - 1)::timestamp at time zone 'Europe/Berlin', 'person', private.grp_person(w.id), 'date', nb, 'days', nb - today)
    from public.wl_profiles w
    join public.wl_profile_private v on v.id = w.id and v.birthday is not null
    cross join lateral (select private.grp_next_bday(v.birthday, today) as nb) n
    where s.birthdays and w.id <> me and nb - today between 0 and 1 and private.grp_bday_visible(me, w.id, null)
    union all
    select jsonb_build_object('kind', 'gift', 'at', (nb - case when nb - today >= 19 then 21 when nb - today >= 10 then 12 else 4 end)::timestamp at time zone 'Europe/Berlin',
      'person', private.grp_person(w.id), 'date', nb, 'days', nb - today,
      'wishlist', private.grp_has_wishlist(w.id, me))
    from public.wl_profiles w
    join public.wl_profile_private v on v.id = w.id and v.birthday is not null
    cross join lateral (select private.grp_next_bday(v.birthday, today) as nb) n
    where s.gift_hints and w.id <> me and (nb - today between 19 and 21 or nb - today between 10 and 12 or nb - today between 3 and 4)
      and private.grp_bday_visible(me, w.id, null)
  ) q;
  return jsonb_build_object('items', items,
    'unread', (select count(*) from jsonb_array_elements(items) i where (i->>'at')::timestamptz > s.seen_at and (i->>'at')::timestamptz <= now() + interval '1 minute'),
    'seen_at', s.seen_at);
end $$;

-- ---------------------------------------------------------------- Offene Zusagen (Popup beim Oeffnen der Wunschliste)
-- Kommende feste Termine der Arten feiern, draussen, sonstiges aus meinen Gruppen (nicht stumm), angelegt von jemand anderem,
-- ohne meine Antwort. Leer, wenn "Einladungen in Gruppen" oder "Neue Events und Abstimmungen" ausgeschaltet ist.
-- Bei Serien zaehlt der naechste Termin ('next'). Hoechstens 20, der naechste zuerst.
create or replace function public.grp_open_rsvps() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); s public.grp_notify_settings;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into s from public.grp_notify_settings where user_id = me;
  if found and not (s.invites and s.new_events) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x.j order by x.ns) from (
    select private.grp_event_json(e, me) || jsonb_build_object('next', n.ns,
        'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji), 'creator', private.grp_person(e.created_by)) as j, n.ns
    from public.grp_events e
    join public.grp_groups g on g.id = e.group_id
    join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member' and not m.notify_muted
    cross join lateral (select case when e.repeat = 'none' then e.starts_at
      else (select min(o.occ_start) from private.grp_occ(e.starts_at, e.ends_at, e.all_day, e.repeat, now(), now() + interval '370 days', 8) o
            where o.occ_start > now()) end as ns) n
    where e.status = 'fest' and e.type in ('feiern','draussen','sonstiges')
      and e.created_by is not null and e.created_by <> me and n.ns > now()
      and not exists (select 1 from public.grp_event_rsvp r where r.event_id = e.id and r.user_id = me)
    order by n.ns limit 20) x), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- Ausfuehrungsrechte
revoke all on function private.grp_occ(timestamptz, timestamptz, boolean, text, timestamptz, timestamptz, integer) from public, anon, authenticated;
revoke all on function private.grp_next(public.grp_events, timestamptz) from public, anon, authenticated;
revoke all on function private.grp_hits(public.grp_events, timestamptz, timestamptz) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['grp_save_event(uuid, uuid, text, text, timestamptz, timestamptz, boolean, text, text, text, uuid[], text, uuid, text)',
    'grp_calendar(timestamptz, timestamptz, uuid)', 'grp_event_detail(uuid)', 'grp_feed()', 'grp_open_rsvps()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
