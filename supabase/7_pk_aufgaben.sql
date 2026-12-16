-- Skons: Aufgaben. Prolog fuer alle (3 Pflicht-, 9 freiwillige Schritte), danach je Monat 4 Aufgaben (ab Januar 2027).
-- Einspielen nach 5_pk_kapseln.sql und 6_pk_weihnachten.sql. Mehrfach ausfuehrbar. Rueckweg: 7_pk_aufgaben_rueckweg.sql
-- Grundsatz: Der Server zaehlt selbst nach (vorhandene Tabellen). Nur Seitenbesuche meldet der Browser (pk_besuch),
-- die bringen hoechstens 15 Skons und nur im Prolog. Abholen ist ein Klick (pk_aufgabe_abholen), einmal je Aufgabe und Zeitraum.
begin;

-- ------------------------------------------------------------------ Tabellen
create table if not exists public.pk_aufgaben (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  art text not null check (art in ('prolog', 'monat')),
  titel text not null check (char_length(titel) between 2 and 60),
  text text not null default '' check (char_length(text) <= 200),
  icon text not null default '⭐' check (char_length(icon) between 1 and 16),
  pruefung text not null check (pruefung in ('konto', 'wuensche', 'geburtstag', 'freund', 'besuch-gaming', 'besuch-tutorial', 'besuch-haushalt',
    'gp_konto', 'kalender', 'games', 'kosmetik', 'feedback', 'kapsel', 'geschenk_anlass', 'termin', 'abholen_tage', 'vorschlag', 'gekauft',
    'haushalt', 'spielrunde', 'karten', 'liste_anlass')),
  ziel integer not null default 1 check (ziel between 1 and 31),
  skons integer not null check (skons between 0 and 200),
  pflicht boolean not null default false,
  sort integer not null default 0,
  aktiv boolean not null default true
);
-- Feste Aufgaben je Monat (fehlt ein Monat, waehlt der Server 4 aus dem Pool)
create table if not exists public.pk_aufgaben_monat (
  monat text not null check (monat ~ '^\d{4}-\d{2}$'),
  platz smallint not null check (platz between 1 and 4),
  aufgabe text not null references public.pk_aufgaben on delete cascade,
  primary key (monat, platz)
);
-- Abgeholt (periode = 'prolog' oder 'YYYY-MM'); dazu 'prolog-abschluss' und 'monat-komplett'
create table if not exists public.pk_aufgaben_erledigt (
  user_id uuid not null references auth.users on delete cascade,
  aufgabe text not null check (aufgabe ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  periode text not null check (periode = 'prolog' or periode ~ '^\d{4}-\d{2}$'),
  skons integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, aufgabe, periode)
);
-- Eine Aufgabe je Monat tauschen
create table if not exists public.pk_aufgaben_tausch (
  user_id uuid not null references auth.users on delete cascade,
  monat text not null check (monat ~ '^\d{4}-\d{2}$'),
  platz smallint not null check (platz between 1 and 4),
  aufgabe text not null references public.pk_aufgaben on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, monat)
);
-- Seitenbesuche (vom Browser gemeldet, einmal je Ort)
create table if not exists public.pk_besuche (
  user_id uuid not null references auth.users on delete cascade,
  ort text not null check (ort in ('gaming', 'tutorial', 'haushalt', 'kalender', 'games', 'hub')),
  created_at timestamptz not null default now(),
  primary key (user_id, ort)
);
-- Zeitpunkte, die sonst nirgends stehen (z. B. "als gekauft abgehakt")
create table if not exists public.pk_aufgaben_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  art text not null check (art in ('gekauft')),
  ref uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, art, ref)
);

alter table public.pk_aufgaben enable row level security;
alter table public.pk_aufgaben_monat enable row level security;
alter table public.pk_aufgaben_erledigt enable row level security;
alter table public.pk_aufgaben_tausch enable row level security;
alter table public.pk_besuche enable row level security;
alter table public.pk_aufgaben_log enable row level security;
revoke all on public.pk_aufgaben, public.pk_aufgaben_monat, public.pk_aufgaben_erledigt, public.pk_aufgaben_tausch, public.pk_besuche,
  public.pk_aufgaben_log from anon, authenticated;
