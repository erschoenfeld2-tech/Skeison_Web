-- Tests fuer haushalt_pflicht.sql (Daueraufgaben mit Pflichtperson). Braucht die lokale DB mit den Haushalt-Dateien bis
-- haushalt_dauer.sql und die Konten aus testdaten.sql. Spielt die Datei in der Transaktion zweimal ein, rollt alles zurueck.
--   docker cp supabase\haushalt_pflicht.sql supabase_db_skeison:/tmp/pflicht.sql
--   docker cp hosting\dev\lokal-db\haushalt-pflicht-tests.sql supabase_db_skeison:/tmp/pflicht-tests.sql
--   docker exec supabase_db_skeison psql -U postgres -d postgres -v sql=/tmp/pflicht.sql -f /tmp/pflicht-tests.sql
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
create function t.json(p_id uuid, p_plus integer default 0) returns jsonb language sql security definer as $$ select private.hh_task_json(t, private.hh_today() + p_plus) from public.hh_tasks t where id = p_id $$;
create function t.punkte(p_id uuid) returns int[] language sql security definer as $$ select array_agg(points::int order by id) from public.hh_log where task_id = p_id and kind = 'done' $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
\o /dev/null
set local role authenticated;
select t.als('Anna');
insert into v values ('h', public.hh_household_save(null, 'Pflichttest', '🏡'));
insert into v values ('code', public.hh_invite((select val from v where k = 'h')::uuid));
select t.als('Ben'); select public.hh_join((select val from v where k = 'code'));
select t.als('Hugo'); insert into v values ('h2', public.hh_household_save(null, 'Hugos Bude', '🏠'));
select t.als('Anna');
insert into v values ('d', public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Ausraeumen', 'freq_unit', 'dauer', 'freq_n', 1, 'mode', 'frei', 'effort', 1)));
\o
select t.ok(t.json((select val from v where k = 'd')::uuid)->>'duty' = '' and t.json((select val from v where k = 'd')::uuid)->>'duty_who' is null, 'ohne Pflicht: niemand eingeteilt');
select public.hh_task_duty((select val from v where k = 'd')::uuid, 'rotation', 1);
select t.ok((t.json((select val from v where k = 'd')::uuid)->>'duty_who')::uuid = t.id('Anna'), 'reihum: Anna faengt an');
select t.ok((t.json((select val from v where k = 'd')::uuid)->>'duty_next')::uuid = t.id('Ben'), 'danach Ben');
select t.ok((t.json((select val from v where k = 'd')::uuid, 1)->>'duty_who')::uuid = t.id('Ben'), 'morgen Ben');
select t.ok((t.json((select val from v where k = 'd')::uuid, 2)->>'duty_who')::uuid = t.id('Anna'), 'uebermorgen wieder Anna');
-- Ben erledigt dreimal: Annas Pflicht bleibt offen
select t.als('Ben');
select public.hh_done((select val from v where k = 'd')::uuid);
select public.hh_done((select val from v where k = 'd')::uuid);
select public.hh_done((select val from v where k = 'd')::uuid);
select public.hh_done((select val from v where k = 'd')::uuid);
select t.ok((t.json((select val from v where k = 'd')::uuid)->>'duty_open')::boolean, 'fremde Durchgaenge erfuellen die Pflicht nicht');
select t.ok(t.punkte((select val from v where k = 'd')::uuid) = array[1,1,1,0], 'nach 3 Durchgaengen keine Punkte');
select t.als('Anna');
select public.hh_done((select val from v where k = 'd')::uuid);
select t.ok((t.punkte((select val from v where k = 'd')::uuid))[5] = 1, 'Pflicht-Durchgang zaehlt trotz Deckel');
select t.ok(not (t.json((select val from v where k = 'd')::uuid)->>'duty_open')::boolean, 'Pflicht erledigt');
select public.hh_done((select val from v where k = 'd')::uuid);
select t.ok((t.punkte((select val from v where k = 'd')::uuid))[6] = 0, 'danach wieder gedeckelt');
select t.ok(jsonb_array_length(t.json((select val from v where k = 'd')::uuid)->'today_log') = 4, 'Verlauf von heute (hoechstens 4)');
-- woechentlich: eine Woche dieselbe Person
select public.hh_task_duty((select val from v where k = 'd')::uuid, 'rotation', 7);
select t.ok(t.json((select val from v where k = 'd')::uuid)->>'duty_who' <> t.json((select val from v where k = 'd')::uuid, 7)->>'duty_who', 'woechentlich wechselt je Woche');
-- feste Person
select public.hh_task_duty((select val from v where k = 'd')::uuid, 'fest', 1, t.id('Ben'));
select t.ok((t.json((select val from v where k = 'd')::uuid, 1)->>'duty_who')::uuid = t.id('Ben'), 'feste Person');
select t.ok(t.fehler(format('select public.hh_task_duty(%L, ''fest'', 1, %L)', (select val from v where k = 'd'), t.id('Hugo'))) like '%bad_user%', 'fremde Person abgelehnt');
select t.als('Hugo');
select t.ok(t.fehler(format('select public.hh_task_duty(%L, ''rotation'', 1)', (select val from v where k = 'd'))) like '%forbidden%', 'fremder Haushalt darf nicht');
select t.als('Anna');
select t.ok(public.hh_state((select val from v where k = 'h')::uuid) is not null, 'hh_state laeuft');
select t.ok(public.hh_calendar_chores(now(), now() + interval '2 days') is not null, 'Kalender laeuft');
reset role;
insert into v values ('tok', 'x');
rollback;
