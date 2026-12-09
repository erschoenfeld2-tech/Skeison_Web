-- Tests fuer gruppen_kalender_kategorien.sql (wiederholte Termine, offene Zusagen) auf der lokalen Supabase.
-- Testkonten aus testdaten.sql (Eric, Anna, Ben). Laeuft in einer Transaktion und wird zurueckgerollt. Start (Repo-Ordner):
--   docker exec -i supabase_db_skeison psql -U postgres -d postgres < hosting/dev/lokal-db/gruppen-kalender-kategorien-tests.sql
\set ON_ERROR_STOP 1
begin;
set local timezone = 'Europe/Berlin';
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
create function t.occ(s timestamptz, e timestamptz, ad boolean, r text, f timestamptz, b timestamptz) returns text language sql security definer as $$
  select coalesce(string_agg(to_char(o.occ_start at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI'), ' ' order by o.occ_start), '')
  from private.grp_occ(s, e, ad, r, f, b) o $$;
create function t.busy(n text, f timestamptz, b timestamptz) returns boolean language sql security definer as $$ select private.grp_busy(t.id(n), f, b) $$;
create function t.notify(n text, inv boolean, ne boolean) returns void language sql security definer as $$
  insert into public.grp_notify_settings (user_id, invites, new_events) values (t.id(n), inv, ne)
  on conflict (user_id) do update set invites = excluded.invites, new_events = excluded.new_events $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
delete from public.grp_groups where created_by in (t.id('Eric'), t.id('Anna'), t.id('Ben'));
delete from public.grp_private_blocks where owner in (t.id('Eric'), t.id('Anna'), t.id('Ben'));
delete from public.grp_notify_settings where user_id in (t.id('Eric'), t.id('Anna'), t.id('Ben'));
\o /dev/null

-- ---------------------------------------------------------------- Rechnen (Ortszeit, Monatsende, 29.02.)
select t.ok(t.occ('2026-01-31 19:00+01', '2026-01-31 21:00+01', false, 'monthly', '2026-01-01', '2026-05-01')
  = '2026-01-31 19:00 2026-02-28 19:00 2026-03-31 19:00 2026-04-30 19:00', 'monatlich am 31.: Monatsende in kurzen Monaten');
select t.ok(t.occ('2024-02-29 00:00+01', null, true, 'yearly', '2026-01-01', '2029-01-01')
  = '2026-02-28 00:00 2027-02-28 00:00 2028-02-29 00:00', 'jaehrlich am 29.02.: 28.02. ausser im Schaltjahr');
select t.ok(t.occ('2026-03-20 19:00+01', null, false, 'weekly', '2026-03-25', '2026-04-10') = '2026-03-27 19:00 2026-04-03 19:00',
  'woechentlich ueber die Zeitumstellung: bleibt 19:00 Ortszeit');
select t.ok(t.occ('1990-07-14 00:00+02', null, true, 'yearly', '2026-07-01', '2026-08-01') = '2026-07-14 00:00', 'Geburtstag von 1990 erscheint 2026');
select t.ok(t.occ('2026-07-14 10:00+02', null, false, 'none', '2026-07-14 13:00', '2026-07-15') = '', 'einmalig: ausserhalb des Zeitraums nichts');
select t.ok(t.occ('2026-01-05 20:00+01', '2026-01-05 23:00+01', false, 'weekly', '2026-02-02 22:00+01', '2026-02-03') = '2026-02-02 20:00',
  'laufender Termin zaehlt mit');
select t.ok(t.occ('2026-05-10 10:00+02', null, false, 'weekly', '2026-01-01', '2026-05-01') = '', 'vor dem ersten Termin nichts');

set local role authenticated;
-- ---------------------------------------------------------------- Gruppe mit Eric, Anna, Ben
select t.als('Eric');
insert into v select 'g', public.grp_create_group('Serien-Test', '🎉', '')::text;
select public.grp_invite((select val::uuid from v where k = 'g'), t.id('Anna'));
select public.grp_invite((select val::uuid from v where k = 'g'), t.id('Ben'));
select t.als('Anna'); select public.grp_answer_invite((select val::uuid from v where k = 'g'), true);
select t.als('Ben'); select public.grp_answer_invite((select val::uuid from v where k = 'g'), true);

-- ---------------------------------------------------------------- Speichern und Ausgeben
select t.als('Eric');
-- Geburtstag jaehrlich, angelegt mit Datum im letzten Jahr
insert into v select 'bd', public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'geburtstag', 'Omas Geburtstag',
  ((date_trunc('day', now() at time zone 'Europe/Berlin') - interval '1 year' + interval '5 days') at time zone 'Europe/Berlin'),
  null, true, '', '', '', '{}', null, null, 'yearly')::text;
select t.ok((select repeat from public.grp_events where id = (select val::uuid from v where k = 'bd')) = 'yearly', 'repeat gespeichert');
select t.ok(exists (select 1 from jsonb_array_elements(public.grp_calendar(now(), now() + interval '30 days')->'events') x
  where x->>'id' = (select val from v where k = 'bd') and x->>'repeat' = 'yearly' and x->>'next_start' is not null), 'Serie von letztem Jahr steht im Kalender (mit repeat, next_start)');
select t.ok(not exists (select 1 from jsonb_array_elements(public.grp_calendar(now() + interval '10 days', now() + interval '40 days')->'events') x
  where x->>'id' = (select val from v where k = 'bd')), 'jaehrlich: im Zeitraum ohne Termin nicht dabei');
select t.ok(((public.grp_event_detail((select val::uuid from v where k = 'bd'))->>'next_start')::timestamptz at time zone 'Europe/Berlin')::date
  = (now() at time zone 'Europe/Berlin')::date + 5, 'naechster Termin in 5 Tagen');
-- woechentlich
insert into v select 'wk', public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'draussen', 'Laufen',
  date_trunc('hour', now()) - interval '13 days', date_trunc('hour', now()) - interval '13 days' + interval '1 hour', false, 'Park', '', '', '{}', null, null, 'weekly')::text;
select t.ok(exists (select 1 from jsonb_array_elements(public.grp_calendar(now(), now() + interval '7 days')->'events') x where x->>'id' = (select val from v where k = 'wk')),
  'woechentlich: Serie aus der Vergangenheit steht in der naechsten Woche');
-- alter Aufruf ohne p_repeat aendert nichts an der Wiederholung
select public.grp_save_event((select val::uuid from v where k = 'wk'), null, 'draussen', 'Laufen im Park',
  date_trunc('hour', now()) - interval '13 days', date_trunc('hour', now()) - interval '13 days' + interval '1 hour', false);
select t.ok((select repeat from public.grp_events where id = (select val::uuid from v where k = 'wk')) = 'weekly', 'Aendern ohne p_repeat: bleibt woechentlich');
select t.ok(t.fehler($$select public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'feiern', 'x', now(), null, false, '', '', '', '{}', null, null, 'daily')$$) like '%invalid%',
  'unbekannte Wiederholung abgelehnt');
