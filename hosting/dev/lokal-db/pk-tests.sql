-- Tests fuer Skons (1_pk_grundlage.sql .. 4_pk_nach_livegang.sql) gegen die lokale Supabase. Braucht Testdaten (Anna, Ben, Cara, Eric, Hugo).
-- Spielt alle vier Dateien (zweimal, mehrfach ausfuehrbar) in einer Transaktion ein, prueft, spielt die Rueckwege ein und rollt ALLES zurueck.
-- Start (Git Bash, im Worktree; MSYS_NO_PATHCONV=1 verhindert die Pfad-Umschreibung):
--   (die Dateien ohne ihr eigenes begin/commit nach /tmp/t_*.sql, damit alles in EINER Transaktion bleibt)
--   for f in 1_pk_grundlage 2_pk_katalog 3_pk_upload 4_pk_nach_livegang; do for g in $f ${f}_rueckweg; do sed -E '/^(begin|commit);\s*$/d' supabase/$g.sql | docker exec -i supabase_db_skeison sh -c "cat > /tmp/t_$g.sql"; done; done
--   docker cp hosting/dev/lokal-db/pk-tests.sql supabase_db_skeison:/tmp/pk-tests.sql
--   MSYS_NO_PATHCONV=1 docker exec supabase_db_skeison psql -U postgres -d postgres -f /tmp/pk-tests.sql
\set ON_ERROR_STOP 1
begin;
\o /dev/null
\i /tmp/t_1_pk_grundlage.sql
\i /tmp/t_2_pk_katalog.sql
\i /tmp/t_3_pk_upload.sql
\i /tmp/t_1_pk_grundlage.sql
\i /tmp/t_2_pk_katalog.sql
\i /tmp/t_3_pk_upload.sql
\o
create schema t;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'FEHLER: %', msg; end if;
  raise notice 'ok  %', msg;
end $$;
-- ueber die E-Mail, damit Umbenennen im Test nichts aendert
create function t.id(n text) returns uuid language sql security definer as $$ select id from auth.users where email = lower(n) || '@skeison.test' $$;
create function t.als(n text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', t.id(n), 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', t.id(n)::text, true);
$$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.admin_von(n text) returns uuid language sql security definer as $$ select admin_id from public.pk_ledger where grund = 'admin' and user_id = t.id(n) limit 1 $$;
create function t.stand(n text) returns int language sql security definer as $$ select stand from public.pk_wallet where user_id = t.id(n) $$;
-- Ziehungen ohne Tempo-Grenze: alte Buchungen eine Minute zurueckdatieren geht nicht (append-only), also Zeitfenster per Hand leeren
create function t.tempo_frei(n text) returns void language sql security definer as $$
  alter table public.pk_ledger disable trigger pk_ledger_schutz;
  update public.pk_ledger set created_at = created_at - interval '2 minutes' where user_id = t.id(n);
  alter table public.pk_ledger enable trigger pk_ledger_schutz;
$$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;

-- Sauberer Start fuer die Testkonten
alter table public.pk_ledger disable trigger pk_ledger_schutz;
delete from public.pk_ledger; delete from public.pk_pulls; delete from public.pk_equipped; delete from public.pk_inventory;
delete from public.pk_wallet; delete from public.pk_name_freigaben; delete from public.pk_upload_freigaben;
alter table public.pk_ledger enable trigger pk_ledger_schutz;
insert into public.wl_admins (user_id) values (t.id('Eric')) on conflict do nothing;
update auth.users set created_at = now() - interval '10 days' where id in (t.id('Anna'), t.id('Ben'), t.id('Cara'), t.id('Eric'));
update auth.users set created_at = now() - interval '1 day' where id = t.id('Hugo');
-- Anna und Gina befreundet, Anna und Dora nicht
delete from public.wl_friendships where (requester, addressee) in ((t.id('Anna'), t.id('Dora')), (t.id('Dora'), t.id('Anna')), (t.id('Anna'), t.id('Gina')), (t.id('Gina'), t.id('Anna')));
insert into public.wl_friendships (requester, addressee, status, level) values (t.id('Gina'), t.id('Anna'), 'accepted', 'friend');
\o /dev/null

