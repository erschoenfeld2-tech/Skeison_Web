-- Haushalt: Wohnzimmer-Ansicht (skeison.de/haushalt/ansicht/). Ein Tablet zeigt Aufgaben, Maschinen und Punkte des
-- Haushalts gross an, ohne Anmeldung und ohne Bedienelemente ("Geraet koppeln, nur lesen").
-- Reihenfolge: nach haushalt_rhythmus.sql. Additiv und mehrfach ausfuehrbar (if not exists / or replace); nichts
-- Bestehendes wird geaendert. Rueckweg: haushalt_dashboard_rueckweg.sql.
--
-- Koppeln: Ein Mitglied legt im Haushalt ein Ansicht-Geraet an (hh_view_device_create). Der Schluessel (48 Hex-Zeichen)
-- wird genau einmal zurueckgegeben, gespeichert wird nur sein sha256-Hash. Das Tablet legt ihn in localStorage ab und
-- holt damit alle 5 Minuten hh_dashboard. Ein Schluessel, der nie benutzt wurde, verfaellt nach 24 Stunden (der Link
-- zum Koppeln soll nicht ewig gelten). Jedes Mitglied des Haushalts sieht die Geraete und kann sie entkoppeln
-- (hh_view_device_revoke); danach meldet hh_dashboard 'device_unknown' und die Seite zeigt "Geraet nicht mehr gekoppelt".
--
-- Datenschutz: hh_dashboard liefert NUR, was die Ansicht zeigt: Haushaltsname, Vornamen, Avatar-Emoji und Farbe der
-- Mitglieder, heute faellige und ueberfaellige Aufgaben, heute Erledigtes, Wochenzaehlung, Maschinenlaeufe, Punkte der
-- Woche. Keine E-Mails, keine Geburtstage, keine Termine, keine Konto-IDs anderer Haushalte, kein Schreiben.
--
-- Zugriff wie im ganzen Haushalt: Tabelle mit RLS an und ohne Rechte fuer anon/authenticated; Lesen und Aendern nur
-- ueber die Funktionen unten (security definer, fester search_path), die die Mitgliedschaft pruefen.

-- ---------------------------------------------------------------------------------------------------------- Tabelle
create table if not exists public.hh_view_devices (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.hh_households on delete cascade,
  name text not null default 'Wohnzimmer' check (char_length(btrim(name)) between 1 and 40),
  token_hash text not null unique,
  created_by uuid references public.wl_profiles on delete set null,
  created_at timestamptz not null default now(),
  last_seen timestamptz,                                                       -- leer: Link wurde noch nicht geoeffnet
  revoked_at timestamptz                                                       -- gesetzt: entkoppelt
);
create index if not exists hh_view_devices_household on public.hh_view_devices (household_id) where revoked_at is null;
create index if not exists hh_view_devices_created_by on public.hh_view_devices (created_by);
alter table public.hh_view_devices enable row level security;
revoke all on public.hh_view_devices from anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------- Koppeln
-- Neues Ansicht-Geraet fuer einen Haushalt (nur Mitglieder). Gibt den Schluessel im Klartext genau einmal zurueck.
-- Hoechstens 10 gekoppelte Geraete je Haushalt; alte entkoppelte und verfallene Eintraege werden dabei aufgeraeumt.
create or replace function public.hh_view_device_create(p_household uuid, p_name text default 'Wohnzimmer') returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); tok text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  delete from public.hh_view_devices where household_id = p_household
    and (revoked_at < now() - interval '30 days' or (last_seen is null and created_at < now() - interval '24 hours'));
  if (select count(*) from public.hh_view_devices where household_id = p_household and revoked_at is null) >= 10 then
    raise exception 'too_many_devices';
  end if;
  insert into public.hh_view_devices (household_id, name, token_hash, created_by)
    values (p_household, left(coalesce(nullif(btrim(p_name), ''), 'Wohnzimmer'), 40), encode(extensions.digest(tok, 'sha256'), 'hex'), me);
  return tok;
end $$;

-- Entkoppeln (jedes Mitglied des Haushalts). Der Eintrag bleibt 30 Tage als entkoppelt stehen.
create or replace function public.hh_view_device_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); hid uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select household_id into hid from public.hh_view_devices where id = p_id;
  if hid is null or private.hh_role(hid, me) is null then raise exception 'forbidden'; end if;
  update public.hh_view_devices set revoked_at = coalesce(revoked_at, now()) where id = p_id;
end $$;

-- Gekoppelte Geraete eines Haushalts fuer das Popup "Wohnzimmer-Ansicht" (ohne Hash).
-- waiting = Link noch nicht geoeffnet (gilt bis expires_at).
create or replace function public.hh_view_devices(p_household uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if private.hh_role(p_household, me) is null then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'created_at', d.created_at, 'last_seen', d.last_seen,
      'waiting', d.last_seen is null, 'expires_at', case when d.last_seen is null then d.created_at + interval '24 hours' end,
      'by', (select split_part(btrim(p.name), ' ', 1) from public.wl_profiles p where p.id = d.created_by)) order by d.created_at)
    from public.hh_view_devices d
    where d.household_id = p_household and d.revoked_at is null
      and (d.last_seen is not null or d.created_at > now() - interval '24 hours')), '[]');
end $$;

