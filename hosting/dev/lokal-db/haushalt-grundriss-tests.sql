-- Tests fuer haushalt_grundriss.sql (freie Raumformen, Zusammenfuehren, Zeichen-Etagen). Testdaten aus testdaten.sql.
-- Laeuft in einer Transaktion und wird zurueckgerollt; die hh_*-Tabellen werden darin geleert. Start:
--   Get-Content hosting\dev\lokal-db\haushalt-grundriss-tests.sql -Raw | docker exec -i supabase_db_skeison psql -U postgres -d postgres
\set ON_ERROR_STOP 1
begin;
truncate public.hh_households, public.hh_settings, public.hh_devices, public.hh_invites cascade;
create schema t;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'FEHLER: %', msg; end if;
  raise notice 'ok  %', msg;
end $$;
create function t.id(n text) returns uuid language sql security definer as $$ select id from public.wl_profiles where name = n $$;
create function t.als(n text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', t.id(n), 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', t.id(n)::text, true);
$$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.room(p_name text) returns public.hh_rooms language sql security definer as $$ select * from public.hh_rooms where name = p_name $$;
create function t.rid(p_name text, p_shaped boolean) returns uuid language sql security definer as $$ select id from public.hh_rooms where name = p_name and (cells is not null) = p_shaped $$;
create function t.cnt(p_name text) returns bigint language sql security definer as $$ select count(*) from public.hh_rooms where name = p_name $$;
create function t.mroom(p_name text) returns uuid language sql security definer as $$ select room_id from public.hh_machines where name = p_name $$;
create function t.floor(p_name text) returns public.hh_floors language sql security definer as $$ select * from public.hh_floors where name = p_name $$;
create function t.task(p_title text) returns public.hh_tasks language sql security definer as $$ select * from public.hh_tasks where title = p_title $$;
create function t.ticks(p_room uuid) returns bigint language sql security definer as $$ select count(*) from public.hh_task_rooms where room_id = p_room $$;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
create function t.h() returns uuid language sql as $$ select val::uuid from v where k = 'h' $$;
-- Plan speichern; Etage "Erdgeschoss" mit den gegebenen Raeumen (jsonb-Liste), Etagen-id aus v, wenn schon gespeichert
create function t.plan(p_rooms jsonb, p_extra jsonb default '{}') returns jsonb language sql as $$
  select public.hh_plan_save(t.h(), jsonb_build_object('floors', jsonb_build_array(jsonb_build_object('id', coalesce((select val from v where k = 'eg'), 'nf'),
    'name', 'Erdgeschoss', 'emoji', '🏠', 'rooms', p_rooms))) || p_extra) $$;
create function t.plan_err(p_rooms jsonb) returns text language plpgsql as $$
begin perform t.plan(p_rooms); raise exception 'PROBE_OK'; exception when others then return case when sqlerrm = 'PROBE_OK' then '' else sqlerrm end; end $$;
create function t.base() returns jsonb language sql as $$ select jsonb_build_array(
  jsonb_build_object('id', (t.room('Flur')).id, 'name', 'Flur', 'emoji', '🚪', 'x', 0, 'y', 0, 'w', 2, 'h', 4),
  jsonb_build_object('id', (t.room('Küche')).id, 'name', 'Küche', 'emoji', '🍳', 'x', 2, 'y', 0, 'w', 4, 'h', 3),
  jsonb_build_object('id', (t.room('Bad')).id, 'name', 'Bad', 'emoji', '🛁', 'x', 2, 'y', 3, 'w', 3, 'h', 3)) $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
\o /dev/null

set local role authenticated;
select t.als('Anna');
insert into v values ('h', public.hh_household_save(null, 'WG Grundriss', '🏡'));
insert into v values ('code', public.hh_invite(t.h()));
select t.als('Ben'); select public.hh_join((select val from v where k = 'code'));
select t.als('Anna');