-- ------------------------------------------------------------------ Grundlagen
select t.ok((select sum(promille) from public.pk_chancen) = 1000, 'Chancen ergeben 1000 Promille');
select t.ok((select promille from public.pk_chancen where ergebnis = 'niete') = 100 and (select promille from public.pk_chancen where ergebnis = 'legendaer') = 20, 'Niete 10 %, Legendaer 2 %');
select t.ok(private.pk_ostern(2027) = '2027-03-28' and private.pk_ostern(2026) = '2026-04-05' and private.pk_ostern(2030) = '2030-04-21', 'Ostersonntag berechnet');
select t.ok(not exists (select 1 from public.pk_items where quelle = 'shop' and preis < 25), 'nichts im Shop unter 25');
select t.ok((select count(*) from public.pk_items where quelle = 'kapsel' and stufe = 'legendaer' and event is null) = 4, '4 legendaere Seiten-Designs');
select t.ok((select bool_and(not aktiv) from public.pk_items where event = 'cobblemon'), 'Cobblemon-Event vorbereitet, inaktiv');
select t.ok((select min(v) >= 0 and max(v) <= 999 from (select private.pk_zufall(1000) v from generate_series(1, 5000)) x), 'Zufall im Bereich 0..999');
select t.ok((select abs(avg(v) - 499.5) < 25 from (select private.pk_zufall(1000) v from generate_series(1, 5000)) x), 'Zufall gleichverteilt (Mittel)');
select t.ok((select count(distinct v) = 11 from (select private.pk_zufall(11) v from generate_series(1, 2000)) x), 'Zurueck-Betrag: alle 11 Stufen 50..150 kommen vor');

-- ------------------------------------------------------------------ Rechte: nur lesen, nur Eigenes
set local role authenticated;
select t.als('Anna');
select t.ok((select (public.pk_status())->>'stand') = '0', 'Status legt Wallet an (0 Skons)');
select t.ok(t.fehler($$insert into public.pk_wallet (user_id, stand) values (auth.uid(), 99999)$$) like '%permission%', 'Wallet nicht beschreibbar');
select t.ok(t.fehler($$update public.pk_wallet set stand = 99999$$) like '%permission%', 'Stand nicht aenderbar');
select t.ok(t.fehler($$insert into public.pk_ledger (user_id, betrag, grund) values (auth.uid(), 500, 'admin')$$) like '%permission%', 'Ledger nicht beschreibbar');
select t.ok(t.fehler($$insert into public.pk_inventory (user_id, item_id, herkunft) values (auth.uid(), 'k-design-wald', 'kapsel')$$) like '%permission%', 'Inventar nicht beschreibbar');
select t.ok(t.fehler($$insert into public.pk_equipped (user_id, slot, item_id) values (auth.uid(), 'design', 'k-design-wald')$$) like '%permission%', 'Anlegen nur ueber Funktion');
select t.ok(t.fehler($$update public.pk_items set preis = 25$$) like '%permission%', 'Katalog nicht aenderbar');
select t.ok(t.fehler($$update public.pk_chancen set promille = 1000 where ergebnis = 'legendaer'$$) like '%permission%', 'Chancen nicht aenderbar');
select t.ok(t.fehler($$select private.pk_abholen_am(auth.uid(), '2026-01-01')$$) like '%permission%', 'interne Abhol-Funktion gesperrt');
select t.ok(t.fehler($$select count(*) from public.pk_geburtstag_stand$$) like '%permission%', 'Geburtstag-Stand nicht lesbar');

-- ------------------------------------------------------------------ Daily
select t.ok((select (public.pk_abholen())->>'status') = 'neu', 'Anna holt heute ab');
select t.ok(t.stand('Anna') in (10, 50, 60, 100), 'erster Tag: 10 (oder Special)');
select t.ok((select (public.pk_abholen())->>'status') = 'schon', 'zweites Abholen am selben Tag: nichts');
select t.ok((select count(*) from public.pk_ledger where grund in ('daily', 'special')) = 1, 'genau eine Tagesbuchung');
select t.ok((select (public.pk_status())->>'abgeholt') = 'true', 'Status: heute abgeholt');
reset role;

