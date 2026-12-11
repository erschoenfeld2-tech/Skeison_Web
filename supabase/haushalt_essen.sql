-- Essensplaner im Haushaltsmanager (Reiter "Essen" auf skeison.de/haushalt/): Gerichte als Karten mit groben Zutaten,
-- Wochenplan (ein Gericht je Tag, per Shuffle verteilt, einzelne Tage festhalten), Einkaufsliste aus dem Plan mit
-- "Brauchen" und "Haben". Vergangene Tage gelten ab 0 Uhr (Europe/Berlin) als erledigt; das rechnet die Seite aus dem Datum,
-- gespeichert wird dafuer nichts.
--
-- Braucht haushalt.sql (hh_households, hh_members, private.hh_role, private.hh_today). Nur neue Tabellen und Funktionen,
-- nichts Bestehendes wird geaendert (abwaertskompatibel, die alte Seite laeuft weiter). Rueckweg: haushalt_essen_rueckweg.sql.
--
-- Zugriff wie im restlichen Haushalt: Tabellen fuer anon/authenticated gesperrt (RLS an, keine Rechte), gelesen und
-- geschrieben wird nur ueber die Funktionen unten (security definer), die die Mitgliedschaft im Haushalt pruefen.
-- Alle Mitglieder eines Haushalts sehen und bearbeiten dieselben Gerichte, denselben Plan und dieselbe Einkaufsliste.
--
-- Begriffe:
--   Gericht    hh_meals: Name, Symbol, Zutaten (jsonb-Liste [{n: Name, q: Menge als Text}]), Notiz.
--   Plan       hh_meal_days: je Haushalt und Tag ein Gericht (oder leer mit Text, z. B. "Essen gehen"), locked = beim
--              Shuffeln festhalten. Vergangene Tage lassen sich nicht mehr aendern; Eintraege aelter als 60 Tage werden
--              beim naechsten Speichern geloescht.
--   Einkauf    hh_shop: je Haushalt und Zutat (key = Name klein geschrieben) der Stand: need = von Hand auf die Liste
--              gesetzt, have = da/gekauft bis einschliesslich have_until (danach wieder "brauchen"; leer = immer da,
--              z. B. Salz und Oel). Welche Zutaten gebraucht werden, rechnet die Seite aus dem Plan ab heute.

-- ---------------------------------------------------------------------------------------------------------- Tabellen
create table public.hh_meals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.hh_households on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 50),
  emoji text not null default '🍽️' check (char_length(emoji) between 1 and 16),
  ingredients jsonb not null default '[]' check (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) <= 40),
  note text not null default '' check (char_length(note) <= 300),
  created_by uuid references public.wl_profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hh_meals_household on public.hh_meals (household_id);
create index hh_meals_created_by on public.hh_meals (created_by);

create table public.hh_meal_days (
  household_id uuid not null references public.hh_households on delete cascade,
  day date not null,
  meal_id uuid references public.hh_meals on delete set null,
  label text not null default '' check (char_length(label) <= 40),            -- ohne Gericht, z. B. "Essen gehen", "Reste"
  locked boolean not null default false,
  updated_by uuid references public.wl_profiles on delete set null,
  updated_at timestamptz not null default now(),
  primary key (household_id, day)
);
create index hh_meal_days_meal on public.hh_meal_days (meal_id);
create index hh_meal_days_updated_by on public.hh_meal_days (updated_by);

create table public.hh_shop (
  household_id uuid not null references public.hh_households on delete cascade,
  key text not null check (char_length(key) between 1 and 40),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  qty text not null default '' check (char_length(qty) <= 20),                -- nur fuer von Hand eingetragene Sachen
  need boolean not null default false,
  have boolean not null default false,
  have_until date,
  updated_by uuid references public.wl_profiles on delete set null,
  updated_at timestamptz not null default now(),
  primary key (household_id, key)
);
create index hh_shop_updated_by on public.hh_shop (updated_by);

