-- Tests fuer 5_pk_kapseln, 6_pk_weihnachten, 7_pk_aufgaben (laeuft in pk-pglite.mjs; reines SQL, keine psql-Befehle).
-- Der Tag kommt aus t.heute (private.pk_heute wird fuer den Test ersetzt).
create schema t;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'FEHLER: %', msg; end if;
  raise notice 'ok  %', msg;
end $$;
create function t.id(n text) returns uuid language sql security definer as $$ select id from auth.users where email = lower(n) || '@skeison.test' $$;
create function t.als(n text) returns void language sql as $$ select set_config('request.jwt.claim.sub', t.id(n)::text, false); $$;
create function t.fehler(q text) returns text language plpgsql as $$
begin execute q; return ''; exception when others then return sqlerrm; end $$;
create function t.stand(n text) returns int language sql security definer as $$ select stand from public.pk_wallet where user_id = t.id(n) $$;
create function t.tag(d date) returns void language sql as $$ select set_config('t.heute', d::text, false); $$;
create function t.tempo_frei() returns void language sql security definer as $$
  alter table public.pk_ledger disable trigger pk_ledger_schutz;
  update public.pk_ledger set created_at = created_at - interval '2 minutes';
  alter table public.pk_ledger enable trigger pk_ledger_schutz;
$$;
grant usage on schema t to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;
create or replace function private.pk_heute() returns date language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('t.heute', true), '')::date, (now() at time zone 'Europe/Berlin')::date);
$$;
select t.tag('2026-12-20');
insert into public.wl_admins (user_id) values (t.id('Eric'));
insert into public.wl_friendships (requester, addressee, status) values (t.id('Gina'), t.id('Anna'), 'accepted');
update auth.users set created_at = '2026-12-28 10:00+01' where id = t.id('Hugo');
select private.pk_wallet_sicher(id) from auth.users;
update public.pk_wallet set stand = 20000 where user_id in (t.id('Anna'), t.id('Ben'), t.id('Cara'));

-- ================================================================== Kapseln
select t.ok((select bool_and(s = 1000) from (select sum(promille) s from public.pk_kapsel_chancen group by kapsel) x), 'jede Kapsel ergibt 1000 Promille');
select t.ok((select count(*) from public.pk_kapseln) = 5, '5 Kapseln');
select t.ok(not exists (select 1 from public.pk_chancen c join public.pk_kapsel_chancen k on k.kapsel = 'normal' and k.ergebnis = c.ergebnis where k.promille <> c.promille),
  'alte Chancen-Tabelle = normale Kapsel');
select t.ok((select promille from public.pk_kapsel_chancen where kapsel = 'legendaer' and ergebnis = 'legendaer') = 350, 'Legendaer-Kapsel: 35 % Legendaer');
select t.ok((select promille from public.pk_kapsel_chancen where kapsel = 'selten' and ergebnis = 'niete') = 50, 'Selten-Kapsel: 5 % Niete');
select t.ok(private.pk_duplikat_skons('gewoehnlich') = 20 and private.pk_duplikat_skons('legendaer') = 250, 'Duplikate je Stufe');

