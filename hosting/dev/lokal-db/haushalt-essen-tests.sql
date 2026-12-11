-- Tests fuer haushalt_essen.sql (Essensplaner). Braucht haushalt.sql in der lokalen DB und Testdaten aus testdaten.sql
-- (Anna, Ben, Hugo). Spielt haushalt_essen.sql in der Transaktion ein (wenn noch nicht da) und rollt am Ende alles zurueck.
-- Start (Git-Bash, im Worktree):
--   MSYS_NO_PATHCONV=1 docker cp supabase/haushalt_essen.sql supabase_db_skeison:/tmp/haushalt_essen.sql
--   MSYS_NO_PATHCONV=1 docker cp hosting/dev/lokal-db/haushalt-essen-tests.sql supabase_db_skeison:/tmp/haushalt-essen-tests.sql
--   MSYS_NO_PATHCONV=1 docker exec supabase_db_skeison psql -U postgres -d postgres -v sql=/tmp/haushalt_essen.sql -f /tmp/haushalt-essen-tests.sql
\set ON_ERROR_STOP 1
begin;
select to_regclass('public.hh_meals') is null as fehlt \gset
\if :fehlt
\i :sql
\endif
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
create function t.heute() returns date language sql security definer as $$ select private.hh_today() $$;
create function t.n(q text) returns bigint language plpgsql security definer as $$ declare r bigint; begin execute q into r; return r; end $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
\o /dev/null

-- Haushalt von Anna mit Ben; Hugo ist nicht dabei
select t.als('Anna');
set local role authenticated;
insert into v values ('h', public.hh_household_save(null, 'Essen-WG', '🏠')::text);
insert into v select 'code', public.hh_invite((select val::uuid from v where k = 'h'));
reset role; select t.als('Ben'); set local role authenticated;
select public.hh_join((select val from v where k = 'code'));
reset role;
\o

-- Direkter Tabellenzugriff gesperrt
set local role authenticated;
select t.ok(t.fehler('select * from public.hh_meals') like '%permission denied%', 'hh_meals fuer authenticated gesperrt');
select t.ok(t.fehler('select * from public.hh_shop') like '%permission denied%', 'hh_shop fuer authenticated gesperrt');
select t.ok(t.fehler('select * from public.hh_meal_days') like '%permission denied%', 'hh_meal_days fuer authenticated gesperrt');
reset role;
set local role anon;
select t.ok(t.fehler('select public.hh_meal_state(null)') like '%permission denied%', 'anon darf hh_meal_state nicht');
reset role;

-- Gericht anlegen (Anna), Zutaten werden bereinigt
select t.als('Anna'); set local role authenticated;
insert into v select 'm1', public.hh_meal_save((select val::uuid from v where k = 'h'), null,
  '{"name":"  Spaghetti  ","emoji":"🍝","ingredients":[{"n":"Nudeln","q":"500 g"},{"n":"  ","q":"x"},{"n":"Tomaten","q":""}],"note":"lecker"}')::text;
insert into v select 'm2', public.hh_meal_save((select val::uuid from v where k = 'h'), null, '{"name":"Curry","ingredients":[]}')::text;
select t.ok((public.hh_meal_state((select val::uuid from v where k = 'h')) -> 'meals') @> '[{"name":"Spaghetti","ingredients":[{"n":"Nudeln","q":"500 g"},{"n":"Tomaten","q":""}]}]', 'Gericht gespeichert, leere Zutat entfernt, Name getrimmt');
select t.ok(jsonb_array_length(public.hh_meal_state((select val::uuid from v where k = 'h')) -> 'meals') = 2, 'zwei Gerichte');
select t.ok(t.fehler($q$select public.hh_meal_save((select val::uuid from v where k = 'h'), null, '{"name":""}')$q$) like '%bad_name%', 'leerer Name abgelehnt');
select t.ok(t.fehler($q$select public.hh_meal_save((select val::uuid from v where k = 'h'), null, '{"name":"X","ingredients":[{"n":"$q$ || repeat('a', 41) || $q$"}]}')$q$) like '%bad_ingredients%', 'zu lange Zutat abgelehnt');
select t.ok(t.fehler($q$select public.hh_meal_save((select val::uuid from v where k = 'h'), null, '{"name":"X","ingredients":"nix"}')$q$) like '%bad_ingredients%', 'Zutaten keine Liste abgelehnt');

-- Plan setzen
select public.hh_meal_days_set((select val::uuid from v where k = 'h'), jsonb_build_array(
  jsonb_build_object('day', t.heute(), 'meal', (select val from v where k = 'm1')),
  jsonb_build_object('day', t.heute() + 1, 'meal', (select val from v where k = 'm2'), 'locked', true),
  jsonb_build_object('day', t.heute() + 2, 'label', 'Essen gehen')));
