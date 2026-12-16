-- Skons: Kapsel-Stufen (Normal, Event, Selten, Episch, Legendaer), Gutscheine fuer Gratis-Kapseln, Duplikate je Stufe.
-- Einspielen nach 1_pk_grundlage.sql und 2_pk_katalog.sql, vor 6_pk_weihnachten.sql. Mehrfach ausfuehrbar.
-- Rueckweg: 5_pk_kapseln_rueckweg.sql (erst 7, dann 6 zurueck).
-- Abwaertskompatibel: pk_ziehen und pk_chancen bleiben fuer die alte Seite und meinen die normale Kapsel.
-- Event-Sachen kommen ab jetzt nur aus ihrer Event-Kapsel (die anderen Kapseln ziehen nur Sachen ohne Event).
begin;

-- ------------------------------------------------------------------ Tabellen
create table if not exists public.pk_kapseln (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  name text not null check (char_length(name) between 2 and 40),
  preis integer not null check (preis >= 25),
  zehner boolean not null default false,                              -- 10er fuer den Preis von 9
  event text check (event ~ '^[a-z0-9-]{2,40}$'),                    -- gesetzt: zieht nur Sachen dieses Events
  zurueck_min integer not null check (zurueck_min >= 0),
  zurueck_max integer not null check (zurueck_max >= zurueck_min),   -- "Skons zurueck" in 10 gleichen Schritten
  aktiv_von date,
  aktiv_bis date,
  aktiv boolean not null default true,
  sort integer not null default 0
);
create table if not exists public.pk_kapsel_chancen (
  kapsel text not null references public.pk_kapseln on delete cascade,
  ergebnis text not null check (ergebnis in ('niete', 'zurueck', 'gewoehnlich', 'selten', 'episch', 'legendaer')),
  promille integer not null check (promille between 0 and 1000),
  sort smallint not null default 0,
  primary key (kapsel, ergebnis)
);
-- Gratis-Kapseln anderer Stufen (die normale zaehlt weiter in pk_wallet.gratis_kapseln)
create table if not exists public.pk_kapsel_gutscheine (
  user_id uuid not null references auth.users on delete cascade,
  kapsel text not null references public.pk_kapseln on delete cascade,
  anzahl integer not null default 0 check (anzahl between 0 and 50),
  primary key (user_id, kapsel)
);
alter table public.pk_pulls add column if not exists kapsel text not null default 'normal';

-- Neue Buchungsgruende: Aufgaben und einmalige Boni
alter table public.pk_ledger drop constraint if exists pk_ledger_grund_check;
alter table public.pk_ledger add constraint pk_ledger_grund_check check (grund in ('daily', 'special', 'meilenstein', 'kauf', 'kapsel', 'kapsel_zurueck',
  'upload', 'name', 'admin', 'mc_shop', 'aufgabe', 'bonus'));

alter table public.pk_kapseln enable row level security;
alter table public.pk_kapsel_chancen enable row level security;
alter table public.pk_kapsel_gutscheine enable row level security;
revoke all on public.pk_kapseln, public.pk_kapsel_chancen, public.pk_kapsel_gutscheine from anon, authenticated;
grant select on public.pk_kapseln, public.pk_kapsel_chancen, public.pk_kapsel_gutscheine to authenticated;
drop policy if exists "Skons: Kapseln fuer alle" on public.pk_kapseln;
create policy "Skons: Kapseln fuer alle" on public.pk_kapseln for select to authenticated using (true);
drop policy if exists "Skons: Kapsel-Chancen fuer alle" on public.pk_kapsel_chancen;
create policy "Skons: Kapsel-Chancen fuer alle" on public.pk_kapsel_chancen for select to authenticated using (true);
drop policy if exists "Skons: eigene Gutscheine" on public.pk_kapsel_gutscheine;
create policy "Skons: eigene Gutscheine" on public.pk_kapsel_gutscheine for select to authenticated using (user_id = (select auth.uid()));

