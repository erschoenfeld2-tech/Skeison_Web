-- Spiele ausblenden (Gaming-Profil): Jeder waehlt unter "⋮ > Spiel ausblenden" Spiele, die ganz, nur mit ihrer
-- Spielzeit oder nur mit ihren Kosten fehlen sollen. Gespeichert in gp_profiles.layout.ohne
-- [{ k: 's<appid>' | 'n<name>', n: Name, w: 'a' | 'z' | 'k' | 'zk' }]; die Seite filtert selbst (site/gaming/ohne.js).
-- Diese Datei ergaenzt nur, was der Browser nicht selbst kann: die Stundensummen in Hub und Ausstellung und die Liste
-- fuer "Zusammen spielen" und die Rueckblicke.
--
-- Aufbau: Die vorhandenen Funktionen bleiben unveraendert und ziehen als *_basis ins Schema private; davor kommt je eine
-- duenne Huelle gleichen Namens. Wird eine der vier Funktionen spaeter neu definiert (create or replace public.…), ist
-- ihre Huelle weg: dann die *_basis in private aendern.
-- Abwaertskompatibel: gleiche Namen, Parameter und Antworten, nur ein Feld "ohne" mehr und kleinere Summen.
-- Rueckweg: 15_gp_spiele_ausblenden_rueckweg.sql. Einspielen: ganze Datei im SQL-Editor. NICHT live ohne Erics Ja.
begin;

-- Liste einer Person
create function private.gp_ohne(p_owner uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select case when jsonb_typeof(g.layout->'ohne') = 'array' then g.layout->'ohne' end from public.gp_profiles g where g.id = p_owner), '[]'::jsonb);
$$;

-- Wie ist dieses Spiel ausgeblendet ('' = gar nicht)? Ueber die appid, sonst ueber den Namen (wie ohne.js)
create function private.gp_ohne_w(p_liste jsonb, p_appid text, p_name text) returns text language sql immutable set search_path = '' as $$
  select coalesce((select e->>'w' from jsonb_array_elements(p_liste) e
    where (p_appid is not null and e->>'k' = 's' || p_appid)
       or regexp_replace(lower(e->>'n'), '[^a-z0-9äöüß]+', '', 'g') = nullif(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9äöüß]+', '', 'g'), '')
    limit 1), '');
$$;

-- Eine Karte aus hub_list / gp_showcase bereinigen: Stunden (gleiche Regeln wie dort: nur oeffentlich Freigegebenes),
-- Lieblingsspiele und Namen eigener Reiter
create function private.gp_ohne_karte(x jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o uuid := (x->>'id')::uuid; l jsonb := private.gp_ohne((x->>'id')::uuid); weg numeric := 0; steam_offen boolean;
begin
  if jsonb_array_length(l) = 0 then return x; end if;
  if x->>'hours' is not null then
    steam_offen := coalesce((select g.audience->>'steam' = 'public' from public.gp_profiles g where g.id = o), false);
    if steam_offen then
      select coalesce(sum((s->>'hours')::numeric), 0) into weg
      from public.gp_cache c join public.gp_accounts a on a.owner = c.owner and a.kind = c.kind
        cross join lateral jsonb_array_elements(case when jsonb_typeof(c.data->'library') = 'array' then c.data->'library' else '[]'::jsonb end) s
      where c.owner = o and split_part(c.kind, '-', 1) = 'steam' and a.audience = 'public' and a.in_sidebar
        and private.gp_ohne_w(l, s->>'appid', s->>'name') ~ '[az]';
    end if;
    -- eigene Reiter: einzelnes Spiel ganz, Launcher-Reiter je Spiel
    weg := weg + coalesce((select sum(case
        when jsonb_typeof(to_jsonb(c)->'games') = 'array' and jsonb_array_length(to_jsonb(c)->'games') > 0 then
          (select coalesce(sum((g->>'h')::numeric), 0) from jsonb_array_elements(to_jsonb(c)->'games') g
            where private.gp_ohne_w(l, g->>'a', g->>'n') ~ '[az]')
        when private.gp_ohne_w(l, null, c.name) ~ '[az]' then coalesce(c.hours, 0)
        else 0 end)
      from public.gp_custom_games c where c.owner = o and c.audience = 'public' and c.appid is null), 0);
    x := jsonb_set(x, '{hours}', to_jsonb(greatest(round((x->>'hours')::numeric - weg), 0)));
  end if;
  if jsonb_typeof(x->'games') = 'array' then
    x := jsonb_set(x, '{games}', coalesce((select jsonb_agg(g order by n) from jsonb_array_elements(x->'games') with ordinality as t(g, n)
      where private.gp_ohne_w(l, g->>'appid', g->>'name') !~ 'a'), '[]'::jsonb));
  end if;
  if jsonb_typeof(x->'custom') = 'array' then
    x := jsonb_set(x, '{custom}', coalesce((select jsonb_agg(g order by n) from jsonb_array_elements(x->'custom') with ordinality as t(g, n)
      where private.gp_ohne_w(l, null, g #>> '{}') !~ 'a'), '[]'::jsonb));
  end if;
  return x;
end $$;

alter function public.hub_list() rename to hub_list_basis;
alter function public.hub_list_basis() set schema private;
alter function public.gp_showcase() rename to gp_showcase_basis;
alter function public.gp_showcase_basis() set schema private;
alter function public.gp_games() rename to gp_games_basis;
alter function public.gp_games_basis() set schema private;
alter function public.rb_view(uuid) rename to rb_view_basis;
alter function public.rb_view_basis(uuid) set schema private;

create function public.hub_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.gp_ohne_karte(x) order by (private.gp_ohne_karte(x)->>'hours')::numeric desc nulls last, x->>'name'), '[]'::jsonb)
  from jsonb_array_elements(private.hub_list_basis()) x;
$$;
create function public.gp_showcase() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.gp_ohne_karte(x) order by x->>'me' desc, (private.gp_ohne_karte(x)->>'hours')::numeric desc nulls last, x->>'name'), '[]'::jsonb)
  from jsonb_array_elements(private.gp_showcase_basis()) x;
$$;
create function public.gp_games() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x || jsonb_build_object('ohne', private.gp_ohne((x->>'id')::uuid)) order by n), '[]'::jsonb)
  from jsonb_array_elements(private.gp_games_basis()) with ordinality as t(x, n);
$$;
create function public.rb_view(p_user uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := private.rb_view_basis(p_user);   -- prueft Anmeldung und Freigabe (no_access)
begin
  return r || jsonb_build_object('ohne', private.gp_ohne(coalesce(p_user, auth.uid())));
end $$;

revoke all on function private.gp_ohne(uuid), private.gp_ohne_w(jsonb, text, text), private.gp_ohne_karte(jsonb),
  private.hub_list_basis(), private.gp_showcase_basis(), private.gp_games_basis(), private.rb_view_basis(uuid) from public, anon, authenticated;
revoke all on function public.hub_list(), public.gp_showcase(), public.gp_games(), public.rb_view(uuid) from public, anon;
grant execute on function public.hub_list() to anon, authenticated;
grant execute on function public.gp_showcase(), public.gp_games(), public.rb_view(uuid) to authenticated;

commit;
