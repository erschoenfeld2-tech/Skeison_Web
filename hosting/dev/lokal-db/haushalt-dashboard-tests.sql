-- Tests fuer haushalt_dashboard.sql (Wohnzimmer-Ansicht: Geraete koppeln, nur lesen). Braucht haushalt.sql und
-- haushalt_rhythmus.sql in der lokalen DB und Testdaten aus testdaten.sql (Anna, Ben, Cara, Hugo).
-- Spielt haushalt_dashboard.sql selbst in der Transaktion ein und rollt am Ende alles zurueck (lokale DB bleibt wie sie war).
-- Start (PowerShell, im Worktree):
--   docker cp supabase\haushalt_dashboard.sql supabase_db_skeison:/tmp/haushalt_dashboard.sql
--   docker cp hosting\dev\lokal-db\haushalt-dashboard-tests.sql supabase_db_skeison:/tmp/haushalt-dashboard-tests.sql
--   docker exec supabase_db_skeison psql -U postgres -d postgres -v sql=/tmp/haushalt_dashboard.sql -f /tmp/haushalt-dashboard-tests.sql
\set ON_ERROR_STOP 1
begin;
\i :sql
\i :sql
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
create function t.anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select set_config('request.jwt.claim.sub', '', true);
$$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.task(p_title text) returns public.hh_tasks language sql security definer as $$ select * from public.hh_tasks where title = p_title $$;
create function t.setdue(p_title text, d date) returns void language sql security definer as $$ update public.hh_tasks set next_due = d where title = p_title $$;
create function t.alt(p_hash_von text) returns void language sql security definer as $$
  update public.hh_view_devices set created_at = now() - interval '25 hours' where name = p_hash_von $$;
create function t.heute() returns date language sql security definer as $$ select private.hh_today() $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
\o /dev/null

set local role authenticated;
select t.als('Anna');
insert into v values ('h', public.hh_household_save(null, 'WG Sonnenweg', '🏡'));
insert into v values ('code', public.hh_invite((select val from v where k = 'h')::uuid));
select t.als('Ben'); select public.hh_join((select val from v where k = 'code'));
select t.als('Hugo'); insert into v values ('h2', public.hh_household_save(null, 'Hugos Bude', '🏠'));
select t.als('Anna');
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Müll', 'emoji', '🗑️', 'area', 'Küche', 'freq_unit', 'tag', 'freq_n', 1, 'mode', 'fest', 'assignee', t.id('Ben')));
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Bad', 'emoji', '🛁', 'freq_unit', 'woche', 'freq_n', 1, 'effort', 2, 'mode', 'frei'));
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Fenster', 'emoji', '🪟', 'freq_unit', 'monat', 'freq_n', 1, 'mode', 'fest', 'assignee', t.id('Anna')));
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Spülen', 'emoji', '🍽️', 'freq_unit', 'tag', 'freq_n', 1, 'mode', 'fest', 'assignee', t.id('Anna')));
select t.setdue('Bad', t.heute() - 5);
select t.setdue('Fenster', t.heute() + 3);
select public.hh_done((t.task('Spülen')).id);
insert into v values ('m', public.hh_machine_save((select val from v where k = 'h')::uuid, null, 'Waschmaschine', '🧺', 120, null));
select public.hh_machine_start((select val from v where k = 'm')::uuid);

