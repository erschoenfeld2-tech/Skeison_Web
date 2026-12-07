-- Haushaltsmanager (skeison.de/haushalt/ und Android-App "Haushalt"): Aufgaben im Haushalt mit Rhythmus, Intensitaet,
-- Abhaken, Wechsel zwischen Personen (Rotation), Gruppen im Haushalt, Erinnerungen und Tagesansicht ("Heute").
-- Gleiches Skeison-Konto wie Wunschliste und Gaming (public.wl_profiles). Neue Tabellen mit Praefix hh_, nichts Bestehendes
-- wird geaendert (abwaertskompatibel).
--
-- Zugriff: Die Tabellen sind fuer anon/authenticated gesperrt (RLS an, keine Rechte). Gelesen und geschrieben wird nur
-- ueber die Funktionen unten (security definer), die Mitgliedschaft und Rollen pruefen. So bleibt die Logik (Rotation,
-- naechster Termin, Punkte) an einer Stelle.
--
-- Begriffe:
--   Haushalt   hh_households, Mitglieder hh_members (Rolle owner/member). Man kann in mehreren Haushalten sein;
--              einer ist der Favorit (hh_settings.fav_household) fuer Startseite, Widget und Erinnerungen.
--   Gruppe     hh_groups: Teil eines Haushalts (z. B. "Kinder", "WG oben"). Eine Aufgabe kann auf eine Gruppe begrenzt sein.
--   Aufgabe    hh_tasks: Rhythmus (freq_unit/freq_n, bei Wochen optional feste Wochentage), Intensitaet 1-3 (effort),
--              Zuteilung mode: fest (eine Person), rotation (wechselt nach jedem Erledigen), frei (wer zuerst kommt).
--   Intensitaet steigt automatisch, wenn eine Aufgabe liegen bleibt: je "Kulanz" (halber Rhythmus, mind. 1 Tag) Verzug
--              eine Stufe hoeher, hoechstens 3. Ab dann gilt sie als "dringend". Erledigen bringt Punkte = aktuelle Stufe.
--   Etagenplan hh_floors (Keller, Erdgeschoss ...) und hh_rooms (Raum mit grobem Rechteck im Raster der Etage, 12 x 8 Felder
--              in der Seite). Aufgaben und Maschinen koennen einem Raum oder einer Etage zugeordnet sein; Aufgaben mit
--              split = true (Etage oder ganzes Haus) lassen sich raumweise abhaken (hh_task_rooms), mit Pause dazwischen.
--   Geraete    hh_devices: eigener Schluessel je Handy fuer Widget und Erinnerungen (nur Haushalt, jederzeit widerrufbar),
--              damit die App nicht die Anmeldung der Webseite teilen muss.

-- ---------------------------------------------------------------------------------------------------------- Tabellen
create table public.hh_households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  emoji text not null default '🏠' check (char_length(emoji) between 1 and 16),
  created_by uuid references public.wl_profiles on delete set null,
  show_winner boolean not null default true,                                   -- "Haushaltssieger" anzeigen (abschaltbar)
  created_at timestamptz not null default now()
);

create table public.hh_members (
  household_id uuid not null references public.hh_households on delete cascade,
  user_id uuid not null references public.wl_profiles on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index hh_members_user on public.hh_members (user_id);

create table public.hh_groups (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.hh_households on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30),
  emoji text not null default '👥' check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now()
);
create index hh_groups_household on public.hh_groups (household_id);

create table public.hh_group_members (
  group_id uuid not null references public.hh_groups on delete cascade,
  user_id uuid not null references public.wl_profiles on delete cascade,
  primary key (group_id, user_id)
);

-- Etagenplan: Etagen und Raeume mit Lage im Raster (x/y/w/h in Feldern, die Seite nutzt 12 x 8)
create table public.hh_floors (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.hh_households on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30),
  emoji text not null default '🏠' check (char_length(emoji) between 1 and 16),
  sort smallint not null default 0,                                            -- 0 = unterste Etage
  created_at timestamptz not null default now()
);
create index hh_floors_household on public.hh_floors (household_id, sort);

create table public.hh_rooms (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.hh_households on delete cascade,
  floor_id uuid not null references public.hh_floors on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30),
  emoji text not null default '🚪' check (char_length(emoji) between 1 and 16),
  kind text not null default '' check (char_length(kind) <= 20),             -- Vorlage (kueche, bad ...), fuer Vorschlaege
  x smallint not null default 0, y smallint not null default 0, w smallint not null default 2, h smallint not null default 2,
  created_at timestamptz not null default now(),
  check (x >= 0 and y >= 0 and w >= 1 and h >= 1 and x + w <= 16 and y + h <= 12)
);
create index hh_rooms_floor on public.hh_rooms (floor_id);

create table public.hh_tasks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.hh_households on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 60),
  emoji text not null default '🧹' check (char_length(emoji) between 1 and 16),
  area text not null default '' check (char_length(area) <= 30),             -- Raum oder Bereich (Kueche, Bad, Garten ...)
  note text not null default '' check (char_length(note) <= 200),
  effort smallint not null default 2 check (effort between 1 and 3),           -- 1 wenig, 2 mittel, 3 hoch
  freq_unit text not null default 'woche' check (freq_unit in ('tag', 'woche', 'monat', 'einmal')),
  freq_n smallint not null default 1 check (freq_n between 1 and 365),
  weekdays smallint not null default 0 check (weekdays between 0 and 127),    -- nur bei woche: Bit 0 = Mo ... Bit 6 = So
  mode text not null default 'fest' check (mode in ('fest', 'rotation', 'frei')),
  group_id uuid references public.hh_groups on delete set null,               -- Kreis fuer rotation/frei (leer: alle)
  floor_id uuid references public.hh_floors on delete set null,               -- Ort: Etage (bei Raum: dessen Etage)
  room_id uuid references public.hh_rooms on delete set null,                 -- Ort: ein Raum
  split boolean not null default false,                                       -- raumweise abhaken (Etage oder, ohne Etage, ganzes Haus)
  assignee uuid references public.wl_profiles on delete set null,             -- fest: die Person; rotation: wer gerade dran ist
  next_due date not null default ((now() at time zone 'Europe/Berlin')::date),
  last_done_at timestamptz,
  last_done_by uuid references public.wl_profiles on delete set null,
  active boolean not null default true,
  created_by uuid references public.wl_profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hh_tasks_household on public.hh_tasks (household_id) where active;

