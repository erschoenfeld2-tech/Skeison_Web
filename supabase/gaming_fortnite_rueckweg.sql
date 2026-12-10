-- Rueckweg zu gaming_fortnite.sql. Idempotent. Loescht die Fortnite-Auswahl (gp_fn_items) endgueltig;
-- die Fortnite-Statistik im Cache (gp_cache, Art 'epic') bleibt liegen und schadet nicht.

-- gp_view: Ergaenzungen wieder herausnehmen
do $$
declare f oid; d text; n text;
begin
  select p.oid into f from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace where n2.nspname = 'public' and p.proname = 'gp_view';
  d := pg_get_functiondef(f);
  if position('''fn_items''' in d) = 0 then return; end if;   -- nichts zu tun
  n := d;
  n := replace(n, ',' || chr(10) || '    ''fn'', private.gp_aud(p_owner, v, t, coalesce(aud->>''fn'', ''friends'')));', ');');
  n := replace(n, '''fn_items'', case when (sec->>''fn'')::boolean then coalesce((select jsonb_agg(jsonb_build_object(''kind'', x.kind, ''item'', x.item) order by x.created_at)' || chr(10)
    || '      from public.gp_fn_items x where x.owner = p_owner), ''[]''::jsonb) else ''[]''::jsonb end,' || chr(10) || '    ', '');
  n := replace(n, ' when ''epic'' then (sec->>''fn'')::boolean else true end', ' else true end');
  if position('fn_items' in n) > 0 or position('''fn'', private.gp_aud' in n) > 0 then
    raise exception 'gp_view: Rueckweg fehlgeschlagen (Funktion sieht anders aus als erwartet)';
  end if;
  execute n;
end $$;

drop function if exists public.gp_set_fn_items(text, text[]);
drop table if exists public.gp_fn_items;

-- gp_count wie in gaming_ausbau.sql
create or replace function private.gp_count(p_kind text, p_owner uuid) returns int language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'val' then (select count(*)::int from public.gp_val_items where owner = p_owner)
    when 'steam' then (select count(*)::int from public.gp_steam_favs where owner = p_owner)
    when 'mc' then (select count(*)::int from public.gp_mc_skins where owner = p_owner)
    when 'custom' then (select count(*)::int from public.gp_custom_games where owner = p_owner)
    when 'circle' then (select count(*)::int from public.gp_circles where owner = p_owner)
  end;
$$;
