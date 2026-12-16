-- Skons (Punkte-System fuers ganze Skeison-Konto): Tabellen, Rechte, Funktionen.
-- Einspielen VOR der Seite (Supabase SQL-Editor), danach 2_pk_katalog.sql, 3_pk_upload.sql.
-- 4_pk_nach_livegang.sql erst, wenn die neue Seite live ist. Rueckweg: 1_pk_grundlage_rueckweg.sql
-- Grundsatz: Der Browser darf nur lesen (eigene Daten). Jede Gutschrift, jeder Kauf, jede Ziehung laeuft
-- ueber security-definer-Funktionen; authenticated hat auf keiner pk_-Tabelle insert/update/delete.
-- Mehrfach ausfuehrbar (if not exists / create or replace).
begin;

create schema if not exists private;

-- ------------------------------------------------------------------ Tabellen
-- Kontostand und Serie (eine Zeile je Konto, entsteht beim ersten Abholen/Status)
create table if not exists public.pk_wallet (
  user_id uuid primary key references auth.users on delete cascade,
  stand integer not null default 0 check (stand >= 0),
  serie integer not null default 0 check (serie >= 0),
  beste_serie integer not null default 0 check (beste_serie >= 0),
  letzter_tag date,
  schutz_monat text check (schutz_monat ~ '^\d{4}-\d{2}$'),          -- Monat, in dem der Serienschutz verbraucht wurde
  gratis_kapseln integer not null default 0 check (gratis_kapseln between 0 and 50),
  name_frei boolean not null default true,                            -- erste Namensaenderung gratis
  geburtstag_jahr integer,                                            -- Jahr des letzten Geburtstags-Bonus
  created_at timestamptz not null default now()
);

-- Buchungen: nur anhaengen, nie aendern (Trigger unten). Grund 'mc_shop' ist fuer einen spaeteren Minecraft-Shop reserviert.
create table if not exists public.pk_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  betrag integer not null,
  grund text not null check (grund in ('daily', 'special', 'meilenstein', 'kauf', 'kapsel', 'kapsel_zurueck', 'upload', 'name', 'admin', 'mc_shop')),
  tag date,                                                           -- Berliner Tag (daily/special/meilenstein)
  item_id text,
  notiz text check (char_length(notiz) <= 300),
  admin_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
-- Einmal pro Tag: daily ODER special (eindeutig je Konto und Tag)
create unique index if not exists pk_ledger_tag_einmal on public.pk_ledger (user_id, tag) where grund in ('daily', 'special');
create index if not exists pk_ledger_user_zeit on public.pk_ledger (user_id, created_at desc);

-- Wahrscheinlichkeiten der Kapsel in Promille. Server (pk_ziehen) und Popup lesen dieselbe Tabelle.
create table if not exists public.pk_chancen (
  ergebnis text primary key check (ergebnis in ('niete', 'zurueck', 'gewoehnlich', 'selten', 'episch', 'legendaer')),
  promille integer not null check (promille between 0 and 1000),
  sort smallint not null default 0
);

-- Katalog. Darstellung nur ueber feste Klassen (klasse) aus skons.css, nie freies CSS.
create table if not exists public.pk_items (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,47}$'),
  art text not null check (art in ('farbe', 'unterstrich', 'schrift', 'animation', 'rahmen', 'sticker', 'emoji', 'emoji_paket', 'design')),
  name text not null check (char_length(name) between 2 and 40),
  quelle text not null check (quelle in ('shop', 'kapsel', 'belohnung')),
  stufe text check (stufe in ('gewoehnlich', 'selten', 'episch', 'legendaer')),
  preis integer check (preis >= 25),
  klasse text check (klasse ~ '^[a-z0-9-]{2,40}$'),
  wert text check (char_length(wert) <= 80),                         -- Emoji(s) fuer emoji/emoji_paket/sticker
  event text check (event ~ '^[a-z0-9-]{2,40}$'),
  aktiv_von date,
  aktiv_bis date,
  aktiv boolean not null default true,
  sort integer not null default 0,
  check ((quelle = 'shop') = (preis is not null)),
  check ((quelle = 'kapsel') = (stufe is not null))
);