select t.ok(jsonb_array_length(public.hh_meal_state((select val::uuid from v where k = 'h')) -> 'days') = 3, 'drei Tage geplant');
select t.ok((public.hh_meal_state((select val::uuid from v where k = 'h')) -> 'days') @> jsonb_build_array(jsonb_build_object('day', t.heute() + 1, 'locked', true)), 'Tag festgehalten');
select t.ok(t.fehler($q$select public.hh_meal_days_set((select val::uuid from v where k = 'h'), jsonb_build_array(jsonb_build_object('day', t.heute() - 1, 'label', 'x')))$q$) like '%bad_day%', 'gestern nicht aenderbar');
select t.ok(t.fehler($q$select public.hh_meal_days_set((select val::uuid from v where k = 'h'), jsonb_build_array(jsonb_build_object('day', t.heute() + 61, 'label', 'x')))$q$) like '%bad_day%', 'mehr als 60 Tage voraus abgelehnt');
select t.ok(t.fehler($q$select public.hh_meal_days_set((select val::uuid from v where k = 'h'), jsonb_build_array(jsonb_build_object('day', t.heute(), 'meal', gen_random_uuid())))$q$) like '%bad_meal%', 'fremdes Gericht abgelehnt');
-- leerer, nicht festgehaltener Tag = Eintrag weg
select public.hh_meal_days_set((select val::uuid from v where k = 'h'), jsonb_build_array(jsonb_build_object('day', t.heute() + 2, 'label', '')));
select t.ok(jsonb_array_length(public.hh_meal_state((select val::uuid from v where k = 'h')) -> 'days') = 2, 'leerer Tag entfernt');

-- Ben (Mitglied) sieht dasselbe und darf aendern; Hugo nicht
reset role; select t.als('Ben'); set local role authenticated;
select t.ok(jsonb_array_length(public.hh_meal_state((select val::uuid from v where k = 'h')) -> 'meals') = 2, 'Ben sieht die Gerichte des Haushalts');
select public.hh_shop_set((select val::uuid from v where k = 'h'), jsonb_build_object('name', 'Nudeln', 'need', false, 'have', true, 'until', t.heute()));
select public.hh_shop_set((select val::uuid from v where k = 'h'), '{"name":"Salz","have":true}');
select public.hh_shop_set((select val::uuid from v where k = 'h'), '{"name":"  Kaffee  Bohnen ","need":true}');
reset role; select t.als('Hugo'); set local role authenticated;
select t.ok(t.fehler($q$select public.hh_meal_state((select val::uuid from v where k = 'h'))$q$) like '%forbidden%', 'Hugo darf den Plan nicht lesen');
select t.ok(t.fehler($q$select public.hh_meal_save((select val::uuid from v where k = 'h'), null, '{"name":"X"}')$q$) like '%forbidden%', 'Hugo darf kein Gericht anlegen');
select t.ok(t.fehler($q$select public.hh_meal_delete((select val::uuid from v where k = 'm1'))$q$) like '%forbidden%', 'Hugo darf kein Gericht loeschen');
select t.ok(t.fehler($q$select public.hh_shop_set((select val::uuid from v where k = 'h'), '{"name":"X","need":true}')$q$) like '%forbidden%', 'Hugo darf die Einkaufsliste nicht aendern');
select t.ok(t.fehler($q$select public.hh_meal_days_set((select val::uuid from v where k = 'h'), '[]')$q$) like '%forbidden%', 'Hugo darf den Plan nicht aendern');

-- Einkauf: Stand und Ablauf
reset role; select t.als('Anna'); set local role authenticated;
select t.ok((public.hh_meal_state((select val::uuid from v where k = 'h')) -> 'shop') @> '[{"key":"nudeln","have":true,"always":false},{"key":"salz","have":true,"always":true},{"key":"kaffee bohnen","need":true,"have":false}]', 'Einkaufsstand: gekauft, immer da, von Hand');
reset role;
update public.hh_shop set have_until = t.heute() - 1 where key = 'nudeln';
set local role authenticated;
select t.ok((public.hh_meal_state((select val::uuid from v where k = 'h')) -> 'shop') @> '[{"key":"nudeln","have":false}]', 'gekauft gilt nur bis have_until, danach wieder brauchen');
select public.hh_shop_set((select val::uuid from v where k = 'h'), '{"name":"Kaffee Bohnen","need":false,"have":false}');
select t.ok(not ((public.hh_meal_state((select val::uuid from v where k = 'h')) -> 'shop') @> '[{"key":"kaffee bohnen"}]'), 'weder brauchen noch haben = Eintrag weg');
select t.ok(t.fehler($q$select public.hh_shop_set((select val::uuid from v where k = 'h'), jsonb_build_object('name','X','have',true,'until', t.heute() + 200))$q$) like '%bad_day%', 'Datum zu weit voraus abgelehnt');

-- Gericht loeschen: ab heute geplante Tage werden frei
select public.hh_meal_delete((select val::uuid from v where k = 'm1'));
reset role;
select t.ok(t.n('select count(*) from public.hh_meal_days where day = private.hh_today()') = 0, 'geplanter Tag des geloeschten Gerichts frei');
select t.ok(t.n('select count(*) from public.hh_meals') >= 1, 'anderes Gericht bleibt');

-- Haushalt loeschen raeumt alles mit ab
select t.als('Anna'); set local role authenticated;
select public.hh_household_delete((select val::uuid from v where k = 'h'));
reset role;
select t.ok(t.n($q$select count(*) from public.hh_meals where household_id = (select val::uuid from v where k = 'h')$q$) = 0
  and t.n($q$select count(*) from public.hh_shop where household_id = (select val::uuid from v where k = 'h')$q$) = 0
  and t.n($q$select count(*) from public.hh_meal_days where household_id = (select val::uuid from v where k = 'h')$q$) = 0, 'Haushalt geloescht: Gerichte, Plan, Einkauf weg');
\echo 'ALLE TESTS OK'
rollback;
