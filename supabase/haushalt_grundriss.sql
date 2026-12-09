-- Haushalt: Grundriss mit freien Raumformen, Zusammenfuehren gleichnamiger Raeume und Zeichen-Etagen.
-- Reihenfolge: nach haushalt.sql, gruppen_kalender.sql und haushalt_rhythmus.sql. Additiv und mehrfach ausfuehrbar.
-- Abwaertskompatibel: Bestehende Raeume bleiben Rechtecke (cells = null), bestehende Etagen bleiben Raster-Etagen.
-- hh_plan_save und hh_state behalten ihre Signatur und liefern nur zusaetzliche Felder. Eine alte Seite (ohne cells im
-- Plan) laesst Form und Lage freigeformter Raeume beim Speichern in Ruhe. Rueckweg: haushalt_grundriss_rueckweg.sql.
--
-- 1) hh_rooms.cells: null = Rechteck aus x/y/w/h (wie bisher). Sonst Liste von Feldern [x, y, form] im Raster der Etage:
--      F  volles Feld
--      N S W E      Haelfte oben / unten / links / rechts
--      NW NE SE SW  Dreieck mit der genannten Ecke als rechtem Winkel (NW = (0,0)(1,0)(0,1) usw.)
--    x/y/w/h bleiben als umschliessendes Rechteck gepflegt (rechnet der Server selbst aus den Feldern aus).
--    Pruefung beim Speichern: gueltige Formen, im Raster (16 x 12), jedes Feld je Raum nur einmal, hoechstens 192 Felder,
--    keine Ueberschneidung mit anderen Raeumen ausser zwei sich ergaenzenden Haelften oder Dreiecken im selben Feld
--    (N+S, W+E, NW+SE, NE+SW). Ueberschneidungen nur zwischen zwei alten Rechtecken prueft der Server weiterhin nicht,
--    damit bereits gespeicherte Plaene unveraendert speicherbar bleiben.
-- 2) Zusammenfuehren: hh_plan_save nimmt zusaetzlich "merged": {"alte_raum_id": "bleibende_raum_id"} an (die bleibende
--    id darf auch eine vorlaeufige wie "n3" sein). Aufgaben (room_id), Maschinen und Haken (hh_task_rooms) wandern zum
--    bleibenden Raum, bevor der alte geloescht wird.
-- 3) Zeichen-Etagen: hh_floors.mode = 'raster' (Standard) oder 'zeichnen', hh_floors.drawing (Waende, Tueren, Fenster,
--    Bereichsgrenzen, erkannte Flaechen; Format siehe private.hh_drawing_check). Jede Nutzung einer Flaeche ist ein
--    eigener Raum mit hh_rooms.area = Flaechen-id; mehrere Raeume duerfen dieselbe Flaeche haben (offene Wohnkueche).

-- ---------------------------------------------------------------------------------------------------------- Spalten
alter table public.hh_rooms add column if not exists cells jsonb;
alter table public.hh_rooms add column if not exists area text;
alter table public.hh_rooms drop constraint if exists hh_rooms_cells_check;
alter table public.hh_rooms add constraint hh_rooms_cells_check check (cells is null or (jsonb_typeof(cells) = 'array' and jsonb_array_length(cells) between 1 and 192));
alter table public.hh_rooms drop constraint if exists hh_rooms_area_check;
alter table public.hh_rooms add constraint hh_rooms_area_check check (area is null or char_length(area) between 1 and 40);
alter table public.hh_floors add column if not exists mode text not null default 'raster';
alter table public.hh_floors add column if not exists drawing jsonb;
alter table public.hh_floors drop constraint if exists hh_floors_mode_check;
alter table public.hh_floors add constraint hh_floors_mode_check check (mode in ('raster', 'zeichnen'));
alter table public.hh_floors drop constraint if exists hh_floors_drawing_check;
alter table public.hh_floors add constraint hh_floors_drawing_check check (drawing is null or (jsonb_typeof(drawing) = 'object' and octet_length(drawing::text) <= 65536));

-- ---------------------------------------------------------------------------------------------------------- Pruefungen
-- Zwei Stuecke im selben Feld vertragen sich nur, wenn sie sich zum vollen Feld ergaenzen
create or replace function private.hh_piece_ok(a text, b text) returns boolean language sql immutable set search_path = '' as $$
  select (a, b) in (('N', 'S'), ('S', 'N'), ('W', 'E'), ('E', 'W'), ('NW', 'SE'), ('SE', 'NW'), ('NE', 'SW'), ('SW', 'NE'));