grant select on public.pk_aufgaben, public.pk_aufgaben_monat, public.pk_aufgaben_erledigt, public.pk_aufgaben_tausch, public.pk_besuche to authenticated;
drop policy if exists "Aufgaben: Katalog fuer alle" on public.pk_aufgaben;
create policy "Aufgaben: Katalog fuer alle" on public.pk_aufgaben for select to authenticated using (true);
drop policy if exists "Aufgaben: Monate fuer alle" on public.pk_aufgaben_monat;
create policy "Aufgaben: Monate fuer alle" on public.pk_aufgaben_monat for select to authenticated using (true);
drop policy if exists "Aufgaben: eigene erledigt" on public.pk_aufgaben_erledigt;
create policy "Aufgaben: eigene erledigt" on public.pk_aufgaben_erledigt for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Aufgaben: eigener Tausch" on public.pk_aufgaben_tausch;
create policy "Aufgaben: eigener Tausch" on public.pk_aufgaben_tausch for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Aufgaben: eigene Besuche" on public.pk_besuche;
create policy "Aufgaben: eigene Besuche" on public.pk_besuche for select to authenticated using (user_id = (select auth.uid()));
-- pk_aufgaben_log: keine Policy, nur Funktionen

-- ------------------------------------------------------------------ Katalog
insert into public.pk_aufgaben (id, art, titel, text, icon, pruefung, ziel, skons, pflicht, sort) values
-- Prolog: Pflicht
  ('p-konto', 'prolog', 'Konto anlegen', 'Schon erledigt, willkommen bei Skeison!', '👋', 'konto', 1, 25, true, 1),
  ('p-liste', 'prolog', 'Erste Wunschliste mit einem Wunsch', 'Wunschliste öffnen, Liste anlegen, einen Wunsch eintragen.', '🎁', 'wuensche', 1, 50, true, 2),
  ('p-hub', 'prolog', 'Gaming-Hub ansehen', 'Einmal ins Gaming-Profil schauen.', '🎮', 'besuch-gaming', 1, 15, true, 3),
-- Prolog: freiwillig
  ('p-geburtstag', 'prolog', 'Geburtstag eintragen', 'Im Profil. Damit klappen Geburtstags-Aufgaben und dein Geburtstags-Bonus.', '🎂', 'geburtstag', 1, 30, false, 10),
  ('p-freund', 'prolog', 'Einen Freund hinzufügen', 'Mit Freundescode oder Einladungslink.', '🤝', 'freund', 1, 40, false, 11),
  ('p-tutorial', 'prolog', 'Wunschlisten-Anleitung ansehen', 'Die Schritt-für-Schritt-Anleitung in der Wunschliste.', '📖', 'besuch-tutorial', 1, 15, false, 12),
  ('p-gaming-konto', 'prolog', 'Ein Gaming-Konto verknüpfen', 'Steam, Riot, Epic, Minecraft und mehr.', '🕹️', 'gp_konto', 1, 40, false, 13),
  ('p-kalender', 'prolog', 'Einem Gruppen-Kalender beitreten', 'Oder selbst einen anlegen.', '📅', 'kalender', 1, 30, false, 14),
  ('p-games', 'prolog', 'Skeison Games ausprobieren', 'Eine Spielrunde mitspielen oder eine Karte sammeln.', '🎲', 'games', 1, 30, false, 15),
  ('p-haushalt', 'prolog', 'Haushalt ansehen', 'Einmal den Haushaltsmanager öffnen.', '🧹', 'besuch-haushalt', 1, 15, false, 16),
  ('p-kosmetik', 'prolog', 'Etwas aus dem Shop anlegen', 'Namensfarbe, Rahmen, Sticker …', '✨', 'kosmetik', 1, 20, false, 17),
  ('p-feedback', 'prolog', 'Feedback oder Idee schicken', 'Über den Feedback-Knopf auf jeder Seite.', '💬', 'feedback', 1, 20, false, 18),
