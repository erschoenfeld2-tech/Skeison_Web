-- Rueckweg zu gruppen_kalender_kategorien.sql: Serien und offene Zusagen entfernen, die ersetzten Funktionen wie vorher
-- (gruppen_kalender.sql bzw. grp_event_detail aus kalender_fundament.sql). Achtung: wiederholte Events bleiben als
-- einzelne Termine am ersten Datum stehen (die Spalte repeat faellt weg). Nur nach Ruecknahme der Seite ausfuehren.
drop function if exists public.grp_open_rsvps();
drop function if exists public.grp_save_event(uuid, uuid, text, text, timestamptz, timestamptz, boolean, text, text, text, uuid[], text, uuid, text);

CREATE OR REPLACE FUNCTION public.grp_save_event(p_id uuid, p_group uuid, p_type text, p_title text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_all_day boolean DEFAULT false, p_place text DEFAULT ''::text, p_link text DEFAULT ''::text, p_note text DEFAULT ''::text, p_mentions uuid[] DEFAULT '{}'::uuid[], p_ref_app text DEFAULT NULL::text, p_ref_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid(); e public.grp_events; eid uuid;
begin
  if p_id is null then
    if not private.grp_is_member(p_group, me) then raise exception 'no_access'; end if;
    if (select count(*) from public.grp_events where group_id = p_group and created_at > now() - interval '1 day') >= 100 then raise exception 'too_many'; end if;
    insert into public.grp_events (group_id, type, title, starts_at, ends_at, all_day, place, link, note, ref_app, ref_id, created_by)
      values (p_group, coalesce(p_type, 'sonstiges'), btrim(p_title), p_starts_at, p_ends_at, coalesce(p_all_day, false),
              btrim(coalesce(p_place, '')), btrim(coalesce(p_link, '')), btrim(coalesce(p_note, '')), p_ref_app, p_ref_id, me)
      returning id into eid;
    -- wer anlegt, ist dabei
    insert into public.grp_event_rsvp (event_id, user_id, answer) values (eid, me, 'yes');
  else
    select * into e from public.grp_events where id = p_id;
    if not found then raise exception 'not_found'; end if;
    if not (private.grp_is_member(e.group_id, me) and (e.created_by = me or private.grp_is_admin(e.group_id, me))) then raise exception 'no_access'; end if;
    update public.grp_events set type = coalesce(p_type, type), title = btrim(p_title),
      starts_at = case when status = 'fest' then p_starts_at else starts_at end, ends_at = case when status = 'fest' then p_ends_at else ends_at end,
      all_day = coalesce(p_all_day, false), place = btrim(coalesce(p_place, '')), link = btrim(coalesce(p_link, '')),
      note = btrim(coalesce(p_note, '')), updated_at = now() where id = p_id;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.grp_calendar(p_from timestamp with time zone, p_to timestamp with time zone, p_group uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      where e.status = 'fest' and (p_group is null or e.group_id = p_group)
        and e.starts_at < p_to and private.grp_end(e.starts_at, e.ends_at, e.all_day) > p_from), '[]'::jsonb),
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
    -- Geschenk-Zeitraum: fuer Geburtstage, die von heute aus 3 bis 21 Tage entfernt sind (unabhaengig vom angezeigten Zeitraum)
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
end $function$
;
CREATE OR REPLACE FUNCTION public.grp_feed()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- Einladungen
    select jsonb_build_object('kind', 'invite', 'at', m.created_at, 'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji),
      'by', private.grp_person(m.invited_by)) i
    from public.grp_members m join public.grp_groups g on g.id = m.group_id
    where s.invites and m.user_id = me and m.status = 'invited'
    union all
    -- neue Events anderer (14 Tage)
    select jsonb_build_object('kind', case when e.status = 'abstimmung' then 'poll' else 'event' end, 'at', e.created_at,
      'event', private.grp_event_json(e, me), 'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji), 'by', private.grp_person(e.created_by))
    from public.grp_events e join public.grp_groups g on g.id = e.group_id
    join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member' and not m.notify_muted
    where s.new_events and e.created_by is distinct from me and e.created_at > now() - interval '14 days'
      and (e.status = 'abstimmung' or e.starts_at > now() - interval '1 day')
      and not exists (select 1 from public.grp_event_mentions x where x.event_id = e.id and x.user_id = me)
    union all
    -- Erwaehnungen
    select jsonb_build_object('kind', 'mention', 'at', x.created_at, 'event', private.grp_event_json(e, me),
      'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji), 'by', private.grp_person(x.mentioned_by), 'answer', x.answer)
    from public.grp_event_mentions x join public.grp_events e on e.id = x.event_id join public.grp_groups g on g.id = e.group_id
    where s.mentions and x.user_id = me and private.grp_is_member(e.group_id, me) and (e.status = 'abstimmung' or e.starts_at > now() - interval '1 day')
    union all
    -- Erinnerungen: zugesagt oder vielleicht, beginnt in 24 Stunden bzw. 1 Stunde
    select jsonb_build_object('kind', 'reminder', 'at', e.starts_at - case when e.starts_at - now() <= interval '1 hour' then interval '1 hour' else interval '1 day' end,
      'soon', e.starts_at - now() <= interval '1 hour', 'event', private.grp_event_json(e, me),
      'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji))
    from public.grp_events e join public.grp_groups g on g.id = e.group_id
    join public.grp_event_rsvp r on r.event_id = e.id and r.user_id = me and r.answer in ('yes','maybe')
    join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member' and not m.notify_muted
    where e.status = 'fest' and e.starts_at > now()
      and ((s.remind_1h and e.starts_at - now() <= interval '1 hour') or (s.remind_1d and e.starts_at - now() <= interval '1 day'))
    union all
    -- Geburtstage heute und morgen
    select jsonb_build_object('kind', 'birthday', 'at', (nb - 1)::timestamp at time zone 'Europe/Berlin', 'person', private.grp_person(w.id), 'date', nb, 'days', nb - today)
    from public.wl_profiles w
    join public.wl_profile_private v on v.id = w.id and v.birthday is not null
    cross join lateral (select private.grp_next_bday(v.birthday, today) as nb) n
    where s.birthdays and w.id <> me and nb - today between 0 and 1 and private.grp_bday_visible(me, w.id, null)
    union all
    -- Geschenk-Hinweise verteilt ueber den Zeitraum: Start (21-19), Mitte (12-10), kurz vorher (4-3 Tage)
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
end $function$
;
CREATE OR REPLACE FUNCTION private.grp_busy(p_user uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_skip uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
      select 1 from public.grp_events e join public.grp_event_rsvp r on r.event_id = e.id and r.user_id = p_user
      join public.grp_members m on m.group_id = e.group_id and m.user_id = p_user and m.status = 'member'
      where r.answer in ('yes','maybe') and e.status = 'fest' and e.id is distinct from p_skip
        and e.starts_at < p_to and private.grp_end(e.starts_at, e.ends_at, e.all_day) > p_from)
    or exists (
      select 1 from public.grp_private_blocks b where b.owner = p_user
        and b.starts_at < p_to and private.grp_end(b.starts_at, b.ends_at, b.all_day) > p_from);
$function$
;
CREATE OR REPLACE FUNCTION private.grp_event_json(e public.grp_events, p_me uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', e.id, 'group_id', e.group_id, 'type', e.type, 'status', e.status, 'title', e.title,
    'starts_at', e.starts_at, 'ends_at', e.ends_at, 'all_day', e.all_day, 'place', e.place, 'link', e.link, 'note', e.note,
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
$function$
;
CREATE OR REPLACE FUNCTION public.grp_event_detail(p_event uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid(); e public.grp_events;
begin
  select * into e from public.grp_events where id = p_event;
  if not found or not private.grp_is_member(e.group_id, me) then raise exception 'no_access'; end if;
  return private.grp_event_json(e, me) || jsonb_build_object(
    'group', (select jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji) from public.grp_groups g where g.id = e.group_id),
    'creator', private.grp_person(e.created_by),
    'rsvps', public.grp_event_rsvps(p_event),
    'mentions', coalesce((select jsonb_agg(private.grp_person(x.user_id) || jsonb_build_object('answer', x.answer,
        'busy', case when e.status = 'fest' then private.grp_busy_in(x.user_id, e.starts_at, private.grp_end(e.starts_at, e.ends_at, e.all_day), e.id, e.group_id) end))
      from public.grp_event_mentions x where x.event_id = e.id), '[]'::jsonb),
    'slot_list', case when e.status = 'abstimmung' then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'starts_at', s.starts_at,
        'ends_at', s.ends_at, 'all_day', s.all_day,
        'votes', coalesce((select jsonb_agg(private.grp_person(v.user_id) || jsonb_build_object('answer', v.answer))
          from public.grp_slot_votes v where v.slot_id = s.id
            and private.grp_is_member(e.group_id, v.user_id)), '[]'::jsonb),
        'my', (select v.answer from public.grp_slot_votes v where v.slot_id = s.id and v.user_id = me),
        -- wer laut Kalender frei waere (alle Mitglieder)
        'free', (select count(*) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'
          and not private.grp_busy_in(m.user_id, s.starts_at, private.grp_end(s.starts_at, s.ends_at, s.all_day), e.id, e.group_id)),
        'busy_ids', coalesce((select jsonb_agg(m.user_id) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'
          and private.grp_busy_in(m.user_id, s.starts_at, private.grp_end(s.starts_at, s.ends_at, s.all_day), e.id, e.group_id)), '[]'::jsonb))
      order by s.starts_at) from public.grp_slots s where s.event_id = e.id), '[]'::jsonb) end,
    'members', (select count(*) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'));
end $function$
;

drop function if exists private.grp_hits(public.grp_events, timestamptz, timestamptz);
drop function if exists private.grp_next(public.grp_events, timestamptz);
drop function if exists private.grp_occ(timestamptz, timestamptz, boolean, text, timestamptz, timestamptz, integer);
drop index if exists public.grp_events_repeat;
alter table public.grp_events drop constraint if exists grp_events_repeat_fest;
alter table public.grp_events drop constraint if exists grp_events_repeat_check;
alter table public.grp_events drop column if exists repeat;

revoke all on function public.grp_save_event(uuid, uuid, text, text, timestamptz, timestamptz, boolean, text, text, text, uuid[], text, uuid) from public, anon;
grant execute on function public.grp_save_event(uuid, uuid, text, text, timestamptz, timestamptz, boolean, text, text, text, uuid[], text, uuid) to authenticated;
notify pgrst, 'reload schema';
