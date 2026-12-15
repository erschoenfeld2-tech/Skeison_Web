-- Haushalt: Rhythmus "Dauernd" (Feedback 09.12./15.12.2026: Spuel-/Waschmaschine mehrmals am Tag, von allen abhakbar)
-- Reihenfolge: nach haushalt_rotation_auswahl.sql und haushalt_dashboard_essen.sql einspielen. Rueckweg: haushalt_dauer_rueckweg.sql
--
-- Was sich aendert:
--   - hh_tasks.freq_unit kennt 'dauer'. So eine Aufgabe bleibt nach dem Abhaken heute faellig (hh_next_due), ihre Stufe steigt
--     nicht (hh_level), und hh_task_json liefert today_n / today_last / today_by (wie oft heute, zuletzt wann und von wem).
--   - Punkte: je Aufgabe und Tag zaehlen die ersten 3 Durchgaenge (alle Mitglieder zusammen), danach 0 Punkte (Statistik zaehlt weiter).
--   - hh_machine_tasks: p_start_days = 0 legt "Anstellen" als dauernd an (Modus "wer Zeit hat"); Starten der Maschine hakt sie jedes Mal ab.
--   - Kalender (hh_calendar_chores) zeigt dauernde Aufgaben nur heute; Wohnzimmer-Ansicht (hh_dashboard) und Widget (hh_widget)
--     fuehren sie nicht unter "offen".
-- Abwaertskompatibel: Solange niemand 'dauer' waehlt (geht erst mit der neuen Seite), verhalten sich alle Funktionen wie bisher.

alter table public.hh_tasks drop constraint if exists hh_tasks_freq_unit_check;
alter table public.hh_tasks add constraint hh_tasks_freq_unit_check check (freq_unit in ('tag', 'woche', 'monat', 'einmal', 'dauer'));

CREATE OR REPLACE FUNCTION private.hh_next_due(t hh_tasks, p_from date)
 RETURNS date
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare d date; i integer;
begin
  if t.freq_unit = 'dauer' then return p_from; end if;     -- dauernd: bleibt heute faellig
  if t.freq_unit = 'tag' then return p_from + t.freq_n; end if;
  if t.freq_unit = 'monat' then return (p_from + make_interval(months => t.freq_n))::date; end if;
  if t.freq_unit = 'woche' and t.weekdays > 0 then
    -- naechster eingestellter Wochentag nach p_from; bei "alle n Wochen" erst in der n-ten Woche
    d := p_from + 1 + 7 * (t.freq_n - 1);
    for i in 0..6 loop
      if (t.weekdays & (1 << (extract(isodow from d + i)::int - 1))) > 0 then return d + i; end if;
    end loop;
  end if;
  return p_from + 7 * t.freq_n;      -- woche ohne feste Tage; einmal wird nach dem Erledigen ohnehin beendet
end $function$;

CREATE OR REPLACE FUNCTION private.hh_span(t hh_tasks)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case t.freq_unit when 'dauer' then 1 when 'tag' then t.freq_n when 'woche' then 7 * t.freq_n when 'monat' then 30 * t.freq_n else 4 end;
$function$;

CREATE OR REPLACE FUNCTION private.hh_level(t hh_tasks, p_day date)
 RETURNS smallint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case when t.freq_unit = 'dauer' then t.effort else least(3, t.effort + greatest(0, (p_day - t.next_due) / greatest(1, private.hh_span(t) / 2)))::smallint end;
$function$;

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
        'today_cap', 3)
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
      and (l.at at time zone 'Europe/Berlin')::date = day) >= 3 then 0 else lvl end;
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
        who := case when t.mode = 'frei' then null when t.mode = 'rotation' and t.rot_every = 'done' then cur else private.hh_who_on(t, d) end;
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