-- Monat: Pool
  ('m-geschenk', 'monat', 'Besorge etwas für einen Geburtstag', 'Reserviere etwas auf der Liste eines Freundes, der in den nächsten 45 Tagen Geburtstag oder einen Anlass hat.', '🎂', 'geschenk_anlass', 1, 80, false, 100),
  ('m-wuensche', 'monat', 'Halte deine Wunschliste frisch', 'Trag 3 neue Wünsche ein.', '📝', 'wuensche', 3, 50, false, 101),
  ('m-termin', 'monat', 'Plane etwas zusammen', 'Leg einen Termin im Gruppen-Kalender an oder sag zu.', '📅', 'termin', 1, 50, false, 102),
  ('m-abholen', 'monat', 'Bleib dran', 'Hol an 15 Tagen deine Skons ab.', '🔥', 'abholen_tage', 15, 60, false, 103),
  ('m-vorschlag', 'monat', 'Hilf beim Schenken', 'Mach einen Vorschlag auf der Liste eines Freundes.', '💡', 'vorschlag', 1, 50, false, 104),
  ('m-gekauft', 'monat', 'Geschenk besorgt', 'Hak etwas Reserviertes als gekauft ab.', '🛍️', 'gekauft', 1, 60, false, 105),
  ('m-haushalt', 'monat', 'Pack im Haushalt mit an', 'Erledige 3 Haushaltsaufgaben.', '🧹', 'haushalt', 3, 50, false, 106),
  ('m-spielrunde', 'monat', 'Spieleabend', 'Spiel eine Runde mit, die in Skeison Games eingetragen ist.', '🎲', 'spielrunde', 1, 50, false, 107),
  ('m-karten', 'monat', 'Sammler', 'Nimm 5 Karten in deine Sammlung auf.', '🃏', 'karten', 5, 50, false, 108),
  ('m-freund', 'monat', 'Neue Leute', 'Füge einen neuen Freund hinzu.', '🤝', 'freund', 1, 60, false, 109),
  ('m-kapsel', 'monat', 'Glückspilz', 'Öffne eine Kapsel.', '🎰', 'kapsel', 1, 40, false, 110),
  ('m-anlass', 'monat', 'Plane voraus', 'Leg eine Wunschliste mit Anlass und Datum an.', '🗓️', 'liste_anlass', 1, 50, false, 111)
on conflict (id) do update set art = excluded.art, titel = excluded.titel, text = excluded.text, icon = excluded.icon, pruefung = excluded.pruefung,
  ziel = excluded.ziel, skons = excluded.skons, pflicht = excluded.pflicht, sort = excluded.sort;

insert into public.pk_aufgaben_monat (monat, platz, aufgabe) values
  ('2027-01', 1, 'm-geschenk'), ('2027-01', 2, 'm-wuensche'), ('2027-01', 3, 'm-termin'), ('2027-01', 4, 'm-abholen'),
  ('2027-02', 1, 'm-gekauft'), ('2027-02', 2, 'm-anlass'), ('2027-02', 3, 'm-spielrunde'), ('2027-02', 4, 'm-abholen'),
  ('2027-03', 1, 'm-geschenk'), ('2027-03', 2, 'm-freund'), ('2027-03', 3, 'm-karten'), ('2027-03', 4, 'm-abholen')
on conflict (monat, platz) do update set aufgabe = excluded.aufgabe;

-- Belohnung fuer den Prolog (nicht kaufbar, nicht ziehbar)
insert into public.pk_items (id, art, name, quelle, stufe, preis, klasse, wert, event, aktiv_von, aktiv_bis, aktiv, sort) values
  ('sticker-entdecker', 'sticker', 'Entdecker', 'belohnung', null, null, null, '🧭', null, null, null, true, 9001)
on conflict (id) do update set art = excluded.art, name = excluded.name, quelle = excluded.quelle, wert = excluded.wert;

-- ------------------------------------------------------------------ Hilfsfunktionen
create or replace function private.pk_aufgaben_start() returns text language sql immutable set search_path = '' as $$ select '2027-01'; $$;

