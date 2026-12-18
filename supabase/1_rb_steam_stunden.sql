-- Rueckblicke: geschaetzte Jahres-Spielzeit fuer Steam (der Steam-Rueckblick nennt keine Stunden).
-- 1) neue Spalte minuten_geschaetzt, 2) Schaetz-Funktion, 3) rb_view/rb_speichern kennen sie, 4) Nachtrag fuer alle.
-- Echte Minuten haben immer Vorrang. Abwaertskompatibel; die alte Seite zeigt die Werte ohne Hinweis "geschaetzt".
-- Voraussetzung: rb_rueckblicke.sql. Rueckweg: 1_rb_steam_stunden_rueckweg.sql. Einspielen: ganze Datei im SQL-Editor.
begin;

alter table public.rb_rueckblick add column if not exists minuten_geschaetzt boolean not null default false;

-- Schaetzt die Jahres-Spielzeit aller Steam-Rueckblicke einer Person, die keine echte Zeit haben.
-- Grundlage: Anteil je Spiel im Rueckblick ("48 %") und die Gesamtstunden des Spiels aus der Steam-Bibliothek (gp_cache).
-- Gesucht sind die Jahresstunden, deren Anteile die Gesamtstunden der Spiele am besten erklaeren; echte Zeiten werden
-- vorher abgezogen, und kein Jahr ueberschreitet (Gesamtstunden / Anteil) eines seiner Spiele. Steht ein Spiel nur in
-- einem Jahr, ergibt das Gesamtstunden / Anteil. Jahre ohne eigenes grosses Spiel sind deutlich ungenauer.
create function private.rb_steam_schaetzen(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  jahre int[] := '{}'; spiele text[] := '{}';
  ey int[] := '{}'; eg int[] := '{}'; ea float8[] := '{}';
  frei float8[] := '{}'; h float8[]; grenze float8[]; benutzt float8[]; kappe float8[]; z float8; teil float8;
  x record; y int; g int; i int; n int := 0; gesamt float8;
begin
  for x in
    with bib as (
      select lower(regexp_replace(s->>'name', '[^[:alnum:]]', '', 'g')) as k, max((s->>'hours')::float8) as std
      from public.gp_cache c cross join lateral jsonb_array_elements(case when jsonb_typeof(c.data->'library') = 'array' then c.data->'library' else '[]'::jsonb end) s
      where c.owner = p_user and c.kind ~ '^steam(-[2-5])?$' group by 1),
    anteil as (
      select r.jahr, r.minuten, r.minuten_geschaetzt, lower(regexp_replace(e.name, '[^[:alnum:]]', '', 'g')) as k,
        max(replace(substring(e.wert from '^\s*([0-9]{1,3}([.,][0-9]+)?)\s*%'), ',', '.')::float8) / 100 as p
      from public.rb_rueckblick r join public.rb_eintrag e on e.rueckblick_id = r.id and e.art = 'spiel'
      where r.user_id = p_user and r.dienst = 'steam' group by 1, 2, 3, 4)
    select a.jahr, a.k, a.p, b.std,
      b.std - coalesce((select sum(o.p * o.minuten / 60.0) from anteil o where o.k = a.k and o.minuten is not null and not o.minuten_geschaetzt), 0) as rest
    from anteil a join bib b on b.k = a.k
    where a.k <> '' and a.p >= 0.01 and a.p <= 1 and b.std > 0 and (a.minuten is null or a.minuten_geschaetzt)
    order by a.jahr, a.k
  loop
    continue when x.rest <= 0;
    if array_position(jahre, x.jahr) is null then jahre := jahre || x.jahr; end if;
    g := array_position(spiele, x.k);
    if g is null then
      spiele := spiele || x.k; g := cardinality(spiele);
      frei := frei || x.rest::float8;
    end if;
    ey := ey || array_position(jahre, x.jahr); eg := eg || g; ea := ea || x.p::float8; n := n + 1;
  end loop;

  if n > 0 then
    -- Start: Obergrenze je Jahr; dann Schritt fuer Schritt an die Gesamtstunden aller Spiele anpassen
    grenze := array_fill(100000::float8, array[cardinality(jahre)]);
    for i in 1..n loop grenze[ey[i]] := least(grenze[ey[i]], frei[eg[i]] / ea[i]); end loop;
    h := grenze;
    for runde in 1..3000 loop
      benutzt := array_fill(0::float8, array[cardinality(spiele)]);
      for i in 1..n loop benutzt[eg[i]] := benutzt[eg[i]] + ea[i] * h[ey[i]]; end loop;
      for y in 1..cardinality(jahre) loop
        z := 0; teil := 0;
        for i in 1..n loop
          if ey[i] = y then z := z + ea[i] * frei[eg[i]] / greatest(benutzt[eg[i]], 1e-9); teil := teil + ea[i]; end if;
        end loop;
        h[y] := least(grenze[y], h[y] * z / teil);
      end loop;
    end loop;
    -- Ueberschreitungen abschneiden
    benutzt := array_fill(0::float8, array[cardinality(spiele)]);
    for i in 1..n loop benutzt[eg[i]] := benutzt[eg[i]] + ea[i] * h[ey[i]]; end loop;
    kappe := array_fill(1::float8, array[cardinality(jahre)]);
    for i in 1..n loop kappe[ey[i]] := least(kappe[ey[i]], frei[eg[i]] / greatest(benutzt[eg[i]], 1e-9)); end loop;
    -- nie mehr als ein Jahr Stunden hat oder die Bibliothek insgesamt
    select max((c.data->>'totalHours')::float8) into gesamt from public.gp_cache c where c.owner = p_user and c.kind ~ '^steam(-[2-5])?$';
    for y in 1..cardinality(jahre) loop
      h[y] := greatest(round(least(h[y] * kappe[y], 8760, coalesce(gesamt, 8760))), 0);
    end loop;
  end if;

  -- Schaetzungen ohne Grundlage entfernen, die uebrigen setzen (echte Zeiten bleiben unberuehrt)
  update public.rb_rueckblick set minuten = null, minuten_geschaetzt = false
    where user_id = p_user and minuten_geschaetzt and (dienst <> 'steam' or not jahr = any(jahre));
  for y in 1..cardinality(jahre) loop
    update public.rb_rueckblick set minuten = (h[y] * 60)::int, minuten_geschaetzt = true
      where user_id = p_user and dienst = 'steam' and jahr = jahre[y] and (minuten is null or minuten_geschaetzt) and h[y] >= 1;
  end loop;
end $$;
revoke all on function private.rb_steam_schaetzen(uuid) from public, anon, authenticated;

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
        'id', r.id, 'dienst', r.dienst, 'jahr', r.jahr, 'minuten', r.minuten, 'minuten_geschaetzt', r.minuten_geschaetzt, 'titel', r.titel, 'werte', r.werte, 'quelle', r.quelle,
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
    update public.rb_rueckblick set dienst = d, jahr = j, minuten = (p->>'minuten')::int,
      -- unveraendert zurueckgeschickte Schaetzung bleibt eine Schaetzung, jeder andere Wert gilt als echt
      minuten_geschaetzt = (minuten_geschaetzt and d = 'steam' and minuten is not distinct from (p->>'minuten')::int), titel = coalesce(p->>'titel', ''),
      werte = coalesce(p->'werte', '[]'::jsonb), quelle = case when p->>'quelle' = 'scan' or quelle = 'scan' then 'scan' else 'manuell' end,
      updated_at = now() where id = rid;
  else
    if (select count(*) from public.rb_rueckblick where user_id = me) >= 120 then raise exception 'too_many'; end if;
    insert into public.rb_rueckblick (user_id, dienst, jahr, minuten, titel, werte, quelle)
      values (me, d, j, (p->>'minuten')::int, coalesce(p->>'titel', ''), coalesce(p->'werte', '[]'::jsonb), case when p->>'quelle' = 'scan' then 'scan' else 'manuell' end)
      on conflict (user_id, dienst, jahr) do update set minuten = excluded.minuten,
        minuten_geschaetzt = (public.rb_rueckblick.minuten_geschaetzt and excluded.dienst = 'steam' and public.rb_rueckblick.minuten is not distinct from excluded.minuten), titel = excluded.titel, werte = excluded.werte,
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
  -- Steam ohne eigene Zeit: Jahresstunden schaetzen; ein Fehler dabei darf das Speichern nicht verhindern
  begin
    perform private.rb_steam_schaetzen(me);
  exception when others then raise warning 'rb_steam_schaetzen: %', sqlerrm;
  end;
  return rid;
end $$;

-- Nachtrag: alle vorhandenen Steam-Rueckblicke
select private.rb_steam_schaetzen(u.user_id) from (select distinct user_id from public.rb_rueckblick where dienst = 'steam') u;

commit;

-- Ergebnis ansehen
select w.name, r.jahr, round(r.minuten / 60.0) as stunden, r.minuten_geschaetzt
  from public.rb_rueckblick r join public.wl_profiles w on w.id = r.user_id where r.dienst = 'steam' order by w.name, r.jahr;
