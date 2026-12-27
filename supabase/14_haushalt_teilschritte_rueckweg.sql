-- Rueckweg zu 14_haushalt_teilschritte.sql: Funktionen wie in haushalt_pflicht.sql / haushalt_dauer.sql, Teilschritte loeschen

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
        -- Durchgaenge von heute (neueste zuletzt) fuer den Reiter "Dauer"
        'today_log', coalesce((select jsonb_agg(jsonb_build_object('user', y.user_id, 'at', y.at) order by y.at) from (select l3.user_id, l3.at from public.hh_log l3
          where l3.task_id = t.id and l3.kind = 'done' and (l3.at at time zone 'Europe/Berlin')::date = p_day order by l3.id desc limit 4) y), '[]'))
      || private.hh_duty_json(t, p_day)
      from public.hh_log l where l.task_id = t.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin')::date = p_day) else '{}'::jsonb end;
$function$;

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

drop function if exists public.hh_steps_save(uuid, jsonb);
drop function if exists public.hh_step_set(uuid, boolean);
drop function if exists private.hh_urgent(public.hh_tasks, date);
drop table if exists public.hh_task_steps;

notify pgrst, 'reload schema';