do $$ declare t text; begin
  foreach t in array array['hh_meals','hh_meal_days','hh_shop'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Hilfen
-- Zutatenliste pruefen und bereinigen: nur {n, q}, Name 1-40 Zeichen, Menge bis 20, leere Zeilen fallen weg
create function private.hh_meal_ingredients(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare r jsonb := '[]'; x jsonb; n text; q text;
begin
  if p is null then return r; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'bad_ingredients'; end if;
  for x in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(x) <> 'object' then raise exception 'bad_ingredients'; end if;
    n := btrim(coalesce(x ->> 'n', '')); q := btrim(coalesce(x ->> 'q', ''));
    continue when n = '';
    if char_length(n) > 40 or char_length(q) > 20 then raise exception 'bad_ingredients'; end if;
    r := r || jsonb_build_array(jsonb_build_object('n', n, 'q', q));
  end loop;
  if jsonb_array_length(r) > 40 then raise exception 'too_many'; end if;
  return r;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Laden
-- Alles fuer den Reiter auf einmal: Gerichte, Plan (2 Wochen zurueck bis 6 Wochen voraus), Einkaufsstand
create function public.hh_meal_state(p_household uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_day date := private.hh_today();
begin
  if private.hh_role(p_household, auth.uid()) is null then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'today', v_day,
    'meals', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'emoji', m.emoji, 'ingredients', m.ingredients,
        'note', m.note, 'created_by', m.created_by, 'updated_at', m.updated_at) order by lower(m.name)) from public.hh_meals m where m.household_id = p_household), '[]'),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'meal_id', d.meal_id, 'label', d.label, 'locked', d.locked) order by d.day)
        from public.hh_meal_days d where d.household_id = p_household and d.day between v_day - 14 and v_day + 42), '[]'),
    'shop', coalesce((select jsonb_agg(jsonb_build_object('key', s.key, 'name', s.name, 'qty', s.qty, 'need', s.need,
        'have', s.have and (s.have_until is null or s.have_until >= v_day), 'always', s.have and s.have_until is null, 'have_until', s.have_until) order by s.name)
        from public.hh_shop s where s.household_id = p_household), '[]'));
end $$;

-- ---------------------------------------------------------------------------------------------------------- Gerichte
-- p: {name, emoji, ingredients: [{n, q}], note}. p_id null = neu (hoechstens 300 je Haushalt)
create function public.hh_meal_save(p_household uuid, p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); mid uuid; nm text := btrim(coalesce(p ->> 'name', '')); ing jsonb := private.hh_meal_ingredients(p -> 'ingredients');
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if char_length(nm) not between 1 and 50 then raise exception 'bad_name'; end if;
  if p_id is null then
    if (select count(*) from public.hh_meals where household_id = p_household) >= 300 then raise exception 'too_many'; end if;
    insert into public.hh_meals (household_id, name, emoji, ingredients, note, created_by)
      values (p_household, nm, coalesce(nullif(p ->> 'emoji', ''), '🍽️'), ing, btrim(coalesce(p ->> 'note', '')), me)
      returning id into mid;
    return mid;
  end if;
  update public.hh_meals set name = nm, emoji = coalesce(nullif(p ->> 'emoji', ''), emoji), ingredients = ing,
      note = btrim(coalesce(p ->> 'note', '')), updated_at = now()
    where id = p_id and household_id = p_household;
  if not found then raise exception 'not_found'; end if;
  return p_id;
end $$;

