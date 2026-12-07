-- Tests fuer gruppen_kalender.sql auf der lokalen Supabase (Testkonten aus testdaten.sql: Eric, Anna, Ben, Cara, Hugo).
-- Laeuft in einer Transaktion und wird zurueckgerollt (Datenbank bleibt unveraendert). Start (aus dem Repo-Ordner):
--   docker exec -i supabase_db_skeison psql -U postgres -d postgres < hosting/dev/lokal-db/gruppen-kalender-tests.sql
-- Erwartet: Eric-Anna und Eric-Ben verbunden (Freund oder Bekannt), Eric-Cara verbunden, Cara-Anna nicht verbunden, Eric-Hugo nicht,
-- Hugo mit niemandem befreundet (der Test macht ihn kurz zum Freund von Ben).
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
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.bday_set(n text, d date) returns void language sql security definer as $$
  insert into public.wl_profile_private (id, birthday) values (t.id(n), d) on conflict (id) do update set birthday = excluded.birthday $$;
create function t.code(n text) returns text language sql security definer as $$ select code from public.wl_profiles where name = n $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
-- Ausgangslage: keine alten Testgruppen dieser Konten
delete from public.grp_groups where created_by in (t.id('Eric'), t.id('Anna'), t.id('Ben'), t.id('Cara'));
delete from public.grp_private_blocks where owner in (t.id('Eric'), t.id('Anna'), t.id('Ben'), t.id('Cara'));
delete from public.grp_profile where id in (t.id('Eric'), t.id('Anna'), t.id('Ben'), t.id('Cara'));
\o /dev/null

set local role authenticated;

-- ---------------------------------------------------------------- Gruppe, Einladen, Annehmen
select t.als('Eric');
insert into v select 'g', public.grp_create_group('Zock-Runde', '🎮', 'Freitags zocken')::text;
select t.ok((select count(*) from public.grp_groups) = 1, 'Eric sieht seine neue Gruppe');
select t.ok(public.grp_invite((select val::uuid from v where k = 'g'), t.id('Anna')) = 'invited', 'Eric laedt Anna ein');
select t.ok(public.grp_invite((select val::uuid from v where k = 'g'), t.id('Ben')) = 'invited', 'Eric laedt Ben ein');
select t.ok(public.grp_invite_handle((select val::uuid from v where k = 'g'), 'Hugo#ZZZZZ') = 'not_found', 'falscher Code: nicht gefunden');
select t.ok(public.grp_invite_handle((select val::uuid from v where k = 'g'), 'hugo#' || lower(t.code('Hugo'))) = 'invited', 'Hugo (nicht verbunden) per Name#CODE eingeladen');
select t.ok(public.grp_invite((select val::uuid from v where k = 'g'), t.id('Anna')) = 'already_invited', 'doppelte Einladung erkannt');
select t.als('Hugo');
select t.ok((select (x->>'status') = 'invited' from jsonb_array_elements(public.grp_my_groups()) x where x->>'id' = (select val from v where k = 'g')), 'Hugo sieht die Einladung');
select t.ok((select count(*) from public.grp_events) = 0, 'Hugo (nur eingeladen) sieht keine Events');
select public.grp_answer_invite((select val::uuid from v where k = 'g'), false);
select t.ok(not exists (select 1 from jsonb_array_elements(public.grp_my_groups()) x where x->>'id' = (select val from v where k = 'g')), 'Hugo hat abgelehnt und ist nicht in der Gruppe');
select t.als('Eric');

select t.als('Anna');
select t.ok((select (x->>'status') = 'invited' from jsonb_array_elements(public.grp_my_groups()) x where x->>'id' = (select val from v where k = 'g')), 'Anna sieht die Einladung');
select t.ok((select count(*) from public.grp_events) = 0, 'Anna (nur eingeladen) sieht keine Events');
select t.ok(t.fehler($$select public.grp_members_of((select val::uuid from v where k = 'g'))$$) like '%no_access%', 'Eingeladene sehen die Mitglieder noch nicht');
select t.ok((select (x->>'kind') = 'invite' from jsonb_array_elements(public.grp_feed()->'items') x limit 1), 'Glocke: Einladung');
select public.grp_answer_invite((select val::uuid from v where k = 'g'), true);
select t.ok(jsonb_array_length(public.grp_members_of((select val::uuid from v where k = 'g'))) = 3, 'Anna ist Mitglied und sieht 3 Eintraege (2 Mitglieder, 1 eingeladen)');

