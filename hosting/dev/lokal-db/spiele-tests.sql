-- Tests fuer spiele.sql (Skeison Games) auf der lokalen Supabase (Testdaten aus testdaten.sql: Eric, Anna, Ben, Hugo ...).
-- Laeuft in einer Transaktion und wird zurueckgerollt: die Datenbank bleibt unveraendert. Start:
--   Get-Content hosting\dev\lokal-db\spiele-tests.sql -Raw | docker exec -i supabase_db_skeison psql -U postgres -d postgres
-- Verbindungen aus Sicht von Eric (nach freunde_bekannte_v2): Anna und Ben verbunden (Freund oder Bekannt), Emil nur Anfrage, Hugo keine.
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
create function t.anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', true);
  select set_config('request.jwt.claim.sub', '', true);
$$;
-- Fehlertext einer Anweisung ('' = hat geklappt)
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.spiel(n text) returns uuid language sql security definer as $$ select id from public.sp_games where name = n and builtin $$;
grant usage on schema t to authenticated, anon;

-- feste IDs wie aus der Seite (die Seite vergibt sie selbst, fuer die Offline-Warteschlange)
create function t.m() returns uuid language sql as $$ select 'aaaaaaaa-0000-4000-8000-000000000001'::uuid $$;
create function t.p(n int) returns uuid language sql as $$ select ('bbbbbbbb-0000-4000-8000-00000000000' || n)::uuid $$;

-- vorhandene Treffen (z. B. Beispieldaten aus spiele-demo.sql) nur in dieser Transaktion beiseite
delete from public.sp_meetings;

-- ---------------------------------------------------------------- Katalog
select t.ok((select count(*) from public.sp_games where builtin) = 9, 'Katalog: 9 Spiele vorab');
select t.ok((select string_agg(name, ',' order by sort) from public.sp_games where builtin) = 'Uno,Skat,Doppelkopf,Mau-Mau,Poker,Schwimmen,Wizard,Phase 10,Arschloch', 'Katalog: Reihenfolge');

-- ---------------------------------------------------------------- Treffen anlegen (Eric)
select t.als('Eric'); set local role authenticated;
select t.ok(t.fehler($q$ insert into public.sp_meetings (id, place) values (t.m(), 'Bar') $q$) = '', 'Eric startet ein Treffen (Ort Bar)');
select t.ok((select created_by from public.sp_meetings where id = t.m()) = t.id('Eric'), 'Ersteller ist automatisch Eric');
select t.ok(t.fehler($q$ insert into public.sp_meetings (place) values ('mit returning') returning id $q$) = '', 'Anlegen mit RETURNING (wie die Seite ueber PostgREST)');
delete from public.sp_meetings where place = 'mit returning';
select t.ok(t.fehler($q$ insert into public.sp_meetings (place, created_by) values ('x', t.id('Anna')) $q$) <> '', 'Treffen fuer jemand anderen anlegen: abgelehnt');
select t.ok(t.fehler($q$ insert into public.sp_meeting_players (id, meeting_id, user_id, sort) values (t.p(1), t.m(), t.id('Eric'), 0) $q$) = '', 'Eric nimmt sich selbst dazu');
select t.ok(t.fehler($q$ insert into public.sp_meeting_players (id, meeting_id, user_id, sort) values (t.p(2), t.m(), t.id('Anna'), 1) $q$) = '', 'verbundene Anna hinzufuegen');
select t.ok(t.fehler($q$ insert into public.sp_meeting_players (id, meeting_id, user_id, sort) values (t.p(3), t.m(), t.id('Ben'), 2) $q$) = '', 'verbundenen Ben hinzufuegen');
select t.ok(t.fehler($q$ insert into public.sp_meeting_players (id, meeting_id, guest_name, sort) values (t.p(4), t.m(), 'Onkel Kurt', 3) $q$) = '', 'Gast ohne Konto hinzufuegen');
select t.ok(t.fehler($q$ insert into public.sp_meeting_players (meeting_id, user_id) values (t.m(), t.id('Hugo')) $q$) <> '', 'Hugo (keine Verbindung): abgelehnt');
select t.ok(t.fehler($q$ insert into public.sp_meeting_players (meeting_id, user_id) values (t.m(), t.id('Emil')) $q$) <> '', 'Emil (nur offene Anfrage): abgelehnt');
select t.ok(t.fehler($q$ insert into public.sp_meeting_players (meeting_id, user_id, guest_name) values (t.m(), t.id('Anna'), 'X') $q$) <> '', 'Konto und Gastname zugleich: abgelehnt');
select t.ok(t.fehler($q$ insert into public.sp_meeting_players (meeting_id, user_id) values (t.m(), t.id('Anna')) $q$) <> '', 'Anna doppelt: abgelehnt');

