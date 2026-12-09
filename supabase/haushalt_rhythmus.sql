-- Haushalt: Rhythmen und Zuweisung, Maschinen-Aufgaben, Haushalts-Gruppe im Kalender.
-- Reihenfolge: nach haushalt.sql und gruppen_kalender.sql. Additiv und mehrfach ausfuehrbar (if not exists / or replace).
-- Abwaertskompatibel: Alte Aufgaben behalten ihr Verhalten (rot_every = 'done', keine Slots, keine Maschine); die alte
-- Seite und das Widget der App laufen mit den ersetzten Funktionen weiter (gleiche Signaturen, nur zusaetzliche Felder).
-- Rueckweg: haushalt_rhythmus_rueckweg.sql.
--
-- 1) Rotation mit eigener Reihenfolge (hh_tasks.rot_order) und Wechsel-Art (rot_every):
--      done   nach jedem Erledigen ist die naechste Person dran (wie bisher)
--      tage   alle rot_n Tage jemand anderes, gezaehlt ab rot_start (dort ist rot_first dran)
--      wochen alle rot_n Wochen jemand anderes, Wechsel immer zum Wochenbeginn (Montag)
--    Bei tage/wochen gehoert jeder Termin der Person, die an seinem Faelligkeitstag dran ist (private.hh_who_on).
-- 2) Rhythmus je Person: mode = 'plan' mit Eintraegen in hh_task_slots (Wochentage + Person oder leer = abwechselnd).
--    Beispiel: Mo/Mi/Fr Anna, Di/Do Ben, Sa/So abwechselnd (wechselt woechentlich, beide Tage eines Wochenendes dieselbe
--    Person). Die Aufgabe ist dann woechentlich an der Vereinigung aller Tage faellig.
-- 3) Maschinen-Aufgaben: hh_tasks.machine_id/machine_kind. 'start' = "anstellen" im eigenen Rhythmus (wird beim Starten
--    des Timers automatisch abgehakt, wenn sie faellig ist), 'unload' = "ausraeumen, wenn fertig": wartet (active = false),
--    bis die Maschine gestartet wird, ist dann am Tag des Timer-Endes faellig; Abhaken beendet den Lauf, "Ausgeraeumt" an
--    der Maschine hakt sie ab, "Abbrechen" laesst sie wieder warten. Zuweisung wie jede Aufgabe (1 und 2).
-- 4) Kalender: hh_households.grp_group verknuepft einen Haushalt mit einer Gruppe des Gruppen-Kalenders. Vorschlag statt
--    Zwang: hh_calendar_group legt die Gruppe an (Aufrufer Admin, die anderen nur eingeladen; wer spaeter dem Haushalt
--    beitritt, wird ebenfalls eingeladen). hh_calendar_chores liefert kommende Aufgaben als virtuelle Termine (keine Kopien)
--    fuer hoechstens 60 Tage, nur fuer Personen, die im Haushalt UND Mitglied der Gruppe sind. Geburtstage kommen ueber
--    die Gruppe von selbst (grp_calendar, private.grp_bday_visible). Hinweis je Person ausblendbar (hh_members.cal_hint_off).

-- ---------------------------------------------------------------------------------------------------------- Spalten
alter table public.hh_tasks add column if not exists rot_order uuid[] not null default '{}';
alter table public.hh_tasks add column if not exists rot_every text not null default 'done' check (rot_every in ('done', 'tage', 'wochen'));
alter table public.hh_tasks add column if not exists rot_n smallint not null default 1 check (rot_n between 1 and 52);
alter table public.hh_tasks add column if not exists rot_start date;
alter table public.hh_tasks add column if not exists rot_first uuid references public.wl_profiles on delete set null;
alter table public.hh_tasks add column if not exists machine_id uuid references public.hh_machines on delete set null;
alter table public.hh_tasks add column if not exists machine_kind text not null default '' check (machine_kind in ('', 'start', 'unload'));
alter table public.hh_tasks drop constraint if exists hh_tasks_mode_check;
alter table public.hh_tasks add constraint hh_tasks_mode_check check (mode in ('fest', 'rotation', 'frei', 'plan'));
create index if not exists hh_tasks_machine on public.hh_tasks (machine_id) where machine_id is not null;