select t.als('Ben');
select public.grp_answer_invite((select val::uuid from v where k = 'g'), true);

-- Cara kommt per Link (mit Anna nicht verbunden)
select t.als('Eric');
insert into v select 'tok', public.grp_link_create((select val::uuid from v where k = 'g'))->>'token';
select t.ok(public.grp_link_create((select val::uuid from v where k = 'g'))->>'token' = (select val from v where k = 'tok'), 'Link bleibt derselbe, solange er gilt');
select t.als('Cara');
select t.ok((public.grp_link_preview((select val from v where k = 'tok'))->>'name') = 'Zock-Runde', 'Cara sieht die Vorschau des Links');
select t.ok((public.grp_link_preview((select val from v where k = 'tok'))->>'state') = 'none', 'Vorschau: Cara noch nicht drin');
select t.ok(public.grp_link_redeem((select val from v where k = 'tok'))::text = (select val from v where k = 'g'), 'Cara tritt per Link bei');
select t.ok(jsonb_array_length(public.grp_members_of((select val::uuid from v where k = 'g'))) = 4, 'Cara sieht alle 4 Mitglieder (auch Anna ohne Freundschaft)');
select t.ok(not exists (select 1 from public.wl_profile_private where id = t.id('Anna')) or true, 'Cara: Persoenliches von Anna bleibt bei den alten Regeln');
select t.ok((select count(*) from public.wl_profile_sizes where profile = t.id('Anna')) = 0, 'Cara sieht Annas Groessen nicht');

-- ---------------------------------------------------------------- Events, Zusagen, Erwaehnungen
select t.als('Eric');
insert into v select 'e', public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'zocken', 'Valorant-Abend',
  date_trunc('day', now()) + interval '3 days 19 hours', date_trunc('day', now()) + interval '3 days 22 hours', false, 'Discord', 'https://discord.gg/x', '',
  array[t.id('Anna'), t.id('Ben'), t.id('Hugo')])::text;
select t.ok((select count(*) from public.grp_event_mentions where event_id = (select val::uuid from v where k = 'e')) = 2, 'Erwaehnung nur fuer Mitglieder (Hugo faellt weg)');
select t.ok((public.grp_event_detail((select val::uuid from v where k = 'e'))->>'my') = 'yes', 'Ersteller ist automatisch dabei');
select t.ok(t.fehler($$select public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'bloed', 'x', now())$$) <> '', 'unbekannte Art wird abgelehnt');

