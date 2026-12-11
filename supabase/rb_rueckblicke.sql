-- Rueckblicke (Wrapped-Tracker) im Gaming-Profil: Jahresrueckblicke von Spotify, Discord, Twitch, YouTube, Steam,
-- PlayStation, Xbox, Nintendo und Sonstigem sammeln und ueber die Jahre vergleichen. Eingabe von Hand oder per Bild
-- (Edge Function rb-auslesen liest Screenshots aus, gespeichert wird erst nach "Uebernehmen" im Browser).
-- Die Bilder bleiben als Datensatz und Erinnerung im privaten Bucket rb-bilder (<user_id>/<ordner>/<n>.jpg) und
-- erscheinen gerahmt in der "Ausstellung" (site/gaming/rueckblicke/).
--
-- Freigabe (neu in gp_profiles): rb_sichtbarkeit privat | freunde | bekannte, rb_sidekicks (Discord-Sidekicks und
-- Bilder mit Namen zeigen, Standard aus). Freunde/Bekannte wie ueberall: wl_friendships (level friend/known,
-- freunde_bekannte_v2.sql). "freunde" = Stufe Freund, "bekannte" = Freunde und Bekannte.
-- Fremde lesen nur ueber rb_view (security definer); die Tabellen selbst zeigen jedem nur die eigenen Zeilen.
-- Scan-Limit: 10 je Person und Kalenderjahr (deutsche Zeit); gebucht nur von der Edge Function (Service-Role).
--
-- Abwaertskompatibel: nur neue Spalten, Tabellen, Funktionen, ein Bucket und Storage-Policies; der alte Code merkt nichts.
-- Voraussetzungen: gaming.sql, freunde_bekannte_v2.sql. Rueckweg: rb_rueckblicke_rueckweg.sql. NICHT live ohne Erics Ja.

-- ---------------------------------------------------------------- Freigabe im Gaming-Profil
alter table public.gp_profiles add column if not exists rb_sichtbarkeit text not null default 'privat'
  check (rb_sichtbarkeit in ('privat','freunde','bekannte'));
alter table public.gp_profiles add column if not exists rb_sidekicks boolean not null default false;

-- ---------------------------------------------------------------- Tabellen
-- Ein Rueckblick je Person, Dienst und Jahr. werte: weitere Kennzahlen [{ "l": "Nachrichten", "v": "12.345" }, ...]
create table public.rb_rueckblick (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.wl_profiles on delete cascade,
  dienst text not null check (dienst in ('spotify','discord','twitch','youtube','steam','playstation','xbox','nintendo','sonstiges')),
  jahr int not null check (jahr between 2005 and 2100),
  minuten int check (minuten between 0 and 1000000),
  titel text not null default '' check (char_length(titel) <= 60),   -- bei "sonstiges": Name des Dienstes
  werte jsonb not null default '[]'::jsonb check (jsonb_typeof(werte) = 'array' and jsonb_array_length(werte) <= 24 and pg_column_size(werte) <= 8000),
  quelle text not null default 'manuell' check (quelle in ('manuell','scan')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, dienst, jahr)
);
create index rb_rueckblick_user on public.rb_rueckblick (user_id, jahr);

-- Listen eines Rueckblicks (Top-Kuenstler, Songs, Genres, Discord-Sidekicks, Kanaele, Server, Spiele); rang 1 = oben
create table public.rb_eintrag (
  rueckblick_id uuid not null references public.rb_rueckblick on delete cascade,
  art text not null check (art in ('kuenstler','song','genre','sidekick','kanal','server','spiel')),
  rang int not null check (rang between 1 and 20),
  name text not null check (char_length(name) between 1 and 120),
  wert text not null default '' check (char_length(wert) <= 40),   -- z. B. "1.204 Min." oder "312 Std."
  primary key (rueckblick_id, art, rang)
);

-- Bilder (Screenshots) eines Rueckblicks; pfad im Bucket rb-bilder, immer im eigenen Ordner
create table public.rb_bild (
  id uuid primary key default gen_random_uuid(),
  rueckblick_id uuid not null references public.rb_rueckblick on delete cascade,
  user_id uuid not null default auth.uid() references public.wl_profiles on delete cascade,
  pfad text not null unique check (pfad ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9]{1,2}-[a-z0-9]{4,12}\.(jpg|png|webp)$'),
  reihenfolge int not null default 0 check (reihenfolge between 0 and 99),
  enthaelt_namen boolean not null default false,
  created_at timestamptz not null default now(),
  check (split_part(pfad, '/', 1) = user_id::text)
);
create index rb_bild_rueckblick on public.rb_bild (rueckblick_id, reihenfolge);

