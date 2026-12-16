-- Rueckweg zu 1_pk_grundlage.sql: Skons komplett entfernen (alle Kontostaende, Buchungen, Besitz).
-- Reihenfolge: 4_pk_nach_livegang_rueckweg.sql, 3_pk_upload_rueckweg.sql, dann diese Datei.
begin;
drop trigger if exists pk_name_pruefen on public.wl_profiles;
drop trigger if exists pk_geburtstag_merken on public.wl_profile_private;

drop function if exists public.pk_status();
drop function if exists public.pk_abholen();
drop function if exists public.pk_kaufen(text);
drop function if exists public.pk_ziehen(integer, boolean);
drop function if exists public.pk_anlegen(text, text);
drop function if exists public.pk_name_freigeben();
drop function if exists public.pk_kosmetik(uuid[]);
drop function if exists public.pk_admin_buchen(uuid, integer, text);

drop trigger if exists pk_ledger_schutz on public.pk_ledger;
drop table if exists public.pk_equipped, public.pk_inventory, public.pk_pulls, public.pk_ledger, public.pk_wallet,
  public.pk_name_freigaben, public.pk_geburtstag_stand, public.pk_specials, public.pk_chancen;
drop function if exists private.pk_item_jetzt(public.pk_items, date);
drop table if exists public.pk_items;

drop function if exists private.pk_heute();
drop function if exists private.pk_ostern(integer);
drop function if exists private.pk_zufall(integer);
drop function if exists private.pk_wallet_sicher(uuid);
drop function if exists private.pk_tempo(uuid);
drop function if exists private.pk_special(uuid, date);
drop function if exists private.pk_abholen_am(uuid, date);
drop function if exists private.pk_sichtbar(uuid, uuid);
drop function if exists private.pk_geburtstag_merken();
drop function if exists private.pk_name_pruefen();
drop function if exists private.pk_ledger_schutz();
commit;
