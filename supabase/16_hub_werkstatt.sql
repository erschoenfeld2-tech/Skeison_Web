-- Neuer Hub: 3D-Werkstaetten (je Person Spruch, Links, Modelle) und mehr Angaben je Gaming-Profil.
-- Werkstaetten und Vorschauen sieht jeder (auch ohne Anmeldung). Die Originaldatei (STL/3MF) bekommt nur, wer angemeldet
-- ist UND beim Modell "Andere duerfen die Datei herunterladen" gesetzt ist (dazu Besitzer und Admin). Erzwungen wird das
-- hier und in den Storage-Regeln, nicht in der Seite. Die Drehansicht zeigt nur eine vereinfachte Vorschau-Geometrie.
-- Abwaertskompatibel: neue Tabellen, Funktionen, zwei private Buckets; hub_list bekommt nur zusaetzliche Felder.
-- Voraussetzungen: hub.sql, 15_gp_spiele_ausblenden.sql. Rueckweg: 16_hub_werkstatt_rueckweg.sql. NICHT live ohne Erics Ja.
-- Danach erst die Edge Functions (wl-account raeumt die neuen Buckets mit auf und scheitert ohne sie).
-- Laeuft in einem Rutsch und darf zweimal ausgefuehrt werden.
begin;

-- ---------------------------------------------------------------- Pruefungen
-- Nur Adressen der vier bekannten 3D-Seiten
create or replace function private.hub_url_ok(p text) returns boolean language sql immutable set search_path = '' as $$
  select p ~ '^https://(www\.)?(printables\.com|thingiverse\.com|makerworld\.com|cults3d\.com)/[^\s"''<>\\]*$' and char_length(p) <= 300;