-- ---------------------------------------------------------------- Alte Plaene unveraendert
insert into v select 'eg', (t.plan('[{"id":"r1","name":"Flur","emoji":"🚪","kind":"flur","x":0,"y":0,"w":2,"h":4},
  {"id":"r2","name":"Küche","emoji":"🍳","kind":"kueche","x":2,"y":0,"w":4,"h":3},
  {"id":"r3","name":"Bad","emoji":"🛁","kind":"bad","x":2,"y":3,"w":3,"h":3}]') ->> 'nf');
select t.ok((t.room('Flur')).cells is null and (t.room('Flur')).w = 2 and (t.room('Flur')).h = 4, 'Rechteck ohne cells bleibt Rechteck');
select t.ok((t.floor('Erdgeschoss')).mode = 'raster' and (t.floor('Erdgeschoss')).drawing is null, 'Etage ohne mode ist Raster-Etage');
select t.ok((select count(*) from jsonb_array_elements(public.hh_state(t.h())->'floors'->0->'rooms') r where r ? 'cells' and r ? 'area') = 3, 'hh_state liefert cells und area');
select t.ok(public.hh_state(t.h())->'floors'->0->>'mode' = 'raster', 'hh_state liefert mode');
-- zwei alte Rechtecke duerfen sich (wie bisher) ueberschneiden, damit alte Plaene speicherbar bleiben
select t.ok(t.plan_err(jsonb_build_array(jsonb_build_object('id', (t.room('Flur')).id, 'name', 'Flur', 'x', 0, 'y', 0, 'w', 3, 'h', 4),
  jsonb_build_object('id', (t.room('Küche')).id, 'name', 'Küche', 'x', 2, 'y', 0, 'w', 4, 'h', 3),
  jsonb_build_object('id', (t.room('Bad')).id, 'name', 'Bad', 'x', 2, 'y', 3, 'w', 3, 'h', 3))) = '', 'Ueberschneidung alter Rechtecke wird nicht geprueft');

-- ---------------------------------------------------------------- Freie Formen
select t.plan(t.base() || '[{"id":"n5","name":"Wintergarten","emoji":"🪴","kind":"wintergarten","x":0,"y":0,"w":1,"h":1,
  "cells":[[7,1,"F"],[8,1,"F"],[7,2,"F"],[8,2,"SW"],[6,2,"E"]]}]');
select t.ok((t.room('Wintergarten')).x = 6 and (t.room('Wintergarten')).y = 1 and (t.room('Wintergarten')).w = 3 and (t.room('Wintergarten')).h = 2,
  'umschliessendes Rechteck wird aus den Feldern berechnet');
select t.ok(jsonb_array_length((t.room('Wintergarten')).cells) = 5, 'Felder gespeichert');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[9,1,"Q"]]}]') like '%bad_cells%', 'unbekannte Form abgelehnt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[16,1,"F"]]}]') like '%bad_cells%', 'Feld ausserhalb des Rasters abgelehnt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[9,1,"F"],[9,1,"N"]]}]') like '%bad_cells%', 'Feld doppelt im selben Raum abgelehnt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[9,1]]}]') like '%bad_cells%', 'Feld ohne Form abgelehnt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[]}]') like '%bad_cells%', 'leere Feldliste abgelehnt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":"F"}]') like '%bad_cells%', 'cells muss eine Liste sein');
select t.ok(t.plan_err(t.base() || ('[{"name":"X","cells":[' || (select string_agg('[' || x || ',' || y || ',"F"]', ',') from generate_series(0, 15) x, generate_series(0, 12) y) || ']}]')::jsonb) like '%bad_cells%', 'zu viele Felder abgelehnt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[1,1,"F"]]}]') like '%overlap%', 'freie Form auf einem Rechteck abgelehnt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[9,1,"N"]]},{"name":"Y","cells":[[9,1,"S"]]}]') = '', 'zwei ergaenzende Haelften im selben Feld erlaubt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[9,1,"NW"]]},{"name":"Y","cells":[[9,1,"SE"]]}]') = '', 'zwei ergaenzende Dreiecke erlaubt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[9,1,"NW"]]},{"name":"Y","cells":[[9,1,"NE"]]}]') like '%overlap%', 'ueberlappende Dreiecke abgelehnt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[9,1,"N"]]},{"name":"Y","cells":[[9,1,"W"]]}]') like '%overlap%', 'Haelfte oben + links abgelehnt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[9,1,"N"]]},{"name":"Y","cells":[[9,1,"S"]]},{"name":"Z","cells":[[9,1,"S"]]}]') like '%overlap%', 'drei Stuecke in einem Feld abgelehnt');
select t.ok(t.plan_err(t.base() || '[{"name":"X","cells":[[4,3,"NE"]]}]') like '%overlap%', 'Dreieck in einem Rechteck-Feld abgelehnt');

