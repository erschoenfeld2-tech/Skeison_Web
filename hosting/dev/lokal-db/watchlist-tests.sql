-- Tests fuer watchlist.sql (Watchlist: gesehene Titel, nur eigener Zugriff). Braucht Testdaten aus testdaten.sql (Anna, Ben).
-- Spielt watchlist.sql (zweimal, mehrfach ausfuehrbar) und den Rueckweg in der Transaktion ein und rollt am Ende alles zurueck.
-- Start (PowerShell, im Worktree):
--   docker cp supabase\watchlist.sql supabase_db_skeison:/tmp/watchlist.sql
--   docker cp supabase\watchlist_rueckweg.sql supabase_db_skeison:/tmp/watchlist_rueckweg.sql
--   docker cp hosting\dev\lokal-db\watchlist-tests.sql supabase_db_skeison:/tmp/watchlist-tests.sql
--   docker exec supabase_db_skeison psql -U postgres -d postgres -v sql=/tmp/watchlist.sql -v rw=/tmp/watchlist_rueckweg.sql -f /tmp/watchlist-tests.sql
\set ON_ERROR_STOP 1
begin;
\i :sql
\i :sql
delete from public.watchlist_gesehen;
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
create function t.alle() returns bigint language sql security definer as $$ select count(*) from public.watchlist_gesehen $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
\o /dev/null

-- Freundschaft Anna-Ben sicherstellen: auch Freunde sehen nichts
insert into public.wl_friendships (requester, addressee, status, level) values (t.id('Anna'), t.id('Ben'), 'accepted', 'friend') on conflict do nothing;

set local role authenticated;
select t.als('Anna');
insert into public.watchlist_gesehen (reihe, eintrag_id) values ('mcu', '@reihe'), ('mcu', 'iron-man'), ('mcu', 'thor'), ('star-wars', 'episode-4');
select t.ok((select count(*) from public.watchlist_gesehen) = 4, 'Anna sieht ihre 4 Zeilen');
select t.ok((select bool_and(user_id = t.id('Anna')) from public.watchlist_gesehen), 'user_id kommt aus auth.uid()');
select t.ok(t.fehler($$insert into public.watchlist_gesehen (reihe, eintrag_id) values ('mcu', 'iron-man')$$) like '%duplicate%', 'doppelt abhaken scheitert am Schluessel');
select t.ok(t.fehler($$insert into public.watchlist_gesehen (user_id, reihe, eintrag_id) values (t.id('Ben'), 'mcu', 'hulk')$$) like '%permission%', 'fremde user_id setzen verboten');
select t.ok(t.fehler($$insert into public.watchlist_gesehen (reihe, eintrag_id) values ('MCU drop', 'x')$$) like '%check%', 'Reihen-Kennung geprueft');
select t.ok(t.fehler($$insert into public.watchlist_gesehen (reihe, eintrag_id) values ('mcu', '<script>')$$) like '%check%', 'Eintrag-Kennung geprueft');
update public.watchlist_gesehen set gesehen_am = '2025-01-01' where eintrag_id = 'thor';
select t.ok((select gesehen_am::date from public.watchlist_gesehen where eintrag_id = 'thor') = '2025-01-01', 'Datum aendern geht');
select t.ok(t.fehler($$update public.watchlist_gesehen set reihe = 'x-men' where eintrag_id = 'thor'$$) like '%permission%', 'Reihe umschreiben verboten');

select t.als('Ben');
select t.ok((select count(*) from public.watchlist_gesehen) = 0, 'Ben (Freund) sieht nichts von Anna');
update public.watchlist_gesehen set gesehen_am = now();
delete from public.watchlist_gesehen;
select t.ok(t.alle() = 4, 'Ben kann Annas Zeilen weder aendern noch loeschen');
insert into public.watchlist_gesehen (reihe, eintrag_id) values ('mcu', 'iron-man');
select t.ok((select count(*) from public.watchlist_gesehen) = 1, 'Ben hat eigene Zeile (gleicher Eintrag wie Anna geht)');

select t.als('Anna');
delete from public.watchlist_gesehen where reihe = 'mcu';
select t.ok((select count(*) from public.watchlist_gesehen) = 1 and t.alle() = 2, 'Anna setzt MCU zurueck, Bens Zeile bleibt');

reset role;
set local role anon;
select t.ok(t.fehler('select * from public.watchlist_gesehen') like '%permission%', 'anon darf nicht lesen');
select t.ok(t.fehler($$insert into public.watchlist_gesehen (reihe, eintrag_id) values ('mcu', 'thor')$$) like '%permission%', 'anon darf nicht schreiben');
reset role;

-- Konto loeschen nimmt die Zeilen mit
delete from auth.users where id = t.id('Ben');
select t.ok(t.alle() = 1, 'Konto loeschen loescht die Watchlist-Zeilen');

-- Rueckweg
\i :rw
select t.ok(to_regclass('public.watchlist_gesehen') is null, 'Rueckweg entfernt die Tabelle');
\i :sql
select t.ok(to_regclass('public.watchlist_gesehen') is not null, 'erneut einspielbar nach Rueckweg');
rollback;
\echo 'watchlist-tests: alle ok'
