-- Tests fuer haushalt_dauer.sql (Rhythmus "Dauernd": mehrmals am Tag, Punkte je Tag gedeckelt, Maschine dauernd anstellen).
-- Braucht haushalt.sql, haushalt_rhythmus.sql, haushalt_dashboard.sql und haushalt_rotation_auswahl.sql in der lokalen DB
-- und Testdaten aus testdaten.sql (Anna, Ben, Cara, Hugo). Spielt die Datei selbst in der Transaktion ein (zweimal:
-- mehrfach ausfuehrbar) und rollt am Ende alles zurueck.
-- Start (PowerShell, im Worktree):
--   docker cp supabase\haushalt_dauer.sql supabase_db_skeison:/tmp/dauer.sql
--   docker cp hosting\dev\lokal-db\haushalt-dauer-tests.sql supabase_db_skeison:/tmp/dauer-tests.sql
--   docker exec supabase_db_skeison psql -U postgres -d postgres -v sql=/tmp/dauer.sql -f /tmp/dauer-tests.sql
\set ON_ERROR_STOP 1
begin;
\i :sql
\i :sql
create schema t;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'FEHLER: %', msg; end if;
  raise notice 'ok  %', msg;
end $$;
create function t.id(n text) returns uuid language sql security definer as $$ select id from public.wl_profiles where name = n limit 1 $$;
create function t.als(n text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', t.id(n), 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', t.id(n)::text, true);
$$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.task(p_id uuid) returns public.hh_tasks language sql security definer as $$ select * from public.hh_tasks where id = p_id $$;
create function t.json(p_id uuid) returns jsonb language sql security definer as $$ select private.hh_task_json(t, private.hh_today()) from public.hh_tasks t where id = p_id $$;
create function t.heute() returns date language sql security definer as $$ select private.hh_today() $$;
create function t.punkte(p_id uuid) returns int[] language sql security definer as $$ select array_agg(points::int order by id) from public.hh_log where task_id = p_id and kind = 'done' $$;
create function t.lastlog(p_id uuid) returns bigint language sql security definer as $$ select max(id) from public.hh_log where task_id = p_id $$;
create function t.alt(p_id uuid, d integer) returns void language sql security definer as $$ update public.hh_tasks set next_due = next_due - d where id = p_id $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
\o /dev/null

set local role authenticated;
select t.als('Anna');
insert into v values ('h', public.hh_household_save(null, 'Dauertest', '🏡'));
insert into v values ('code', public.hh_invite((select val from v where k = 'h')::uuid));
select t.als('Ben'); select public.hh_join((select val from v where k = 'code'));
select t.als('Hugo'); insert into v values ('h2', public.hh_household_save(null, 'Hugos Bude', '🏠'));
select t.als('Anna');
insert into v values ('d', public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Katzenklo', 'freq_unit', 'dauer', 'freq_n', 1,
  'mode', 'frei', 'effort', 2)));
