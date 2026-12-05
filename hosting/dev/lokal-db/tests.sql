-- Tests fuer freunde_bekannte_v2.sql auf der lokalen Supabase (Testdaten aus testdaten.sql).
-- Laeuft in einer Transaktion und wird am Ende zurueckgerollt: die Testdaten bleiben unveraendert.
\set ON_ERROR_STOP 1
\o /dev/null
begin;
create schema t;  -- Hilfsfunktionen, verschwinden mit dem rollback

create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'FEHLER: %', msg; end if;
  raise notice 'ok  %', msg;
end $$;
create function t.id(n text) returns uuid language sql security definer as $$ select id from public.wl_profiles where name = n $$;
-- Zustand der Verbindung a-b als Text: status/level/upgrade_von (oder "keine")
create function t.f(a text, b text) returns text language sql security definer as $$
  select coalesce((select f.status || '/' || f.level || coalesce('/' || (select name from public.wl_profiles where id = f.upgrade_requested_by), '')
    from public.wl_friendships f where (f.requester = t.id(a) and f.addressee = t.id(b)) or (f.requester = t.id(b) and f.addressee = t.id(a))), 'keine')
$$;
-- als Benutzer anmelden (nur fuer die laufende Transaktion)
create function t.als(n text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', t.id(n), 'role', 'authenticated')::text, true);
  select set_config('request.jwt.claim.sub', t.id(n)::text, true);
$$;
-- erwarteter Fehler (z. B. no_access)
create function t.scheitert(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
grant usage on schema t to authenticated, anon;

-- ---------------------------------------------------------------- Uebernahme des alten Bestands
select t.ok(t.f('Eric','Anna') = 'accepted/friend', 'Anna: Freundin bleibt Freundin');
select t.ok(t.f('Eric','Ben')  = 'accepted/known',  'Ben: wl_trust known -> Bekannt fuer beide');
select t.ok(t.f('Eric','Cara') = 'accepted/known/Cara', 'Cara: offene Anfrage + Gaming-Bekannt -> Bekannt mit Freundschaftsanfrage von Cara');
select t.ok(t.f('Eric','Dora') = 'pending/friend',  'Dora: Freundschaftsanfrage bleibt');
select t.ok(t.f('Eric','Emil') = 'pending/friend',  'Emil: eigene Anfrage bleibt');
select t.ok(t.f('Eric','Finn') = 'accepted/known',  'Finn: Gaming-Bekannt -> Bekannt');
select t.ok(t.f('Eric','Gina') = 'pending/known',   'Gina: Gaming-Anfrage -> Bekanntschaftsanfrage');
select t.ok(t.f('Eric','Hugo') = 'keine',           'Hugo: keine Verbindung');
select t.ok((select count(*) from public.wl_trust where t.id('Eric') in (owner, person)) = 6, 'wl_trust gespiegelt (Ben, Cara, Finn je 2 Zeilen)');
select t.ok(pg_get_functiondef('public.gp_view'::regproc) like '%wl_link(me, p_owner)%', 'gp_view liefert link');
select t.ok(private.gp_tier(t.id('Eric'), t.id('Finn')) = 'known', 'gp_tier: Finn ist Bekannt');
select t.ok(private.gp_tier(t.id('Eric'), t.id('Anna')) = 'friend', 'gp_tier: Anna ist Freund');

-- ---------------------------------------------------------------- Personen und Groessen
select t.als('Eric'); set local role authenticated;
select t.ok(jsonb_array_length(public.wl_my_people()) = 7, 'wl_my_people: 7 Personen fuer Eric');
select t.ok((select p->>'upgrade' from jsonb_array_elements(public.wl_my_people()) p where p->>'name' = 'Cara') = 'received', 'wl_my_people: Caras Anfrage als received');
reset role;
select t.als('Ben'); set local role authenticated;
select t.ok((select count(*) from public.wl_profile_sizes where profile = t.id('Eric')) = 0, 'Groessen: Bekannter Ben sieht sie nicht');
select t.ok((select count(*) from public.wl_lists where id = '00000000-0000-4000-8000-0000000000a1') = 0, 'Liste "alle Freunde": Bekannter Ben sieht sie nicht');
reset role;
select t.als('Anna'); set local role authenticated;
select t.ok((select count(*) from public.wl_profile_sizes where profile = t.id('Eric')) = 1, 'Groessen: Freundin Anna sieht sie');
select t.ok((select count(*) from public.wl_lists where id = '00000000-0000-4000-8000-0000000000a1') = 1, 'Liste "alle Freunde": Anna sieht sie');
reset role;
select t.als('Eric'); set local role authenticated;
select public.wl_set_sizes_for_known(true);
reset role;
select t.als('Ben'); set local role authenticated;
select t.ok((select count(*) from public.wl_profile_sizes where profile = t.id('Eric')) = 1, 'Groessen: mit Freigabe sieht Ben sie');
reset role;
select t.als('Hugo'); set local role authenticated;
select t.ok((select count(*) from public.wl_profile_sizes where profile = t.id('Eric')) = 0, 'Groessen: Fremder Hugo sieht sie auch mit Freigabe nicht');
reset role;

-- ---------------------------------------------------------------- Hoch- und Zurueckstufen
select t.als('Eric'); set local role authenticated;
select public.wl_answer_upgrade(t.id('Cara'), true);
select t.ok(public.wl_request_upgrade(t.id('Ben')) = 'requested', 'Eric fragt Ben um Freundschaft');
select t.ok(public.wl_request_upgrade(t.id('Ben')) = 'already_requested', 'zweite Anfrage: already_requested');
select t.ok(t.scheitert($q$select public.wl_answer_upgrade(t.id('Ben'), true)$q$), 'eigene Anfrage nicht selbst annehmbar');
select public.wl_downgrade(t.id('Anna'));
select public.wl_accept_friend(t.id('Dora'));
select public.gp_known_answer(t.id('Gina'), true);
select t.ok(t.scheitert($q$select public.wl_request_upgrade(t.id('Emil'))$q$), 'Hochstufen ohne bestaetigte Verbindung scheitert');
reset role;
select t.ok(t.f('Eric','Cara') = 'accepted/friend', 'Cara angenommen: Freunde');
select t.ok((select count(*) from public.wl_trust where t.id('Cara') in (owner, person)) = 0, 'Cara: wl_trust-Spiegel entfernt');
select t.ok(t.f('Eric','Ben') = 'accepted/known/Eric', 'Ben: Anfrage von Eric offen');
select t.ok(t.f('Eric','Anna') = 'accepted/known', 'Anna zurueckgestuft: Bekannt fuer beide');
select t.ok((select count(*) from public.wl_trust where t.id('Anna') in (owner, person) and t.id('Eric') in (owner, person)) = 2, 'Anna: wl_trust fuer alte Seite gespiegelt');
select t.ok(t.f('Eric','Dora') = 'accepted/friend', 'Dora angenommen: Freunde');
select t.ok(t.f('Eric','Gina') = 'accepted/known', 'Gina (alter Gaming-Weg) angenommen: Bekannt');

select t.als('Ben'); set local role authenticated;
select t.ok(public.wl_request_upgrade(t.id('Eric')) = 'friends', 'Ben fragt zurueck: sofort Freunde');
reset role;
select t.ok(t.f('Eric','Ben') = 'accepted/friend', 'Ben und Eric Freunde');

select t.als('Anna'); set local role authenticated;
select t.ok((select count(*) from public.wl_lists where id = '00000000-0000-4000-8000-0000000000a1') = 0, 'Anna (jetzt Bekannt) sieht "alle Freunde" nicht mehr');
select t.ok(t.scheitert($q$select * from public.wl_friends_of(t.id('Eric'))$q$), 'Bekannte sehen keine Freunde von Freunden');
select public.wl_set_level(t.id('Eric'), 'friend');
reset role;
select t.ok(t.f('Eric','Anna') = 'accepted/known/Anna', 'alte Seite wl_set_level friend: nur Anfrage, kein einseitiger Freund');

-- ---------------------------------------------------------------- Anfragen, Sperre, Beenden
select t.als('Hugo'); set local role authenticated;
select t.ok(t.scheitert($q$select public.wl_request(t.id('Eric'), 'friend')$q$), 'Hugo ohne sichtbares Profil: wl_request scheitert');
reset role;
select t.als('Emil'); set local role authenticated;
select t.ok((select p->>'out' from jsonb_array_elements(public.wl_my_people()) p where p->>'name' = 'Eric') = 'false', 'Emil sieht Erics Anfrage als eingehend');
select public.wl_accept_friend(t.id('Eric'));
reset role;
select t.ok(t.f('Eric','Emil') = 'accepted/friend', 'Emil nimmt an: Freunde');

select t.als('Eric'); set local role authenticated;
select public.wl_remove_friend(t.id('Finn'));
reset role;
select t.ok((select count(*) from public.wl_unfriended where owner = t.id('Eric') and person = t.id('Finn')) = 1, 'Beenden (auch Bekannte): Finn kommt nicht ueber Erics Links zurueck');
select t.ok((select count(*) from public.gp_known where t.id('Finn') in (requester, addressee)) = 0, 'wl_remove_friend raeumt gp_known auf');

select t.als('Eric'); set local role authenticated;
select t.ok((select count(*) from jsonb_array_elements(public.gp_known_list())) >= 1, 'gp_known_list (alter Editor) liefert Bekannte');
select t.ok((public.gp_view(t.id('Anna'))->'link'->>'level') = 'known', 'gp_view.link fuer Anna: known');
reset role;

-- Rechte: anon darf die neuen Funktionen nicht
set local role anon;
select t.ok(t.scheitert($q$select public.wl_my_people()$q$), 'anon: wl_my_people verboten');
reset role;

rollback;
