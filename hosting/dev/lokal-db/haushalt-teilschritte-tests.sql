-- Tests fuer 14_haushalt_teilschritte.sql (Teilschritte, 1-Punkt-Regel). Braucht die lokale DB mit den Haushalt-Dateien bis
-- haushalt_pflicht.sql und die Konten aus testdaten.sql. Spielt Datei, Rueckweg und Datei ein und rollt alles zurueck.
--   docker cp supabase\14_haushalt_teilschritte.sql supabase_db_skeison:/tmp/ts.sql
--   docker cp supabase\14_haushalt_teilschritte_rueckweg.sql supabase_db_skeison:/tmp/ts-rw.sql
--   docker cp hosting\dev\lokal-db\haushalt-teilschritte-tests.sql supabase_db_skeison:/tmp/ts-tests.sql
--   docker exec supabase_db_skeison psql -U postgres -d postgres -v sql=/tmp/ts.sql -v rw=/tmp/ts-rw.sql -f /tmp/ts-tests.sql
\set ON_ERROR_STOP 1
begin;
\i :sql
\i :rw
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
create function t.v(n text) returns uuid language plpgsql security definer as $$ begin return (select val::uuid from v where k = n); end $$;
create function t.json(n text, p_plus integer default 0) returns jsonb language sql security definer as $$ select private.hh_task_json(x, private.hh_today() + p_plus) from public.hh_tasks x where id = t.v(n) $$;
-- "Stufe/dringend" an den Tagen p_plus nach heute (Termin = heute)
create function t.stufe(n text, p_plus integer) returns text language sql as $$ select (t.json(n, p_plus)->>'level') || case when (t.json(n, p_plus)->>'urgent')::boolean then '!' else '' end $$;
-- Zeitpunkte in einer Transaktion sind gleich: Erledigen und Haekchen kuenstlich auseinanderziehen
create function t.frueher(n text) returns void language sql security definer as $$ update public.hh_task_steps set done_at = done_at - interval '1 hour' where task_id = t.v(n) $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
\o /dev/null
set local role authenticated;
select t.als('Anna');
insert into v values ('h', public.hh_household_save(null, 'Schritttest', '🏡'));
insert into v values ('code', public.hh_invite(t.v('h')));
select t.als('Ben'); select public.hh_join((select val from v where k = 'code'));
select t.als('Anna');
insert into v select x.k, public.hh_task_save(t.v('h'), jsonb_build_object('title', x.k, 'freq_unit', x.u, 'freq_n', 1, 'mode', 'frei', 'effort', x.e))
  from (values ('tag1', 'tag', 1), ('tag2', 'tag', 2), ('woche1', 'woche', 1), ('woche2', 'woche', 2), ('woche3', 'woche', 3), ('monat1', 'monat', 1), ('einmal1', 'einmal', 1), ('dauer1', 'dauer', 1)) x(k, u, e);