alter table public.hh_households add column if not exists grp_group uuid references public.grp_groups on delete set null;
alter table public.hh_members add column if not exists cal_hint_off boolean not null default false;

create table if not exists public.hh_task_slots (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.hh_tasks on delete cascade,
  weekdays smallint not null check (weekdays between 1 and 127),             -- Bit 0 = Mo ... Bit 6 = So
  user_id uuid references public.wl_profiles on delete set null,              -- leer: abwechselnd (woechentlich im Kreis)
  sort smallint not null default 0
);
create index if not exists hh_task_slots_task on public.hh_task_slots (task_id, sort);
alter table public.hh_task_slots enable row level security;
revoke all on public.hh_task_slots from anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------- Hilfen
-- Kreis einer Aufgabe: Mitglieder der Gruppe oder des Haushalts; eigene Reihenfolge (rot_order) zuerst, Rest nach Beitritt
create or replace function private.hh_pool(t public.hh_tasks) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.user_id order by coalesce(array_position(t.rot_order, m.user_id), 100000), m.joined_at, m.user_id), '{}')
  from public.hh_members m
  where m.household_id = t.household_id
    and (t.group_id is null or exists (select 1 from public.hh_group_members g where g.group_id = t.group_id and g.user_id = m.user_id));
$$;

-- Wer ist am Tag p_day dran? Fuer Rotation nach Zeit und Plan berechnet, sonst die eingetragene Person
create or replace function private.hh_who_on(t public.hh_tasks, p_day date) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare pool uuid[] := private.hh_pool(t); n integer := coalesce(array_length(pool, 1), 0); s public.hh_task_slots; k integer; i integer;
  anchor date := coalesce(t.rot_start, t.next_due, p_day);
begin
  if t.mode = 'plan' then
    if n = 0 or p_day is null then return null; end if;
    select * into s from public.hh_task_slots where task_id = t.id and (weekdays & (1 << (extract(isodow from p_day)::int - 1))) > 0 order by sort limit 1;
    if not found then return null; end if;
    if s.user_id is not null then return case when s.user_id = any(pool) then s.user_id end; end if;
    k := ((date_trunc('week', p_day)::date - date_trunc('week', anchor)::date) / 7);
  elsif t.mode = 'rotation' and t.rot_every = 'tage' then
    if n = 0 or p_day is null then return null; end if;
    k := floor((p_day - anchor)::numeric / greatest(1, t.rot_n));
  elsif t.mode = 'rotation' and t.rot_every = 'wochen' then
    if n = 0 or p_day is null then return null; end if;
    k := floor(((date_trunc('week', p_day)::date - date_trunc('week', anchor)::date) / 7)::numeric / greatest(1, t.rot_n));
  else
    return t.assignee;
  end if;
  i := coalesce(array_position(pool, t.rot_first), 1) - 1;
  return pool[(((i + k) % n) + n) % n + 1];
end $$;

-- Person neu bestimmen (nach Aenderungen am Kreis, an der Aufgabe oder am Termin)
create or replace function private.hh_reassign(p_task uuid) returns void language plpgsql security definer set search_path = '' as $$
declare t public.hh_tasks;
begin
  select * into t from public.hh_tasks where id = p_task;
  if not found then return; end if;
  if t.mode = 'plan' or (t.mode = 'rotation' and t.rot_every <> 'done') then
    update public.hh_tasks set assignee = private.hh_who_on(t, t.next_due) where id = t.id;
  elsif t.mode = 'rotation' and (t.assignee is null or not (t.assignee = any(private.hh_pool(t)))) then
    update public.hh_tasks set assignee = private.hh_after(t, null) where id = t.id;
  end if;
end $$;