$$;
create or replace function private.hub_links_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 4 then false
    else not exists (select 1 from jsonb_array_elements(p) e where jsonb_typeof(e) <> 'string' or private.hub_url_ok(e #>> '{}') is not true) end;
$$;

-- ---------------------------------------------------------------- Tabellen
create table if not exists public.hub_werkstatt (
  owner uuid primary key default auth.uid() references public.wl_profiles on delete cascade,
  spruch text not null default '' check (char_length(spruch) <= 160),
  links jsonb not null default '[]'::jsonb check (private.hub_links_ok(links)),
  created_at timestamptz not null default now()
);

create table if not exists public.hub_modell (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.wl_profiles on delete cascade,
  titel text not null check (char_length(btrim(titel)) between 1 and 80),
  url text check (private.hub_url_ok(url)),
  -- Vorschaubild der verlinkten Seite (nur deren Bildserver) oder selbst hochgeladen (bild, im Bucket hub-vorschau)
  bild_url text check (bild_url ~ '^https://(media\.printables\.com|cdn\.thingiverse\.com|makerworld\.bblmw\.com|files\.cults3d\.com|images\.cults3d\.com|fbi\.cults3d\.com)/[^\s"''<>\\]*$' and char_length(bild_url) <= 600),
  bild text unique check (bild ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  datei text unique check (datei ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(stl|3mf)$'),
  vorschau text unique check (vorschau ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.hv$'),
  eigenes boolean not null default false,
  download boolean not null default false,
  ausgeblendet boolean not null default false,
  created_at timestamptz not null default now(),
  check (url is not null or datei is not null),
  check ((datei is null) = (vorschau is null)),
  -- Pfade nur im eigenen Ordner: sonst liesse sich die Datei einer anderen Person zum Download freigeben
  check (split_part(datei, '/', 1) = owner::text),
  check (split_part(vorschau, '/', 1) = owner::text),
  check (split_part(bild, '/', 1) = owner::text)
);
create index if not exists hub_modell_owner on public.hub_modell (owner, created_at);

create table if not exists public.hub_meldung (
  modell_id uuid not null references public.hub_modell on delete cascade,
  melder uuid not null references public.wl_profiles on delete cascade,
  grund text not null default '' check (char_length(grund) <= 300),
  created_at timestamptz not null default now(),
  primary key (modell_id, melder)
);

-- Grenzen: 10 Dateien und 30 Eintraege je Person
create or replace function private.hub_modell_grenzen() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('hub_modell:' || new.owner::text));
  if tg_op = 'INSERT' and (select count(*) from public.hub_modell where owner = new.owner) >= 30 then raise exception 'zu_viele_modelle'; end if;
  if new.datei is not null and (select count(*) from public.hub_modell where owner = new.owner and datei is not null and id <> new.id) >= 10 then
    raise exception 'zu_viele_dateien';
  end if;
  return new;
end $$;
create or replace trigger hub_modell_grenzen before insert or update on public.hub_modell for each row execute function private.hub_modell_grenzen();

-- ---------------------------------------------------------------- RLS: direkt nur eigene Zeilen, andere lesen ueber Funktionen
alter table public.hub_werkstatt enable row level security;
alter table public.hub_modell enable row level security;
alter table public.hub_meldung enable row level security;
revoke all on public.hub_werkstatt, public.hub_modell, public.hub_meldung from anon, authenticated;
grant select, insert, update, delete on public.hub_werkstatt to authenticated;
-- "ausgeblendet" setzt nur der Admin (hub_admin_ausblenden)
grant select, delete on public.hub_modell to authenticated;
grant insert (id, owner, titel, url, bild_url, bild, datei, vorschau, eigenes, download) on public.hub_modell to authenticated;
grant update (titel, url, bild_url, bild, eigenes, download) on public.hub_modell to authenticated;

drop policy if exists "Werkstatt: nur eigene" on public.hub_werkstatt;
create policy "Werkstatt: nur eigene" on public.hub_werkstatt for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
drop policy if exists "Modelle: nur eigene lesen" on public.hub_modell;
create policy "Modelle: nur eigene lesen" on public.hub_modell for select to authenticated using (owner = (select auth.uid()));
drop policy if exists "Modelle: nur eigene anlegen" on public.hub_modell;
create policy "Modelle: nur eigene anlegen" on public.hub_modell for insert to authenticated with check (owner = (select auth.uid()));
drop policy if exists "Modelle: nur eigene aendern" on public.hub_modell;
create policy "Modelle: nur eigene aendern" on public.hub_modell for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
drop policy if exists "Modelle: nur eigene loeschen" on public.hub_modell;
create policy "Modelle: nur eigene loeschen" on public.hub_modell for delete to authenticated using (owner = (select auth.uid()));
-- hub_meldung: keine Regeln, nur ueber Funktionen

-- ---------------------------------------------------------------- Werkstaetten lesen (auch ohne Anmeldung)
create or replace function public.hub_werkstaetten() returns jsonb language sql stable security definer set search_path = '' as $$
  with ich as (select auth.uid() as id, coalesce(private.wl_is_admin(), false) as admin),
  m as (
    select h.*, h.owner = ich.id as mein, ich.admin,
      h.datei is not null and ich.id is not null and (h.owner = ich.id or ich.admin or (h.download and not h.ausgeblendet)) as ladbar
    from public.hub_modell h cross join ich
    where not h.ausgeblendet or h.owner = ich.id or ich.admin),
  p as (select owner from m union select owner from public.hub_werkstatt where spruch <> '' or links <> '[]'::jsonb
        union select owner from public.hub_werkstatt w, ich where w.owner = ich.id)
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color,
      'me', coalesce(w.id = (select id from ich), false),
      'spruch', coalesce(s.spruch, ''), 'links', coalesce(s.links, '[]'::jsonb),
      'modelle', coalesce((select jsonb_agg(jsonb_build_object(
          'id', m.id, 'titel', m.titel, 'url', m.url, 'bild_url', m.bild_url, 'bild', m.bild, 'vorschau', m.vorschau,
          'eigenes', m.eigenes, 'download', m.download, 'typ', split_part(m.datei, '.', 2),
          'datei', case when m.ladbar then m.datei end,
          'ausgeblendet', m.ausgeblendet,
          'meldungen', case when m.admin then (select coalesce(jsonb_agg(x.grund order by x.created_at), '[]'::jsonb) from public.hub_meldung x where x.modell_id = m.id) end
        ) order by m.created_at desc) from m where m.owner = w.id), '[]'::jsonb)
    ) order by coalesce(w.id = (select id from ich), false) desc,
      (select max(m.created_at) from m where m.owner = w.id) desc nulls last, w.name), '[]'::jsonb)
  from p join public.wl_profiles w on w.id = p.owner left join public.hub_werkstatt s on s.owner = p.owner;
$$;

create or replace function public.hub_melden(p_modell uuid, p_grund text default '') returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.hub_modell where id = p_modell and not ausgeblendet and owner <> me) then raise exception 'not_found'; end if;
  if (select count(*) from public.hub_meldung where melder = me) >= 30 then raise exception 'zu_viele'; end if;
  insert into public.hub_meldung (modell_id, melder, grund) values (p_modell, me, left(btrim(coalesce(p_grund, '')), 300))
    on conflict (modell_id, melder) do nothing;
end $$;