create table public.hh_log (
  id bigint generated always as identity primary key,
  task_id uuid references public.hh_tasks on delete cascade,
  household_id uuid not null references public.hh_households on delete cascade,
  user_id uuid references public.wl_profiles on delete set null,
  kind text not null default 'done' check (kind in ('done', 'snooze')),
  level smallint not null default 1,
  points smallint not null default 0,
  prev_due date,                                                               -- fuer "Rueckgaengig"
  prev_assignee uuid,
  at timestamptz not null default now()
);
create index hh_log_household on public.hh_log (household_id, at desc);

-- Raumweise abgehakt (laufender Durchgang einer split-Aufgabe); beim Erledigen der ganzen Aufgabe geleert
create table public.hh_task_rooms (
  task_id uuid not null references public.hh_tasks on delete cascade,
  room_id uuid not null references public.hh_rooms on delete cascade,
  user_id uuid references public.wl_profiles on delete set null,
  at timestamptz not null default now(),
  primary key (task_id, room_id)
);

create table public.hh_settings (
  user_id uuid primary key references public.wl_profiles on delete cascade,
  fav_household uuid references public.hh_households on delete set null,
  remind_at time not null default '08:00',
  evening boolean not null default true,                                      -- abends an Offenes erinnern
  machine_notify boolean not null default true                                -- App meldet, wenn eine gestartete Maschine fertig ist
);

create table public.hh_invites (
  code text primary key check (code ~ '^[A-Z0-9]{8}$'),
  household_id uuid not null references public.hh_households on delete cascade,
  created_by uuid references public.wl_profiles on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  uses integer not null default 0,
  max_uses integer not null default 10
);

create table public.hh_devices (
  token_hash text primary key,
  user_id uuid not null references public.wl_profiles on delete cascade,
  name text not null default 'Handy' check (char_length(name) <= 40),
  created_at timestamptz not null default now(),
  last_seen timestamptz
);
create index hh_devices_user on public.hh_devices (user_id);

-- Maschinen mit Timer (Spuelmaschine, Waschmaschine ...): Dauer je Haushalt einstellbar, jeder Lauf wird gezaehlt
create table public.hh_machines (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.hh_households on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30),
  emoji text not null default '🧺' check (char_length(emoji) between 1 and 16),
  minutes smallint not null default 120 check (minutes between 5 and 600),
  room_id uuid references public.hh_rooms on delete set null,                 -- wo sie steht (optional)
  created_at timestamptz not null default now()
);
create index hh_machines_household on public.hh_machines (household_id);

create table public.hh_machine_runs (
  id bigint generated always as identity primary key,
  machine_id uuid not null references public.hh_machines on delete cascade,
  household_id uuid not null references public.hh_households on delete cascade,
  user_id uuid references public.wl_profiles on delete set null,              -- wer gestartet hat (bekommt die Meldung)
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  finished_at timestamptz,                                                     -- leer: laeuft oder wartet aufs Ausraeumen
  cancelled boolean not null default false                                     -- abgebrochen: zaehlt nicht
);
create unique index hh_machine_runs_open on public.hh_machine_runs (machine_id) where finished_at is null;
create index hh_machine_runs_household on public.hh_machine_runs (household_id, started_at desc);

do $$ declare t text; begin
  foreach t in array array['hh_households','hh_members','hh_groups','hh_group_members','hh_tasks','hh_log','hh_settings','hh_invites','hh_devices',
      'hh_machines','hh_machine_runs','hh_floors','hh_rooms','hh_task_rooms'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Hilfen
create function private.hh_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Europe/Berlin')::date;
$$;

create function private.hh_role(p_household uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select role from public.hh_members where household_id = p_household and user_id = p_user;
$$;

-- Wie lange ein Durchgang dauert (Tage), fuer Kulanz und Steigerung
create function private.hh_span(t public.hh_tasks) returns integer language sql immutable set search_path = '' as $$
  select case t.freq_unit when 'tag' then t.freq_n when 'woche' then 7 * t.freq_n when 'monat' then 30 * t.freq_n else 4 end;
$$;

-- Aktuelle Intensitaet: Grundstufe, je Kulanz-Zeitraum Verzug eine Stufe mehr, hoechstens 3
create function private.hh_level(t public.hh_tasks, p_day date) returns smallint language sql immutable set search_path = '' as $$
  select least(3, t.effort + greatest(0, (p_day - t.next_due) / greatest(1, private.hh_span(t) / 2)))::smallint;
$$;

-- Naechster Termin nach dem Erledigen an p_from
create function private.hh_next_due(t public.hh_tasks, p_from date) returns date language plpgsql immutable set search_path = '' as $$
declare d date; i integer;
begin
  if t.freq_unit = 'tag' then return p_from + t.freq_n; end if;
  if t.freq_unit = 'monat' then return (p_from + make_interval(months => t.freq_n))::date; end if;
  if t.freq_unit = 'woche' and t.weekdays > 0 then
    -- naechster eingestellter Wochentag nach p_from; bei "alle n Wochen" erst in der n-ten Woche
    d := p_from + 1 + 7 * (t.freq_n - 1);
    for i in 0..6 loop
      if (t.weekdays & (1 << (extract(isodow from d + i)::int - 1))) > 0 then return d + i; end if;
    end loop;
  end if;
  return p_from + 7 * t.freq_n;      -- woche ohne feste Tage; einmal wird nach dem Erledigen ohnehin beendet
end $$;

-- Kreis einer Aufgabe: Mitglieder der Gruppe oder des ganzen Haushalts, in Beitrittsreihenfolge
create function private.hh_pool(t public.hh_tasks) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.user_id order by m.joined_at, m.user_id), '{}') from public.hh_members m
  where m.household_id = t.household_id
    and (t.group_id is null or exists (select 1 from public.hh_group_members g where g.group_id = t.group_id and g.user_id = m.user_id));
$$;