-- Serie ueber feste Tage (Ben, Januar 2027 ohne Specials ausser 1.1.)
select private.pk_abholen_am(t.id('Ben'), d::date) from generate_series('2027-01-02'::date, '2027-01-08', '1 day') d;
select t.ok((select serie from public.pk_wallet where user_id = t.id('Ben')) = 7, 'Ben: 7 Tage Serie');
-- 10+11+12+13+14+15+16 = 91, + Woche 30
select t.ok(t.stand('Ben') = 121, 'Tageswert 10 +1 je Tag, Wochenbonus +30 (121)');
select private.pk_abholen_am(t.id('Ben'), d::date) from generate_series('2027-01-09'::date, '2027-01-14', '1 day') d;
select t.ok((select betrag from public.pk_ledger where user_id = t.id('Ben') and tag = '2027-01-14' and grund = 'daily') = 20, 'Tageswert gedeckelt bei 20');
-- Ein Tag Pause: Serienschutz
select private.pk_abholen_am(t.id('Ben'), '2027-01-16');
select t.ok((select serie from public.pk_wallet where user_id = t.id('Ben')) = 14, 'Serienschutz faengt einen verpassten Tag ab');
select t.ok((select schutz_monat from public.pk_wallet where user_id = t.id('Ben')) = '2027-01', 'Schutz fuer Januar verbraucht');
select private.pk_abholen_am(t.id('Ben'), '2027-01-18');
select t.ok((select serie from public.pk_wallet where user_id = t.id('Ben')) = 1, 'zweiter verpasster Tag im Monat: Serie neu');
select t.ok((private.pk_abholen_am(t.id('Ben'), '2027-01-17'))->>'status' = 'schon', 'rueckwirkend abholen geht nicht');
-- 30 und 100 Tage
update public.pk_wallet set serie = 29, letzter_tag = '2027-02-01' where user_id = t.id('Ben');
select private.pk_abholen_am(t.id('Ben'), '2027-02-02');
select t.ok(exists (select 1 from public.pk_ledger where user_id = t.id('Ben') and notiz = '30-tage' and betrag = 150), '30 Tage: +150');
select t.ok((select gratis_kapseln from public.pk_wallet where user_id = t.id('Ben')) = 1, '30 Tage: Gratis-Kapsel');
update public.pk_wallet set serie = 99, letzter_tag = '2027-05-01' where user_id = t.id('Ben');
select private.pk_abholen_am(t.id('Ben'), '2027-05-02');
select t.ok(exists (select 1 from public.pk_ledger where user_id = t.id('Ben') and notiz = '100-tage' and betrag = 500), '100 Tage: +500');
select t.ok(exists (select 1 from public.pk_inventory where user_id = t.id('Ben') and item_id = 'rahmen-hundert'), '100 Tage: Rahmen Hundert');

-- Specials (Cara)
select private.pk_abholen_am(t.id('Cara'), '2027-01-01');
select t.ok((select betrag from public.pk_ledger where user_id = t.id('Cara') and tag = '2027-01-01' and grund = 'special') = 60, 'Neujahr +60 statt Tageswert');
select t.ok((select gratis_kapseln from public.pk_wallet where user_id = t.id('Cara')) = 1, 'Neujahr: Gratis-Kapsel');
select private.pk_abholen_am(t.id('Cara'), '2027-03-28');
select t.ok((select notiz from public.pk_ledger where user_id = t.id('Cara') and tag = '2027-03-28') = 'ostern', 'Ostersonntag 2027 erkannt');
select private.pk_abholen_am(t.id('Cara'), '2027-07-16');
select t.ok((select betrag from public.pk_ledger where user_id = t.id('Cara') and tag = '2027-07-16') = 50, 'Sommermitte +50');
select private.pk_abholen_am(t.id('Cara'), '2027-12-24');
select private.pk_abholen_am(t.id('Cara'), '2027-12-25');
select t.ok((select count(*) from public.pk_ledger where user_id = t.id('Cara') and grund = 'special' and tag between '2027-12-24' and '2027-12-26') = 2, 'Weihnachten: Specials');
select t.ok((select gratis_kapseln from public.pk_wallet where user_id = t.id('Cara')) = 3, 'Gratis-Kapseln: Neujahr, Sommermitte, Heiligabend');
-- Geburtstag: frisch eingetragen zaehlt nicht, nach 30 Tagen schon, nur einmal im Jahr
insert into public.wl_profile_private (id, birthday) values (t.id('Cara'), '1999-08-20') on conflict (id) do update set birthday = excluded.birthday;
select t.ok(not exists (select 1 from private.pk_special(t.id('Cara'), (extract(year from now())::int || '-08-20')::date) where id = 'geburtstag')
  or (extract(year from now())::int || '-08-20')::date > now() + interval '30 days', 'Geburtstag frisch eingetragen: noch kein Bonus');
