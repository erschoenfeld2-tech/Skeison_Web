-- Skeison Games, Phase 3: Kartensammlung (Reiter "Sammlung"). Nach spiele.sql und spiele_statistik.sql einspielen.
-- Keine Spiellogik: Karten werden gesammelt, gezeigt und mit einem Richtpreis versehen.
--
-- Vitrinen je Kategorie (pokemon, magic, yugioh, other) mit Sichtbarkeit: nur ich (me), Freunde (friends, Standard),
-- Freunde und Bekannte (circle) ueber wl_friendships (status accepted, level friend|known).
-- Karten: Daten aus TCGdex, Scryfall oder YGOPRODeck (ref = deren ID) oder von Hand (source manual).
-- "Gescannt" (scanned) nur mit Live-Scan: Treffer in der Datenbank, eigenes Foto und Bildvergleich ab 0,8 (Pruefung
-- auf dem Handy; die Datenbank erzwingt, dass die Angaben dazu vollstaendig sind). Energiekarten nur als Zaehler.
-- Eigene Fotos im privaten Bucket sc-photos (<konto>/<karte>.jpg, nur ueber signierte Links, Rechte wie die Vitrine).
-- Referenzbilder, die nicht verlinkt werden duerfen (Yu-Gi-Oh!), legt die Edge Function sc-ref-image im Bucket sc-ref ab.

-- ---------------------------------------------------------------------------------------------------------- Tabellen
create table public.sc_showcases (
  owner uuid not null default auth.uid() references public.wl_profiles on delete cascade,
  category text not null check (category in ('pokemon', 'magic', 'yugioh', 'other')),
  visibility text not null default 'friends' check (visibility in ('me', 'friends', 'circle')),
  updated_at timestamptz not null default now(),
  primary key (owner, category)
);

create table public.sc_cards (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.wl_profiles on delete cascade,
  category text not null check (category in ('pokemon', 'magic', 'yugioh', 'other')),
  source text not null check (source in ('tcgdex', 'scryfall', 'ygoprodeck', 'manual')),
  ref text check (char_length(ref) between 1 and 80),               -- ID in der Quelle, z. B. swsh3-136
  lang text not null default 'de' check (lang ~ '^[a-z]{2}$'),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  set_id text check (char_length(set_id) <= 40),
  set_name text check (char_length(set_name) <= 120),
  number text check (char_length(number) <= 20),
  rarity text check (char_length(rarity) <= 60),
  artist text check (char_length(artist) <= 120),
  -- Bild aus der Quelle (nur diese Hosts) oder "sc-ref:<pfad>" fuer selbst gespeicherte Referenzbilder
  image_url text check (image_url is null or image_url ~ '^(https://(assets\.tcgdex\.net|cards\.scryfall\.io)/|sc-ref:[a-z]+/[0-9a-z_-]+\.(jpg|png|webp)$)'),
  photo_path text check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|webp)$'),
  variant text not null default 'normal' check (variant in ('normal', 'holo', 'reverse', 'first', 'foil')),
  condition text not null default 'nm' check (condition in ('mint', 'nm', 'ex', 'gd', 'lp', 'pl', 'po')),
  qty integer not null default 1 check (qty between 1 and 999),
  favorite boolean not null default false,
  manual_price numeric(10, 2) check (manual_price between 0 and 100000),   -- nur Uno/Sonstige
  scanned boolean not null default false,
  scan_score real check (scan_score between 0 and 1),
  scanned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((source = 'manual') = (ref is null)),
  check (category <> 'other' or source = 'manual'),
  check (photo_path is null or split_part(photo_path, '/', 1) = owner::text),
  check (not scanned or (source <> 'manual' and number is not null and photo_path is not null and scan_score >= 0.8 and scanned_at is not null))
);
create index sc_cards_owner on public.sc_cards (owner, category);

-- Energiekarten (Pokemon) nur als Zaehler: je Typ (eigene Symbole in der Seite) und Seltenheit
create table public.sc_energy (
  owner uuid not null default auth.uid() references public.wl_profiles on delete cascade,
  etype text not null check (etype in ('grass', 'fire', 'water', 'lightning', 'psychic', 'fighting', 'darkness', 'metal', 'fairy', 'other')),
  rarity text not null check (rarity in ('normal', 'reverse', 'special')),
  count integer not null default 0 check (count between 0 and 9999),
  primary key (owner, etype, rarity)
);

-- Richtpreise (Cardmarket, EUR), je Karte und Variante hoechstens einmal am Tag abgerufen. Jeder angemeldete Nutzer
-- darf den Tageswert eintragen (die Seite holt ihn aus der Quelle); es ist ein Richtwert, keine Bewertung.
create table public.sc_prices (
  source text not null check (source in ('tcgdex', 'scryfall', 'ygoprodeck')),
  ref text not null check (char_length(ref) between 1 and 80),
  variant text not null check (variant in ('normal', 'holo', 'reverse', 'first', 'foil')),
  eur numeric(10, 2) check (eur between 0 and 100000),
  fetched_on date not null default current_date,                -- Policies: nur der heutige Tag
  primary key (source, ref, variant)
);

