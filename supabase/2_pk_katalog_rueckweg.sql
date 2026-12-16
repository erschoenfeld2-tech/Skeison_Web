-- Rueckweg zu 2_pk_katalog.sql: Katalog, Chancen und Specials leeren.
-- Achtung: loescht per Kaskade auch Besitz und angelegte Kosmetik (pk_inventory/pk_equipped). Nur vor dem Livegang sinnvoll.
begin;
delete from public.pk_items;
delete from public.pk_chancen;
delete from public.pk_specials;
commit;