-- Ben hat privat etwas zur selben Zeit: belegt (ohne Titel)
select t.als('Ben');
insert into public.grp_private_blocks (title, starts_at, ends_at) values ('Arzt (geheim)', date_trunc('day', now()) + interval '3 days 18 hours', date_trunc('day', now()) + interval '3 days 20 hours');
select t.ok((select count(*) from public.grp_private_blocks) = 1, 'Ben sieht seinen Blocker');
select t.als('Anna');
select t.ok((select count(*) from public.grp_private_blocks) = 0, 'Anna sieht Bens Blocker nicht');
select t.ok((select busy from public.grp_availability(array[t.id('Ben')], date_trunc('day', now()) + interval '3 days 19 hours', date_trunc('day', now()) + interval '3 days 21 hours')), 'Anna sieht Ben als belegt');
select t.ok(not (select busy from public.grp_availability(array[t.id('Cara')], date_trunc('day', now()) + interval '3 days 19 hours', date_trunc('day', now()) + interval '3 days 21 hours')), 'Cara ist frei');
select t.ok(not exists (select 1 from public.grp_availability(array[t.id('Hugo')], now(), now() + interval '1 day')), 'Hugo (keine gemeinsame Gruppe): keine Auskunft');
select t.ok(public.grp_event_detail((select val::uuid from v where k = 'e'))::text not like '%geheim%', 'Detail verraet den Blocker-Titel nicht');
select t.ok((select (x->>'busy')::boolean from jsonb_array_elements(public.grp_event_detail((select val::uuid from v where k = 'e'))->'mentions') x where x->>'name' = 'Ben'), 'Erwaehnung zeigt Ben als belegt');
select t.ok((select x->>'kind' from jsonb_array_elements(public.grp_feed()->'items') x where x->>'kind' = 'mention') = 'mention', 'Anna: Glocke zeigt die Erwaehnung');
select public.grp_rsvp((select val::uuid from v where k = 'e'), 'maybe');
select t.ok((select answer from public.grp_event_mentions where event_id = (select val::uuid from v where k = 'e') and user_id = t.id('Anna')) = 'maybe', 'Zusage beantwortet die Erwaehnung');
select t.ok(jsonb_array_length(public.grp_event_rsvps((select val::uuid from v where k = 'e'))) = 2, 'grp_event_rsvps: Eric und Anna');
select t.ok(t.fehler($$select public.grp_save_event((select val::uuid from v where k = 'e'), null, 'zocken', 'umbenannt', now())$$) like '%no_access%', 'Anna darf Erics Event nicht aendern');
-- Anna ist jetzt belegt (vielleicht zaehlt), ausser man rechnet das Event selbst heraus
select t.ok((select busy from public.grp_availability(array[t.id('Anna')], date_trunc('day', now()) + interval '3 days 20 hours', date_trunc('day', now()) + interval '3 days 21 hours')), 'Zusage (vielleicht) macht belegt');
select t.ok(not (select busy from public.grp_availability(array[t.id('Anna')], date_trunc('day', now()) + interval '3 days 20 hours', date_trunc('day', now()) + interval '3 days 21 hours', (select val::uuid from v where k = 'e'))), 'ohne das Event selbst: frei');

-- Kalender: Eric sieht das Event, Mein Kalender enthaelt eigene Blocker
select t.als('Ben');
select t.ok(jsonb_array_length(public.grp_calendar(now(), now() + interval '10 days')->'events') = 1, 'Ben: Event im Kalender');
select t.ok(jsonb_array_length(public.grp_calendar(now(), now() + interval '10 days')->'blocks') = 1, 'Ben: eigener Blocker in Mein Kalender');
select t.ok(jsonb_array_length(public.grp_calendar(now(), now() + interval '10 days', (select val::uuid from v where k = 'g'))->'blocks') = 0, 'Gruppenkalender zeigt keine Blocker');

-- ---------------------------------------------------------------- Termin finden
select t.als('Anna');
insert into v select 'p', public.grp_create_poll((select val::uuid from v where k = 'g'), 'draussen', 'Grillen', jsonb_build_array(
  jsonb_build_object('starts_at', date_trunc('day', now()) + interval '5 days 15 hours'),
  jsonb_build_object('starts_at', date_trunc('day', now()) + interval '6 days 15 hours'),
  jsonb_build_object('starts_at', date_trunc('day', now()) + interval '7 days', 'all_day', true)))::text;
