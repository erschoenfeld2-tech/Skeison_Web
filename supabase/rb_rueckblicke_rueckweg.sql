-- Rueckweg zu rb_rueckblicke.sql. Idempotent. Loescht alle Rueckblicke, Listen, Bild-Eintraege und gebuchten Scans
-- endgueltig. Die Bilder im Bucket rb-bilder loescht SQL nicht (Supabase erlaubt das nur ueber die Storage-API):
-- vorher im Dashboard unter Storage den Bucket leeren, dann laeuft auch das "delete from storage.buckets" unten durch.

drop policy if exists "Rueckblick-Bilder: eigener Ordner hochladen" on storage.objects;
drop policy if exists "Rueckblick-Bilder: eigener Ordner aendern" on storage.objects;
drop policy if exists "Rueckblick-Bilder: eigener Ordner loeschen" on storage.objects;
drop policy if exists "Rueckblick-Bilder: lesen wie die Rueckblicke" on storage.objects;
delete from storage.buckets where id = 'rb-bilder' and not exists (select 1 from storage.objects where bucket_id = 'rb-bilder');

drop function if exists public.rb_scan_zurueck(bigint);
drop function if exists public.rb_scan_buchen(uuid);
drop function if exists public.rb_freigabe(text, boolean);
drop function if exists public.rb_speichern(jsonb);
drop function if exists public.rb_view(uuid);

drop table if exists public.rb_scan;
drop table if exists public.rb_bild;
drop table if exists public.rb_eintrag;
drop table if exists public.rb_rueckblick;

drop function if exists private.rb_mein(uuid);
drop function if exists private.rb_anzahl(uuid);
drop function if exists private.rb_bilder_anzahl(uuid);
drop function if exists private.rb_bild_sichtbar(text);
drop function if exists private.rb_namen(uuid, uuid);
drop function if exists private.rb_darf(uuid, uuid);
drop function if exists private.rb_jahr();

alter table public.gp_profiles drop column if exists rb_sidekicks;
alter table public.gp_profiles drop column if exists rb_sichtbarkeit;