-- ------------------------------------------------------------------ Katalog der Kapseln und Chancen (Promille, je Kapsel Summe 1000)
insert into public.pk_kapseln (id, name, preis, zehner, event, zurueck_min, zurueck_max, aktiv_von, aktiv_bis, aktiv, sort) values
  ('normal', 'Kapsel', 100, true, null, 50, 150, null, null, true, 1),
  ('weihnachten-2026', 'Weihnachts-Kapsel', 150, true, 'weihnachten-2026', 75, 225, null, '2027-01-15', true, 2),
  ('selten', 'Selten-Kapsel', 200, true, null, 100, 300, null, null, true, 3),
  ('episch', 'Episch-Kapsel', 500, false, null, 250, 750, null, null, true, 4),
  ('legendaer', 'Legendär-Kapsel', 1500, false, null, 750, 2250, null, null, true, 5)
on conflict (id) do update set name = excluded.name, preis = excluded.preis, zehner = excluded.zehner, event = excluded.event,
  zurueck_min = excluded.zurueck_min, zurueck_max = excluded.zurueck_max, aktiv_von = excluded.aktiv_von, aktiv_bis = excluded.aktiv_bis,
  aktiv = excluded.aktiv, sort = excluded.sort;

insert into public.pk_kapsel_chancen (kapsel, ergebnis, promille, sort) values
  ('normal', 'niete', 100, 1), ('normal', 'zurueck', 120, 2), ('normal', 'gewoehnlich', 480, 3), ('normal', 'selten', 210, 4), ('normal', 'episch', 70, 5), ('normal', 'legendaer', 20, 6),
  ('weihnachten-2026', 'niete', 80, 1), ('weihnachten-2026', 'zurueck', 100, 2), ('weihnachten-2026', 'gewoehnlich', 440, 3), ('weihnachten-2026', 'selten', 250, 4), ('weihnachten-2026', 'episch', 100, 5), ('weihnachten-2026', 'legendaer', 30, 6),
  ('selten', 'niete', 50, 1), ('selten', 'zurueck', 80, 2), ('selten', 'gewoehnlich', 250, 3), ('selten', 'selten', 440, 4), ('selten', 'episch', 140, 5), ('selten', 'legendaer', 40, 6),
  ('episch', 'niete', 30, 1), ('episch', 'zurueck', 70, 2), ('episch', 'gewoehnlich', 0, 3), ('episch', 'selten', 420, 4), ('episch', 'episch', 400, 5), ('episch', 'legendaer', 80, 6),
  ('legendaer', 'niete', 20, 1), ('legendaer', 'zurueck', 50, 2), ('legendaer', 'gewoehnlich', 0, 3), ('legendaer', 'selten', 0, 4), ('legendaer', 'episch', 580, 5), ('legendaer', 'legendaer', 350, 6)
on conflict (kapsel, ergebnis) do update set promille = excluded.promille, sort = excluded.sort;

-- Alte Tabelle fuer die alte Seite gleich halten (normale Kapsel)
insert into public.pk_chancen (ergebnis, promille, sort) select ergebnis, promille, sort from public.pk_kapsel_chancen where kapsel = 'normal'
on conflict (ergebnis) do update set promille = excluded.promille, sort = excluded.sort;

-- ------------------------------------------------------------------ Hilfsfunktionen
-- Duplikat: Skons zurueck je Stufe des gezogenen Gegenstands
create or replace function private.pk_duplikat_skons(p_stufe text) returns integer language sql immutable set search_path = '' as $$
  select case p_stufe when 'gewoehnlich' then 20 when 'selten' then 40 when 'episch' then 100 when 'legendaer' then 250 else 20 end;
$$;
create or replace function private.pk_kapsel_jetzt(p_k public.pk_kapseln, p_tag date) returns boolean language sql stable set search_path = '' as $$
  select p_k.aktiv and (p_k.aktiv_von is null or p_tag >= p_k.aktiv_von) and (p_k.aktiv_bis is null or p_tag <= p_k.aktiv_bis);