set role authenticated;
select t.als('Anna');
select t.ok(t.fehler($$insert into public.pk_kapsel_gutscheine (user_id, kapsel, anzahl) values (auth.uid(), 'legendaer', 5)$$) like '%permission%', 'Gutscheine nicht beschreibbar');
select t.ok(t.fehler($$update public.pk_kapsel_chancen set promille = 1000$$) like '%permission%', 'Kapsel-Chancen nicht aenderbar');
select t.ok(t.fehler($$select public.pk_kapsel_ziehen('legendaer', 10)$$) like '%anzahl%', 'Legendaer nur einzeln');
select t.ok(t.fehler($$select public.pk_kapsel_ziehen('gibtsnicht')$$) like '%keine_kapsel%', 'unbekannte Kapsel');
select t.ok(t.fehler($$select public.pk_kapsel_ziehen('selten', 1, true)$$) like '%keine_gratis%', 'gratis ohne Gutschein geht nicht');
select public.pk_kapsel_ziehen('legendaer');
select t.ok(t.stand('Anna') >= 18500 and t.stand('Anna') <= 18500 + 2250, 'Legendaer kostet 1500');
select t.ok((select notiz from public.pk_ledger where user_id = auth.uid() and grund = 'kapsel' order by id desc limit 1) = 'legendaer 1x', 'Buchung mit Kapsel-Name');
select t.ok((select kapsel from public.pk_pulls where user_id = auth.uid() order by id desc limit 1) = 'legendaer', 'Ziehung merkt Kapsel');
select t.ok((select bool_and(ergebnis in ('niete', 'zurueck', 'episch', 'legendaer')) from public.pk_pulls where user_id = auth.uid()), 'Legendaer-Kapsel: nur Episch/Legendaer/Niete/Zurueck');
reset role; select t.tempo_frei(); set role authenticated; select t.als('Anna');
select public.pk_kapsel_ziehen('weihnachten-2026', 10);
reset role; select t.tempo_frei(); set role authenticated; select t.als('Anna');
select public.pk_kapsel_ziehen('weihnachten-2026', 10);
select public.pk_kapsel_ziehen('normal', 10);
reset role;
select t.ok((select bool_and(i.event = 'weihnachten-2026') from public.pk_pulls p join public.pk_items i on i.id = p.item_id where p.kapsel = 'weihnachten-2026'),
  'Weihnachts-Kapsel gibt nur Weihnachtssachen');
select t.ok((select bool_and(i.event is null) from public.pk_pulls p join public.pk_items i on i.id = p.item_id where p.kapsel = 'normal'), 'normale Kapsel ohne Event-Sachen');
select t.ok((select count(*) from public.pk_pulls where user_id = t.id('Anna')) = 31, '1 + 10 + 10 + 10 Ziehungen');
select t.ok((select sum(betrag) from public.pk_ledger where user_id = t.id('Anna') and grund = 'kapsel') = -(1500 + 1350 * 2 + 900), '10er = Preis von 9');
select t.ok((select bool_and((skons = 0) = (ergebnis in ('niete') or (ergebnis not in ('zurueck') and not duplikat))) from public.pk_pulls), 'Skons nur bei Zurueck oder Duplikat');
select t.ok((select bool_and(skons between 75 and 225 and (skons - 75) % 15 = 0) from public.pk_pulls where kapsel = 'weihnachten-2026' and ergebnis = 'zurueck'), 'Event: Zurueck 75..225');
select private.pk_gutschein_geben(t.id('Anna'), 'selten', 2);
set role authenticated; select t.als('Anna');
select t.ok(((public.pk_status())->'gutscheine'->>'selten')::int = 2, 'Status zeigt Gutscheine');
select public.pk_kapsel_ziehen('selten', 1, true);
select t.ok((select anzahl from public.pk_kapsel_gutscheine where user_id = auth.uid() and kapsel = 'selten') = 1, 'Gutschein verbraucht');
select t.ok((public.pk_ziehen(1))->'ziehungen' is not null, 'alte Schnittstelle pk_ziehen geht weiter');
reset role;
select t.tag('2027-01-16');
set role authenticated; select t.als('Anna');
select t.ok(t.fehler($$select public.pk_kapsel_ziehen('weihnachten-2026')$$) like '%keine_kapsel%', 'Weihnachts-Kapsel nach dem 15.1. weg');
reset role;
select t.tag('2026-12-20');

