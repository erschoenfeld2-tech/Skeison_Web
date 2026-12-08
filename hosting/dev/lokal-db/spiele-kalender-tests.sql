-- Tests fuer spiele_kalender.sql (Treffen <-> Gruppen-Kalender, Hub-Kacheln) auf der lokalen Supabase. Laeuft in einer
-- Transaktion und wird zurueckgerollt. Start:
--   Get-Content hosting\dev\lokal-db\spiele-kalender-tests.sql -Raw | docker exec -i supabase_db_skeison psql -U postgres -d postgres
-- Verbindungen (lokale Testdaten): Eric-Cara und Eric-Dora Freunde, Eric-Anna/Ben/Finn Bekannt, Hugo mit Eric nicht verbunden,
-- Anna und Dora nicht verbunden.
\set ON_ERROR_STOP 1
\o /dev/null
begin;
create schema t;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'FEHLER: %', msg; end if;
  raise notice 'ok  %', msg;
end $$;
create function t.id(n text) returns uuid language sql security definer as $$ select id from auth.users where email = lower(n) || '@skeison.test' $$; -- feste Test-Adresse, nicht der Name
create function t.als(n text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', t.id(n), 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', t.id(n)::text, true);
$$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.m(n int) returns uuid language sql as $$ select ('eeeeeeee-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create temp table v (k text primary key, val text);
grant all on v to authenticated, anon;
-- Nur in dieser Transaktion: keine alten Gruppen, Karten und Treffen dieser Konten (Beispieldaten bleiben fuer die Zaehlung)
delete from public.grp_groups where created_by in (t.id('Eric'), t.id('Cara'), t.id('Dora'), t.id('Hugo'));
delete from public.sc_cards where owner in (t.id('Eric'), t.id('Dora'));
delete from public.sc_showcases where owner in (t.id('Eric'), t.id('Dora'));

-- ---------------------------------------------------------------- Gruppe mit Event (Art zocken)
set local role authenticated;
select t.als('Eric');
insert into v select 'g', public.grp_create_group('Kartenclub', '🃏', '')::text;
select public.grp_invite((select val::uuid from v where k = 'g'), t.id('Cara'));
insert into v select 'tok', public.grp_link_create((select val::uuid from v where k = 'g'))->>'token';
insert into v select 'e', public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'zocken', 'Kartenabend', now() + interval '1 hour')::text;
select t.als('Cara'); select public.grp_answer_invite((select val::uuid from v where k = 'g'), true);
select public.grp_rsvp((select val::uuid from v where k = 'e'), 'yes');
select t.als('Hugo'); select public.grp_link_redeem((select val from v where k = 'tok'));
select public.grp_rsvp((select val::uuid from v where k = 'e'), 'yes');
-- Andere Gruppe, in der Eric nicht ist
select t.als('Hugo');
insert into v select 'g2', public.grp_create_group('Hugos Runde', '🎲', '')::text;
insert into v select 'e2', public.grp_save_event(null, (select val::uuid from v where k = 'g2'), 'zocken', 'Bei Hugo', now())::text;

-- ---------------------------------------------------------------- Treffen aus dem Event
select t.als('Eric');
select t.ok(jsonb_array_length(public.grp_event_rsvps((select val::uuid from v where k = 'e'))) = 3, 'Zusagen lesbar: Eric, Cara, Hugo');
select t.ok(t.fehler(format($q$ insert into public.sp_meetings (id, place, grp_group, grp_event) values (%L, 'Kartenabend', %L, %L) returning id $q$,
  t.m(1), (select val from v where k = 'g'), (select val from v where k = 'e'))) = '', 'Treffen mit Gruppe und Event anlegen (mit RETURNING)');
select t.ok(t.fehler(format($q$ insert into public.sp_meetings (id, place, grp_event) values (%L, 'nur Event', %L) $q$,
  t.m(2), (select val from v where k = 'e'))) = '', 'nur Event angegeben: Gruppe wird ergaenzt');
