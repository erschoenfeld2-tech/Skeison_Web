-- Haushalt: Daueraufgaben mit Pflichtperson (Wunsch 19.12.2026)
-- Reihenfolge: nach haushalt_dauer.sql einspielen. Mehrfach ausfuehrbar. Rueckweg: haushalt_pflicht_rueckweg.sql
--
-- Was sich aendert:
--   - Eine dauernde Aufgabe darf weiter jeder jederzeit abhaken. Zusaetzlich kann eine Person die Pflicht haben, sie je
--     Zeitraum (taeglich, alle 2 Tage, woechentlich) mindestens einmal selbst zu machen: reihum oder eine feste Person.
--     Nur der eigene Durchgang erfuellt die Pflicht; bleibt sie liegen, verfaellt sie und die naechste Person ist dran.
--   - Punkte: weiter die ersten 3 Durchgaenge je Aufgabe und Tag, der offene Pflicht-Durchgang zaehlt immer.
--   - Offene Pflichten erscheinen im Widget und in der Wohnzimmer-Ansicht, der Kalender zeigt die Pflichtperson.
-- Abwaertskompatibel: Ohne Pflicht (Standard '') ist alles wie bisher.

alter table public.hh_tasks add column if not exists duty text not null default '';
alter table public.hh_tasks add column if not exists duty_days smallint not null default 1;
alter table public.hh_tasks add column if not exists duty_user uuid;
alter table public.hh_tasks add column if not exists duty_anchor date;
alter table public.hh_tasks drop constraint if exists hh_tasks_duty_check;
alter table public.hh_tasks add constraint hh_tasks_duty_check check (duty in ('', 'rotation', 'fest') and duty_days in (1, 2, 7));

-- Beginn des Pflicht-Zeitraums, in dem p_day liegt (woechentlich: Montag; sonst ab Anlegen gezaehlt)
create or replace function private.hh_duty_start(t public.hh_tasks, p_day date) returns date language sql immutable set search_path = '' as $$
  select case when t.duty_days = 7 then date_trunc('week', p_day)::date
    else coalesce(t.duty_anchor, p_day) + (floor((p_day - coalesce(t.duty_anchor, p_day))::numeric / t.duty_days)::int * t.duty_days) end;
$$;

-- Wer hat am Tag p_day die Pflicht?
create or replace function private.hh_duty_who(t public.hh_tasks, p_day date) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare pool uuid[] := private.hh_pool(t); n integer := coalesce(array_length(pool, 1), 0); k integer;
begin
  if t.freq_unit <> 'dauer' or t.duty = '' or n = 0 or p_day is null then return null; end if;
  if t.duty = 'fest' then return case when t.duty_user = any(pool) then t.duty_user end; end if;
  k := (private.hh_duty_start(t, p_day) - private.hh_duty_start(t, coalesce(t.duty_anchor, p_day))) / t.duty_days;
  return pool[(((k % n) + n) % n) + 1];
end $$;

-- Ist die Pflicht im laufenden Zeitraum noch offen?
create or replace function private.hh_duty_open(t public.hh_tasks, p_day date) returns boolean language sql stable security definer set search_path = '' as $$
  select private.hh_duty_who(t, p_day) is not null and not exists (select 1 from public.hh_log l
    where l.task_id = t.id and l.kind = 'done' and l.user_id = private.hh_duty_who(t, p_day)
      and (l.at at time zone 'Europe/Berlin')::date between private.hh_duty_start(t, p_day) and p_day);
$$;

create or replace function private.hh_duty_json(t public.hh_tasks, p_day date) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('duty', t.duty, 'duty_days', t.duty_days, 'duty_user', t.duty_user,
    'duty_who', private.hh_duty_who(t, p_day), 'duty_open', private.hh_duty_open(t, p_day),
    'duty_next', case when t.duty = 'rotation' then private.hh_duty_who(t, private.hh_duty_start(t, p_day) + t.duty_days) end);
$$;