-- ================================================================== Weihnachten
select t.ok((select count(*) from public.pk_items where event = 'weihnachten-2026' and quelle = 'shop') = 18, '18 Weihnachtssachen im Shop');
select t.ok((select count(*) from public.pk_items where art = 'bereich') = 18, '18 Bereichs-Designs');
select t.ok((select count(distinct stufe) from public.pk_items where event = 'weihnachten-2026' and quelle = 'kapsel') = 4, 'Weihnachts-Kapsel hat alle 4 Stufen');
select t.ok(not exists (select 1 from public.pk_items where quelle = 'shop' and preis < 25), 'nichts im Shop unter 25');
select t.ok((select aktiv_bis from public.pk_items where id = 'x26-design-winternacht') = '2027-01-15', 'alte Weihnachtssachen laufen bis 15.1.');
insert into public.pk_inventory (user_id, item_id, herkunft) values (t.id('Anna'), 'x26-bx-tanne-gaming', 'kapsel'), (t.id('Anna'), 'x26-design-zuckerstange', 'kapsel')
  on conflict do nothing;
set role authenticated; select t.als('Anna');
select public.pk_kaufen('x26-profil-tanne');
select public.pk_anlegen('profil', 'x26-profil-tanne');
select t.ok(t.fehler($$select public.pk_anlegen('farbe', 'x26-profil-tanne')$$) like '%falscher_slot%', 'Profilkarte nur auf Profil-Platz');
select public.pk_anlegen('bereich-gaming', 'x26-bx-tanne-gaming');
select t.ok(t.fehler($$select public.pk_anlegen('bereich-hub', 'x26-bx-tanne-gaming')$$) like '%falscher_slot%', 'Bereichs-Design nur in seinem Bereich');
select public.pk_anlegen('design', 'x26-design-zuckerstange');
select t.ok(((public.pk_status())->'equipped'->'bereich-gaming'->>'klasse') = 'bx-tanne', 'Status: Bereichs-Design angelegt');
select t.ok((select count(*) from public.pk_kosmetik(array[auth.uid()])) = 3, 'ich sehe alle meine Kosmetik');
select t.als('Gina');
select t.ok((select string_agg(slot, ',') from public.pk_kosmetik(array[t.id('Anna')])) = 'profil', 'Freund sieht Profilkarte, nicht Bereich/Seitendesign');
select t.als('Dora');
select t.ok((select count(*) from public.pk_kosmetik(array[t.id('Anna')])) = 0, 'Fremde sehen nichts');
reset role;

-- Startbonus
set role authenticated; select t.als('Ben');
select t.ok(jsonb_array_length(public.pk_boni_offen()) = 1, 'Ben hat den Startbonus offen');
select t.ok(t.fehler($$select count(*) from public.pk_boni$$) like '%permission%', 'Boni-Tabelle nicht direkt lesbar');
select public.pk_bonus_abholen('weihnachtsstart-2026');
select t.ok(t.stand('Ben') = 20300, 'Startbonus +300');
select t.ok((select anzahl from public.pk_kapsel_gutscheine where user_id = auth.uid() and kapsel = 'weihnachten-2026') = 1, 'Startbonus: 1 Weihnachts-Kapsel');
select t.ok(t.fehler($$select public.pk_bonus_abholen('weihnachtsstart-2026')$$) like '%kein_bonus%', 'Startbonus nur einmal');
select t.ok(jsonb_array_length(public.pk_boni_offen()) = 0, 'danach nicht mehr offen');
select t.als('Hugo');
select t.ok(t.fehler($$select public.pk_bonus_abholen('weihnachtsstart-2026')$$) like '%kein_bonus%', 'Konto nach Heiligabend: kein Startbonus');
reset role;
select t.tag('2027-01-16');
set role authenticated; select t.als('Cara');
select t.ok(t.fehler($$select public.pk_bonus_abholen('weihnachtsstart-2026')$$) like '%kein_bonus%', 'nach dem 15.1. kein Startbonus mehr');
reset role;
select t.tag('2026-12-20');

