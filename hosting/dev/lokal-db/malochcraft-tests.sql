-- Tests fuer malochcraft_bearbeiten.sql (Lesen ohne Anmeldung, Rechte, Konflikt beim Speichern, Verlauf, Bearbeiter per Code).
-- Testdaten aus testdaten.sql (Eric, Anna, Ben). Laeuft in einer Transaktion und wird zurueckgerollt. Start:
--   Get-Content hosting\dev\lokal-db\malochcraft-tests.sql -Raw | docker exec -i supabase_db_skeison psql -U postgres -d postgres
\set ON_ERROR_STOP 1
begin;
create schema t;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'FEHLER: %', msg; end if;
  raise notice 'ok  %', msg;
end $$;
create function t.id(n text) returns uuid language sql security definer as $$ select id from public.wl_profiles where name = n $$;
create function t.code(n text) returns text language sql security definer as $$ select code from public.wl_profiles where name = n $$;
create function t.als(n text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', t.id(n), 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', t.id(n)::text, true);
$$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
grant usage on schema t to anon, authenticated;
grant execute on all functions in schema t to anon, authenticated;

delete from public.wl_admins where user_id = t.id('Eric');
insert into public.wl_admins values (t.id('Eric'));
delete from public.mc_bearbeiter where seite = 'malochcraft-4';

-- Ohne Anmeldung: lesen ja, alles andere nein
set local role anon;
select t.ok((public.mc_seite_lesen('malochcraft-4') -> 'inhalt' -> 'termine' -> 'nether' ->> 'datum') is not null, 'anon liest Termine');
select t.ok(jsonb_array_length(public.mc_seite_lesen('malochcraft-4') #> '{inhalt,handbuch}') = 5, 'Handbuch-Startinhalt da');
select t.ok(public.mc_seite_lesen('gibtsnicht') is null, 'unbekannte Seite liefert null');
select t.ok(t.fehler($$select public.mc_seite_speichern('malochcraft-4', '{}'::jsonb)$$) like '%permission denied%', 'anon darf nicht speichern');
select t.ok(t.fehler($$select * from public.mc_seiten$$) like '%permission denied%', 'Tabelle fuer anon gesperrt');
reset role;

-- Angemeldet, aber nicht freigeschaltet
set local role authenticated;
select t.als('Anna');
select t.ok(not (public.mc_meine_rechte('malochcraft-4') ->> 'bearbeiten')::boolean, 'Anna darf anfangs nicht bearbeiten');
select t.ok(t.fehler($$select public.mc_seite_speichern('malochcraft-4', '{"x":1}'::jsonb)$$) = 'keine_rechte', 'Anna kann nicht speichern');
select t.ok(t.fehler($$select public.mc_bearbeiter_setzen('malochcraft-4', t.code('Anna'), true)$$) = 'not_admin', 'Anna kann sich nicht selbst freischalten');
select t.ok(t.fehler($$select * from public.mc_verlauf_liste('malochcraft-4')$$) = 'keine_rechte', 'Anna sieht keinen Verlauf');
select t.ok(t.fehler($$select * from public.mc_seiten$$) like '%permission denied%', 'Tabelle fuer angemeldete gesperrt');

-- Eric (Skeison-Admin) schaltet Anna frei
select t.als('Eric');
select t.ok((public.mc_meine_rechte('malochcraft-4') ->> 'admin')::boolean, 'Eric ist Admin');
select t.ok(public.mc_bearbeiter_setzen('malochcraft-4', lower(t.code('Anna')), true) = 'Anna', 'Freischalten per Code (Kleinschreibung egal)');
select t.ok(public.mc_bearbeiter_setzen('malochcraft-4', t.code('Anna'), true) = 'Anna', 'doppelt freischalten schadet nicht');
select t.ok(t.fehler($$select public.mc_bearbeiter_setzen('malochcraft-4', 'ZZZZZ', true)$$) = 'code_unbekannt', 'unbekannter Code');
select t.ok(public.mc_bearbeiter_setzen('malochcraft-4', 'BEN@skeison.test', true) = 'Ben', 'Freischalten per E-Mail');
select t.ok(public.mc_bearbeiter_setzen('malochcraft-4', 'ben@skeison.test', false) = 'Ben', 'Entfernen per E-Mail');
select t.ok(public.mc_bearbeiter_setzen('malochcraft-4', '#' || t.code('Anna'), true) = 'Anna', 'Code mit # geht auch');
select t.ok((select count(*) from public.mc_bearbeiter_liste('malochcraft-4')) = 1, 'Liste hat Anna');

-- Anna speichert, Konflikt-Schutz, Verlauf
select t.als('Anna');
select t.ok((public.mc_meine_rechte('malochcraft-4') ->> 'bearbeiten')::boolean, 'Anna darf jetzt bearbeiten');
create temp table st as select (public.mc_seite_lesen('malochcraft-4') ->> 'geaendert_am')::timestamptz as stand;
grant select on st to authenticated;
select t.ok(public.mc_seite_speichern('malochcraft-4', jsonb_set(public.mc_seite_lesen('malochcraft-4') -> 'inhalt', '{termine,nether,status}', '"offen"'), (select stand from st)) is not null, 'Anna oeffnet den Nether');
select t.ok(public.mc_seite_lesen('malochcraft-4') #>> '{inhalt,termine,nether,status}' = 'offen', 'Status ist offen');
select t.ok(t.fehler($$select public.mc_seite_speichern('malochcraft-4', '{"a":1}'::jsonb, (select stand from st))$$) = 'veraltet', 'alter Stand wird abgewiesen');
select t.ok(t.fehler($$select public.mc_seite_speichern('malochcraft-4', '[1]'::jsonb)$$) = 'ungueltig', 'nur JSON-Objekte');
select t.ok(t.fehler($$select public.mc_seite_speichern('malochcraft-4', jsonb_build_object('x', repeat('a', 70000)))$$) = 'zu_gross', 'Groessengrenze');
select t.ok((select count(*) from public.mc_verlauf_liste('malochcraft-4')) = 1, 'eine Fassung im Verlauf');
select t.ok(public.mc_verlauf_inhalt((select id from public.mc_verlauf_liste('malochcraft-4') limit 1)) #>> '{termine,nether,status}' = 'geplant', 'Verlauf hat die alte Fassung');
select t.ok(t.fehler($$select * from public.mc_bearbeiter_liste('malochcraft-4')$$) = 'not_admin', 'Bearbeiter sehen die Liste nicht');

-- Ben: kein Zugriff auf den Verlauf, Entfernen wirkt
select t.als('Ben');
select t.ok(t.fehler($$select public.mc_verlauf_inhalt((select max(id) from public.mc_verlauf))$$) like '%permission denied%' or t.fehler($$select public.mc_verlauf_inhalt(1)$$) = 'keine_rechte', 'Ben liest keine Fassung');
select t.als('Eric');
select t.ok(public.mc_bearbeiter_setzen('malochcraft-4', t.code('Anna'), false) = 'Anna', 'Anna entfernt');
select t.als('Anna');
select t.ok(not (public.mc_meine_rechte('malochcraft-4') ->> 'bearbeiten')::boolean, 'Anna darf nicht mehr');
reset role;
rollback;