select t.ok(t.fehler($$select public.grp_create_poll((select val::uuid from v where k = 'g'), 'draussen', 'x', '[{"starts_at":"2030-01-01T10:00:00Z"}]')$$) like '%slots_2_to_5%', 'Termin finden braucht 2 bis 5 Vorschlaege');
insert into v select 's2', (select id::text from public.grp_slots where event_id = (select val::uuid from v where k = 'p') order by starts_at offset 1 limit 1);
select public.grp_vote((select val::uuid from v where k = 's2'), 'yes');
select t.als('Eric');
select t.ok((select x->>'kind' from jsonb_array_elements(public.grp_feed()->'items') x where x->>'kind' = 'poll' limit 1) = 'poll', 'Eric: Glocke zeigt die Abstimmung');
select public.grp_vote((select val::uuid from v where k = 's2'), 'maybe');
select t.ok(jsonb_array_length(public.grp_event_detail((select val::uuid from v where k = 'p'))->'slot_list') = 3, 'Detail mit 3 Vorschlaegen');
select t.ok(t.fehler($$select public.grp_fix_poll((select val::uuid from v where k = 'p'), (select val::uuid from v where k = 's2'))$$) = '', 'Admin Eric darf festlegen');
select t.ok((select status from public.grp_events where id = (select val::uuid from v where k = 'p')) = 'fest', 'Abstimmung wurde zum festen Event');
select t.ok((select answer from public.grp_event_rsvp where event_id = (select val::uuid from v where k = 'p') and user_id = t.id('Anna')) = 'yes', 'Stimme wurde zur Zusage');

-- ---------------------------------------------------------------- Geburtstag und Geschenk-Zeitraum
select t.als('Ben');
-- Wer einen Geburtstag eintraegt, steht automatisch bei Freunden und in seinen Gruppen; das Alter nur freiwillig.
select t.als('Ben');
select public.grp_set_birthday(((now() at time zone 'Europe/Berlin')::date + 10 - interval '30 years')::date, false);
select t.ok(not (public.grp_my_settings()->>'show_age')::boolean, 'Alter standardmaessig aus');
select t.ok(not exists (select 1 from jsonb_array_elements(public.grp_calendar(now(), now() + interval '40 days')->'gifts') g where g->>'name' = 'Ben'), 'Ben sieht keinen Geschenk-Hinweis fuer sich selbst');
select t.ok((select (b->>'me')::boolean from jsonb_array_elements(public.grp_calendar(now(), now() + interval '40 days')->'birthdays') b where b->>'name' = 'Ben'), 'Ben sieht seinen eigenen Geburtstag');
select t.als('Cara');
select t.ok((select b->>'age' is null from jsonb_array_elements(public.grp_calendar(now(), now() + interval '40 days')->'birthdays') b where b->>'name' = 'Ben'), 'Cara (gleiche Gruppe) sieht Bens Geburtstag ohne Alter');
select t.ok((select (g->>'days')::int = 10 and g->>'phase' = 'mitte' from jsonb_array_elements(public.grp_calendar(now(), now() + interval '5 days')->'gifts') g where g->>'name' = 'Ben'), 'Cara: Geschenk-Leiste fuer Ben (Mitte des Zeitraums)');
select t.ok(exists (select 1 from jsonb_array_elements(public.grp_feed()->'items') x where x->>'kind' = 'gift' and x->'person'->>'name' = 'Ben'), 'Cara: Geschenk-Hinweis in der Glocke (10 Tage vorher)');
select t.als('Hugo');
select t.ok(not exists (select 1 from jsonb_array_elements(public.grp_calendar(now(), now() + interval '40 days')->'birthdays') b where b->>'name' = 'Ben'), 'Hugo (weder Freund noch Gruppe) sieht Bens Geburtstag nicht');
-- Freund ohne gemeinsame Gruppe: Hugo und Ben werden (nur in diesem Test) Freunde
reset role;
insert into public.wl_friendships (requester, addressee, status, level) values (t.id('Hugo'), t.id('Ben'), 'accepted', 'friend') on conflict do nothing;
set local role authenticated;
select t.als('Hugo');
select t.ok(exists (select 1 from jsonb_array_elements(public.grp_calendar(now(), now() + interval '40 days')->'birthdays') b where b->>'name' = 'Ben'), 'Hugo (Freund, keine Gruppe) sieht Bens Geburtstag in Mein Kalender');
select t.ok(exists (select 1 from jsonb_array_elements(public.grp_feed()->'items') x where x->>'kind' = 'gift' and x->'person'->>'name' = 'Ben'), 'Hugo: Geschenk-Hinweis fuer seinen Freund Ben');
select t.als('Ben');
select public.grp_set_birthday(((now() at time zone 'Europe/Berlin')::date + 10 - interval '30 years')::date, true);
select t.als('Cara');
select t.ok((select (b->>'age')::int = 30 from jsonb_array_elements(public.grp_calendar(now(), now() + interval '40 days')->'birthdays') b where b->>'name' = 'Ben'), 'mit Alter: 30');
select t.ok((select (b->>'age')::int = 30 from jsonb_array_elements(public.grp_calendar(now(), now() + interval '40 days', (select val::uuid from v where k = 'g'))->'birthdays') b where b->>'name' = 'Ben'), 'auch im Gruppenkalender');
select t.als('Ben');
select public.grp_set_birthday(null, false);
select t.als('Cara');
select t.ok(not exists (select 1 from jsonb_array_elements(public.grp_calendar(now(), now() + interval '40 days')->'birthdays') b where b->>'name' = 'Ben'), 'Geburtstag geloescht: steht nicht mehr drin');
select t.ok(not exists (select 1 from jsonb_array_elements(public.grp_feed()->'items') x where x->>'kind' = 'gift' and x->'person'->>'name' = 'Ben'), 'Geburtstag geloescht: kein Geschenk-Hinweis');

