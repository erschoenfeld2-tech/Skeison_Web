-- Kalender-Vorschau auf der Hauptseite (site/home-kalender.js): gewaehlte Ansicht (Liste, Woche, Monat) im Konto,
-- damit sie auf allen Geraeten gleich ist. Voraussetzung: gruppen_kalender.sql (Tabelle grp_profile).
-- Mehrfach ausfuehrbar. Abwaertskompatibel: die alte Seite nutzt Spalte und Funktionen nicht; die neue Seite merkt sich
-- die Wahl ohne diese Datei nur im Browser.
alter table public.grp_profile add column if not exists home_view text not null default 'woche';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'grp_profile_home_view_check' and conrelid = 'public.grp_profile'::regclass) then
    alter table public.grp_profile add constraint grp_profile_home_view_check check (home_view in ('liste', 'woche', 'monat'));
  end if;
end $$;

-- eigene Wahl lesen (ohne Zeile: Woche); RLS auf grp_profile bleibt "nur eigene", gelesen und geschrieben wird hierueber
create or replace function public.grp_home_view() returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select p.home_view from public.grp_profile p where p.id = auth.uid()), 'woche');
$$;

create or replace function public.grp_set_home_view(p_view text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_view is null or p_view not in ('liste', 'woche', 'monat') then raise exception 'invalid'; end if;
  insert into public.grp_profile (id, home_view) values (me, p_view)
    on conflict (id) do update set home_view = excluded.home_view, updated_at = now();
end $$;

revoke all on function public.grp_home_view() from public, anon;
revoke all on function public.grp_set_home_view(text) from public, anon;
grant execute on function public.grp_home_view() to authenticated;
grant execute on function public.grp_set_home_view(text) to authenticated;
