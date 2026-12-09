-- Tests fuer haushalt_rhythmus.sql (eigene Reihenfolge, Zeit-Rotation, Plan je Person, Maschinen-Aufgaben, Kalender).
-- Testdaten aus testdaten.sql (Anna, Ben, Cara, Hugo ...). Laeuft in einer Transaktion und wird zurueckgerollt; die hh_*-
-- Tabellen werden darin geleert (Demo-Daten bleiben danach erhalten). Start:
--   Get-Content hosting\dev\lokal-db\haushalt-rhythmus-tests.sql -Raw | docker exec -i supabase_db_skeison psql -U postgres -d postgres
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
create function t.task(p_title text) returns public.hh_tasks language sql security definer as $$ select * from public.hh_tasks where title = p_title $$;
create function t.heute() returns date language sql security definer as $$ select private.hh_today() $$;
-- naechster Tag ab heute mit ISO-Wochentag dow (1 = Mo)
create function t.tag(dow int) returns date language sql security definer as $$
  select private.hh_today() + ((dow - extract(isodow from private.hh_today())::int + 7) % 7) $$;
create function t.setdue(p_title text, d date) returns void language sql security definer as $$
  update public.hh_tasks set next_due = d where title = p_title $$;
create function t.vorbei(p_run bigint) returns void language sql security definer as $$
  update public.hh_machine_runs set ends_at = now() - interval '1 minute' where id = p_run $$;
create function t.grp(p_group uuid, p_user uuid) returns text language sql security definer as $$
  select status from public.grp_members where group_id = p_group and user_id = p_user $$;
create function t.wer(p_title text, d date) returns uuid language sql security definer as $$
  select private.hh_who_on(t, d) from public.hh_tasks t where title = p_title $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
\o /dev/null

set local role authenticated;
select t.als('Anna');
insert into v values ('h', public.hh_household_save(null, 'WG Test', '🏡'));
insert into v values ('code', public.hh_invite((select val from v where k = 'h')::uuid));
select t.als('Ben'); select public.hh_join((select val from v where k = 'code'));
select t.als('Cara'); select public.hh_join((select val from v where k = 'code'));
select t.als('Anna');

-- ---------------------------------------------------------------- Alte Aufgaben unveraendert
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Alt', 'freq_unit', 'tag', 'freq_n', 1, 'mode', 'rotation'));
select t.ok((t.task('Alt')).rot_every = 'done' and (t.task('Alt')).assignee = t.id('Anna'), 'Alte Rotation: Beitrittsreihenfolge, Wechsel nach Erledigen');
select public.hh_done((t.task('Alt')).id);
select t.ok((t.task('Alt')).assignee = t.id('Ben'), 'Alte Rotation: nach Erledigen ist Ben dran');

-- ---------------------------------------------------------------- Eigene Reihenfolge
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Reihe', 'freq_unit', 'tag', 'freq_n', 1, 'mode', 'rotation',
  'rot_order', jsonb_build_array(t.id('Cara'), t.id('Anna'), t.id('Ben'), t.id('Hugo')), 'assignee', t.id('Cara')));
select t.ok((t.task('Reihe')).rot_order = array[t.id('Cara'), t.id('Anna'), t.id('Ben')], 'Reihenfolge nimmt nur Mitglieder auf');
select t.ok((public.hh_state(null)->'tasks') @> jsonb_build_array(jsonb_build_object('title', 'Reihe', 'next_after', t.id('Anna'))), 'Nach Cara kommt Anna (eigene Reihenfolge)');
select public.hh_done((t.task('Reihe')).id); select public.hh_done((t.task('Reihe')).id);
select t.ok((t.task('Reihe')).assignee = t.id('Ben'), 'Zweimal erledigt: Ben ist dran');

-- ---------------------------------------------------------------- Rotation nach Zeit
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Woche', 'freq_unit', 'tag', 'freq_n', 1, 'mode', 'rotation',
  'rot_every', 'wochen', 'rot_n', 1, 'rot_first', t.id('Ben'), 'rot_start', t.heute(), 'due', t.heute()));