-- Loeschen: geplante Tage ab heute werden frei, vergangene behalten ihren Eintrag nur als leeren Tag
create function public.hh_meal_delete(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare hid uuid := (select household_id from public.hh_meals where id = p_id);
begin
  if hid is null or private.hh_role(hid, auth.uid()) is null then raise exception 'forbidden'; end if;
  delete from public.hh_meal_days where meal_id = p_id and day >= private.hh_today() and label = '';
  delete from public.hh_meals where id = p_id;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Plan
-- p_days: [{day: 'YYYY-MM-DD', meal: uuid|null, label: text, locked: bool}]. Nur heute bis 60 Tage voraus.
-- Tag ohne Gericht, ohne Text und nicht festgehalten = Eintrag weg.
create function public.hh_meal_days_set(p_household uuid, p_days jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); today date := private.hh_today(); x jsonb; d date; mid uuid; lb text; lk boolean;
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if p_days is null or jsonb_typeof(p_days) <> 'array' or jsonb_array_length(p_days) > 62 then raise exception 'bad_days'; end if;
  for x in select * from jsonb_array_elements(p_days) loop
    d := (x ->> 'day')::date;
    if d is null or d < today or d > today + 60 then raise exception 'bad_day'; end if;
    mid := nullif(x ->> 'meal', '')::uuid;
    if mid is not null and not exists (select 1 from public.hh_meals where id = mid and household_id = p_household) then raise exception 'bad_meal'; end if;
    lb := btrim(coalesce(x ->> 'label', '')); lk := coalesce((x ->> 'locked')::boolean, false);
    if char_length(lb) > 40 then raise exception 'bad_label'; end if;
    if mid is null and lb = '' and not lk then
      delete from public.hh_meal_days where household_id = p_household and day = d;
    else
      insert into public.hh_meal_days (household_id, day, meal_id, label, locked, updated_by)
        values (p_household, d, mid, case when mid is null then lb else '' end, lk, me)
        on conflict (household_id, day) do update set meal_id = excluded.meal_id, label = excluded.label, locked = excluded.locked,
          updated_by = me, updated_at = now();
    end if;
  end loop;
  delete from public.hh_meal_days where household_id = p_household and day < today - 60;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Einkauf
-- Stand einer Zutat setzen. p: {name, qty, need, have, until ('YYYY-MM-DD' oder null = immer da)}.
-- Weder gebraucht noch da = Eintrag weg. Abgelaufene Eintraege (have_until > 14 Tage her, nicht need) raeumt das mit auf.
create function public.hh_shop_set(p_household uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); today date := private.hh_today(); nm text := btrim(coalesce(p ->> 'name', '')); k text;
  nd boolean := coalesce((p ->> 'need')::boolean, false); hv boolean := coalesce((p ->> 'have')::boolean, false);
  un date := nullif(p ->> 'until', '')::date; q text := btrim(coalesce(p ->> 'qty', ''));
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if char_length(nm) not between 1 and 40 or char_length(q) > 20 then raise exception 'bad_name'; end if;
  if un is not null and (un < today - 1 or un > today + 90) then raise exception 'bad_day'; end if;
  k := lower(regexp_replace(nm, '\s+', ' ', 'g'));
  if not nd and not hv then
    delete from public.hh_shop where household_id = p_household and key = k;
  else
    if not exists (select 1 from public.hh_shop where household_id = p_household and key = k)
       and (select count(*) from public.hh_shop where household_id = p_household) >= 400 then raise exception 'too_many'; end if;
    insert into public.hh_shop (household_id, key, name, qty, need, have, have_until, updated_by)
      values (p_household, k, nm, q, nd, hv, case when hv then un end, me)
      on conflict (household_id, key) do update set name = excluded.name, qty = excluded.qty, need = excluded.need, have = excluded.have,
        have_until = excluded.have_until, updated_by = me, updated_at = now();
  end if;
  delete from public.hh_shop where household_id = p_household and not need and have and have_until < today - 14;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Rechte
do $$ declare f text; begin
  foreach f in array array['hh_meal_state(uuid)','hh_meal_save(uuid,uuid,jsonb)','hh_meal_delete(uuid)','hh_meal_days_set(uuid,jsonb)','hh_shop_set(uuid,jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function private.hh_meal_ingredients(jsonb) from public, anon, authenticated;
