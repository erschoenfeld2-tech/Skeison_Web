-- Gaming-Profile: Fortnite (nach gaming_profilbild.sql eingespielt). Idempotent: darf mehrfach laufen.
-- Statistik: gp-sync holt sie am verknuepften Epic-Konto (gp_accounts.kind 'epic', 'epic-2' ...) von fortnite-api.com
-- (Secret FORTNITE_API_KEY) und legt sie wie bei Valorant in gp_cache unter der Art des Kontos ab. Dafuer braucht es
-- keine neue Art: 'epic' ist in gp_accounts erlaubt, gp_cache hat keine Pruefung der Art.
-- Neu hier:
--   gp_fn_items        ausgewaehlte Fortnite-Kosmetik (Outfits, Spitzhacken, Ruecken-Accessoires, Haengegleiter, Emotes,
--                      Lackierungen; IDs von fortnite-api.com wie "Character_AgedChasm"). Lesen wie gp_val_items.
--   gp_set_fn_items    Auswahl einer Kategorie in einem Schritt ersetzen (wie gp_set_val_items)
--   gp_view            liefert zusaetzlich fn_items und den Bereich "fn" (Publikum gp_profiles.audience.fn, Standard: Freunde);
--                      die Fortnite-Statistik (Cache der Epic-Konten) folgt ebenfalls diesem Bereich.
-- Rueckweg: gaming_fortnite_rueckweg.sql.

-- ---------------------------------------------------------------- Tabelle
create table if not exists public.gp_fn_items (
  owner uuid not null default auth.uid() references public.wl_profiles on delete cascade,
  kind text not null check (kind in ('outfit','pickaxe','backpack','glider','emote','wrap')),
  item text not null check (item ~ '^[A-Za-z0-9_.-]{2,80}$'),
  created_at timestamptz not null default now(),
  primary key (owner, kind, item)
);

-- Obergrenzen: wie in gaming_ausbau.sql, dazu 'fn' (hoechstens 5000 Eintraege je Person)
create or replace function private.gp_count(p_kind text, p_owner uuid) returns int language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'val' then (select count(*)::int from public.gp_val_items where owner = p_owner)
    when 'steam' then (select count(*)::int from public.gp_steam_favs where owner = p_owner)
    when 'mc' then (select count(*)::int from public.gp_mc_skins where owner = p_owner)
    when 'custom' then (select count(*)::int from public.gp_custom_games where owner = p_owner)
    when 'circle' then (select count(*)::int from public.gp_circles where owner = p_owner)
    when 'fn' then (select count(*)::int from public.gp_fn_items where owner = p_owner)
  end;
$$;

-- ---------------------------------------------------------------- Rechte (wie gp_val_items)
alter table public.gp_fn_items enable row level security;
revoke all on public.gp_fn_items from anon, authenticated;
grant select, insert, delete on public.gp_fn_items to authenticated;
drop policy if exists "Fortnite-Auswahl: sichtbar fuer Freigegebene" on public.gp_fn_items;
create policy "Fortnite-Auswahl: sichtbar fuer Freigegebene" on public.gp_fn_items for select to authenticated
  using (private.gp_can_view(owner, (select auth.uid())));
drop policy if exists "Fortnite-Auswahl: nur eigene anlegen (max. 5000)" on public.gp_fn_items;
create policy "Fortnite-Auswahl: nur eigene anlegen (max. 5000)" on public.gp_fn_items for insert to authenticated
  with check (owner = (select auth.uid()) and private.gp_count('fn', (select auth.uid())) < 5000);
drop policy if exists "Fortnite-Auswahl: nur eigene loeschen" on public.gp_fn_items;
create policy "Fortnite-Auswahl: nur eigene loeschen" on public.gp_fn_items for delete to authenticated using (owner = (select auth.uid()));

-- ---------------------------------------------------------------- Auswahl einer Kategorie ersetzen
create or replace function public.gp_set_fn_items(p_kind text, p_items text[]) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_kind is null or p_kind not in ('outfit','pickaxe','backpack','glider','emote','wrap') then raise exception 'bad_kind'; end if;
  if coalesce(array_length(p_items, 1), 0) > 3000 then raise exception 'too_many'; end if;
  delete from public.gp_fn_items where owner = me and kind = p_kind;
  if (select count(*) from public.gp_fn_items where owner = me) + coalesce(array_length(p_items, 1), 0) > 5000 then raise exception 'too_many'; end if;
  insert into public.gp_fn_items (owner, kind, item)
    select me, p_kind, x from unnest(coalesce(p_items, '{}')) x where x ~ '^[A-Za-z0-9_.-]{2,80}$'
    on conflict do nothing;
end $$;
revoke all on function public.gp_set_fn_items(text, text[]) from public, anon;
grant execute on function public.gp_set_fn_items(text, text[]) to authenticated;

-- ---------------------------------------------------------------- gp_view: Bereich "fn", fn_items, Fortnite-Cache
-- Nur ergaenzen (wie gaming_launcher.sql); der Rest der Funktion bleibt, wie er gerade ist.
do $$
declare f oid; d text; n text;
begin
  select p.oid into f from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace where n2.nspname = 'public' and p.proname = 'gp_view';
  d := pg_get_functiondef(f);
  if position('''fn_items''' in d) > 0 then return; end if;   -- schon eingespielt
  n := d;
  -- Bereich "fn" (wer sieht Fortnite)
  n := replace(n, '''value'', private.gp_aud(p_owner, v, t, coalesce(aud->>''value'', ''friends'')));',
    '''value'', private.gp_aud(p_owner, v, t, coalesce(aud->>''value'', ''friends'')),' || chr(10)
    || '    ''fn'', private.gp_aud(p_owner, v, t, coalesce(aud->>''fn'', ''friends'')));');
  -- ausgewaehlte Kosmetik
  n := replace(n, '''steam_favs'', case when',
    '''fn_items'', case when (sec->>''fn'')::boolean then coalesce((select jsonb_agg(jsonb_build_object(''kind'', x.kind, ''item'', x.item) order by x.created_at)' || chr(10)
    || '      from public.gp_fn_items x where x.owner = p_owner), ''[]''::jsonb) else ''[]''::jsonb end,' || chr(10)
    || '    ''steam_favs'', case when');
  -- Live-Daten der Epic-Konten nur mit Bereich "fn"
  n := replace(n, 'when ''minecraft'' then (sec->>''mc'')::boolean else true end',
    'when ''minecraft'' then (sec->>''mc'')::boolean when ''epic'' then (sec->>''fn'')::boolean else true end');
  if position('''fn'', private.gp_aud' in n) = 0 or position('''fn_items''' in n) = 0 or position('when ''epic'' then' in n) = 0 then
    raise exception 'gp_view: Ersetzung fehlgeschlagen (Funktion sieht anders aus als erwartet)';
  end if;
  execute n;
end $$;