-- alte Seite (ohne cells im Plan) laesst Form und Lage freigeformter Raeume in Ruhe
select t.plan(t.base() || jsonb_build_array(jsonb_build_object('id', (t.room('Wintergarten')).id, 'name', 'Wintergarten 1', 'x', 0, 'y', 7, 'w', 1, 'h', 1)));
select t.ok((t.room('Wintergarten 1')).x = 6 and jsonb_array_length((t.room('Wintergarten 1')).cells) = 5, 'alte Seite: Form bleibt, Name wird uebernommen');
-- neue Seite: cells null macht wieder ein Rechteck
select t.plan(t.base() || jsonb_build_array(jsonb_build_object('id', (t.room('Wintergarten 1')).id, 'name', 'Wintergarten', 'x', 6, 'y', 1, 'w', 3, 'h', 2, 'cells', null)));
select t.ok((t.room('Wintergarten')).cells is null and (t.room('Wintergarten')).w = 3, 'cells null: wieder Rechteck');

-- ---------------------------------------------------------------- Zusammenfuehren
select t.plan(t.base() || '[{"id":"a","name":"Flur","emoji":"🚪","cells":[[0,4,"F"],[0,5,"F"],[1,5,"F"]]}]');
insert into v values ('alt', t.rid('Flur', true)::text);
select public.hh_task_save(t.h(), jsonb_build_object('title', 'Flur fegen', 'freq_unit', 'woche', 'freq_n', 1, 'mode', 'fest', 'assignee', t.id('Anna'), 'room_id', (select val from v where k = 'alt')));
insert into v values ('m', public.hh_machine_save(t.h(), null, 'Trockner', '🌀', 90, (select val from v where k = 'alt')::uuid));
select public.hh_task_save(t.h(), jsonb_build_object('title', 'EG saugen', 'freq_unit', 'woche', 'freq_n', 1, 'mode', 'rotation', 'floor_id', (select val from v where k = 'eg'), 'split', true));
select public.hh_room_tick((t.task('EG saugen')).id, (select val from v where k = 'alt')::uuid, true);
select t.ok(t.ticks((select val from v where k = 'alt')::uuid) = 1, 'Vorbereitung: Haken am alten Flur');
-- Flur (oben, Rechteck 2x4) bleibt, der untere Flur geht in ihm auf
select t.plan(jsonb_build_array(
  jsonb_build_object('id', t.rid('Flur', false), 'name', 'Flur', 'emoji', '🚪',
    'cells', '[[0,0,"F"],[1,0,"F"],[0,1,"F"],[1,1,"F"],[0,2,"F"],[1,2,"F"],[0,3,"F"],[1,3,"F"],[0,4,"F"],[0,5,"F"],[1,5,"F"]]'::jsonb),
  jsonb_build_object('id', (t.room('Küche')).id, 'name', 'Küche', 'x', 2, 'y', 0, 'w', 4, 'h', 3),
  jsonb_build_object('id', (t.room('Bad')).id, 'name', 'Bad', 'x', 2, 'y', 3, 'w', 3, 'h', 3)),
  jsonb_build_object('merged', jsonb_build_object((select val from v where k = 'alt'), t.rid('Flur', false))));
