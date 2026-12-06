-- Hub: oeffentliche Uebersicht der Community auf skeison.de/hub/ (auch ohne Anmeldung)
-- Im Hub erscheint nur, wer ein oeffentliches Gaming-Profil hat UND zusaetzlich "Im Hub zeigen" einschaltet.
-- Der Hub zeigt nur, was ohnehin oeffentlich freigegeben ist (gleiche Regeln wie die Ausstellung gp_showcase):
-- Name, Profilbild (Emoji oder eigenes Bild), Farbe, oeffentlicher Spruch, Arten der oeffentlichen Konten (ohne Spielernamen),
-- Lieblingsspiele (nur wenn Steam oeffentlich) und Stunden (nur wenn Statistik oeffentlich). Keine IDs von Konten, keine Werte.
-- Abwaertskompatibel: nur eine neue Spalte und neue Funktionen.

alter table public.gp_public add column hub boolean not null default false;
alter table public.gp_public add column hub_since timestamptz;

-- Liste fuer die Hub-Seite (anon und angemeldet). open: Angemeldete duerfen das Profil auf der Gaming-Seite oeffnen.
create function public.hub_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by (x->>'hours')::numeric desc nulls last, x->>'name'), '[]'::jsonb) from (
    select jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color, 'tagline', p.tagline,
      'since', p.hub_since, 'me', w.id = auth.uid(),
      'open', auth.uid() is not null and private.gp_tier(w.id, auth.uid()) is not null,
      'kinds', coalesce((select jsonb_agg(distinct split_part(a.kind, '-', 1)) from public.gp_accounts a
        where a.owner = w.id and a.in_sidebar and a.audience = 'public'), '[]'::jsonb),
      'games', case when coalesce(g.audience->>'steam', 'friends') = 'public' then coalesce((select jsonb_agg(jsonb_build_object('appid', f.appid, 'name', f.name) order by f.sort)
        from (select * from public.gp_steam_favs f2 where f2.owner = w.id order by f2.sort, f2.appid limit 3) f), '[]'::jsonb) else '[]'::jsonb end,
      'hours', case when coalesce(g.audience->>'stats', 'friends') = 'public' then
        round(coalesce((select sum((c.data->>'totalHours')::numeric) from public.gp_cache c join public.gp_accounts a on a.owner = c.owner and a.kind = c.kind
          where c.owner = w.id and split_part(c.kind, '-', 1) = 'steam' and a.audience = 'public' and a.in_sidebar and coalesce(g.audience->>'steam', 'friends') = 'public'), 0)
        + coalesce((select sum(c.hours) from public.gp_custom_games c where c.owner = w.id and c.audience = 'public' and c.appid is null), 0)) end) as x
    from public.gp_public p join public.wl_profiles w on w.id = p.owner left join public.gp_profiles g on g.id = p.owner
    where p.enabled and p.hub
    limit 500) t;
$$;

-- Eigener Schalter (nur mit oeffentlichem Profil wirksam; beim Ausschalten des oeffentlichen Profils geht auch der Hub aus)
create function public.hub_set(p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if coalesce(p_on, false) and not exists (select 1 from public.gp_public where owner = me and enabled) then raise exception 'no_public'; end if;
  update public.gp_public set hub = coalesce(p_on, false),
    hub_since = case when coalesce(p_on, false) then coalesce(hub_since, now()) else null end, updated_at = now()
    where owner = me;
end $$;

create function private.gp_public_hub_off() returns trigger language plpgsql set search_path = '' as $$
begin
  if not new.enabled then new.hub := false; new.hub_since := null; end if;
  return new;
end $$;
create trigger gp_public_hub_off before insert or update on public.gp_public
  for each row execute function private.gp_public_hub_off();

revoke all on function public.hub_list(), public.hub_set(boolean) from public, anon;
grant execute on function public.hub_list() to anon, authenticated;
grant execute on function public.hub_set(boolean) to authenticated;