\o
select t.ok(array[t.stufe('tag1', 0), t.stufe('tag1', 1), t.stufe('tag1', 2), t.stufe('tag1', 30)] = array['1', '1', '2!', '2!'], 'taeglich 1P: erst ab 2 Tagen 2, nie mehr, dann rot');
select t.ok(array[t.stufe('tag2', 1), t.stufe('tag2', 9)] = array['3!', '3!'], 'taeglich 2P wie bisher');
select t.ok(array[t.stufe('woche1', 2), t.stufe('woche1', 3), t.stufe('woche1', 5), t.stufe('woche1', 6), t.stufe('woche1', 60)] = array['1', '2', '2', '2!', '2!'], 'woechentlich 1P: ab 3 Tagen 2, ab 6 rot');
select t.ok(array[t.stufe('woche2', 2), t.stufe('woche2', 3)] = array['2', '3!'], 'woechentlich 2P wie bisher');
select t.ok(array[t.stufe('woche3', 1), t.stufe('woche3', 3)] = array['3', '3!'], 'woechentlich 3P wie bisher');
select t.ok(array[t.stufe('monat1', 2), t.stufe('monat1', 14), t.stufe('monat1', 15), t.stufe('monat1', 30)] = array['1', '1', '2', '2!'], 'monatlich 1P: nicht frueher als bisher');
select t.ok(array[t.stufe('einmal1', 1), t.stufe('einmal1', 2), t.stufe('einmal1', 4)] = array['1', '2', '2!'], 'einmalig 1P');
select t.ok(array[t.stufe('dauer1', 0), t.stufe('dauer1', 9)] = array['1', '1'], 'dauernd steigt nicht');
-- Teilschritte
select t.ok(t.json('woche2')->'steps' = '[]'::jsonb, 'ohne Schritte: leere Liste');
select public.hh_steps_save(t.v('woche2'), '[{"title":" Sofa "},{"title":"Flur"},{"title":"Kiste"}]');
select t.ok((select string_agg(x->>'title', ',') from jsonb_array_elements(t.json('woche2')->'steps') x) = 'Sofa,Flur,Kiste', 'gespeichert, getrimmt, in Reihenfolge');
select t.als('Ben');
select public.hh_step_set((t.json('woche2')->'steps'->1->>'id')::uuid, true);
select t.ok((t.json('woche2')->'steps'->1->>'done')::boolean and (t.json('woche2')->'steps'->1->>'by')::uuid = t.id('Ben'), 'Ben hakt ab, fuer alle sichtbar');
select public.hh_steps_save(t.v('woche2'), jsonb_build_array(jsonb_build_object('id', t.json('woche2')->'steps'->1->>'id', 'title', 'Flur und Schuhe'), jsonb_build_object('title', 'Neu')));
select t.ok(jsonb_array_length(t.json('woche2')->'steps') = 2 and (t.json('woche2')->'steps'->0->>'done')::boolean and t.json('woche2')->'steps'->0->>'title' = 'Flur und Schuhe', 'Bearbeiten: Haekchen bleibt, Rest ersetzt');
select t.ok(t.json('woche2')->>'level' = '2' and t.json('woche2')->'last_done_at' = 'null'::jsonb, 'Haekchen aendern weder Punkte noch Abschluss');
select public.hh_snooze(t.v('woche2'), 1);
select t.ok((t.json('woche2')->'steps'->0->>'done')::boolean, 'Morgen laesst Haekchen stehen');
select t.frueher('woche2');
insert into v values ('log', public.hh_done(t.v('woche2'))::text);
select t.ok(not (t.json('woche2')->'steps'->0->>'done')::boolean, 'Erledigt setzt Haekchen zurueck');
select public.hh_undo((select val::bigint from v where k = 'log'));
select t.ok((t.json('woche2')->'steps'->0->>'done')::boolean, 'Rueckgaengig bringt sie zurueck');
select public.hh_step_set((t.json('woche2')->'steps'->0->>'id')::uuid, false);
select t.ok(not (t.json('woche2')->'steps'->0->>'done')::boolean, 'abwaehlen geht');
select t.ok(t.fehler(format('select public.hh_steps_save(%L, %L)', t.v('woche2'), (select jsonb_agg(jsonb_build_object('title', 'x')) from generate_series(1, 21)))) = 'bad_steps', 'hoechstens 20');
select t.ok(t.fehler(format('select public.hh_steps_save(%L, %L)', t.v('woche2'), '[{"title":"  "}]')) = 'bad_steps', 'leerer Text abgelehnt');
-- fremde id (andere Aufgabe) wird neu angelegt statt umgehaengt
select public.hh_steps_save(t.v('tag1'), jsonb_build_array(jsonb_build_object('id', t.json('woche2')->'steps'->0->>'id', 'title', 'geklaut')));
select t.ok(jsonb_array_length(t.json('woche2')->'steps') = 2 and t.json('woche2')->'steps'->0->>'id' <> t.json('tag1')->'steps'->0->>'id', 'fremde id haengt nichts um');
insert into v values ('s', t.json('woche2')->'steps'->0->>'id');
select t.als('Hugo');
select t.ok(t.fehler(format('select public.hh_steps_save(%L, %L)', t.v('woche2'), '[]')) = 'forbidden', 'Fremde koennen nicht speichern');
select t.ok(t.fehler(format('select public.hh_step_set(%L, true)', t.v('s'))) = 'forbidden', 'Fremde koennen nicht abhaken');
select t.ok(t.fehler('select * from public.hh_task_steps') like 'permission denied%', 'Tabelle gesperrt');
set local role anon;
select t.ok(t.fehler(format('select public.hh_step_set(%L, true)', t.v('s'))) like 'permission denied%', 'ohne Anmeldung gesperrt');
reset role;
delete from public.hh_tasks where id = t.v('woche2');
select t.ok(not exists (select 1 from public.hh_task_steps where task_id = t.v('woche2')), 'Aufgabe loeschen nimmt Schritte mit');
rollback;
