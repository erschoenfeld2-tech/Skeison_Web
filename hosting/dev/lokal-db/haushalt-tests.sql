-- Tests fuer haushalt.sql auf der lokalen Supabase (Testdaten aus testdaten.sql: Anna, Ben, Cara, Eric ...).
-- Laeuft in einer Transaktion und wird zurueckgerollt. Start:
--   Get-Content hosting\dev\lokal-db\haushalt-tests.sql -Raw | docker exec -i supabase_db_skeison psql -U postgres -d postgres
\set ON_ERROR_STOP 1
begin;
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
  select set_config('request.jwt.claims', '{"role":"anon"}', true);
  select set_config('request.jwt.claim.sub', '', true);
$$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
-- Tage verschieben: Termin einer Aufgabe zuruecksetzen (nur als postgres)
create function t.due(p_task uuid, p_days integer) returns void language sql security definer as $$
  update public.hh_tasks set next_due = private.hh_today() + p_days where id = p_task $$;
create function t.task(p_title text) returns uuid language sql security definer as $$ select id from public.hh_tasks where title = p_title $$;
create function t.vorbei(p_run bigint) returns void language sql security definer as $$
  update public.hh_machine_runs set ends_at = now() - interval '1 minute' where id = p_run $$;
create function t.heute() returns date language sql security definer as $$ select private.hh_today() $$;
create function t.tasks() returns setof public.hh_tasks language sql security definer as $$ select * from public.hh_tasks $$;
create function t.logs() returns setof public.hh_log language sql security definer as $$ select * from public.hh_log $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
\o /dev/null

set local role authenticated;

-- ---------------------------------------------------------------- Haushalt, Einladung, Mitglieder
select t.als('Anna');
insert into v values ('h', public.hh_household_save(null, 'WG Sonnenweg', '🏡'));
select t.ok((public.hh_state(null)->>'household') = (select val from v where k = 'h'), 'Neuer Haushalt ist gleich der gewaehlte');
select t.ok((public.hh_state(null)->'settings'->>'fav') = (select val from v where k = 'h'), 'Erster Haushalt wird Favorit');
select t.ok(jsonb_array_length(public.hh_state(null)->'members') = 1 and (public.hh_state(null)->'members'->0->>'role') = 'owner', 'Ersteller ist Besitzer');
insert into v values ('code', public.hh_invite((select val from v where k = 'h')::uuid));
select t.ok((select val from v where k = 'code') ~ '^[A-Z0-9]{8}$', 'Einladungscode mit 8 Zeichen');
select t.ok(public.hh_invite((select val from v where k = 'h')::uuid) = (select val from v where k = 'code'), 'Gleicher Code bei erneutem Einladen');