-- ---------------------------------------------------------------------------------------------------------- Ansicht
-- Schluessel pruefen und last_seen setzen. Unbekannt, entkoppelt oder (nie benutzt und) verfallen: 'device_unknown'.
create or replace function private.hh_view_household(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare hid uuid;
begin
  update public.hh_view_devices set last_seen = now()
  where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and revoked_at is null
    and (last_seen is not null or created_at > now() - interval '24 hours')
  returning household_id into hid;
  if hid is null then raise exception 'device_unknown'; end if;
  return hid;
end $$;

-- Alles fuer die Wohnzimmer-Ansicht in einem Aufruf (ohne Anmeldung, nur mit Geraete-Schluessel).
-- Gleiche Regeln wie hh_state: heute faellig = active und next_due <= heute; Punkte und Zaehler der Woche aus hh_log
-- (kind = 'done', Woche ab Montag, Berliner Zeit); Maschinenlauf wie private.hh_machine_json (offen, hoechstens 12 Stunden alt).
create or replace function public.hh_dashboard(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare hid uuid := private.hh_view_household(p_token); day date := private.hh_today(); wk date := date_trunc('week', private.hh_today())::date;
begin
  return jsonb_build_object(
    'now', now(), 'today', day, 'week_start', wk,
    'household', (select jsonb_build_object('name', h.name, 'emoji', h.emoji, 'show_winner', h.show_winner) from public.hh_households h where h.id = hid),
    'device', (select d.name from public.hh_view_devices d where d.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')),
    -- Mitglieder: nur Vorname, Avatar-Emoji, Farbe und Zahlen der Woche (die IDs dienen nur zum Zuordnen in der Seite)
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', split_part(btrim(p.name), ' ', 1), 'avatar', p.avatar, 'color', p.color,
        'points', (select coalesce(sum(l.points), 0) from public.hh_log l where l.household_id = hid and l.user_id = p.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin') >= wk),
        'done', (select count(*) from public.hh_log l where l.household_id = hid and l.user_id = p.id and l.kind = 'done' and (l.at at time zone 'Europe/Berlin') >= wk))
        order by m.joined_at) from public.hh_members m join public.wl_profiles p on p.id = m.user_id where m.household_id = hid), '[]'),
    -- Noch offen: heute faellig und ueberfaellig, dringende zuerst
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'emoji', t.emoji,
        'place', coalesce((select r.name from public.hh_rooms r where r.id = t.room_id), (select f.name from public.hh_floors f where f.id = t.floor_id), nullif(t.area, '')),
        'due_in', t.next_due - day, 'level', private.hh_level(t, day),
        'urgent', t.next_due < day and private.hh_level(t, day) = 3 and (day - t.next_due) >= greatest(1, private.hh_span(t) / 2),
        'mode', t.mode, 'who', case when t.mode = 'frei' then null else t.assignee end,
        'rooms_total', cardinality(private.hh_scope(t)),
        'rooms_done', (select count(*) from public.hh_task_rooms x where x.task_id = t.id and x.room_id = any(private.hh_scope(t))))
        order by t.next_due, private.hh_level(t, day) desc, t.title)
      from public.hh_tasks t where t.household_id = hid and t.active and t.next_due <= day), '[]'),
    -- Zuletzt erledigt: nur heute
    'done_today', coalesce((select jsonb_agg(x order by (x->>'at')::timestamptz desc) from (
        select jsonb_build_object('title', coalesce(t.title, 'Aufgabe'), 'emoji', coalesce(t.emoji, '✓'), 'who', l.user_id, 'at', l.at, 'points', l.points) x
        from public.hh_log l left join public.hh_tasks t on t.id = l.task_id
        where l.household_id = hid and l.kind = 'done' and (l.at at time zone 'Europe/Berlin')::date = day
        order by l.at desc limit 30) y), '[]'),
    -- Erledigte Aufgaben je Wochentag (Mo bis So der laufenden Woche)
    'week', (select jsonb_agg(jsonb_build_object('day', d::date, 'done', (select count(*) from public.hh_log l
        where l.household_id = hid and l.kind = 'done' and (l.at at time zone 'Europe/Berlin')::date = d::date)) order by d)
      from generate_series(wk, wk + 6, interval '1 day') d),
    'machines', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'emoji', m.emoji, 'minutes', m.minutes,
        'place', (select r.name from public.hh_rooms r where r.id = m.room_id),
        'run', (select jsonb_build_object('started_at', r.started_at, 'ends_at', r.ends_at, 'who', r.user_id,
            'status', case when r.ends_at > now() then 'running' else 'ready' end)
          from public.hh_machine_runs r where r.machine_id = m.id and r.finished_at is null and r.ends_at > now() - interval '12 hours'
          order by r.id desc limit 1),
        'last_end', (select max(coalesce(r.finished_at, r.ends_at)) from public.hh_machine_runs r where r.machine_id = m.id and not r.cancelled and r.finished_at is not null))
        order by m.created_at) from public.hh_machines m where m.household_id = hid), '[]'));
end $$;

-- ---------------------------------------------------------------------------------------------------------- Rechte
revoke all on function public.hh_view_device_create(uuid, text), public.hh_view_device_revoke(uuid), public.hh_view_devices(uuid) from public, anon;
grant execute on function public.hh_view_device_create(uuid, text), public.hh_view_device_revoke(uuid), public.hh_view_devices(uuid) to authenticated;
-- Die Ansicht laeuft ohne Anmeldung (Schluessel statt Sitzung), wie hh_widget
revoke all on function public.hh_dashboard(text) from public;
grant execute on function public.hh_dashboard(text) to anon, authenticated;
revoke all on function private.hh_view_household(text) from public, anon, authenticated;
