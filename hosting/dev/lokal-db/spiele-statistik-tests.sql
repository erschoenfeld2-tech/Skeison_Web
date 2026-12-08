-- Tests fuer spiele_statistik.sql (Statistik, Gast verknuepfen, QR-Beitritt) auf der lokalen Supabase.
-- Eigene, von Hand ausgerechnete Testdaten ueber 2025 und 2026; laeuft in einer Transaktion und wird zurueckgerollt. Start:
--   Get-Content hosting\dev\lokal-db\spiele-statistik-tests.sql -Raw | docker exec -i supabase_db_skeison psql -U postgres -d postgres
-- Verbindungen aus Sicht von Eric: Anna, Ben, Finn verbunden, Hugo nicht.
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
create function t.k(n text) returns text language sql as $$ select t.id(n)::text $$;
create function t.als(n text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', t.id(n), 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', t.id(n)::text, true);
$$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.spiel(n text) returns uuid language sql security definer as $$ select id from public.sp_games where name = n and builtin $$;
create function t.m(n int) returns uuid language sql as $$ select ('aaaaaaaa-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.p(n int) returns uuid language sql as $$ select ('bbbbbbbb-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Testdaten als postgres (ohne RLS): Treffen, Spieler (Konto oder Gast), Runden im Minutentakt
create function t.treffen(n int, von text, ab timestamptz, ort text, zu boolean) returns void language sql as $$
  insert into public.sp_meetings (id, created_by, place, started_at, ended_at) values (t.m(n), t.id(von), ort, ab, case when zu then ab + interval '3 hours' end);
$$;
create function t.spieler(m int, p int, wer text, gast boolean default false) returns void language sql as $$
  insert into public.sp_meeting_players (id, meeting_id, user_id, guest_name, sort)
  values (t.p(p), t.m(m), case when gast then null else t.id(wer) end, case when gast then wer end, p % 10);
$$;
create function t.runden(m int, spiel text, sieger uuid[]) returns void language sql as $$
  insert into public.sp_rounds (meeting_id, game_id, winner, created_by, created_at)
  select t.m(m), t.spiel(spiel), w, (select created_by from public.sp_meetings where id = t.m(m)),
    (select started_at from public.sp_meetings where id = t.m(m)) + (i * interval '1 minute') + coalesce((select count(*) from public.sp_rounds where meeting_id = t.m(m)), 0) * interval '1 minute'
  from unnest(sieger) with ordinality u(w, i);
$$;
-- eine Person aus sp_stats()
create function t.pers(s jsonb, k text) returns jsonb language sql as $$ select p from jsonb_array_elements(s->'people') p where p->>'key' = k $$;
create function t.abz(s jsonb) returns text language sql as $$
  select coalesce(string_agg(b->>'label', '|' order by b->>'label'), '') from jsonb_array_elements(s->'badges') b $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated;

-- vorhandene Treffen (z. B. aus dem Browser-Test) nur in dieser Transaktion beiseite
delete from public.sp_meetings;

-- ---------------------------------------------------------------- Testdaten (ausgerechnet in den Kommentaren)
-- M1 2025-03-10 Bar:    Eric, Anna, Gast Kurt.  Uno: E E A K E          -> Tagessieger Eric (3)
-- M2 2025-06-01 Kueche: Eric, Anna, Ben.        Skat: A A B             -> Anna (2)
-- M3 2026-01-05 Bar:    Eric, Anna, Gast "kurt ". Uno: E E E E E A      -> Eric (5), Serie 5
-- M4 2026-02-01 (ohne Ort): Eric, Ben.          Uno: B E                -> Gleichstand Ben und Eric
-- M5 2026-03-01 von Hugo: Hugo, Anna.           Uno: H H H              -> fuer Eric unsichtbar
-- M6 2026-11-20 Park, laeuft noch: Eric, Anna. keine Runden
select t.treffen(1, 'Eric', '2025-03-10 19:00+01', 'Bar', true);
select t.spieler(1, 11, 'Eric'); select t.spieler(1, 12, 'Anna'); select t.spieler(1, 13, 'Kurt', true);
select t.runden(1, 'Uno', array[t.p(11), t.p(11), t.p(12), t.p(13), t.p(11)]);
select t.treffen(2, 'Eric', '2025-06-01 18:00+02', 'Küche', true);
select t.spieler(2, 21, 'Eric'); select t.spieler(2, 22, 'Anna'); select t.spieler(2, 23, 'Ben');
select t.runden(2, 'Skat', array[t.p(22), t.p(22), t.p(23)]);
select t.treffen(3, 'Eric', '2026-01-05 20:00+01', 'Bar', true);
select t.spieler(3, 31, 'Eric'); select t.spieler(3, 32, 'Anna'); select t.spieler(3, 33, 'kurt ', true);
select t.runden(3, 'Uno', array[t.p(31), t.p(31), t.p(31), t.p(31), t.p(31), t.p(32)]);
select t.treffen(4, 'Eric', '2026-02-01 19:00+01', '', true);
select t.spieler(4, 41, 'Eric'); select t.spieler(4, 42, 'Ben');
select t.runden(4, 'Uno', array[t.p(42), t.p(41)]);
select t.treffen(5, 'Hugo', '2026-03-01 19:00+01', 'Hugos Keller', true);
select t.spieler(5, 51, 'Hugo'); select t.spieler(5, 52, 'Anna');
select t.runden(5, 'Uno', array[t.p(51), t.p(51), t.p(51)]);
select t.treffen(6, 'Eric', '2026-11-20 19:00+01', 'Park', false);
select t.spieler(6, 61, 'Eric'); select t.spieler(6, 62, 'Anna');
select t.ok((select count(*) from public.sp_rounds where meeting_id in (t.m(1), t.m(2), t.m(3), t.m(4), t.m(5))) = 19, 'Testdaten: 19 Runden');

-- ---------------------------------------------------------------- Erics Sicht, alle Jahre
select t.als('Eric'); set local role authenticated;
create temp table s as select public.sp_stats() j;
select t.ok((select j->'years' from s) = '[2026, 2025]', 'Jahre: 2026, 2025');
select t.ok((select (j->'summary'->>'meetings')::int from s) = 5, 'Ueberblick: 5 sichtbare Treffen (Hugos Treffen nicht)');
select t.ok((select (j->'summary'->>'rounds')::int from s) = 16, 'Ueberblick: 16 Runden');
select t.ok((select (j->'summary'->>'ended')::int from s) = 4, 'Ueberblick: 4 beendet');
select t.ok((select (j->'summary'->>'players')::int from s) = 4, 'Ueberblick: 4 Personen (Eric, Anna, Ben, Gast Kurt einmal)');
select t.ok((select j->'summary'->'top_game'->>'name' = 'Uno' and (j->'summary'->'top_game'->>'n')::int = 13 from s), 'meistgespielt: Uno mit 13 Runden');
select t.ok((select j->'summary'->'top_place'->>'place' = 'Bar' and (j->'summary'->'top_place'->>'n')::int = 2 from s), 'Lieblingsort: Bar (2)');
select t.ok((select j->'summary'->'winner'->>'key' = t.k('Eric') and (j->'summary'->'winner'->>'day_wins')::int = 3 from s), 'Gesamtsieger: Eric mit 3 Tagessiegen');
select t.ok((select t.pers(j, t.k('Hugo')) is null from s), 'Hugo taucht bei Eric nicht auf');
-- Eric selbst
select t.ok((select (t.pers(j, t.k('Eric'))->>'meetings')::int = 5 and (t.pers(j, t.k('Eric'))->>'me')::boolean from s), 'Eric: 5 Treffen, als ich markiert');
select t.ok((select (t.pers(j, t.k('Eric'))->>'rounds')::int = 16 and (t.pers(j, t.k('Eric'))->>'wins')::int = 9 from s), 'Eric: 9 von 16 Runden');
select t.ok((select (t.pers(j, t.k('Eric'))->>'rate')::int = 56 from s), 'Eric: Siegquote 56 %');
select t.ok((select (t.pers(j, t.k('Eric'))->>'day_wins')::int = 3 from s), 'Eric: 3 Tagessiege (M1, M3, M4 geteilt)');
select t.ok((select (t.pers(j, t.k('Eric'))->>'streak')::int = 5 and (t.pers(j, t.k('Eric'))->>'dry')::int = 0 from s), 'Eric: laengste Serie 5, zuletzt gewonnen');
select t.ok((select (t.pers(j, t.k('Eric'))->>'longest_pause')::int = 292 from s), 'Eric: laengste Pause 292 Tage');
select t.ok((select t.pers(j, t.k('Eric'))->'h2h' = 'null'::jsonb from s), 'Eric: kein Direktvergleich mit sich selbst');
-- Anna
select t.ok((select (t.pers(j, t.k('Anna'))->>'meetings')::int = 4 from s), 'Anna: 4 Treffen mit Eric (Hugos zaehlt nicht)');
select t.ok((select (t.pers(j, t.k('Anna'))->>'wins')::int = 4 and (t.pers(j, t.k('Anna'))->>'rounds')::int = 14 from s), 'Anna: 4 von 14 Runden');
select t.ok((select (t.pers(j, t.k('Anna'))->>'rate')::int = 29 from s), 'Anna: Siegquote 29 %');
select t.ok((select t.pers(j, t.k('Anna'))->>'last_day' = '2026-11-20' from s), 'Anna: letzte Runde am 20.11.2026');
select t.ok((select (t.pers(j, t.k('Anna'))->>'longest_pause')::int = 319 from s), 'Anna: laengste Pause 319 Tage');
select t.ok((select t.pers(j, t.k('Anna'))->'fav_game'->>'name' = 'Uno' and (t.pers(j, t.k('Anna'))->'fav_game'->>'rounds')::int = 11 from s), 'Anna: Lieblingsspiel Uno (11 Runden)');
select t.ok((select t.pers(j, t.k('Anna'))->'best_game'->>'name' = 'Skat' from s), 'Anna: bestes Spiel Skat (2 Siege, gleich mit Uno, alphabetisch)');
select t.ok((select (t.pers(j, t.k('Anna'))->>'streak')::int = 2 and (t.pers(j, t.k('Anna'))->>'dry')::int = 0 from s), 'Anna: Serie 2, zuletzt gewonnen');
select t.ok((select t.pers(j, t.k('Anna'))->'h2h' = '{"rounds": 14, "mine": 8, "theirs": 4}'::jsonb from s), 'Direktvergleich Eric/Anna: 14 Runden, 8 zu 4');
-- Ben
select t.ok((select (t.pers(j, t.k('Ben'))->>'meetings')::int = 2 and (t.pers(j, t.k('Ben'))->>'wins')::int = 2 and (t.pers(j, t.k('Ben'))->>'rate')::int = 40 from s), 'Ben: 2 Treffen, 2 Siege, 40 %');
select t.ok((select t.pers(j, t.k('Ben'))->'h2h' = '{"rounds": 5, "mine": 1, "theirs": 2}'::jsonb from s), 'Direktvergleich Eric/Ben: 1 zu 2 (Ben dominiert)');
select t.ok((select (t.pers(j, t.k('Ben'))->>'dry')::int = 1 from s), 'Ben: seit 1 Runde kein Sieg');
-- Gast Kurt: zwei Schreibweisen, ein Schluessel, kein Konto
select t.ok((select (t.pers(j, 'g:kurt')->>'meetings')::int = 2 and (t.pers(j, 'g:kurt')->>'guest')::boolean and t.pers(j, 'g:kurt')->'user_id' = 'null'::jsonb from s), 'Gast Kurt: 2 Treffen unter einem Namen, kein Konto');
select t.ok((select (t.pers(j, 'g:kurt')->>'wins')::int = 1 and (t.pers(j, 'g:kurt')->>'dry')::int = 7 from s), 'Gast Kurt: 1 Sieg, seither 7 Runden ohne');
select t.ok((select t.pers(j, 'g:kurt')->>'player_id' = t.p(33)::text and t.pers(j, t.k('Anna'))->'player_id' = 'null'::jsonb from s), 'Gast Kurt: Platz zum Zuordnen (neuestes eigenes Treffen), Konten ohne');
-- Reihenfolge: nach Siegen
select t.ok((select j->'people'->0->>'key' = t.k('Eric') and j->'people'->1->>'key' = t.k('Anna') from s), 'Rangliste: Eric vor Anna');
-- Tagessieger-Historie
select t.ok((select jsonb_array_length(j->'history') = 4 from s), 'Historie: 4 beendete Treffen');
select t.ok((select j->'history'->0->>'id' = t.m(4)::text and jsonb_array_length(j->'history'->0->'winners') = 2 from s), 'Historie: neuestes zuerst, M4 mit 2 Siegern (Gleichstand)');
select t.ok((select j->'history'->3->'winners'->0->>'key' = t.k('Eric') and (j->'history'->3->'winners'->0->>'wins')::int = 3 from s), 'Historie: M1 Eric mit 3');
select t.ok((select (j->'history'->2->>'rounds')::int = 3 and (j->'history'->2->>'players')::int = 3 from s), 'Historie: M2 mit 3 Runden, 3 Spielern');
-- Abzeichen
select t.ok((select t.abz(j) = 'Jahressieger 2026|Serie: 5 Siege am Stück|Uno-König 2025|Uno-König 2026' from s), 'Abzeichen: Uno-König 2025 und 2026, Jahressieger 2026, Serie 5');
select t.ok((select bool_and(b->>'key' = t.k('Eric')) from s, jsonb_array_elements(j->'badges') b), 'Abzeichen gehoeren alle Eric');
select t.ok((select count(*) = 0 from s, jsonb_array_elements(j->'badges') b where b->>'label' like 'Skat%'), 'Skat 2025 nur 3 Runden: kein Koenig');
select t.ok((select count(*) = 0 from s, jsonb_array_elements(j->'badges') b where b->>'label' = 'Jahressieger 2025'), '2025 Gleichstand Eric/Anna: kein Jahressieger');
drop table s;

-- ---------------------------------------------------------------- Jahresrueckblick
select t.ok((public.sp_stats(2025)->'summary'->>'meetings')::int = 2 and (public.sp_stats(2025)->'summary'->>'rounds')::int = 8, '2025: 2 Treffen, 8 Runden');
select t.ok((t.pers(public.sp_stats(2025), t.k('Eric'))->>'wins')::int = 3, '2025: Eric 3 Siege');
select t.ok((public.sp_stats(2026)->'summary'->>'meetings')::int = 3 and (public.sp_stats(2026)->'summary'->>'rounds')::int = 8, '2026: 3 Treffen (ab 1. Januar), 8 Runden');
select t.ok(public.sp_stats(2026)->'summary'->'winner'->>'key' = t.k('Eric') and (public.sp_stats(2026)->'summary'->'winner'->>'day_wins')::int = 2, '2026: Jahressieger Eric (2 Tagessiege)');
select t.ok(public.sp_stats(2026)->'years' = '[2026, 2025]' and (public.sp_stats(2026)->>'year')::int = 2026, '2026: Jahresliste bleibt vollstaendig');
select t.ok(jsonb_array_length(public.sp_stats(2024)->'people') = 0 and (public.sp_stats(2024)->'summary'->>'meetings')::int = 0, '2024: leer, kein Fehler');
reset role;

-- ---------------------------------------------------------------- andere Sichten
select t.als('Hugo'); set local role authenticated;
select t.ok((public.sp_stats()->'summary'->>'meetings')::int = 1, 'Hugo sieht nur sein Treffen');
select t.ok((t.pers(public.sp_stats(), t.k('Hugo'))->>'wins')::int = 3 and t.pers(public.sp_stats(), t.k('Eric')) is null, 'Hugo: 3 Siege, Eric kommt nicht vor');
select t.ok(t.abz(public.sp_stats()) = 'Jahressieger 2026', 'Hugo: Jahressieger 2026 (einziges Treffen), 3 Uno-Runden reichen nicht fuer Koenig');
reset role;
select t.als('Anna'); set local role authenticated;
select t.ok((public.sp_stats()->'summary'->>'meetings')::int = 5, 'Anna sieht 5 Treffen (inkl. Hugos)');
select t.ok((t.pers(public.sp_stats(), t.k('Anna'))->>'meetings')::int = 5 and t.pers(public.sp_stats(), t.k('Hugo')) is not null, 'Anna: Hugo als Mitspieler');
select t.ok(t.pers(public.sp_stats(), t.k('Eric'))->'h2h' = '{"rounds": 14, "mine": 4, "theirs": 8}'::jsonb, 'Direktvergleich aus Annas Sicht: 4 zu 8');
reset role;
select t.als('Ben'); set local role authenticated;
select t.ok((public.sp_stats()->'summary'->>'meetings')::int = 2 and t.pers(public.sp_stats(), 'g:kurt') is null, 'Ben: nur M2 und M4, Gast Kurt nicht');
reset role;
set local role anon;
select t.ok(t.fehler($q$ select public.sp_stats() $q$) like '%permission denied%', 'ohne Anmeldung: kein Zugriff');
reset role;

-- ---------------------------------------------------------------- QR-Beitritt
select t.ok((select private.sp_meeting_json(t.m(6))->>'join_code') ~ '^[0-9a-f]{12}$', 'laufendes Treffen hat einen Beitrittscode');
select t.ok((private.sp_meeting_json(t.m(1))->'join_code') = 'null'::jsonb, 'beendetes Treffen: Code wird nicht mehr ausgeliefert');
select t.als('Eric'); set local role authenticated;
select t.ok((select public.sp_state()->'open'->0->>'join_code') is not null, 'sp_state liefert den Code an Mitspieler');
reset role;
create temp table code as select join_code c from public.sp_meetings where id = t.m(6);
grant select on code to authenticated;
select t.als('Hugo'); set local role authenticated;
select t.ok(t.fehler($q$ select public.sp_join(t.m(6), 'falsch000000') $q$) like '%invalid_code%', 'falscher Code: abgelehnt');
select t.ok(t.fehler($q$ select public.sp_join(t.m(6), (select c from code)) $q$) = '', 'Hugo scannt den QR-Code (ohne Verbindung zu Eric)');
select t.ok((select count(*) from public.sp_meeting_players where meeting_id = t.m(6) and user_id = t.id('Hugo')) = 1, 'Hugo ist jetzt Mitspieler und sieht das Treffen');
select t.ok(public.sp_join(t.m(6), (select c from code)) = (select id from public.sp_meeting_players where meeting_id = t.m(6) and user_id = t.id('Hugo')), 'zweimal scannen: derselbe Platz');
select t.ok((select count(*) from public.sp_meeting_players where meeting_id = t.m(6)) = 3, 'kein doppelter Eintrag');
select t.ok(t.fehler($q$ select public.sp_join(t.m(1), (select join_code from public.sp_meetings where id = t.m(1))) $q$) <> '', 'beendetes Treffen: Beitritt abgelehnt');
reset role;
update public.sp_meetings set ended_at = now() where id = t.m(6);
select t.als('Ben'); set local role authenticated;
select t.ok(t.fehler($q$ select public.sp_join(t.m(6), (select c from code)) $q$) like '%invalid_code%', 'nach dem Ende hilft auch der richtige Code nicht');
reset role;
set local role anon;
select t.ok(t.fehler($q$ select public.sp_join(t.m(6), 'x') $q$) like '%permission denied%', 'ohne Anmeldung: kein Beitritt');
reset role;

-- ---------------------------------------------------------------- Gast mit Konto verknuepfen
select t.als('Ben'); set local role authenticated;
select t.ok(t.fehler($q$ select public.sp_link_guest(t.p(13), t.id('Ben')) $q$) like '%forbidden%', 'Ben war nicht in M1: darf Kurt nicht zuordnen');
reset role;
select t.als('Eric'); set local role authenticated;
select t.ok(t.fehler($q$ select public.sp_link_guest(t.p(12), t.id('Finn')) $q$) like '%not_guest%', 'Konto statt Gast: abgelehnt');
select t.ok(t.fehler($q$ select public.sp_link_guest(t.p(13), t.id('Hugo')) $q$) like '%not_connected%', 'nicht verbundener Hugo: abgelehnt');
select t.ok(t.fehler($q$ select public.sp_link_guest(t.p(13), t.id('Anna')) $q$) like '%already_in%', 'Anna sitzt schon in M1: abgelehnt');
select t.ok(public.sp_link_guest(t.p(13), t.id('Finn'), true) = 2, 'Kurt ist Finn: beide Treffen (Kurt und "kurt ") zugeordnet');
select t.ok((select count(*) from public.sp_meeting_players where guest_name is not null and meeting_id in (t.m(1), t.m(3))) = 0, 'keine Gaeste mehr in M1 und M3');
select t.ok((t.pers(public.sp_stats(), t.k('Finn'))->>'meetings')::int = 2 and (t.pers(public.sp_stats(), t.k('Finn'))->>'wins')::int = 1, 'Statistik: Finn uebernimmt Kurts 2 Treffen und 1 Sieg');
select t.ok(t.pers(public.sp_stats(), 'g:kurt') is null, 'Statistik: Gast Kurt ist weg');
select t.ok((select count(*) from public.sp_rounds where winner = t.p(13)) = 1, 'Runden bleiben am selben Platz');
reset role;
-- nur dieses eine Treffen (p_all = false)
insert into public.sp_meeting_players (id, meeting_id, guest_name, sort) values (t.p(14), t.m(1), 'Oma', 5), (t.p(24), t.m(2), 'Oma', 5);
select t.als('Eric'); set local role authenticated;
select t.ok(t.fehler($q$ select public.sp_link_guest(t.p(14), t.id('Eric'), false) $q$) like '%already_in%', 'sich selbst zuordnen, obwohl schon dabei: abgelehnt');
reset role;
select t.ok((select guest_name from public.sp_meeting_players where id = t.p(14)) = 'Oma', 'Eric sitzt schon in M1: Oma bleibt Gast');
select t.als('Eric'); set local role authenticated;
select t.ok(public.sp_link_guest(t.p(24), t.id('Dora'), false) = 1, 'Oma in M2 ist Dora (nur dieses Treffen)');
reset role;
select t.ok((select user_id from public.sp_meeting_players where id = t.p(24)) = t.id('Dora') and (select guest_name from public.sp_meeting_players where id = t.p(14)) = 'Oma', 'M1-Oma bleibt Gast, M2-Oma ist Dora');

-- ---------------------------------------------------------------- Stammgast (ab 20 Treffen)
insert into public.sp_meetings (id, created_by, place, started_at, ended_at)
  select t.m(100 + i), t.id('Eric'), 'Stammtisch', '2024-01-01 19:00+01'::timestamptz + i * interval '7 days', '2024-01-01 22:00+01'::timestamptz + i * interval '7 days'
  from generate_series(1, 15) i;
insert into public.sp_meeting_players (meeting_id, user_id, sort)
  select t.m(100 + i), u, 0 from generate_series(1, 15) i, (values (t.id('Eric')), (t.id('Ben'))) v(u);
select t.als('Eric'); set local role authenticated;
select t.ok((select count(*) from jsonb_array_elements(public.sp_stats()->'badges') b where b->>'label' = 'Stammgast' and b->>'key' = t.k('Eric')) = 1, 'Eric: 21 Treffen -> Stammgast');
select t.ok((select count(*) from jsonb_array_elements(public.sp_stats()->'badges') b where b->>'label' = 'Stammgast' and b->>'key' = t.k('Ben')) = 0, 'Ben: 17 Treffen -> noch kein Stammgast');
select t.ok(public.sp_stats()->'years' = '[2026, 2025, 2024]', 'Jahre jetzt 2026, 2025, 2024');
reset role;

\o
\echo 'Alle Statistik-Tests bestanden (zurueckgerollt).'
rollback;
