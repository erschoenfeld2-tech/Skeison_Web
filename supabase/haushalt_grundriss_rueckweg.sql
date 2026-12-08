-- Rueckweg zu haushalt_grundriss.sql: neue Spalten und Pruefungen entfernen, hh_plan_save wie in haushalt.sql und
-- hh_state wie in haushalt_rhythmus.sql. Achtung: freigeformte Raeume werden zu ihrem umschliessenden Rechteck,
-- Zeichen-Etagen zu Raster-Etagen (die Zeichnung geht verloren, die Raeume bleiben mit ihrem Rechteck erhalten).
-- Ganzen Plan auf einmal speichern (Assistent und Editor): {"floors":[{"id"?, "name", "emoji", "rooms":[{"id"?, "name", "emoji",
-- "kind", "x", "y", "w", "h"}]}]}. Reihenfolge = von unten nach oben. Etagen und Raeume ohne bekannte id sind neu; was fehlt,
-- wird entfernt (Aufgaben und Maschinen verlieren dann nur den Ort). Rueckgabe: Zuordnung der mitgegebenen ids (auch
-- vorlaeufiger wie "n1") zu den gespeicherten, damit die Seite danach Aufgaben an neue Etagen haengen kann.
create or replace function public.hh_plan_save(p_household uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); fl jsonb; rm jsonb; i int := 0; fid uuid; rid uuid; ids jsonb := '{}'; keep_f uuid[] := '{}'; keep_r uuid[] := '{}';
  isid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if jsonb_typeof(p->'floors') is distinct from 'array' then raise exception 'bad_plan'; end if;
  if jsonb_array_length(p->'floors') > 8 then raise exception 'too_many'; end if;
  if (select count(*) from jsonb_array_elements(p->'floors') pf, jsonb_array_elements(coalesce(pf->'rooms', '[]')) pr) > 120 then raise exception 'too_many'; end if;
  -- bestehende ids, die mitkommen, bleiben
  select coalesce(array_agg(f.id), '{}') into keep_f from public.hh_floors f
    where f.household_id = p_household and f.id::text in (select pf->>'id' from jsonb_array_elements(p->'floors') pf);
  select coalesce(array_agg(r.id), '{}') into keep_r from public.hh_rooms r
    where r.household_id = p_household and r.id::text in (select pr->>'id' from jsonb_array_elements(p->'floors') pf, jsonb_array_elements(coalesce(pf->'rooms', '[]')) pr);
  delete from public.hh_rooms where household_id = p_household and not (id = any(keep_r));
  delete from public.hh_floors where household_id = p_household and not (id = any(keep_f));
  for fl in select * from jsonb_array_elements(p->'floors') loop
    fid := case when coalesce(fl->>'id', '') ~ isid and (fl->>'id')::uuid = any(keep_f) then (fl->>'id')::uuid end;
    if fid is null then
      insert into public.hh_floors (household_id, name, emoji, sort) values (p_household, btrim(coalesce(fl->>'name', '')), coalesce(nullif(fl->>'emoji', ''), '🏠'), i)
        returning id into fid;
    else
      update public.hh_floors set name = btrim(coalesce(fl->>'name', '')), emoji = coalesce(nullif(fl->>'emoji', ''), emoji), sort = i where id = fid;
    end if;
    if fl ? 'id' then ids := ids || jsonb_build_object(fl->>'id', fid); end if;
    if jsonb_array_length(coalesce(fl->'rooms', '[]')) > 24 then raise exception 'too_many'; end if;
    for rm in select * from jsonb_array_elements(coalesce(fl->'rooms', '[]')) loop
      rid := case when coalesce(rm->>'id', '') ~ isid and (rm->>'id')::uuid = any(keep_r) then (rm->>'id')::uuid end;
      if rid is null then
        insert into public.hh_rooms (household_id, floor_id, name, emoji, kind, x, y, w, h)
          values (p_household, fid, btrim(coalesce(rm->>'name', '')), coalesce(nullif(rm->>'emoji', ''), '🚪'), left(coalesce(rm->>'kind', ''), 20),
            coalesce((rm->>'x')::smallint, 0), coalesce((rm->>'y')::smallint, 0), coalesce((rm->>'w')::smallint, 2), coalesce((rm->>'h')::smallint, 2))
          returning id into rid;
      else
        update public.hh_rooms set floor_id = fid, name = btrim(coalesce(rm->>'name', '')), emoji = coalesce(nullif(rm->>'emoji', ''), emoji),
          kind = left(coalesce(rm->>'kind', kind), 20), x = coalesce((rm->>'x')::smallint, x), y = coalesce((rm->>'y')::smallint, y),
          w = coalesce((rm->>'w')::smallint, w), h = coalesce((rm->>'h')::smallint, h) where id = rid;
      end if;
      if rm ? 'id' then ids := ids || jsonb_build_object(rm->>'id', rid); end if;
    end loop;
    i := i + 1;
  end loop;
  -- Aufgaben, deren Raum in eine andere Etage gewandert ist, ziehen mit
  update public.hh_tasks t set floor_id = r.floor_id from public.hh_rooms r where t.room_id = r.id and t.household_id = p_household and t.floor_id is distinct from r.floor_id;
  return ids;
end $$;

-- Einen Raum einer split-Aufgabe abhaken (p_on = false: Haken zuruecknehmen). Sind alle Raeume abgehakt, ist die Aufgabe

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


drop function if exists private.hh_cells_check(jsonb), private.hh_drawing_check(jsonb), private.hh_cell_ok(jsonb), private.hh_piece_ok(text, text);
alter table public.hh_rooms drop column if exists cells, drop column if exists area;
alter table public.hh_floors drop column if exists mode, drop column if exists drawing;
revoke all on function public.hh_plan_save(uuid, jsonb), public.hh_state(uuid) from public, anon;
grant execute on function public.hh_plan_save(uuid, jsonb), public.hh_state(uuid) to authenticated;