-- Wie oft hat p_user die Pruefung im Zeitraum erfuellt?
create or replace function private.pk_aufgabe_ist(p_user uuid, p_pruefung text, p_von timestamptz, p_bis timestamptz) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare n int := 0;
begin
  case p_pruefung
  when 'konto' then n := 1;
  when 'wuensche' then
    select count(*) into n from public.wl_items i join public.wl_lists l on l.id = i.list_id
    where l.owner = p_user and i.created_at >= p_von and i.created_at < p_bis;
  when 'geburtstag' then
    select count(*) into n from public.wl_profile_private where id = p_user and birthday is not null;
  when 'freund' then
    select count(*) into n from public.wl_friendships f where f.status = 'accepted' and (f.requester = p_user or f.addressee = p_user)
      and f.created_at >= p_von and f.created_at < p_bis;
  when 'besuch-gaming', 'besuch-tutorial', 'besuch-haushalt' then
    select count(*) into n from public.pk_besuche where user_id = p_user and ort = substr(p_pruefung, 8);
  when 'gp_konto' then
    select count(*) into n from public.gp_accounts where owner = p_user and created_at >= p_von and created_at < p_bis;
  when 'kalender' then
    select count(*) into n from public.grp_members where user_id = p_user and status = 'member'
      and coalesce(joined_at, created_at) >= p_von and coalesce(joined_at, created_at) < p_bis;
  when 'games' then
    select (select count(*) from public.sp_meeting_players where user_id = p_user)
         + (select count(*) from public.sc_cards where owner = p_user and created_at >= p_von and created_at < p_bis) into n;
  when 'kosmetik' then
    select count(*) into n from public.pk_equipped where user_id = p_user;
  when 'feedback' then
    select count(*) into n from public.wl_feedback where user_id = p_user and created_at >= p_von and created_at < p_bis;
  when 'kapsel' then
    select count(*) into n from public.pk_pulls where user_id = p_user and created_at >= p_von and created_at < p_bis;
  when 'geschenk_anlass' then
    -- Reservierung auf der Liste eines bestaetigten Freundes, der binnen 45 Tagen Geburtstag hat oder dessen Liste ein Datum binnen 45 Tagen hat
    select count(*) into n from public.wl_reservations r
      join public.wl_items i on i.id = r.item_id
      join public.wl_lists l on l.id = i.list_id
      left join public.wl_profile_private pp on pp.id = l.owner
    where r.user_id = p_user and l.owner <> p_user and r.created_at >= p_von and r.created_at < p_bis
      and exists (select 1 from public.wl_friendships f where f.status = 'accepted'
                  and ((f.requester = p_user and f.addressee = l.owner) or (f.addressee = p_user and f.requester = l.owner)))
      and ((l.event_date is not null and l.event_date between (r.created_at at time zone 'Europe/Berlin')::date and (r.created_at at time zone 'Europe/Berlin')::date + 45)
        or (pp.birthday is not null and (
             select case when g < d then (g + interval '1 year')::date else g end - d <= 45
             from (select (r.created_at at time zone 'Europe/Berlin')::date d,
                          (pp.birthday + make_interval(years => extract(year from (r.created_at at time zone 'Europe/Berlin'))::int - extract(year from pp.birthday)::int))::date g) x)));
  when 'termin' then
    select (select count(*) from public.grp_events where created_by = p_user and created_at >= p_von and created_at < p_bis)
         + (select count(*) from public.grp_event_rsvp where user_id = p_user and answer = 'yes' and updated_at >= p_von and updated_at < p_bis) into n;
  when 'abholen_tage' then
    select count(*) into n from public.pk_ledger where user_id = p_user and grund in ('daily', 'special')
      and tag >= (p_von at time zone 'Europe/Berlin')::date and tag < (p_bis at time zone 'Europe/Berlin')::date;
  when 'vorschlag' then
    select count(*) into n from public.wl_suggestions s join public.wl_lists l on l.id = s.list_id
    where s.author = p_user and l.owner <> p_user and s.created_at >= p_von and s.created_at < p_bis;
  when 'gekauft' then
    select count(*) into n from public.pk_aufgaben_log where user_id = p_user and art = 'gekauft' and created_at >= p_von and created_at < p_bis;
  when 'haushalt' then
    select count(*) into n from public.hh_log where user_id = p_user and kind = 'done' and at >= p_von and at < p_bis;
  when 'spielrunde' then
    select count(distinct r.id) into n from public.sp_rounds r join public.sp_meeting_players p on p.meeting_id = r.meeting_id and p.user_id = p_user
    where r.created_at >= p_von and r.created_at < p_bis;
  when 'karten' then
    select count(*) into n from public.sc_cards where owner = p_user and created_at >= p_von and created_at < p_bis;
  when 'liste_anlass' then
    select count(*) into n from public.wl_lists where owner = p_user and event_date is not null and created_at >= p_von and created_at < p_bis;
  else n := 0;
  end case;
  return coalesce(n, 0);
end $$;