select t.ok(t.fehler($$select public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'feiern', 'x', now(), now() + interval '9 days', false, '', '', '', '{}', null, null, 'weekly')$$) like '%invalid%',
  'woechentlich, aber 9 Tage lang: abgelehnt');
select t.ok(t.fehler($$select public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'zocken', 'positionell', now() + interval '1 day')$$) = '',
  'alter positioneller Aufruf mit 5 Werten geht weiter');
select t.ok((select repeat from public.grp_events where title = 'positionell') = 'none', 'ohne p_repeat: none');

-- ---------------------------------------------------------------- frei/belegt mit Serien
select t.als('Anna');
select public.grp_rsvp((select val::uuid from v where k = 'wk'), 'yes');
reset role;
select t.ok(t.busy('Anna', date_trunc('hour', now()) + interval '1 day' + interval '10 minutes', date_trunc('hour', now()) + interval '1 day' + interval '20 minutes'),
  'Anna (zugesagt) ist am naechsten Serientermin belegt');
select t.ok(not t.busy('Anna', date_trunc('hour', now()) + interval '2 days', date_trunc('hour', now()) + interval '2 days 1 hour'), 'zwischen den Terminen frei');
select t.ok(not t.busy('Ben', date_trunc('hour', now()) + interval '1 day' + interval '10 minutes', date_trunc('hour', now()) + interval '1 day' + interval '20 minutes'),
  'Ben (keine Zusage) frei');