-- ---------------------------------------------------------------- Runden tippen
select t.ok(t.fehler($q$ insert into public.sp_rounds (id, meeting_id, game_id, winner) values ('cccccccc-0000-4000-8000-000000000001', t.m(), t.spiel('Uno'), t.p(2)) $q$) = '', 'Runde Uno: Anna gewinnt');
select t.ok(t.fehler($q$ insert into public.sp_rounds (id, meeting_id, game_id, winner) values ('cccccccc-0000-4000-8000-000000000001', t.m(), t.spiel('Uno'), t.p(2)) $q$) like '%duplicate key%', 'dieselbe Runde doppelt gesendet (Offline-Nachsenden): Primaerschluessel greift');
insert into public.sp_rounds (meeting_id, game_id, winner) values (t.m(), t.spiel('Uno'), t.p(2)), (t.m(), t.spiel('Uno'), t.p(4)), (t.m(), t.spiel('Skat'), t.p(1));
select t.ok((select count(*) from public.sp_rounds where meeting_id = t.m()) = 4, '4 Runden gespeichert');
select t.ok((select created_by from public.sp_rounds where id = 'cccccccc-0000-4000-8000-000000000001') = t.id('Eric'), 'Runde merkt, wer getippt hat');
select t.ok(t.fehler($q$ insert into public.sp_rounds (meeting_id, game_id, winner, created_by) values (t.m(), t.spiel('Uno'), t.p(2), t.id('Anna')) $q$) <> '', 'Runde im Namen von Anna tippen: abgelehnt');
-- eigenes Spiel
select t.ok(t.fehler($q$ insert into public.sp_games (id, name, emoji) values ('dddddddd-0000-4000-8000-000000000001', 'Kniffel', '🎲') $q$) = '', 'eigenes Spiel Kniffel anlegen');
select t.ok(t.fehler($q$ insert into public.sp_games (name, emoji) values ('mit returning', '🎲') returning id $q$) = '', 'eigenes Spiel mit RETURNING (wie die Seite ueber PostgREST)');
delete from public.sp_games where name = 'mit returning';
select t.ok(t.fehler($q$ insert into public.sp_games (name, builtin, created_by) values ('Fake', true, null) $q$) <> '', 'Katalogspiel anlegen: abgelehnt');
-- Pruefen jeweils in einer eigenen Anweisung (eine Abfrage sieht Aenderungen aus Funktionen in derselben Anweisung nicht)
update public.sp_games set name = 'Ufo' where name = 'Uno';
select t.ok((select count(*) from public.sp_games where name = 'Uno') = 1, 'Katalogspiel aendern: wirkt nicht');
select t.ok(t.fehler($q$ insert into public.sp_rounds (meeting_id, game_id, winner) values (t.m(), 'dddddddd-0000-4000-8000-000000000001', t.p(3)) $q$) = '', 'Runde Kniffel: Ben gewinnt');
update public.sp_meetings set current_game = 'dddddddd-0000-4000-8000-000000000001' where id = t.m();
select t.ok((select current_game from public.sp_meetings where id = t.m()) = 'dddddddd-0000-4000-8000-000000000001', 'Spiel wechseln (current_game)');
-- Rueckgaengig
select t.ok(t.fehler($q$ delete from public.sp_rounds where id = 'cccccccc-0000-4000-8000-000000000001' $q$) = '', 'Rueckgaengig: Runde loeschen');
select t.ok((select count(*) from public.sp_rounds where meeting_id = t.m()) = 4, 'jetzt 4 Runden');
reset role;