$$;
-- Gutschein gutschreiben (intern, z. B. Aufgaben, Boni)
create or replace function private.pk_gutschein_geben(p_user uuid, p_kapsel text, p_anzahl integer) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_anzahl is null or p_anzahl < 1 then return; end if;
  if p_kapsel = 'normal' then
    perform private.pk_wallet_sicher(p_user);
    update public.pk_wallet set gratis_kapseln = least(gratis_kapseln + p_anzahl, 50) where user_id = p_user;
  else
    insert into public.pk_kapsel_gutscheine (user_id, kapsel, anzahl) values (p_user, p_kapsel, least(p_anzahl, 50))
      on conflict (user_id, kapsel) do update set anzahl = least(public.pk_kapsel_gutscheine.anzahl + p_anzahl, 50);
  end if;
end $$;

-- ------------------------------------------------------------------ Ziehen
-- Kapsel ziehen: 1x oder (wenn zehner) 10x fuer den Preis von 9. Gratis nur einzeln und nur mit Gutschein.
create or replace function public.pk_kapsel_ziehen(p_kapsel text, p_anzahl integer default 1, p_gratis boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); w public.pk_wallet; heute date := private.pk_heute(); kp public.pk_kapseln; kosten int; r int; acc int; erg text;
  it public.pk_items; n int; back int; dup boolean; out jsonb := '[]'::jsonb; gutschrift int := 0; schritt int; erg_row record; gs int;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into kp from public.pk_kapseln where id = p_kapsel;
  if kp.id is null or not private.pk_kapsel_jetzt(kp, heute) then raise exception 'keine_kapsel'; end if;
  if p_anzahl not in (1, 10) or (p_anzahl = 10 and not kp.zehner) or (p_gratis and p_anzahl <> 1) then raise exception 'anzahl'; end if;
  if (select created_at from auth.users where id = me) > now() - interval '3 days' then raise exception 'konto_zu_neu'; end if;
  if (select coalesce(sum(promille), 0) from public.pk_kapsel_chancen where kapsel = kp.id) <> 1000 then raise exception 'chancen_kaputt'; end if;
  perform private.pk_wallet_sicher(me);
  select * into w from public.pk_wallet where user_id = me for update;
  perform private.pk_tempo(me);
  kosten := case when p_gratis then 0 when p_anzahl = 10 then kp.preis * 9 else kp.preis end;
  if p_gratis then
    if kp.id = 'normal' then
      if w.gratis_kapseln < 1 then raise exception 'keine_gratis'; end if;
      update public.pk_wallet set gratis_kapseln = gratis_kapseln - 1 where user_id = me;
    else
      select anzahl into gs from public.pk_kapsel_gutscheine where user_id = me and kapsel = kp.id for update;
      if coalesce(gs, 0) < 1 then raise exception 'keine_gratis'; end if;
      update public.pk_kapsel_gutscheine set anzahl = anzahl - 1 where user_id = me and kapsel = kp.id;
    end if;
  end if;
  if w.stand < kosten then raise exception 'zu_wenig'; end if;
  update public.pk_wallet set stand = stand - kosten where user_id = me;
  insert into public.pk_ledger (user_id, betrag, grund, notiz) values (me, -kosten, 'kapsel',
    case when kp.id = 'normal' then '' else kp.id || ' ' end || p_anzahl || case when p_gratis then 'x gratis' else 'x' end);
  schritt := (kp.zurueck_max - kp.zurueck_min) / 10;

  for k in 1..p_anzahl loop
    r := private.pk_zufall(1000); acc := 0; erg := null;
    for erg_row in (select c.ergebnis, c.promille from public.pk_kapsel_chancen c where c.kapsel = kp.id order by c.sort, c.ergebnis) loop
      acc := acc + erg_row.promille;
      if r < acc then erg := erg_row.ergebnis; exit; end if;
    end loop;
    it := null; back := 0; dup := false;
    if erg = 'zurueck' then
      back := kp.zurueck_min + schritt * private.pk_zufall(11);
    elsif erg in ('gewoehnlich', 'selten', 'episch', 'legendaer') then
      select count(*) into n from public.pk_items i where i.quelle = 'kapsel' and i.stufe = erg and private.pk_item_jetzt(i, heute)
        and i.event is not distinct from kp.event;
      if n = 0 then back := private.pk_duplikat_skons(erg); dup := true;
      else
        select * into it from public.pk_items i where i.quelle = 'kapsel' and i.stufe = erg and private.pk_item_jetzt(i, heute)
          and i.event is not distinct from kp.event
          order by i.sort, i.id offset private.pk_zufall(n) limit 1;
        if exists (select 1 from public.pk_inventory where user_id = me and item_id = it.id) then back := private.pk_duplikat_skons(erg); dup := true;
        else insert into public.pk_inventory (user_id, item_id, herkunft) values (me, it.id, 'kapsel'); end if;
      end if;
    end if;
    if back > 0 then
      insert into public.pk_ledger (user_id, betrag, grund, item_id, notiz) values (me, back, 'kapsel_zurueck', it.id, case when dup then 'duplikat' else 'zurueck' end);
      gutschrift := gutschrift + back;
    end if;
    insert into public.pk_pulls (user_id, ergebnis, item_id, skons, duplikat, gratis, kapsel) values (me, erg, it.id, back, dup, p_gratis, kp.id);
    out := out || jsonb_build_object('ergebnis', erg, 'item', case when it.id is null then null else
      jsonb_build_object('id', it.id, 'name', it.name, 'art', it.art, 'klasse', it.klasse, 'wert', it.wert, 'event', it.event) end,
      'skons', back, 'duplikat', dup);
  end loop;
  update public.pk_wallet set stand = stand + gutschrift where user_id = me returning * into w;
  return jsonb_build_object('kapsel', kp.id, 'ziehungen', out, 'stand', w.stand, 'gratis_kapseln', w.gratis_kapseln,
    'gutscheine', coalesce((select jsonb_object_agg(g.kapsel, g.anzahl) from public.pk_kapsel_gutscheine g where g.user_id = me and g.anzahl > 0), '{}'::jsonb));