select t.ok((t.task('Woche')).assignee = t.id('Ben'), 'Zeit-Rotation: in der Startwoche Ben');
select t.ok(t.wer('Woche', t.heute() + 7) = t.id('Cara') and t.wer('Woche', t.heute() + 14) = t.id('Anna'), 'Naechste Wochen: Cara, dann Anna');
select t.ok(t.wer('Woche', date_trunc('week', t.heute())::date + 6) = t.id('Ben'), 'Bis Sonntag bleibt es Ben');
select public.hh_done((t.task('Woche')).id);
select t.ok((t.task('Woche')).assignee = t.wer('Woche', (t.task('Woche')).next_due), 'Erledigen: Person des naechsten Termins');
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Tage3', 'freq_unit', 'tag', 'freq_n', 1, 'mode', 'rotation',
  'rot_every', 'tage', 'rot_n', 3, 'rot_first', t.id('Anna'), 'rot_start', t.heute(), 'due', t.heute()));
select t.ok(t.wer('Tage3', t.heute() + 2) = t.id('Anna') and t.wer('Tage3', t.heute() + 3) = t.id('Ben') and t.wer('Tage3', t.heute() - 1) = t.id('Cara'), 'Alle 3 Tage wechseln (auch rueckwaerts)');
select public.hh_snooze((t.task('Tage3')).id, 3);
select t.ok((t.task('Tage3')).assignee = t.id('Anna'), 'Verschieben behaelt die Person');