-- Wer ist nach p_after dran (Rotation)
create function private.hh_after(t public.hh_tasks, p_after uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare pool uuid[] := private.hh_pool(t); i integer;
begin
  if array_length(pool, 1) is null then return null; end if;
  i := array_position(pool, p_after);
  if i is null then return pool[1]; end if;
  return pool[(i % array_length(pool, 1)) + 1];
end $$;

-- Zaehlt die Aufgabe heute fuer p_user? (faellig und zugeteilt bzw. im Kreis bei "frei")
create function private.hh_mine(t public.hh_tasks, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case t.mode when 'frei' then p_user = any(private.hh_pool(t)) else t.assignee = p_user end;
$$;

-- Raeume, die eine split-Aufgabe umfasst: die der Etage oder (ohne Etage) alle des Haushalts; von oben links nach unten rechts
create function private.hh_scope(t public.hh_tasks) returns uuid[] language sql stable security definer set search_path = '' as $$
  select case when t.split and t.room_id is null then coalesce((select array_agg(r.id order by f.sort, r.y, r.x)
    from public.hh_rooms r join public.hh_floors f on f.id = r.floor_id
    where r.household_id = t.household_id and (t.floor_id is null or r.floor_id = t.floor_id)), '{}') else '{}' end;
$$;

create function private.hh_task_json(t public.hh_tasks, p_day date) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'title', t.title, 'emoji', t.emoji, 'area', t.area, 'note', t.note, 'effort', t.effort,
    'freq_unit', t.freq_unit, 'freq_n', t.freq_n, 'weekdays', t.weekdays, 'mode', t.mode, 'group_id', t.group_id,
    'assignee', t.assignee, 'next_due', t.next_due, 'due_in', t.next_due - p_day, 'level', private.hh_level(t, p_day),
    'urgent', t.next_due < p_day and private.hh_level(t, p_day) = 3 and (p_day - t.next_due) >= greatest(1, private.hh_span(t) / 2),
    'last_done_at', t.last_done_at, 'last_done_by', t.last_done_by, 'active', t.active,
    'next_after', case when t.mode = 'rotation' then private.hh_after(t, t.assignee) end,
    'floor_id', t.floor_id, 'room_id', t.room_id, 'split', t.split, 'rooms', to_jsonb(private.hh_scope(t)),
    'rooms_done', coalesce((select jsonb_agg(jsonb_build_object('room', x.room_id, 'user', x.user_id) order by x.at) from public.hh_task_rooms x
      where x.task_id = t.id and x.room_id = any(private.hh_scope(t))), '[]'));
$$;

-- Maschine mit laufendem Durchgang: running (Timer laeuft) oder ready (Zeit um, noch nicht ausgeraeumt; hoechstens 12 Stunden)
create function private.hh_machine_json(m public.hh_machines) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'name', m.name, 'emoji', m.emoji, 'minutes', m.minutes, 'room_id', m.room_id,
    'run', (select jsonb_build_object('id', r.id, 'user', r.user_id, 'started_at', r.started_at, 'ends_at', r.ends_at,
        'status', case when r.ends_at > now() then 'running' else 'ready' end)
      from public.hh_machine_runs r where r.machine_id = m.id and r.finished_at is null and r.ends_at > now() - interval '12 hours'
      order by r.id desc limit 1));
$$;

-- Zaehler ab Beginn von Tag, Woche, Monat, Jahr (Berliner Zeit) fuer eine Liste von Zeitpunkten
create function private.hh_periods(p_at timestamptz[]) returns jsonb language sql stable set search_path = '' as $$
  with n as (select now() at time zone 'Europe/Berlin' as n), x as (select a at time zone 'Europe/Berlin' as a from unnest(p_at) a)
  select jsonb_build_object(
    'tag', count(*) filter (where a >= date_trunc('day', n)), 'woche', count(*) filter (where a >= date_trunc('week', n)),
    'monat', count(*) filter (where a >= date_trunc('month', n)), 'jahr', count(*) filter (where a >= date_trunc('year', n)))
  from x, n;
$$;

-- Statistik eines Haushalts: erledigte Aufgaben und Maschinen (alle / ich) je Zeitraum, Haushaltssieger nach Punkten
create function private.hh_stats(hid uuid, me uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare y timestamptz := date_trunc('year', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
  wk timestamptz := date_trunc('week', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
  mo timestamptz := date_trunc('month', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
  show boolean := (select show_winner from public.hh_households where id = hid);
begin
  return jsonb_build_object(
    'tasks', jsonb_build_object(
      'alle', private.hh_periods(array(select at from public.hh_log where household_id = hid and kind = 'done' and at >= y)),
      'ich', private.hh_periods(array(select at from public.hh_log where household_id = hid and kind = 'done' and user_id = me and at >= y))),
    'machines', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'emoji', m.emoji,
        'alle', private.hh_periods(array(select started_at from public.hh_machine_runs r where r.machine_id = m.id and not r.cancelled and r.started_at >= y)),
        'ich', private.hh_periods(array(select started_at from public.hh_machine_runs r where r.machine_id = m.id and not r.cancelled and r.user_id = me and r.started_at >= y)))
        order by m.created_at) from public.hh_machines m where m.household_id = hid), '[]'),
    -- Sieger: meiste Punkte im Zeitraum (bei Gleichstand mehrere); nur wenn eingeschaltet und mehr als eine Person im Haushalt
    'winner', case when show and (select count(*) from public.hh_members where household_id = hid) > 1 then jsonb_build_object(
      'woche', private.hh_winner(hid, wk), 'monat', private.hh_winner(hid, mo)) end);
end $$;

create function private.hh_winner(hid uuid, p_from timestamptz) returns jsonb language sql stable security definer set search_path = '' as $$
  with p as (select l.user_id, sum(l.points)::int as points from public.hh_log l
      join public.hh_members m on m.household_id = l.household_id and m.user_id = l.user_id
      where l.household_id = hid and l.kind = 'done' and l.at >= p_from group by l.user_id)
  select case when max(points) > 0 then jsonb_build_object('points', max(points),
    'users', (select jsonb_agg(user_id) from p where points = (select max(points) from p))) end from p;
$$;