set local role authenticated;

-- ---------------------------------------------------------------- Offene Zusagen
select t.als('Eric');
insert into v select 'party', public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'feiern', 'Silvester', now() + interval '3 days', null, false, 'bei Eric', '', 'Bring Snacks mit')::text;
insert into v select 'zock', public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'zocken', 'Zocken', now() + interval '3 days')::text;
insert into v select 'alt', public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'sonstiges', 'Vorbei', now() - interval '3 days')::text;
select t.ok(not exists (select 1 from jsonb_array_elements(public.grp_open_rsvps()) x where x->>'id' = (select val from v where k = 'party')), 'eigener Termin: kein Popup');
select t.als('Ben');
insert into v select 'open', public.grp_open_rsvps()::text;
select t.ok(exists (select 1 from jsonb_array_elements((select val::jsonb from v where k = 'open')) x where x->>'id' = (select val from v where k = 'party')
  and x->'group'->>'name' = 'Serien-Test' and x->'creator'->>'name' = 'Eric' and x->>'next' is not null), 'Ben: Silvester offen (mit Gruppe, Ersteller, Zeit)');
select t.ok(exists (select 1 from jsonb_array_elements((select val::jsonb from v where k = 'open')) x where x->>'id' = (select val from v where k = 'wk')),
  'Ben: woechentliche Draussen-Serie offen');
select t.ok(not exists (select 1 from jsonb_array_elements((select val::jsonb from v where k = 'open')) x where x->>'type' in ('zocken','geburtstag','spielrunde')),
  'Zocken und Geburtstag fragen nicht');
select t.ok(not exists (select 1 from jsonb_array_elements((select val::jsonb from v where k = 'open')) x where x->>'id' = (select val from v where k = 'alt')),
  'vergangene Termine fragen nicht');
select public.grp_rsvp((select val::uuid from v where k = 'party'), 'maybe');
select t.ok(not exists (select 1 from jsonb_array_elements(public.grp_open_rsvps()) x where x->>'id' = (select val from v where k = 'party')), 'nach Antwort nicht mehr offen');
select t.als('Anna');
select t.ok(exists (select 1 from jsonb_array_elements(public.grp_open_rsvps()) x where x->>'id' = (select val from v where k = 'party')), 'Anna: Silvester offen');
select t.ok(not exists (select 1 from jsonb_array_elements(public.grp_open_rsvps()) x where x->>'id' = (select val from v where k = 'wk')), 'Anna hat bei der Serie zugesagt');
reset role; select t.notify('Anna', false, true); set local role authenticated; select t.als('Anna');
select t.ok(jsonb_array_length(public.grp_open_rsvps()) = 0, 'Einladungen aus: kein Popup');
reset role; select t.notify('Anna', true, false); set local role authenticated; select t.als('Anna');
select t.ok(jsonb_array_length(public.grp_open_rsvps()) = 0, 'Neue Events aus: kein Popup');
reset role; select t.notify('Anna', true, true); set local role authenticated; select t.als('Anna');
select public.grp_set_muted((select val::uuid from v where k = 'g'), true);
select t.ok(jsonb_array_length(public.grp_open_rsvps()) = 0, 'stumme Gruppe: kein Popup');

-- ---------------------------------------------------------------- Glocke: Erinnerung fuer den naechsten Serientermin
select public.grp_set_muted((select val::uuid from v where k = 'g'), false);
select t.ok(exists (select 1 from jsonb_array_elements(public.grp_feed()->'items') x where x->>'kind' = 'reminder' and x->'event'->>'id' = (select val from v where k = 'wk')),
  'Anna: Erinnerung fuer den naechsten Lauf-Termin (morgen)');

reset role;
\o
\echo Gruppen-Kalender Kategorien: alle Tests bestanden (zurueckgerollt)
rollback;