-- ================================================================== Aufgaben: Prolog
set role authenticated; select t.als('Anna');
select t.ok(t.fehler($$insert into public.pk_aufgaben_erledigt (user_id, aufgabe, periode) values (auth.uid(), 'p-konto', 'prolog')$$) like '%permission%', 'erledigt nicht beschreibbar');
select t.ok(((public.pk_aufgaben())->'monat'->>'frei')::boolean = false, 'Dezember: Monatsaufgaben noch zu');
select t.ok(jsonb_array_length((public.pk_aufgaben())->'prolog'->'schritte') = 12, 'Prolog: 12 Schritte');
select t.ok(((public.pk_aufgaben())->>'offen')::int >= 1, 'Konto-Schritt ist abholbar');
select t.ok(((public.pk_aufgabe_abholen('p-konto'))->>'skons')::int = 25, 'Konto: +25');
select t.ok(t.fehler($$select public.pk_aufgabe_abholen('p-konto')$$) like '%schon%', 'nur einmal');
select t.ok(t.fehler($$select public.pk_aufgabe_abholen('p-liste')$$) like '%nicht_fertig%', 'Liste ohne Wunsch: nicht fertig');
select t.ok(t.fehler($$select public.pk_aufgabe_abholen('m-wuensche')$$) like '%noch_nicht%', 'Monat vor Prolog/Januar: noch nicht');
select t.ok(t.fehler($$select public.pk_besuch('admin')$$) like '%ort%', 'Besuch nur bekannte Orte');
reset role;
insert into public.wl_lists (id, owner, title) values ('00000000-0000-0000-0000-00000000a001', t.id('Anna'), 'Anna');
insert into public.wl_items (list_id, created_at) values ('00000000-0000-0000-0000-00000000a001', '2026-12-19');
set role authenticated; select t.als('Anna');
select public.pk_aufgabe_abholen('p-liste');
select public.pk_besuch('gaming'); select public.pk_besuch('gaming');
select t.ok(((public.pk_aufgaben())->'prolog'->>'fertig')::boolean = false, 'noch nicht fertig vor dem Abholen');
select t.ok(((public.pk_aufgabe_abholen('p-hub'))->'bonus'->>'art') = 'prolog', 'letzter Pflichtschritt: Prolog-Abschluss');
select t.ok(((public.pk_aufgaben())->'prolog'->>'fertig')::boolean and ((public.pk_aufgaben())->'prolog'->>'abschluss')::boolean, 'Prolog fertig');
select t.ok(((public.pk_status())->'besitz') ? 'sticker-entdecker', 'Abzeichen Entdecker im Besitz');
select t.ok(t.fehler($$select public.pk_aufgabe_abholen('p-geburtstag')$$) like '%nicht_fertig%', 'Geburtstag fehlt noch');
reset role;
select t.ok((select gratis_kapseln from public.pk_wallet where user_id = t.id('Anna')) = 1, 'Prolog: 1 Gratis-Kapsel');
select t.ok((select sum(betrag) from public.pk_ledger where user_id = t.id('Anna') and grund = 'aufgabe') = 90, 'Prolog-Buchungen 25+50+15');
update public.wl_profile_private set birthday = '1999-05-05' where id = t.id('Anna');
set role authenticated; select t.als('Anna');
select public.pk_aufgabe_abholen('p-geburtstag');
select t.ok((select count(*) from public.pk_aufgaben_erledigt where aufgabe = 'prolog-abschluss') = 1, 'Abschluss nur einmal');
reset role;

-- ================================================================== Aufgaben: Monat
select t.tag('2027-01-10');
set role authenticated; select t.als('Anna');
select t.ok(((public.pk_aufgaben())->'monat'->>'frei')::boolean, 'Januar: frei');
select t.ok((select string_agg(x->>'id', ',' order by (x->>'platz')::int) from jsonb_array_elements((public.pk_aufgaben())->'monat'->'aufgaben') x)
  = 'm-geschenk,m-wuensche,m-termin,m-abholen', 'Januar-Aufgaben wie geplant');
