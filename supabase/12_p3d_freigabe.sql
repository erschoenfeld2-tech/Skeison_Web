-- 3D-Druck nur noch fuer angemeldete Konten, die ein Admin freigegeben hat.
-- Wirkt sofort nach dem Einspielen: Ohne Freigabe nimmt die Datenbank keinen Auftrag mehr an, auch von der alten Seite nicht.
-- Mehrfach ausfuehrbar. Rueckweg: 12_p3d_freigabe_rueckweg.sql

-- Anfragen und Freigaben: offen (wartet), frei, abgelehnt
create table if not exists private.p3d_freigaben (
  user_id uuid primary key references public.wl_profiles on delete cascade,
  status text not null default 'offen' check (status in ('offen', 'frei', 'abgelehnt')),
  nachricht text not null default '' check (char_length(nachricht) <= 300),
  angefragt_am timestamptz not null default now(),
  entschieden_am timestamptz,
  entschieden_von uuid references public.wl_profiles on delete set null
);
alter table private.p3d_freigaben enable row level security;
revoke all on private.p3d_freigaben from public, anon, authenticated;

-- Auftraege gehoeren jetzt einem Konto (geloeschtes Konto: Auftrag geht mit)
alter table private.p3d_jobs add column if not exists user_id uuid references public.wl_profiles on delete cascade;
create index if not exists p3d_jobs_user on private.p3d_jobs (user_id, created_at);

create or replace function private.p3d_darf(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and (
    exists (select 1 from public.wl_admins a where a.user_id = p_user)
    or exists (select 1 from private.p3d_freigaben f where f.user_id = p_user and f.status = 'frei'));
$$;

-- Eigener Stand fuer die Seite: keine | offen | frei | abgelehnt
create or replace function public.p3d_freigabe() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status', case when private.p3d_darf(auth.uid()) then 'frei'
      else coalesce((select f.status from private.p3d_freigaben f where f.user_id = auth.uid()), 'keine') end,
    'admin', private.wl_is_admin());
$$;