insert into v values ('w', public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Bad', 'freq_unit', 'woche', 'freq_n', 1, 'mode', 'frei')));
\o

select t.ok((t.task((select val from v where k = 'd')::uuid)).freq_unit = 'dauer', 'Aufgabe mit Rhythmus dauer gespeichert');
select t.ok((t.json((select val from v where k = 'd')::uuid)->>'today_n')::int = 0, 'heute noch 0x');
-- Mehrmals am Tag, von beiden abhakbar
select public.hh_done((select val from v where k = 'd')::uuid);
select t.ok((t.task((select val from v where k = 'd')::uuid)).next_due = t.heute(), 'Nach dem Abhaken weiter heute faellig');
select t.ok((t.task((select val from v where k = 'd')::uuid)).active, 'bleibt aktiv');
select t.als('Ben');
select public.hh_done((select val from v where k = 'd')::uuid);
select t.ok((t.json((select val from v where k = 'd')::uuid)->>'today_n')::int = 2, 'heute 2x (Anna und Ben)');
select t.ok((t.json((select val from v where k = 'd')::uuid)->>'today_by')::uuid = t.id('Ben'), 'zuletzt Ben');
select public.hh_done((select val from v where k = 'd')::uuid);
select public.hh_done((select val from v where k = 'd')::uuid);
select t.ok(t.punkte((select val from v where k = 'd')::uuid) = array[2, 2, 2, 0], 'Punkte: drei Durchgaenge zaehlen, der vierte 0');
select t.ok((t.json((select val from v where k = 'd')::uuid)->>'today_n')::int = 4, 'Statistik zaehlt alle 4');
-- Rueckgaengig nimmt den letzten Durchgang
select public.hh_undo(t.lastlog((select val from v where k = 'd')::uuid));
select t.ok((t.json((select val from v where k = 'd')::uuid)->>'today_n')::int = 3, 'Rueckgaengig: wieder 3x');
select t.ok((t.task((select val from v where k = 'd')::uuid)).next_due = t.heute(), 'Rueckgaengig: weiter heute');
-- Stufe steigt nicht, auch wenn tagelang nichts passiert
reset role; select t.alt((select val from v where k = 'd')::uuid, 9); set local role authenticated; select t.als('Anna');
select t.ok((t.json((select val from v where k = 'd')::uuid)->>'level')::int = 2, 'Nach 9 Tagen: Stufe bleibt bei der Intensitaet');
select t.ok(not (t.json((select val from v where k = 'd')::uuid)->>'urgent')::boolean, 'nicht dringend');
select public.hh_done((select val from v where k = 'd')::uuid);
select t.ok((t.task((select val from v where k = 'd')::uuid)).next_due = t.heute(), 'Aus der Vergangenheit abgehakt: heute faellig');
-- Normale Aufgaben unveraendert
select public.hh_done((select val from v where k = 'w')::uuid);
select t.ok((t.task((select val from v where k = 'w')::uuid)).next_due = t.heute() + 7, 'Woechentliche Aufgabe springt wie bisher eine Woche');
select t.ok(not (t.json((select val from v where k = 'w')::uuid) ? 'today_n'), 'normale Aufgabe ohne today_n');
-- Maschine: Anstellen dauernd (p_start_days = 0)
\o /dev/null
insert into v values ('m', public.hh_machine_save((select val from v where k = 'h')::uuid, null, 'Spülmaschine', '🍽️', 120, null));
select public.hh_machine_tasks((select val from v where k = 'm')::uuid, 0, true);
insert into v values ('ms', null);
\o
reset role;
update v set val = (select id::text from public.hh_tasks where machine_id = (select val from v where k = 'm')::uuid and machine_kind = 'start') where k = 'ms';
set local role authenticated; select t.als('Anna');
select t.ok((t.task((select val from v where k = 'ms')::uuid)).freq_unit = 'dauer' and (t.task((select val from v where k = 'ms')::uuid)).mode = 'frei', 'Anstellen dauernd, wer Zeit hat');
select public.hh_machine_start((select val from v where k = 'm')::uuid);
select t.ok((t.json((select val from v where k = 'ms')::uuid)->>'today_n')::int = 1, 'Start hakt Anstellen ab (1x)');
select t.ok((t.task((select val from v where k = 'ms')::uuid)).next_due = t.heute(), 'Anstellen bleibt heute');
select t.ok(t.fehler('select public.hh_machine_start(''' || (select val from v where k = 'm') || ''')') like '%machine_running%', 'Laeuft schon: kein zweiter Start');
-- Zurueck auf alle 2 Tage
select public.hh_machine_tasks((select val from v where k = 'm')::uuid, 2, true);
select t.ok((t.task((select val from v where k = 'ms')::uuid)).freq_unit = 'tag' and (t.task((select val from v where k = 'ms')::uuid)).freq_n = 2
  and (t.task((select val from v where k = 'ms')::uuid)).mode = 'rotation', 'Zurueck auf alle 2 Tage, abwechselnd');
select public.hh_machine_tasks((select val from v where k = 'm')::uuid, 0, true);
select t.ok((t.task((select val from v where k = 'ms')::uuid)).freq_unit = 'dauer', 'Wieder dauernd');
select t.ok(t.fehler('select public.hh_machine_tasks(''' || (select val from v where k = 'm') || ''', -1, true)') like '%invalid%', 'Negative Tage: invalid');
-- Kalender: dauernde Aufgaben nur heute
select t.ok((select count(*) from jsonb_array_elements(public.hh_calendar_chores(now() - interval '1 day', now() + interval '30 days')) e
  where e->>'task' = (select val from v where k = 'd')) <= 1, 'Kalender: Katzenklo hoechstens einmal (nur heute)');
-- Fremder Haushalt
select t.als('Hugo');
select t.ok(t.fehler('select public.hh_done(''' || (select val from v where k = 'd') || ''')') like '%forbidden%', 'Fremder Haushalt: forbidden');
reset role;
-- Wohnzimmer-Ansicht und Widget: dauernd nicht unter offen
create temp table tk as select public.hh_view_device_create((select val from v where k = 'h')::uuid, 'Test') x
  from (select set_config('request.jwt.claims', json_build_object('sub', t.id('Anna'), 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', t.id('Anna')::text, true)) s;
select t.ok(not exists (select 1 from jsonb_array_elements(public.hh_dashboard((select x from tk)) -> 'open') e where e->>'title' in ('Katzenklo', 'Spülmaschine anstellen')),
  'Wohnzimmer-Ansicht: dauernde Aufgaben nicht unter offen');
rollback;
\echo 'Alle Tests durchgelaufen (zurueckgerollt).'