-- Gebuchte Scans (fuer das Limit); schreibt nur die Edge Function
create table public.rb_scan (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.wl_profiles on delete cascade,
  jahr int not null,
  zeitpunkt timestamptz not null default now()
);
create index rb_scan_user on public.rb_scan (user_id, jahr);

-- ---------------------------------------------------------------- Wer darf was sehen?
-- Darf p_viewer die Rueckblicke von p_owner sehen?
create function private.rb_darf(p_owner uuid, p_viewer uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_owner is null or p_viewer is null then false
    when p_owner = p_viewer then true
    else coalesce((select case g.rb_sichtbarkeit
        when 'freunde' then private.wl_is_friend_level(p_owner, p_viewer)
        when 'bekannte' then private.wl_are_friends(p_owner, p_viewer)
        else false end
      from public.gp_profiles g where g.id = p_owner), false)
  end;
$$;
-- Darf p_viewer auch Namen sehen (Discord-Sidekicks, Bilder mit Namen)?
create function private.rb_namen(p_owner uuid, p_viewer uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_owner = p_viewer or (private.rb_darf(p_owner, p_viewer)
    and coalesce((select g.rb_sidekicks from public.gp_profiles g where g.id = p_owner), false));
$$;
-- Darf der aktuelle Nutzer dieses Bild (Storage-Pfad) laden?
create function private.rb_bild_sichtbar(p_pfad text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rb_bild b where b.pfad = p_pfad
    and private.rb_darf(b.user_id, auth.uid()) and (not b.enthaelt_namen or private.rb_namen(b.user_id, auth.uid())));
$$;
-- Aktuelles Kalenderjahr in deutscher Zeit
create function private.rb_jahr() returns int language sql stable set search_path = '' as $$
  select extract(year from (now() at time zone 'Europe/Berlin'))::int;
$$;

-- ---------------------------------------------------------------- RLS: nur eigene Zeilen
alter table public.rb_rueckblick enable row level security;
alter table public.rb_eintrag enable row level security;
alter table public.rb_bild enable row level security;
alter table public.rb_scan enable row level security;
revoke all on public.rb_rueckblick, public.rb_eintrag, public.rb_bild, public.rb_scan from anon, authenticated;
grant select, insert, update, delete on public.rb_rueckblick, public.rb_eintrag, public.rb_bild to authenticated;
grant select on public.rb_scan to authenticated;

create policy "Rueckblicke: eigene lesen" on public.rb_rueckblick for select to authenticated using (user_id = (select auth.uid()));
-- Zaehlen ueber security-definer-Funktionen: eine Policy, die ihre eigene Tabelle abfragt, endet in
-- "infinite recursion detected in policy"
create function private.rb_anzahl(p_user uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.rb_rueckblick where user_id = p_user;
$$;
create function private.rb_bilder_anzahl(p_id uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.rb_bild where rueckblick_id = p_id;
$$;
create policy "Rueckblicke: eigene anlegen (max. 120)" on public.rb_rueckblick for insert to authenticated
  with check (user_id = (select auth.uid()) and private.rb_anzahl((select auth.uid())) < 120);
create policy "Rueckblicke: eigene aendern" on public.rb_rueckblick for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Rueckblicke: eigene loeschen" on public.rb_rueckblick for delete to authenticated using (user_id = (select auth.uid()));

create function private.rb_mein(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rb_rueckblick r where r.id = p_id and r.user_id = auth.uid());
$$;
create policy "Rueckblick-Listen: eigene lesen" on public.rb_eintrag for select to authenticated using (private.rb_mein(rueckblick_id));
create policy "Rueckblick-Listen: eigene anlegen" on public.rb_eintrag for insert to authenticated with check (private.rb_mein(rueckblick_id));
create policy "Rueckblick-Listen: eigene aendern" on public.rb_eintrag for update to authenticated
  using (private.rb_mein(rueckblick_id)) with check (private.rb_mein(rueckblick_id));
create policy "Rueckblick-Listen: eigene loeschen" on public.rb_eintrag for delete to authenticated using (private.rb_mein(rueckblick_id));

create policy "Rueckblick-Bilder: eigene lesen" on public.rb_bild for select to authenticated using (user_id = (select auth.uid()));
create policy "Rueckblick-Bilder: eigene anlegen (max. 12 je Rueckblick)" on public.rb_bild for insert to authenticated
  with check (user_id = (select auth.uid()) and private.rb_mein(rueckblick_id)
    and private.rb_bilder_anzahl(rueckblick_id) < 12);
create policy "Rueckblick-Bilder: eigene aendern" on public.rb_bild for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and private.rb_mein(rueckblick_id));
create policy "Rueckblick-Bilder: eigene loeschen" on public.rb_bild for delete to authenticated using (user_id = (select auth.uid()));

create policy "Scans: eigene lesen" on public.rb_scan for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- Funktionen fuer die Seite
-- Rueckblicke einer Person, so wie ich sie sehen darf. Ohne Freigabe: Fehler no_access.
-- { mine, owner, sichtbarkeit, sidekicks, namen, rueckblicke: [{ id, dienst, jahr, minuten, titel, werte, quelle,
--   eintraege: [{ art, rang, name, wert }], bilder: [{ id, pfad, reihenfolge, enthaelt_namen }] }], scans: { jahr, genutzt, limit } }
create function public.rb_view(p_user uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid(); o uuid := coalesce(p_user, auth.uid()); n boolean; g public.gp_profiles%rowtype;
begin
  if v is null then raise exception 'not_authenticated'; end if;
  if not private.rb_darf(o, v) then raise exception 'no_access'; end if;
  n := private.rb_namen(o, v);
  select * into g from public.gp_profiles where id = o;
  return jsonb_build_object(
    'mine', o = v,
    'owner', (select jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color) from public.wl_profiles w where w.id = o),
    'sichtbarkeit', coalesce(g.rb_sichtbarkeit, 'privat'),
    'sidekicks', coalesce(g.rb_sidekicks, false),
    'namen', n,
    'rueckblicke', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'dienst', r.dienst, 'jahr', r.jahr, 'minuten', r.minuten, 'titel', r.titel, 'werte', r.werte, 'quelle', r.quelle,
        'eintraege', coalesce((select jsonb_agg(jsonb_build_object('art', e.art, 'rang', e.rang, 'name', e.name, 'wert', e.wert) order by e.art, e.rang)
          from public.rb_eintrag e where e.rueckblick_id = r.id and (n or e.art <> 'sidekick')), '[]'::jsonb),
        'bilder', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'pfad', b.pfad, 'reihenfolge', b.reihenfolge, 'enthaelt_namen', b.enthaelt_namen) order by b.reihenfolge, b.created_at)
          from public.rb_bild b where b.rueckblick_id = r.id and (n or not b.enthaelt_namen)), '[]'::jsonb)
      ) order by r.jahr desc, r.dienst) from public.rb_rueckblick r where r.user_id = o), '[]'::jsonb),
    'scans', case when o = v then jsonb_build_object('jahr', private.rb_jahr(), 'limit', 10,
      'genutzt', (select count(*) from public.rb_scan s where s.user_id = v and s.jahr = private.rb_jahr())) end
  );
