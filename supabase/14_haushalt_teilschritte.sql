-- Haushalt: abhakbare Teilschritte je Aufgabe und neue Regel fuer 1-Punkt-Aufgaben. Nach haushalt_pflicht.sql einspielen,
-- beliebig oft wiederholbar, abwaertskompatibel (die alte Seite uebersieht 'steps'). Rueckweg: 14_haushalt_teilschritte_rueckweg.sql
--   - Teilschritte sind nur ein Leitfaden: keine Punkte, kein Abschluss. Haekchen gelten bis zum naechsten Erledigen
--     (Vergleich mit last_done_at, dadurch bringt "Rueckgaengig" sie zurueck).
--   - 1-Punkt-Aufgaben: 2 Punkte erst ab max(2 Tage, halber Rhythmus) Verzug, nie mehr. 2 und 3 Punkte unveraendert.
--     "dringend" kommt bei 1 Punkt nach einem ganzen Rhythmus (wie bisher die dritte Stufe), nur als Hinweis.

create table if not exists public.hh_task_steps (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.hh_tasks on delete cascade,
  pos smallint not null default 0,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  done_at timestamptz,
  done_by uuid references public.wl_profiles on delete set null
);
create index if not exists hh_task_steps_task on public.hh_task_steps (task_id, pos);
create index if not exists hh_task_steps_done_by on public.hh_task_steps (done_by);
alter table public.hh_task_steps enable row level security;
revoke all on public.hh_task_steps from anon, authenticated;

create or replace function private.hh_level(t public.hh_tasks, p_day date) returns smallint language sql immutable set search_path = '' as $$
  select case
    when t.freq_unit = 'dauer' then t.effort
    when t.effort = 1 then (case when p_day - t.next_due >= greatest(2, private.hh_span(t) / 2) then 2 else 1 end)::smallint
    else least(3, t.effort + greatest(0, (p_day - t.next_due) / greatest(1, private.hh_span(t) / 2)))::smallint end;
$$;

create or replace function private.hh_urgent(t public.hh_tasks, p_day date) returns boolean language sql immutable set search_path = '' as $$
  select t.next_due < p_day and case
    when t.effort = 1 and t.freq_unit <> 'dauer' then p_day - t.next_due >= 2 * greatest(1, private.hh_span(t) / 2)
    else private.hh_level(t, p_day) = 3 and p_day - t.next_due >= greatest(1, private.hh_span(t) / 2) end;
$$;

-- Liste einer Aufgabe speichern: [{id?, title}] in der gewuenschten Reihenfolge; bekannte id behaelt ihr Haekchen
create or replace function public.hh_steps_save(p_task uuid, p_steps jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare hid uuid; x jsonb; n integer := 0; sid uuid; txt text; keep uuid[] := '{}';
begin
  select household_id into hid from public.hh_tasks where id = p_task and active for update;
  if hid is null or private.hh_role(hid, auth.uid()) is null then raise exception 'forbidden'; end if;
  if jsonb_typeof(p_steps) is distinct from 'array' or jsonb_array_length(p_steps) > 20 then raise exception 'bad_steps'; end if;
  for x in select * from jsonb_array_elements(p_steps) loop
    txt := btrim(coalesce(x->>'title', ''));
    if char_length(txt) not between 1 and 80 then raise exception 'bad_steps'; end if;
    n := n + 1;
    sid := null;
    update public.hh_task_steps set title = txt, pos = n where id = nullif(x->>'id', '')::uuid and task_id = p_task and not id = any(keep) returning id into sid;
    if sid is null then insert into public.hh_task_steps (task_id, pos, title) values (p_task, n, txt) returning id into sid; end if;
    keep := keep || sid;
  end loop;
  delete from public.hh_task_steps where task_id = p_task and not id = any(keep);
end $$;

create or replace function public.hh_step_set(p_step uuid, p_done boolean) returns void language plpgsql security definer set search_path = '' as $$
declare hid uuid;
begin
  select t.household_id into hid from public.hh_task_steps s join public.hh_tasks t on t.id = s.task_id where s.id = p_step and t.active;
  if hid is null or private.hh_role(hid, auth.uid()) is null then raise exception 'forbidden'; end if;
  update public.hh_task_steps set done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end where id = p_step;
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
    'urgent', private.hh_urgent(t, p_day),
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
      from public.hh_log l where l.task_id = t.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin')::date = p_day) else '{}'::jsonb end
  -- Teilschritte: abgehakt gilt nur, was nach dem letzten Erledigen angehakt wurde
  || jsonb_build_object('steps', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title,
        'done', coalesce(s.done_at > coalesce(t.last_done_at, '-infinity'::timestamptz), false), 'by', s.done_by) order by s.pos, s.id)
      from public.hh_task_steps s where s.task_id = t.id), '[]'));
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
        'urgent', private.hh_urgent(t, day),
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

revoke all on function private.hh_level(public.hh_tasks, date), private.hh_urgent(public.hh_tasks, date), private.hh_task_json(public.hh_tasks, date) from public, anon, authenticated;
revoke all on function public.hh_steps_save(uuid, jsonb), public.hh_step_set(uuid, boolean) from public, anon;
grant execute on function public.hh_steps_save(uuid, jsonb), public.hh_step_set(uuid, boolean) to authenticated;
grant execute on function public.hh_dashboard(text) to anon, authenticated;

notify pgrst, 'reload schema';