update public.pk_geburtstag_stand set geaendert_am = '2028-01-01' where user_id = t.id('Cara');
select private.pk_abholen_am(t.id('Cara'), '2028-08-20');
select t.ok((select betrag from public.pk_ledger where user_id = t.id('Cara') and tag = '2028-08-20') = 100, 'Geburtstag +100');
select t.ok((select geburtstag_jahr from public.pk_wallet where user_id = t.id('Cara')) = 2028, 'Geburtstag fuer 2028 verbucht');
select t.ok(not exists (select 1 from private.pk_special(t.id('Cara'), '2028-08-20')), 'Geburtstag 2028 nicht nochmal');
update public.wl_profile_private set birthday = '1999-09-01' where id = t.id('Cara');
select t.ok((select geaendert_am > now() - interval '1 minute' from public.pk_geburtstag_stand where user_id = t.id('Cara')), 'Geburtstag verschoben: Zeitpunkt neu (30 Tage Sperre)');
select t.ok(not exists (select 1 from private.pk_special(t.id('Cara'), (now() + interval '5 days')::date) where id = 'geburtstag'), 'verschobener Geburtstag bringt nichts');
-- 29.2. in Nicht-Schaltjahr am 28.2.
update public.wl_profile_private set birthday = '2000-02-29' where id = t.id('Cara');
update public.pk_geburtstag_stand set geaendert_am = '2020-01-01' where user_id = t.id('Cara');
update public.pk_wallet set geburtstag_jahr = null where user_id = t.id('Cara');
select t.ok((select id from private.pk_special(t.id('Cara'), '2027-02-28')) = 'geburtstag', '29.2.-Geburtstag am 28.2. (2027)');
select t.ok((select id from private.pk_special(t.id('Cara'), '2028-02-29')) = 'geburtstag', '29.2.-Geburtstag am 29.2. (2028)');

-- ------------------------------------------------------------------ Admin-Korrektur
set local role authenticated;
select t.als('Anna');
select t.ok(t.fehler($$select public.pk_admin_buchen(auth.uid(), 5000, 'test')$$) like '%not_admin%', 'Nicht-Admin bucht nicht');
select t.als('Eric');
select t.ok(t.fehler($$select public.pk_admin_buchen(t.id('Anna'), 5000, '')$$) like '%begruendung%', 'Admin braucht Begruendung');
select public.pk_admin_buchen(t.id('Anna'), 5000, 'Testguthaben');
select t.ok(t.stand('Anna') >= 5000, 'Admin-Korrektur gebucht');
select t.ok(t.admin_von('Anna') = t.id('Eric'), 'Admin steht in der Buchung');
select t.ok(t.fehler($$select public.pk_admin_buchen(t.id('Anna'), -99999, 'zu viel')$$) like '%zu_wenig%', 'Stand bleibt >= 0');

-- ------------------------------------------------------------------ Shop
select t.als('Anna');
select t.ok(t.fehler($$select public.pk_kaufen('k-design-wald')$$) like '%nicht_im_shop%', 'Kapsel-Item nicht kaufbar');
select t.ok(t.fehler($$select public.pk_kaufen('rahmen-hundert')$$) like '%nicht_im_shop%', 'Belohnung nicht kaufbar');
select t.ok(t.fehler($$select public.pk_kaufen('gibtsnicht')$$) like '%nicht_im_shop%', 'unbekanntes Item');
create temp table vorher as select t.stand('Anna') s;
select public.pk_kaufen('farbe-koralle');
select t.ok(t.stand('Anna') = (select s from vorher) - 250, 'Namensfarbe kostet 250');
select t.ok(exists (select 1 from public.pk_inventory where item_id = 'farbe-koralle' and herkunft = 'shop'), 'im Besitz');
select t.ok(t.fehler($$select public.pk_kaufen('farbe-koralle')$$) like '%schon_da%', 'nicht doppelt kaufen');
select t.als('Dora');
select t.ok(t.fehler($$select public.pk_kaufen('animation-schimmer')$$) like '%zu_wenig%', 'zu wenig Skons');
select t.als('Ben');
select t.ok((select count(*) from public.pk_inventory where item_id = 'farbe-koralle') = 0 and (select count(*) from public.pk_ledger where grund = 'kauf') = 0, 'Ben sieht Annas Kauf nicht');