-- Pflicht speichern (jedes Mitglied darf, wie hh_task_save)
create or replace function public.hh_task_duty(p_task uuid, p_duty text, p_days integer, p_user uuid default null) returns void
  language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t public.hh_tasks;
begin
  select * into t from public.hh_tasks where id = p_task;
  if not found or private.hh_role(t.household_id, me) is null then raise exception 'forbidden'; end if;
  if p_duty is null or p_duty not in ('', 'rotation', 'fest') or p_days is null or p_days not in (1, 2, 7) then raise exception 'invalid'; end if;
  if p_duty = 'fest' and (p_user is null or private.hh_role(t.household_id, p_user) is null) then raise exception 'bad_user'; end if;
  update public.hh_tasks set duty = p_duty, duty_days = p_days, duty_user = case when p_duty = 'fest' then p_user end,
    -- Reihenfolge bleibt beim erneuten Speichern erhalten
    duty_anchor = case when p_duty = '' then null when t.duty = p_duty and t.duty_days = p_days then coalesce(t.duty_anchor, private.hh_today()) else private.hh_today() end,
    updated_at = now() where id = t.id;
end $$;

CREATE OR REPLACE FUNCTION private.hh_task_json(t hh_tasks, p_day date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', t.id, 'title', t.title, 'emoji', t.emoji, 'area', t.area, 'note', t.note, 'effort', t.effort,
    'freq_unit', t.freq_unit, 'freq_n', t.freq_n, 'weekdays', t.weekdays, 'mode', t.mode, 'group_id', t.group_id,
    'assignee', t.assignee, 'next_due', t.next_due, 'due_in', t.next_due - p_day, 'level', private.hh_level(t, p_day),
    'urgent', t.next_due < p_day and private.hh_level(t, p_day) = 3 and (p_day - t.next_due) >= greatest(1, private.hh_span(t) / 2),
    'last_done_at', t.last_done_at, 'last_done_by', t.last_done_by, 'active', t.active,
    'next_after', case when t.mode = 'rotation' and t.rot_every = 'done' then private.hh_after(t, t.assignee)
      when t.mode = 'plan' or t.mode = 'rotation' then private.hh_who_on(t, private.hh_next_due(t, t.next_due)) end,
    'floor_id', t.floor_id, 'room_id', t.room_id, 'split', t.split, 'rooms', to_jsonb(private.hh_scope(t)),
    'rooms_done', coalesce((select jsonb_agg(jsonb_build_object('room', x.room_id, 'user', x.user_id) order by x.at) from public.hh_task_rooms x
      where x.task_id = t.id and x.room_id = any(private.hh_scope(t))), '[]'))
  || jsonb_build_object('rot_order', to_jsonb(t.rot_order), 'rot_every', t.rot_every, 'rot_n', t.rot_n, 'rot_start', t.rot_start, 'rot_first', t.rot_first,
    'pool', to_jsonb(private.hh_pool(t)),
    'slots', coalesce((select jsonb_agg(jsonb_build_object('weekdays', s.weekdays, 'user', s.user_id) order by s.sort) from public.hh_task_slots s where s.task_id = t.id), '[]'),
    'machine_id', case when t.machine_kind <> '' then t.machine_id end, 'machine_kind', case when t.machine_id is not null then t.machine_kind else '' end,
    'machine_ends_at', case when t.machine_kind = 'unload' then (select r.ends_at from public.hh_machine_runs r
      where r.machine_id = t.machine_id and r.finished_at is null order by r.id desc limit 1) end)
  -- dauernd: wie oft heute erledigt, wann zuletzt und von wem (fuer "heute 2x · zuletzt 14:10 Anna")
  || case when t.freq_unit = 'dauer' then (select jsonb_build_object('today_n', count(*), 'today_last', max(l.at),
        'today_by', (select l2.user_id from public.hh_log l2 where l2.task_id = t.id and l2.kind = 'done' and (l2.at at time zone 'Europe/Berlin')::date = p_day order by l2.id desc limit 1),
        'today_cap', 3,
        -- Durchgaenge von heute (neueste zuletzt) fuer den Reiter "Dauer"
        'today_log', coalesce((select jsonb_agg(jsonb_build_object('user', y.user_id, 'at', y.at) order by y.at) from (select l3.user_id, l3.at from public.hh_log l3
          where l3.task_id = t.id and l3.kind = 'done' and (l3.at at time zone 'Europe/Berlin')::date = p_day order by l3.id desc limit 4) y), '[]'))
      || private.hh_duty_json(t, p_day)
      from public.hh_log l where l.task_id = t.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin')::date = p_day) else '{}'::jsonb end;
$function$;

CREATE OR REPLACE FUNCTION private.hh_done_as(p_task uuid, p_user uuid, p_by uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.hh_tasks; day date := private.hh_today(); lvl smallint; pts smallint; lid bigint; nd date; nt public.hh_tasks;
begin
  select * into t from public.hh_tasks where id = p_task and active for update;
  if not found or private.hh_role(t.household_id, p_by) is null then raise exception 'forbidden'; end if;
  if p_user is distinct from p_by and private.hh_role(t.household_id, p_user) is null then raise exception 'bad_user'; end if;
  lvl := private.hh_level(t, day);
  -- dauernd: Punkte nur fuer die ersten 3 Durchgaenge je Aufgabe und Tag (alle zusammen), danach zaehlt es nur in der Statistik
  pts := case when t.freq_unit = 'dauer' and (select count(*) from public.hh_log l where l.task_id = t.id and l.kind = 'done'
      and (l.at at time zone 'Europe/Berlin')::date = day) >= 3
      -- der offene Pflicht-Durchgang der eingeteilten Person zaehlt immer
      and not (private.hh_duty_open(t, day) and private.hh_duty_who(t, day) is not distinct from p_user) then 0 else lvl end;
  nd := private.hh_next_due(t, greatest(day, least(t.next_due, day)));
  insert into public.hh_log (task_id, household_id, user_id, kind, level, points, prev_due, prev_assignee)
    values (t.id, t.household_id, p_user, 'done', lvl, pts, t.next_due, t.assignee) returning id into lid;
  nt := t; nt.next_due := nd;
  update public.hh_tasks set last_done_at = now(), last_done_by = p_user, updated_at = now(),
    active = t.freq_unit <> 'einmal',
    next_due = nd,
    assignee = case when t.mode = 'rotation' and t.rot_every = 'done' then private.hh_after(t, coalesce(t.assignee, p_user))
      when t.mode = 'plan' or t.mode = 'rotation' then private.hh_who_on(nt, nd) else t.assignee end
  where id = t.id;
  delete from public.hh_task_rooms where task_id = t.id;
  if t.machine_kind = 'unload' and t.machine_id is not null then
    update public.hh_machine_runs set finished_at = least(now(), ends_at) where machine_id = t.machine_id and finished_at is null;
  end if;
  return lid;
end $function$;

CREATE OR REPLACE FUNCTION public.hh_calendar_chores(p_from timestamp with time zone, p_to timestamp with time zone, p_group uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid(); today date := private.hh_today();
  d0 date := (p_from at time zone 'Europe/Berlin')::date; d1 date := least((p_to at time zone 'Europe/Berlin')::date, private.hh_today() + 60);
  h record; t public.hh_tasks; d date; cur uuid; who uuid; n integer; out jsonb := '[]'; total integer := 0;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'invalid'; end if;
  for h in select hh.id, hh.name, hh.emoji, hh.grp_group from public.hh_households hh
      join public.hh_members m on m.household_id = hh.id and m.user_id = me
      where hh.grp_group is not null and private.grp_is_member(hh.grp_group, me) and (p_group is null or hh.grp_group = p_group) loop
    for t in select * from public.hh_tasks x where x.household_id = h.id and x.active order by x.next_due, x.title loop
      d := t.next_due; cur := t.assignee; n := 0;
      while d <= d1 and n < 60 and total < 600 loop
        who := case when t.freq_unit = 'dauer' and t.duty <> '' then private.hh_duty_who(t, greatest(d, today)) when t.mode = 'frei' then null when t.mode = 'rotation' and t.rot_every = 'done' then cur else private.hh_who_on(t, d) end;
        if greatest(d, today) >= d0 then
          out := out || jsonb_build_object('id', t.id::text || ':' || d, 'task', t.id, 'household', h.id, 'household_name', h.name, 'household_emoji', h.emoji,
            'group', h.grp_group, 'title', t.title, 'emoji', t.emoji, 'date', greatest(d, today), 'overdue', d < today, 'mode', t.mode,
            'who', case when who is not null then private.grp_person(who) end, 'mine', coalesce(who = me, false) or (t.mode = 'frei' and me = any(private.hh_pool(t))));
          total := total + 1;
        end if;
        exit when t.freq_unit in ('einmal', 'dauer');   -- dauernd: nur heute
        if t.mode = 'rotation' and t.rot_every = 'done' then cur := private.hh_after(t, cur); end if;
        d := private.hh_next_due(t, greatest(d, today));
        n := n + 1;
      end loop;
    end loop;
  end loop;
  return out;
end $function$;

CREATE OR REPLACE FUNCTION public.hh_dashboard(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare hid uuid := private.hh_view_household(p_token); day date := private.hh_today(); wk date := date_trunc('week', private.hh_today())::date;
begin
  return jsonb_build_object(
    'now', now(), 'today', day, 'week_start', wk,
    'household', (select jsonb_build_object('name', h.name, 'emoji', h.emoji, 'show_winner', h.show_winner) from public.hh_households h where h.id = hid),
    'device', (select d.name from public.hh_view_devices d where d.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')),
    -- Mitglieder: nur Vorname, Avatar-Emoji, Farbe und Zahlen der Woche (die IDs dienen nur zum Zuordnen in der Seite)
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', split_part(btrim(p.name), ' ', 1), 'avatar', p.avatar, 'color', p.color,
        'points', (select coalesce(sum(l.points), 0) from public.hh_log l where l.household_id = hid and l.user_id = p.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin') >= wk),
        'done', (select count(*) from public.hh_log l where l.household_id = hid and l.user_id = p.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin') >= wk))
        order by m.joined_at) from public.hh_members m join public.wl_profiles p on p.id = m.user_id where m.household_id = hid), '[]'),
    -- Noch offen: heute faellig und ueberfaellig, dringende zuerst
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'emoji', t.emoji,
        'place', coalesce((select r.name from public.hh_rooms r where r.id = t.room_id), (select f.name from public.hh_floors f where f.id = t.floor_id), nullif(t.area, '')),
        'due_in', t.next_due - day, 'level', private.hh_level(t, day),
        'urgent', t.next_due < day and private.hh_level(t, day) = 3 and (day - t.next_due) >= greatest(1, private.hh_span(t) / 2),
        'mode', t.mode, 'who', case when t.freq_unit = 'dauer' then private.hh_duty_who(t, day) when t.mode = 'frei' then null else t.assignee end,
        'rooms_total', cardinality(private.hh_scope(t)),
        'rooms_done', (select count(*) from public.hh_task_rooms x where x.task_id = t.id and x.room_id = any(private.hh_scope(t))))
        order by t.next_due, private.hh_level(t, day) desc, t.title)
      from public.hh_tasks t where t.household_id = hid and t.active and t.next_due <= day and (t.freq_unit <> 'dauer' or private.hh_duty_open(t, day))), '[]'),
    -- Zuletzt erledigt: nur heute
    'done_today', coalesce((select jsonb_agg(x order by (x->>'at')::timestamptz desc) from (
        select jsonb_build_object('title', coalesce(t.title, 'Aufgabe'), 'emoji', coalesce(t.emoji, '✓'), 'who', l.user_id, 'at', l.at, 'points', l.points) x
        from public.hh_log l left join public.hh_tasks t on t.id = l.task_id
        where l.household_id = hid and l.kind = 'done' and (l.at at time zone 'Europe/Berlin')::date = day
        order by l.at desc limit 30) y), '[]'),
    -- Erledigte Aufgaben je Wochentag (Mo bis So der laufenden Woche)
    'week', (select jsonb_agg(jsonb_build_object('day', d::date, 'done', (select count(*) from public.hh_log l
        where l.household_id = hid and l.kind = 'done' and (l.at at time zone 'Europe/Berlin')::date = d::date)) order by d)
      from generate_series(wk, wk + 6, interval '1 day') d),
    'machines', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'emoji', m.emoji, 'minutes', m.minutes,
        'place', (select r.name from public.hh_rooms r where r.id = m.room_id),
        'run', (select jsonb_build_object('started_at', r.started_at, 'ends_at', r.ends_at, 'who', r.user_id,
            'status', case when r.ends_at > now() then 'running' else 'ready' end)
          from public.hh_machine_runs r where r.machine_id = m.id and r.finished_at is null and r.ends_at > now() - interval '12 hours'
          order by r.id desc limit 1),
        'last_end', (select max(coalesce(r.finished_at, r.ends_at)) from public.hh_machine_runs r where r.machine_id = m.id and not r.cancelled and r.finished_at is not null))
        order by m.created_at) from public.hh_machines m where m.household_id = hid), '[]'));
