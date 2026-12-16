-- Rueckweg zu 3_pk_upload.sql. Vorher 4_pk_nach_livegang_rueckweg.sql einspielen (die Storage-Regeln nutzen pk_upload_offen).
-- Bezahlte, noch offene Freigaben gehen dabei verloren (Skons bleiben abgebucht, stehen aber im Ledger).
begin;
drop trigger if exists pk_upload_verbrauchen on storage.objects;
drop function if exists private.pk_upload_verbrauchen();
drop function if exists private.pk_upload_offen(text);
drop function if exists public.pk_upload_freigeben(text, integer);
drop table if exists public.pk_upload_freigaben;
commit;
