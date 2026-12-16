-- Skons: Weihnachten 2026 (drei Looks: Tannenzauber, Schneegestoeber, Zuckerstange), Profilkarten, Bereichs-Designs, Startbonus.
-- Einspielen nach 5_pk_kapseln.sql. Mehrfach ausfuehrbar. Rueckweg: 6_pk_weihnachten_rueckweg.sql (vorher 7 zurueck).
-- Shop-Sachen nur im Shop, Kapsel-Sachen nur aus der Weihnachts-Kapsel. Alles bis 15.1.2027 erhaeltlich, Besitz bleibt fuer immer.
-- Darstellung ueber feste Klassen in site/shared/skons.css (Hintergrund bleibt Grau, nur Akzente).
begin;

-- ------------------------------------------------------------------ Neue Arten: Profilkarte und Bereichs-Design
alter table public.pk_items add column if not exists bereich text;
alter table public.pk_items drop constraint if exists pk_items_bereich_check;
alter table public.pk_items add constraint pk_items_bereich_check check (bereich in ('wunschliste', 'gaming', 'games', 'haushalt', 'kalender', 'hub'));
alter table public.pk_items drop constraint if exists pk_items_bereich_art;
alter table public.pk_items add constraint pk_items_bereich_art check ((art = 'bereich') = (bereich is not null)) not valid;
alter table public.pk_items drop constraint if exists pk_items_art_check;
alter table public.pk_items add constraint pk_items_art_check check (art in ('farbe', 'unterstrich', 'schrift', 'animation', 'rahmen', 'sticker', 'emoji',
  'emoji_paket', 'design', 'profil', 'bereich'));
alter table public.pk_equipped drop constraint if exists pk_equipped_slot_check;
alter table public.pk_equipped add constraint pk_equipped_slot_check check (slot in ('farbe', 'unterstrich', 'schrift', 'animation', 'rahmen', 'sticker',
  'design', 'profil', 'bereich-wunschliste', 'bereich-gaming', 'bereich-games', 'bereich-haushalt', 'bereich-kalender', 'bereich-hub'));

-- Anlegen: Bereichs-Designs auf den Platz ihres Bereichs, alles andere auf den Platz seiner Art
create or replace function public.pk_anlegen(p_slot text, p_item text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); a text; b text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_slot not in ('farbe', 'unterstrich', 'schrift', 'animation', 'rahmen', 'sticker', 'design', 'profil', 'bereich-wunschliste', 'bereich-gaming',
      'bereich-games', 'bereich-haushalt', 'bereich-kalender', 'bereich-hub') then raise exception 'slot'; end if;
  if p_item is null then
    delete from public.pk_equipped where user_id = me and slot = p_slot;
    return jsonb_build_object('slot', p_slot, 'item', null);
  end if;
  select i.art, i.bereich into a, b from public.pk_inventory v join public.pk_items i on i.id = v.item_id where v.user_id = me and v.item_id = p_item;
  if a is null then raise exception 'nicht_im_besitz'; end if;
  if (case when a = 'bereich' then 'bereich-' || b else a end) <> p_slot then raise exception 'falscher_slot'; end if;
  insert into public.pk_equipped (user_id, slot, item_id) values (me, p_slot, p_item)
    on conflict (user_id, slot) do update set item_id = excluded.item_id;
  return jsonb_build_object('slot', p_slot, 'item', p_item);
end $$;

-- Kosmetik anderer: Bereichs-Designs und Seitendesign sieht nur man selbst
create or replace function public.pk_kosmetik(p_ids uuid[]) returns table (user_id uuid, slot text, item_id text, klasse text, wert text)
language sql stable security definer set search_path = '' as $$
  select e.user_id, e.slot, i.id, i.klasse, i.wert
  from public.pk_equipped e join public.pk_items i on i.id = e.item_id
  where e.user_id = any (p_ids[1:200]) and private.pk_sichtbar(e.user_id, auth.uid())
    and (e.user_id = auth.uid() or (e.slot not like 'bereich-%' and e.slot <> 'design'));
$$;

-- ------------------------------------------------------------------ Katalog Weihnachten 2026
-- Bisherige Weihnachtssachen laufen bis 15.1. (nur noch aus der Weihnachts-Kapsel, siehe 5_pk_kapseln.sql)
update public.pk_items set aktiv_bis = '2027-01-15' where event = 'weihnachten-2026';