-- ---------------------------------------------------------------------------------------------------------- Lesen
-- Alles fuer die Seite in einem Aufruf: Haushalte, gewaehlter Haushalt (Parameter, sonst Favorit, sonst erster),
-- Mitglieder mit Punkten der Woche, Gruppen, Aufgaben (mit aktueller Intensitaet), letzte Eintraege, Einstellungen, Geraete.
create function public.hh_state(p_household uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); hid uuid; day date := private.hh_today(); wk date := date_trunc('week', private.hh_today())::date; s public.hh_settings;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into s from public.hh_settings where user_id = me;
  hid := coalesce(
    (select household_id from public.hh_members where user_id = me and household_id = p_household),
    (select household_id from public.hh_members where user_id = me and household_id = s.fav_household),
    (select household_id from public.hh_members where user_id = me order by joined_at limit 1));
  return jsonb_build_object(
    'me', me, 'today', day, 'household', hid,
    'profile', (select jsonb_build_object('name', name, 'avatar', avatar, 'color', color) from public.wl_profiles where id = me),
    'settings', jsonb_build_object('fav', s.fav_household, 'remind_at', to_char(coalesce(s.remind_at, '08:00'), 'HH24:MI'), 'evening', coalesce(s.evening, true), 'machine_notify', coalesce(s.machine_notify, true)),
    'households', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'emoji', h.emoji, 'role', m.role,
        'members', (select count(*) from public.hh_members x where x.household_id = h.id),
        'open', (select count(*) from public.hh_tasks t where t.household_id = h.id and t.active and t.next_due <= day and private.hh_mine(t, me)))
        order by m.joined_at) from public.hh_members m join public.hh_households h on h.id = m.household_id where m.user_id = me), '[]'),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'avatar', p.avatar, 'color', p.color, 'role', m.role,
        'points', (select coalesce(sum(l.points), 0) from public.hh_log l where l.household_id = hid and l.user_id = p.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin') >= wk),
        'done', (select count(*) from public.hh_log l where l.household_id = hid and l.user_id = p.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin') >= wk))
        order by m.joined_at) from public.hh_members m join public.wl_profiles p on p.id = m.user_id where m.household_id = hid), '[]'),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji,
        'members', coalesce((select jsonb_agg(gm.user_id) from public.hh_group_members gm where gm.group_id = g.id), '[]')) order by g.created_at)
        from public.hh_groups g where g.household_id = hid), '[]'),
    'tasks', coalesce((select jsonb_agg(private.hh_task_json(t, day) order by t.next_due, t.title) from public.hh_tasks t where t.household_id = hid and t.active), '[]'),
    'log', coalesce((select jsonb_agg(x order by (x->>'at')::timestamptz desc, (x->>'id')::bigint desc) from (
        select jsonb_build_object('id', l.id, 'task', l.task_id, 'title', t.title, 'emoji', t.emoji, 'user', l.user_id, 'kind', l.kind,
          'points', l.points, 'level', l.level, 'at', l.at) x
        from public.hh_log l left join public.hh_tasks t on t.id = l.task_id where l.household_id = hid order by l.at desc, l.id desc limit 40) y), '[]'),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('name', d.name, 'created_at', d.created_at, 'last_seen', d.last_seen, 'id', left(d.token_hash, 12))
        order by d.created_at) from public.hh_devices d where d.user_id = me), '[]'),
    'show_winner', (select show_winner from public.hh_households where id = hid),
    'floors', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'emoji', f.emoji, 'sort', f.sort,
        'rooms', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'emoji', r.emoji, 'kind', r.kind, 'x', r.x, 'y', r.y, 'w', r.w, 'h', r.h)
          order by r.y, r.x) from public.hh_rooms r where r.floor_id = f.id), '[]')) order by f.sort) from public.hh_floors f where f.household_id = hid), '[]'),
    'machines', coalesce((select jsonb_agg(private.hh_machine_json(m) order by m.created_at) from public.hh_machines m where m.household_id = hid), '[]'),
    'stats', case when hid is not null then private.hh_stats(hid, me) end);
end $$;

-- ---------------------------------------------------------------------------------------------------------- Haushalte
create function public.hh_household_save(p_id uuid, p_name text, p_emoji text default '🏠') returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); hid uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.wl_profiles where id = me) then raise exception 'no_profile'; end if;
  if p_id is null then
    if (select count(*) from public.hh_members where user_id = me) >= 10 then raise exception 'too_many'; end if;
    insert into public.hh_households (name, emoji, created_by) values (btrim(p_name), coalesce(nullif(p_emoji, ''), '🏠'), me) returning id into hid;
    insert into public.hh_members (household_id, user_id, role) values (hid, me, 'owner');
    insert into public.hh_settings (user_id, fav_household) values (me, hid)
      on conflict (user_id) do update set fav_household = coalesce(public.hh_settings.fav_household, excluded.fav_household);
    return hid;
  end if;
  if private.hh_role(p_id, me) is null then raise exception 'forbidden'; end if;
  update public.hh_households set name = btrim(p_name), emoji = coalesce(nullif(p_emoji, ''), emoji) where id = p_id;
  return p_id;
end $$;