-- ------------------------------------------------------------------ Anlegen und Sichtbarkeit
select t.als('Anna');
select t.ok(t.fehler($$select public.pk_anlegen('design', 'k-design-wald')$$) like '%nicht_im_besitz%', 'nur Eigenes anlegen');
select t.ok(t.fehler($$select public.pk_anlegen('rahmen', 'farbe-koralle')$$) like '%falscher_slot%', 'Art muss zum Platz passen');
select t.ok(t.fehler($$select public.pk_anlegen('css', 'farbe-koralle')$$) like '%slot%', 'unbekannter Platz');
select public.pk_anlegen('farbe', 'farbe-koralle');
select t.ok((select (public.pk_status())->'equipped'->'farbe'->>'klasse') = 'farbe-koralle', 'Farbe angelegt');
select t.als('Gina');
select t.ok((select count(*) from public.pk_kosmetik(array[t.id('Anna')])) = 1, 'Freundin sieht angelegte Kosmetik');
select t.ok((select count(*) from public.pk_equipped) = 0 and (select count(*) from public.pk_wallet where user_id = t.id('Anna')) = 0, 'aber nicht Annas Tabellen/Stand');
select t.als('Dora');
select t.ok((select count(*) from public.pk_kosmetik(array[t.id('Anna')])) = 0, 'Fremde sehen keine Kosmetik');
select t.als('Anna');
select public.pk_anlegen('farbe', null);
select t.ok((select count(*) from public.pk_equipped) = 0, 'ablegen');

-- ------------------------------------------------------------------ Kapsel
select t.als('Eric');
select public.pk_admin_buchen(t.id('Hugo'), 1000, 'test');
select t.als('Hugo');
select t.ok(t.fehler($$select public.pk_ziehen(1)$$) like '%konto_zu_neu%', 'Kapsel erst 3 Tage nach Kontoerstellung');
select t.als('Anna');
select t.ok(t.fehler($$select public.pk_ziehen(5)$$) like '%anzahl%', 'nur 1 oder 10');
select t.ok(t.fehler($$select public.pk_ziehen(1, true)$$) like '%keine_gratis%', 'ohne Gratis-Kapsel kein Gratis-Zug');
drop table vorher; create temp table vorher as select t.stand('Anna') s;
create temp table zug as select public.pk_ziehen(10) z;
select t.ok(jsonb_array_length((select z->'ziehungen' from zug)) = 10, '10 Ziehungen');
select t.ok(t.stand('Anna') = (select s from vorher) - 900 + (select sum((e->>'skons')::int) from zug, jsonb_array_elements(z->'ziehungen') e), '10er kostet 900, Rueckgaben gutgeschrieben');
select t.ok((select count(*) from public.pk_pulls) = 10, 'Ziehungen gespeichert (eigene Liste)');
select t.ok((select bool_and(case ergebnis when 'zurueck' then skons between 50 and 150 and skons % 10 = 0 when 'niete' then skons = 0 and item_id is null
  else item_id is not null or duplikat end) from public.pk_pulls), 'Ergebnisse stimmig (Niete leer, zurueck 50..150, Stufe mit Item)');