-- ---------------------------------------------------------------- Sichtbarkeit
select t.als('Anna'); set local role authenticated;
select t.ok((select count(*) from public.sp_meetings where id = t.m()) = 1, 'Mitspielerin Anna sieht das Treffen');
select t.ok((select count(*) from public.sp_rounds where meeting_id = t.m()) = 4, 'Anna sieht die Runden');
select t.ok((select count(*) from public.sp_games where name = 'Kniffel') = 1, 'Anna sieht Erics eigenes Spiel (verbunden)');
select t.ok(t.fehler($q$ insert into public.sp_rounds (meeting_id, game_id, winner) values (t.m(), t.spiel('Uno'), t.p(2)) $q$) = '', 'Anna darf am eigenen Handy mittippen');
delete from public.sp_meetings where id = t.m();
select t.ok((select count(*) from public.sp_meetings where id = t.m()) = 1, 'Anna kann Erics Treffen nicht loeschen');
select t.ok(jsonb_array_length(public.sp_state()->'open') = 1, 'sp_state: Anna hat ein laufendes Treffen');
reset role;

select t.als('Hugo'); set local role authenticated;
select t.ok((select count(*) from public.sp_meetings where id = t.m()) = 0, 'Hugo sieht das Treffen nicht');
select t.ok((select count(*) from public.sp_meeting_players where meeting_id = t.m()) = 0, 'Hugo sieht keine Spieler');
select t.ok((select count(*) from public.sp_rounds where meeting_id = t.m()) = 0, 'Hugo sieht keine Runden');
select t.ok((select count(*) from public.sp_games where name = 'Kniffel') = 0, 'Hugo sieht Erics eigenes Spiel nicht');
select t.ok((select count(*) from public.sp_games where builtin) = 9, 'Hugo sieht den Katalog');
select t.ok(t.fehler($q$ insert into public.sp_meeting_players (meeting_id, guest_name) values (t.m(), 'Hack') $q$) <> '', 'Hugo kann sich keinen Gast ins fremde Treffen schreiben');
select t.ok(t.fehler($q$ insert into public.sp_rounds (meeting_id, game_id, winner) values (t.m(), t.spiel('Uno'), t.p(2)) $q$) <> '', 'Hugo kann im fremden Treffen nicht tippen');
update public.sp_meetings set place = 'gehackt' where id = t.m();
select t.ok(t.fehler($q$ update public.sp_meetings set ended_at = now() where id = t.m() $q$) = '', 'Hugos Aenderung ohne Wirkung (keine Zeile sichtbar)');
select t.ok(jsonb_array_length(public.sp_state()->'open') = 0, 'sp_state: Hugo hat kein laufendes Treffen');
reset role;
select t.ok((select place from public.sp_meetings where id = t.m()) = 'Bar' and (select ended_at from public.sp_meetings where id = t.m()) is null, 'Treffen unveraendert nach Hugos Versuch');

select t.anon(); set local role anon;
select t.ok(t.fehler($q$ select count(*) from public.sp_meetings $q$) <> '', 'ohne Anmeldung: kein Zugriff auf Treffen');
select t.ok(t.fehler($q$ select public.sp_state() $q$) <> '', 'ohne Anmeldung: sp_state gesperrt');
reset role;