-- Kreis aendert sich (jemand verlaesst den Haushalt oder eine Gruppe): berechnete Zuteilungen nachziehen
create or replace function private.hh_pool_changed() returns trigger language plpgsql security definer set search_path = '' as $$
declare hid uuid; gid uuid;
begin
  if tg_table_name = 'hh_members' then hid := coalesce(new.household_id, old.household_id);
  else gid := coalesce(new.group_id, old.group_id); end if;
  perform private.hh_reassign(t.id) from public.hh_tasks t
    where (t.household_id = hid or t.group_id = gid) and (t.mode = 'plan' or (t.mode = 'rotation' and t.rot_every <> 'done'));
  return null;
end $$;
drop trigger if exists hh_members_pool on public.hh_members;
create trigger hh_members_pool after insert or delete on public.hh_members for each row execute function private.hh_pool_changed();
drop trigger if exists hh_group_members_pool on public.hh_group_members;
create trigger hh_group_members_pool after insert or delete on public.hh_group_members for each row execute function private.hh_pool_changed();

-- Wer dem Haushalt beitritt, bekommt eine Einladung in die verknuepfte Kalender-Gruppe (annehmen muss er selbst)
create or replace function private.hh_member_cal_invite() returns trigger language plpgsql security definer set search_path = '' as $$
declare g uuid := (select grp_group from public.hh_households where id = new.household_id);
begin
  if g is not null then
    insert into public.grp_members (group_id, user_id, role, status, invited_by)
      values (g, new.user_id, 'member', 'invited', (select created_by from public.grp_groups where id = g))
      on conflict (group_id, user_id) do nothing;
  end if;
  return null;
end $$;
drop trigger if exists hh_members_cal_invite on public.hh_members;
create trigger hh_members_cal_invite after insert on public.hh_members for each row execute function private.hh_member_cal_invite();

-- ---------------------------------------------------------------------------------------------------------- Lesen
create or replace function private.hh_task_json(t public.hh_tasks, p_day date) returns jsonb language sql stable security definer set search_path = '' as $$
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
      where r.machine_id = t.machine_id and r.finished_at is null order by r.id desc limit 1) end);
$$;

create or replace function private.hh_machine_json(m public.hh_machines) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'name', m.name, 'emoji', m.emoji, 'minutes', m.minutes, 'room_id', m.room_id,
    'run', (select jsonb_build_object('id', r.id, 'user', r.user_id, 'started_at', r.started_at, 'ends_at', r.ends_at,
        'status', case when r.ends_at > now() then 'running' else 'ready' end)
      from public.hh_machine_runs r where r.machine_id = m.id and r.finished_at is null and r.ends_at > now() - interval '12 hours'
      order by r.id desc limit 1),
    'start_task', (select jsonb_build_object('id', t.id, 'freq_n', t.freq_n, 'freq_unit', t.freq_unit) from public.hh_tasks t
      where t.machine_id = m.id and t.machine_kind = 'start' and t.active order by t.created_at limit 1),
    'unload_task', (select jsonb_build_object('id', t.id, 'waiting', not t.active) from public.hh_tasks t
      where t.machine_id = m.id and t.machine_kind = 'unload' order by t.created_at limit 1));
$$;

-- hh_state wie in haushalt.sql, dazu 'waiting' (Ausraeum-Aufgaben, die auf ihre Maschine warten) und 'calendar'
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
    'waiting', coalesce((select jsonb_agg(private.hh_task_json(t, day) order by t.title) from public.hh_tasks t
      where t.household_id = hid and not t.active and t.machine_kind = 'unload' and t.machine_id is not null), '[]'),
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
    'stats', case when hid is not null then private.hh_stats(hid, me) end,
    'calendar', case when hid is not null then private.hh_cal_info(hid, me) end);
end $$;