-- Admin: ausblenden oder wieder zeigen (wieder zeigen verwirft die Meldungen)
create or replace function public.hub_admin_ausblenden(p_modell uuid, p_aus boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.wl_is_admin(), false) then raise exception 'not_admin'; end if;
  update public.hub_modell set ausgeblendet = coalesce(p_aus, true) where id = p_modell;
  if not coalesce(p_aus, true) then delete from public.hub_meldung where modell_id = p_modell; end if;
end $$;

-- ---------------------------------------------------------------- Storage: zwei private Buckets
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('hub-modelle', 'hub-modelle', false, 20971520, array['model/stl','model/3mf']),
         ('hub-vorschau', 'hub-vorschau', false, 2097152, array['application/octet-stream','image/jpeg'])
  on conflict (id) do nothing;

-- Diese drei stehen in public, weil die Storage-Regeln sie auch als anon brauchen (anon hat kein Recht auf private)
create or replace function public.hub_vorschau_sichtbar(p_pfad text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hub_modell h where (h.vorschau = p_pfad or h.bild = p_pfad)
    and (not h.ausgeblendet or h.owner = auth.uid() or coalesce(private.wl_is_admin(), false)));
$$;
create or replace function public.hub_datei_sichtbar(p_pfad text) returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from public.hub_modell h where h.datei = p_pfad
    and (h.owner = auth.uid() or coalesce(private.wl_is_admin(), false) or (h.download and not h.ausgeblendet)));
$$;
create or replace function public.hub_dateien_frei(p_bucket text) returns boolean language sql stable security definer set search_path = '' as $$
  select (select count(*) from storage.objects o where o.bucket_id = p_bucket and (storage.foldername(o.name))[1] = auth.uid()::text)
    < case p_bucket when 'hub-modelle' then 10 else 60 end;
$$;

-- Kein Aendern (update): ueberschreiben geht nicht, nur loeschen und neu hochladen
drop policy if exists "Hub-Modelle: eigener Ordner hochladen" on storage.objects;
create policy "Hub-Modelle: eigener Ordner hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'hub-modelle' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(stl|3mf)$'
    and (storage.foldername(name))[1] = (select auth.uid())::text and public.hub_dateien_frei('hub-modelle'));
drop policy if exists "Hub-Modelle: eigener Ordner loeschen" on storage.objects;
create policy "Hub-Modelle: eigener Ordner loeschen" on storage.objects for delete to authenticated
  using (bucket_id = 'hub-modelle' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.wl_is_admin())));
drop policy if exists "Hub-Modelle: laden nur mit Freigabe" on storage.objects;
create policy "Hub-Modelle: laden nur mit Freigabe" on storage.objects for select to authenticated
  using (bucket_id = 'hub-modelle' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.hub_datei_sichtbar(name)));

drop policy if exists "Hub-Vorschau: eigener Ordner hochladen" on storage.objects;
create policy "Hub-Vorschau: eigener Ordner hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'hub-vorschau' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(hv|jpg)$'
    and (storage.foldername(name))[1] = (select auth.uid())::text and public.hub_dateien_frei('hub-vorschau'));
drop policy if exists "Hub-Vorschau: eigener Ordner loeschen" on storage.objects;
create policy "Hub-Vorschau: eigener Ordner loeschen" on storage.objects for delete to authenticated
  using (bucket_id = 'hub-vorschau' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.wl_is_admin())));
drop policy if exists "Hub-Vorschau: sichtbar" on storage.objects;
create policy "Hub-Vorschau: sichtbar" on storage.objects for select to anon, authenticated
  using (bucket_id = 'hub-vorschau' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.hub_vorschau_sichtbar(name)));