-- Die 4 Aufgaben eines Monats fuer eine Person (fester Plan oder Auswahl aus dem Pool, dazu ihr Tausch)
create or replace function private.pk_monat_liste(p_user uuid, p_monat text) returns table (platz smallint, aufgabe text, getauscht boolean)
language sql stable security definer set search_path = '' as $$
  with plan as (
    select m.platz, m.aufgabe from public.pk_aufgaben_monat m where m.monat = p_monat
    union all
    select (row_number() over (order by md5(p_monat || a.id)))::smallint, a.id from public.pk_aufgaben a
    where a.art = 'monat' and a.aktiv and not exists (select 1 from public.pk_aufgaben_monat m where m.monat = p_monat)
  )
  select p.platz, coalesce(t.aufgabe, p.aufgabe), t.aufgabe is not null
  from plan p left join public.pk_aufgaben_tausch t on t.user_id = p_user and t.monat = p_monat and t.platz = p.platz
  where p.platz between 1 and 4
  order by p.platz;
$$;

create or replace function private.pk_prolog_fertig(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.pk_aufgaben a where a.art = 'prolog' and a.pflicht and a.aktiv
    and not exists (select 1 from public.pk_aufgaben_erledigt e where e.user_id = p_user and e.aufgabe = a.id and e.periode = 'prolog'));
$$;

-- ------------------------------------------------------------------ Funktionen fuer die Seite
-- Alles fuers Aufgaben-Popup
create or replace function public.pk_aufgaben() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); heute date := private.pk_heute(); v_monat text := to_char(private.pk_heute(), 'YYYY-MM');
  von timestamptz := (to_char(private.pk_heute(), 'YYYY-MM') || '-01')::timestamp at time zone 'Europe/Berlin';
  bis timestamptz := ((to_char(private.pk_heute(), 'YYYY-MM') || '-01')::date + interval '1 month')::timestamp at time zone 'Europe/Berlin';
  fertig boolean; frei boolean; prolog jsonb; mon jsonb; offen int := 0;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  fertig := private.pk_prolog_fertig(me);
  select coalesce(jsonb_agg(x order by (x->>'sort')::int), '[]'::jsonb) into prolog from (
    select jsonb_build_object('id', a.id, 'titel', a.titel, 'text', a.text, 'icon', a.icon, 'pflicht', a.pflicht, 'ziel', a.ziel, 'skons', a.skons,
      'sort', a.sort, 'ist', least(private.pk_aufgabe_ist(me, a.pruefung, '-infinity', 'infinity'), a.ziel),
      'abgeholt', exists (select 1 from public.pk_aufgaben_erledigt e where e.user_id = me and e.aufgabe = a.id and e.periode = 'prolog')) x
    from public.pk_aufgaben a where a.art = 'prolog' and a.aktiv) s;
  offen := (select count(*) from jsonb_array_elements(prolog) p where not (p->>'abgeholt')::boolean and (p->>'ist')::int >= (p->>'ziel')::int);

  frei := fertig and v_monat >= private.pk_aufgaben_start();
  select coalesce(jsonb_agg(x order by (x->>'platz')::int), '[]'::jsonb) into mon from (
    select jsonb_build_object('platz', l.platz, 'id', a.id, 'titel', a.titel, 'text', a.text, 'icon', a.icon, 'ziel', a.ziel, 'skons', a.skons,
      'getauscht', l.getauscht, 'ist', least(private.pk_aufgabe_ist(me, a.pruefung, von, bis), a.ziel),
      'abgeholt', exists (select 1 from public.pk_aufgaben_erledigt e where e.user_id = me and e.aufgabe = a.id and e.periode = v_monat)) x
    from private.pk_monat_liste(me, v_monat) l join public.pk_aufgaben a on a.id = l.aufgabe) s;
  if frei then
    offen := offen + (select count(*) from jsonb_array_elements(mon) p where not (p->>'abgeholt')::boolean and (p->>'ist')::int >= (p->>'ziel')::int);
  end if;

  return jsonb_build_object(
    'heute', heute, 'offen', offen,
    'prolog', jsonb_build_object('fertig', fertig, 'schritte', prolog,
      'abschluss', exists (select 1 from public.pk_aufgaben_erledigt e where e.user_id = me and e.aufgabe = 'prolog-abschluss')),
    'monat', jsonb_build_object('monat', v_monat, 'start', private.pk_aufgaben_start(), 'frei', frei,
      'tage_rest', ((to_char(heute, 'YYYY-MM') || '-01')::date + interval '1 month')::date - heute,
      'aufgaben', case when frei then mon else '[]'::jsonb end,
      'tausch_frei', frei and not exists (select 1 from public.pk_aufgaben_tausch t where t.user_id = me and t.monat = v_monat),
      'komplett', exists (select 1 from public.pk_aufgaben_erledigt e where e.user_id = me and e.aufgabe = 'monat-komplett' and e.periode = v_monat)));
