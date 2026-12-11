-- Tests fuer rb_rueckblicke.sql auf der lokalen Supabase (Testdaten aus testdaten.sql, Stand mit freunde_bekannte_v2.sql).
-- Eric besitzt die Rueckblicke; Anna ist Freundin, Ben Bekannter, Hugo ohne Verbindung.
-- Laeuft in einer Transaktion und wird am Ende zurueckgerollt: die Testdaten bleiben unveraendert.
\set ON_ERROR_STOP 1
\o /dev/null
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
create function t.scheitert(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
-- Fehlertext eines Aufrufs (oder 'kein Fehler')
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return 'kein Fehler'; exception when others then return sqlerrm; end $$;
create table t.merk (k text primary key, v text);
grant usage on schema t to authenticated, anon, service_role;
grant all on t.merk to authenticated, service_role;

-- Verbindungen fuer den Test festlegen (andere lokale Tests aendern sie; wird mit der Transaktion zurueckgerollt)
delete from public.wl_friendships where (requester, addressee) in ((t.id('Eric'), t.id('Anna')), (t.id('Anna'), t.id('Eric')), (t.id('Eric'), t.id('Ben')), (t.id('Ben'), t.id('Eric')), (t.id('Eric'), t.id('Hugo')), (t.id('Hugo'), t.id('Eric')));
insert into public.wl_friendships (requester, addressee, status, level) values (t.id('Eric'), t.id('Anna'), 'accepted', 'friend'), (t.id('Eric'), t.id('Ben'), 'accepted', 'known');
select t.ok(t.id('Eric') is not null and t.id('Anna') is not null and t.id('Ben') is not null and t.id('Hugo') is not null, 'Testkonten vorhanden');
select t.ok(private.wl_is_friend_level(t.id('Eric'), t.id('Anna')), 'Anna ist Freundin von Eric');
select t.ok(not private.wl_is_friend_level(t.id('Eric'), t.id('Ben')) and private.wl_are_friends(t.id('Eric'), t.id('Ben')), 'Ben ist Bekannter von Eric');
select t.ok(not private.wl_are_friends(t.id('Eric'), t.id('Hugo')), 'Hugo hat keine Verbindung');

-- ---------------------------------------------------------------- Eric legt an
select t.als('Eric'); set local role authenticated;
insert into t.merk values ('discord', public.rb_speichern('{"dienst":"discord","jahr":2025,"minuten":12000,"quelle":"scan","werte":[{"l":"Nachrichten","v":"8.910"}],
  "eintraege":[{"art":"sidekick","rang":1,"name":"Mia"},{"art":"sidekick","rang":2,"name":"Jonas"},{"art":"server","rang":1,"name":"Skeison"}]}'::jsonb)::text);
insert into t.merk values ('spotify', public.rb_speichern('{"dienst":"spotify","jahr":2026,"minuten":48210,
  "eintraege":[{"art":"kuenstler","rang":1,"name":"Linkin Park"},{"art":"genre","rang":1,"name":"Rock"}]}'::jsonb)::text);
select t.ok((select count(*) from public.rb_rueckblick) = 2, 'Eric sieht seine 2 Rueckblicke direkt');
select t.ok((select quelle from public.rb_rueckblick where dienst = 'discord') = 'scan', 'quelle scan gespeichert');
select t.ok((select count(*) from public.rb_eintrag) = 5, 'Listen gespeichert (5 Eintraege)');
-- gleicher Dienst und Jahr ohne id: derselbe Rueckblick, Listen ersetzt, quelle bleibt scan
select t.ok(public.rb_speichern('{"dienst":"discord","jahr":2025,"minuten":12500,"eintraege":[{"art":"sidekick","rang":1,"name":"Mia"},{"art":"server","rang":1,"name":"Skeison"}]}'::jsonb)::text
  = (select v from t.merk where k = 'discord'), 'Upsert: gleicher Dienst/Jahr ergibt dieselbe id');
select t.ok((select minuten from public.rb_rueckblick where dienst = 'discord') = 12500 and (select quelle from public.rb_rueckblick where dienst = 'discord') = 'scan', 'Upsert: Minuten neu, quelle bleibt scan');
select t.ok((select count(*) from public.rb_eintrag e join public.rb_rueckblick r on r.id = e.rueckblick_id where r.dienst = 'discord') = 2, 'Upsert: Listen ersetzt');
-- Bearbeiten auf vorhandenen Dienst/Jahr: exists
select t.ok(t.fehler(format($q$select public.rb_speichern('{"id":"%s","dienst":"discord","jahr":2025,"minuten":1}'::jsonb)$q$, (select v from t.merk where k = 'spotify'))) like '%exists%', 'Bearbeiten auf vorhandenen Dienst/Jahr: exists');
select t.ok(t.scheitert($q$select public.rb_speichern('{"dienst":"myspace","jahr":2025}'::jsonb)$q$), 'unbekannter Dienst abgelehnt');
select t.ok(t.scheitert($q$select public.rb_speichern('{"dienst":"spotify","jahr":1990}'::jsonb)$q$), 'Jahr ausserhalb 2005-2100 abgelehnt');
-- Bilder: eins mit Namen (Discord), eins ohne
insert into public.rb_bild (rueckblick_id, user_id, pfad, reihenfolge, enthaelt_namen)
  select (select v from t.merk where k = 'discord')::uuid, t.id('Eric'), t.id('Eric') || '/' || gen_random_uuid() || '/1-abcd1234.jpg', 1, true;
insert into public.rb_bild (rueckblick_id, user_id, pfad, reihenfolge, enthaelt_namen)
  select (select v from t.merk where k = 'spotify')::uuid, t.id('Eric'), t.id('Eric') || '/' || gen_random_uuid() || '/1-efgh5678.jpg', 1, false;
select t.ok(t.scheitert(format($q$insert into public.rb_bild (rueckblick_id, user_id, pfad) values ('%s', '%s', '%s/%s/1-zzzz9999.jpg')$q$,
  (select v from t.merk where k = 'spotify'), t.id('Eric'), t.id('Anna'), gen_random_uuid())), 'Bildpfad muss im eigenen Ordner liegen');
select t.ok(t.scheitert(format($q$insert into public.rb_bild (rueckblick_id, user_id, pfad) values ('%s', '%s', '%s/x/../1-zzzz9999.jpg')$q$,
  (select v from t.merk where k = 'spotify'), t.id('Eric'), t.id('Eric'))), 'Bildpfad mit .. abgelehnt');
select t.ok((public.rb_view()->>'mine')::boolean and jsonb_array_length(public.rb_view()->'rueckblicke') = 2, 'rb_view: Eric sieht sich selbst');
select t.ok((public.rb_view()->>'sichtbarkeit') = 'privat' and not (public.rb_view()->>'sidekicks')::boolean, 'Standard: privat, Sidekicks aus');
select t.ok((public.rb_view()->'scans'->>'genutzt')::int = 0 and (public.rb_view()->'scans'->>'limit')::int = 10, 'rb_view: Scans 0 von 10');
reset role;

-- Storage-Objekte zu den Bildern (als postgres, wie nach dem Hochladen)
insert into storage.objects (bucket_id, name, owner) select 'rb-bilder', pfad, user_id from public.rb_bild;

-- ---------------------------------------------------------------- privat: niemand sonst
select t.als('Anna'); set local role authenticated;
select t.ok(t.fehler(format('select public.rb_view(%L)', t.id('Eric'))) like '%no_access%', 'privat: Freundin Anna bekommt no_access');
select t.ok((select count(*) from public.rb_rueckblick) = 0 and (select count(*) from public.rb_eintrag) = 0 and (select count(*) from public.rb_bild) = 0, 'privat: Anna liest direkt nichts');
select t.ok((select count(*) from storage.objects where bucket_id = 'rb-bilder') = 0, 'privat: Anna sieht keine Bilder im Bucket');
reset role;

-- ---------------------------------------------------------------- freunde, ohne Sidekicks
select t.als('Eric'); set local role authenticated;
select public.rb_freigabe('freunde', false);
reset role;
select t.als('Anna'); set local role authenticated;
select t.ok(jsonb_array_length(public.rb_view(t.id('Eric'))->'rueckblicke') = 2, 'freunde: Anna sieht beide Rueckblicke');
select t.ok(not (public.rb_view(t.id('Eric'))->>'mine')::boolean and public.rb_view(t.id('Eric'))->'scans' = 'null'::jsonb, 'freunde: Anna sieht keine Scan-Zahlen');
select t.ok(not exists (select 1 from jsonb_array_elements(public.rb_view(t.id('Eric'))->'rueckblicke') r, jsonb_array_elements(r->'eintraege') e where e->>'art' = 'sidekick'), 'freunde ohne Sidekicks: keine Sidekick-Namen');
select t.ok(exists (select 1 from jsonb_array_elements(public.rb_view(t.id('Eric'))->'rueckblicke') r, jsonb_array_elements(r->'eintraege') e where e->>'name' = 'Skeison'), 'freunde: Server-Liste bleibt sichtbar');
select t.ok((select count(*) from jsonb_array_elements(public.rb_view(t.id('Eric'))->'rueckblicke') r, jsonb_array_elements(r->'bilder') b) = 1, 'freunde ohne Sidekicks: nur das Bild ohne Namen');
select t.ok((select count(*) from storage.objects where bucket_id = 'rb-bilder') = 1, 'Storage: Anna darf genau das Bild ohne Namen laden');
select t.ok((select count(*) from public.rb_rueckblick) = 0, 'freunde: direkt liest Anna weiter nichts (nur ueber rb_view)');
-- fremde Zeilen anlegen oder aendern geht nicht
select t.ok(t.scheitert(format($q$insert into public.rb_rueckblick (user_id, dienst, jahr) values ('%s', 'twitch', 2025)$q$, t.id('Eric'))), 'Anna kann fuer Eric nichts anlegen');
select t.ok(t.scheitert(format($q$insert into public.rb_eintrag (rueckblick_id, art, rang, name) values ('%s', 'song', 9, 'x')$q$, (select v from t.merk where k = 'spotify'))), 'Anna kann Erics Listen nicht ergaenzen');
update public.rb_rueckblick set minuten = 1 where id = (select v from t.merk where k = 'spotify')::uuid;
delete from public.rb_rueckblick where id = (select v from t.merk where k = 'spotify')::uuid;
select t.ok(t.fehler(format($q$select public.rb_speichern('{"id":"%s","dienst":"spotify","jahr":2026,"minuten":1}'::jsonb)$q$, (select v from t.merk where k = 'spotify'))) like '%not_found%', 'rb_speichern mit fremder id: not_found');
select t.ok(t.scheitert(format($q$insert into storage.objects (bucket_id, name) values ('rb-bilder', '%s/%s/1-abcd1234.jpg')$q$, t.id('Eric'), gen_random_uuid())), 'Storage: Anna kann nicht in Erics Ordner hochladen');
insert into storage.objects (bucket_id, name, owner) select 'rb-bilder', t.id('Anna') || '/' || gen_random_uuid() || '/1-abcd1234.jpg', t.id('Anna');
select t.ok((select count(*) from storage.objects where bucket_id = 'rb-bilder') = 2, 'Storage: Anna kann in den eigenen Ordner hochladen');
reset role;
select t.ok((select minuten from public.rb_rueckblick where id = (select v from t.merk where k = 'spotify')::uuid) = 48210, 'Erics Rueckblick unveraendert (Update/Delete von Anna wirkungslos)');
select t.ok((select count(*) from storage.objects where bucket_id = 'rb-bilder' and owner = t.id('Eric')) = 2, 'Erics Bilder im Bucket unveraendert');
select t.als('Ben'); set local role authenticated;
select t.ok(t.fehler(format('select public.rb_view(%L)', t.id('Eric'))) like '%no_access%', 'freunde: Bekannter Ben bekommt no_access');
select t.ok((select count(*) from storage.objects where bucket_id = 'rb-bilder' and owner = t.id('Eric')) = 0, 'freunde: Ben sieht keine Bilder');
reset role;

-- ---------------------------------------------------------------- bekannte, mit Sidekicks
select t.als('Eric'); set local role authenticated;
select public.rb_freigabe('bekannte', true);
select t.ok(t.scheitert($q$select public.rb_freigabe('alle', false)$q$), 'rb_freigabe: unbekannte Stufe abgelehnt');
reset role;
select t.als('Ben'); set local role authenticated;
select t.ok(jsonb_array_length(public.rb_view(t.id('Eric'))->'rueckblicke') = 2, 'bekannte: Ben sieht beide Rueckblicke');
select t.ok(exists (select 1 from jsonb_array_elements(public.rb_view(t.id('Eric'))->'rueckblicke') r, jsonb_array_elements(r->'eintraege') e where e->>'name' = 'Mia'), 'mit Sidekicks: Ben sieht Sidekick Mia');
select t.ok((select count(*) from storage.objects where bucket_id = 'rb-bilder' and owner = t.id('Eric')) = 2, 'mit Sidekicks: Ben darf beide Bilder laden');
reset role;
select t.als('Anna'); set local role authenticated;
select t.ok(jsonb_array_length(public.rb_view(t.id('Eric'))->'rueckblicke') = 2, 'bekannte: Freundin Anna sieht weiterhin alles');
reset role;
select t.als('Hugo'); set local role authenticated;
select t.ok(t.fehler(format('select public.rb_view(%L)', t.id('Eric'))) like '%no_access%', 'bekannte: Hugo ohne Verbindung bekommt no_access');
select t.ok((select count(*) from storage.objects where bucket_id = 'rb-bilder' and owner = t.id('Eric')) = 0, 'bekannte: Hugo sieht keine Bilder');
reset role;
set local role anon;
select t.ok(t.scheitert(format('select public.rb_view(%L)', t.id('Eric'))), 'anon: rb_view verboten');
select t.ok(t.scheitert('select count(*) from public.rb_rueckblick'), 'anon: Tabelle verboten');
reset role;

-- ---------------------------------------------------------------- Scan-Limit (nur Service-Role)
select t.als('Eric'); set local role authenticated;
select t.ok(t.scheitert(format('select public.rb_scan_buchen(%L)', t.id('Eric'))), 'authenticated darf keine Scans buchen');
select t.ok(t.scheitert('insert into public.rb_scan (user_id, jahr) values (auth.uid(), 2026)'), 'authenticated darf rb_scan nicht direkt schreiben');
reset role;
set local role service_role;
select public.rb_scan_buchen(t.id('Eric')) from generate_series(1, 9);
insert into t.merk values ('scan10', public.rb_scan_buchen(t.id('Eric'))::text);
select t.ok(t.fehler(format('select public.rb_scan_buchen(%L)', t.id('Eric'))) like '%scan_limit%', '11. Scan im Jahr: scan_limit');
select public.rb_scan_zurueck((select v from t.merk where k = 'scan10')::bigint);
select t.ok(t.fehler(format('select public.rb_scan_buchen(%L)', t.id('Eric'))) = 'kein Fehler', 'nach Rueckgabe ist wieder ein Scan frei');
select t.ok(t.fehler(format('select public.rb_scan_buchen(%L)', t.id('Anna'))) = 'kein Fehler', 'Limit gilt je Person (Anna nicht betroffen)');
reset role;
update public.rb_scan set zeitpunkt = now() - interval '1 hour' where user_id = t.id('Eric');
set local role service_role;
select public.rb_scan_zurueck(max(id)) from public.rb_scan where user_id = t.id('Eric');
reset role;
select t.ok((select count(*) from public.rb_scan where user_id = t.id('Eric')) = 10, 'Rueckgabe nach mehr als 15 Minuten wirkt nicht');
update public.rb_scan set jahr = jahr - 1 where user_id = t.id('Eric');
set local role service_role;
select t.ok(t.fehler(format('select public.rb_scan_buchen(%L)', t.id('Eric'))) = 'kein Fehler', 'neues Kalenderjahr: Limit wieder frei');
reset role;
select t.als('Eric'); set local role authenticated;
select t.ok((public.rb_view()->'scans'->>'genutzt')::int = 1, 'rb_view zaehlt nur Scans des laufenden Jahres');
select t.ok((select count(*) from public.rb_scan) = 11, 'Eric liest seine eigenen Scans');
reset role;
select t.als('Anna'); set local role authenticated;
select t.ok((select count(*) from public.rb_scan) = 1, 'Anna liest nur ihre eigenen Scans');
reset role;

-- ---------------------------------------------------------------- Loeschen
select t.als('Eric'); set local role authenticated;
delete from public.rb_rueckblick where id = (select v from t.merk where k = 'discord')::uuid;
select t.ok((select count(*) from public.rb_rueckblick) = 1 and (select count(*) from public.rb_bild) = 1, 'Loeschen nimmt Listen und Bild-Zeilen mit');
reset role;

\o
select 'rueckblicke-tests: alle bestanden' as ergebnis;
rollback;