-- ---------------------------------------------------------------- Plan je Person
select t.ok(t.fehler('select public.hh_task_save(''' || (select val from v where k = 'h') || ''', jsonb_build_object(''title'', ''x'', ''mode'', ''plan'', ''slots'', jsonb_build_array(jsonb_build_object(''weekdays'', 3), jsonb_build_object(''weekdays'', 2))))') like '%bad_slots%', 'Plan: Tage duerfen sich nicht ueberschneiden');
select t.ok(t.fehler('select public.hh_task_save(''' || (select val from v where k = 'h') || ''', jsonb_build_object(''title'', ''x'', ''mode'', ''plan'', ''slots'', ''[]''::jsonb))') like '%bad_slots%', 'Plan braucht Eintraege');
select t.ok(t.fehler('select public.hh_task_save(''' || (select val from v where k = 'h') || ''', jsonb_build_object(''title'', ''x'', ''mode'', ''plan'', ''slots'', jsonb_build_array(jsonb_build_object(''weekdays'', 1, ''user'', t.id(''Hugo'')))))') like '%bad_assignee%', 'Plan nur mit Mitgliedern');
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Spülen', 'mode', 'plan', 'due', t.tag(1), 'rot_first', t.id('Cara'), 'slots', jsonb_build_array(
  jsonb_build_object('weekdays', 1 + 4 + 16, 'user', t.id('Anna')), jsonb_build_object('weekdays', 2 + 8, 'user', t.id('Ben')), jsonb_build_object('weekdays', 32 + 64, 'user', null))));
select t.ok((t.task('Spülen')).freq_unit = 'woche' and (t.task('Spülen')).weekdays = 127, 'Plan: woechentlich an allen Tagen der Eintraege');
select t.ok(t.wer('Spülen', t.tag(1)) = t.id('Anna') and t.wer('Spülen', t.tag(2)) = t.id('Ben') and t.wer('Spülen', t.tag(5)) = t.id('Anna'), 'Plan: Mo/Fr Anna, Di Ben');
select t.ok(t.wer('Spülen', t.tag(6)) = t.wer('Spülen', t.tag(7)) and t.wer('Spülen', t.tag(6)) is not null, 'Plan: am Wochenende Sa und So dieselbe Person');
select t.ok(t.wer('Spülen', t.tag(6) + 7) <> t.wer('Spülen', t.tag(6)), 'Plan: naechstes Wochenende jemand anderes');
select t.ok((t.task('Spülen')).assignee = t.id('Anna'), 'Plan: Termin Montag gehoert Anna');
select t.ok(jsonb_array_length((select x from jsonb_array_elements(public.hh_state(null)->'tasks') x where x->>'title' = 'Spülen')->'slots') = 3, 'Plan: Eintraege im Zustand');
select t.setdue('Spülen', t.heute());
select public.hh_done((t.task('Spülen')).id);
select t.ok((t.task('Spülen')).next_due = t.heute() + 1 and (t.task('Spülen')).assignee = t.wer('Spülen', t.heute() + 1), 'Plan: nach Erledigen der naechste Tag mit seiner Person');
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('id', (t.task('Spülen')).id, 'mode', 'fest', 'assignee', t.id('Cara')));
select t.ok((t.task('Spülen')).assignee = t.id('Cara') and not exists (select 1 from jsonb_array_elements(public.hh_state(null)->'tasks') x where x->>'title' = 'Spülen' and jsonb_array_length(x->'slots') > 0), 'Plan aus: Eintraege weg, feste Person');

-- Kreis aendert sich: Ben verlaesst den Haushalt
select public.hh_task_save((select val from v where k = 'h')::uuid, jsonb_build_object('title', 'Ben-Tag', 'mode', 'plan', 'due', t.tag(2), 'slots', jsonb_build_array(
  jsonb_build_object('weekdays', 2, 'user', t.id('Ben')), jsonb_build_object('weekdays', 1, 'user', t.id('Cara')))));
select t.ok((t.task('Ben-Tag')).assignee = t.id('Ben'), 'Plan: Dienstag Ben');
select t.als('Ben'); select public.hh_household_leave((select val from v where k = 'h')::uuid);
select t.ok((t.task('Ben-Tag')).assignee is null and (t.task('Woche')).assignee is distinct from t.id('Ben'), 'Ben geht: seine Plan-Termine sind frei, Zeit-Rotation ohne ihn');
select t.als('Anna');

-- ---------------------------------------------------------------- Maschinen-Aufgaben
insert into v values ('m', public.hh_machine_save((select val from v where k = 'h')::uuid, null, 'Waschmaschine', '🧺', 120));
select public.hh_machine_tasks((select val from v where k = 'm')::uuid, 3, true);
select t.ok((t.task('Waschmaschine anstellen')).freq_n = 3 and (t.task('Waschmaschine anstellen')).machine_kind = 'start', 'Anstellen alle 3 Tage angelegt');
select t.ok(not (t.task('Waschmaschine ausräumen')).active, 'Ausraeumen wartet, solange nichts laeuft');
select t.ok(jsonb_array_length(public.hh_state(null)->'waiting') = 1 and not ((public.hh_state(null)->'tasks') @> '[{"title":"Waschmaschine ausräumen"}]'), 'Wartende Aufgabe nur unter waiting');
select t.ok(public.hh_state(null)->'machines'->0->'unload_task'->>'waiting' = 'true' and (public.hh_state(null)->'machines'->0->'start_task'->>'freq_n')::int = 3, 'Maschine kennt ihre Aufgaben');
insert into v values ('run', public.hh_machine_start((select val from v where k = 'm')::uuid));
select t.ok((t.task('Waschmaschine anstellen')).next_due = t.heute() + 3 and (t.task('Waschmaschine anstellen')).last_done_by = t.id('Anna'), 'Starten hakt das faellige Anstellen ab');
select t.ok((t.task('Waschmaschine ausräumen')).active and (t.task('Waschmaschine ausräumen')).next_due >= t.heute(), 'Starten: Ausraeumen wird faellig');
select t.ok((select x->>'machine_ends_at' from jsonb_array_elements(public.hh_state(null)->'tasks') x where x->>'title' = 'Waschmaschine ausräumen') is not null, 'Ausraeumen kennt das Timer-Ende');
select t.vorbei((select val from v where k = 'run')::bigint);
select public.hh_done((t.task('Waschmaschine ausräumen')).id);
select t.ok(not (t.task('Waschmaschine ausräumen')).active and (public.hh_state(null)->'machines'->0->'run') = 'null'::jsonb, 'Ausraeumen abgehakt: wartet wieder, Lauf beendet');
insert into v values ('run2', public.hh_machine_start((select val from v where k = 'm')::uuid));
select public.hh_machine_finish((select val from v where k = 'run2')::bigint, true);
select t.ok(not (t.task('Waschmaschine ausräumen')).active, 'Abgebrochen: Ausraeumen wartet wieder');
insert into v values ('run3', public.hh_machine_start((select val from v where k = 'm')::uuid));
select public.hh_machine_finish((select val from v where k = 'run3')::bigint, false);
select t.ok(not (t.task('Waschmaschine ausräumen')).active and (t.task('Waschmaschine ausräumen')).last_done_by = t.id('Anna'), '"Ausgeraeumt" an der Maschine hakt die Aufgabe ab');
select public.hh_machine_tasks((select val from v where k = 'm')::uuid, null, false);
select t.ok((t.task('Waschmaschine anstellen')).machine_id is null and not (t.task('Waschmaschine anstellen')).active, 'Ausschalten loest die Aufgaben (Verlauf bleibt)');

-- ---------------------------------------------------------------- Kalender
select t.als('Hugo');
select t.ok(t.fehler('select public.hh_calendar_group(''' || (select val from v where k = 'h') || ''')') like '%forbidden%', 'Kalender-Gruppe nur fuer Mitglieder');
select t.als('Anna');
select t.ok(jsonb_array_length(public.hh_calendar_suggestions()) = 1, 'Vorschlag fuer Haushalt mit 2 Personen');
select t.ok((public.hh_state(null)->'calendar'->>'group') is null, 'Noch keine Gruppe');
insert into v values ('g', public.hh_calendar_group((select val from v where k = 'h')::uuid));
select t.ok(t.grp((select val from v where k = 'g')::uuid, t.id('Anna')) = 'member' and t.grp((select val from v where k = 'g')::uuid, t.id('Cara')) = 'invited', 'Anna Admin, Cara nur eingeladen');
select t.ok(t.grp((select val from v where k = 'g')::uuid, t.id('Ben')) is null, 'Wer nicht mehr im Haushalt ist, wird nicht eingeladen');
select t.ok(public.hh_calendar_group((select val from v where k = 'h')::uuid)::text = (select val from v where k = 'g'), 'Zweiter Aufruf: dieselbe Gruppe');
select t.ok(jsonb_array_length(public.hh_calendar_suggestions()) = 0, 'Kein Vorschlag mehr');
select t.ok(jsonb_array_length(public.hh_calendar_chores(now(), now() + interval '30 days', null)) > 5, 'Anna sieht kommende Aufgaben');
select t.ok(jsonb_array_length(public.hh_calendar_chores(now(), now() + interval '400 days', null)) < 600
  and not exists (select 1 from jsonb_array_elements(public.hh_calendar_chores(now(), now() + interval '400 days', null)) x where (x->>'date')::date > t.heute() + 60), 'Hoechstens 60 Tage');
select t.ok(exists (select 1 from jsonb_array_elements(public.hh_calendar_chores(now(), now() + interval '14 days', (select val from v where k = 'g')::uuid)) x
  where x->>'title' = 'Woche' and x->'who'->>'id' is not null), 'Termine mit voraussichtlicher Person');
select t.als('Cara');
select t.ok(jsonb_array_length(public.hh_calendar_chores(now(), now() + interval '30 days', null)) = 0, 'Eingeladen, nicht angenommen: keine Aufgaben');
select t.ok(jsonb_array_length(public.hh_calendar_suggestions()) = 0 and (public.hh_state(null)->'calendar'->>'status') = 'invited', 'Cara ist eingeladen (Einladung statt Vorschlag)');
select public.grp_answer_invite((select val from v where k = 'g')::uuid, true);
select t.ok(jsonb_array_length(public.hh_calendar_chores(now(), now() + interval '30 days', null)) > 0, 'Nach dem Annehmen sieht Cara die Aufgaben');
select t.als('Hugo');
select t.ok(t.fehler('select public.grp_calendar(now(), now() + interval ''7 days'', ''' || (select val from v where k = 'g') || ''')') like '%no_access%', 'Fremde sehen die Gruppe nicht');
select t.ok(jsonb_array_length(public.hh_calendar_chores(now(), now() + interval '30 days', (select val from v where k = 'g')::uuid)) = 0, 'Fremde sehen keine Aufgaben');
-- Hugo tritt dem Haushalt bei: wird eingeladen; nur in der Gruppe, nicht im Haushalt: keine Aufgaben
select public.hh_join((select val from v where k = 'code'));
select t.ok(t.grp((select val from v where k = 'g')::uuid, t.id('Hugo')) = 'invited', 'Neues Haushaltsmitglied wird in die Gruppe eingeladen');
select public.grp_answer_invite((select val from v where k = 'g')::uuid, true);
select public.hh_household_leave((select val from v where k = 'h')::uuid);
select t.ok(jsonb_array_length(public.hh_calendar_chores(now(), now() + interval '30 days', null)) = 0, 'Nur Gruppe, nicht Haushalt: keine Aufgaben');
select t.als('Cara');
select public.hh_calendar_hint((select val from v where k = 'h')::uuid, true);
select t.ok((public.hh_state(null)->'calendar'->>'hint_off') = 'true', 'Hinweis ausgeblendet');

reset role;
\o
select 'Alle Haushalt-Rhythmus-Tests bestanden';
rollback;
