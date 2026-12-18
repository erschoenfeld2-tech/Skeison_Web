-- Favoriten im Personen-System: ein Stern je Person, nur fuer den Besitzer sichtbar (auch die andere Person erfaehrt nichts).
-- Favorit geht nur bei bestaetigter Verbindung (Freund oder Bekannt, wl_friendships.status = 'accepted'), hoechstens 50.
-- Endet die Verbindung, faellt der Stern auf beiden Seiten weg; beim Zurueckstufen bleibt er.
-- Voraussetzung: freunde_bekannte_v2.sql. Additiv, mehrfach ausfuehrbar; ohne diese Datei blendet die Seite alle Sterne aus.
-- Rueckweg: favoriten_rueckweg.sql.

create table if not exists public.wl_favorites (
  owner uuid not null references public.wl_profiles on delete cascade,
  other uuid not null references public.wl_profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner, other),
  check (owner <> other)
);
create index if not exists wl_favorites_other_idx on public.wl_favorites (other);
alter table public.wl_favorites enable row level security;
revoke all on public.wl_favorites from anon, authenticated;
-- Direkt nur lesen und loeschen (eigene Zeilen); neue Sterne nur ueber wl_fav_set, damit Verbindung und Limit geprueft werden
grant select, delete on public.wl_favorites to authenticated;
drop policy if exists wl_favorites_eigene on public.wl_favorites;
create policy wl_favorites_eigene on public.wl_favorites for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

create or replace function public.wl_fav_set(p_other uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not coalesce(p_on, false) then
    delete from public.wl_favorites where owner = me and other = p_other;
    return;
  end if;
  -- Zeile der Verbindung sperren, damit sie nicht zwischen Pruefung und Einfuegen verschwindet
  perform 1 from public.wl_friendships f where f.status = 'accepted'
    and ((f.requester = me and f.addressee = p_other) or (f.requester = p_other and f.addressee = me)) for update;
  if not found then raise exception 'no_access'; end if;
  if (select count(*) from public.wl_favorites where owner = me and other <> p_other) >= 50 then raise exception 'too_many'; end if;
  insert into public.wl_favorites (owner, other) values (me, p_other) on conflict do nothing;
end $$;

-- Meine Favoriten als Liste von ids. Eigene Funktion statt Feld in wl_my_people: die bestehende Funktion bleibt unveraendert.
create or replace function public.wl_my_favs() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(other order by created_at), '[]'::jsonb) from public.wl_favorites where owner = auth.uid();
$$;

-- Verbindung geloescht (beenden, ablehnen, Konto weg): Sterne beider Seiten entfernen
create or replace function private.wl_favorites_weg() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.wl_favorites where (owner = old.requester and other = old.addressee) or (owner = old.addressee and other = old.requester);
  return old;
end $$;
drop trigger if exists wl_favorites_weg on public.wl_friendships;
create trigger wl_favorites_weg after delete on public.wl_friendships for each row execute function private.wl_favorites_weg();

revoke all on function public.wl_fav_set(uuid, boolean), public.wl_my_favs() from public, anon;
grant execute on function public.wl_fav_set(uuid, boolean), public.wl_my_favs() to authenticated;
revoke all on function private.wl_favorites_weg() from public;