end $$;

-- Eine fertige Aufgabe abholen. Prolog fertig: Abzeichen + Gratis-Kapsel. Monat komplett: Selten-Kapsel.
create or replace function public.pk_aufgabe_abholen(p_aufgabe text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); a public.pk_aufgaben; w public.pk_wallet; v_monat text := to_char(private.pk_heute(), 'YYYY-MM'); v_periode text;
  von timestamptz := '-infinity'; bis timestamptz := 'infinity'; extra jsonb := null; war_fertig boolean; n int;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into a from public.pk_aufgaben where id = p_aufgabe and aktiv;
  if a.id is null then raise exception 'keine_aufgabe'; end if;
  perform private.pk_wallet_sicher(me);
  select * into w from public.pk_wallet where user_id = me for update;   -- serialisiert Abholen je Konto
  if a.art = 'prolog' then
    v_periode := 'prolog';
  else
    if v_monat < private.pk_aufgaben_start() or not private.pk_prolog_fertig(me) then raise exception 'noch_nicht'; end if;
    if not exists (select 1 from private.pk_monat_liste(me, v_monat) l where l.aufgabe = a.id) then raise exception 'keine_aufgabe'; end if;
    v_periode := v_monat;
    von := (v_monat || '-01')::timestamp at time zone 'Europe/Berlin';
    bis := ((v_monat || '-01')::date + interval '1 month')::timestamp at time zone 'Europe/Berlin';
  end if;
  if exists (select 1 from public.pk_aufgaben_erledigt e where e.user_id = me and e.aufgabe = a.id and e.periode = v_periode) then raise exception 'schon'; end if;
  if private.pk_aufgabe_ist(me, a.pruefung, von, bis) < a.ziel then raise exception 'nicht_fertig'; end if;
  war_fertig := private.pk_prolog_fertig(me);

  insert into public.pk_aufgaben_erledigt (user_id, aufgabe, periode, skons) values (me, a.id, v_periode, a.skons);
  insert into public.pk_ledger (user_id, betrag, grund, notiz) values (me, a.skons, 'aufgabe', a.id || '@' || v_periode);
  update public.pk_wallet set stand = stand + a.skons where user_id = me;

  if a.art = 'prolog' and not war_fertig and private.pk_prolog_fertig(me) then
    insert into public.pk_aufgaben_erledigt (user_id, aufgabe, periode, skons) values (me, 'prolog-abschluss', 'prolog', 0) on conflict do nothing;
    insert into public.pk_inventory (user_id, item_id, herkunft) values (me, 'sticker-entdecker', 'belohnung') on conflict do nothing;
    perform private.pk_gutschein_geben(me, 'normal', 1);
    extra := jsonb_build_object('art', 'prolog', 'item', 'sticker-entdecker', 'kapsel', 'normal');
  elsif a.art = 'monat' and (select count(*) from private.pk_monat_liste(me, v_monat) l
        join public.pk_aufgaben_erledigt e on e.user_id = me and e.aufgabe = l.aufgabe and e.periode = v_monat) = 4 then
    insert into public.pk_aufgaben_erledigt (user_id, aufgabe, periode, skons) values (me, 'monat-komplett', v_monat, 0) on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      perform private.pk_gutschein_geben(me, 'selten', 1);
      extra := jsonb_build_object('art', 'monat', 'kapsel', 'selten');
    end if;
  end if;
  select * into w from public.pk_wallet where user_id = me;
  return jsonb_build_object('aufgabe', a.id, 'skons', a.skons, 'stand', w.stand, 'bonus', extra);
end $$;