-- Freigabe anfragen (einmal; eine Ablehnung laesst sich nicht wegklicken)
create or replace function public.p3d_freigabe_anfragen(p_nachricht text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if private.p3d_darf(me) then return 'frei'; end if;
  insert into private.p3d_freigaben (user_id, nachricht) values (me, left(btrim(coalesce(p_nachricht, '')), 300))
  on conflict (user_id) do update set nachricht = excluded.nachricht where private.p3d_freigaben.status = 'offen';
  return (select f.status from private.p3d_freigaben f where f.user_id = me);
end $$;

-- Admin: alle Anfragen und Freigaben
create or replace function public.p3d_freigaben_liste()
returns table (user_id uuid, name text, code text, avatar text, color text, status text, nachricht text, angefragt_am timestamptz, entschieden_am timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.wl_is_admin() then raise exception 'not_admin'; end if;
  return query
  select p.id, p.name, p.code, p.avatar, p.color, f.status, f.nachricht, f.angefragt_am, f.entschieden_am
  from private.p3d_freigaben f join public.wl_profiles p on p.id = f.user_id
  order by (f.status = 'offen') desc, f.angefragt_am desc;
end $$;

-- Admin: freigeben oder ablehnen, auch ohne vorherige Anfrage. Beim Entzug fallen wartende Auftraege weg.
create or replace function public.p3d_freigabe_setzen(p_user uuid, p_frei boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.wl_is_admin() then raise exception 'not_admin'; end if;
  insert into private.p3d_freigaben (user_id, status, entschieden_am, entschieden_von)
  values (p_user, case when p_frei then 'frei' else 'abgelehnt' end, now(), auth.uid())
  on conflict (user_id) do update set status = excluded.status, entschieden_am = excluded.entschieden_am, entschieden_von = excluded.entschieden_von;
  if not coalesce(p_frei, false) then
    delete from private.p3d_jobs j where j.user_id = p_user and j.state = 'queued';
  end if;
end $$;

-- Auftrag anlegen: gleiche Signatur wie bisher. anon darf weiter aufrufen, bekommt aber nur die verstaendliche Meldung
-- (die alte Seite schickt keine Anmeldung mit). Das Tageslimit zaehlt je Konto statt je IP; die IP wird nicht mehr gespeichert.
create or replace function public.p3d_create_job(
  p_description text, p_size_mm real, p_size_user boolean, p_flat_base boolean,
  p_images jsonb default '[]', p_code text default '', p_settings jsonb default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  w private.p3d_worker;
  jid uuid;
  img jsonb;
  n int := 0;
  vorlage text;
begin
  if me is null then raise exception 'Der 3D-Druck ist nur für freigegebene Konten. Bitte melde dich an.'; end if;
  if not private.p3d_darf(me) then raise exception 'Dein Konto ist für den 3D-Druck noch nicht freigegeben.'; end if;
  select * into w from private.p3d_worker where id = 1;
  if w.last_seen is null then
    raise exception 'Der 3D-Druck ist noch nicht eingerichtet.';
  end if;
  if w.access_code <> '' and coalesce(p_code, '') <> w.access_code then
    raise exception 'Zugangscode fehlt oder ist falsch.';
  end if;
  p_description := btrim(coalesce(p_description, ''));
  p_images := coalesce(p_images, '[]');
  p_settings := coalesce(p_settings, '{}');
  if jsonb_typeof(p_images) <> 'array' then raise exception 'Fotos fehlerhaft.'; end if;
  if jsonb_typeof(p_settings) <> 'object' or pg_column_size(p_settings) > 2048 then
    raise exception 'Druckeinstellungen fehlerhaft.';
  end if;
  if p_description = '' and jsonb_array_length(p_images) = 0 then
    raise exception 'Bitte eine Beschreibung eingeben oder ein Foto hochladen.';
  end if;
  if jsonb_array_length(p_images) > 4 then raise exception 'Maximal 4 Fotos.'; end if;
  if char_length(p_description) > 2000 then raise exception 'Die Beschreibung ist zu lang (max. 2000 Zeichen).'; end if;
  -- Weiterbearbeiten nur auf Basis eigener Modelle
  vorlage := coalesce(p_settings->>'parent', '');
  if vorlage <> '' and not exists (select 1 from private.p3d_jobs j where j.id::text = vorlage and j.user_id = me) then
    raise exception 'Dieses Modell gibt es nicht mehr. Bitte erstelle ein neues.';
  end if;

  perform pg_advisory_xact_lock(hashtext('p3d_create_job'));
  if (select count(*) from private.p3d_jobs where state = 'queued') >= 20 then
    raise exception 'Die Warteschlange ist voll. Bitte später nochmal versuchen.';
  end if;
  if (select count(*) from private.p3d_jobs where created_at > now() - interval '24 hours') >= w.per_day then
    raise exception 'Für heute sind alle Modelle vergeben. Bitte morgen nochmal versuchen.';
  end if;
  if (select count(*) from private.p3d_jobs where user_id = me and created_at > now() - interval '24 hours') >= w.per_ip then
    raise exception 'Tageslimit erreicht (% Modelle pro Tag).', w.per_ip;
  end if;

  insert into private.p3d_jobs (user_id, description, size_mm, size_user, flat_base, image_count, settings)
  values (me, p_description, greatest(10, least(300, coalesce(p_size_mm, 80))), coalesce(p_size_user, false),
          coalesce(p_flat_base, true), jsonb_array_length(p_images), p_settings)
  returning id into jid;
  for img in select * from jsonb_array_elements(p_images) loop
    insert into private.p3d_images (job_id, n, mime, data) values (jid, n, img->>'mime', img->>'data');
    n := n + 1;
  end loop;
  return jid;
end $$;

-- Auftrag lesen: nur der Besitzer
create or replace function public.p3d_get_job(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', j.id, 'state', j.state, 'stage', j.stage, 'progress', j.progress, 'message', j.message,
    'name', j.name, 'hint', j.hint, 'result', j.result, 'files', j.files,
    'position', case when j.state = 'queued' then
      (select count(*) from private.p3d_jobs q where q.state in ('queued','running') and q.created_at < j.created_at) end)
  from private.p3d_jobs j where j.id = p_id and j.user_id = auth.uid();
$$;

-- Der Worker bekommt nur Auftraege freigegebener Konten; die Konto-ID bleibt in der Datenbank
create or replace function public.p3d_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j private.p3d_jobs;
begin
  select * into j from private.p3d_jobs q where q.state = 'queued' and private.p3d_darf(q.user_id)
    order by q.created_at limit 1 for update skip locked;
  if not found then return null; end if;
  update private.p3d_jobs set state = 'running', message = 'Wird gestartet', updated_at = now() where id = j.id;
  return to_jsonb(j) - 'ip_hash' - 'user_id' || jsonb_build_object('images',
    coalesce((select jsonb_agg(jsonb_build_object('mime', i.mime, 'data', i.data) order by i.n)
              from private.p3d_images i where i.job_id = j.id), '[]'));
end $$;

-- Was noch ohne Konto wartet, wird nicht mehr gebaut
delete from private.p3d_images i using private.p3d_jobs j where i.job_id = j.id and j.user_id is null and j.state = 'queued';
update private.p3d_jobs set state = 'error', message = 'Der 3D-Druck ist jetzt nur für freigegebene Konten.', updated_at = now()
  where user_id is null and state = 'queued';

revoke all on function private.p3d_darf(uuid) from public, anon, authenticated;
revoke all on function public.p3d_freigabe(), public.p3d_freigabe_anfragen(text), public.p3d_freigaben_liste(),
  public.p3d_freigabe_setzen(uuid, boolean), public.p3d_get_job(uuid), public.p3d_claim() from public, anon, authenticated;
grant execute on function public.p3d_freigabe(), public.p3d_freigabe_anfragen(text), public.p3d_freigaben_liste(),
  public.p3d_freigabe_setzen(uuid, boolean) to authenticated;
-- anon bekommt mit p3d_get_job nie eine Zeile (auth.uid() ist leer); die alte Seite zeigt dann einfach das leere Formular
grant execute on function public.p3d_get_job(uuid) to anon, authenticated;
grant execute on function public.p3d_claim() to service_role;