select t.ok(t.cnt('Flur') = 1, 'nach dem Zusammenfuehren nur noch ein Flur');
select t.ok((t.task('Flur fegen')).room_id = (t.room('Flur')).id, 'Aufgabe haengt am bleibenden Raum');
select t.ok(t.mroom('Trockner') = (t.room('Flur')).id, 'Maschine steht im bleibenden Raum');
select t.ok(t.ticks((t.room('Flur')).id) = 1, 'Haken zieht mit um');
select t.ok((t.room('Flur')).h = 6 and jsonb_array_length((t.room('Flur')).cells) = 11, 'bleibender Raum hat die neue Form');
-- Zusammenfuehren in einen neuen (vorlaeufigen) Raum
select public.hh_task_save(t.h(), jsonb_build_object('title', 'Bad putzen', 'freq_unit', 'woche', 'freq_n', 1, 'mode', 'fest', 'assignee', t.id('Anna'), 'room_id', (t.room('Bad')).id));
select t.plan(jsonb_build_array(jsonb_build_object('id', (t.room('Flur')).id, 'name', 'Flur', 'cells', (t.room('Flur')).cells),
  jsonb_build_object('id', (t.room('Küche')).id, 'name', 'Küche', 'x', 2, 'y', 0, 'w', 4, 'h', 3),
  jsonb_build_object('id', 'n9', 'name', 'Bad', 'x', 2, 'y', 3, 'w', 4, 'h', 3)), jsonb_build_object('merged', jsonb_build_object((t.room('Bad')).id, 'n9')));
select t.ok((t.task('Bad putzen')).room_id = (t.room('Bad')).id and (t.room('Bad')).w = 4, 'Zusammenfuehren in neuen Raum (vorlaeufige id)');
-- ohne merged verliert die Aufgabe den Ort (wie bisher)
select t.plan(jsonb_build_array(jsonb_build_object('id', (t.room('Flur')).id, 'name', 'Flur', 'cells', (t.room('Flur')).cells),
  jsonb_build_object('id', (t.room('Küche')).id, 'name', 'Küche', 'x', 2, 'y', 0, 'w', 4, 'h', 3)));
select t.ok((t.task('Bad putzen')).room_id is null, 'ohne merged: Ort entfaellt wie bisher');
select t.ok(t.fehler('select public.hh_plan_save(t.h(), ''{"floors":[], "merged":[1]}'')') like '%bad_plan%', 'merged muss ein Objekt sein');