-- ---------------------------------------------------------------- Koppeln
select t.ok(t.fehler('select public.hh_view_device_create(''' || (select val from v where k = 'h2') || ''', ''x'')') like '%forbidden%', 'Fremder Haushalt: kein Koppeln');
insert into v values ('tok', public.hh_view_device_create((select val from v where k = 'h')::uuid, '  Wohnzimmer  '));
select t.ok((select val from v where k = 'tok') ~ '^[0-9a-f]{48}$', 'Schluessel: 48 Hex-Zeichen, nur einmal im Klartext');
select t.ok(jsonb_array_length(public.hh_view_devices((select val from v where k = 'h')::uuid)) = 1, 'Liste: ein Geraet');
select t.ok((public.hh_view_devices((select val from v where k = 'h')::uuid)->0->>'name') = 'Wohnzimmer', 'Name wird getrimmt');
select t.ok((public.hh_view_devices((select val from v where k = 'h')::uuid)->0->>'waiting') = 'true', 'Noch nicht geoeffnet: wartet');
select t.ok(not (public.hh_view_devices((select val from v where k = 'h')::uuid)::text like '%' || (select val from v where k = 'tok') || '%'), 'Liste enthaelt den Schluessel nicht');
select t.ok(t.fehler('select * from public.hh_view_devices') like '%permission denied%', 'Tabelle direkt gesperrt (authenticated)');
select t.als('Hugo');
select t.ok(t.fehler('select public.hh_view_devices(''' || (select val from v where k = 'h') || ''')') like '%forbidden%', 'Fremde sehen die Geraete nicht');

-- ---------------------------------------------------------------- Ansicht ohne Anmeldung
reset role; set local role anon; select t.anon();
select t.ok(t.fehler('select * from public.hh_view_devices') like '%permission denied%', 'Tabelle direkt gesperrt (anon)');
select t.ok(t.fehler('select public.hh_view_devices(''' || (select val from v where k = 'h') || ''')') like '%permission denied%', 'Liste nicht fuer anon');
select t.ok(t.fehler('select public.hh_view_device_create(''' || (select val from v where k = 'h') || ''', ''x'')') like '%permission denied%', 'Koppeln nicht fuer anon');
select t.ok(t.fehler('select public.hh_dashboard(''falsch'')') like '%device_unknown%', 'Falscher Schluessel: device_unknown');
select t.ok(t.fehler('select public.hh_dashboard(null)') like '%device_unknown%', 'Kein Schluessel: device_unknown');
insert into v values ('d', public.hh_dashboard((select val from v where k = 'tok'))::text);
select t.ok(((select val from v where k = 'd')::jsonb->'household'->>'name') = 'WG Sonnenweg', 'Haushaltsname');
select t.ok(jsonb_array_length((select val from v where k = 'd')::jsonb->'members') = 2, 'Zwei Mitglieder');
select t.ok(((select val from v where k = 'd')::jsonb->'members') @> jsonb_build_array(jsonb_build_object('name', 'Anna', 'done', 1)), 'Vorname und Wochenzaehler');
select t.ok(not ((select val from v where k = 'd')::jsonb::text ~* '(email|birth|geburt|@)'), 'Keine E-Mails, keine Geburtstage');
select t.ok(not ((select val from v where k = 'd')::jsonb::text like '%Hugo%'), 'Nichts aus fremden Haushalten');
select t.ok(jsonb_array_length((select val from v where k = 'd')::jsonb->'open') = 2, 'Offen: heute faellig und ueberfaellig (nicht die kommende)');
select t.ok(((select val from v where k = 'd')::jsonb->'open'->0->>'title') = 'Bad' and ((select val from v where k = 'd')::jsonb->'open'->0->>'who') is null, 'Ueberfaellig zuerst, "wer Zeit hat" ohne Person');
select t.ok(((select val from v where k = 'd')::jsonb->'open'->1->>'who') = t.id('Ben')::text and ((select val from v where k = 'd')::jsonb->'open'->1->>'place') = 'Küche', 'Feste Person und Ort');
select t.ok(jsonb_array_length((select val from v where k = 'd')::jsonb->'done_today') = 1 and ((select val from v where k = 'd')::jsonb->'done_today'->0->>'title') = 'Spülen', 'Heute erledigt');
select t.ok(jsonb_array_length((select val from v where k = 'd')::jsonb->'week') = 7, 'Woche: 7 Tage');
select t.ok((select sum((x->>'done')::int) from jsonb_array_elements((select val from v where k = 'd')::jsonb->'week') x) = 1, 'Woche: ein Erledigt');
select t.ok(((select val from v where k = 'd')::jsonb->'machines'->0->'run'->>'status') = 'running', 'Maschine laeuft');
reset role;
select t.ok((select last_seen is not null from public.hh_view_devices where name = 'Wohnzimmer'), 'last_seen gesetzt');

-- ---------------------------------------------------------------- Verfallen und entkoppeln
set local role authenticated; select t.als('Ben');
insert into v values ('tok2', public.hh_view_device_create((select val from v where k = 'h')::uuid, 'Flur'));
select t.alt('Flur');
reset role; set local role anon; select t.anon();
select t.ok(t.fehler('select public.hh_dashboard(''' || (select val from v where k = 'tok2') || ''')') like '%device_unknown%', 'Nie geoeffneter Link verfaellt nach 24 Stunden');
select t.ok(public.hh_dashboard((select val from v where k = 'tok')) is not null, 'Benutzter Schluessel gilt weiter');
reset role; set local role authenticated; select t.als('Ben');
select t.ok(jsonb_array_length(public.hh_view_devices((select val from v where k = 'h')::uuid)) = 1, 'Verfallener Link steht nicht in der Liste');
insert into v values ('dev', public.hh_view_devices((select val from v where k = 'h')::uuid)->0->>'id');
select t.als('Hugo');
select t.ok(t.fehler('select public.hh_view_device_revoke(''' || (select val from v where k = 'dev') || ''')') like '%forbidden%', 'Fremde koennen nicht entkoppeln');
select t.als('Ben');
select public.hh_view_device_revoke((select val from v where k = 'dev')::uuid);
select t.ok(jsonb_array_length(public.hh_view_devices((select val from v where k = 'h')::uuid)) = 0, 'Ben (Mitglied) entkoppelt Annas Geraet');
reset role; set local role anon; select t.anon();
select t.ok(t.fehler('select public.hh_dashboard(''' || (select val from v where k = 'tok') || ''')') like '%device_unknown%', 'Entkoppelt: device_unknown');

-- ---------------------------------------------------------------- Grenze
reset role; set local role authenticated; select t.als('Anna');
select public.hh_view_device_create((select val from v where k = 'h')::uuid, 'G' || i) from generate_series(1, 10) i;
select t.ok(t.fehler('select public.hh_view_device_create(''' || (select val from v where k = 'h') || ''', ''Elf'')') like '%too_many_devices%', 'Hoechstens 10 Geraete je Haushalt');

reset role;
\o
select 'Alle Haushalt-Dashboard-Tests bestanden';
rollback;