-- ---------------------------------------------------------------- Gaming: zusaetzliche Angaben je Profil im Hub
-- Das Kontodatum bleibt privat (die Karte nennt "im Hub seit" aus hub_list). oft: meistgespieltes bzw. gerade oft gespieltes Steam-Spiel; erfolge: die drei seltensten.
-- Nur oeffentlich Freigegebenes, ausgeblendete Spiele nie.
create or replace function private.hub_extra(p uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l jsonb := private.gp_ohne(p); steam_offen boolean; stats_offen boolean; oft jsonb; erfolge jsonb := '[]'::jsonb;
begin
  select coalesce(g.audience->>'steam' = 'public', false), coalesce(g.audience->>'stats' = 'public', false)
    into steam_offen, stats_offen from public.gp_profiles g where g.id = p;
  if steam_offen and stats_offen then
    with c as (select c.data from public.gp_cache c join public.gp_accounts a on a.owner = c.owner and a.kind = c.kind
      where c.owner = p and split_part(c.kind, '-', 1) = 'steam' and a.audience = 'public' and a.in_sidebar),
    s as (
      select 1 as art, e->>'name' as name, (e->>'recent')::numeric as h from c
        cross join lateral jsonb_array_elements(case when jsonb_typeof(c.data->'recent') = 'array' then c.data->'recent' else '[]'::jsonb end) e
        where private.gp_ohne_w(l, e->>'appid', e->>'name') !~ '[az]'
          and not exists (select 1 from public.gp_custom_games g where g.owner = p and g.appid::text = e->>'appid' and g.audience <> 'public') and (e->>'recent')::numeric > 0
      union all
      select 2, e->>'name', (e->>'hours')::numeric from c
        cross join lateral jsonb_array_elements(case when jsonb_typeof(c.data->'library') = 'array' then c.data->'library' else '[]'::jsonb end) e
        where private.gp_ohne_w(l, e->>'appid', e->>'name') !~ '[az]'
          and not exists (select 1 from public.gp_custom_games g where g.owner = p and g.appid::text = e->>'appid' and g.audience <> 'public') and (e->>'hours')::numeric > 0)
    select jsonb_build_object('name', s.name, 'wie', case s.art when 1 then 'gerade' else 'meist' end) into oft from s order by s.art, s.h desc limit 1;
  end if;
  if steam_offen and exists (select 1 from public.gp_accounts a where a.owner = p and a.kind = 'steam' and a.audience = 'public' and a.in_sidebar) then
    select coalesce(jsonb_agg(x order by (x->>'p')::numeric, x->>'n'), '[]'::jsonb) into erfolge from (
      select jsonb_build_object('n', e->>'n', 'p', (e->>'p')::numeric, 'spiel', c.data->>'game', 'done', c.data->'done', 'total', c.data->'total') as x
      from public.gp_cache c
        cross join lateral jsonb_array_elements(case when jsonb_typeof(c.data->'list') = 'array' then c.data->'list' else '[]'::jsonb end) e
      where c.owner = p and c.kind ~ '^ach:[0-9]{1,9}$'
        -- nur Spiele, die oeffentlich zu sehen sind: Lieblingsspiel oder oeffentlicher eigener Reiter, kein nicht-oeffentlicher
        and (exists (select 1 from public.gp_steam_favs f where f.owner = p and f.appid = substr(c.kind, 5)::int)
          or exists (select 1 from public.gp_custom_games g where g.owner = p and g.appid = substr(c.kind, 5)::int and g.audience = 'public'))
        and not exists (select 1 from public.gp_custom_games g where g.owner = p and g.appid = substr(c.kind, 5)::int and g.audience <> 'public')
        and private.gp_ohne_w(l, substr(c.kind, 5), c.data->>'game') !~ 'a'
        and e->>'done' = 'true' and jsonb_typeof(e->'p') = 'number'
      order by (e->>'p')::numeric, e->>'n' limit 3) t;
  end if;
  return jsonb_build_object('oft', oft, 'erfolge', erfolge);
end $$;

create or replace function public.hub_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.gp_ohne_karte(x) || private.hub_extra((x->>'id')::uuid)
    order by (private.gp_ohne_karte(x)->>'hours')::numeric desc nulls last, x->>'name'), '[]'::jsonb)
  from jsonb_array_elements(private.hub_list_basis()) x;
$$;

-- ---------------------------------------------------------------- Rechte
revoke all on function private.hub_url_ok(text), private.hub_links_ok(jsonb), private.hub_modell_grenzen(), private.hub_extra(uuid) from public, anon, authenticated;
-- Die check-Regeln laufen mit den Rechten des Schreibenden
grant execute on function private.hub_url_ok(text), private.hub_links_ok(jsonb) to authenticated;
grant execute on function private.wl_is_admin() to authenticated;
revoke all on function public.hub_werkstaetten(), public.hub_melden(uuid, text), public.hub_admin_ausblenden(uuid, boolean),
  public.hub_vorschau_sichtbar(text), public.hub_datei_sichtbar(text), public.hub_dateien_frei(text) from public, anon, authenticated;
grant execute on function public.hub_werkstaetten(), public.hub_vorschau_sichtbar(text) to anon, authenticated;
grant execute on function public.hub_melden(uuid, text), public.hub_admin_ausblenden(uuid, boolean),
  public.hub_datei_sichtbar(text), public.hub_dateien_frei(text) to authenticated;

commit;