select t.ok(t.fehler($$select public.pk_aufgabe_abholen('m-karten')$$) like '%keine_aufgabe%', 'fremde Monatsaufgabe nicht abholbar');
select t.ok(t.fehler($$select public.pk_aufgabe_abholen('m-wuensche')$$) like '%nicht_fertig%', 'Dezember-Wunsch zaehlt nicht fuer Januar');
select t.als('Ben');
select t.ok(t.fehler($$select public.pk_aufgabe_abholen('m-wuensche')$$) like '%noch_nicht%', 'ohne Prolog keine Monatsaufgaben');
select t.ok(((public.pk_aufgaben())->'monat'->>'frei')::boolean = false and jsonb_array_length((public.pk_aufgaben())->'monat'->'aufgaben') = 0, 'Ben sieht noch keine Monatsaufgaben');
reset role;
insert into public.wl_items (list_id, created_at) select '00000000-0000-0000-0000-00000000a001', ('2027-01-0' || g)::timestamptz from generate_series(3, 5) g;
-- Gina (Freundin) hat am 30.1. Geburtstag, Dora (keine Freundin) hat eine Liste mit Anlass
update public.wl_profile_private set birthday = '1998-01-30' where id = t.id('Gina');
insert into public.wl_lists (id, owner, title) values ('00000000-0000-0000-0000-00000000b001', t.id('Gina'), 'Gina');
insert into public.wl_items (id, list_id) values ('00000000-0000-0000-0000-00000000b101', '00000000-0000-0000-0000-00000000b001');
insert into public.wl_lists (id, owner, title, event_date) values ('00000000-0000-0000-0000-00000000d001', t.id('Dora'), 'Dora', '2027-01-20');
insert into public.wl_items (id, list_id) values ('00000000-0000-0000-0000-00000000d101', '00000000-0000-0000-0000-00000000d001');
insert into public.wl_reservations (item_id, user_id, created_at) values ('00000000-0000-0000-0000-00000000b101', t.id('Anna'), '2027-01-08 12:00+01'),
  ('00000000-0000-0000-0000-00000000d101', t.id('Anna'), '2027-01-08 12:00+01');
select t.ok(private.pk_aufgabe_ist(t.id('Anna'), 'geschenk_anlass', '2027-01-01', '2027-02-01') = 1, 'Geschenk: nur die Freundin mit Geburtstag zaehlt');
select t.ok(private.pk_aufgabe_ist(t.id('Anna'), 'geschenk_anlass', '2027-03-01', '2027-04-01') = 0, 'Geschenk: anderer Monat zaehlt nicht');
update public.wl_profile_private set birthday = '1998-04-30' where id = t.id('Gina');
select t.ok(private.pk_aufgabe_ist(t.id('Anna'), 'geschenk_anlass', '2027-01-01', '2027-02-01') = 0, 'Geburtstag zu weit weg: zaehlt nicht');
update public.wl_profile_private set birthday = '1998-01-30' where id = t.id('Gina');
insert into public.grp_events (created_by, created_at) values (t.id('Anna'), '2027-01-09');
select private.pk_abholen_am(t.id('Anna'), d::date) from generate_series('2027-01-01'::date, '2027-01-15', '1 day') d;
update public.wl_reservations set purchased = true where item_id = '00000000-0000-0000-0000-00000000b101';
select t.ok((select count(*) from public.pk_aufgaben_log where user_id = t.id('Anna') and art = 'gekauft') = 1, 'gekauft-Zeitpunkt gemerkt');
update public.wl_reservations set purchased = false where item_id = '00000000-0000-0000-0000-00000000b101';
update public.wl_reservations set purchased = true where item_id = '00000000-0000-0000-0000-00000000b101';
select t.ok((select count(*) from public.pk_aufgaben_log where user_id = t.id('Anna') and art = 'gekauft') = 1, 'Hin und Her zaehlt nur einmal');
set role authenticated; select t.als('Anna');
select public.pk_aufgabe_abholen('m-wuensche');
select public.pk_aufgabe_abholen('m-geschenk');
select public.pk_aufgabe_abholen('m-termin');
select t.ok(((public.pk_aufgabe_abholen('m-abholen'))->'bonus'->>'kapsel') = 'selten', 'alle 4: Selten-Kapsel');
select t.ok(((public.pk_aufgaben())->'monat'->>'komplett')::boolean, 'Monat komplett');
select t.ok(((public.pk_status())->'gutscheine'->>'selten')::int = 2, 'Selten-Gutschein dazu (1 + 1)');
select t.ok(t.fehler($$select public.pk_aufgabe_tauschen(1)$$) like '%schon%', 'Abgeholtes nicht tauschbar');
select t.als('Gina');
select t.ok((select prolog_fertig and monat_erledigt = 4 from public.pk_aufgaben_profil(array[t.id('Anna')])), 'Freundin sieht Fortschritt im Profil');
select t.als('Dora');
select t.ok((select count(*) from public.pk_aufgaben_profil(array[t.id('Anna')])) = 0, 'Fremde sehen keinen Fortschritt');
reset role;