$$;

-- Ein Feld [x, y, form] gueltig? (CASE statt AND, damit nichts Ungueltiges gecastet wird)
create or replace function private.hh_cell_ok(c jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(c) <> 'array' then false
    when jsonb_array_length(c) <> 3 then false
    when jsonb_typeof(c->0) <> 'number' or jsonb_typeof(c->1) <> 'number' or jsonb_typeof(c->2) <> 'string' then false
    when (c->>0) !~ '^\d{1,2}$' or (c->>1) !~ '^\d{1,2}$' then false
    else (c->>0)::int < 16 and (c->>1)::int < 12 and (c->>2) in ('F', 'N', 'S', 'W', 'E', 'NW', 'NE', 'SE', 'SW') end;
$$;

-- Raeume einer Raster-Etage pruefen (Liste wie in hh_plan_save)
create or replace function private.hh_cells_check(p_rooms jsonb) returns void language plpgsql immutable set search_path = '' as $$
begin
  if exists (select 1 from jsonb_array_elements(p_rooms) rm where jsonb_typeof(rm->'cells') not in ('null', 'array')) then raise exception 'bad_cells'; end if;
  if exists (select 1 from jsonb_array_elements(p_rooms) rm where jsonb_typeof(rm->'cells') = 'array' and jsonb_array_length(rm->'cells') not between 1 and 192) then
    raise exception 'bad_cells'; end if;
  if exists (select 1 from jsonb_array_elements(p_rooms) rm, jsonb_array_elements(case when jsonb_typeof(rm->'cells') = 'array' then rm->'cells' else '[]' end) c
    where not private.hh_cell_ok(c)) then raise exception 'bad_cells'; end if;
  if exists (
    with r as (select ord, rm from jsonb_array_elements(p_rooms) with ordinality t(rm, ord)),
    pcs as (
      select r.ord, (c->>0)::int x, (c->>1)::int y, c->>2 f, true shaped from r, jsonb_array_elements(r.rm->'cells') c where jsonb_typeof(r.rm->'cells') = 'array'
      union all
      select r.ord, gx, gy, 'F', false from r,
        generate_series(coalesce((r.rm->>'x')::int, 0), coalesce((r.rm->>'x')::int, 0) + coalesce((r.rm->>'w')::int, 2) - 1) gx,
        generate_series(coalesce((r.rm->>'y')::int, 0), coalesce((r.rm->>'y')::int, 0) + coalesce((r.rm->>'h')::int, 2) - 1) gy
        where jsonb_typeof(r.rm->'cells') is distinct from 'array')
    select 1 from pcs group by ord, x, y having count(*) > 1) then raise exception 'bad_cells'; end if;
  if exists (
    with r as (select ord, rm from jsonb_array_elements(p_rooms) with ordinality t(rm, ord)),
    pcs as (
      select r.ord, (c->>0)::int x, (c->>1)::int y, c->>2 f, true shaped from r, jsonb_array_elements(r.rm->'cells') c where jsonb_typeof(r.rm->'cells') = 'array'
      union all
      select r.ord, gx, gy, 'F', false from r,
        generate_series(coalesce((r.rm->>'x')::int, 0), coalesce((r.rm->>'x')::int, 0) + coalesce((r.rm->>'w')::int, 2) - 1) gx,
        generate_series(coalesce((r.rm->>'y')::int, 0), coalesce((r.rm->>'y')::int, 0) + coalesce((r.rm->>'h')::int, 2) - 1) gy
        where jsonb_typeof(r.rm->'cells') is distinct from 'array'),
    cell as (select x, y, count(*) n, bool_or(shaped) shaped, min(f) f1, max(f) f2 from pcs group by x, y)
    select 1 from cell where shaped and n > 1 and (n > 2 or not private.hh_piece_ok(f1, f2))) then raise exception 'overlap'; end if;
end $$;

-- Zeichnung einer Etage pruefen. Koordinaten in Feldern (Vielfache von 0,5), Seite 12 x 8, erlaubt bis 16 x 12:
--   {"walls": [[x1, y1, x2, y2], ...],                          Waende
--    "bounds": [[x1, y1, x2, y2], ...],                         Bereichsgrenzen (gestrichelt, ohne Wand)
--    "doors": [{"w": wand_index, "t": 0..1, "b": breite, "f": 0..3}],   Tuer auf einer Wand (Mitte bei t, f = Aufschlag)
--    "windows": [{"w": wand_index, "t": 0..1, "b": breite}],
--    "areas": [{"id": "a1", "pts": [[x, y], ...]}]}              erkannte geschlossene Flaechen (Umriss)
create or replace function private.hh_drawing_check(d jsonb) returns void language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if d is null then return; end if;
  if jsonb_typeof(d) <> 'object' or octet_length(d::text) > 65536 then raise exception 'bad_drawing'; end if;
  foreach k in array array['walls', 'bounds', 'doors', 'windows', 'areas'] loop
    if d ? k and jsonb_typeof(d->k) <> 'array' then raise exception 'bad_drawing'; end if;
  end loop;
  if jsonb_array_length(coalesce(d->'walls', '[]')) + jsonb_array_length(coalesce(d->'bounds', '[]')) > 400
    or jsonb_array_length(coalesce(d->'doors', '[]')) + jsonb_array_length(coalesce(d->'windows', '[]')) > 200
    or jsonb_array_length(coalesce(d->'areas', '[]')) > 60 then raise exception 'too_many'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(d->'walls', '[]') || coalesce(d->'bounds', '[]')) s
    where case when jsonb_typeof(s) <> 'array' then true when jsonb_array_length(s) <> 4 then true
      else exists (select 1 from jsonb_array_elements(s) with ordinality v(n, i)
        where case when jsonb_typeof(n) <> 'number' then true else (n::text)::numeric < 0 or (n::text)::numeric > (case when i % 2 = 1 then 16 else 12 end) end) end)
    then raise exception 'bad_drawing'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(d->'doors', '[]') || coalesce(d->'windows', '[]')) o
    where case when jsonb_typeof(o) <> 'object' then true
      when jsonb_typeof(o->'w') <> 'number' or jsonb_typeof(o->'t') <> 'number' or jsonb_typeof(o->'b') <> 'number' then true
      else (o->>'w')::numeric < 0 or (o->>'w')::numeric >= jsonb_array_length(coalesce(d->'walls', '[]'))
        or (o->>'t')::numeric not between 0 and 1 or (o->>'b')::numeric not between 0.25 and 8 end)
    then raise exception 'bad_drawing'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(d->'areas', '[]')) a
    where case when jsonb_typeof(a) <> 'object' then true
      when jsonb_typeof(a->'id') <> 'string' or jsonb_typeof(a->'pts') <> 'array' then true
      else char_length(a->>'id') not between 1 and 40 or jsonb_array_length(a->'pts') not between 3 and 400 end)
    then raise exception 'bad_drawing'; end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Speichern