-- Besitz (mit Herkunft) und angelegte Kosmetik (nur aus dem eigenen Besitz, per Fremdschluessel)
create table if not exists public.pk_inventory (
  user_id uuid not null references auth.users on delete cascade,
  item_id text not null references public.pk_items on delete cascade,
  herkunft text not null check (herkunft in ('shop', 'kapsel', 'belohnung', 'admin')),
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
create table if not exists public.pk_equipped (
  user_id uuid not null references auth.users on delete cascade,
  slot text not null check (slot in ('farbe', 'unterstrich', 'schrift', 'animation', 'rahmen', 'sticker', 'design')),
  item_id text not null,
  primary key (user_id, slot),
  foreign key (user_id, item_id) references public.pk_inventory (user_id, item_id) on delete cascade
);

-- Ziehungen mit Ergebnis (eigene Liste)
create table if not exists public.pk_pulls (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  ergebnis text not null check (ergebnis in ('niete', 'zurueck', 'gewoehnlich', 'selten', 'episch', 'legendaer')),
  item_id text references public.pk_items on delete set null,
  skons integer not null default 0,
  duplikat boolean not null default false,
  gratis boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists pk_pulls_user on public.pk_pulls (user_id, created_at desc);

-- Specials statt Tageswert. regel: fest (monat/tag), ostern (berechnet), geburtstag (aus wl_profile_private)
create table if not exists public.pk_specials (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  name text not null,
  regel text not null check (regel in ('fest', 'ostern', 'geburtstag')),
  monat smallint check (monat between 1 and 12),
  tag smallint check (tag between 1 and 31),
  skons integer not null check (skons between 0 and 1000),
  gratis_kapsel boolean not null default false
);

-- Wann der Geburtstag zuletzt geaendert wurde (Bonus erst 30 Tage danach). Bleibt privat: nur Funktionen lesen das.
create table if not exists public.pk_geburtstag_stand (
  user_id uuid primary key references auth.users on delete cascade,
  geaendert_am timestamptz not null default now()
);

-- Namensaenderung: offene Freigabe (gebucht ueber pk_name_freigeben, verbraucht beim Aendern)
create table if not exists public.pk_name_freigaben (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  verbraucht_am timestamptz
);
create index if not exists pk_name_freigaben_offen on public.pk_name_freigaben (user_id) where verbraucht_am is null;

-- ------------------------------------------------------------------ Rechte
alter table public.pk_wallet enable row level security;
alter table public.pk_ledger enable row level security;
alter table public.pk_chancen enable row level security;
alter table public.pk_items enable row level security;
alter table public.pk_inventory enable row level security;
alter table public.pk_equipped enable row level security;
alter table public.pk_pulls enable row level security;
alter table public.pk_specials enable row level security;
alter table public.pk_geburtstag_stand enable row level security;
alter table public.pk_name_freigaben enable row level security;

revoke all on public.pk_wallet, public.pk_ledger, public.pk_chancen, public.pk_items, public.pk_inventory, public.pk_equipped,
  public.pk_pulls, public.pk_specials, public.pk_geburtstag_stand, public.pk_name_freigaben from anon, authenticated;
grant select on public.pk_wallet, public.pk_ledger, public.pk_chancen, public.pk_items, public.pk_inventory, public.pk_equipped,
  public.pk_pulls, public.pk_specials to authenticated;

drop policy if exists "Skons: eigener Stand" on public.pk_wallet;
create policy "Skons: eigener Stand" on public.pk_wallet for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Skons: eigene Buchungen" on public.pk_ledger;
create policy "Skons: eigene Buchungen" on public.pk_ledger for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Skons: Chancen fuer alle" on public.pk_chancen;
create policy "Skons: Chancen fuer alle" on public.pk_chancen for select to authenticated using (true);
drop policy if exists "Skons: Katalog fuer alle" on public.pk_items;
create policy "Skons: Katalog fuer alle" on public.pk_items for select to authenticated using (true);
drop policy if exists "Skons: eigener Besitz" on public.pk_inventory;
create policy "Skons: eigener Besitz" on public.pk_inventory for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Skons: eigene Kosmetik" on public.pk_equipped;
create policy "Skons: eigene Kosmetik" on public.pk_equipped for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Skons: eigene Ziehungen" on public.pk_pulls;
create policy "Skons: eigene Ziehungen" on public.pk_pulls for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Skons: Specials fuer alle" on public.pk_specials;
create policy "Skons: Specials fuer alle" on public.pk_specials for select to authenticated using (true);
-- pk_geburtstag_stand und pk_name_freigaben: keine Policy, nur Funktionen

-- Buchungen nur anhaengen: aendern nie, loeschen nur, wenn das Konto selbst geloescht wird (Kaskade)
create or replace function private.pk_ledger_schutz() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then raise exception 'pk_ledger_nur_anhaengen'; end if;
  if exists (select 1 from auth.users where id = old.user_id) then raise exception 'pk_ledger_nur_anhaengen'; end if;
  return old;
end $$;
drop trigger if exists pk_ledger_schutz on public.pk_ledger;
create trigger pk_ledger_schutz before update or delete on public.pk_ledger for each row execute function private.pk_ledger_schutz();

-- ------------------------------------------------------------------ Hilfsfunktionen (private)
-- Tag in Berlin, nur vom Server
create or replace function private.pk_heute() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Europe/Berlin')::date;
$$;

-- Ostersonntag (gregorianisch, anonymer Algorithmus)
create or replace function private.pk_ostern(p_jahr integer) returns date language plpgsql immutable set search_path = '' as $$
declare a int; b int; c int; d int; e int; f int; g int; h int; i int; k int; l int; m int; mon int; tg int;
begin
  a := p_jahr % 19; b := p_jahr / 100; c := p_jahr % 100; d := b / 4; e := b % 4;
  f := (b + 8) / 25; g := (b - f + 1) / 3; h := (19 * a + b - d - g + 15) % 30;
  i := c / 4; k := c % 4; l := (32 + 2 * e + 2 * i - h - k) % 7; m := (a + 11 * h + 22 * l) / 451;
  mon := (h + l - 7 * m + 114) / 31; tg := ((h + l - 7 * m + 114) % 31) + 1;
  return make_date(p_jahr, mon, tg);
end $$;

-- Zufallszahl 0 .. p_n-1 aus gen_random_bytes (pgcrypto), ohne Modulo-Verzerrung
create or replace function private.pk_zufall(p_n integer) returns integer language plpgsql volatile set search_path = '' as $$
declare v bigint; grenze bigint;
begin
  if p_n is null or p_n < 1 then raise exception 'pk_zufall'; end if;
  grenze := (4294967296 / p_n) * p_n;
  loop
    v := ('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint;
    if v < 0 then v := v + 4294967296; end if;
    exit when v < grenze;
  end loop;
  return (v % p_n)::int;
end $$;

-- Wallet anlegen, falls noch nicht da
create or replace function private.pk_wallet_sicher(p_user uuid) returns void language sql volatile security definer set search_path = '' as $$
  insert into public.pk_wallet (user_id) values (p_user) on conflict (user_id) do nothing;
$$;

-- Item im Zeitraum? (Events: aktiv_von/aktiv_bis; aktiv=false schaltet ganz ab)
create or replace function private.pk_item_jetzt(p_item public.pk_items, p_tag date) returns boolean language sql stable set search_path = '' as $$
  select p_item.aktiv and (p_item.aktiv_von is null or p_tag >= p_item.aktiv_von) and (p_item.aktiv_bis is null or p_tag <= p_item.aktiv_bis);
$$;

-- Hoechstens 20 Kaeufe/Ziehungen pro Minute
create or replace function private.pk_tempo(p_user uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if (select count(*) from public.pk_ledger where user_id = p_user and grund in ('kauf', 'kapsel', 'upload', 'name')
        and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'zu_schnell';
  end if;
end $$;

-- Special fuer Konto und Tag (hoechster Bonus gewinnt; Geburtstag nur, wenn seit 30 Tagen eingetragen und dieses Jahr noch nicht)
create or replace function private.pk_special(p_user uuid, p_tag date)
returns table (id text, name text, skons integer, gratis_kapsel boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.skons, s.gratis_kapsel from public.pk_specials s
  where (s.regel = 'fest' and s.monat = extract(month from p_tag) and s.tag = extract(day from p_tag))
     or (s.regel = 'ostern' and p_tag = private.pk_ostern(extract(year from p_tag)::int))
     or (s.regel = 'geburtstag' and exists (
          select 1 from public.wl_profile_private pp
          where pp.id = p_user and pp.birthday is not null
            -- 29.2. feiert in Nicht-Schaltjahren am 28.2.
            and to_char(p_tag, 'MM-DD') = case when to_char(pp.birthday, 'MM-DD') = '02-29'
                  and extract(day from make_date(extract(year from p_tag)::int, 3, 1) - 1) = 28 then '02-28' else to_char(pp.birthday, 'MM-DD') end
            and coalesce((select g.geaendert_am from public.pk_geburtstag_stand g where g.user_id = p_user), '-infinity') <= p_tag - interval '30 days'
            and coalesce((select w.geburtstag_jahr from public.pk_wallet w where w.user_id = p_user), 0) <> extract(year from p_tag)))
  order by s.skons desc, s.gratis_kapsel desc
  limit 1;
$$;

-- Abholen fuer einen bestimmten Tag (Kern von pk_abholen; nur intern, Tests rufen es mit festen Tagen auf)
create or replace function private.pk_abholen_am(p_user uuid, p_tag date) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  w public.pk_wallet; sp record; neu_serie int; schutz boolean := false; wert int; summe int := 0; kapseln int := 0;
  teile jsonb := '[]'::jsonb; monat text := to_char(p_tag, 'YYYY-MM');
begin
  perform private.pk_wallet_sicher(p_user);
  select * into w from public.pk_wallet where user_id = p_user for update;
  if w.letzter_tag is not null and w.letzter_tag >= p_tag then
    return jsonb_build_object('status', 'schon', 'tag', p_tag, 'serie', w.serie, 'stand', w.stand);
  end if;
  -- Serie: gestern -> weiter; vorgestern und Schutz frei -> weiter (Schutz verbraucht); sonst neu
  if w.letzter_tag = p_tag - 1 then neu_serie := w.serie + 1;
  elsif w.letzter_tag = p_tag - 2 and w.serie > 0 and w.schutz_monat is distinct from monat then neu_serie := w.serie + 1; schutz := true;
  else neu_serie := 1; end if;

  select * into sp from private.pk_special(p_user, p_tag);
  if sp.id is not null then
    wert := sp.skons;
    insert into public.pk_ledger (user_id, betrag, grund, tag, notiz) values (p_user, wert, 'special', p_tag, sp.id);
    teile := teile || jsonb_build_object('art', 'special', 'id', sp.id, 'name', sp.name, 'skons', wert, 'kapsel', sp.gratis_kapsel);
    if sp.gratis_kapsel then kapseln := kapseln + 1; end if;
  else
    wert := 10 + least(neu_serie - 1, 10);
    insert into public.pk_ledger (user_id, betrag, grund, tag) values (p_user, wert, 'daily', p_tag);
    teile := teile || jsonb_build_object('art', 'daily', 'skons', wert);
  end if;
  summe := wert;

  if neu_serie % 7 = 0 then
    insert into public.pk_ledger (user_id, betrag, grund, tag, notiz) values (p_user, 30, 'meilenstein', p_tag, 'woche');
    teile := teile || jsonb_build_object('art', 'woche', 'skons', 30); summe := summe + 30;
  end if;
  if neu_serie = 30 then
    insert into public.pk_ledger (user_id, betrag, grund, tag, notiz) values (p_user, 150, 'meilenstein', p_tag, '30-tage');
    teile := teile || jsonb_build_object('art', '30-tage', 'skons', 150, 'kapsel', true); summe := summe + 150; kapseln := kapseln + 1;
  end if;
  if neu_serie = 100 then
    insert into public.pk_ledger (user_id, betrag, grund, tag, notiz, item_id) values (p_user, 500, 'meilenstein', p_tag, '100-tage', 'rahmen-hundert');
    insert into public.pk_inventory (user_id, item_id, herkunft)
      select p_user, 'rahmen-hundert', 'belohnung' where exists (select 1 from public.pk_items where id = 'rahmen-hundert')
      on conflict do nothing;
    teile := teile || jsonb_build_object('art', '100-tage', 'skons', 500, 'item', 'rahmen-hundert'); summe := summe + 500;
  end if;

  update public.pk_wallet set
    stand = stand + summe,
    serie = neu_serie,
    beste_serie = greatest(beste_serie, neu_serie),
    letzter_tag = p_tag,
    schutz_monat = case when schutz then monat else schutz_monat end,
    gratis_kapseln = least(gratis_kapseln + kapseln, 50),
    geburtstag_jahr = case when sp.id = 'geburtstag' then extract(year from p_tag)::int else geburtstag_jahr end
  where user_id = p_user returning * into w;

  return jsonb_build_object('status', 'neu', 'tag', p_tag, 'serie', neu_serie, 'summe', summe, 'teile', teile,
    'schutz_genutzt', schutz, 'gratis_kapseln', w.gratis_kapseln, 'stand', w.stand);
end $$;

-- Sichtbar fuer den Betrachter? Wie das Profil: man selbst und alle mit Freundschaftseintrag (auch offene Anfragen)
create or replace function private.pk_sichtbar(p_owner uuid, p_viewer uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_viewer is not null and (p_owner = p_viewer or exists (
    select 1 from public.wl_friendships f
    where (f.requester = p_viewer and f.addressee = p_owner) or (f.addressee = p_viewer and f.requester = p_owner)));
$$;

-- Geburtstag geaendert: Zeitpunkt merken (Bonus erst 30 Tage spaeter)
create or replace function private.pk_geburtstag_merken() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.birthday is null then return new; end if;
  if tg_op = 'UPDATE' and new.birthday is not distinct from old.birthday then return new; end if;
  if exists (select 1 from auth.users where id = new.id) then
    insert into public.pk_geburtstag_stand (user_id, geaendert_am) values (new.id, now())
      on conflict (user_id) do update set geaendert_am = now();
  end if;
  return new;
end $$;
drop trigger if exists pk_geburtstag_merken on public.wl_profile_private;
create trigger pk_geburtstag_merken after insert or update of birthday on public.wl_profile_private
  for each row execute function private.pk_geburtstag_merken();

-- Namensaenderung verbraucht eine offene Freigabe, falls vorhanden (hier noch ohne Pflicht; Pflicht kommt mit 4_pk_nach_livegang.sql)
create or replace function private.pk_name_pruefen() returns trigger language plpgsql security definer set search_path = '' as $$
declare f bigint;
begin
  if new.name is not distinct from old.name or auth.uid() is null or auth.uid() <> new.id then return new; end if;
  select id into f from public.pk_name_freigaben where user_id = new.id and verbraucht_am is null order by id limit 1 for update;
  if f is not null then update public.pk_name_freigaben set verbraucht_am = now() where id = f; end if;
  return new;
end $$;
drop trigger if exists pk_name_pruefen on public.wl_profiles;
create trigger pk_name_pruefen before update of name on public.wl_profiles for each row execute function private.pk_name_pruefen();

-- ------------------------------------------------------------------ Funktionen fuer die Seite
-- Alles fuer die Konto-Leiste und die Popups in einem Aufruf
create or replace function public.pk_status() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); w public.pk_wallet; heute date := private.pk_heute(); ab timestamptz;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  perform private.pk_wallet_sicher(me);
  select * into w from public.pk_wallet where user_id = me;
  select created_at + interval '3 days' into ab from auth.users where id = me;
  return jsonb_build_object(
    'stand', w.stand, 'serie', case when w.letzter_tag >= heute - 1 or (w.letzter_tag = heute - 2 and w.schutz_monat is distinct from to_char(heute, 'YYYY-MM')) then w.serie else 0 end,
    'beste_serie', w.beste_serie, 'heute', heute, 'abgeholt', w.letzter_tag is not null and w.letzter_tag >= heute,
    'schutz_frei', w.schutz_monat is distinct from to_char(heute, 'YYYY-MM'), 'gratis_kapseln', w.gratis_kapseln,
    'name_frei', w.name_frei, 'kapsel_ab', ab, 'kapsel_ok', ab <= now(),
    'name_offen', exists (select 1 from public.pk_name_freigaben where user_id = me and verbraucht_am is null),
    'special', (select to_jsonb(s) from private.pk_special(me, heute) s),
    'equipped', coalesce((select jsonb_object_agg(e.slot, jsonb_build_object('id', i.id, 'klasse', i.klasse, 'wert', i.wert, 'name', i.name))
                 from public.pk_equipped e join public.pk_items i on i.id = e.item_id where e.user_id = me), '{}'::jsonb),
    'besitz', coalesce((select jsonb_agg(item_id order by created_at) from public.pk_inventory where user_id = me), '[]'::jsonb));
end $$;

create or replace function public.pk_abholen() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return private.pk_abholen_am(auth.uid(), private.pk_heute());
end $$;

-- Kaufen im Shop: Zeile sperren, Stand pruefen, abziehen, ins Inventar
create or replace function public.pk_kaufen(p_item text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); it public.pk_items; w public.pk_wallet;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into it from public.pk_items where id = p_item;
  if it.id is null or it.quelle <> 'shop' or not private.pk_item_jetzt(it, private.pk_heute()) then raise exception 'nicht_im_shop'; end if;
  perform private.pk_wallet_sicher(me);
  select * into w from public.pk_wallet where user_id = me for update;
  perform private.pk_tempo(me);
  if exists (select 1 from public.pk_inventory where user_id = me and item_id = p_item) then raise exception 'schon_da'; end if;
  if w.stand < it.preis then raise exception 'zu_wenig'; end if;
  update public.pk_wallet set stand = stand - it.preis where user_id = me returning * into w;
  insert into public.pk_ledger (user_id, betrag, grund, item_id) values (me, -it.preis, 'kauf', it.id);
  insert into public.pk_inventory (user_id, item_id, herkunft) values (me, it.id, 'shop');
  return jsonb_build_object('item', it.id, 'stand', w.stand);
end $$;

-- Kapsel ziehen: 1x (100, oder gratis) oder 10x (900). Reiner Zufall nach pk_chancen, ohne Sicherheitsnetz.
-- Duplikat: 30 Skons zurueck. Ergebnis 'zurueck': 50..150 in 10er-Schritten.
create or replace function public.pk_ziehen(p_anzahl integer default 1, p_gratis boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); w public.pk_wallet; heute date := private.pk_heute(); kosten int; r int; acc int; erg text;
  it public.pk_items; n int; back int; dup boolean; out jsonb := '[]'::jsonb; gutschrift int := 0;
  erg_row record;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_anzahl not in (1, 10) or (p_gratis and p_anzahl <> 1) then raise exception 'anzahl'; end if;
  if (select created_at from auth.users where id = me) > now() - interval '3 days' then raise exception 'konto_zu_neu'; end if;
  if (select sum(promille) from public.pk_chancen) <> 1000 then raise exception 'chancen_kaputt'; end if;
  perform private.pk_wallet_sicher(me);
  select * into w from public.pk_wallet where user_id = me for update;
  perform private.pk_tempo(me);
  kosten := case when p_gratis then 0 when p_anzahl = 10 then 900 else 100 end;
  if p_gratis and w.gratis_kapseln < 1 then raise exception 'keine_gratis'; end if;
  if w.stand < kosten then raise exception 'zu_wenig'; end if;
  update public.pk_wallet set stand = stand - kosten, gratis_kapseln = gratis_kapseln - case when p_gratis then 1 else 0 end where user_id = me;
  insert into public.pk_ledger (user_id, betrag, grund, notiz) values (me, -kosten, 'kapsel', p_anzahl || case when p_gratis then 'x gratis' else 'x' end);

  for k in 1..p_anzahl loop
    r := private.pk_zufall(1000); acc := 0; erg := null;
    for erg_row in (select ergebnis, promille from public.pk_chancen order by sort, ergebnis) loop
      acc := acc + erg_row.promille;
      if r < acc then erg := erg_row.ergebnis; exit; end if;
    end loop;
    it := null; back := 0; dup := false;
    if erg = 'zurueck' then
      back := 50 + 10 * private.pk_zufall(11);
    elsif erg in ('gewoehnlich', 'selten', 'episch', 'legendaer') then
      select count(*) into n from public.pk_items i where i.quelle = 'kapsel' and i.stufe = erg and private.pk_item_jetzt(i, heute);
      if n = 0 then back := 30; dup := true;
      else
        select * into it from public.pk_items i where i.quelle = 'kapsel' and i.stufe = erg and private.pk_item_jetzt(i, heute)
          order by i.sort, i.id offset private.pk_zufall(n) limit 1;
        if exists (select 1 from public.pk_inventory where user_id = me and item_id = it.id) then back := 30; dup := true;
        else insert into public.pk_inventory (user_id, item_id, herkunft) values (me, it.id, 'kapsel'); end if;
      end if;
    end if;
    if back > 0 then
      insert into public.pk_ledger (user_id, betrag, grund, item_id, notiz) values (me, back, 'kapsel_zurueck', it.id, case when dup then 'duplikat' else 'zurueck' end);
      gutschrift := gutschrift + back;
    end if;
    insert into public.pk_pulls (user_id, ergebnis, item_id, skons, duplikat, gratis) values (me, erg, it.id, back, dup, p_gratis);
    out := out || jsonb_build_object('ergebnis', erg, 'item', case when it.id is null then null else
      jsonb_build_object('id', it.id, 'name', it.name, 'art', it.art, 'klasse', it.klasse, 'wert', it.wert, 'event', it.event) end,
      'skons', back, 'duplikat', dup);
  end loop;
  update public.pk_wallet set stand = stand + gutschrift where user_id = me returning * into w;
  return jsonb_build_object('ziehungen', out, 'stand', w.stand, 'gratis_kapseln', w.gratis_kapseln);
end $$;

-- Anlegen / ablegen (p_item null). Nur aus dem eigenen Besitz, Art muss zum Platz passen.
create or replace function public.pk_anlegen(p_slot text, p_item text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); a text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_slot not in ('farbe', 'unterstrich', 'schrift', 'animation', 'rahmen', 'sticker', 'design') then raise exception 'slot'; end if;
  if p_item is null then
    delete from public.pk_equipped where user_id = me and slot = p_slot;
    return jsonb_build_object('slot', p_slot, 'item', null);
  end if;
  select i.art into a from public.pk_inventory v join public.pk_items i on i.id = v.item_id where v.user_id = me and v.item_id = p_item;
  if a is null then raise exception 'nicht_im_besitz'; end if;
  if a <> p_slot then raise exception 'falscher_slot'; end if;
  insert into public.pk_equipped (user_id, slot, item_id) values (me, p_slot, p_item)
    on conflict (user_id, slot) do update set item_id = excluded.item_id;
  return jsonb_build_object('slot', p_slot, 'item', p_item);
end $$;

-- Namensaenderung freigeben: erste gratis, danach 100. Liegt schon eine offene Freigabe, kostet es nichts.
create or replace function public.pk_name_freigeben() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); w public.pk_wallet; kosten int;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  perform private.pk_wallet_sicher(me);
  select * into w from public.pk_wallet where user_id = me for update;
  if exists (select 1 from public.pk_name_freigaben where user_id = me and verbraucht_am is null) then
    return jsonb_build_object('kosten', 0, 'stand', w.stand);
  end if;
  perform private.pk_tempo(me);
  kosten := case when w.name_frei then 0 else 100 end;
  if w.stand < kosten then raise exception 'zu_wenig'; end if;
  update public.pk_wallet set stand = stand - kosten, name_frei = false where user_id = me returning * into w;
  insert into public.pk_ledger (user_id, betrag, grund, notiz) values (me, -kosten, 'name', case when kosten = 0 then 'erste gratis' end);
  insert into public.pk_name_freigaben (user_id) values (me);
  return jsonb_build_object('kosten', kosten, 'stand', w.stand);
end $$;

-- Angelegte Kosmetik anderer (nur fuer Personen, deren Profil man sieht; kein Kontostand)
create or replace function public.pk_kosmetik(p_ids uuid[]) returns table (user_id uuid, slot text, item_id text, klasse text, wert text)
language sql stable security definer set search_path = '' as $$
  select e.user_id, e.slot, i.id, i.klasse, i.wert
  from public.pk_equipped e join public.pk_items i on i.id = e.item_id
  where e.user_id = any (p_ids[1:200]) and private.pk_sichtbar(e.user_id, auth.uid());
$$;

-- Admin: Korrekturbuchung mit Begruendung (Stand bleibt >= 0)
create or replace function public.pk_admin_buchen(p_user uuid, p_betrag integer, p_begruendung text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare w public.pk_wallet;
begin
  if not private.wl_is_admin() then raise exception 'not_admin'; end if;
  if p_betrag is null or p_betrag = 0 or abs(p_betrag) > 100000 then raise exception 'betrag'; end if;
  if char_length(btrim(coalesce(p_begruendung, ''))) < 3 then raise exception 'begruendung'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'not_found'; end if;
  perform private.pk_wallet_sicher(p_user);
  select * into w from public.pk_wallet where user_id = p_user for update;
  if w.stand + p_betrag < 0 then raise exception 'zu_wenig'; end if;
  update public.pk_wallet set stand = stand + p_betrag where user_id = p_user returning * into w;
  insert into public.pk_ledger (user_id, betrag, grund, notiz, admin_id) values (p_user, p_betrag, 'admin', left(btrim(p_begruendung), 300), auth.uid());
  return jsonb_build_object('stand', w.stand);
end $$;

-- Ausfuehrungsrechte: nur angemeldete, private-Funktionen gar nicht
revoke all on function private.pk_heute(), private.pk_ostern(integer), private.pk_zufall(integer), private.pk_wallet_sicher(uuid),
  private.pk_item_jetzt(public.pk_items, date), private.pk_tempo(uuid), private.pk_special(uuid, date), private.pk_abholen_am(uuid, date),
  private.pk_sichtbar(uuid, uuid), private.pk_geburtstag_merken(), private.pk_name_pruefen(), private.pk_ledger_schutz() from public, anon, authenticated;
revoke all on function public.pk_status(), public.pk_abholen(), public.pk_kaufen(text), public.pk_ziehen(integer, boolean),
  public.pk_anlegen(text, text), public.pk_name_freigeben(), public.pk_kosmetik(uuid[]), public.pk_admin_buchen(uuid, integer, text) from public, anon;
grant execute on function public.pk_status(), public.pk_abholen(), public.pk_kaufen(text), public.pk_ziehen(integer, boolean),
  public.pk_anlegen(text, text), public.pk_name_freigeben(), public.pk_kosmetik(uuid[]), public.pk_admin_buchen(uuid, integer, text) to authenticated;

-- Bisherige Geburtstage gelten als alt eingetragen (vor dem Punkte-System)
insert into public.pk_geburtstag_stand (user_id, geaendert_am)
  select pp.id, '2000-01-01'::timestamptz from public.wl_profile_private pp
  where pp.birthday is not null and exists (select 1 from auth.users u where u.id = pp.id)
  on conflict (user_id) do nothing;

commit;

-- Pruefen:
-- select * from public.pk_chancen order by sort;   (nach 2_pk_katalog.sql: Summe 1000)
-- select private.pk_ostern(2027);                   -- 2027-03-28