-- fremde Raeume lassen sich nicht hineinziehen
select t.als('Ben');
insert into v values ('h2', public.hh_household_save(null, 'Bens Bude', '🏠'));
select public.hh_plan_save((select val from v where k = 'h2')::uuid, '{"floors":[{"name":"Bude","rooms":[{"name":"Zimmer","x":0,"y":0,"w":2,"h":2}]}]}');
select t.als('Anna');
select t.ok(t.fehler('select public.hh_plan_save(''' || (select val from v where k = 'h2') || ''', ''{"floors":[]}'')') like '%forbidden%', 'fremder Haushalt gesperrt');
select t.plan(jsonb_build_array(jsonb_build_object('id', (t.room('Flur')).id, 'name', 'Flur', 'cells', (t.room('Flur')).cells)),
  jsonb_build_object('merged', jsonb_build_object((t.room('Zimmer')).id, (t.room('Flur')).id)));
select t.ok(t.cnt('Zimmer') = 1, 'merged mit fremder id aendert nichts');

-- ---------------------------------------------------------------- Zeichen-Etagen
select public.hh_plan_save(t.h(), jsonb_build_object('floors', jsonb_build_array(
  jsonb_build_object('id', (select val from v where k = 'eg'), 'name', 'Erdgeschoss', 'rooms', jsonb_build_array(jsonb_build_object('id', (t.room('Flur')).id, 'name', 'Flur', 'cells', (t.room('Flur')).cells))),
  jsonb_build_object('id', 'z1', 'name', 'Obergeschoss', 'mode', 'zeichnen', 'drawing', '{"walls":[[0,0,8,0],[8,0,8,5],[8,5,0,5],[0,5,0,0],[5,0,5,2.5]],
    "bounds":[[5,2.5,5,5]],"doors":[{"w":2,"t":0.5,"b":1,"f":1}],"windows":[{"w":0,"t":0.3,"b":1.5}],
    "areas":[{"id":"a1","pts":[[0,0],[5,0],[5,5],[0,5]]},{"id":"a2","pts":[[5,0],[8,0],[8,5],[5,5]]}]}'::jsonb,
    'rooms', '[{"name":"Wohnzimmer","emoji":"🛋️","area":"a1","x":0,"y":0,"w":5,"h":5},{"name":"Esszimmer","emoji":"🍽️","area":"a1","x":0,"y":0,"w":5,"h":5},
      {"name":"Küche OG","emoji":"🍳","area":"a2","x":5,"y":0,"w":3,"h":5,"cells":[[1,1,"F"]]}]'::jsonb))));
select t.ok((t.floor('Obergeschoss')).mode = 'zeichnen' and jsonb_array_length((t.floor('Obergeschoss')).drawing->'walls') = 5, 'Zeichen-Etage mit Waenden gespeichert');
select t.ok((t.room('Wohnzimmer')).area = 'a1' and (t.room('Esszimmer')).area = 'a1', 'zwei Nutzungen auf einer Flaeche');
select t.ok((t.room('Küche OG')).cells is null, 'auf Zeichen-Etagen keine Felder');
select t.ok((t.room('Flur')).area is null, 'Raster-Raeume ohne Flaeche');
select t.ok(t.fehler('select public.hh_plan_save(t.h(), ''{"floors":[{"name":"X","mode":"zeichnen","drawing":{"walls":[[0,0,20,0]]}}]}'')') like '%bad_drawing%', 'Wand ausserhalb abgelehnt');
select t.ok(t.fehler('select public.hh_plan_save(t.h(), ''{"floors":[{"name":"X","mode":"zeichnen","drawing":{"walls":[[0,0,1]]}}]}'')') like '%bad_drawing%', 'Wand mit drei Zahlen abgelehnt');
select t.ok(t.fehler('select public.hh_plan_save(t.h(), ''{"floors":[{"name":"X","mode":"zeichnen","drawing":{"walls":[[0,0,1,0]],"doors":[{"w":3,"t":0.5,"b":1}]}}]}'')') like '%bad_drawing%', 'Tuer auf fehlender Wand abgelehnt');
select t.ok(t.fehler('select public.hh_plan_save(t.h(), ''{"floors":[{"name":"X","mode":"zeichnen","drawing":{"walls":"x"}}]}'')') like '%bad_drawing%', 'walls muss eine Liste sein');
select t.ok(t.fehler('select public.hh_plan_save(t.h(), ''{"floors":[{"name":"X","mode":"kreide"}]}'')') like '%bad_plan%', 'unbekannte Etagen-Art abgelehnt');
select t.ok(public.hh_state(t.h())->'floors'->1->>'mode' = 'zeichnen' and public.hh_state(t.h())->'floors'->1->'drawing' ? 'walls', 'hh_state liefert die Zeichnung');
-- Etage ohne mode im Plan (alte Seite) bleibt Zeichen-Etage
select public.hh_plan_save(t.h(), jsonb_build_object('floors', jsonb_build_array(
  jsonb_build_object('id', (select val from v where k = 'eg'), 'name', 'Erdgeschoss', 'rooms', jsonb_build_array(jsonb_build_object('id', (t.room('Flur')).id, 'name', 'Flur', 'cells', (t.room('Flur')).cells))),
  jsonb_build_object('id', (t.floor('Obergeschoss')).id, 'name', 'Obergeschoss', 'rooms', jsonb_build_array(
    jsonb_build_object('id', (t.room('Wohnzimmer')).id, 'name', 'Wohnzimmer', 'x', 0, 'y', 0, 'w', 5, 'h', 5),
    jsonb_build_object('id', (t.room('Esszimmer')).id, 'name', 'Esszimmer', 'x', 0, 'y', 0, 'w', 5, 'h', 5))))));
select t.ok((t.floor('Obergeschoss')).mode = 'zeichnen' and (t.floor('Obergeschoss')).drawing is not null and (t.room('Wohnzimmer')).area = 'a1',
  'alte Seite: Zeichen-Etage und Flaechen bleiben');
select t.ok(t.cnt('Küche OG') = 0, 'fehlender Raum wird entfernt');
-- ganze Hausaufgabe umfasst auch die Raeume der Zeichen-Etage
select public.hh_task_save(t.h(), jsonb_build_object('title', 'Haus saugen', 'freq_unit', 'woche', 'freq_n', 1, 'mode', 'rotation', 'split', true));
select t.ok(jsonb_array_length((select x from jsonb_array_elements(public.hh_state(t.h())->'tasks') x where x->>'title' = 'Haus saugen')->'rooms') = 3, 'Haus-Aufgabe umfasst alle Raeume');

reset role;
\o
select 'Alle Haushalt-Grundriss-Tests bestanden';
rollback;