-- Tausch (Cara macht den Prolog im Januar)
insert into public.wl_lists (id, owner, title) values ('00000000-0000-0000-0000-00000000c001', t.id('Cara'), 'Cara');
insert into public.wl_items (list_id) values ('00000000-0000-0000-0000-00000000c001');
set role authenticated; select t.als('Cara');
select public.pk_besuch('gaming');
select public.pk_aufgabe_abholen('p-konto'); select public.pk_aufgabe_abholen('p-liste'); select public.pk_aufgabe_abholen('p-hub');
select t.ok(((public.pk_aufgaben())->'monat'->>'tausch_frei')::boolean, 'Tausch frei');
select t.ok(((public.pk_aufgabe_tauschen(3))->>'alt') = 'm-termin', 'Platz 3 getauscht');
select t.ok((select x->>'id' <> 'm-termin' and (x->>'getauscht')::boolean from jsonb_array_elements((public.pk_aufgaben())->'monat'->'aufgaben') x where (x->>'platz')::int = 3), 'neue Aufgabe auf Platz 3');
select t.ok((select count(distinct x->>'id') from jsonb_array_elements((public.pk_aufgaben())->'monat'->'aufgaben') x) = 4, 'weiterhin 4 verschiedene');
select t.ok(t.fehler($$select public.pk_aufgabe_tauschen(2)$$) like '%schon_getauscht%', 'nur ein Tausch je Monat');
select t.ok(t.fehler($$select public.pk_aufgabe_abholen('m-termin')$$) like '%keine_aufgabe%', 'weggetauschte Aufgabe nicht mehr abholbar');
reset role;

-- Monat ohne Plan: automatische Auswahl
select t.ok((select count(distinct aufgabe) from private.pk_monat_liste(t.id('Anna'), '2027-06')) = 4, 'Juni: 4 automatisch gewaehlte Aufgaben');
select t.ok((select string_agg(aufgabe, ',') from private.pk_monat_liste(t.id('Anna'), '2027-06')) = (select string_agg(aufgabe, ',') from private.pk_monat_liste(t.id('Ben'), '2027-06')),
  'automatische Auswahl fuer alle gleich');
select t.ok(not exists (select 1 from public.pk_ledger l where l.grund = 'aufgabe' and l.betrag <= 0), 'Aufgaben buchen nur Plus');
select t.ok((select bool_and(w.stand = (select coalesce(sum(betrag), 0) from public.pk_ledger l where l.user_id = w.user_id) + case when w.user_id in (t.id('Anna'), t.id('Ben'), t.id('Cara')) then 20000 else 0 end)
  from public.pk_wallet w), 'Kontostand = Summe der Buchungen (+ Teststartwert)');
