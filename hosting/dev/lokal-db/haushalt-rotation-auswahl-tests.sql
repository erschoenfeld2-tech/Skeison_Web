-- Tests fuer haushalt_rotation_auswahl.sql (Mitglieder aus einer Rotation herausnehmen). Braucht haushalt.sql und
-- haushalt_rhythmus.sql in der lokalen DB und Testdaten aus testdaten.sql (Anna, Ben, Cara, Hugo).
-- Spielt die Datei selbst in der Transaktion ein (zweimal: mehrfach ausfuehrbar) und rollt am Ende alles zurueck.
-- Start (PowerShell, im Worktree):
--   docker cp supabase\haushalt_rotation_auswahl.sql supabase_db_skeison:/tmp/rot.sql
--   docker cp hosting\dev\lokal-db\haushalt-rotation-auswahl-tests.sql supabase_db_skeison:/tmp/rot-tests.sql
--   docker exec supabase_db_skeison psql -U postgres -d postgres -v sql=/tmp/rot.sql -f /tmp/rot-tests.sql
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
create function t.pool(p_id uuid) returns uuid[] language sql security definer as $$ select private.hh_pool(t) from public.hh_tasks t where id = p_id $$;
create function t.json(p_id uuid) returns jsonb language sql security definer as $$ select private.hh_task_json(t, private.hh_today()) from public.hh_tasks t where id = p_id $$;
create function t.heute() returns date language sql security definer as $$ select private.hh_today() $$;
create function t.who(p_id uuid, d date) returns uuid language sql security definer as $$ select private.hh_who_on(t, d) from public.hh_tasks t where id = p_id $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
\o /dev/null

set local role authenticated;
select t.als('Anna');
insert into v values ('h', public.hh_household_save(null, 'Rotationstest', '🏡'));
insert into v values ('code', public.hh_invite((select val from v where k = 'h')::uuid));
select t.als('Ben'); select public.hh_join((select val from v where k = 'code'));
select t.als('Cara'); select public.hh_join((select val from v where k = 'code'));
select t.als('Hugo'); insert into v values ('h2', public.hh_household_save(null, 'Hugos Bude', '🏠'));
select t.als('Anna');
insert into v values ('r', public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Bad', 'freq_unit', 'woche', 'freq_n', 1,
  'mode', 'rotation', 'assignee', t.id('Ben'), 'rot_order', jsonb_build_array(t.id('Anna'), t.id('Ben'), t.id('Cara')))));
insert into v values ('f', public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Blumen', 'freq_unit', 'woche', 'freq_n', 1, 'mode', 'frei')));
\o

select t.ok(array_length(t.pool((select val from v where k = 'r')::uuid), 1) = 3, 'Ohne Auswahl: alle drei im Kreis');
-- Ben (gerade dran) herausnehmen -> naechste Person ist dran, Kreis ohne Ben
select public.hh_task_rot_skip((select val from v where k = 'r')::uuid, array[t.id('Ben')]);
select t.ok(t.pool((select val from v where k = 'r')::uuid) = array[t.id('Anna'), t.id('Cara')], 'Kreis ohne Ben, Reihenfolge bleibt');
select t.ok((t.task((select val from v where k = 'r')::uuid)).assignee <> t.id('Ben'), 'Ben war dran: jemand anderes uebernimmt');
select t.ok(t.json((select val from v where k = 'r')::uuid)->'pool' = to_jsonb(array[t.id('Anna'), t.id('Cara')]), 'hh_task_json.pool ohne Ben (liest die Seite)');
-- Erledigen wechselt nur zwischen Anna und Cara
select public.hh_done((select val from v where k = 'r')::uuid);
select t.ok((t.task((select val from v where k = 'r')::uuid)).assignee in (t.id('Anna'), t.id('Cara')), 'Nach Erledigen: wieder Anna oder Cara');
select public.hh_done((select val from v where k = 'r')::uuid);
select t.ok((t.task((select val from v where k = 'r')::uuid)).assignee in (t.id('Anna'), t.id('Cara')), 'Nach zweitem Erledigen: nie Ben');
-- hh_task_save aendert die Auswahl nicht
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('id', (select val from v where k = 'r'), 'title', 'Bad putzen', 'mode', 'rotation'));
select t.ok(not (t.id('Ben') = any(t.pool((select val from v where k = 'r')::uuid))), 'Speichern der Aufgabe behaelt die Auswahl');
-- Nicht alle herausnehmen
select t.ok(t.fehler('select public.hh_task_rot_skip(''' || (select val from v where k = 'r') || ''', array[''' || t.id('Anna') || '''::uuid, ''' || t.id('Ben') || '''::uuid, ''' || t.id('Cara') || '''::uuid])') like '%bad_skip%', 'Alle herausnehmen: bad_skip');
select t.ok(array_length(t.pool((select val from v where k = 'r')::uuid), 1) = 2, 'Nach dem Fehler unveraendert');
-- Fremde und Unbekannte
select t.als('Hugo');
select t.ok(t.fehler('select public.hh_task_rot_skip(''' || (select val from v where k = 'r') || ''', ''{}'')') like '%forbidden%', 'Fremder Haushalt: forbidden');
select t.als('Anna');
select public.hh_task_rot_skip((select val from v where k = 'r')::uuid, array[t.id('Ben'), t.id('Hugo'), t.id('Ben')]);
select t.ok((t.task((select val from v where k = 'r')::uuid)).rot_skip = array[t.id('Ben')], 'Nicht-Mitglieder und Doppelte fallen weg');
-- Auswahl gilt nur fuer Rotation: bei "wer Zeit hat" bleiben alle im Kreis
select public.hh_task_rot_skip((select val from v where k = 'f')::uuid, array[t.id('Ben')]);
select t.ok(array_length(t.pool((select val from v where k = 'f')::uuid), 1) = 3, 'Wer Zeit hat: Auswahl wirkt nicht');
-- Wieder aufnehmen
select public.hh_task_rot_skip((select val from v where k = 'r')::uuid, '{}');
select t.ok(array_length(t.pool((select val from v where k = 'r')::uuid), 1) = 3, 'Wieder aufgenommen: alle drei');
-- Zeit-Rotation (woechentlich): Ben nie am Zug
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('id', (select val from v where k = 'r'), 'mode', 'rotation', 'rot_every', 'wochen', 'rot_n', 1,
  'rot_first', t.id('Anna'), 'rot_start', t.heute()));
select public.hh_task_rot_skip((select val from v where k = 'r')::uuid, array[t.id('Ben')]);
select t.ok(not exists (select 1 from generate_series(0, 8) w
  where t.who((select val from v where k = 'r')::uuid, t.heute() + w * 7) = t.id('Ben')), 'Wochen-Rotation: Ben 9 Wochen lang nie dran');
reset role;
rollback;
\echo 'Alle Tests durchgelaufen (zurueckgerollt).'
