-- Tests fuer haushalt_dashboard_essen.sql (Essen heute/morgen in der Wohnzimmer-Ansicht). Braucht haushalt.sql,
-- haushalt_rhythmus.sql, haushalt_essen.sql und haushalt_dashboard.sql in der lokalen DB, Testdaten (Anna, Ben, Hugo).
-- Spielt die Datei selbst in der Transaktion ein und rollt am Ende alles zurueck.
-- Start (PowerShell, im Worktree):
--   docker cp supabase\haushalt_dashboard_essen.sql supabase_db_skeison:/tmp/dbe.sql
--   docker cp hosting\dev\lokal-db\haushalt-dashboard-essen-tests.sql supabase_db_skeison:/tmp/dbe-tests.sql
--   docker exec supabase_db_skeison psql -U postgres -d postgres -v sql=/tmp/dbe.sql -f /tmp/dbe-tests.sql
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
create function t.anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  select set_config('request.jwt.claim.sub', '', true);
$$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.heute() returns date language sql security definer as $$ select private.hh_today() $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
\o /dev/null
set local role authenticated;
select t.als('Anna');
insert into v values ('h', public.hh_household_save(null, 'Essenstest', '🏡'));
insert into v values ('tok', public.hh_view_device_create((select val from v where k = 'h')::uuid, 'Wohnzimmer'));
select t.als('Hugo'); insert into v values ('h2', public.hh_household_save(null, 'Hugos Bude', '🏠'));
insert into v values ('tok2', public.hh_view_device_create((select val from v where k = 'h2')::uuid, 'Hugo'));
select t.als('Anna');
\o
select t.anon();
select t.ok(public.hh_dashboard_essen((select val from v where k = 'tok')) = '{"today": null, "tomorrow": null}'::jsonb, 'Ohne Plan: heute und morgen leer');
select t.als('Anna');
insert into v values ('m', public.hh_meal_save((select val from v where k = 'h')::uuid, null, '{"name": "Spaghetti Bolognese", "emoji": "🍝"}'));
select public.hh_meal_days_set((select val from v where k = 'h')::uuid, jsonb_build_array(
  jsonb_build_object('day', t.heute(), 'meal', (select val from v where k = 'm')),
  jsonb_build_object('day', t.heute() + 1, 'meal', null, 'label', 'Essen gehen')));
select t.anon();
select t.ok(public.hh_dashboard_essen((select val from v where k = 'tok'))->'today'->>'name' = 'Spaghetti Bolognese', 'Heute: Gericht aus dem Plan (ohne Anmeldung, nur Schluessel)');
select t.ok(public.hh_dashboard_essen((select val from v where k = 'tok'))->'today'->>'emoji' = '🍝', 'Heute: Symbol');
select t.ok(public.hh_dashboard_essen((select val from v where k = 'tok'))->'tomorrow'->>'label' = 'Essen gehen', 'Morgen: Text ohne Gericht');
select t.ok(public.hh_dashboard_essen((select val from v where k = 'tok2')) = '{"today": null, "tomorrow": null}'::jsonb, 'Anderer Haushalt sieht das Essen nicht');
select t.ok(t.fehler('select public.hh_dashboard_essen(''falsch'')') like '%device_unknown%', 'Falscher Schluessel: device_unknown');
select t.ok(public.hh_dashboard((select val from v where k = 'tok')) ? 'open', 'hh_dashboard unveraendert nutzbar');
reset role;
rollback;
\echo 'Alle Tests durchgelaufen (zurueckgerollt).'