insert into public.pk_items (id, art, name, quelle, stufe, preis, klasse, wert, event, aktiv_von, aktiv_bis, aktiv, sort) values
-- Shop (Tannenzauber)
  ('x26-farbe-tannengold', 'farbe', 'Tannengold', 'shop', null, 250, 'farbe-tannengold', null, 'weihnachten-2026', null, '2027-01-15', true, 5100),
  ('x26-unterstrich-girlande', 'unterstrich', 'Girlande', 'shop', null, 300, 'unterstrich-girlande', null, 'weihnachten-2026', null, '2027-01-15', true, 5101),
  ('x26-sticker-tannenbaum', 'sticker', 'Tannenbaum', 'shop', null, 50, null, '🎄', 'weihnachten-2026', null, '2027-01-15', true, 5102),
  ('x26-paket-markt', 'emoji_paket', 'Weihnachtsmarkt', 'shop', null, 300, null, '🎄 🕯️ 🥨 🍷 🎁 🔔', 'weihnachten-2026', null, '2027-01-15', true, 5103),
  ('x26-rahmen-tannenkranz', 'rahmen', 'Tannenkranz', 'shop', null, 600, 'rahmen-tannenkranz', null, 'weihnachten-2026', null, '2027-01-15', true, 5104),
  ('x26-profil-tanne', 'profil', 'Profilkarte Tannenzauber', 'shop', null, 700, 'profil-tanne', null, 'weihnachten-2026', null, '2027-01-15', true, 5105),
-- Shop (Schneegestoeber)
  ('x26-farbe-frost', 'farbe', 'Frost', 'shop', null, 250, 'farbe-frost', null, 'weihnachten-2026', null, '2027-01-15', true, 5110),
  ('x26-unterstrich-eiszapfen', 'unterstrich', 'Eiszapfen', 'shop', null, 300, 'unterstrich-eiszapfen', null, 'weihnachten-2026', null, '2027-01-15', true, 5111),
  ('x26-sticker-flocke', 'sticker', 'Schneeflocke', 'shop', null, 50, null, '❄️', 'weihnachten-2026', null, '2027-01-15', true, 5112),
  ('x26-paket-winter', 'emoji_paket', 'Winterwunder', 'shop', null, 300, null, '❄️ ☃️ 🧣 🧤 🛷 🏔️', 'weihnachten-2026', null, '2027-01-15', true, 5113),
  ('x26-rahmen-raureif', 'rahmen', 'Raureif', 'shop', null, 500, 'rahmen-raureif', null, 'weihnachten-2026', null, '2027-01-15', true, 5114),
  ('x26-profil-schnee', 'profil', 'Profilkarte Schneegestöber', 'shop', null, 700, 'profil-schnee', null, 'weihnachten-2026', null, '2027-01-15', true, 5115),
-- Shop (Zuckerstange)
  ('x26-farbe-weihnachtsrot', 'farbe', 'Weihnachtsrot', 'shop', null, 250, 'farbe-weihnachtsrot', null, 'weihnachten-2026', null, '2027-01-15', true, 5120),
  ('x26-unterstrich-zuckerstange', 'unterstrich', 'Zuckerstange', 'shop', null, 300, 'unterstrich-zuckerstange', null, 'weihnachten-2026', null, '2027-01-15', true, 5121),
  ('x26-sticker-weihnachtsmann', 'sticker', 'Weihnachtsmann', 'shop', null, 50, null, '🎅', 'weihnachten-2026', null, '2027-01-15', true, 5122),
  ('x26-paket-bescherung', 'emoji_paket', 'Bescherung', 'shop', null, 300, null, '🎁 🎀 🎅 🦌 🛷 🍪', 'weihnachten-2026', null, '2027-01-15', true, 5123),
  ('x26-rahmen-schleife', 'rahmen', 'Schleife', 'shop', null, 600, 'rahmen-schleife', null, 'weihnachten-2026', null, '2027-01-15', true, 5124),
  ('x26-profil-zucker', 'profil', 'Profilkarte Geschenkpapier', 'shop', null, 700, 'profil-zucker', null, 'weihnachten-2026', null, '2027-01-15', true, 5125),
