-- Rueckweg zu 1_rb_steam_stunden.sql: geschaetzte Zeiten entfernen, rb_view/rb_speichern wie vorher, Spalte weg.
begin;
update public.rb_rueckblick set minuten = null where minuten_geschaetzt;

create or replace function public.rb_view(p_user uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid(); o uuid := coalesce(p_user, auth.uid()); n boolean; g public.gp_profiles%rowtype;
begin
  if v is null then raise exception 'not_authenticated'; end if;
  if not private.rb_darf(o, v) then raise exception 'no_access'; end if;
  n := private.rb_namen(o, v);
  select * into g from public.gp_profiles where id = o;
  return jsonb_build_object(
    'mine', o = v,
    'owner', (select jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color) from public.wl_profiles w where w.id = o),
    'sichtbarkeit', coalesce(g.rb_sichtbarkeit, 'privat'),
    'sidekicks', coalesce(g.rb_sidekicks, false),
    'namen', n,
    'rueckblicke', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'dienst', r.dienst, 'jahr', r.jahr, 'minuten', r.minuten, 'titel', r.titel, 'werte', r.werte, 'quelle', r.quelle,
        'eintraege', coalesce((select jsonb_agg(jsonb_build_object('art', e.art, 'rang', e.rang, 'name', e.name, 'wert', e.wert) order by e.art, e.rang)
          from public.rb_eintrag e where e.rueckblick_id = r.id and (n or e.art <> 'sidekick')), '[]'::jsonb),
        'bilder', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'pfad', b.pfad, 'reihenfolge', b.reihenfolge, 'enthaelt_namen', b.enthaelt_namen) order by b.reihenfolge, b.created_at)
          from public.rb_bild b where b.rueckblick_id = r.id and (n or not b.enthaelt_namen)), '[]'::jsonb)
      ) order by r.jahr desc, r.dienst) from public.rb_rueckblick r where r.user_id = o), '[]'::jsonb),
    'scans', case when o = v then jsonb_build_object('jahr', private.rb_jahr(), 'limit', 10,
      'genutzt', (select count(*) from public.rb_scan s where s.user_id = v and s.jahr = private.rb_jahr())) end
  );
end $$;

create or replace function public.rb_speichern(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; d text := p->>'dienst'; j int := (p->>'jahr')::int; e jsonb; i int := 0;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if jsonb_typeof(coalesce(p->'eintraege', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p->'eintraege', '[]'::jsonb)) > 140 then raise exception 'too_many'; end if;
  if nullif(p->>'id', '') is not null then
    select id into rid from public.rb_rueckblick where id = (p->>'id')::uuid and user_id = me;
    if rid is null then raise exception 'not_found'; end if;
    if exists (select 1 from public.rb_rueckblick where user_id = me and dienst = d and jahr = j and id <> rid) then raise exception 'exists'; end if;
    update public.rb_rueckblick set dienst = d, jahr = j, minuten = (p->>'minuten')::int, titel = coalesce(p->>'titel', ''),
      werte = coalesce(p->'werte', '[]'::jsonb), quelle = case when p->>'quelle' = 'scan' or quelle = 'scan' then 'scan' else 'manuell' end,
      updated_at = now() where id = rid;
  else
    if (select count(*) from public.rb_rueckblick where user_id = me) >= 120 then raise exception 'too_many'; end if;
    insert into public.rb_rueckblick (user_id, dienst, jahr, minuten, titel, werte, quelle)
      values (me, d, j, (p->>'minuten')::int, coalesce(p->>'titel', ''), coalesce(p->'werte', '[]'::jsonb), case when p->>'quelle' = 'scan' then 'scan' else 'manuell' end)
      on conflict (user_id, dienst, jahr) do update set minuten = excluded.minuten, titel = excluded.titel, werte = excluded.werte,
        quelle = case when excluded.quelle = 'scan' then 'scan' else public.rb_rueckblick.quelle end, updated_at = now()
      returning id into rid;
  end if;
  delete from public.rb_eintrag where rueckblick_id = rid;
  for e in select * from jsonb_array_elements(coalesce(p->'eintraege', '[]'::jsonb)) loop
    if nullif(btrim(e->>'name'), '') is null then continue; end if;
    insert into public.rb_eintrag (rueckblick_id, art, rang, name, wert)
      values (rid, e->>'art', (e->>'rang')::int, left(btrim(e->>'name'), 120), left(coalesce(btrim(e->>'wert'), ''), 40))
      on conflict (rueckblick_id, art, rang) do nothing;
  end loop;
  return rid;
end $$;

drop function if exists private.rb_steam_schaetzen(uuid);
alter table public.rb_rueckblick drop column if exists minuten_geschaetzt;
commit;