select t.ok((select grp_group::text from public.sp_meetings where id = t.m(2)) = (select val from v where k = 'g'), 'Gruppe aus dem Event uebernommen');
select t.ok(t.fehler(format($q$ insert into public.sp_meetings (id, place, grp_group) values (%L, 'fremd', %L) $q$,
  t.m(3), (select val from v where k = 'g2'))) like '%no_access%', 'fremde Gruppe abgelehnt');
select t.ok(t.fehler(format($q$ insert into public.sp_meetings (id, place, grp_group, grp_event) values (%L, 'falsch', %L, %L) $q$,
  t.m(4), (select val from v where k = 'g'), (select val from v where k = 'e2'))) like '%invalid_group%', 'Event einer anderen Gruppe abgelehnt');
select t.ok(t.fehler(format($q$ update public.sp_meetings set grp_group = %L where id = %L $q$, (select val from v where k = 'g2'), t.m(1))) similar to '%(no_access|invalid_group)%',
  'nachtraeglich auf fremde Gruppe umstellen abgelehnt');
-- Spieler: Cara mit Konto (verbunden), Hugo nur als Gast (nicht mit Eric verbunden)
insert into public.sp_meeting_players (id, meeting_id, user_id, sort) values (t.m(11), t.m(1), t.id('Eric'), 0), (t.m(12), t.m(1), t.id('Cara'), 1);
select t.ok(t.fehler(format($q$ insert into public.sp_meeting_players (meeting_id, user_id) values (%L, %L) $q$, t.m(1), t.id('Hugo'))) <> '', 'Hugo nicht als Konto (nicht verbunden)');
insert into public.sp_meeting_players (id, meeting_id, guest_name, sort) values (t.m(13), t.m(1), 'Hugo', 2);
insert into public.sp_rounds (meeting_id, game_id, winner) select t.m(1), (select id from public.sp_games where name = 'Uno' and builtin), t.m(12) from generate_series(1, 3);
insert into public.sp_rounds (meeting_id, game_id, winner) values (t.m(1), (select id from public.sp_games where name = 'Uno' and builtin), t.m(11));
update public.sp_meetings set ended_at = now() where id = t.m(1);
select t.ok((select x->>'grp_event' from jsonb_array_elements(public.sp_state()->'recent') x where x->>'id' = t.m(1)::text) = (select val from v where k = 'e'),
  'sp_state liefert grp_event und grp_group');

-- ---------------------------------------------------------------- Ergebnis in den Kalender (Art spielrunde, ref spiele)
insert into v select 'r', public.grp_save_event(null, (select val::uuid from v where k = 'g'), 'spielrunde', 'Cara ist Tagessieger', now() - interval '2 hours', now(),
  false, '', '', '4 Runden: Uno 4', '{}', 'spiele', t.m(1))::text;
select t.ok((select type || '|' || ref_app || '|' || ref_id::text from public.grp_events where id = (select val::uuid from v where k = 'r')) = 'spielrunde|spiele|' || t.m(1)::text, 'Spielrunde mit ref_app/ref_id');
select t.ok(t.fehler(format($q$ select public.grp_save_event(null, %L, 'spielrunde', 'doppelt', now(), null, false, '', '', '', '{}', 'spiele', %L) $q$,
  (select val from v where k = 'g'), t.m(1))) like '%grp_events_ref%', 'zweiter Eintrag fuer dasselbe Treffen scheitert (eindeutig)');
select t.als('Cara');
select t.ok(exists (select 1 from jsonb_array_elements(public.grp_calendar(now() - interval '1 day', now() + interval '1 day', null)->'events') x where x->>'ref_id' = t.m(1)::text),
  'Cara sieht die Spielrunde im Kalender');