-- Weihnachts-Kapsel: Gewoehnlich
  ('x26-farbe-kerzenschein', 'farbe', 'Kerzenschein', 'kapsel', 'gewoehnlich', null, 'farbe-kerzenschein', null, 'weihnachten-2026', null, '2027-01-15', true, 5200),
  ('x26-sticker-lebkuchenherz', 'sticker', 'Lebkuchenherz', 'kapsel', 'gewoehnlich', null, null, '💝', 'weihnachten-2026', null, '2027-01-15', true, 5201),
  ('x26-farbe-polarstern', 'farbe', 'Polarstern', 'kapsel', 'gewoehnlich', null, 'farbe-polarstern', null, 'weihnachten-2026', null, '2027-01-15', true, 5202),
  ('x26-sticker-schlitten', 'sticker', 'Schlitten', 'kapsel', 'gewoehnlich', null, null, '🛷', 'weihnachten-2026', null, '2027-01-15', true, 5203),
  ('x26-farbe-gluehwein', 'farbe', 'Glühwein', 'kapsel', 'gewoehnlich', null, 'farbe-gluehwein', null, 'weihnachten-2026', null, '2027-01-15', true, 5204),
  ('x26-sticker-zuckerstange', 'sticker', 'Zuckerstange', 'kapsel', 'gewoehnlich', null, null, '🍬', 'weihnachten-2026', null, '2027-01-15', true, 5205),
-- Weihnachts-Kapsel: Selten
  ('x26-rahmen-adventskranz', 'rahmen', 'Adventskranz', 'kapsel', 'selten', null, 'rahmen-adventskranz', null, 'weihnachten-2026', null, '2027-01-15', true, 5300),
  ('x26-rahmen-schneekugel', 'rahmen', 'Schneekugel', 'kapsel', 'selten', null, 'rahmen-schneekugel', null, 'weihnachten-2026', null, '2027-01-15', true, 5301),
  ('x26-schrift-goldschrift', 'schrift', 'Goldschrift', 'kapsel', 'selten', null, 'schrift-goldschrift', null, 'weihnachten-2026', null, '2027-01-15', true, 5302),
-- Weihnachts-Kapsel: Episch
  ('x26-animation-kerzen', 'animation', 'Kerzenflackern', 'kapsel', 'episch', null, 'animation-kerzen', null, 'weihnachten-2026', null, '2027-01-15', true, 5400),
  ('x26-animation-schneefall', 'animation', 'Schneefall', 'kapsel', 'episch', null, 'animation-schneefall', null, 'weihnachten-2026', null, '2027-01-15', true, 5401),
  ('x26-rahmen-lichterkranz', 'rahmen', 'Lichterkranz', 'kapsel', 'episch', null, 'rahmen-lichterkranz', null, 'weihnachten-2026', null, '2027-01-15', true, 5402),
-- Weihnachts-Kapsel: Legendaer (Seitendesigns)
  ('x26-design-tannenzauber', 'design', 'Tannenzauber', 'kapsel', 'legendaer', null, 'design-tannenzauber', null, 'weihnachten-2026', null, '2027-01-15', true, 5500),
  ('x26-design-schneegestoeber', 'design', 'Schneegestöber', 'kapsel', 'legendaer', null, 'design-schneegestoeber', null, 'weihnachten-2026', null, '2027-01-15', true, 5501),
  ('x26-design-zuckerstange', 'design', 'Zuckerstange', 'kapsel', 'legendaer', null, 'design-zuckerstange', null, 'weihnachten-2026', null, '2027-01-15', true, 5502)
on conflict (id) do update set art = excluded.art, name = excluded.name, quelle = excluded.quelle, stufe = excluded.stufe,
  preis = excluded.preis, klasse = excluded.klasse, wert = excluded.wert, event = excluded.event, aktiv_von = excluded.aktiv_von,
  aktiv_bis = excluded.aktiv_bis, aktiv = excluded.aktiv, sort = excluded.sort;

-- Bereichs-Designs: je Look sechs Bereiche, Weihnachts-Kapsel Selten
insert into public.pk_items (id, art, name, quelle, stufe, preis, klasse, wert, event, aktiv_von, aktiv_bis, aktiv, sort, bereich)
select 'x26-bx-' || l.k || '-' || b.k, 'bereich', l.n || ': ' || b.n, 'kapsel', 'selten', null, 'bx-' || l.k, null, 'weihnachten-2026', null, '2027-01-15', true,
  5600 + l.o * 10 + b.o, b.k
from (values ('tanne', 'Tanne', 0), ('schnee', 'Schnee', 1), ('zucker', 'Zucker', 2)) l(k, n, o)
cross join (values ('wunschliste', 'Wunschliste', 0), ('gaming', 'Gaming', 1), ('games', 'Games', 2), ('haushalt', 'Haushalt', 3),
  ('kalender', 'Kalender', 4), ('hub', 'Hub', 5)) b(k, n, o)
