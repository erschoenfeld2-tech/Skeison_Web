-- Skons: ERST NACH DEM LIVEGANG der neuen Seite einspielen (die alte Seite bucht keine Freigaben und wuerde sonst
-- beim Profilbild, bei Rueckblick-Bildern und bei der Namensaenderung scheitern).
-- 1) Hochladen in "avatars" und "rb-bilder" nur mit offener Freigabe (pk_upload_freigeben, 25 Skons je Bild).
-- 2) Namensaenderung nur mit offener Freigabe (pk_name_freigeben: erste gratis, danach 100 Skons).
-- Rueckweg: 4_pk_nach_livegang_rueckweg.sql (stellt die bisherigen Regeln wieder her)
begin;

drop policy if exists "Profilbilder: eigener Ordner hochladen" on storage.objects;
create policy "Profilbilder: eigener Ordner hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text and private.pk_upload_offen('avatars'));

drop policy if exists "Rueckblick-Bilder: eigener Ordner hochladen" on storage.objects;
create policy "Rueckblick-Bilder: eigener Ordner hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'rb-bilder' and (storage.foldername(name))[1] = (select auth.uid())::text and private.pk_upload_offen('rb-bilder'));

-- Name: ohne offene Freigabe kein neuer Name (Admins/Service ohne auth.uid() bleiben frei)
create or replace function private.pk_name_pruefen() returns trigger language plpgsql security definer set search_path = '' as $$
declare f bigint;
begin
  if new.name is not distinct from old.name or auth.uid() is null or auth.uid() <> new.id then return new; end if;
  select id into f from public.pk_name_freigaben where user_id = new.id and verbraucht_am is null order by id limit 1 for update;
  if f is null then raise exception 'name_kostet'; end if;
  update public.pk_name_freigaben set verbraucht_am = now() where id = f;
  return new;
end $$;

commit;