end $$;

-- Alte Schnittstelle: normale Kapsel
create or replace function public.pk_ziehen(p_anzahl integer default 1, p_gratis boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  return public.pk_kapsel_ziehen('normal', p_anzahl, p_gratis);
end $$;

-- Status: wie bisher, dazu Gutscheine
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
    'gutscheine', coalesce((select jsonb_object_agg(g.kapsel, g.anzahl) from public.pk_kapsel_gutscheine g where g.user_id = me and g.anzahl > 0), '{}'::jsonb),
    'name_frei', w.name_frei, 'kapsel_ab', ab, 'kapsel_ok', ab <= now(),
    'name_offen', exists (select 1 from public.pk_name_freigaben where user_id = me and verbraucht_am is null),
    'special', (select to_jsonb(s) from private.pk_special(me, heute) s),
    'equipped', coalesce((select jsonb_object_agg(e.slot, jsonb_build_object('id', i.id, 'klasse', i.klasse, 'wert', i.wert, 'name', i.name))
                 from public.pk_equipped e join public.pk_items i on i.id = e.item_id where e.user_id = me), '{}'::jsonb),
    'besitz', coalesce((select jsonb_agg(item_id order by created_at) from public.pk_inventory where user_id = me), '[]'::jsonb));
end $$;

revoke all on function private.pk_duplikat_skons(text), private.pk_kapsel_jetzt(public.pk_kapseln, date),
  private.pk_gutschein_geben(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.pk_kapsel_ziehen(text, integer, boolean) from public, anon;
grant execute on function public.pk_kapsel_ziehen(text, integer, boolean) to authenticated;

commit;

-- Pruefen: select kapsel, sum(promille) from public.pk_kapsel_chancen group by 1;   -- je 1000
