-- Rueckweg zu haushalt_rhythmus.sql: alles Neue entfernen, die ersetzten Funktionen wie in haushalt.sql.
-- Achtung: Aufgaben mit mode = 'plan' werden zu 'fest' (Person bleibt), Zeit-Rotationen zu normalen Rotationen,
-- Maschinen-Aufgaben zu normalen Aufgaben; die Kalender-Gruppen bleiben als normale Gruppen bestehen.
update public.hh_tasks set mode = 'fest' where mode = 'plan';
update public.hh_tasks set active = false where machine_kind = 'unload' and not active;
drop trigger if exists hh_members_pool on public.hh_members;
drop trigger if exists hh_group_members_pool on public.hh_group_members;
drop trigger if exists hh_members_cal_invite on public.hh_members;
drop function if exists public.hh_machine_tasks(uuid, integer, boolean), public.hh_calendar_group(uuid), public.hh_calendar_hint(uuid, boolean),
  public.hh_calendar_suggestions(), public.hh_calendar_chores(timestamptz, timestamptz, uuid);

create or replace function private.hh_pool(t public.hh_tasks) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.user_id order by m.joined_at, m.user_id), '{}') from public.hh_members m
  where m.household_id = t.household_id
    and (t.group_id is null or exists (select 1 from public.hh_group_members g where g.group_id = t.group_id and g.user_id = m.user_id));
$$;

create or replace function private.hh_task_json(t public.hh_tasks, p_day date) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'title', t.title, 'emoji', t.emoji, 'area', t.area, 'note', t.note, 'effort', t.effort,
    'freq_unit', t.freq_unit, 'freq_n', t.freq_n, 'weekdays', t.weekdays, 'mode', t.mode, 'group_id', t.group_id,
    'assignee', t.assignee, 'next_due', t.next_due, 'due_in', t.next_due - p_day, 'level', private.hh_level(t, p_day),
    'urgent', t.next_due < p_day and private.hh_level(t, p_day) = 3 and (p_day - t.next_due) >= greatest(1, private.hh_span(t) / 2),
    'last_done_at', t.last_done_at, 'last_done_by', t.last_done_by, 'active', t.active,
    'next_after', case when t.mode = 'rotation' then private.hh_after(t, t.assignee) end,
    'floor_id', t.floor_id, 'room_id', t.room_id, 'split', t.split, 'rooms', to_jsonb(private.hh_scope(t)),
    'rooms_done', coalesce((select jsonb_agg(jsonb_build_object('room', x.room_id, 'user', x.user_id) order by x.at) from public.hh_task_rooms x
      where x.task_id = t.id and x.room_id = any(private.hh_scope(t))), '[]'));
$$;

create or replace function private.hh_machine_json(m public.hh_machines) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'name', m.name, 'emoji', m.emoji, 'minutes', m.minutes, 'room_id', m.room_id,
    'run', (select jsonb_build_object('id', r.id, 'user', r.user_id, 'started_at', r.started_at, 'ends_at', r.ends_at,
        'status', case when r.ends_at > now() then 'running' else 'ready' end)
      from public.hh_machine_runs r where r.machine_id = m.id and r.finished_at is null and r.ends_at > now() - interval '12 hours'
      order by r.id desc limit 1));
$$;

