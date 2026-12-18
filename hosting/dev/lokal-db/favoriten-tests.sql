-- Tests fuer favoriten.sql (Sterne im Personen-System). Legt eigene Wegwerf-Konten in der Transaktion an und rollt alles zurueck.
-- Spielt favoriten.sql zweimal (mehrfach ausfuehrbar) und am Ende den Rueckweg ein.
-- Start (PowerShell, im Worktree):
--   docker cp supabase\favoriten.sql supabase_db_skeison:/tmp/favoriten.sql
--   docker cp supabase\favoriten_rueckweg.sql supabase_db_skeison:/tmp/favoriten_rueckweg.sql
--   docker cp hosting\dev\lokal-db\favoriten-tests.sql supabase_db_skeison:/tmp/favoriten-tests.sql
--   docker exec supabase_db_skeison psql -U postgres -d postgres -v sql=/tmp/favoriten.sql -v rw=/tmp/favoriten_rueckweg.sql -f /tmp/favoriten-tests.sql
\set ON_ERROR_STOP 1
begin;
\i :sql
\i :sql
create schema t;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'FEHLER: %', msg; end if;
  raise notice 'ok  %', msg;
end $$;
create table t.u (n text primary key, id uuid not null default gen_random_uuid());
-- A, B, C, D und 55 weitere fuer das Limit
insert into t.u (n) select unnest(array['A','B','C','D']) union all select 'x' || g from generate_series(1, 55) g;
insert into auth.users (id, instance_id, aud, role, email)
  select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fav-' || lower(n) || '@skeison.test' from t.u;
insert into public.wl_profiles (id, name, code)
  select id, 'Fav ' || n, upper(substr(md5(id::text), 1, 5)) from t.u
  on conflict (id) do nothing;
create function t.id(n text) returns uuid language sql security definer as $$ select u.id from t.u u where u.n = $1 $$;
create function t.als(n text) returns void language sql security definer as $$
  select set_config('request.jwt.claims', json_build_object('sub', t.id(n), 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', t.id(n)::text, true);
$$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.alle() returns bigint language sql security definer as $$ select count(*) from public.wl_favorites where owner in (select id from t.u) $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
\o /dev/null

-- A-B Freunde, A-C Bekannte, A-D nur angefragt
insert into public.wl_friendships (requester, addressee, status, level) values
  (t.id('A'), t.id('B'), 'accepted', 'friend'), (t.id('C'), t.id('A'), 'accepted', 'known'), (t.id('A'), t.id('D'), 'pending', 'friend');
insert into public.wl_friendships (requester, addressee, status, level)
  select t.id('A'), t.id('x' || g), 'accepted', 'friend' from generate_series(1, 55) g;

set local role authenticated;
select t.als('A');
select public.wl_fav_set(t.id('B'), true);
select public.wl_fav_set(t.id('B'), true);
select public.wl_fav_set(t.id('C'), true);
select t.ok(jsonb_array_length(public.wl_my_favs()) = 2, 'Freund und Bekannter als Favorit, doppelt setzen zaehlt nicht');
select t.ok(t.fehler($$select public.wl_fav_set(t.id('D'), true)$$) = 'no_access', 'offene Anfrage kann kein Favorit sein');
select t.ok(t.fehler($$select public.wl_fav_set(t.id('A'), true)$$) = 'no_access', 'man selbst kann kein Favorit sein');
select t.ok(t.fehler($$insert into public.wl_favorites (owner, other) values (t.id('A'), t.id('D'))$$) like '%permission%', 'direktes Einfuegen verboten');
select t.ok(t.fehler($$update public.wl_favorites set other = t.id('D')$$) like '%permission%', 'direktes Aendern verboten');

select t.als('B');
select t.ok(jsonb_array_length(public.wl_my_favs()) = 0, 'B erfaehrt nichts (eigene Liste leer)');
select t.ok((select count(*) from public.wl_favorites) = 0, 'B sieht die Zeile von A nicht');
delete from public.wl_favorites;
select t.ok(t.alle() = 2, 'B kann die Sterne von A nicht loeschen');
select t.ok(not (public.wl_my_people()::text like '%"fav"%'), 'wl_my_people verraet nichts');

-- Zurueckstufen: Stern bleibt
select t.als('A');
select public.wl_downgrade(t.id('B'));
select t.ok(public.wl_my_favs() ? t.id('B')::text, 'Zurueckstufen laesst den Stern');
select public.wl_fav_set(t.id('C'), false);
select t.ok(jsonb_array_length(public.wl_my_favs()) = 1, 'Stern entfernen');

-- Verbindung beenden (von der anderen Seite): Stern weg, neu befreundet ohne Stern
select t.als('B');
select public.wl_fav_set(t.id('A'), true);
select public.wl_remove_friend(t.id('A'));
select t.ok(t.alle() = 0, 'Verbindung beendet: Sterne beider Seiten weg');

-- Limit 50
select t.als('A');
select public.wl_fav_set(t.id('x' || g), true) from generate_series(1, 50) g;
select t.ok(jsonb_array_length(public.wl_my_favs()) = 50, '50 Favoriten gehen');
select t.ok(t.fehler($$select public.wl_fav_set(t.id('x51'), true)$$) = 'too_many', 'der 51. wird abgelehnt');
select public.wl_fav_set(t.id('x1'), true);
select t.ok(jsonb_array_length(public.wl_my_favs()) = 50, 'vorhandenen erneut setzen bleibt erlaubt');

reset role;
set local role anon;
select t.ok(t.fehler($$select public.wl_my_favs()$$) like '%permission%', 'ohne Anmeldung kein Zugriff');
select t.ok(t.fehler($$select * from public.wl_favorites$$) like '%permission%', 'ohne Anmeldung keine Tabelle');
reset role;

-- Konto weg: Sterne weg
delete from public.wl_profiles where id = t.id('x2');
select t.ok(t.alle() = 49, 'Konto geloescht: Stern faellt weg');

\i :rw
select t.ok(to_regclass('public.wl_favorites') is null and to_regprocedure('public.wl_my_favs()') is null
  and not exists (select 1 from pg_trigger where tgname = 'wl_favorites_weg'), 'Rueckweg raeumt alles weg');
select t.ok(to_regprocedure('public.wl_my_people()') is not null, 'Bestand bleibt');
rollback;
\echo ALLE TESTS OK