select t.ok((select bool_and(i.stufe = p.ergebnis) from public.pk_pulls p join public.pk_items i on i.id = p.item_id), 'Item aus der gezogenen Stufe');
select t.ok(not exists (select 1 from public.pk_pulls p join public.pk_items i on i.id = p.item_id where not i.aktiv), 'nie inaktive Items (Cobblemon)');
-- Rate-Limit: 20 Kaeufe/Ziehungen pro Minute
select t.tempo_frei('Anna');
select public.pk_ziehen(1) from generate_series(1, 20);
select t.ok(t.fehler($$select public.pk_ziehen(1)$$) like '%zu_schnell%', 'Tempo-Grenze: 21. Ziehung in einer Minute scheitert');
select t.ok(t.fehler($$select public.pk_kaufen('emoji-dino')$$) like '%zu_schnell%', 'Tempo-Grenze gilt auch fuer Kaeufe');
-- Gratis-Kapsel (Cara hat 3)
select t.als('Cara');
create temp table cara as select t.stand('Cara') s, (select gratis_kapseln from public.pk_wallet) g;
select public.pk_ziehen(1, true);
select t.ok((select gratis_kapseln from public.pk_wallet) = (select g - 1 from cara) and t.stand('Cara') >= (select s from cara), 'Gratis-Kapsel kostet nichts');
reset role;
-- Duplikat: alles Gewoehnliche besitzen -> 30 zurueck (Event-Items im Pool mitbesitzen)
insert into public.pk_inventory (user_id, item_id, herkunft) select t.id('Cara'), id, 'admin' from public.pk_items where quelle = 'kapsel' on conflict do nothing;
select t.tempo_frei('Cara');
set local role authenticated;
select t.als('Cara');
create temp table cz as select public.pk_ziehen(1, true) z;
select t.ok((select bool_and(case when e->>'ergebnis' in ('niete', 'zurueck') then true else (e->>'duplikat')::boolean and (e->>'skons')::int = 30 end)
  from cz, jsonb_array_elements(z->'ziehungen') e), 'Duplikat bringt 30 Skons zurueck');
-- Verteilung grob: 3000 Ziehungen ueber dieselbe Logik (ohne Tempo/Kosten), Abweichung je Stufe < 3 Prozentpunkte
reset role;
create temp table sim as
  select (select c.ergebnis from (select ergebnis, sum(promille) over (order by sort, ergebnis) bis from public.pk_chancen) c where r < c.bis order by c.bis limit 1) erg
  from (select private.pk_zufall(1000) r from generate_series(1, 3000)) x;
select t.ok((select bool_and(abs(100.0 * n / 3000 - c.promille / 10.0) < 3) from (select erg, count(*) n from sim group by erg) s join public.pk_chancen c on c.ergebnis = s.erg)
  and (select count(distinct erg) from sim) >= 5, 'Verteilung folgt den Chancen (3000 Ziehungen)');

-- ------------------------------------------------------------------ Name
set local role authenticated;
select t.als('Ben');
select t.ok((select (public.pk_name_freigeben())->>'kosten') = '0', 'erste Namensaenderung gratis');
select t.ok((select (public.pk_name_freigeben())->>'kosten') = '0', 'offene Freigabe: kein zweites Mal zahlen');
update public.wl_profiles set name = 'Benno' where id = auth.uid();
reset role;
select t.ok((select count(*) from public.pk_name_freigaben where user_id = t.id('Ben') and verbraucht_am is null) = 0, 'Freigabe beim Umbenennen verbraucht');
create temp table bv as select t.stand('Ben') s; grant select on bv to authenticated;
set local role authenticated;
select t.als('Ben');
select t.ok((select (public.pk_name_freigeben())->>'kosten') = '100' and t.stand('Ben') = (select s from bv) - 100, 'zweite Namensaenderung kostet 100');

-- ------------------------------------------------------------------ Upload-Freigaben
select t.als('Anna');
select t.tempo_frei('Anna');
drop table vorher; create temp table vorher as select t.stand('Anna') s;
select t.ok((select (public.pk_upload_freigeben('rb-bilder', 2))->>'kosten') = '50', 'zwei Bilder: 50 Skons');
select t.ok((select (public.pk_upload_freigeben('rb-bilder', 2))->>'kosten') = '0', 'offene Freigaben werden zuerst genommen');
select t.ok(t.stand('Anna') = (select s from vorher) - 50, 'abgebucht');
select t.ok(t.fehler($$select public.pk_upload_freigeben('sc-photos', 1)$$) like '%bucket%', 'Kartenscans brauchen keine Freigabe');
reset role;