on conflict (id) do update set art = excluded.art, name = excluded.name, quelle = excluded.quelle, stufe = excluded.stufe, klasse = excluded.klasse,
  event = excluded.event, aktiv_bis = excluded.aktiv_bis, aktiv = excluded.aktiv, sort = excluded.sort, bereich = excluded.bereich;
alter table public.pk_items validate constraint pk_items_bereich_art;

-- ------------------------------------------------------------------ Einmalige Boni (Startbonus Weihnachten)
create table if not exists public.pk_boni (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  name text not null check (char_length(name) between 2 and 60),
  text text not null default '' check (char_length(text) <= 300),
  skons integer not null check (skons between 0 and 1000),
  kapsel text references public.pk_kapseln on delete set null,
  kapsel_anzahl integer not null default 0 check (kapsel_anzahl between 0 and 5),
  konto_bis timestamptz not null,                                      -- nur Konten, die bis dahin angelegt sind
  ab date,
  bis date not null
);
alter table public.pk_boni enable row level security;
revoke all on public.pk_boni from anon, authenticated;
-- keine Policy: Lesen nur ueber pk_boni_offen()
-- Einmal pro Konto und Bonus (die Bonus-ID steht in notiz)
create unique index if not exists pk_ledger_bonus_einmal on public.pk_ledger (user_id, notiz) where grund = 'bonus';

insert into public.pk_boni (id, name, text, skons, kapsel, kapsel_anzahl, konto_bis, ab, bis) values
  ('weihnachtsstart-2026', 'Frohe Weihnachten!', 'Danke, dass du bei Skeison dabei bist. Zum Weihnachtsstart gibt''s ein kleines Mitbringsel.',
   300, 'weihnachten-2026', 1, '2026-12-24 23:59:59 Europe/Berlin', null, '2027-01-15')
on conflict (id) do update set name = excluded.name, text = excluded.text, skons = excluded.skons, kapsel = excluded.kapsel,
  kapsel_anzahl = excluded.kapsel_anzahl, konto_bis = excluded.konto_bis, ab = excluded.ab, bis = excluded.bis;

create or replace function private.pk_bonus_offen(p_user uuid, p_bonus public.pk_boni, p_tag date) returns boolean
language sql stable security definer set search_path = '' as $$
  select (p_bonus.ab is null or p_tag >= p_bonus.ab) and p_tag <= p_bonus.bis
    and exists (select 1 from auth.users u where u.id = p_user and u.created_at <= p_bonus.konto_bis)
    and not exists (select 1 from public.pk_ledger l where l.user_id = p_user and l.grund = 'bonus' and l.notiz = p_bonus.id);
$$;

-- Offene Boni fuer mich (fuer das Popup)
create or replace function public.pk_boni_offen() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'text', b.text, 'skons', b.skons, 'kapsel', b.kapsel,
      'kapsel_name', k.name, 'kapsel_anzahl', b.kapsel_anzahl, 'bis', b.bis) order by b.bis)
    from public.pk_boni b left join public.pk_kapseln k on k.id = b.kapsel
    where private.pk_bonus_offen(me, b, private.pk_heute())), '[]'::jsonb);
end $$;

create or replace function public.pk_bonus_abholen(p_bonus text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); b public.pk_boni; w public.pk_wallet;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into b from public.pk_boni where id = p_bonus;
  if b.id is null then raise exception 'kein_bonus'; end if;
  perform private.pk_wallet_sicher(me);
  select * into w from public.pk_wallet where user_id = me for update;
  if not private.pk_bonus_offen(me, b, private.pk_heute()) then raise exception 'kein_bonus'; end if;
  insert into public.pk_ledger (user_id, betrag, grund, notiz) values (me, b.skons, 'bonus', b.id);
  update public.pk_wallet set stand = stand + b.skons where user_id = me returning * into w;
  if b.kapsel is not null then perform private.pk_gutschein_geben(me, b.kapsel, b.kapsel_anzahl); end if;
  return jsonb_build_object('bonus', b.id, 'skons', b.skons, 'kapsel', b.kapsel, 'kapsel_anzahl', b.kapsel_anzahl, 'stand', w.stand);
end $$;

revoke all on function private.pk_bonus_offen(uuid, public.pk_boni, date) from public, anon, authenticated;
revoke all on function public.pk_boni_offen(), public.pk_bonus_abholen(text) from public, anon;
grant execute on function public.pk_boni_offen(), public.pk_bonus_abholen(text) to authenticated;

commit;

-- Pruefen: select art, quelle, stufe, count(*) from public.pk_items where event = 'weihnachten-2026' group by 1, 2, 3 order by 2, 3, 1;