-- Ganzen Plan auf einmal speichern: {"floors": [{"id"?, "name", "emoji", "mode"?, "drawing"?, "rooms": [{"id"?, "name",
-- "emoji", "kind", "x", "y", "w", "h", "cells"?, "area"?}]}], "merged"?: {alte_id: bleibende_id}}. Reihenfolge = von unten
-- nach oben. Etagen und Raeume ohne bekannte id sind neu; was fehlt, wird entfernt (Aufgaben und Maschinen verlieren dann
-- den Ort, ausser der Raum wurde per "merged" zusammengefuehrt). Fehlt "cells" bei einem Raum ganz (alte Seite), bleiben
-- Form und Lage eines freigeformten Raums unveraendert; fehlt "mode", bleibt die Art der Etage. Rueckgabe wie bisher.
create or replace function public.hh_plan_save(p_household uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); fl jsonb; rm jsonb; i int := 0; fid uuid; rid uuid; ids jsonb := '{}'; keep_f uuid[] := '{}'; keep_r uuid[] := '{}';
  isid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  mrg jsonb := coalesce(p->'merged', '{}'); zeichnen boolean; c jsonb; bx record; k text; v text; old_id uuid; new_id uuid;
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if jsonb_typeof(p->'floors') is distinct from 'array' then raise exception 'bad_plan'; end if;
  if jsonb_typeof(mrg) <> 'object' then raise exception 'bad_plan'; end if;
  if jsonb_array_length(p->'floors') > 8 then raise exception 'too_many'; end if;
  if (select count(*) from jsonb_array_elements(p->'floors') pf, jsonb_array_elements(coalesce(pf->'rooms', '[]')) pr) > 120 then raise exception 'too_many'; end if;
  for fl in select * from jsonb_array_elements(p->'floors') loop
    if coalesce(fl->>'mode', 'raster') not in ('raster', 'zeichnen') then raise exception 'bad_plan'; end if;
    if jsonb_array_length(coalesce(fl->'rooms', '[]')) > 24 then raise exception 'too_many'; end if;
    if fl->>'mode' = 'zeichnen' then perform private.hh_drawing_check(case when jsonb_typeof(fl->'drawing') = 'object' then fl->'drawing' end);
    else perform private.hh_cells_check(coalesce(fl->'rooms', '[]')); end if;
  end loop;
  -- bestehende ids, die mitkommen, bleiben
  select coalesce(array_agg(f.id), '{}') into keep_f from public.hh_floors f
    where f.household_id = p_household and f.id::text in (select pf->>'id' from jsonb_array_elements(p->'floors') pf);
  select coalesce(array_agg(r.id), '{}') into keep_r from public.hh_rooms r
    where r.household_id = p_household and r.id::text in (select pr->>'id' from jsonb_array_elements(p->'floors') pf, jsonb_array_elements(coalesce(pf->'rooms', '[]')) pr);
  for fl in select * from jsonb_array_elements(p->'floors') loop
    fid := case when coalesce(fl->>'id', '') ~ isid and (fl->>'id')::uuid = any(keep_f) then (fl->>'id')::uuid end;
    if fid is null then
      insert into public.hh_floors (household_id, name, emoji, sort, mode, drawing)
        values (p_household, btrim(coalesce(fl->>'name', '')), coalesce(nullif(fl->>'emoji', ''), '🏠'), i, coalesce(fl->>'mode', 'raster'),
          case when fl->>'mode' = 'zeichnen' and jsonb_typeof(fl->'drawing') = 'object' then fl->'drawing' end)
        returning id into fid;
      keep_f := keep_f || fid;
    else
      update public.hh_floors set name = btrim(coalesce(fl->>'name', '')), emoji = coalesce(nullif(fl->>'emoji', ''), emoji), sort = i,
        mode = coalesce(fl->>'mode', mode),
        drawing = case when not fl ? 'mode' then drawing when fl->>'mode' = 'zeichnen' and jsonb_typeof(fl->'drawing') = 'object' then fl->'drawing' end
        where id = fid;
    end if;
    zeichnen := (select mode = 'zeichnen' from public.hh_floors where id = fid);
    if fl->>'id' is not null then ids := ids || jsonb_build_object(fl->>'id', fid); end if;
    for rm in select * from jsonb_array_elements(coalesce(fl->'rooms', '[]')) loop
      rid := case when coalesce(rm->>'id', '') ~ isid and (rm->>'id')::uuid = any(keep_r) then (rm->>'id')::uuid end;
      c := case when not zeichnen and jsonb_typeof(rm->'cells') = 'array' then rm->'cells' end;
      -- umschliessendes Rechteck: aus den Feldern, sonst wie mitgegeben
      if c is not null then
        select min((e->>0)::int) x0, min((e->>1)::int) y0, max((e->>0)::int) x1, max((e->>1)::int) y1 into bx from jsonb_array_elements(c) e;
        rm := rm || jsonb_build_object('x', bx.x0, 'y', bx.y0, 'w', bx.x1 - bx.x0 + 1, 'h', bx.y1 - bx.y0 + 1);
      end if;
      if rid is null then
        insert into public.hh_rooms (household_id, floor_id, name, emoji, kind, x, y, w, h, cells, area)
          values (p_household, fid, btrim(coalesce(rm->>'name', '')), coalesce(nullif(rm->>'emoji', ''), '🚪'), left(coalesce(rm->>'kind', ''), 20),
            coalesce((rm->>'x')::smallint, 0), coalesce((rm->>'y')::smallint, 0), coalesce((rm->>'w')::smallint, 2), coalesce((rm->>'h')::smallint, 2),
            c, case when zeichnen then nullif(left(rm->>'area', 40), '') end)
          returning id into rid;
        keep_r := keep_r || rid;
      else
        update public.hh_rooms r set floor_id = fid, name = btrim(coalesce(rm->>'name', '')), emoji = coalesce(nullif(rm->>'emoji', ''), r.emoji),
          kind = left(coalesce(rm->>'kind', r.kind), 20),
          x = case when not rm ? 'cells' and r.cells is not null and not zeichnen then r.x else coalesce((rm->>'x')::smallint, r.x) end,
          y = case when not rm ? 'cells' and r.cells is not null and not zeichnen then r.y else coalesce((rm->>'y')::smallint, r.y) end,
          w = case when not rm ? 'cells' and r.cells is not null and not zeichnen then r.w else coalesce((rm->>'w')::smallint, r.w) end,
          h = case when not rm ? 'cells' and r.cells is not null and not zeichnen then r.h else coalesce((rm->>'h')::smallint, r.h) end,
          cells = case when zeichnen then null when not rm ? 'cells' then r.cells else c end,
          area = case when not zeichnen then null when rm ? 'area' then nullif(left(rm->>'area', 40), '') else r.area end
          where r.id = rid;
      end if;
      if rm->>'id' is not null then ids := ids || jsonb_build_object(rm->>'id', rid); end if;
    end loop;
    i := i + 1;
  end loop;
  -- Zusammengefuehrte Raeume: Aufgaben, Maschinen und Haken ziehen zum bleibenden Raum um, bevor der alte verschwindet
  for k, v in select * from jsonb_each_text(mrg) loop
    v := coalesce(ids->>v, v);
    if k ~ isid and v ~ isid then
      old_id := k::uuid; new_id := v::uuid;
      if old_id <> new_id and not (old_id = any(keep_r)) and new_id = any(keep_r)
        and exists (select 1 from public.hh_rooms where id = old_id and household_id = p_household) then
        update public.hh_tasks set room_id = new_id where room_id = old_id and household_id = p_household;
        update public.hh_machines set room_id = new_id where room_id = old_id and household_id = p_household;
        insert into public.hh_task_rooms (task_id, room_id, user_id, at)
          select task_id, new_id, user_id, at from public.hh_task_rooms where room_id = old_id on conflict do nothing;
      end if;
    end if;
  end loop;
  delete from public.hh_rooms where household_id = p_household and not (id = any(keep_r));
  delete from public.hh_floors where household_id = p_household and not (id = any(keep_f));
  -- Aufgaben, deren Raum in eine andere Etage gewandert ist, ziehen mit
  update public.hh_tasks t set floor_id = r.floor_id from public.hh_rooms r where t.room_id = r.id and t.household_id = p_household and t.floor_id is distinct from r.floor_id;
  return ids;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Laden