-- Verlassen; das letzte Mitglied loescht damit den Haushalt. Verlaesst der letzte Besitzer, wird das aelteste Mitglied Besitzer.
create function public.hh_household_leave(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if private.hh_role(p_id, me) is null then raise exception 'forbidden'; end if;
  delete from public.hh_members where household_id = p_id and user_id = me;
  delete from public.hh_group_members gm using public.hh_groups g where g.id = gm.group_id and g.household_id = p_id and gm.user_id = me;
  update public.hh_tasks set assignee = null where household_id = p_id and assignee = me and mode = 'fest';
  update public.hh_tasks t set assignee = private.hh_after(t, null) where t.household_id = p_id and t.mode = 'rotation' and (t.assignee = me or t.assignee is null);
  if not exists (select 1 from public.hh_members where household_id = p_id) then delete from public.hh_households where id = p_id; return; end if;
  if not exists (select 1 from public.hh_members where household_id = p_id and role = 'owner') then
    update public.hh_members set role = 'owner' where household_id = p_id
      and user_id = (select user_id from public.hh_members where household_id = p_id order by joined_at limit 1);
  end if;
end $$;

create function public.hh_household_delete(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.hh_role(p_id, auth.uid()) is distinct from 'owner' then raise exception 'forbidden'; end if;
  delete from public.hh_households where id = p_id;
end $$;

-- Mitglied entfernen (Besitzer) oder Rolle aendern
create function public.hh_member_set(p_household uuid, p_user uuid, p_role text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if private.hh_role(p_household, me) is distinct from 'owner' then raise exception 'forbidden'; end if;
  if p_user = me then raise exception 'self'; end if;
  if p_role is null then
    delete from public.hh_members where household_id = p_household and user_id = p_user;
    delete from public.hh_group_members gm using public.hh_groups g where g.id = gm.group_id and g.household_id = p_household and gm.user_id = p_user;
    update public.hh_tasks set assignee = null where household_id = p_household and assignee = p_user and mode = 'fest';
    update public.hh_tasks t set assignee = private.hh_after(t, null) where t.household_id = p_household and t.mode = 'rotation' and t.assignee = p_user;
  elsif p_role in ('owner', 'member') then
    update public.hh_members set role = p_role where household_id = p_household and user_id = p_user;
  else raise exception 'bad_role'; end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Einladungen
create function public.hh_invite(p_household uuid) returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); c text;
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  select code into c from public.hh_invites where household_id = p_household and expires_at > now() + interval '7 days' and uses < max_uses order by created_at desc limit 1;
  if c is not null then return c; end if;
  loop
    c := upper(substr(translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/=0O1IL', ''), 1, 8));
    exit when char_length(c) = 8 and not exists (select 1 from public.hh_invites where code = c);
  end loop;
  insert into public.hh_invites (code, household_id, created_by) values (c, p_household, me);
  return c;
end $$;

create function public.hh_invite_preview(p_code text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', h.name, 'emoji', h.emoji, 'members', (select count(*) from public.hh_members m where m.household_id = h.id),
    'by', (select name from public.wl_profiles where id = i.created_by), 'member', private.hh_role(h.id, auth.uid()) is not null)
  from public.hh_invites i join public.hh_households h on h.id = i.household_id
  where i.code = upper(btrim(p_code)) and i.expires_at > now() and i.uses < i.max_uses;
$$;

create function public.hh_join(p_code text) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); i public.hh_invites;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.wl_profiles where id = me) then raise exception 'no_profile'; end if;
  select * into i from public.hh_invites where code = upper(btrim(p_code)) and expires_at > now() and uses < max_uses for update;
  if not found then raise exception 'invalid_code'; end if;
  if private.hh_role(i.household_id, me) is not null then return i.household_id; end if;
  if (select count(*) from public.hh_members where user_id = me) >= 10 then raise exception 'too_many'; end if;
  if (select count(*) from public.hh_members where household_id = i.household_id) >= 20 then raise exception 'full'; end if;
  insert into public.hh_members (household_id, user_id) values (i.household_id, me);
  update public.hh_invites set uses = uses + 1 where code = i.code;
  insert into public.hh_settings (user_id, fav_household) values (me, i.household_id)
    on conflict (user_id) do update set fav_household = coalesce(public.hh_settings.fav_household, excluded.fav_household);
  -- in laufende Rotationen ohne Gruppe ist man ab jetzt automatisch aufgenommen (Kreis = alle Mitglieder)
  return i.household_id;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Gruppen
create function public.hh_group_save(p_household uuid, p_id uuid, p_name text, p_emoji text, p_members uuid[]) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); gid uuid := p_id;
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if gid is null then
    if (select count(*) from public.hh_groups where household_id = p_household) >= 12 then raise exception 'too_many'; end if;
    insert into public.hh_groups (household_id, name, emoji) values (p_household, btrim(p_name), coalesce(nullif(p_emoji, ''), '👥')) returning id into gid;
  else
    update public.hh_groups set name = btrim(p_name), emoji = coalesce(nullif(p_emoji, ''), emoji) where id = gid and household_id = p_household;
    if not found then raise exception 'not_found'; end if;
  end if;
  delete from public.hh_group_members where group_id = gid;
  insert into public.hh_group_members (group_id, user_id)
    select gid, m.user_id from public.hh_members m where m.household_id = p_household and m.user_id = any(coalesce(p_members, '{}'));
  -- Rotationen dieser Gruppe: steht jemand Ausgeschiedenes auf "dran", den Naechsten nehmen
  update public.hh_tasks t set assignee = private.hh_after(t, null)
    where t.group_id = gid and t.mode = 'rotation' and not (coalesce(t.assignee, '00000000-0000-0000-0000-000000000000'::uuid) = any(private.hh_pool(t)));
  return gid;
end $$;

create function public.hh_group_delete(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare hid uuid;
begin
  select household_id into hid from public.hh_groups where id = p_id;
  if hid is null or private.hh_role(hid, auth.uid()) is null then raise exception 'forbidden'; end if;
  delete from public.hh_groups where id = p_id;   -- Aufgaben behalten, Kreis wird der ganze Haushalt
end $$;

-- ---------------------------------------------------------------------------------------------------------- Aufgaben
-- Anlegen (p->>'id' leer) oder aendern. Felder wie in hh_tasks; due: erster/naechster Termin (Datum), sonst heute.
create function public.hh_task_save(p_household uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t public.hh_tasks; tid uuid := nullif(p->>'id', '')::uuid; grp uuid := nullif(p->>'group_id', '')::uuid;
  who uuid := nullif(p->>'assignee', '')::uuid; flo uuid := nullif(p->>'floor_id', '')::uuid; roo uuid := nullif(p->>'room_id', '')::uuid;
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if grp is not null and not exists (select 1 from public.hh_groups where id = grp and household_id = p_household) then raise exception 'bad_group'; end if;
  if who is not null and private.hh_role(p_household, who) is null then raise exception 'bad_assignee'; end if;
  -- Ort: ein Raum bestimmt auch die Etage; raumweise abhaken nur ohne einzelnen Raum
  if roo is not null then
    select floor_id into flo from public.hh_rooms where id = roo and household_id = p_household;
    if flo is null then raise exception 'bad_room'; end if;
  elsif flo is not null and not exists (select 1 from public.hh_floors where id = flo and household_id = p_household) then raise exception 'bad_floor'; end if;
  if tid is null then
    if (select count(*) from public.hh_tasks where household_id = p_household and active) >= 200 then raise exception 'too_many'; end if;
    insert into public.hh_tasks (household_id, title, created_by) values (p_household, btrim(coalesce(p->>'title', '')), me) returning * into t;
  else
    select * into t from public.hh_tasks where id = tid and household_id = p_household for update;
    if not found then raise exception 'not_found'; end if;
  end if;
  update public.hh_tasks set
    title = btrim(coalesce(p->>'title', title)),
    emoji = coalesce(nullif(p->>'emoji', ''), emoji),
    area = btrim(coalesce(p->>'area', area)),
    note = btrim(coalesce(p->>'note', note)),
    effort = coalesce((p->>'effort')::smallint, effort),
    freq_unit = coalesce(p->>'freq_unit', freq_unit),
    freq_n = coalesce((p->>'freq_n')::smallint, freq_n),
    weekdays = coalesce((p->>'weekdays')::smallint, weekdays),
    mode = coalesce(p->>'mode', mode),
    group_id = case when p ? 'group_id' then grp else group_id end,
    assignee = case when p ? 'assignee' then who else assignee end,
    next_due = coalesce(nullif(p->>'due', '')::date, next_due),
    floor_id = case when p ? 'floor_id' or p ? 'room_id' then flo else floor_id end,
    room_id = case when p ? 'room_id' or p ? 'floor_id' then roo else room_id end,
    split = case when p ? 'split' then coalesce((p->>'split')::boolean, false) and roo is null
      else split and (case when p ? 'room_id' or p ? 'floor_id' then roo else room_id end) is null end,
    updated_at = now()
  where id = t.id returning * into t;
  -- rotation ohne (passende) Person: die erste aus dem Kreis; frei: niemand fest
  if t.mode = 'rotation' and (t.assignee is null or not (t.assignee = any(private.hh_pool(t)))) then
    update public.hh_tasks set assignee = private.hh_after(t, null) where id = t.id;
  elsif t.mode = 'frei' and t.assignee is not null then
    update public.hh_tasks set assignee = null where id = t.id;
  end if;
  return t.id;
end $$;

create function public.hh_task_delete(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare hid uuid;
begin
  select household_id into hid from public.hh_tasks where id = p_id;
  if hid is null or private.hh_role(hid, auth.uid()) is null then raise exception 'forbidden'; end if;
  delete from public.hh_tasks where id = p_id;
end $$;

-- Erledigt (auch fuer jemand anderen moeglich, z. B. "hat Tom gemacht"): Punkte = aktuelle Intensitaet, naechster Termin ab
-- heute, Rotation weiter zur Person nach der, die dran war. Einmalige Aufgaben enden.
create function private.hh_done_as(p_task uuid, p_user uuid, p_by uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare t public.hh_tasks; day date := private.hh_today(); lvl smallint; lid bigint;
begin
  select * into t from public.hh_tasks where id = p_task and active for update;
  if not found or private.hh_role(t.household_id, p_by) is null then raise exception 'forbidden'; end if;
  if p_user is distinct from p_by and private.hh_role(t.household_id, p_user) is null then raise exception 'bad_user'; end if;
  lvl := private.hh_level(t, day);
  insert into public.hh_log (task_id, household_id, user_id, kind, level, points, prev_due, prev_assignee)
    values (t.id, t.household_id, p_user, 'done', lvl, lvl, t.next_due, t.assignee) returning id into lid;
  update public.hh_tasks set last_done_at = now(), last_done_by = p_user, updated_at = now(),
    active = t.freq_unit <> 'einmal',
    next_due = private.hh_next_due(t, greatest(day, least(t.next_due, day))),
    assignee = case when t.mode = 'rotation' then private.hh_after(t, coalesce(t.assignee, p_user)) else t.assignee end
  where id = t.id;
  delete from public.hh_task_rooms where task_id = t.id;
  return lid;
end $$;

create function public.hh_done(p_task uuid, p_user uuid default null) returns bigint language sql security definer set search_path = '' as $$
  select private.hh_done_as(p_task, coalesce(p_user, auth.uid()), auth.uid());
$$;

-- Rueckgaengig (nur eigene Eintraege von heute bzw. vom Besitzer): Termin und Person wie vorher
create function public.hh_undo(p_log bigint) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l public.hh_log;
begin
  select * into l from public.hh_log where id = p_log for update;
  if not found or private.hh_role(l.household_id, me) is null then raise exception 'forbidden'; end if;
  if l.at < now() - interval '1 day' and private.hh_role(l.household_id, me) <> 'owner' then raise exception 'too_old'; end if;
  if l.id <> (select max(id) from public.hh_log where task_id = l.task_id) then raise exception 'not_last'; end if;
  update public.hh_tasks set active = true, next_due = l.prev_due, assignee = l.prev_assignee,
    last_done_at = (select max(at) from public.hh_log where task_id = l.task_id and kind = 'done' and id <> l.id),
    last_done_by = (select user_id from public.hh_log where task_id = l.task_id and kind = 'done' and id <> l.id order by id desc limit 1),
    updated_at = now()
  where id = l.task_id;
  delete from public.hh_log where id = l.id;
end $$;

-- Verschieben (z. B. "morgen"): ohne Punkte, Intensitaet zaehlt ab dem neuen Termin
create function public.hh_snooze(p_task uuid, p_days integer default 1) returns void language plpgsql security definer set search_path = '' as $$
declare t public.hh_tasks; day date := private.hh_today();
begin
  select * into t from public.hh_tasks where id = p_task and active for update;
  if not found or private.hh_role(t.household_id, auth.uid()) is null then raise exception 'forbidden'; end if;
  insert into public.hh_log (task_id, household_id, user_id, kind, level, points, prev_due, prev_assignee)
    values (t.id, t.household_id, auth.uid(), 'snooze', private.hh_level(t, day), 0, t.next_due, t.assignee);
  update public.hh_tasks set next_due = day + greatest(1, least(coalesce(p_days, 1), 30)), updated_at = now() where id = t.id;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Einstellungen
create function public.hh_settings_save(p_fav uuid, p_remind_at text, p_evening boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_fav is not null and private.hh_role(p_fav, me) is null then raise exception 'forbidden'; end if;
  insert into public.hh_settings (user_id, fav_household, remind_at, evening) values (me, p_fav, coalesce(nullif(p_remind_at, '')::time, '08:00'), coalesce(p_evening, true))
    on conflict (user_id) do update set fav_household = excluded.fav_household, remind_at = excluded.remind_at, evening = excluded.evening;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Geraete (Widget)
-- Neuer Schluessel fuer ein Handy. Gespeichert wird nur der Hash; die App bekommt den Schluessel genau einmal.
create function public.hh_device_create(p_name text default 'Handy') returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); tok text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if (select count(*) from public.hh_devices where user_id = me) >= 10 then
    delete from public.hh_devices where token_hash = (select token_hash from public.hh_devices where user_id = me order by coalesce(last_seen, created_at) limit 1);
  end if;
  insert into public.hh_devices (token_hash, user_id, name) values (encode(extensions.digest(tok, 'sha256'), 'hex'), me, left(coalesce(nullif(btrim(p_name), ''), 'Handy'), 40));
  return tok;
end $$;

create function public.hh_device_delete(p_id text) returns void language sql security definer set search_path = '' as $$
  delete from public.hh_devices where user_id = auth.uid() and left(token_hash, 12) = p_id;
$$;

create function private.hh_device_user(p_token text) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  update public.hh_devices set last_seen = now() where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') returning user_id into u;
  if u is null then raise exception 'invalid_token'; end if;
  return u;
end $$;

-- Fuer Widget und Erinnerungen (ohne Anmeldung, nur mit Geraete-Schluessel): heute faellige Aufgaben im Favoriten-Haushalt
create function public.hh_widget(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := private.hh_device_user(p_token); hid uuid; day date := private.hh_today(); s public.hh_settings;
begin
  select * into s from public.hh_settings where user_id = u;
  hid := coalesce((select household_id from public.hh_members where user_id = u and household_id = s.fav_household),
    (select household_id from public.hh_members where user_id = u order by joined_at limit 1));
  return jsonb_build_object('today', day, 'household', (select jsonb_build_object('id', id, 'name', name, 'emoji', emoji) from public.hh_households where id = hid),
    'remind_at', to_char(coalesce(s.remind_at, '08:00'), 'HH24:MI'), 'evening', coalesce(s.evening, true),
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'emoji', t.emoji, 'level', private.hh_level(t, day),
        'due_in', t.next_due - day, 'mode', t.mode, 'rooms_total', cardinality(private.hh_scope(t)),
        'rooms_done', (select count(*) from public.hh_task_rooms x where x.task_id = t.id and x.room_id = any(private.hh_scope(t)))) order by t.next_due, private.hh_level(t, day) desc, t.title)
      from public.hh_tasks t where t.household_id = hid and t.active and t.next_due <= day and private.hh_mine(t, u)), '[]'),
    'done', (select count(*) from public.hh_log l where l.household_id = hid and l.user_id = u and l.kind = 'done' and (l.at at time zone 'Europe/Berlin')::date = day),
    -- Maschinen, die diese Person gestartet hat (fuer die Meldung "fertig"), in allen ihren Haushalten
    'machine_notify', coalesce(s.machine_notify, true),
    'machines', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', m.name, 'emoji', m.emoji,
        'ends_at', (extract(epoch from r.ends_at) * 1000)::bigint, 'status', case when r.ends_at > now() then 'running' else 'ready' end) order by r.ends_at)
      from public.hh_machine_runs r join public.hh_machines m on m.id = r.machine_id
      where r.user_id = u and r.finished_at is null and r.ends_at > now() - interval '12 hours'), '[]'));