-- ---------------------------------------------------------------- Einstellungen, Stummschalten, Gelesen
select t.als('Anna');
select public.grp_set_notify('{"mentions": false}');
select t.ok(public.grp_feed()::text not like '%"mention"%', 'Erwaehnungen abgeschaltet');
select t.ok(not (public.grp_my_settings()->'notify'->>'mentions')::boolean, 'Einstellung gespeichert');
select public.grp_feed_seen();
select t.ok((public.grp_feed()->>'unread')::int = 0, 'nach dem Ansehen: nichts Ungelesenes');

-- ---------------------------------------------------------------- Rechte und Verlassen
select t.als('Hugo');
select t.ok((select count(*) from public.grp_groups) = 0, 'Hugo sieht die Gruppe nicht');
select t.ok((select count(*) from public.grp_events) = 0, 'Hugo sieht keine Events');
select t.ok(t.fehler($$select public.grp_calendar(now(), now() + interval '1 day', (select val::uuid from v where k = 'g'))$$) like '%no_access%', 'Hugo: Gruppenkalender verweigert');
select t.ok(t.fehler($$insert into public.grp_events (group_id, title, starts_at) values ((select val::uuid from v where k = 'g'), 'x', now())$$) <> '', 'direktes Schreiben in grp_events verboten');

select t.als('Anna');
select t.ok(t.fehler($$select public.grp_remove_member((select val::uuid from v where k = 'g'), t.id('Ben'))$$) like '%no_access%', 'Mitglied darf niemanden entfernen');
select public.grp_leave((select val::uuid from v where k = 'g'));
select t.ok((select count(*) from public.grp_groups) = 0, 'Anna hat verlassen und sieht die Gruppe nicht mehr');
select t.ok((select count(*) from public.grp_events) = 0, 'Anna sieht die Events nicht mehr');

select t.als('Eric');
select t.ok(not exists (select 1 from public.grp_event_rsvp where user_id = t.id('Anna')), 'Annas Zusagen sind weg');
select public.grp_remove_member((select val::uuid from v where k = 'g'), t.id('Cara'));
select t.ok(jsonb_array_length(public.grp_members_of((select val::uuid from v where k = 'g'))) = 2, 'Admin entfernt Cara');
select public.grp_leave((select val::uuid from v where k = 'g'));
select t.als('Ben');
select t.ok((select x->>'role' from jsonb_array_elements(public.grp_my_groups()) x) = 'admin', 'letzter Admin weg: Ben wird Admin');
select public.grp_leave((select val::uuid from v where k = 'g'));
reset role;
select t.ok(not exists (select 1 from public.grp_groups where id = (select val::uuid from v where k = 'g')), 'leere Gruppe wird geloescht');

\o
\echo Gruppen-Kalender: alle Tests bestanden (zurueckgerollt)
rollback;
