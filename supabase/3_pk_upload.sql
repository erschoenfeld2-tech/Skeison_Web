-- Skons: Bild-Upload kostet ab dem ersten Bild 25 Skons (Profilbild "avatars", Rueckblick-Bilder "rb-bilder").
-- Kartenscans in Games ("sc-photos") bleiben frei. Einspielen nach 2_pk_katalog.sql, VOR der Seite.
-- Ablauf: Seite ruft pk_upload_freigeben(bucket, anzahl) -> bucht je Bild eine Freigabe (25 Skons).
-- Ein Trigger auf storage.objects verbraucht beim Hochladen eine offene Freigabe.
-- Diese Datei aendert die Storage-Regeln NICHT (alte Seite laedt weiter hoch). Pflicht kommt mit 4_pk_nach_livegang.sql.
-- Rueckweg: 3_pk_upload_rueckweg.sql
begin;

create table if not exists public.pk_upload_freigaben (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  bucket text not null check (bucket in ('avatars', 'rb-bilder')),
  created_at timestamptz not null default now(),
  verbraucht_am timestamptz,
  objekt text
);
create index if not exists pk_upload_freigaben_offen on public.pk_upload_freigaben (user_id, bucket) where verbraucht_am is null;
alter table public.pk_upload_freigaben enable row level security;
revoke all on public.pk_upload_freigaben from anon, authenticated;
grant select on public.pk_upload_freigaben to authenticated;
drop policy if exists "Skons: eigene Upload-Freigaben" on public.pk_upload_freigaben;
create policy "Skons: eigene Upload-Freigaben" on public.pk_upload_freigaben for select to authenticated using (user_id = (select auth.uid()));

-- Freigaben fuer p_anzahl Bilder. Offene (bezahlte, noch nicht benutzte) Freigaben werden zuerst genommen.
create or replace function public.pk_upload_freigeben(p_bucket text, p_anzahl integer default 1) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); w public.pk_wallet; offen int; neu int; kosten int;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_bucket not in ('avatars', 'rb-bilder') then raise exception 'bucket'; end if;
  if p_anzahl is null or p_anzahl not between 1 and 10 then raise exception 'anzahl'; end if;
  perform private.pk_wallet_sicher(me);
  select * into w from public.pk_wallet where user_id = me for update;
  select count(*) into offen from public.pk_upload_freigaben where user_id = me and bucket = p_bucket and verbraucht_am is null;
  neu := greatest(p_anzahl - offen, 0);
  kosten := neu * 25;
  if neu > 0 then
    perform private.pk_tempo(me);
    if w.stand < kosten then raise exception 'zu_wenig'; end if;
    update public.pk_wallet set stand = stand - kosten where user_id = me returning * into w;
    insert into public.pk_ledger (user_id, betrag, grund, notiz) values (me, -kosten, 'upload', p_bucket || ' x' || neu);
    insert into public.pk_upload_freigaben (user_id, bucket) select me, p_bucket from generate_series(1, neu);
  end if;
  return jsonb_build_object('kosten', kosten, 'offen', offen + neu, 'stand', w.stand);
end $$;
revoke all on function public.pk_upload_freigeben(text, integer) from public, anon;
grant execute on function public.pk_upload_freigeben(text, integer) to authenticated;

-- Offene Freigabe vorhanden? (fuer die Storage-Regel in 4_pk_nach_livegang.sql)
create or replace function private.pk_upload_offen(p_bucket text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pk_upload_freigaben where user_id = auth.uid() and bucket = p_bucket and verbraucht_am is null);
$$;
revoke all on function private.pk_upload_offen(text) from public, anon;
grant execute on function private.pk_upload_offen(text) to authenticated;

-- Beim Hochladen eine offene Freigabe verbrauchen (ohne offene Freigabe passiert hier nichts; die Pflicht steht in der Storage-Regel)
create or replace function private.pk_upload_verbrauchen() returns trigger language plpgsql security definer set search_path = '' as $$
declare f bigint; u uuid;
begin
  if new.bucket_id not in ('avatars', 'rb-bilder') then return new; end if;
  u := coalesce(new.owner, auth.uid());
  if u is null then return new; end if;
  select id into f from public.pk_upload_freigaben where user_id = u and bucket = new.bucket_id and verbraucht_am is null order by id limit 1 for update skip locked;
  if f is not null then update public.pk_upload_freigaben set verbraucht_am = now(), objekt = left(new.name, 300) where id = f; end if;
  return new;
end $$;
revoke all on function private.pk_upload_verbrauchen() from public, anon, authenticated;
drop trigger if exists pk_upload_verbrauchen on storage.objects;
create trigger pk_upload_verbrauchen after insert on storage.objects for each row execute function private.pk_upload_verbrauchen();

commit;