-- Meldungen (z. B. Rechteinhaber oder unpassendes Foto). Name und Besitzer werden festgehalten, falls die Karte geloescht wird.
create table public.sc_reports (
  id uuid primary key default gen_random_uuid(),
  card_id uuid references public.sc_cards on delete set null,
  card_name text not null,
  card_owner uuid not null,
  reporter uuid not null default auth.uid() references public.wl_profiles on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  status text not null default 'neu' check (status in ('neu', 'erledigt')),
  created_at timestamptz not null default now()
);

-- Wird eine gescannte Karte auf eine andere Karte umgestellt, gilt der Scan nicht mehr
create function private.sc_cards_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and old.scanned and new.scanned and new.scanned_at is not distinct from old.scanned_at
     and (new.ref is distinct from old.ref or new.number is distinct from old.number or new.photo_path is distinct from old.photo_path) then
    new.scanned := false; new.scan_score := null; new.scanned_at := null;
  end if;
  return new;
end $$;
create trigger sc_cards_guard before insert or update on public.sc_cards for each row execute function private.sc_cards_guard();

-- ---------------------------------------------------------------------------------------------------------- Sichtbarkeit
-- Darf der aktuelle Nutzer die Vitrine p_cat von p_owner sehen? Ohne Eintrag gilt "Freunde".
create function private.sc_visible(p_owner uuid, p_cat text) returns boolean language sql stable security definer set search_path = '' as $$
  select p_owner = (select auth.uid()) or exists (
    select 1 from public.wl_friendships f
    where f.status = 'accepted'
      and ((f.requester = p_owner and f.addressee = (select auth.uid())) or (f.addressee = p_owner and f.requester = (select auth.uid())))
      and case coalesce((select s.visibility from public.sc_showcases s where s.owner = p_owner and s.category = p_cat), 'friends')
            when 'friends' then f.level = 'friend' when 'circle' then true else false end);
$$;
-- Darf der aktuelle Nutzer dieses Foto (Storage-Pfad) laden?
create function private.sc_photo_visible(p_path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sc_cards c where c.photo_path = p_path and private.sc_visible(c.owner, c.category));
$$;

alter table public.sc_showcases enable row level security;
alter table public.sc_cards enable row level security;
alter table public.sc_energy enable row level security;
alter table public.sc_prices enable row level security;
alter table public.sc_reports enable row level security;
revoke all on public.sc_showcases, public.sc_cards, public.sc_energy, public.sc_prices, public.sc_reports from anon, authenticated;
grant select, insert, update, delete on public.sc_showcases, public.sc_cards, public.sc_energy to authenticated;
grant select, insert, update on public.sc_prices to authenticated;
grant select, insert on public.sc_reports to authenticated;

create policy "Vitrinen: eigene und freigegebene" on public.sc_showcases for select to authenticated
  using (owner = (select auth.uid()) or private.sc_visible(owner, category));
create policy "Vitrinen: eigene anlegen" on public.sc_showcases for insert to authenticated with check (owner = (select auth.uid()));
create policy "Vitrinen: eigene aendern" on public.sc_showcases for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "Vitrinen: eigene loeschen" on public.sc_showcases for delete to authenticated using (owner = (select auth.uid()));

-- owner direkt pruefen: bei INSERT ... RETURNING sieht der security-definer-Helfer die neue Zeile noch nicht
create policy "Karten: eigene und freigegebene" on public.sc_cards for select to authenticated
  using (owner = (select auth.uid()) or private.sc_visible(owner, category));
create policy "Karten: eigene anlegen" on public.sc_cards for insert to authenticated with check (owner = (select auth.uid()));
create policy "Karten: eigene aendern" on public.sc_cards for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "Karten: eigene loeschen" on public.sc_cards for delete to authenticated using (owner = (select auth.uid()));

create policy "Energie: eigene und freigegebene" on public.sc_energy for select to authenticated
  using (owner = (select auth.uid()) or private.sc_visible(owner, 'pokemon'));
create policy "Energie: eigene anlegen" on public.sc_energy for insert to authenticated with check (owner = (select auth.uid()));
create policy "Energie: eigene aendern" on public.sc_energy for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "Energie: eigene loeschen" on public.sc_energy for delete to authenticated using (owner = (select auth.uid()));

create policy "Preise: lesen" on public.sc_prices for select to authenticated using (true);
create policy "Preise: Tageswert eintragen" on public.sc_prices for insert to authenticated with check (fetched_on = current_date);
create policy "Preise: Tageswert erneuern" on public.sc_prices for update to authenticated using (fetched_on < current_date) with check (fetched_on = current_date);