-- ---------------------------------------------------------------- sp_state und Treffen beenden
select t.als('Eric'); set local role authenticated;
select t.ok((select jsonb_array_length(m->'players') from jsonb_array_elements(public.sp_state()->'open') m where (m->>'id')::uuid = t.m()) = 4, 'sp_state: 4 Spieler');
select t.ok((select string_agg(p->>'name', ',' order by (p->>'sort')::int) from jsonb_array_elements(public.sp_state()->'open'->0->'players') p) = 'Eric,Anna,Ben,Onkel Kurt', 'sp_state: Namen inkl. Gast');
select t.ok((select p->>'avatar' from jsonb_array_elements(public.sp_state()->'open'->0->'players') p where p->>'name' = 'Anna') = '🦊', 'sp_state: Emoji von Anna');
select t.ok(jsonb_array_length(public.sp_state()->'open'->0->'rounds') = 5, 'sp_state: 5 Runden (mit Annas Tipp)');
select t.ok((select count(*) from jsonb_array_elements(public.sp_state()->'games') g where g->>'name' = 'Kniffel' and (g->>'mine')::boolean) = 1, 'sp_state: Kniffel als eigenes Spiel');
update public.sp_meetings set ended_at = now() where id = t.m();
select t.ok(jsonb_array_length(public.sp_state()->'open') = 0 and jsonb_array_length(public.sp_state()->'recent') = 1, 'beendet: steht unter recent');
select t.ok(t.fehler($q$ insert into public.sp_rounds (meeting_id, game_id, winner) values (t.m(), t.spiel('Uno'), t.p(2)) $q$) <> '', 'nach dem Ende: keine neuen Runden');
delete from public.sp_rounds where meeting_id = t.m();
select t.ok((select count(*) from public.sp_rounds where meeting_id = t.m()) = 5, 'nach dem Ende: Runden bleiben');
select t.ok(t.fehler($q$ insert into public.sp_meeting_players (meeting_id, guest_name) values (t.m(), 'Zu spaet') $q$) <> '', 'nach dem Ende: keine neuen Spieler');
-- Review 12/2026 (spiele_review.sql): Mitspieler macht sich nicht zum Ersteller, beendet bleibt beendet
reset role; select t.als('Anna'); set local role authenticated;
select t.ok(t.fehler($q$ update public.sp_meetings set created_by = t.id('Anna') where id = t.m() $q$) <> '', 'Mitspielerin wird nicht Erstellerin');
select t.ok(t.fehler($q$ update public.sp_meetings set ended_at = null where id = t.m() $q$) <> '', 'beendetes Treffen laesst sich nicht wieder oeffnen');
select t.ok(t.fehler($q$ update public.sp_meetings set join_code = 'aaaaaaaaaaaa' where id = t.m() $q$) <> '', 'Beitrittscode bleibt fest');
reset role; select t.als('Eric'); set local role authenticated;
select t.ok(t.fehler($q$ update public.sp_meetings set started_at = now() - interval '1 day' where id = t.m() $q$) <> '', 'Beginn bleibt fest (auch fuer den Ersteller)');
-- Tagessieger wie auf der Seite: meiste Siege (Anna 3, Eric/Ben/Kurt je 1 -> Anna)
select t.ok((select p.guest_name is null and p.user_id = t.id('Anna') from public.sp_rounds r join public.sp_meeting_players p on p.id = r.winner
  where r.meeting_id = t.m() group by p.id, p.user_id, p.guest_name order by count(*) desc limit 1), 'Tagessieger: Anna mit 3 Siegen');
select t.ok(t.fehler($q$ delete from public.sp_meetings where id = t.m() $q$) = '', 'Ersteller loescht das Treffen');
select t.ok((select count(*) from public.sp_meetings where id = t.m()) = 0, 'Treffen ist weg');
select t.ok((select count(*) from public.sp_rounds where meeting_id = t.m()) = 0, 'Runden mitgeloescht');
reset role;

\o
\echo 'Alle Spiele-Tests bestanden (zurueckgerollt).'
rollback;