-- hh_state wie in haushalt_rhythmus.sql, dazu je Etage mode und drawing, je Raum cells und area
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
    'floors', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'emoji', f.emoji, 'sort', f.sort, 'mode', f.mode, 'drawing', f.drawing,
        'rooms', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'emoji', r.emoji, 'kind', r.kind, 'x', r.x, 'y', r.y, 'w', r.w, 'h', r.h, 'cells', r.cells, 'area', r.area)
          order by r.y, r.x) from public.hh_rooms r where r.floor_id = f.id), '[]')) order by f.sort) from public.hh_floors f where f.household_id = hid), '[]'),
    'machines', coalesce((select jsonb_agg(private.hh_machine_json(m) order by m.created_at) from public.hh_machines m where m.household_id = hid), '[]'),
    'stats', case when hid is not null then private.hh_stats(hid, me) end,
    'calendar', case when hid is not null then private.hh_cal_info(hid, me) end);
end $$;


-- ---------------------------------------------------------------------------------------------------------- Rechte
revoke all on function private.hh_piece_ok(text, text), private.hh_cell_ok(jsonb), private.hh_cells_check(jsonb), private.hh_drawing_check(jsonb)
  from public, anon, authenticated;
revoke all on function public.hh_plan_save(uuid, jsonb), public.hh_state(uuid) from public, anon;
grant execute on function public.hh_plan_save(uuid, jsonb), public.hh_state(uuid) to authenticated;