select t.als('Ben');
select t.ok(t.fehler('select public.hh_state(''' || (select val from v where k = 'h') || ''')') = '' and (public.hh_state((select val from v where k = 'h')::uuid)->>'household') is null, 'Fremde sehen den Haushalt nicht');
select t.ok(t.fehler('select public.hh_task_save(''' || (select val from v where k = 'h') || ''', ''{"title":"x"}'')') like '%forbidden%', 'Fremde koennen keine Aufgaben anlegen');
select t.ok((public.hh_invite_preview((select val from v where k = 'code'))->>'name') = 'WG Sonnenweg', 'Vorschau der Einladung');
select t.ok(public.hh_join(lower((select val from v where k = 'code')))::text = (select val from v where k = 'h'), 'Beitritt mit Code (Kleinschreibung egal)');
select t.ok(t.fehler('select public.hh_join(''FALSCH12'')') like '%invalid_code%', 'Falscher Code wird abgelehnt');
select t.als('Cara');
select public.hh_join((select val from v where k = 'code'));
select t.ok(jsonb_array_length(public.hh_state(null)->'members') = 3, 'Drei Mitglieder');
select t.ok(t.fehler('select public.hh_member_set(''' || (select val from v where k = 'h') || ''', t.id(''Ben''), null)') like '%forbidden%', 'Nur der Besitzer entfernt Mitglieder');

-- ---------------------------------------------------------------- Gruppen
select t.als('Anna');
insert into v values ('g', public.hh_group_save((select val from v where k = 'h')::uuid, null, 'Küche', '🍳', array[t.id('Anna'), t.id('Ben'), t.id('Hugo')]));
select t.ok((select count(*) from jsonb_array_elements(public.hh_state(null)->'groups'->0->'members')) = 2, 'Gruppe nimmt nur Mitglieder des Haushalts auf');

-- ---------------------------------------------------------------- Aufgaben, Rotation, Intensitaet
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Spülmaschine', 'emoji', '🍽️', 'freq_unit', 'tag', 'freq_n', 1,
  'effort', 1, 'mode', 'rotation', 'group_id', (select val from v where k = 'g')));
select t.ok((select assignee from t.tasks() where id = t.task('Spülmaschine')) = t.id('Anna'), 'Rotation beginnt bei der ersten Person der Gruppe');
select t.ok((public.hh_state(null)->'tasks'->0->>'next_after')::uuid = t.id('Ben'), 'Als Naechstes ist Ben dran');
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Bad putzen', 'freq_unit', 'woche', 'freq_n', 1, 'effort', 2, 'mode', 'fest', 'assignee', t.id('Cara')));
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Müll raus', 'freq_unit', 'woche', 'freq_n', 1, 'weekdays', 1 + 8, 'effort', 1, 'mode', 'frei'));
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Fenster', 'freq_unit', 'monat', 'freq_n', 3, 'effort', 3, 'mode', 'fest', 'assignee', t.id('Anna')));
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Glühbirne', 'freq_unit', 'einmal', 'effort', 1, 'mode', 'frei'));
select t.ok(t.fehler('select public.hh_task_save(''' || (select val from v where k = 'h') || ''', jsonb_build_object(''title'', ''x'', ''assignee'', t.id(''Hugo'')))') like '%bad_assignee%', 'Nur Mitglieder koennen zugeteilt werden');

-- Intensitaet steigt mit Verzug: Bad (woche, Kulanz 3 Tage) Grundstufe 2
reset role; select t.due(t.task('Bad putzen'), -2); set local role authenticated; select t.als('Anna');
select t.ok((select (x->>'level')::int from jsonb_array_elements(public.hh_state(null)->'tasks') x where x->>'title' = 'Bad putzen') = 2, '2 Tage Verzug: noch Grundstufe');
reset role; select t.due(t.task('Bad putzen'), -3); set local role authenticated; select t.als('Anna');
select t.ok((select (x->>'level')::int from jsonb_array_elements(public.hh_state(null)->'tasks') x where x->>'title' = 'Bad putzen') = 3, '3 Tage Verzug: eine Stufe hoeher');
select t.ok((select (x->>'urgent')::boolean from jsonb_array_elements(public.hh_state(null)->'tasks') x where x->>'title' = 'Bad putzen'), 'Stufe 3 mit Verzug ist dringend');
reset role; select t.due(t.task('Spülmaschine'), -5); set local role authenticated; select t.als('Anna');
select t.ok((select (x->>'level')::int from jsonb_array_elements(public.hh_state(null)->'tasks') x where x->>'title' = 'Spülmaschine') = 3, 'Hoechstens Stufe 3');

-- Erledigen: Punkte, naechster Termin, Rotation
select t.ok((select (h->>'open')::int from jsonb_array_elements(public.hh_state(null)->'households') h) = 4, 'Anna hat heute 4 offene Aufgaben (Spuelmaschine, Fenster, Muell und Gluehbirne frei; nicht Caras Bad)');
insert into v values ('l1', public.hh_done(t.task('Spülmaschine')));
select t.ok((select assignee from t.tasks() where id = t.task('Spülmaschine')) = t.id('Ben'), 'Nach Erledigen ist Ben dran');
select t.ok((select next_due from t.tasks() where id = t.task('Spülmaschine')) = t.heute() + 1, 'Naechster Termin morgen (ab heute, nicht ab altem Termin)');
select t.ok((select points from t.logs() where id = (select val from v where k = 'l1')::bigint) = 3, 'Punkte = Stufe beim Erledigen');
select t.ok((select (m->>'points')::int from jsonb_array_elements(public.hh_state(null)->'members') m where m->>'name' = 'Anna') = 3, 'Punkte der Woche');
select public.hh_undo((select val from v where k = 'l1')::bigint);
select t.ok((select assignee from t.tasks() where id = t.task('Spülmaschine')) = t.id('Anna')
  and (select next_due from t.tasks() where id = t.task('Spülmaschine')) = t.heute() - 5, 'Rueckgaengig stellt Person und Termin wieder her');
select public.hh_done(t.task('Spülmaschine'), t.id('Ben'));
select t.ok((select user_id from t.logs() where task_id = t.task('Spülmaschine') order by id desc limit 1) = t.id('Ben'), 'Fuer jemand anderen abhaken');
select t.ok((select assignee from t.tasks() where id = t.task('Spülmaschine')) = t.id('Ben'), 'Rotation geht von der Person aus, die dran war (Anna -> Ben)');

-- Feste Wochentage: Mo + Do
select public.hh_done(t.task('Müll raus'));
select t.ok(extract(isodow from (select next_due from t.tasks() where id = t.task('Müll raus')))::int in (1, 4), 'Muell: naechster Termin Montag oder Donnerstag');
select t.ok((select next_due from t.tasks() where id = t.task('Müll raus')) between t.heute() + 1 and t.heute() + 7, 'Muell: innerhalb einer Woche');
select public.hh_done(t.task('Glühbirne'));
select t.ok(not (select active from t.tasks() where id = t.task('Glühbirne')), 'Einmalige Aufgabe endet nach dem Erledigen');
reset role; select t.due(t.task('Fenster'), 0); set local role authenticated; select t.als('Anna');
select public.hh_done(t.task('Fenster'));
select t.ok((select next_due from t.tasks() where id = t.task('Fenster')) = (t.heute() + interval '3 months')::date, 'Monatlich: drei Monate weiter');
select public.hh_snooze(t.task('Bad putzen'), 1);
select t.ok((select next_due from t.tasks() where id = t.task('Bad putzen')) = t.heute() + 1, 'Verschieben auf morgen');

-- Gruppe verlassen / Mitglied entfernen: Rotation springt weiter
select public.hh_member_set((select val from v where k = 'h')::uuid, t.id('Ben'), null);
select t.ok((select assignee from t.tasks() where id = t.task('Spülmaschine')) = t.id('Anna'), 'Entferntes Mitglied: Rotation geht an die Naechste im Kreis');

-- ---------------------------------------------------------------- Widget mit Geraete-Schluessel
select t.als('Cara');
insert into v values ('tok', public.hh_device_create('Pixel'));
reset role; select t.due(t.task('Bad putzen'), 0); set local role anon; select t.anon();
select t.ok((public.hh_widget((select val from v where k = 'tok'))->'household'->>'name') = 'WG Sonnenweg', 'Widget ohne Anmeldung mit Schluessel');
select t.ok(jsonb_array_length(public.hh_widget((select val from v where k = 'tok'))->'open') = 1, 'Widget: Caras eine Aufgabe heute');
select t.ok(jsonb_array_length(public.hh_widget_done((select val from v where k = 'tok'), t.task('Bad putzen'))->'open') = 0, 'Widget: abhaken');
select t.ok(t.fehler('select public.hh_widget(''falsch'')') like '%invalid_token%', 'Falscher Schluessel wird abgelehnt');
select t.ok(t.fehler('select public.hh_state(null)') <> '', 'hh_state nicht fuer anon');
select t.ok(t.fehler('select * from public.hh_tasks') like '%permission denied%', 'Tabellen direkt gesperrt');
set local role authenticated; select t.als('Cara');
select t.ok(jsonb_array_length(public.hh_state(null)->'devices') = 1, 'Geraet in der Liste');
select public.hh_device_delete((public.hh_state(null)->'devices'->0->>'id'));
set local role anon; select t.anon();
select t.ok(t.fehler('select public.hh_widget(''' || (select val from v where k = 'tok') || ''')') like '%invalid_token%', 'Widerrufener Schluessel gilt nicht mehr');
set local role authenticated; select t.als('Cara');
insert into v values ('tok2', public.hh_device_create('Zweites Handy'));
set local role anon; select t.anon();
select public.hh_device_forget((select val from v where k = 'tok2'));
set local role authenticated; select t.als('Cara');
select t.ok(jsonb_array_length(public.hh_state(null)->'devices') = 0, 'Abmelden in der App: Schluessel ohne Anmeldung geloescht');

-- ---------------------------------------------------------------- Maschinen und Statistik
set local role authenticated; select t.als('Cara');
insert into v values ('m', public.hh_machine_save((select val from v where k = 'h')::uuid, null, 'Waschmaschine', '🧺', 120));
select t.ok(t.fehler('select public.hh_machine_save(null, null, ''x'', ''🧺'', 2)') <> '', 'Maschine: Dauer unter 5 Minuten oder fremder Haushalt abgelehnt');
insert into v values ('r1', public.hh_machine_start((select val from v where k = 'm')::uuid));
select t.ok((public.hh_state(null)->'machines'->0->'run'->>'status') = 'running', 'Maschine laeuft');
select t.ok(t.fehler('select public.hh_machine_start(''' || (select val from v where k = 'm') || ''')') like '%machine_running%', 'Laufende Maschine nicht doppelt starten');
insert into v values ('tok3', public.hh_device_create('Handy'));
set local role anon; select t.anon();
select t.ok(jsonb_array_length(public.hh_widget((select val from v where k = 'tok3'))->'machines') = 1, 'App sieht die selbst gestartete Maschine');
set local role authenticated; select t.als('Anna');
select public.hh_machine_finish((select val from v where k = 'r1')::bigint, true);
select t.ok((public.hh_state(null)->'stats'->'machines'->0->'alle'->>'woche')::int = 0, 'Abgebrochen zaehlt nicht');
select t.ok(public.hh_state(null)->'machines'->0->'run' = 'null'::jsonb, 'Nach Abbruch frei');
select t.als('Cara');
insert into v values ('r2', public.hh_machine_start((select val from v where k = 'm')::uuid));
reset role; select t.vorbei((select val from v where k = 'r2')::bigint); set local role authenticated; select t.als('Cara');
select t.ok((public.hh_state(null)->'machines'->0->'run'->>'status') = 'ready', 'Zeit um: Maschine ist fertig');
insert into v values ('r3', public.hh_machine_start((select val from v where k = 'm')::uuid));
select t.ok((public.hh_state(null)->'stats'->'machines'->0->'alle'->>'woche')::int = 2 and (public.hh_state(null)->'stats'->'machines'->0->'ich'->>'jahr')::int = 2,
  'Neustart raeumt die fertige aus; zwei Laeufe gezaehlt');
select public.hh_machine_finish((select val from v where k = 'r3')::bigint);
select t.ok((public.hh_state(null)->'stats'->'machines'->0->'alle'->>'tag')::int = 2, 'Vorzeitig ausgeraeumt zaehlt');
select t.ok((public.hh_state(null)->'stats'->'tasks'->'alle'->>'woche')::int >= 1 and (public.hh_state(null)->'stats'->'tasks'->'alle'->>'jahr')::int >= (public.hh_state(null)->'stats'->'tasks'->'ich'->>'jahr')::int,
  'Zaehler fuer Aufgaben');
select t.ok((public.hh_state(null)->'stats'->'winner'->'woche'->>'points')::int > 0, 'Haushaltssieger der Woche');
select t.ok(t.fehler('select public.hh_household_winner(''' || (select val from v where k = 'h') || ''', false)') like '%forbidden%', 'Nur der Besitzer schaltet den Sieger ab');
select public.hh_settings_machine(false);
select t.ok((public.hh_state(null)->'settings'->>'machine_notify')::boolean = false, 'Maschinen-Meldung abschaltbar');
select t.als('Anna');
select public.hh_household_winner((select val from v where k = 'h')::uuid, false);
select t.ok(public.hh_state(null)->'stats'->'winner' = 'null'::jsonb and (public.hh_state(null)->>'show_winner')::boolean = false, 'Sieger ausgeblendet');
select public.hh_machine_delete((select val from v where k = 'm')::uuid);
select t.ok(jsonb_array_length(public.hh_state(null)->'machines') = 0, 'Maschine geloescht');

-- ---------------------------------------------------------------- Verlassen
set local role authenticated; select t.als('Anna');
select public.hh_household_leave((select val from v where k = 'h')::uuid);
select t.als('Cara');
select t.ok((public.hh_state(null)->'members'->0->>'role') = 'owner', 'Letzte Person wird Besitzer, wenn der Besitzer geht');
select public.hh_household_leave((select val from v where k = 'h')::uuid);
reset role;
select t.ok(not exists (select 1 from public.hh_households where id = (select val from v where k = 'h')::uuid), 'Letztes Mitglied geht: Haushalt geloescht');

\o
select 'Alle Haushalt-Tests bestanden';
rollback;