-- Ab 4_pk_nach_livegang.sql: Storage-Regel und Name verlangen eine Freigabe
\o /dev/null
\i /tmp/t_4_pk_nach_livegang.sql
\i /tmp/t_4_pk_nach_livegang.sql
\o
set local role authenticated;
select t.als('Anna');
select t.ok(t.fehler(format($$insert into storage.objects (bucket_id, name, owner) values ('rb-bilder', '%s/test/1.jpg', auth.uid())$$, t.id('Anna'))) = '', 'mit Freigabe: Hochladen geht');
select t.ok((select count(*) from public.pk_upload_freigaben where verbraucht_am is null) = 1, 'eine Freigabe verbraucht');
select t.ok(t.fehler(format($$insert into storage.objects (bucket_id, name, owner) values ('rb-bilder', '%s/test/2.jpg', auth.uid())$$, t.id('Anna'))) = '', 'zweites Bild geht');
select t.ok(t.fehler(format($$insert into storage.objects (bucket_id, name, owner) values ('rb-bilder', '%s/test/3.jpg', auth.uid())$$, t.id('Anna'))) like '%row-level%', 'ohne Freigabe: Hochladen gesperrt');
select t.ok(t.fehler(format($$insert into storage.objects (bucket_id, name, owner) values ('avatars', '%s/a.jpg', auth.uid())$$, t.id('Anna'))) like '%row-level%', 'Profilbild ohne Freigabe gesperrt');
select t.ok(t.fehler(format($$insert into storage.objects (bucket_id, name, owner) values ('sc-photos', '%s/karte.jpg', auth.uid())$$, t.id('Anna'))) = '', 'Kartenscan bleibt frei');
select t.ok(t.fehler($$update public.wl_profiles set name = 'Annika' where id = auth.uid()$$) like '%name_kostet%', 'Name ohne Freigabe: gesperrt');
select t.ok(t.fehler($$update public.wl_profiles set color = '#ff0000' where id = auth.uid()$$) = '', 'andere Profilfelder bleiben frei');
select public.pk_name_freigeben();
select t.ok(t.fehler($$update public.wl_profiles set name = 'Annika' where id = auth.uid()$$) = '', 'mit Freigabe: Name geaendert');
reset role;

-- ------------------------------------------------------------------ Append-only und Kaskade
select t.ok(t.fehler($$update public.pk_ledger set betrag = 99999$$) like '%nur_anhaengen%', 'Ledger: aendern verboten (auch fuer postgres)');
select t.ok(t.fehler($$delete from public.pk_ledger where user_id = t.id('Ben')$$) like '%nur_anhaengen%', 'Ledger: loeschen verboten');
create temp table benid as select t.id('Ben') id;
delete from auth.users where id = t.id('Ben');
select t.ok(not exists (select 1 from public.pk_ledger where user_id = (select id from benid)) and not exists (select 1 from public.pk_wallet where user_id = (select id from benid)), 'Konto geloescht: Skons-Daten per Kaskade weg');

-- ------------------------------------------------------------------ Rueckwege
\o /dev/null
\i /tmp/t_4_pk_nach_livegang_rueckweg.sql
\o
set local role authenticated;
select t.als('Anna');
select t.ok(t.fehler(format($$insert into storage.objects (bucket_id, name, owner) values ('avatars', '%s/b.jpg', auth.uid())$$, t.id('Anna'))) = '', 'Rueckweg 4: Hochladen wieder ohne Freigabe');
select t.ok(t.fehler($$update public.wl_profiles set name = 'Anna' where id = auth.uid()$$) = '', 'Rueckweg 4: Name wieder frei');
reset role;
\o /dev/null
\i /tmp/t_3_pk_upload_rueckweg.sql
\i /tmp/t_2_pk_katalog_rueckweg.sql
\i /tmp/t_1_pk_grundlage_rueckweg.sql
\o
select t.ok(not exists (select 1 from pg_tables where schemaname = 'public' and tablename like 'pk\_%'), 'Rueckweg 1-3: keine pk_-Tabellen mehr');
select t.ok(not exists (select 1 from pg_proc where proname like 'pk\_%'), 'Rueckweg 1-3: keine pk_-Funktionen mehr');
select t.ok(not exists (select 1 from pg_trigger where tgname like 'pk\_%'), 'Rueckweg 1-3: keine pk_-Trigger mehr');

\echo 'Alle Skons-Tests bestanden. Wird zurueckgerollt.'
rollback;
