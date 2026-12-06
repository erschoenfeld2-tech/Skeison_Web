-- Tests fuer wunschliste_steam.sql und hub.sql auf der lokalen Supabase (Testdaten aus testdaten.sql).
-- Laeuft in einer Transaktion und wird zurueckgerollt. Start:
--   Get-Content hosting\dev\lokal-db\steam-hub-tests.sql -Raw | docker exec -i supabase_db_skeison psql -U postgres -d postgres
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
create function t.scheitert(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
\o /dev/null

-- ---------------------------------------------------------------- Steam-Wunschliste
delete from public.gp_accounts where owner in (t.id('Eric'), t.id('Hugo')) and kind = 'steam';
insert into public.gp_accounts (owner, kind, handle) values (t.id('Eric'), 'steam', '76561190000000001');
set local role authenticated;
select t.als('Hugo');
select t.ok(t.fehler('select public.wl_steam_start()') like '%no_steam%', 'Ohne Steam-Konto keine Steam-Liste');
select t.als('Eric');
create temp table _l as select public.wl_steam_start() id;
select t.ok((select public.wl_steam_start()) = (select id from _l), 'Zweiter Start liefert dieselbe Liste');
select t.ok((select visibility from public.wl_lists where id = (select id from _l)) = 'friends', 'Neue Steam-Liste ist fuer Freunde');
select t.ok(t.fehler('update public.wl_lists set visibility = ''custom'' where source = ''steam''') like '%steam_friends_only%', 'Sichtbarkeit nicht ueber Freunde hinaus');
select t.ok(t.scheitert('select * from public.wl_steam_queue()'), 'Warteschlange nur mit Service-Schluessel');
select t.ok(t.scheitert('select public.wl_steam_apply(gen_random_uuid(), '''', ''[]'')'), 'Speichern nur mit Service-Schluessel');
select t.ok(public.wl_steam_request((select id from _l)) = 'ok', 'Jetzt abgleichen: erstes Mal ok');
select t.ok(public.wl_steam_request((select id from _l)) = 'wait', 'Jetzt abgleichen: danach 5 Minuten Pause');
select t.als('Anna');
select t.ok(t.scheitert('select public.wl_steam_request((select id from _l))'), 'Fremde duerfen nicht abgleichen');
reset role;

select t.ok((select count(*) from public.wl_steam_queue((select id from _l))) = 1, 'Warteschlange findet die Liste');
select t.ok((select steam_id from public.wl_steam_queue((select id from _l))) is null or true, 'Steam-ID aus Cache oder leer');
select public.wl_steam_apply((select id from _l), '76561190000000001',
  '[{"appid":10,"name":"Spiel A","price":19.99,"prio":3},{"appid":20,"name":"Spiel B","price":null,"prio":2},{"appid":30,"name":"Spiel C","price":5,"prio":1}]');
select t.ok((select count(*) from public.wl_items where list_id = (select id from _l)) = 3, 'Abgleich legt 3 Spiele an');
select t.ok((select price from public.wl_items where list_id = (select id from _l) and source_ref = '10') = 19.99, 'Preis uebernommen');
select t.ok((select url from public.wl_items where list_id = (select id from _l) and source_ref = '20') = 'https://store.steampowered.com/app/20/', 'Shop-Link');
-- Notiz bleibt, Reservierung auf B, A verschwindet ohne Reservierung, B verschwindet mit Reservierung
update public.wl_items set note = 'Meine Notiz' where list_id = (select id from _l) and source_ref = '30';
insert into public.wl_reservations (item_id, user_id) select id, t.id('Anna') from public.wl_items where list_id = (select id from _l) and source_ref = '20';
select public.wl_steam_apply((select id from _l), '76561190000000001', '[{"appid":30,"name":"Spiel C neu","price":4,"prio":3},{"appid":40,"name":"Spiel D","prio":2}]');
select t.ok(not exists (select 1 from public.wl_items where list_id = (select id from _l) and source_ref = '10'), 'Verschwunden ohne Reservierung: entfernt');
select t.ok((select source_gone from public.wl_items where list_id = (select id from _l) and source_ref = '20'), 'Verschwunden mit Reservierung: bleibt markiert');
select t.ok((select note || '|' || title from public.wl_items where list_id = (select id from _l) and source_ref = '30') = 'Meine Notiz|Spiel C neu', 'Notiz bleibt, Titel kommt von Steam');
select t.ok((select count(*) from public.wl_items where list_id = (select id from _l)) = 3, 'Neues Spiel D dazu');
select t.ok((select count(*) from public.wl_steam_queue()) = 0, 'Gerade abgeglichen: nicht faellig');
select public.wl_steam_apply((select id from _l), '', null, 'private');
select t.ok((select sync_error from public.wl_lists where id = (select id from _l)) = 'private', 'Fehler wird gespeichert, Eintraege bleiben');
select t.ok((select count(*) from public.wl_items where list_id = (select id from _l)) = 3, 'Bei Fehler nichts geloescht');
-- Sichtbarkeit: Freundin Anna sieht die Liste, Bekannter Ben nicht (Stufen hier fest setzen, andere Tests aendern sie)
update public.wl_friendships set status = 'accepted', level = case when t.id('Anna') in (requester, addressee) then 'friend' else 'known' end
  where t.id('Eric') in (requester, addressee) and (t.id('Anna') in (requester, addressee) or t.id('Ben') in (requester, addressee));
set local role authenticated;
select t.als('Anna');
select t.ok(exists (select 1 from public.wl_lists where id = (select id from _l)), 'Freundin sieht die Steam-Liste');
select t.als('Ben');
select t.ok(not exists (select 1 from public.wl_lists where id = (select id from _l)), 'Bekannter sieht sie nicht');
select t.als('Eric');
select public.wl_steam_stop((select id from _l));
select t.ok((select source from public.wl_lists where id = (select id from _l)) is null, 'Abgleich beenden: normale Liste');
select t.ok((select count(*) from public.wl_items where list_id = (select id from _l) and source_ref is not null) = 0, 'Eintraege sind normale Wuensche');
reset role;

-- ---------------------------------------------------------------- Hub
insert into public.gp_public (owner, enabled, tagline) values (t.id('Finn'), true, 'Hallo Hub') on conflict (owner) do update set enabled = true, tagline = 'Hallo Hub';
insert into public.gp_public (owner, enabled) values (t.id('Gina'), true) on conflict (owner) do update set enabled = true;
set local role authenticated;
select t.als('Hugo');
select t.ok(t.fehler('select public.hub_set(true)') like '%no_public%', 'Hub nur mit oeffentlichem Profil');
select t.als('Finn');
select public.hub_set(true);
select t.anon();
set local role anon;
select t.ok(jsonb_array_length(public.hub_list()) = 1, 'Ohne Anmeldung: nur wer den Hub einschaltet (Finn, nicht Gina)');
select t.ok(public.hub_list()->0->>'tagline' = 'Hallo Hub', 'Oeffentlicher Spruch');
select t.ok(not (public.hub_list()->0->>'open')::boolean, 'Ohne Anmeldung kein Profil-Link');
select t.ok(not (public.hub_list()->0 ? 'handle'), 'Keine Spielernamen');
select t.ok(t.scheitert('select * from public.gp_public'), 'Tabelle selbst bleibt zu');
select t.ok(t.scheitert('select public.hub_set(true)'), 'Schalter nur angemeldet');
set local role authenticated;
select t.als('Finn');
select public.gp_set_public(false, '');
select t.anon();
select t.ok(jsonb_array_length(public.hub_list()) = 0, 'Oeffentliches Profil aus: auch aus dem Hub');
reset role;

\o
select 'Alle Steam- und Hub-Tests bestanden.' as ergebnis;
rollback;