end $$;

create function public.hh_widget_done(p_token text, p_task uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := private.hh_device_user(p_token);
begin
  perform private.hh_done_as(p_task, u, u);
  return public.hh_widget(p_token);
end $$;

-- Abmelden in der App: Schluessel dieses Geraets loeschen (nur wer den Schluessel kennt)
create function public.hh_device_forget(p_token text) returns void language sql security definer set search_path = '' as $$
  delete from public.hh_devices where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;

-- ---------------------------------------------------------------------------------------------------------- Maschinen
create function public.hh_machine_save(p_household uuid, p_id uuid, p_name text, p_emoji text, p_minutes integer, p_room uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); mid uuid;
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if p_minutes is null or p_minutes not between 5 and 600 then raise exception 'bad_minutes'; end if;
  if p_room is not null and not exists (select 1 from public.hh_rooms where id = p_room and household_id = p_household) then raise exception 'bad_room'; end if;
  if p_id is null then
    if (select count(*) from public.hh_machines where household_id = p_household) >= 8 then raise exception 'too_many'; end if;
    insert into public.hh_machines (household_id, name, emoji, minutes, room_id) values (p_household, btrim(p_name), coalesce(nullif(p_emoji, ''), '🧺'), p_minutes, p_room)
      returning id into mid;
    return mid;
  end if;
  update public.hh_machines set name = btrim(p_name), emoji = coalesce(nullif(p_emoji, ''), emoji), minutes = p_minutes, room_id = p_room
    where id = p_id and household_id = p_household;
  if not found then raise exception 'not_found'; end if;
  return p_id;
end $$;

create function public.hh_machine_delete(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.hh_role((select household_id from public.hh_machines where id = p_id), auth.uid()) is null then raise exception 'forbidden'; end if;
  delete from public.hh_machines where id = p_id;
end $$;

-- Starten: Ende = jetzt + eingestellte Dauer. Ein alter Durchgang, dessen Zeit um ist, gilt damit als ausgeraeumt.
create function public.hh_machine_start(p_machine uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m public.hh_machines; rid bigint;
begin
  select * into m from public.hh_machines where id = p_machine;
  if m.id is null or private.hh_role(m.household_id, me) is null then raise exception 'forbidden'; end if;
  update public.hh_machine_runs set finished_at = ends_at where machine_id = m.id and finished_at is null and ends_at <= now();
  if exists (select 1 from public.hh_machine_runs where machine_id = m.id and finished_at is null) then raise exception 'machine_running'; end if;
  insert into public.hh_machine_runs (machine_id, household_id, user_id, ends_at) values (m.id, m.household_id, me, now() + make_interval(mins => m.minutes))
    returning id into rid;
  return rid;
end $$;

-- Ausgeraeumt (auch vorzeitig, wenn die Maschine schneller war) oder abgebrochen (zaehlt dann nicht)
create function public.hh_machine_finish(p_run bigint, p_cancel boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare hid uuid := (select household_id from public.hh_machine_runs where id = p_run);
begin
  if private.hh_role(hid, auth.uid()) is null then raise exception 'forbidden'; end if;
  update public.hh_machine_runs set finished_at = least(now(), ends_at), cancelled = coalesce(p_cancel, false) where id = p_run and finished_at is null;
end $$;

-- Haushaltssieger anzeigen oder nicht (verwaltet der Haushalt)
create function public.hh_household_winner(p_household uuid, p_show boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.hh_role(p_household, auth.uid()) is distinct from 'owner' then raise exception 'forbidden'; end if;
  update public.hh_households set show_winner = coalesce(p_show, true) where id = p_household;
end $$;

-- Eigene Einstellung: Meldung in der App, wenn eine selbst gestartete Maschine fertig ist
create function public.hh_settings_machine(p_notify boolean) returns void language sql security definer set search_path = '' as $$
  insert into public.hh_settings (user_id, machine_notify) select auth.uid(), coalesce(p_notify, true) where auth.uid() is not null
  on conflict (user_id) do update set machine_notify = excluded.machine_notify;
$$;

-- ---------------------------------------------------------------------------------------------------------- Etagenplan
-- Ganzen Plan auf einmal speichern (Assistent und Editor): {"floors":[{"id"?, "name", "emoji", "rooms":[{"id"?, "name", "emoji",
-- "kind", "x", "y", "w", "h"}]}]}. Reihenfolge = von unten nach oben. Etagen und Raeume ohne bekannte id sind neu; was fehlt,
-- wird entfernt (Aufgaben und Maschinen verlieren dann nur den Ort). Rueckgabe: Zuordnung der mitgegebenen ids (auch
-- vorlaeufiger wie "n1") zu den gespeicherten, damit die Seite danach Aufgaben an neue Etagen haengen kann.
create function public.hh_plan_save(p_household uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); fl jsonb; rm jsonb; i int := 0; fid uuid; rid uuid; ids jsonb := '{}'; keep_f uuid[] := '{}'; keep_r uuid[] := '{}';
  isid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  if jsonb_typeof(p->'floors') is distinct from 'array' then raise exception 'bad_plan'; end if;
  if jsonb_array_length(p->'floors') > 8 then raise exception 'too_many'; end if;
  if (select count(*) from jsonb_array_elements(p->'floors') pf, jsonb_array_elements(coalesce(pf->'rooms', '[]')) pr) > 120 then raise exception 'too_many'; end if;
  -- bestehende ids, die mitkommen, bleiben
  select coalesce(array_agg(f.id), '{}') into keep_f from public.hh_floors f
    where f.household_id = p_household and f.id::text in (select pf->>'id' from jsonb_array_elements(p->'floors') pf);
  select coalesce(array_agg(r.id), '{}') into keep_r from public.hh_rooms r
    where r.household_id = p_household and r.id::text in (select pr->>'id' from jsonb_array_elements(p->'floors') pf, jsonb_array_elements(coalesce(pf->'rooms', '[]')) pr);
  delete from public.hh_rooms where household_id = p_household and not (id = any(keep_r));
  delete from public.hh_floors where household_id = p_household and not (id = any(keep_f));
  for fl in select * from jsonb_array_elements(p->'floors') loop
    fid := case when coalesce(fl->>'id', '') ~ isid and (fl->>'id')::uuid = any(keep_f) then (fl->>'id')::uuid end;
    if fid is null then
      insert into public.hh_floors (household_id, name, emoji, sort) values (p_household, btrim(coalesce(fl->>'name', '')), coalesce(nullif(fl->>'emoji', ''), '🏠'), i)
        returning id into fid;
    else
      update public.hh_floors set name = btrim(coalesce(fl->>'name', '')), emoji = coalesce(nullif(fl->>'emoji', ''), emoji), sort = i where id = fid;
    end if;
    if fl ? 'id' then ids := ids || jsonb_build_object(fl->>'id', fid); end if;
    if jsonb_array_length(coalesce(fl->'rooms', '[]')) > 24 then raise exception 'too_many'; end if;
    for rm in select * from jsonb_array_elements(coalesce(fl->'rooms', '[]')) loop
      rid := case when coalesce(rm->>'id', '') ~ isid and (rm->>'id')::uuid = any(keep_r) then (rm->>'id')::uuid end;
      if rid is null then
        insert into public.hh_rooms (household_id, floor_id, name, emoji, kind, x, y, w, h)
          values (p_household, fid, btrim(coalesce(rm->>'name', '')), coalesce(nullif(rm->>'emoji', ''), '🚪'), left(coalesce(rm->>'kind', ''), 20),
            coalesce((rm->>'x')::smallint, 0), coalesce((rm->>'y')::smallint, 0), coalesce((rm->>'w')::smallint, 2), coalesce((rm->>'h')::smallint, 2))
          returning id into rid;
      else
        update public.hh_rooms set floor_id = fid, name = btrim(coalesce(rm->>'name', '')), emoji = coalesce(nullif(rm->>'emoji', ''), emoji),
          kind = left(coalesce(rm->>'kind', kind), 20), x = coalesce((rm->>'x')::smallint, x), y = coalesce((rm->>'y')::smallint, y),
          w = coalesce((rm->>'w')::smallint, w), h = coalesce((rm->>'h')::smallint, h) where id = rid;
      end if;
      if rm ? 'id' then ids := ids || jsonb_build_object(rm->>'id', rid); end if;
    end loop;
    i := i + 1;
  end loop;
  -- Aufgaben, deren Raum in eine andere Etage gewandert ist, ziehen mit
  update public.hh_tasks t set floor_id = r.floor_id from public.hh_rooms r where t.room_id = r.id and t.household_id = p_household and t.floor_id is distinct from r.floor_id;
  return ids;
end $$;

-- Einen Raum einer split-Aufgabe abhaken (p_on = false: Haken zuruecknehmen). Sind alle Raeume abgehakt, ist die Aufgabe
-- erledigt (Punkte und naechster Termin wie bei hh_done, fuer die Person, die den letzten Raum abhakt).
create function public.hh_room_tick(p_task uuid, p_room uuid, p_on boolean default true) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t public.hh_tasks; sc uuid[]; lid bigint;
begin
  select * into t from public.hh_tasks where id = p_task and active for update;
  if not found or private.hh_role(t.household_id, me) is null then raise exception 'forbidden'; end if;
  sc := private.hh_scope(t);
  if not (p_room = any(sc)) then raise exception 'bad_room'; end if;
  if coalesce(p_on, true) then
    insert into public.hh_task_rooms (task_id, room_id, user_id) values (t.id, p_room, me) on conflict do nothing;
  else
    delete from public.hh_task_rooms where task_id = t.id and room_id = p_room;
  end if;
  if (select count(*) from public.hh_task_rooms where task_id = t.id and room_id = any(sc)) >= cardinality(sc) then
    lid := private.hh_done_as(t.id, me, me);
    return jsonb_build_object('complete', true, 'log', lid);
  end if;
  return jsonb_build_object('complete', false, 'done', (select count(*) from public.hh_task_rooms where task_id = t.id and room_id = any(sc)), 'total', cardinality(sc));
end $$;

-- ---------------------------------------------------------------------------------------------------------- Rechte
do $$ declare f text; begin
  foreach f in array array['hh_state(uuid)','hh_household_save(uuid,text,text)','hh_household_leave(uuid)','hh_household_delete(uuid)',
    'hh_member_set(uuid,uuid,text)','hh_invite(uuid)','hh_invite_preview(text)','hh_join(text)','hh_group_save(uuid,uuid,text,text,uuid[])',
    'hh_group_delete(uuid)','hh_task_save(uuid,jsonb)','hh_task_delete(uuid)','hh_done(uuid,uuid)','hh_undo(bigint)','hh_snooze(uuid,integer)',
    'hh_settings_save(uuid,text,boolean)','hh_device_create(text)','hh_device_delete(text)','hh_widget(text)','hh_widget_done(text,uuid)','hh_device_forget(text)',
    'hh_machine_save(uuid,uuid,text,text,integer,uuid)','hh_plan_save(uuid,jsonb)','hh_room_tick(uuid,uuid,boolean)','hh_machine_delete(uuid)','hh_machine_start(uuid)','hh_machine_finish(bigint,boolean)',
    'hh_household_winner(uuid,boolean)','hh_settings_machine(boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
-- Widget und Erinnerungen der App laufen ohne Anmeldung (Schluessel statt Sitzung)
grant execute on function public.hh_widget(text), public.hh_widget_done(text, uuid), public.hh_device_forget(text) to anon;
revoke all on function private.hh_today(), private.hh_role(uuid, uuid), private.hh_span(public.hh_tasks), private.hh_level(public.hh_tasks, date),
  private.hh_next_due(public.hh_tasks, date), private.hh_pool(public.hh_tasks), private.hh_after(public.hh_tasks, uuid), private.hh_mine(public.hh_tasks, uuid),
  private.hh_task_json(public.hh_tasks, date), private.hh_done_as(uuid, uuid, uuid), private.hh_device_user(text),
  private.hh_machine_json(public.hh_machines), private.hh_periods(timestamptz[]), private.hh_stats(uuid, uuid), private.hh_winner(uuid, timestamptz),
  private.hh_scope(public.hh_tasks)
  from public, anon, authenticated;