-- ---------------------------------------------------------------- Hub-Kacheln
-- Karten von Dora (Lieblingskarten) und Eric
select t.als('Dora');
insert into public.sc_cards (category, source, ref, name, image_url, favorite) values
  ('pokemon', 'tcgdex', 'sv03.5-025', 'Pikachu', 'https://assets.tcgdex.net/de/sv/sv03.5/025', true),
  ('pokemon', 'tcgdex', 'sv03.5-150', 'Mewtu', 'https://assets.tcgdex.net/de/sv/sv03.5/150', true),
  ('magic', 'scryfall', 'x1', 'Llanowar Elves', 'https://cards.scryfall.io/normal/front/a/b/ab.jpg', true),
  ('pokemon', 'tcgdex', 'sv03.5-001', 'Bisasam', 'https://assets.tcgdex.net/de/sv/sv03.5/001', true),
  ('pokemon', 'tcgdex', 'sv03.5-004', 'Glumanda', 'https://assets.tcgdex.net/de/sv/sv03.5/004', false);
select t.als('Eric');
select t.ok(jsonb_array_length(public.sp_profile_cards(t.id('Dora'))->'vitrine') = 3, 'Freund Eric sieht 3 Lieblingskarten von Dora (nicht mehr)');
select t.ok(not exists (select 1 from jsonb_array_elements(public.sp_profile_cards(t.id('Dora'))->'vitrine') x where x->>'name' = 'Glumanda'), 'keine Nicht-Lieblingskarte');
select t.als('Dora');
insert into public.sc_showcases (category, visibility) values ('magic', 'me');
select t.als('Eric');
select t.ok(not exists (select 1 from jsonb_array_elements(public.sp_profile_cards(t.id('Dora'))->'vitrine') x where x->>'category' = 'magic'), 'Magic-Vitrine "nur ich": Karte fehlt');
select t.ok(jsonb_array_length(public.sp_profile_cards(t.id('Dora'))->'vitrine') = 3, 'dafuer rueckt die vierte Pokemon-Lieblingskarte nach (weiter 3)');
select t.als('Hugo');
select t.ok(public.sp_profile_cards(t.id('Dora')) = '{"games": null, "vitrine": []}'::jsonb, 'Hugo (nicht mit Dora verbunden, nie am selben Tisch): weder Kartenabende noch Vitrine');
select t.als('Anna');
select t.ok(public.sp_profile_cards(t.id('Dora'))->'games' <> 'null'::jsonb and jsonb_array_length(public.sp_profile_cards(t.id('Dora'))->'vitrine') = 0, 'Anna sass mit Dora am Tisch: Kartenabende ja, Vitrine nein (nicht verbunden)');
select t.als('Hugo');
select t.ok(public.sp_profile_cards(t.id('Eric')) = '{"games": null, "vitrine": []}'::jsonb, 'Hugo (nur als Gast am Tisch, nicht verbunden): nichts von Eric');
select t.als('Anna');
select t.ok((public.sp_profile_cards(t.id('Eric'))->'games'->>'meetings')::int =
  (select count(*)::int from public.sp_meetings m where m.ended_at is not null and private.sp_can(m.id)
     and extract(year from m.started_at at time zone 'Europe/Berlin')::int = extract(year from now() at time zone 'Europe/Berlin')::int
     and exists (select 1 from public.sp_meeting_players p where p.meeting_id = m.id and p.user_id = t.id('Eric'))),
  'Anna (Bekannt): Treffen = gemeinsam sichtbare Treffen dieses Jahres');
select t.als('Cara');
select t.ok((public.sp_profile_cards(t.id('Cara'))->'games'->>'day_wins')::int >= 1, 'Cara: Tagessieg aus dem Kartenabend gezaehlt');
reset role;
select t.ok(not has_function_privilege('anon', 'public.sp_profile_cards(uuid)', 'execute'), 'anon darf sp_profile_cards nicht');
\o
\echo Spiele-Kalender: alle Tests bestanden (zurueckgerollt)
rollback;