create or replace function public.hh_state(p_household uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); hid uuid; day date := private.hh_today(); wk date := date_trunc('week', private.hh_today())::date; s public.hh_settings;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into s from public.hh_settings where user_id = me;
  hid := coalesce(
    (select household_id from public.hh_members where user_id = me and household_id = p_household),
    (select household_id from public.hh_members where user_id = me and household_id = s.fav_household),
    (select household_id from public.hh_members where user_id = me order by joined_at limit 1));
  return jsonb_build_object(
    'me', me, 'today', day, 'household', hid,
    'profile', (select jsonb_build_object('name', name, 'avatar', avatar, 'color', color) from public.wl_profiles where id = me),
    'settings', jsonb_build_object('fav', s.fav_household, 'remind_at', to_char(coalesce(s.remind_at, '08:00'), 'HH24:MI'), 'evening', coalesce(s.evening, true), 'machine_notify', coalesce(s.machine_notify, true)),
    'households', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'emoji', h.emoji, 'role', m.role,
        'members', (select count(*) from public.hh_members x where x.household_id = h.id),
        'open', (select count(*) from public.hh_tasks t where t.household_id = h.id and t.active and t.next_due <= day and private.hh_mine(t, me)))
        order by m.joined_at) from public.hh_members m join public.hh_households h on h.id = m.household_id where m.user_id = me), '[]'),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'avatar', p.avatar, 'color', p.color, 'role', m.role,
        'points', (select coalesce(sum(l.points), 0) from public.hh_log l where l.household_id = hid and l.user_id = p.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin') >= wk),
        'done', (select count(*) from public.hh_log l where l.household_id = hid and l.user_id = p.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin') >= wk))
        order by m.joined_at) from public.hh_members m join public.wl_profiles p on p.id = m.user_id where m.household_id = hid), '[]'),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji,
        'members', coalesce((select jsonb_agg(gm.user_id) from public.hh_group_members gm where gm.group_id = g.id), '[]')) order by g.created_at)
        from public.hh_groups g where g.household_id = hid), '[]'),
    'tasks', coalesce((select jsonb_agg(private.hh_task_json(t, day) order by t.next_due, t.title) from public.hh_tasks t where t.household_id = hid and t.active), '[]'),
    'log', coalesce((select jsonb_agg(x order by (x->>'at')::timestamptz desc, (x->>'id')::bigint desc) from (
        select jsonb_build_object('id', l.id, 'task', l.task_id, 'title', t.title, 'emoji', t.emoji, 'user', l.user_id, 'kind', l.kind,
          'points', l.points, 'level', l.level, 'at', l.at) x
        from public.hh_log l left join public.hh_tasks t on t.id = l.task_id where l.household_id = hid order by l.at desc, l.id desc limit 40) y), '[]'),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('name', d.name, 'created_at', d.created_at, 'last_seen', d.last_seen, 'id', left(d.token_hash, 12))
        order by d.created_at) from public.hh_devices d where d.user_id = me), '[]'),
    'show_winner', (select show_winner from public.hh_households where id = hid),
    'floors', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'emoji', f.emoji, 'sort', f.sort,
        'rooms', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'emoji', r.emoji, 'kind', r.kind, 'x', r.x, 'y', r.y, 'w', r.w, 'h', r.h)
          order by r.y, r.x) from public.hh_rooms r where r.floor_id = f.id), '[]')) order by f.sort) from public.hh_floors f where f.household_id = hid), '[]'),
    'machines', coalesce((select jsonb_agg(private.hh_machine_json(m) order by m.created_at) from public.hh_machines m where m.household_id = hid), '[]'),
    'stats', case when hid is not null then private.hh_stats(hid, me) end);
end $$;