-- Kalender-Stand eines Haushalts fuer eine Person: verknuepfte Gruppe, eigener Status darin, Vorschlag anzeigen?
create or replace function private.hh_cal_info(hid uuid, me uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('group', g.id, 'group_name', g.name,
    'status', (select gm.status from public.grp_members gm where gm.group_id = g.id and gm.user_id = me),
    'hint_off', coalesce((select cal_hint_off from public.hh_members where household_id = hid and user_id = me), false),
    'members', (select count(*) from public.hh_members where household_id = hid))
  from public.hh_households h left join public.grp_groups g on g.id = h.grp_group where h.id = hid;
$$;

-- ---------------------------------------------------------------------------------------------------------- Aufgaben
-- hh_task_save wie in haushalt.sql, dazu (alles optional, alte Aufrufe aendern nichts daran):
--   rot_order (uuid[]), rot_every ('done'|'tage'|'wochen'), rot_n, rot_first (wer am Starttag dran ist), rot_start (Datum),
--   mode 'plan' mit slots: [{ weekdays: Bitmaske, user: uuid oder null fuer abwechselnd }] (Tage duerfen sich nicht ueberschneiden)
create or replace function public.hh_task_save(p_household uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t public.hh_tasks; tid uuid := nullif(p->>'id', '')::uuid; grp uuid := nullif(p->>'group_id', '')::uuid;
  who uuid := nullif(p->>'assignee', '')::uuid; flo uuid := nullif(p->>'floor_id', '')::uuid; roo uuid := nullif(p->>'room_id', '')::uuid;
  sl jsonb; seen integer := 0; wd integer; su uuid; i integer := 0; ord uuid[]; first_ uuid := nullif(p->>'rot_first', '')::uuid;
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if grp is not null and not exists (select 1 from public.hh_groups where id = grp and household_id = p_household) then raise exception 'bad_group'; end if;
  if who is not null and private.hh_role(p_household, who) is null then raise exception 'bad_assignee'; end if;
  if first_ is not null and private.hh_role(p_household, first_) is null then raise exception 'bad_assignee'; end if;
  if p ? 'rot_order' then
    if jsonb_typeof(p->'rot_order') is distinct from 'array' or jsonb_array_length(p->'rot_order') > 20 then raise exception 'bad_order'; end if;
    select coalesce(array_agg(x::uuid order by n), '{}') into ord from jsonb_array_elements_text(p->'rot_order') with ordinality a(x, n)
      where x::uuid in (select user_id from public.hh_members where household_id = p_household);
  end if;
  -- Plan: Eintraege pruefen (hoechstens 7, Tage ohne Ueberschneidung, Personen aus dem Haushalt)
  if p->>'mode' = 'plan' then
    if jsonb_typeof(p->'slots') is distinct from 'array' or jsonb_array_length(p->'slots') = 0 then raise exception 'bad_slots'; end if;
    if jsonb_array_length(p->'slots') > 7 then raise exception 'bad_slots'; end if;
    for sl in select * from jsonb_array_elements(p->'slots') loop
      wd := coalesce((sl->>'weekdays')::int, 0); su := nullif(sl->>'user', '')::uuid;
      if wd < 1 or wd > 127 or (seen & wd) <> 0 then raise exception 'bad_slots'; end if;
      if su is not null and private.hh_role(p_household, su) is null then raise exception 'bad_assignee'; end if;
      seen := seen | wd;
    end loop;
  end if;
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
    freq_unit = case when p->>'mode' = 'plan' then 'woche' when machine_kind = 'unload' and machine_id is not null then 'einmal' else coalesce(p->>'freq_unit', freq_unit) end,
    freq_n = case when p->>'mode' = 'plan' then 1 else coalesce((p->>'freq_n')::smallint, freq_n) end,
    weekdays = case when p->>'mode' = 'plan' then seen else coalesce((p->>'weekdays')::smallint, weekdays) end,
    mode = coalesce(p->>'mode', mode),
    group_id = case when p ? 'group_id' then grp else group_id end,
    assignee = case when p ? 'assignee' then who else assignee end,
    next_due = coalesce(nullif(p->>'due', '')::date, next_due),
    floor_id = case when p ? 'floor_id' or p ? 'room_id' then flo else floor_id end,
    room_id = case when p ? 'room_id' or p ? 'floor_id' then roo else room_id end,
    split = case when p ? 'split' then coalesce((p->>'split')::boolean, false) and roo is null
      else split and (case when p ? 'room_id' or p ? 'floor_id' then roo else room_id end) is null end,
    rot_order = case when p ? 'rot_order' then ord else rot_order end,
    rot_every = coalesce(nullif(p->>'rot_every', ''), rot_every),
    rot_n = coalesce((p->>'rot_n')::smallint, rot_n),
    rot_first = case when p ? 'rot_first' then first_ else rot_first end,
    rot_start = case when p ? 'rot_start' then nullif(p->>'rot_start', '')::date else rot_start end,
    updated_at = now()
  where id = t.id returning * into t;
  if t.mode = 'plan' then
    delete from public.hh_task_slots where task_id = t.id;
    for sl in select * from jsonb_array_elements(p->'slots') loop
      insert into public.hh_task_slots (task_id, weekdays, user_id, sort) values (t.id, (sl->>'weekdays')::smallint, nullif(sl->>'user', '')::uuid, i);
      i := i + 1;
    end loop;
  elsif p ? 'mode' then
    delete from public.hh_task_slots where task_id = t.id;
  end if;
  -- Zeit-Rotation und Plan brauchen einen Anker: ohne Angabe der Termin
  if (t.mode = 'plan' or (t.mode = 'rotation' and t.rot_every <> 'done')) and t.rot_start is null then
    update public.hh_tasks set rot_start = next_due, rot_first = coalesce(rot_first, assignee) where id = t.id returning * into t;
  end if;
  -- rotation ohne (passende) Person: die erste aus dem Kreis; frei: niemand fest; Zeit-Rotation und Plan: berechnet
  if t.mode = 'frei' and t.assignee is not null then
    update public.hh_tasks set assignee = null where id = t.id;
  else
    perform private.hh_reassign(t.id);
  end if;
  return t.id;
end $$;

-- Erledigt: wie in haushalt.sql; Zeit-Rotation und Plan bestimmen die Person des naechsten Termins neu,
-- eine Ausraeum-Aufgabe beendet den Lauf ihrer Maschine ("ausgeraeumt")
create or replace function private.hh_done_as(p_task uuid, p_user uuid, p_by uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare t public.hh_tasks; day date := private.hh_today(); lvl smallint; lid bigint; nd date; nt public.hh_tasks;
begin
  select * into t from public.hh_tasks where id = p_task and active for update;
  if not found or private.hh_role(t.household_id, p_by) is null then raise exception 'forbidden'; end if;
  if p_user is distinct from p_by and private.hh_role(t.household_id, p_user) is null then raise exception 'bad_user'; end if;
  lvl := private.hh_level(t, day);
  nd := private.hh_next_due(t, greatest(day, least(t.next_due, day)));
  insert into public.hh_log (task_id, household_id, user_id, kind, level, points, prev_due, prev_assignee)
    values (t.id, t.household_id, p_user, 'done', lvl, lvl, t.next_due, t.assignee) returning id into lid;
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
end $$;

-- ---------------------------------------------------------------------------------------------------------- Maschinen
-- Starten wie in haushalt.sql; dazu: faellige "anstellen"-Aufgabe abhaken, "ausraeumen" am Tag des Endes faellig machen
create or replace function public.hh_machine_start(p_machine uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m public.hh_machines; rid bigint; endd date; x record;
begin
  select * into m from public.hh_machines where id = p_machine;
  if m.id is null or private.hh_role(m.household_id, me) is null then raise exception 'forbidden'; end if;
  update public.hh_machine_runs set finished_at = ends_at where machine_id = m.id and finished_at is null and ends_at <= now();
  if exists (select 1 from public.hh_machine_runs where machine_id = m.id and finished_at is null) then raise exception 'machine_running'; end if;
  insert into public.hh_machine_runs (machine_id, household_id, user_id, ends_at) values (m.id, m.household_id, me, now() + make_interval(mins => m.minutes))
    returning id into rid;
  endd := ((now() + make_interval(mins => m.minutes)) at time zone 'Europe/Berlin')::date;
  for x in select id from public.hh_tasks where machine_id = m.id and machine_kind = 'start' and active and next_due <= private.hh_today() loop
    perform private.hh_done_as(x.id, me, me);
  end loop;
  for x in select id from public.hh_tasks where machine_id = m.id and machine_kind = 'unload' and not active loop
    update public.hh_tasks set active = true, next_due = endd, updated_at = now() where id = x.id;
    perform private.hh_reassign(x.id);
  end loop;
  return rid;
end $$;

-- Ausgeraeumt hakt die Ausraeum-Aufgabe ab; abgebrochen laesst sie wieder warten
create or replace function public.hh_machine_finish(p_run bigint, p_cancel boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.hh_machine_runs; x record;
begin
  select * into r from public.hh_machine_runs where id = p_run;
  if r.id is null or private.hh_role(r.household_id, me) is null then raise exception 'forbidden'; end if;
  update public.hh_machine_runs set finished_at = least(now(), ends_at), cancelled = coalesce(p_cancel, false) where id = p_run and finished_at is null;
  if not found then return; end if;
  for x in select id from public.hh_tasks where machine_id = r.machine_id and machine_kind = 'unload' and active loop
    if coalesce(p_cancel, false) then
      update public.hh_tasks set active = false, updated_at = now() where id = x.id;
    else
      perform private.hh_done_as(x.id, me, me);
    end if;
  end loop;
end $$;

-- Aufgaben einer Maschine ein- und ausschalten: p_start_days = alle n Tage anstellen (null = aus), p_unload = ausraeumen
-- Ausschalten loest die Aufgabe nur von der Maschine (Verlauf und Punkte bleiben)
create or replace function public.hh_machine_tasks(p_machine uuid, p_start_days integer, p_unload boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m public.hh_machines; tid uuid; running boolean; endd date;
begin
  select * into m from public.hh_machines where id = p_machine;
  if m.id is null or private.hh_role(m.household_id, me) is null then raise exception 'forbidden'; end if;
  if p_start_days is not null and (p_start_days < 1 or p_start_days > 60) then raise exception 'invalid'; end if;
  -- anstellen
  select id into tid from public.hh_tasks where machine_id = m.id and machine_kind = 'start' and active order by created_at limit 1;
  if p_start_days is null then
    update public.hh_tasks set machine_id = null, machine_kind = '', active = false, updated_at = now() where machine_id = m.id and machine_kind = 'start';
  elsif tid is null then
    insert into public.hh_tasks (household_id, title, emoji, area, effort, freq_unit, freq_n, mode, created_by, machine_id, machine_kind, room_id, floor_id)
      values (m.household_id, left(m.name || ' anstellen', 60), m.emoji, '', 1, 'tag', p_start_days, 'rotation', me, m.id, 'start',
        m.room_id, (select floor_id from public.hh_rooms where id = m.room_id)) returning id into tid;
    perform private.hh_reassign(tid);
  else
    update public.hh_tasks set freq_unit = 'tag', freq_n = p_start_days, updated_at = now() where id = tid;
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
end $$;

-- ---------------------------------------------------------------------------------------------------------- Kalender
-- Kalender-Gruppe fuer den Haushalt anlegen (oder, wenn es sie schon gibt, ihr beitreten). Nur Mitglieder des Haushalts.
-- Der Aufrufer wird Admin, alle anderen werden eingeladen und muessen selbst annehmen.
create or replace function public.hh_calendar_group(p_household uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); h public.hh_households; g uuid; nm text;
begin
  if me is null or private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  select * into h from public.hh_households where id = p_household for update;
  if h.grp_group is not null and exists (select 1 from public.grp_groups where id = h.grp_group) then
    g := h.grp_group;
    -- schon eingeladen: annehmen; noch gar nicht drin (z. B. selbst ausgetreten): wieder beitreten
    insert into public.grp_members (group_id, user_id, role, status, invited_by, joined_at) values (g, me, 'member', 'member', me, now())
      on conflict (group_id, user_id) do update set status = 'member', joined_at = coalesce(public.grp_members.joined_at, now());
    update public.hh_members set cal_hint_off = false where household_id = p_household and user_id = me;
    return g;
  end if;
  if (select count(*) from public.grp_groups where created_by = me) >= 30 then raise exception 'too_many'; end if;
  nm := btrim(h.name); if char_length(nm) < 2 then nm := nm || ' Haushalt'; end if;
  insert into public.grp_groups (name, emoji, description, created_by)
    values (left(nm, 40), h.emoji, 'Gemeinsamer Kalender des Haushalts: kommende Aufgaben und Geburtstage', me) returning id into g;
  insert into public.grp_members (group_id, user_id, role, status, invited_by, joined_at) values (g, me, 'admin', 'member', me, now());
  insert into public.grp_members (group_id, user_id, role, status, invited_by)
    select g, m.user_id, 'member', 'invited', me from public.hh_members m where m.household_id = p_household and m.user_id <> me
    on conflict (group_id, user_id) do nothing;
  update public.hh_households set grp_group = g where id = p_household;
  return g;
end $$;

-- Vorschlag ausblenden (oder wieder zeigen), je Person und Haushalt
create or replace function public.hh_calendar_hint(p_household uuid, p_off boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.hh_role(p_household, auth.uid()) is null then raise exception 'forbidden'; end if;
  update public.hh_members set cal_hint_off = coalesce(p_off, true) where household_id = p_household and user_id = auth.uid();
end $$;

-- Fuer den Kalender: meine Haushalte mit Vorschlag (noch keine Gruppe, mind. 2 Personen) oder verknuepfter Gruppe ohne mich
create or replace function public.hh_calendar_suggestions() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'emoji', h.emoji, 'group', g.id,
      'members', (select count(*) from public.hh_members x where x.household_id = h.id)) order by m.joined_at), '[]')
  from public.hh_members m join public.hh_households h on h.id = m.household_id
  left join public.grp_groups g on g.id = h.grp_group
  where m.user_id = auth.uid() and not m.cal_hint_off
    and ((g.id is null and (select count(*) from public.hh_members x where x.household_id = h.id) >= 2)
      or (g.id is not null and not exists (select 1 from public.grp_members gm where gm.group_id = g.id and gm.user_id = auth.uid())));
$$;

-- Kommende Aufgaben als virtuelle Termine (nichts wird kopiert). Sichtbar nur fuer Personen, die im Haushalt UND Mitglied
-- der verknuepften Gruppe sind. Hoechstens 60 Tage ab heute, je Aufgabe hoechstens 60 Termine; Liegengebliebenes steht
-- heute (overdue). Die Person ist eine Vorhersage (Rotation, Zeit-Rotation, Plan).
create or replace function public.hh_calendar_chores(p_from timestamptz, p_to timestamptz, p_group uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
        exit when t.freq_unit = 'einmal';
        if t.mode = 'rotation' and t.rot_every = 'done' then cur := private.hh_after(t, cur); end if;
        d := private.hh_next_due(t, greatest(d, today));
        n := n + 1;
      end loop;
    end loop;
  end loop;
  return out;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Rechte
do $$ declare f text; begin
  foreach f in array array['hh_machine_tasks(uuid,integer,boolean)', 'hh_calendar_group(uuid)', 'hh_calendar_hint(uuid,boolean)',
    'hh_calendar_suggestions()', 'hh_calendar_chores(timestamptz,timestamptz,uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function private.hh_who_on(public.hh_tasks, date), private.hh_reassign(uuid), private.hh_pool_changed(), private.hh_member_cal_invite(),
  private.hh_cal_info(uuid, uuid), private.hh_pool(public.hh_tasks), private.hh_task_json(public.hh_tasks, date), private.hh_machine_json(public.hh_machines),
  private.hh_done_as(uuid, uuid, uuid)
  from public, anon, authenticated;