end $function$;

CREATE OR REPLACE FUNCTION public.hh_widget(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.hh_device_user(p_token); hid uuid; day date := private.hh_today(); s public.hh_settings;
begin
  select * into s from public.hh_settings where user_id = u;
  hid := coalesce((select household_id from public.hh_members where user_id = u and household_id = s.fav_household),
    (select household_id from public.hh_members where user_id = u order by joined_at limit 1));
  return jsonb_build_object('today', day, 'household', (select jsonb_build_object('id', id, 'name', name, 'emoji', emoji) from public.hh_households where id = hid),
    'remind_at', to_char(coalesce(s.remind_at, '08:00'), 'HH24:MI'), 'evening', coalesce(s.evening, true),
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'emoji', t.emoji, 'level', private.hh_level(t, day),
        'due_in', t.next_due - day, 'mode', t.mode, 'rooms_total', cardinality(private.hh_scope(t)),
        'rooms_done', (select count(*) from public.hh_task_rooms x where x.task_id = t.id and x.room_id = any(private.hh_scope(t)))) order by t.next_due, private.hh_level(t, day) desc, t.title)
      from public.hh_tasks t where t.household_id = hid and t.active and t.next_due <= day and private.hh_mine(t, u)
        and (t.freq_unit <> 'dauer' or (private.hh_duty_open(t, day) and private.hh_duty_who(t, day) = u))), '[]'),
    'done', (select count(*) from public.hh_log l where l.household_id = hid and l.user_id = u and l.kind = 'done' and (l.at at time zone 'Europe/Berlin')::date = day),
    -- Maschinen, die diese Person gestartet hat (fuer die Meldung "fertig"), in allen ihren Haushalten
    'machine_notify', coalesce(s.machine_notify, true),
    'machines', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', m.name, 'emoji', m.emoji,
        'ends_at', (extract(epoch from r.ends_at) * 1000)::bigint, 'status', case when r.ends_at > now() then 'running' else 'ready' end) order by r.ends_at)
      from public.hh_machine_runs r join public.hh_machines m on m.id = r.machine_id
      where r.user_id = u and r.finished_at is null and r.ends_at > now() - interval '12 hours'), '[]'));
end $function$;

revoke all on function private.hh_duty_start(public.hh_tasks, date), private.hh_duty_who(public.hh_tasks, date),
  private.hh_duty_open(public.hh_tasks, date), private.hh_duty_json(public.hh_tasks, date),
  private.hh_task_json(public.hh_tasks, date), private.hh_done_as(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.hh_task_duty(uuid, text, integer, uuid) from public, anon;
grant execute on function public.hh_task_duty(uuid, text, integer, uuid), public.hh_calendar_chores(timestamptz, timestamptz, uuid) to authenticated;
grant execute on function public.hh_dashboard(text), public.hh_widget(text) to anon, authenticated;

notify pgrst, 'reload schema';