end $$;

-- Speichern nach "Uebernehmen" oder Bearbeiten: Rueckblick anlegen/aendern (gleicher Dienst und Jahr = derselbe) und
-- seine Listen ersetzen. p: { id?, dienst, jahr, minuten, titel, werte, quelle, eintraege: [{ art, rang, name, wert }] }
-- Liefert die id. Wechselt beim Bearbeiten Dienst/Jahr auf einen schon vorhandenen Rueckblick: Fehler exists.
create function public.rb_speichern(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; d text := p->>'dienst'; j int := (p->>'jahr')::int; e jsonb; i int := 0;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if jsonb_typeof(coalesce(p->'eintraege', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p->'eintraege', '[]'::jsonb)) > 140 then raise exception 'too_many'; end if;
  if nullif(p->>'id', '') is not null then
    select id into rid from public.rb_rueckblick where id = (p->>'id')::uuid and user_id = me;
    if rid is null then raise exception 'not_found'; end if;
    if exists (select 1 from public.rb_rueckblick where user_id = me and dienst = d and jahr = j and id <> rid) then raise exception 'exists'; end if;
    update public.rb_rueckblick set dienst = d, jahr = j, minuten = (p->>'minuten')::int, titel = coalesce(p->>'titel', ''),
      werte = coalesce(p->'werte', '[]'::jsonb), quelle = case when p->>'quelle' = 'scan' or quelle = 'scan' then 'scan' else 'manuell' end,
      updated_at = now() where id = rid;
  else
    if (select count(*) from public.rb_rueckblick where user_id = me) >= 120 then raise exception 'too_many'; end if;
    insert into public.rb_rueckblick (user_id, dienst, jahr, minuten, titel, werte, quelle)
      values (me, d, j, (p->>'minuten')::int, coalesce(p->>'titel', ''), coalesce(p->'werte', '[]'::jsonb), case when p->>'quelle' = 'scan' then 'scan' else 'manuell' end)
      on conflict (user_id, dienst, jahr) do update set minuten = excluded.minuten, titel = excluded.titel, werte = excluded.werte,
        quelle = case when excluded.quelle = 'scan' then 'scan' else public.rb_rueckblick.quelle end, updated_at = now()
      returning id into rid;
  end if;
  delete from public.rb_eintrag where rueckblick_id = rid;
  for e in select * from jsonb_array_elements(coalesce(p->'eintraege', '[]'::jsonb)) loop
    if nullif(btrim(e->>'name'), '') is null then continue; end if;
    insert into public.rb_eintrag (rueckblick_id, art, rang, name, wert)
      values (rid, e->>'art', (e->>'rang')::int, left(btrim(e->>'name'), 120), left(coalesce(btrim(e->>'wert'), ''), 40))
      on conflict (rueckblick_id, art, rang) do nothing;
  end loop;
  return rid;
end $$;

-- Freigabe setzen (legt das Gaming-Profil bei Bedarf an)
create function public.rb_freigabe(p_sichtbarkeit text, p_sidekicks boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_sichtbarkeit not in ('privat','freunde','bekannte') then raise exception 'bad_value'; end if;
  insert into public.gp_profiles (id, rb_sichtbarkeit, rb_sidekicks) values (me, p_sichtbarkeit, coalesce(p_sidekicks, false))
    on conflict (id) do update set rb_sichtbarkeit = excluded.rb_sichtbarkeit, rb_sidekicks = excluded.rb_sidekicks, updated_at = now();
end $$;

-- ---------------------------------------------------------------- Scan-Limit (nur Edge Function, Service-Role)
-- Bucht einen Scan, wenn im laufenden Jahr noch einer frei ist; sonst Fehler scan_limit. Liefert die id (fuer Rueckgabe).
create function public.rb_scan_buchen(p_user uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare j int := private.rb_jahr(); n int; sid bigint;
begin
  perform pg_advisory_xact_lock(hashtext('rb_scan:' || p_user::text));   -- zwei Uploads gleichzeitig zaehlen richtig
  select count(*) into n from public.rb_scan where user_id = p_user and jahr = j;
  if n >= 10 then raise exception 'scan_limit'; end if;
  insert into public.rb_scan (user_id, jahr) values (p_user, j) returning id into sid;
  return sid;
end $$;
-- Scan zurueckgeben, wenn das Auslesen am Dienst scheiterte (nicht bei einer Ablehnung oder einem lesbaren Ergebnis)
create function public.rb_scan_zurueck(p_id bigint) returns void language sql security definer set search_path = '' as $$
  delete from public.rb_scan where id = p_id and zeitpunkt > now() - interval '15 minutes';
$$;

revoke all on function private.rb_darf(uuid, uuid), private.rb_namen(uuid, uuid), private.rb_bild_sichtbar(text), private.rb_jahr(), private.rb_mein(uuid),
  private.rb_anzahl(uuid), private.rb_bilder_anzahl(uuid) from public, anon;
grant execute on function private.rb_darf(uuid, uuid), private.rb_namen(uuid, uuid), private.rb_bild_sichtbar(text), private.rb_jahr(), private.rb_mein(uuid),
  private.rb_anzahl(uuid), private.rb_bilder_anzahl(uuid) to authenticated;
revoke all on function public.rb_view(uuid), public.rb_speichern(jsonb), public.rb_freigabe(text, boolean) from public, anon;
grant execute on function public.rb_view(uuid), public.rb_speichern(jsonb), public.rb_freigabe(text, boolean) to authenticated;
revoke all on function public.rb_scan_buchen(uuid), public.rb_scan_zurueck(bigint) from public, anon, authenticated;
grant execute on function public.rb_scan_buchen(uuid), public.rb_scan_zurueck(bigint) to service_role;

-- ---------------------------------------------------------------- Storage: privater Bucket rb-bilder
-- Pfad <user_id>/<ordner>/<n>-<zufall>.jpg; der Browser verkleinert vor dem Hochladen (lange Seite max. 2000 px).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('rb-bilder', 'rb-bilder', false, 6291456, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do nothing;
create policy "Rueckblick-Bilder: eigener Ordner hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'rb-bilder' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Rueckblick-Bilder: eigener Ordner aendern" on storage.objects for update to authenticated
  using (bucket_id = 'rb-bilder' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Rueckblick-Bilder: eigener Ordner loeschen" on storage.objects for delete to authenticated
  using (bucket_id = 'rb-bilder' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Lesen: Eigentuemer immer; andere nur mit Freigabe (rb_view) und Bilder mit Namen nur mit Sidekick-Freigabe
create policy "Rueckblick-Bilder: lesen wie die Rueckblicke" on storage.objects for select to authenticated
  using (bucket_id = 'rb-bilder' and ((storage.foldername(name))[1] = (select auth.uid())::text or private.rb_bild_sichtbar(name)));