create policy "Meldungen: eigene lesen" on public.sc_reports for select to authenticated using (reporter = (select auth.uid()));
-- Anlegen nur ueber sc_report() (prueft Sichtbarkeit und uebernimmt Name und Besitzer)

-- ---------------------------------------------------------------------------------------------------------- Storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('sc-photos', 'sc-photos', false, 3145728, array['image/jpeg', 'image/webp'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('sc-ref', 'sc-ref', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "Kartenfotos: eigener Ordner hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'sc-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Kartenfotos: eigener Ordner aendern" on storage.objects for update to authenticated
  using (bucket_id = 'sc-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Kartenfotos: eigener Ordner loeschen" on storage.objects for delete to authenticated
  using (bucket_id = 'sc-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Lesen (auch signierte Links erstellen): eigener Ordner oder Foto einer Karte, deren Vitrine man sehen darf
create policy "Kartenfotos: lesen wie die Vitrine" on storage.objects for select to authenticated
  using (bucket_id = 'sc-photos' and ((storage.foldername(name))[1] = (select auth.uid())::text or private.sc_photo_visible(name)));
-- sc-ref: Schreiben nur die Edge Function (Service Role), Lesen oeffentlich (Bucket public)

-- ---------------------------------------------------------------------------------------------------------- Funktionen
-- Alles fuer eine Sammlung (eigene oder die einer verbundenen Person): Vitrinen mit Sichtbarkeit, Karten mit
-- Richtpreis, Energie-Zaehler. Nicht freigegebene Vitrinen kommen ohne Karten (locked).
create function public.sc_collection(p_owner uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  o uuid := coalesce(p_owner, auth.uid());
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if o <> me and not exists (select 1 from public.wl_friendships f where f.status = 'accepted'
       and ((f.requester = o and f.addressee = me) or (f.addressee = o and f.requester = me))) then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'owner', (select jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color) from public.wl_profiles w where w.id = o),
    'mine', o = me,
    'today', current_date,
    'showcases', (select jsonb_agg(jsonb_build_object('category', c.cat,
        'visibility', coalesce(s.visibility, 'friends'), 'visible', private.sc_visible(o, c.cat)) order by c.ord)
      from (values ('pokemon', 1), ('magic', 2), ('yugioh', 3), ('other', 4)) c(cat, ord)
      left join public.sc_showcases s on s.owner = o and s.category = c.cat),
    'cards', coalesce((select jsonb_agg(to_jsonb(k) - 'owner' || jsonb_build_object('price', p.eur, 'price_on', p.fetched_on)
        order by k.category, k.set_name nulls last, k.number nulls last, k.name)
      from public.sc_cards k left join public.sc_prices p on p.source = k.source and p.ref = k.ref and p.variant = k.variant
      where k.owner = o and private.sc_visible(o, k.category)), '[]'::jsonb),
    'energy', case when private.sc_visible(o, 'pokemon') then coalesce((select jsonb_agg(jsonb_build_object('etype', e.etype, 'rarity', e.rarity, 'count', e.count))
      from public.sc_energy e where e.owner = o and e.count > 0), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- Karte melden (nur fremde Karten, die man sehen darf)
create function public.sc_report(p_card uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  c record;
  rid uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into c from public.sc_cards where id = p_card;
  if c is null or not private.sc_visible(c.owner, c.category) then raise exception 'not_found'; end if;
  if c.owner = me then raise exception 'own_card'; end if;
  if (select count(*) from public.sc_reports where reporter = me and created_at > now() - interval '1 day') >= 20 then raise exception 'too_many'; end if;
  insert into public.sc_reports (card_id, card_name, card_owner, reporter, reason) values (c.id, c.name, c.owner, me, btrim(p_reason)) returning id into rid;
  return rid;
end $$;

-- Energie-Zaehler um p_delta aendern (nie unter 0)
create function public.sc_energy_add(p_type text, p_rarity text, p_delta integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  n integer;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_delta is null or abs(p_delta) > 999 then raise exception 'invalid_delta'; end if;
  insert into public.sc_energy (owner, etype, rarity, count) values (me, p_type, p_rarity, greatest(p_delta, 0))
    on conflict (owner, etype, rarity) do update set count = least(9999, greatest(0, public.sc_energy.count + p_delta))
    returning count into n;
  return n;
end $$;

revoke execute on function public.sc_collection(uuid), public.sc_report(uuid, text), public.sc_energy_add(text, text, integer) from public, anon;
grant execute on function public.sc_collection(uuid), public.sc_report(uuid, text), public.sc_energy_add(text, text, integer) to authenticated;
revoke execute on function private.sc_visible(uuid, text), private.sc_photo_visible(text), private.sc_cards_guard() from public, anon;
-- Policies (auch Storage) laufen als der angemeldete Nutzer
grant execute on function private.sc_visible(uuid, text), private.sc_photo_visible(text) to authenticated;