CREATE OR REPLACE FUNCTION public.hh_machine_tasks(p_machine uuid, p_start_days integer, p_unload boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid(); m public.hh_machines; tid uuid; running boolean; endd date;
begin
  select * into m from public.hh_machines where id = p_machine;
  if m.id is null or private.hh_role(m.household_id, me) is null then raise exception 'forbidden'; end if;
  -- p_start_days = 0: dauernd (mehrmals taeglich, alle duerfen)
  if p_start_days is not null and (p_start_days < 0 or p_start_days > 60) then raise exception 'invalid'; end if;
  -- anstellen
  select id into tid from public.hh_tasks where machine_id = m.id and machine_kind = 'start' and active order by created_at limit 1;
  if p_start_days is null then
    update public.hh_tasks set machine_id = null, machine_kind = '', active = false, updated_at = now() where machine_id = m.id and machine_kind = 'start';
  elsif tid is null then
    insert into public.hh_tasks (household_id, title, emoji, area, effort, freq_unit, freq_n, mode, created_by, machine_id, machine_kind, room_id, floor_id)
      values (m.household_id, left(m.name || ' anstellen', 60), m.emoji, '', 1, case when p_start_days = 0 then 'dauer' else 'tag' end, greatest(1, p_start_days),
        case when p_start_days = 0 then 'frei' else 'rotation' end, me, m.id, 'start',
        m.room_id, (select floor_id from public.hh_rooms where id = m.room_id)) returning id into tid;
    perform private.hh_reassign(tid);
  else
    update public.hh_tasks set freq_unit = case when p_start_days = 0 then 'dauer' else 'tag' end, freq_n = greatest(1, p_start_days),
      mode = case when p_start_days = 0 then 'frei' when freq_unit = 'dauer' then 'rotation' else mode end,
      next_due = case when p_start_days = 0 then least(next_due, private.hh_today()) else next_due end, updated_at = now() where id = tid;
    perform private.hh_reassign(tid);
  end if;
  -- ausraeumen
  select id into tid from public.hh_tasks where machine_id = m.id and machine_kind = 'unload' order by created_at limit 1;
  if not coalesce(p_unload, false) then
    update public.hh_tasks set machine_id = null, machine_kind = '', active = false, updated_at = now() where machine_id = m.id and machine_kind = 'unload';
  elsif tid is null then
    select r.ends_at > now() - interval '12 hours', (r.ends_at at time zone 'Europe/Berlin')::date into running, endd
      from public.hh_machine_runs r where r.machine_id = m.id and r.finished_at is null order by r.id desc limit 1;
    insert into public.hh_tasks (household_id, title, emoji, area, effort, freq_unit, freq_n, mode, created_by, machine_id, machine_kind, active, next_due, room_id, floor_id)
      values (m.household_id, left(m.name || ' ausräumen', 60), m.emoji, '', 1, 'einmal', 1, 'rotation', me, m.id, 'unload', coalesce(running, false),
        coalesce(endd, private.hh_today()), m.room_id, (select floor_id from public.hh_rooms where id = m.room_id)) returning id into tid;
    perform private.hh_reassign(tid);
  end if;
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
        'mode', t.mode, 'who', case when t.mode = 'frei' then null else t.assignee end,
        'rooms_total', cardinality(private.hh_scope(t)),
        'rooms_done', (select count(*) from public.hh_task_rooms x where x.task_id = t.id and x.room_id = any(private.hh_scope(t))))
        order by t.next_due, private.hh_level(t, day) desc, t.title)
      from public.hh_tasks t where t.household_id = hid and t.active and t.next_due <= day and t.freq_unit <> 'dauer'), '[]'),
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
      from public.hh_tasks t where t.household_id = hid and t.active and t.next_due <= day and t.freq_unit <> 'dauer' and private.hh_mine(t, u)), '[]'),
    'done', (select count(*) from public.hh_log l where l.household_id = hid and l.user_id = u and l.kind = 'done' and (l.at at time zone 'Europe/Berlin')::date = day),
    -- Maschinen, die diese Person gestartet hat (fuer die Meldung "fertig"), in allen ihren Haushalten
    'machine_notify', coalesce(s.machine_notify, true),
    'machines', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', m.name, 'emoji', m.emoji,
        'ends_at', (extract(epoch from r.ends_at) * 1000)::bigint, 'status', case when r.ends_at > now() then 'running' else 'ready' end) order by r.ends_at)
      from public.hh_machine_runs r join public.hh_machines m on m.id = r.machine_id
      where r.user_id = u and r.finished_at is null and r.ends_at > now() - interval '12 hours'), '[]'));
end $function$;

grant execute on function public.hh_machine_tasks(uuid, integer, boolean), public.hh_calendar_chores(timestamptz, timestamptz, uuid) to authenticated;
grant execute on function public.hh_dashboard(text), public.hh_widget(text) to anon, authenticated;

notify pgrst, 'reload schema';