-- Eine Monatsaufgabe tauschen (einmal je Monat, nur wenn sie noch nicht abgeholt ist)
create or replace function public.pk_aufgabe_tauschen(p_platz integer) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); v_monat text := to_char(private.pk_heute(), 'YYYY-MM'); alt text; neu text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if v_monat < private.pk_aufgaben_start() or not private.pk_prolog_fertig(me) then raise exception 'noch_nicht'; end if;
  if p_platz not between 1 and 4 then raise exception 'platz'; end if;
  perform private.pk_wallet_sicher(me);
  perform 1 from public.pk_wallet where user_id = me for update;
  if exists (select 1 from public.pk_aufgaben_tausch t where t.user_id = me and t.monat = v_monat) then raise exception 'schon_getauscht'; end if;
  select l.aufgabe into alt from private.pk_monat_liste(me, v_monat) l where l.platz = p_platz;
  if exists (select 1 from public.pk_aufgaben_erledigt e where e.user_id = me and e.aufgabe = alt and e.periode = v_monat) then raise exception 'schon'; end if;
  select a.id into neu from public.pk_aufgaben a where a.art = 'monat' and a.aktiv
    and a.id not in (select l.aufgabe from private.pk_monat_liste(me, v_monat) l)
    order by md5(me::text || v_monat || a.id) limit 1;
  if neu is null then raise exception 'kein_ersatz'; end if;
  insert into public.pk_aufgaben_tausch (user_id, monat, platz, aufgabe) values (me, v_monat, p_platz, neu);
  return jsonb_build_object('platz', p_platz, 'alt', alt, 'neu', neu);
end $$;

-- Seitenbesuch melden (einmal je Ort)
create or replace function public.pk_besuch(p_ort text) returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_ort not in ('gaming', 'tutorial', 'haushalt', 'kalender', 'games', 'hub') then raise exception 'ort'; end if;
  insert into public.pk_besuche (user_id, ort) values (auth.uid(), p_ort) on conflict do nothing;
end $$;

-- Fortschritt fuers Profil (nur wer das Profil sehen darf; nur Zahlen, keine Aufgaben)
create or replace function public.pk_aufgaben_profil(p_ids uuid[]) returns table (user_id uuid, prolog_fertig boolean, monat text, monat_erledigt integer)
language sql stable security definer set search_path = '' as $$
  select u.id, private.pk_prolog_fertig(u.id), to_char(private.pk_heute(), 'YYYY-MM'),
    (select count(*)::int from public.pk_aufgaben_erledigt e join public.pk_aufgaben a on a.id = e.aufgabe
      where e.user_id = u.id and a.art = 'monat' and e.periode = to_char(private.pk_heute(), 'YYYY-MM'))
  from unnest(p_ids[1:200]) u(id)
  where private.pk_sichtbar(u.id, auth.uid());
$$;

-- "Als gekauft abgehakt": Zeitpunkt merken (wl_reservations hat dafuer keine Spalte)
create or replace function private.pk_gekauft_merken() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.purchased and (tg_op = 'INSERT' or not old.purchased) and exists (select 1 from auth.users where id = new.user_id) then
    insert into public.pk_aufgaben_log (user_id, art, ref) values (new.user_id, 'gekauft', new.item_id) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists pk_gekauft_merken on public.wl_reservations;
create trigger pk_gekauft_merken after insert or update of purchased on public.wl_reservations for each row execute function private.pk_gekauft_merken();

revoke all on function private.pk_aufgaben_start(), private.pk_aufgabe_ist(uuid, text, timestamptz, timestamptz), private.pk_monat_liste(uuid, text),
  private.pk_prolog_fertig(uuid), private.pk_gekauft_merken() from public, anon, authenticated;
revoke all on function public.pk_aufgaben(), public.pk_aufgabe_abholen(text), public.pk_aufgabe_tauschen(integer), public.pk_besuch(text),
  public.pk_aufgaben_profil(uuid[]) from public, anon;
grant execute on function public.pk_aufgaben(), public.pk_aufgabe_abholen(text), public.pk_aufgabe_tauschen(integer), public.pk_besuch(text),
  public.pk_aufgaben_profil(uuid[]) to authenticated;

commit;

-- Pruefen: select a.id, a.titel from public.pk_aufgaben_monat m join public.pk_aufgaben a on a.id = m.aufgabe where m.monat = '2027-01' order by m.platz;
-- Monat festlegen (ersetzt die automatische Auswahl): insert into public.pk_aufgaben_monat values ('2027-04', 1, 'm-geschenk'), ... (4 Plaetze)
