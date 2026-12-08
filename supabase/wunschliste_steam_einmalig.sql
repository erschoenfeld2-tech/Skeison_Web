-- Steam-Wunschliste: Einrichtung einmalig (08.12.2026, Branch lokal/steam-einrichtung-einmalig). NOCH NICHT LIVE.
-- Ergaenzt wunschliste_steam.sql. Loescht nichts und aendert keine Listen. Laesst sich beliebig oft ausfuehren.
--
-- 1. Pruefung (nur lesen): gibt es schon doppelte Steam-Listen? Vor dem Rest einmal ausfuehren und das Ergebnis ansehen.
--    a) mehr als eine aktive Steam-Liste je Konto (darf es wegen wl_lists_one_steam eigentlich nicht geben)
--    b) dieselbe Steam-ID in mehreren aktiven Steam-Listen (verschiedene Konten mit demselben Steam-Konto)
--    c) Konten mit aktiver Steam-Liste UND einer frueheren, per "Abgleich beenden" gestoppten Liste gleichen Titels
--       (so entsteht ein scheinbares Duplikat: beenden, dann neu uebernehmen)
--
-- select 'a_je_konto' art, owner::text schluessel, count(*) anzahl, array_agg(id order by created_at) listen
--   from public.wl_lists where source = 'steam' group by owner having count(*) > 1
-- union all
-- select 'b_je_steam_id', source_ref, count(*), array_agg(id order by created_at)
--   from public.wl_lists where source = 'steam' and source_ref is not null group by source_ref having count(*) > 1
-- union all
-- select 'c_gestoppt_und_neu', l.owner::text, count(*) + 1, array_agg(o.id order by o.created_at) || l.id
--   from public.wl_lists l join public.wl_lists o on o.owner = l.owner and o.id <> l.id and o.source is null and o.title = l.title
--   where l.source = 'steam' group by l.owner, l.id;

-- 2. Eindeutigkeit je Konto absichern, falls der Index live fehlt. Bei vorhandenen Doppelten wird er NICHT angelegt
--    (nur ein Hinweis), damit nichts geloescht werden muss.
do $$
begin
  if exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'wl_lists_one_steam') then
    raise notice 'wl_lists_one_steam ist schon da';
  elsif exists (select 1 from public.wl_lists where source = 'steam' group by owner having count(*) > 1) then
    raise notice 'Doppelte Steam-Listen vorhanden (siehe Pruefung a), Index nicht angelegt';
  else
    create unique index wl_lists_one_steam on public.wl_lists (owner) where source = 'steam';
  end if;
end $$;

-- 3. wl_steam_start ohne Wettlauf: zwei schnelle Klicks (oder Web und App gleichzeitig) liefern dieselbe Liste
--    statt eines Fehlers. Verhalten sonst wie bisher (vorhandene Liste zurueckgeben, sonst anlegen).
create or replace function public.wl_steam_start() returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.gp_accounts where owner = me and kind = 'steam') then raise exception 'no_steam'; end if;
  -- je Konto nacheinander (Sperre bis Transaktionsende), dann erst pruefen und anlegen
  perform pg_advisory_xact_lock(hashtextextended('wl_steam_start:' || me::text, 0));
  select id into v from public.wl_lists where owner = me and source = 'steam' order by created_at limit 1;
  if v is null then
    insert into public.wl_lists (owner, title, description, emoji, theme, visibility, source)
      values (me, 'Steam-Wunschliste', 'Gleicht sich automatisch mit meiner Steam-Wunschliste ab.', '🎮', 'pixel', 'friends', 'steam')
      returning id into v;
  end if;
  return v;
end $$;
revoke all on function public.wl_steam_start() from public, anon;
grant execute on function public.wl_steam_start() to authenticated;
