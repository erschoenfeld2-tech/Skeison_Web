-- Rueckweg zu 7_pk_aufgaben.sql: Aufgaben komplett entfernen. Gutgeschriebene Skons, Gutscheine und das Abzeichen bleiben.
begin;
drop trigger if exists pk_gekauft_merken on public.wl_reservations;
drop function if exists private.pk_gekauft_merken();
drop function if exists public.pk_aufgaben_profil(uuid[]);
drop function if exists public.pk_besuch(text);
drop function if exists public.pk_aufgabe_tauschen(integer);
drop function if exists public.pk_aufgabe_abholen(text);
drop function if exists public.pk_aufgaben();
drop function if exists private.pk_prolog_fertig(uuid);
drop function if exists private.pk_monat_liste(uuid, text);
drop function if exists private.pk_aufgabe_ist(uuid, text, timestamptz, timestamptz);
drop function if exists private.pk_aufgaben_start();
drop table if exists public.pk_aufgaben_log, public.pk_besuche, public.pk_aufgaben_tausch, public.pk_aufgaben_erledigt, public.pk_aufgaben_monat, public.pk_aufgaben;
commit;