create or replace function public.hh_task_save(p_household uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t public.hh_tasks; tid uuid := nullif(p->>'id', '')::uuid; grp uuid := nullif(p->>'group_id', '')::uuid;
  who uuid := nullif(p->>'assignee', '')::uuid; flo uuid := nullif(p->>'floor_id', '')::uuid; roo uuid := nullif(p->>'room_id', '')::uuid;
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if grp is not null and not exists (select 1 from public.hh_groups where id = grp and household_id = p_household) then raise exception 'bad_group'; end if;
  if who is not null and private.hh_role(p_household, who) is null then raise exception 'bad_assignee'; end if;
  -- Ort: ein Raum bestimmt auch die Etage; raumweise abhaken nur ohne einzelnen Raum
  if roo is not null then
    select floor_id into flo from public.hh_rooms where id = roo and household_id = p_household;
    if flo is null then raise exception 'bad_room'; end if;
  elsif flo is not null and not exists (select 1 from public.hh_floors where id = flo and household_id = p_household) then raise exception 'bad_floor'; end if;
  if tid is null then
    if (select count(*) from public.hh_tasks where household_id = p_household and active) >= 200 then raise exception 'too_many'; end if;
    insert into public.hh_tasks (household_id, title, created_by) values (p_household, btrim(coalesce(p->>'title', '')), me) returning * into t;
  else
    select * into t from public.hh_tasks where id = tid and household_id = p_household for update;
    if not found then raise exception 'not_found'; end if;
  end if;
  update public.hh_tasks set
    title = btrim(coalesce(p->>'title', title)),
    emoji = coalesce(nullif(p->>'emoji', ''), emoji),
    area = btrim(coalesce(p->>'area', area)),
    note = btrim(coalesce(p->>'note', note)),
    effort = coalesce((p->>'effort')::smallint, effort),
    freq_unit = coalesce(p->>'freq_unit', freq_unit),
    freq_n = coalesce((p->>'freq_n')::smallint, freq_n),
    weekdays = coalesce((p->>'weekdays')::smallint, weekdays),
    mode = coalesce(p->>'mode', mode),
    group_id = case when p ? 'group_id' then grp else group_id end,
    assignee = case when p ? 'assignee' then who else assignee end,
    next_due = coalesce(nullif(p->>'due', '')::date, next_due),
    floor_id = case when p ? 'floor_id' or p ? 'room_id' then flo else floor_id end,
    room_id = case when p ? 'room_id' or p ? 'floor_id' then roo else room_id end,
    split = case when p ? 'split' then coalesce((p->>'split')::boolean, false) and roo is null
      else split and (case when p ? 'room_id' or p ? 'floor_id' then roo else room_id end) is null end,
    updated_at = now()
  where id = t.id returning * into t;
  -- rotation ohne (passende) Person: die erste aus dem Kreis; frei: niemand fest
  if t.mode = 'rotation' and (t.assignee is null or not (t.assignee = any(private.hh_pool(t)))) then
    update public.hh_tasks set assignee = private.hh_after(t, null) where id = t.id;
  elsif t.mode = 'frei' and t.assignee is not null then
    update public.hh_tasks set assignee = null where id = t.id;
  end if;
  return t.id;
end $$;

create or replace function private.hh_done_as(p_task uuid, p_user uuid, p_by uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare t public.hh_tasks; day date := private.hh_today(); lvl smallint; lid bigint;
begin
  select * into t from public.hh_tasks where id = p_task and active for update;
  if not found or private.hh_role(t.household_id, p_by) is null then raise exception 'forbidden'; end if;
  if p_user is distinct from p_by and private.hh_role(t.household_id, p_user) is null then raise exception 'bad_user'; end if;
  lvl := private.hh_level(t, day);
  insert into public.hh_log (task_id, household_id, user_id, kind, level, points, prev_due, prev_assignee)
    values (t.id, t.household_id, p_user, 'done', lvl, lvl, t.next_due, t.assignee) returning id into lid;
  update public.hh_tasks set last_done_at = now(), last_done_by = p_user, updated_at = now(),
    active = t.freq_unit <> 'einmal',
    next_due = private.hh_next_due(t, greatest(day, least(t.next_due, day))),
    assignee = case when t.mode = 'rotation' then private.hh_after(t, coalesce(t.assignee, p_user)) else t.assignee end
  where id = t.id;
  delete from public.hh_task_rooms where task_id = t.id;
  return lid;
end $$;

create or replace function public.hh_machine_start(p_machine uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m public.hh_machines; rid bigint;
begin
  select * into m from public.hh_machines where id = p_machine;
  if m.id is null or private.hh_role(m.household_id, me) is null then raise exception 'forbidden'; end if;
  update public.hh_machine_runs set finished_at = ends_at where machine_id = m.id and finished_at is null and ends_at <= now();
  if exists (select 1 from public.hh_machine_runs where machine_id = m.id and finished_at is null) then raise exception 'machine_running'; end if;
  insert into public.hh_machine_runs (machine_id, household_id, user_id, ends_at) values (m.id, m.household_id, me, now() + make_interval(mins => m.minutes))
    returning id into rid;
  return rid;
end $$;

create or replace function public.hh_machine_finish(p_run bigint, p_cancel boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare hid uuid := (select household_id from public.hh_machine_runs where id = p_run);
begin
  if private.hh_role(hid, auth.uid()) is null then raise exception 'forbidden'; end if;
  update public.hh_machine_runs set finished_at = least(now(), ends_at), cancelled = coalesce(p_cancel, false) where id = p_run and finished_at is null;
end $$;

drop function if exists private.hh_reassign(uuid), private.hh_pool_changed(), private.hh_member_cal_invite(), private.hh_cal_info(uuid, uuid);
drop function if exists private.hh_who_on(public.hh_tasks, date);
drop table if exists public.hh_task_slots;
alter table public.hh_tasks drop constraint if exists hh_tasks_mode_check;
alter table public.hh_tasks add constraint hh_tasks_mode_check check (mode in ('fest', 'rotation', 'frei'));
drop index if exists public.hh_tasks_machine;
alter table public.hh_tasks drop column if exists rot_order, drop column if exists rot_every, drop column if exists rot_n, drop column if exists rot_start,
  drop column if exists rot_first, drop column if exists machine_id, drop column if exists machine_kind;
alter table public.hh_households drop column if exists grp_group;
alter table public.hh_members drop column if exists cal_hint_off;
