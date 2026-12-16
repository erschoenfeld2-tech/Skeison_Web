-- Rueckweg zu 4_pk_nach_livegang.sql: Hochladen und Namensaenderung wieder ohne Freigabe (Stand vor Skons-Pflicht).
begin;

drop policy if exists "Profilbilder: eigener Ordner hochladen" on storage.objects;
create policy "Profilbilder: eigener Ordner hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Rueckblick-Bilder: eigener Ordner hochladen" on storage.objects;
create policy "Rueckblick-Bilder: eigener Ordner hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'rb-bilder' and (storage.foldername(name))[1] = (select auth.uid())::text);

create or replace function private.pk_name_pruefen() returns trigger language plpgsql security definer set search_path = '' as $$
declare f bigint;
begin
  if new.name is not distinct from old.name or auth.uid() is null or auth.uid() <> new.id then return new; end if;
  select id into f from public.pk_name_freigaben where user_id = new.id and verbraucht_am is null order by id limit 1 for update;
  if f is not null then update public.pk_name_freigaben set verbraucht_am = now() where id = f; end if;
  return new;
end $$;

commit;
