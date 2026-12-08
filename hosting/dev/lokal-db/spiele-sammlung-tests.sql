-- Tests fuer spiele_sammlung.sql (Kartensammlung) auf der lokalen Supabase. Laeuft in einer Transaktion und wird
-- zurueckgerollt. Start:
--   Get-Content hosting\dev\lokal-db\spiele-sammlung-tests.sql -Raw | docker exec -i supabase_db_skeison psql -U postgres -d postgres
-- Verbindungen von Eric (lokale Testdaten): Freunde Cara, Dora; Bekannte Anna, Ben, Finn; offen Emil; keine Hugo.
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
create function t.k(n int) returns uuid language sql as $$ select ('cccccccc-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.foto(wer text, n int) returns text language sql as $$ select t.id(wer)::text || '/' || t.k(n)::text || '.jpg' $$;
-- Sammlung als jsonb aus Sicht der aktuellen Person
create function t.vit(s jsonb, cat text) returns jsonb language sql as $$ select v from jsonb_array_elements(s->'showcases') v where v->>'category' = cat $$;
create function t.karten(s jsonb, cat text) returns int language sql as $$ select count(*)::int from jsonb_array_elements(s->'cards') c where c->>'category' = cat $$;
grant usage on schema t to authenticated, anon, service_role;
grant execute on all functions in schema t to authenticated, service_role;
-- Vorhandene Sammlungen (z. B. aus dem Browser-Test) nur in dieser Transaktion beiseite
delete from public.sc_cards; delete from public.sc_energy; delete from public.sc_showcases; delete from public.sc_reports; delete from public.sc_prices;

-- ---------------------------------------------------------------- Karten anlegen (Eric)
select t.als('Eric'); set local role authenticated;
select t.ok(t.fehler($q$ insert into public.sc_cards (id, category, source, ref, name, set_id, set_name, number, rarity, image_url, photo_path, variant, scanned, scan_score, scanned_at)
  values (t.k(1), 'pokemon', 'tcgdex', 'swsh3-136', 'Wiesenior', 'swsh3', 'Flammende Finsternis', '136', 'Ungewöhnlich', 'https://assets.tcgdex.net/de/swsh/swsh3/136',
  t.foto('Eric', 1), 'reverse', true, 0.91, now()) returning id $q$) = '', 'gescannte Pokemon-Karte mit Foto anlegen (mit RETURNING)');
select t.ok(t.fehler($q$ insert into public.sc_cards (id, category, source, ref, name, number, favorite) values (t.k(2), 'pokemon', 'tcgdex', 'base1-4', 'Glurak', '4', true) $q$) = '', 'Pokemon-Karte von Hand ausgesucht (ohne Scan), Lieblingskarte');
select t.ok(t.fehler($q$ insert into public.sc_cards (id, category, source, ref, name, set_id, number, image_url, artist) values (t.k(3), 'magic', 'scryfall', '0000aaaa', 'Llanowar Elves', 'dom', '168', 'https://cards.scryfall.io/normal/front/a/b/ab.jpg', 'Chris Rahn') $q$) = '', 'Magic-Karte (Scryfall)');
select t.ok(t.fehler($q$ insert into public.sc_cards (id, category, source, ref, name, number, image_url) values (t.k(4), 'yugioh', 'ygoprodeck', '89631146', 'Blue-Eyes White Dragon', 'LOB-DE001', 'sc-ref:ygo/89631146.jpg') $q$) = '', 'Yu-Gi-Oh!-Karte mit selbst gespeichertem Referenzbild (sc-ref:)');
select t.ok(t.fehler($q$ insert into public.sc_cards (id, category, source, name, photo_path, manual_price) values (t.k(5), 'other', 'manual', 'Uno Flip Sonderkarte', t.foto('Eric', 5), 2.50) $q$) = '', 'Uno/Sonstige: Foto und Name von Hand, eigener Preis');
select t.ok((select owner from public.sc_cards where id = t.k(5)) = t.id('Eric'), 'Besitzer ist automatisch Eric');
-- Regeln fuer "Gescannt" und Quellen
select t.ok(t.fehler($q$ insert into public.sc_cards (category, source, name, photo_path, scanned, scan_score, scanned_at, number) values ('pokemon', 'manual', 'Fake', t.foto('Eric', 9), true, 0.95, now(), '1') $q$) like '%check%', 'von Hand + Gescannt: abgelehnt');
select t.ok(t.fehler($q$ insert into public.sc_cards (category, source, ref, name, number, photo_path, scanned, scan_score, scanned_at) values ('pokemon', 'tcgdex', 'x-1', 'X', '1', t.foto('Eric', 9), true, 0.7, now()) $q$) like '%check%', 'Gescannt mit Bildvergleich 0,7: abgelehnt');
select t.ok(t.fehler($q$ insert into public.sc_cards (category, source, ref, name, number, scanned, scan_score, scanned_at) values ('pokemon', 'tcgdex', 'x-1', 'X', '1', true, 0.95, now()) $q$) like '%check%', 'Gescannt ohne eigenes Foto: abgelehnt');
select t.ok(t.fehler($q$ insert into public.sc_cards (category, source, ref, name) values ('pokemon', 'manual', 'x-1', 'X') $q$) like '%check%', 'von Hand mit Quell-ID: abgelehnt');
select t.ok(t.fehler($q$ insert into public.sc_cards (category, source, ref, name) values ('other', 'tcgdex', 'x-1', 'X') $q$) like '%check%', 'Uno/Sonstige aus einer Kartendatenbank: abgelehnt');
select t.ok(t.fehler($q$ insert into public.sc_cards (category, source, ref, name, image_url) values ('yugioh', 'ygoprodeck', '1', 'X', 'https://images.ygoprodeck.com/images/cards/1.jpg') $q$) like '%check%', 'Bild von fremdem Host (Hotlink YGOPRODeck): abgelehnt');
select t.ok(t.fehler($q$ insert into public.sc_cards (category, source, name, photo_path) values ('other', 'manual', 'X', t.foto('Anna', 9)) $q$) like '%check%', 'Foto aus Annas Ordner: abgelehnt');
select t.ok(t.fehler($q$ insert into public.sc_cards (owner, category, source, name) values (t.id('Anna'), 'other', 'manual', 'X') $q$) <> '', 'Karte fuer Anna anlegen: abgelehnt');
-- Scan gilt nicht mehr, wenn die Karte umgestellt wird
update public.sc_cards set ref = 'swsh3-137', number = '137' where id = t.k(1);
select t.ok((select not scanned and scan_score is null from public.sc_cards where id = t.k(1)), 'gescannte Karte auf andere Nummer umgestellt: Abzeichen weg');
update public.sc_cards set ref = 'swsh3-136', number = '136', scanned = true, scan_score = 0.91, scanned_at = now() + interval '1 second' where id = t.k(1);
select t.ok((select scanned from public.sc_cards where id = t.k(1)), 'neuer Scan: Abzeichen wieder da');
update public.sc_cards set qty = 3 where id = t.k(2);
select t.ok((select qty from public.sc_cards where id = t.k(2)) = 3, 'Anzahl aendern');

-- ---------------------------------------------------------------- Energie-Zaehler
select t.ok(public.sc_energy_add('fire', 'normal', 3) = 3, 'Energie Feuer normal +3');
select t.ok(public.sc_energy_add('fire', 'normal', 2) = 5, 'Energie Feuer normal +2 = 5');
select t.ok(public.sc_energy_add('fire', 'normal', -9) = 0, 'Energie nie unter 0');
select t.ok(public.sc_energy_add('water', 'special', 1) = 1, 'Spezial-Energie Wasser +1');
select t.ok(public.sc_energy_add('psychic', 'reverse', 2) = 2, 'Psycho Holo/Reverse +2');
select t.ok(t.fehler($q$ select public.sc_energy_add('pikachu', 'normal', 1) $q$) like '%check%', 'unbekannter Energietyp: abgelehnt');
select t.ok(t.fehler($q$ select public.sc_energy_add('fire', 'gold', 1) $q$) like '%check%', 'unbekannte Seltenheit: abgelehnt');

-- ---------------------------------------------------------------- Richtwerte (spiele_preise.sql): nur der Server schreibt
select t.ok(t.fehler($q$ insert into public.sc_prices (source, ref, variant, eur) values ('tcgdex', 'swsh3-136', 'reverse', 999) $q$) like '%permission%', 'Nutzer darf keinen Richtwert eintragen');
reset role;
insert into public.sc_prices (source, ref, variant, eur, fetched_on) values ('tcgdex', 'base1-4', 'normal', 300, current_date - 40);
select t.als('Eric'); set local role authenticated;
select t.ok(t.fehler($q$ update public.sc_prices set eur = 1 where ref = 'base1-4' $q$) like '%permission%', 'Nutzer darf keinen Richtwert aendern');
select t.ok(t.fehler($q$ delete from public.sc_prices where ref = 'base1-4' $q$) like '%permission%', 'Nutzer darf keinen Richtwert loeschen');
select t.ok(t.fehler($q$ select public.sc_price_store('[{"source": "tcgdex", "ref": "swsh3-136", "variant": "reverse", "eur": 999}]') $q$) like '%permission%', 'Nutzer darf sc_price_store nicht aufrufen');
select t.ok(t.fehler($q$ select * from public.sc_price_queue(10) $q$) like '%permission%', 'Nutzer darf sc_price_queue nicht aufrufen');
select t.ok((select eur from public.sc_prices where ref = 'base1-4') = 300, 'Richtwert unveraendert');
-- eigener Preis: nur in der eigenen Sammlung, der gemeinsame Richtwert bleibt
update public.sc_cards set manual_price = 250 where id = t.k(2);
select t.ok((select manual_price from public.sc_cards where id = t.k(2)) = 250 and (select eur from public.sc_prices where ref = 'base1-4') = 300, 'eigener Preis fuer eine Pokemon-Karte, Richtwert bleibt 300');
update public.sc_cards set manual_price = null where id = t.k(2);
reset role;
set local role service_role;
-- Warteschlange: ohne Richtwert zuerst, dann aelter als ein Monat; frische Werte nicht
select t.ok((select count(*) from public.sc_price_queue(50)) = 4, 'Warteschlange: Wiesenior, Llanowar, Blue-Eyes (ohne Wert) und Glurak (40 Tage alt): ' || (select string_agg(ref, ',') from public.sc_price_queue(50)));
select t.ok(exists (select 1 from public.sc_price_queue(50) where ref = 'base1-4'), 'Richtwert aelter als ein Monat steht in der Warteschlange');
select t.ok(not exists (select 1 from public.sc_price_queue(50) where source = 'manual'), 'Uno/Sonstige (manual) nie in der Warteschlange');
select t.ok((select count(*) from public.sc_price_queue(50, t.id('Cara'))) = 0, 'Warteschlange nur fuer Caras Karten: leer');
select t.ok(public.sc_price_store('[{"source": "tcgdex", "ref": "swsh3-136", "variant": "reverse", "eur": 0.354}, {"source": "tcgdex", "ref": "base1-4", "variant": "normal", "eur": 310}, {"source": "ygoprodeck", "ref": "89631146", "variant": "normal", "eur": null}, {"source": "tcgdex", "ref": "x", "variant": "normal", "eur": -5}]') = 3, 'Server legt 3 Werte ab (negativer verworfen)');
select t.ok((select eur from public.sc_prices where ref = 'swsh3-136') = 0.35 and (select fetched_on from public.sc_prices where ref = 'base1-4') = current_date, 'gerundet, Stand heute');
select t.ok(not exists (select 1 from public.sc_price_queue(50) where ref in ('swsh3-136', 'base1-4', '89631146')), 'abgelegte Werte (auch "kein Preis") sind fuer einen Monat aus der Warteschlange');
reset role;
select t.ok((select count(*) from cron.job where jobname = 'sc-prices-monthly' and schedule = '*/10 2-3 1-3 * *') = 1, 'Monatslauf eingeplant (1. bis 3., nachts)');
select t.als('Eric'); set local role authenticated;
select t.ok(((public.sc_collection()->'cards') @> '[{"name": "Wiesenior", "price": 0.35}]'), 'Sammlung zeigt den Richtpreis an der Karte');
-- eigene Sammlung
select t.ok((public.sc_collection()->>'mine')::boolean and t.karten(public.sc_collection(), 'pokemon') = 2, 'eigene Sammlung: 2 Pokemon-Karten');
select t.ok(t.vit(public.sc_collection(), 'magic')->>'visibility' = 'friends', 'Standard-Sichtbarkeit: Freunde');
select t.ok(jsonb_array_length(public.sc_collection()->'energy') = 2, 'Energie: 2 Zaehler ueber 0 (Feuer ist 0)');
reset role;

-- ---------------------------------------------------------------- Sichtbarkeit
select t.als('Cara'); set local role authenticated;
select t.ok((select count(*) from public.sc_cards where owner = t.id('Eric')) = 5, 'Freundin Cara sieht alle 5 Karten (Standard Freunde)');
select t.ok((t.vit(public.sc_collection(t.id('Eric')), 'pokemon')->>'visible')::boolean and t.karten(public.sc_collection(t.id('Eric')), 'pokemon') = 2, 'Cara: Erics Pokemon-Vitrine');
select t.ok(jsonb_array_length(public.sc_collection(t.id('Eric'))->'energy') = 2, 'Cara sieht die Energie-Zaehler');
select t.ok(t.fehler($q$ update public.sc_cards set name = 'X' where id = t.k(3) $q$) = '' and (select name from public.sc_cards where id = t.k(3)) = 'Llanowar Elves', 'Cara kann Erics Karte nicht aendern');
reset role;
select t.als('Anna'); set local role authenticated;
select t.ok((select count(*) from public.sc_cards where owner = t.id('Eric')) = 0, 'Bekannte Anna sieht nichts (Standard Freunde)');
select t.ok(not (t.vit(public.sc_collection(t.id('Eric')), 'pokemon')->>'visible')::boolean and jsonb_array_length(public.sc_collection(t.id('Eric'))->'cards') = 0, 'Anna: Vitrinen gesperrt, keine Karten');
reset role;
select t.als('Hugo'); set local role authenticated;
select t.ok((select count(*) from public.sc_cards where owner = t.id('Eric')) = 0, 'Hugo (keine Verbindung) sieht nichts');
select t.ok(t.fehler($q$ select public.sc_collection(t.id('Eric')) $q$) like '%forbidden%', 'Hugo: Sammlung von Eric abgelehnt');
reset role;
select t.als('Emil'); set local role authenticated;
select t.ok(t.fehler($q$ select public.sc_collection(t.id('Eric')) $q$) like '%forbidden%', 'Emil (nur offene Anfrage): abgelehnt');
reset role;
-- Eric stellt um: Pokemon fuer Freunde und Bekannte, Magic nur ich
select t.als('Eric'); set local role authenticated;
insert into public.sc_showcases (category, visibility) values ('pokemon', 'circle'), ('magic', 'me');
select t.ok(t.vit(public.sc_collection(), 'pokemon')->>'visibility' = 'circle', 'Pokemon-Vitrine: Freunde und Bekannte');
reset role;
select t.als('Anna'); set local role authenticated;
select t.ok(t.karten(public.sc_collection(t.id('Eric')), 'pokemon') = 2 and t.karten(public.sc_collection(t.id('Eric')), 'magic') = 0, 'Anna sieht jetzt die Pokemon-, aber nicht die Magic-Vitrine');
select t.ok(jsonb_array_length(public.sc_collection(t.id('Eric'))->'energy') = 2, 'Anna sieht die Energie (gehoert zur Pokemon-Vitrine)');
reset role;
select t.als('Cara'); set local role authenticated;
select t.ok(t.karten(public.sc_collection(t.id('Eric')), 'magic') = 0 and (select count(*) from public.sc_cards where id = t.k(3)) = 0, 'Magic "nur ich": auch Freundin Cara sieht sie nicht');
reset role;

-- ---------------------------------------------------------------- Fotos im privaten Bucket
select t.als('Eric'); set local role authenticated;
select t.ok(t.fehler($q$ insert into storage.objects (bucket_id, name, owner_id) values ('sc-photos', t.foto('Eric', 1), t.id('Eric')::text) $q$) = '', 'Foto in den eigenen Ordner laden');
insert into storage.objects (bucket_id, name, owner_id) values ('sc-photos', t.foto('Eric', 5), t.id('Eric')::text), ('sc-photos', t.foto('Eric', 7), t.id('Eric')::text);
select t.ok(t.fehler($q$ insert into storage.objects (bucket_id, name, owner_id) values ('sc-photos', t.foto('Anna', 1), t.id('Eric')::text) $q$) <> '', 'Foto in Annas Ordner: abgelehnt');
select t.ok(t.fehler($q$ insert into storage.objects (bucket_id, name, owner_id) values ('sc-ref', 'ygo/1.jpg', t.id('Eric')::text) $q$) <> '', 'Referenzbild selbst ablegen (nur Edge Function): abgelehnt');
reset role;
select t.ok((select public from storage.buckets where id = 'sc-photos') = false, 'Bucket sc-photos ist privat');
select t.als('Cara'); set local role authenticated;
select t.ok((select count(*) from storage.objects where bucket_id = 'sc-photos' and name = t.foto('Eric', 1)) = 1, 'Cara darf das Foto einer sichtbaren Karte laden (Pokemon: Freunde und Bekannte)');
select t.ok((select count(*) from storage.objects where bucket_id = 'sc-photos' and name = t.foto('Eric', 7)) = 0, 'Foto ohne Karte: Cara nicht');
reset role;
select t.als('Hugo'); set local role authenticated;
select t.ok((select count(*) from storage.objects where bucket_id = 'sc-photos') = 0, 'Hugo sieht keine Fotos');
reset role;
-- Uno/Sonstige auf "nur ich": Foto verschwindet auch fuer Cara
select t.als('Eric'); set local role authenticated;
insert into public.sc_showcases (category, visibility) values ('other', 'me');
reset role;
select t.als('Cara'); set local role authenticated;
select t.ok((select count(*) from storage.objects where bucket_id = 'sc-photos' and name = t.foto('Eric', 5)) = 0, 'Vitrine "nur ich": Cara darf das Foto nicht mehr laden');
reset role;

-- ---------------------------------------------------------------- Melden
select t.als('Anna'); set local role authenticated;
select t.ok(t.fehler($q$ select public.sc_report(t.k(1), 'Foto zeigt etwas anderes') $q$) = '', 'Anna meldet eine sichtbare Karte');
select t.ok(t.fehler($q$ select public.sc_report(t.k(3), 'geheim') $q$) like '%not_found%', 'unsichtbare Karte melden: abgelehnt');
select t.ok(t.fehler($q$ select public.sc_report(t.k(1), 'x') $q$) like '%check%', 'Meldung ohne Grund: abgelehnt');
select t.ok((select count(*) from public.sc_reports) = 1, 'Anna sieht ihre Meldung');
select t.ok(t.fehler($q$ insert into public.sc_reports (card_name, card_owner, reason) values ('x', t.id('Eric'), 'direkt') $q$) <> '', 'Meldung direkt in die Tabelle: abgelehnt');
reset role;
select t.als('Eric'); set local role authenticated;
select t.ok(t.fehler($q$ select public.sc_report(t.k(1), 'eigene') $q$) like '%own_card%', 'eigene Karte melden: abgelehnt');
select t.ok((select count(*) from public.sc_reports) = 0, 'Eric sieht Meldungen gegen sich nicht');
delete from public.sc_cards where id = t.k(1);
reset role;
select t.ok((select card_id is null and card_name = 'Wiesenior' from public.sc_reports), 'Karte geloescht: Meldung bleibt mit Name');
set local role anon;
select t.ok(t.fehler($q$ select public.sc_collection() $q$) like '%permission denied%', 'ohne Anmeldung: kein Zugriff');
select t.ok(t.fehler($q$ select count(*) from public.sc_cards $q$) like '%permission denied%', 'ohne Anmeldung: Tabelle gesperrt');
reset role;

-- spiele_advisor.sql: jeder Fremdschluessel von Games, Sammlung und Gruppen-Kalender hat einen Index (Konto loeschen bleibt schnell)
select t.ok(not exists (select 1 from pg_constraint c where c.contype = 'f' and c.conrelid::regclass::text ~ '^(sp_|sc_|grp_)'
  and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and (i.indkey::int2[])[0] = c.conkey[1])),
  'alle Fremdschluessel von sp_/sc_/grp_ haben einen Index');

\o
\echo 'Alle Sammlungs-Tests bestanden (zurueckgerollt).'
rollback;
