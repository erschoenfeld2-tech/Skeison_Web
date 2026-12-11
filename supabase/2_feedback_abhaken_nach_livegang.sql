-- ERST NACH dem Livegang vom 11.12. einspielen (nach 1_feedback_bearbeitet.sql)
-- Fixes vom 09.12. abhaken, Haushalt-Idee auf geplant, Spam ablehnen
begin;
update public.wl_feedback
   set status = 'erledigt', erledigt_am = now(), updated_at = now(),
       reply = case id
         when '2ce08533-16b8-4522-9f96-a9f2b99a68a0' then 'Danke! Die Sammlung lässt sich jetzt auch nach Pokédex-Nummer sortieren.'
         when '6c73c0f6-71fa-4678-aa52-314085a2fa36' then 'Danke! Die Freundesliste bricht jetzt um, alle Freunde sind erreichbar.'
         when '026df6e2-38c7-4d5f-9463-7260b10b4f8c' then 'Danke! Gleiche Karten werden jetzt zusammengefasst (×N).'
         when 'e2ab0be7-7e65-4412-bf75-6c945f843db6' then 'Danke! Die Kartensuche findet jetzt auch mit Leerzeichen statt Bindestrich.'
         when 'ff178f50-1bef-4302-a560-774468e9c387' then 'Danke! Es werden jetzt alle Treffer angezeigt, mit „Mehr laden“.'
         when '186aa1c7-557d-47b1-97ab-aed302507213' then 'Danke! Die Suche findet jetzt auch Karten mit Akzent.'
         when '327f48a3-4ab2-4e78-8228-416212a1cb4d' then 'Danke! Das autocomplete-Attribut ist korrigiert.'
       end
 where id in ('2ce08533-16b8-4522-9f96-a9f2b99a68a0','6c73c0f6-71fa-4678-aa52-314085a2fa36',
              '026df6e2-38c7-4d5f-9463-7260b10b4f8c','e2ab0be7-7e65-4412-bf75-6c945f843db6',
              'ff178f50-1bef-4302-a560-774468e9c387','186aa1c7-557d-47b1-97ab-aed302507213',
              '327f48a3-4ab2-4e78-8228-416212a1cb4d');
update public.wl_feedback set status = 'geplant', updated_at = now()
 where id = 'fde55f98-73ac-4b96-a554-53e3f8f3c4b2';
update public.wl_feedback set status = 'abgelehnt', erledigt_am = now(), updated_at = now()
 where id in ('8fad473c-3ff6-460d-871c-c8d6bacfce3d','4102838b-e96f-4223-abbf-d8c68434dea9',
              '599e5d40-7666-4521-8071-705587931ef0','c322b9b1-5a81-4e7b-8730-307300a7b530',
              '7da66be4-792e-49d9-b076-7a41783f516b');
commit;
-- Prüfen: select status, count(*) from public.wl_feedback group by 1;  (erwartet: erledigt 7, abgelehnt 5, geplant 1, neu 3)
