-- Gruppen-Kalender: Gruppen mit Einladung, gemeinsamer Kalender (Events, Zusagen, Erwaehnungen, Termin finden),
-- private Blocker, Geburtstage aus dem Profil, Geschenk-Zeitraum, Benachrichtigungs-Einstellungen und Glocke.
-- Nur NEUE Tabellen und Funktionen (Praefix grp_), am Bestehenden aendert sich nichts: die Live-Seite laeuft weiter.
-- Reihenfolge: nach hub.sql einspielen (braucht wl_profiles, wl_profile_private, wl_friendships, private.wl_are_friends,
-- private.wl_is_friend_level und private.wl_can_view aus den Wunschliste-Dateien und freunde_bekannte_v2.sql).
--
-- Grundsaetze
-- * Eine Gruppe sehen nur ihre Mitglieder (und Eingeladene: Name, Symbol, wer eingeladen hat). In einer Gruppe sehen sich alle
--   Mitglieder (Name, Avatar, Zusagen), auch ohne Freundschaft. Wunschlisten, Groessen usw. bleiben bei den Freund/Bekannt-Regeln.
-- * Niemand landet ungefragt in einer Gruppe: Einladungen muessen angenommen werden; ein Einladungslink wird erst mit einem
--   Klick auf "Beitreten" eingeloest.
-- * Private Blocker sieht nur der Besitzer. Andere erfahren ueber grp_availability nur frei/belegt, nie Titel oder Grund,
--   und nur fuer Personen, mit denen sie eine Gruppe teilen.
-- * Geburtstage: Wer im Profil einen Geburtstag eingetragen hat (wl_profile_private.birthday, eine Quelle fuer Wunschliste
--   und Kalender), steht automatisch im Kalender seiner Freunde (Stufe Freund, wie in der Wunschliste) und in seinen Gruppen.
--   Das Alter nur, wenn die Person es freiwillig einschaltet (grp_profile.show_age).
-- * Einladen darf jedes Mitglied jeden (Personen, Name#CODE oder Link); jede Einladung muss angenommen oder abgelehnt werden.
-- * Geschrieben wird nur ueber die Funktionen unten (security definer); direkt schreiben darf man nur die eigenen Blocker.

-- ---------------------------------------------------------------- Tabellen
create table public.grp_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 40),
  emoji text not null default '👥' check (char_length(emoji) between 1 and 16),
  image_url text check (image_url is null or image_url ~ '^https://'),
  description text not null default '' check (char_length(description) <= 200),
  created_by uuid references public.wl_profiles on delete set null,
  created_at timestamptz not null default now()
);

create table public.grp_members (
  group_id uuid not null references public.grp_groups on delete cascade,
  user_id uuid not null references public.wl_profiles on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  status text not null default 'invited' check (status in ('invited','member')),
  invited_by uuid references public.wl_profiles on delete set null,
  notify_muted boolean not null default false,
  created_at timestamptz not null default now(),
  joined_at timestamptz,
  primary key (group_id, user_id)
);
create index grp_members_user on public.grp_members (user_id);

create table public.grp_invite_links (
  token text primary key check (token ~ '^[A-Za-z0-9]{16,40}$'),
  group_id uuid not null references public.grp_groups on delete cascade,
  created_by uuid references public.wl_profiles on delete set null,
  expires_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now()
);
create index grp_invite_links_group on public.grp_invite_links (group_id);

-- status 'abstimmung': "Termin finden" laeuft noch (Zeitvorschlaege in grp_slots), starts_at ist dann leer.
-- ref_app/ref_id: Eintraege anderer Apps, z. B. die Spiele-App ('spiele', treffen.id) mit type 'spielrunde'.
create table public.grp_events (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.grp_groups on delete cascade,
  type text not null default 'sonstiges' check (type in ('geburtstag','zocken','draussen','feiern','sonstiges','spielrunde')),
  status text not null default 'fest' check (status in ('fest','abstimmung')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  starts_at timestamptz,
  ends_at timestamptz,
  all_day boolean not null default false,
  place text not null default '' check (char_length(place) <= 200),
  link text not null default '' check (link = '' or (link ~ '^https?://' and char_length(link) <= 400)),
  note text not null default '' check (char_length(note) <= 1000),
  ref_app text check (ref_app is null or ref_app ~ '^[a-z][a-z0-9_-]{1,23}$'),
  ref_id uuid,
  created_by uuid references public.wl_profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status = 'abstimmung' or starts_at is not null),
  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);
create index grp_events_group_start on public.grp_events (group_id, starts_at);
create unique index grp_events_ref on public.grp_events (group_id, ref_app, ref_id) where ref_app is not null and ref_id is not null;

create table public.grp_event_rsvp (
  event_id uuid not null references public.grp_events on delete cascade,
  user_id uuid not null references public.wl_profiles on delete cascade,
  answer text not null check (answer in ('yes','maybe','no')),
  updated_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index grp_event_rsvp_user on public.grp_event_rsvp (user_id);

-- @-Erwaehnungen: answer ist die Antwort der erwaehnten Person (gleich ihrer Zusage), leer = noch offen
create table public.grp_event_mentions (
  event_id uuid not null references public.grp_events on delete cascade,
  user_id uuid not null references public.wl_profiles on delete cascade,
  mentioned_by uuid references public.wl_profiles on delete set null,
  answer text check (answer in ('yes','maybe','no')),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index grp_event_mentions_user on public.grp_event_mentions (user_id);

-- Termin finden: 2 bis 5 Zeitvorschlaege je Event im Status 'abstimmung'
create table public.grp_slots (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.grp_events on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  check (ends_at is null or ends_at >= starts_at)
);
create index grp_slots_event on public.grp_slots (event_id);

create table public.grp_slot_votes (
  slot_id uuid not null references public.grp_slots on delete cascade,
  user_id uuid not null references public.wl_profiles on delete cascade,
  answer text not null check (answer in ('yes','maybe','no')),
  updated_at timestamptz not null default now(),
  primary key (slot_id, user_id)
);

-- Private Eintraege: nur der Besitzer sieht sie; sie zaehlen aber als "belegt"
create table public.grp_private_blocks (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.wl_profiles on delete cascade,
  title text not null default '' check (char_length(title) <= 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index grp_private_blocks_owner on public.grp_private_blocks (owner, starts_at);

-- Alter im Kalender zeigen (freiwillig). Das Datum selbst: wl_profile_private.birthday
create table public.grp_profile (
  id uuid primary key references public.wl_profiles on delete cascade,
  show_age boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.grp_notify_settings (
  user_id uuid primary key references public.wl_profiles on delete cascade,
  invites boolean not null default true,
  new_events boolean not null default true,
  mentions boolean not null default true,
  remind_1d boolean not null default true,
  remind_1h boolean not null default true,
  birthdays boolean not null default true,
  gift_hints boolean not null default true,
  seen_at timestamptz not null default '-infinity',
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- Rechte (RLS): lesen nur Mitglieder, schreiben ueber Funktionen
do $$
declare t text;
begin
  foreach t in array array['grp_groups','grp_members','grp_invite_links','grp_events','grp_event_rsvp','grp_event_mentions',
                           'grp_slots','grp_slot_votes','grp_private_blocks','grp_profile','grp_notify_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

create function private.grp_is_member(p_group uuid, p_uid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.grp_members m where m.group_id = p_group and m.user_id = p_uid and m.status = 'member');
$$;
create function private.grp_is_admin(p_group uuid, p_uid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.grp_members m where m.group_id = p_group and m.user_id = p_uid and m.status = 'member' and m.role = 'admin');
$$;
create function private.grp_event_group(p_event uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select group_id from public.grp_events where id = p_event;
$$;
-- teilen a und b mindestens eine Gruppe (beide Mitglied)?
create function private.grp_share_group(a uuid, b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.grp_members x join public.grp_members y on y.group_id = x.group_id
    where x.user_id = a and y.user_id = b and x.status = 'member' and y.status = 'member');
$$;

-- Sieht viewer den Geburtstag von person? Ohne Gruppe ("Mein Kalender"): ich selbst, meine Freunde (Stufe Freund, wie in der
-- Wunschliste) und alle, mit denen ich eine Gruppe teile. Mit Gruppe: nur deren Mitglieder.
create function private.grp_bday_visible(viewer uuid, person uuid, p_group uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_group is not null then private.grp_is_member(p_group, viewer) and private.grp_is_member(p_group, person)
    when person = viewer then true
    else private.wl_is_friend_level(person, viewer) or private.grp_share_group(viewer, person) end;
$$;

grant select on public.grp_groups, public.grp_members, public.grp_events, public.grp_event_rsvp, public.grp_event_mentions,
  public.grp_slots, public.grp_slot_votes, public.grp_profile, public.grp_notify_settings to authenticated;
grant select, insert, update, delete on public.grp_private_blocks to authenticated;

create policy "Gruppen: Mitglieder und Eingeladene" on public.grp_groups for select to authenticated
  using (exists (select 1 from public.grp_members m where m.group_id = id and m.user_id = (select auth.uid())));
create policy "Mitglieder: wer in der Gruppe ist" on public.grp_members for select to authenticated
  using (user_id = (select auth.uid()) or private.grp_is_member(group_id, (select auth.uid())));
create policy "Events: Mitglieder" on public.grp_events for select to authenticated
  using (private.grp_is_member(group_id, (select auth.uid())));
create policy "Zusagen: Mitglieder" on public.grp_event_rsvp for select to authenticated
  using (private.grp_is_member(private.grp_event_group(event_id), (select auth.uid())));
create policy "Erwaehnungen: Mitglieder" on public.grp_event_mentions for select to authenticated
  using (private.grp_is_member(private.grp_event_group(event_id), (select auth.uid())));
create policy "Zeitvorschlaege: Mitglieder" on public.grp_slots for select to authenticated
  using (private.grp_is_member(private.grp_event_group(event_id), (select auth.uid())));
create policy "Stimmen: Mitglieder" on public.grp_slot_votes for select to authenticated
  using (private.grp_is_member(private.grp_event_group((select s.event_id from public.grp_slots s where s.id = slot_id)), (select auth.uid())));
create policy "Blocker: nur eigene" on public.grp_private_blocks for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "Geburtstags-Freigabe: nur eigene" on public.grp_profile for select to authenticated using (id = (select auth.uid()));
create policy "Benachrichtigungen: nur eigene" on public.grp_notify_settings for select to authenticated using (user_id = (select auth.uid()));
-- Hoechstens 300 eigene Blocker (Schutz vor Muell)
create function private.grp_blocks_limit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.grp_private_blocks where owner = new.owner) >= 300 then raise exception 'too_many'; end if;
  return new;
end $$;
create trigger grp_blocks_limit before insert on public.grp_private_blocks for each row execute function private.grp_blocks_limit();

-- ---------------------------------------------------------------- Helfer
-- Ortszeit fuer Geburtstage und ganztaegige Eintraege
create function private.grp_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Europe/Berlin')::date;
$$;
-- Geburtstag im Jahr y (29.02. in Nicht-Schaltjahren am 28.02.)
create function private.grp_bday_in(p_birthday date, p_year integer) returns date language sql immutable set search_path = '' as $$
  select case when extract(month from p_birthday) = 2 and extract(day from p_birthday) = 29
              and not ((p_year % 4 = 0 and p_year % 100 <> 0) or p_year % 400 = 0)
         then make_date(p_year, 2, 28) else make_date(p_year, extract(month from p_birthday)::int, extract(day from p_birthday)::int) end;
$$;
create function private.grp_next_bday(p_birthday date, p_from date) returns date language sql immutable set search_path = '' as $$
  select case when private.grp_bday_in(p_birthday, extract(year from p_from)::int) >= p_from
              then private.grp_bday_in(p_birthday, extract(year from p_from)::int)
              else private.grp_bday_in(p_birthday, extract(year from p_from)::int + 1) end;
$$;
-- Ende eines Eintrags fuer "belegt": ohne Ende 2 Stunden, ganztaegig bis Tagesende
create function private.grp_end(p_start timestamptz, p_end timestamptz, p_all_day boolean) returns timestamptz language sql immutable set search_path = '' as $$
  select case when p_all_day then (((coalesce(p_end, p_start) at time zone 'Europe/Berlin')::date + 1)::timestamp at time zone 'Europe/Berlin')
              else coalesce(p_end, p_start + interval '2 hours') end;
$$;
-- Ist p_user zwischen p_from und p_to belegt? (zugesagte/vielleicht-Events seiner Gruppen und private Blocker)
-- p_skip: dieses Event nicht mitzaehlen (z. B. das Event, zu dem man gerade jemanden erwaehnt)
create function private.grp_busy(p_user uuid, p_from timestamptz, p_to timestamptz, p_skip uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.grp_events e join public.grp_event_rsvp r on r.event_id = e.id and r.user_id = p_user
      join public.grp_members m on m.group_id = e.group_id and m.user_id = p_user and m.status = 'member'
      where r.answer in ('yes','maybe') and e.status = 'fest' and e.id is distinct from p_skip
        and e.starts_at < p_to and private.grp_end(e.starts_at, e.ends_at, e.all_day) > p_from)
    or exists (
      select 1 from public.grp_private_blocks b where b.owner = p_user
        and b.starts_at < p_to and private.grp_end(b.starts_at, b.ends_at, b.all_day) > p_from);
$$;
-- Zusagen, Erwaehnungen und Stimmen einer Person in einer Gruppe entfernen (beim Verlassen oder Entfernen)
create function private.grp_forget(p_group uuid, p_user uuid) returns void language sql security definer set search_path = '' as $$
  delete from public.grp_event_rsvp r using public.grp_events e where e.id = r.event_id and e.group_id = p_group and r.user_id = p_user;
  delete from public.grp_event_mentions x using public.grp_events e where e.id = x.event_id and e.group_id = p_group and x.user_id = p_user;
  delete from public.grp_slot_votes v using public.grp_slots s, public.grp_events e
    where s.id = v.slot_id and e.id = s.event_id and e.group_id = p_group and v.user_id = p_user;
$$;
-- Hat owner eine Wunschliste, die viewer sehen darf (Freund)? Fuer den Link "Zur Wunschliste"
create function private.grp_has_wishlist(p_owner uuid, p_viewer uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_owner <> p_viewer and private.wl_is_friend_level(p_owner, p_viewer)
    and exists (select 1 from public.wl_lists l where l.owner = p_owner and private.wl_can_view(l.id, p_viewer));
$$;
-- Person kurz (fuer Antworten)
create function private.grp_person(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color)
  from public.wl_profiles w where w.id = p_id;
$$;
create function private.grp_token() returns text language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', 1 + floor(random() * 57)::int, 1), '')
  from generate_series(1, 22);
$$;
-- Event lesbar fuer die Seite (mit Zaehlern, eigener Antwort, Rechten)
create function private.grp_event_json(e public.grp_events, p_me uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'group_id', e.group_id, 'type', e.type, 'status', e.status, 'title', e.title,
    'starts_at', e.starts_at, 'ends_at', e.ends_at, 'all_day', e.all_day, 'place', e.place, 'link', e.link, 'note', e.note,
    'ref_app', e.ref_app, 'ref_id', e.ref_id, 'created_by', e.created_by, 'created_at', e.created_at, 'updated_at', e.updated_at,
    'yes', (select count(*) from public.grp_event_rsvp r where r.event_id = e.id and r.answer = 'yes'),
    'maybe', (select count(*) from public.grp_event_rsvp r where r.event_id = e.id and r.answer = 'maybe'),
    'no', (select count(*) from public.grp_event_rsvp r where r.event_id = e.id and r.answer = 'no'),
    'my', (select r.answer from public.grp_event_rsvp r where r.event_id = e.id and r.user_id = p_me),
    'mentioned', exists (select 1 from public.grp_event_mentions x where x.event_id = e.id and x.user_id = p_me),
    'can_edit', e.created_by = p_me or private.grp_is_admin(e.group_id, p_me),
    'slots', case when e.status = 'abstimmung' then (select count(*) from public.grp_slots s where s.event_id = e.id) end,
    'voted', case when e.status = 'abstimmung' then exists (select 1 from public.grp_slot_votes v join public.grp_slots s on s.id = v.slot_id
      where s.event_id = e.id and v.user_id = p_me) end);
$$;

-- ---------------------------------------------------------------- Gruppen
create function public.grp_create_group(p_name text, p_emoji text default '👥', p_description text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); g uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if (select count(*) from public.grp_groups where created_by = me) >= 30 then raise exception 'too_many'; end if;
  insert into public.grp_groups (name, emoji, description, created_by)
    values (btrim(p_name), coalesce(nullif(btrim(p_emoji), ''), '👥'), btrim(coalesce(p_description, '')), me) returning id into g;
  insert into public.grp_members (group_id, user_id, role, status, invited_by, joined_at) values (g, me, 'admin', 'member', me, now());
  return g;
end $$;

create function public.grp_update_group(p_group uuid, p_name text, p_emoji text, p_description text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.grp_is_admin(p_group, auth.uid()) then raise exception 'no_access'; end if;
  update public.grp_groups set name = btrim(p_name), emoji = coalesce(nullif(btrim(p_emoji), ''), '👥'), description = btrim(coalesce(p_description, ''))
    where id = p_group;
end $$;

create function public.grp_delete_group(p_group uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.grp_is_admin(p_group, auth.uid()) then raise exception 'no_access'; end if;
  delete from public.grp_groups where id = p_group;
end $$;

-- Meine Gruppen (auch offene Einladungen) mit Mitgliederzahl
create function public.grp_my_groups() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji, 'image_url', g.image_url, 'description', g.description,
      'role', m.role, 'status', m.status, 'muted', m.notify_muted, 'invited_by', private.grp_person(m.invited_by), 'created_at', g.created_at,
      'members', (select count(*) from public.grp_members x where x.group_id = g.id and x.status = 'member'))
    order by m.status = 'invited' desc, g.name), '[]'::jsonb)
  from public.grp_members m join public.grp_groups g on g.id = m.group_id
  where m.user_id = auth.uid();
$$;

-- Mitglieder einer Gruppe (nur fuer Mitglieder): Name und Avatar, Rolle, Status
create function public.grp_members_of(p_group uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not private.grp_is_member(p_group, me) then raise exception 'no_access'; end if;
  return coalesce((select jsonb_agg(private.grp_person(m.user_id) || jsonb_build_object('role', m.role, 'status', m.status,
      'me', m.user_id = me, 'joined_at', m.joined_at) order by m.status desc, m.role, w.name)
    from public.grp_members m join public.wl_profiles w on w.id = m.user_id where m.group_id = p_group), '[]'::jsonb);
end $$;

-- Einladen: jedes Mitglied darf jeden einladen (aus "Personen", per Name#CODE oder per Link). Die Einladung muss die
-- eingeladene Person annehmen oder ablehnen; bis dahin ist sie nicht in der Gruppe und sieht nur Name und Symbol.
-- Bremse gegen Spam: hoechstens 40 Einladungen pro Person und Tag.
create function private.grp_invite_user(me uuid, p_group uuid, p_user uuid) returns text language plpgsql security definer set search_path = '' as $$
declare cur public.grp_members;
begin
  if not private.grp_is_member(p_group, me) then raise exception 'no_access'; end if;
  if p_user = me then return 'self'; end if;
  if not exists (select 1 from public.wl_profiles where id = p_user) then return 'not_found'; end if;
  select * into cur from public.grp_members where group_id = p_group and user_id = p_user;
  if found then return case when cur.status = 'member' then 'already_member' else 'already_invited' end; end if;
  if (select count(*) from public.grp_members where group_id = p_group) >= 200 then raise exception 'too_many'; end if;
  -- Beitritte ueber den Link (sofort Mitglied, joined_at = created_at) zaehlen nicht als Einladung
  if (select count(*) from public.grp_members where invited_by = me and created_at > now() - interval '1 day'
      and joined_at is distinct from created_at) >= 40 then raise exception 'too_many'; end if;
  insert into public.grp_members (group_id, user_id, role, status, invited_by) values (p_group, p_user, 'member', 'invited', me);
  return 'invited';
end $$;

create function public.grp_invite(p_group uuid, p_user uuid) returns text language sql security definer set search_path = '' as $$
  select private.grp_invite_user(auth.uid(), p_group, p_user);
$$;

-- Per Name#CODE wie beim Freund-Hinzufuegen (der Code bleibt geheim, man muss ihn von der Person bekommen haben)
create function public.grp_invite_handle(p_group uuid, p_handle text) returns text language plpgsql security definer set search_path = '' as $$
declare h text := btrim(coalesce(p_handle, '')); n text; c text; other uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if position('#' in h) = 0 then return 'invalid'; end if;
  n := btrim(regexp_replace(h, '#[^#]*$', '')); c := upper(btrim(substring(h from '#([^#]*)$')));
  select id into other from public.wl_profiles where code = c and lower(name) = lower(n);
  if other is null then return 'not_found'; end if;
  return private.grp_invite_user(auth.uid(), p_group, other);
end $$;

-- Einladung zurueckziehen (wer eingeladen hat oder Admin)
create function public.grp_cancel_invite(p_group uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  delete from public.grp_members where group_id = p_group and user_id = p_user and status = 'invited'
    and (invited_by = me or private.grp_is_admin(p_group, me));
  if not found then raise exception 'no_access'; end if;
end $$;

create function public.grp_answer_invite(p_group uuid, p_accept boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if p_accept then
    update public.grp_members set status = 'member', joined_at = now() where group_id = p_group and user_id = me and status = 'invited';
  else
    delete from public.grp_members where group_id = p_group and user_id = me and status = 'invited';
  end if;
  if not found then raise exception 'not_found'; end if;
end $$;

-- Verlassen: der letzte Admin gibt die Rolle an das am laengsten dabei gebliebene Mitglied ab; ohne Mitglieder verschwindet die Gruppe
create function public.grp_leave(p_group uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); nxt uuid;
begin
  delete from public.grp_members where group_id = p_group and user_id = me;
  if not found then raise exception 'not_found'; end if;
  perform private.grp_forget(p_group, me);
  if not exists (select 1 from public.grp_members where group_id = p_group and status = 'member') then
    delete from public.grp_groups where id = p_group;
  elsif not exists (select 1 from public.grp_members where group_id = p_group and status = 'member' and role = 'admin') then
    select user_id into nxt from public.grp_members where group_id = p_group and status = 'member' order by joined_at nulls last, created_at limit 1;
    update public.grp_members set role = 'admin' where group_id = p_group and user_id = nxt;
  end if;
end $$;

create function public.grp_remove_member(p_group uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not private.grp_is_admin(p_group, me) then raise exception 'no_access'; end if;
  if p_user = me then raise exception 'use_leave'; end if;
  delete from public.grp_members where group_id = p_group and user_id = p_user;
  if not found then raise exception 'not_found'; end if;
  perform private.grp_forget(p_group, p_user);
end $$;

create function public.grp_set_role(p_group uuid, p_user uuid, p_role text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not private.grp_is_admin(p_group, me) then raise exception 'no_access'; end if;
  if p_role not in ('admin','member') then raise exception 'invalid'; end if;
  if p_role = 'member' and p_user = me
     and (select count(*) from public.grp_members where group_id = p_group and status = 'member' and role = 'admin') < 2 then
    raise exception 'last_admin';
  end if;
  update public.grp_members set role = p_role where group_id = p_group and user_id = p_user and status = 'member';
  if not found then raise exception 'not_found'; end if;
end $$;

create function public.grp_set_muted(p_group uuid, p_muted boolean) returns void language sql security definer set search_path = '' as $$
  update public.grp_members set notify_muted = coalesce(p_muted, false) where group_id = p_group and user_id = auth.uid();
$$;

-- Einladungslink: jedes Mitglied darf einen erzeugen (gilt 14 Tage); es gibt immer nur einen gueltigen je Gruppe
create function public.grp_link_create(p_group uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l public.grp_invite_links;
begin
  if not private.grp_is_member(p_group, me) then raise exception 'no_access'; end if;
  select * into l from public.grp_invite_links where group_id = p_group and expires_at > now() + interval '1 day' order by created_at desc limit 1;
  if not found then
    delete from public.grp_invite_links where group_id = p_group;
    insert into public.grp_invite_links (token, group_id, created_by) values (private.grp_token(), p_group, me) returning * into l;
  end if;
  return jsonb_build_object('token', l.token, 'expires_at', l.expires_at);
end $$;
create function public.grp_link_disable(p_group uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.grp_is_admin(p_group, auth.uid()) then raise exception 'no_access'; end if;
  delete from public.grp_invite_links where group_id = p_group;
end $$;
-- Vorschau (angemeldet): Name, Symbol, Mitgliederzahl, wer eingeladen hat; nichts ueber Events
create function public.grp_link_preview(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('group_id', g.id, 'name', g.name, 'emoji', g.emoji, 'description', g.description,
      'members', (select count(*) from public.grp_members x where x.group_id = g.id and x.status = 'member'),
      'by', private.grp_person(l.created_by),
      'state', coalesce((select m.status from public.grp_members m where m.group_id = g.id and m.user_id = auth.uid()), 'none'))
  from public.grp_invite_links l join public.grp_groups g on g.id = l.group_id
  where l.token = p_token and l.expires_at > now() and auth.uid() is not null;
$$;
create function public.grp_link_redeem(p_token text) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l public.grp_invite_links;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into l from public.grp_invite_links where token = p_token and expires_at > now();
  if not found then raise exception 'not_found'; end if;
  if (select count(*) from public.grp_members where group_id = l.group_id) >= 200 then raise exception 'too_many'; end if;
  insert into public.grp_members (group_id, user_id, role, status, invited_by, joined_at) values (l.group_id, me, 'member', 'member', l.created_by, now())
    on conflict (group_id, user_id) do update set status = 'member', joined_at = coalesce(public.grp_members.joined_at, now());
  return l.group_id;
end $$;

-- ---------------------------------------------------------------- Events
-- Anlegen (p_id leer) oder aendern (Ersteller oder Admin). p_mentions: Mitglieder der Gruppe, die erwaehnt werden.
create function public.grp_save_event(p_id uuid, p_group uuid, p_type text, p_title text, p_starts_at timestamptz,
  p_ends_at timestamptz default null, p_all_day boolean default false, p_place text default '', p_link text default '', p_note text default '',
  p_mentions uuid[] default '{}', p_ref_app text default null, p_ref_id uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e public.grp_events; eid uuid;
begin
  if p_id is null then
    if not private.grp_is_member(p_group, me) then raise exception 'no_access'; end if;
    if (select count(*) from public.grp_events where group_id = p_group and created_at > now() - interval '1 day') >= 100 then raise exception 'too_many'; end if;
    insert into public.grp_events (group_id, type, title, starts_at, ends_at, all_day, place, link, note, ref_app, ref_id, created_by)
      values (p_group, coalesce(p_type, 'sonstiges'), btrim(p_title), p_starts_at, p_ends_at, coalesce(p_all_day, false),
              btrim(coalesce(p_place, '')), btrim(coalesce(p_link, '')), btrim(coalesce(p_note, '')), p_ref_app, p_ref_id, me)
      returning id into eid;
    -- wer anlegt, ist dabei
    insert into public.grp_event_rsvp (event_id, user_id, answer) values (eid, me, 'yes');
  else
    select * into e from public.grp_events where id = p_id;
    if not found then raise exception 'not_found'; end if;
    if not (private.grp_is_member(e.group_id, me) and (e.created_by = me or private.grp_is_admin(e.group_id, me))) then raise exception 'no_access'; end if;
    update public.grp_events set type = coalesce(p_type, type), title = btrim(p_title),
      starts_at = case when status = 'fest' then p_starts_at else starts_at end, ends_at = case when status = 'fest' then p_ends_at else ends_at end,
      all_day = coalesce(p_all_day, false), place = btrim(coalesce(p_place, '')), link = btrim(coalesce(p_link, '')),
      note = btrim(coalesce(p_note, '')), updated_at = now() where id = p_id;
    eid := p_id; p_group := e.group_id;
  end if;
  -- Erwaehnungen abgleichen (nur Mitglieder, nicht man selbst); bestehende Antworten bleiben
  delete from public.grp_event_mentions where event_id = eid and not (user_id = any (coalesce(p_mentions, '{}')));
  insert into public.grp_event_mentions (event_id, user_id, mentioned_by, answer)
    select eid, u, me, (select r.answer from public.grp_event_rsvp r where r.event_id = eid and r.user_id = u)
    from unnest(coalesce(p_mentions, '{}')) u
    where u <> me and private.grp_is_member(p_group, u)
    on conflict do nothing;
  return eid;
end $$;

create function public.grp_delete_event(p_event uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e public.grp_events;
begin
  select * into e from public.grp_events where id = p_event;
  if not found or not (private.grp_is_member(e.group_id, me) and (e.created_by = me or private.grp_is_admin(e.group_id, me))) then raise exception 'no_access'; end if;
  delete from public.grp_events where id = p_event;
end $$;

-- Zusage: yes | maybe | no, null nimmt die Antwort zurueck. Gilt auch als Antwort auf eine Erwaehnung.
create function public.grp_rsvp(p_event uuid, p_answer text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e public.grp_events;
begin
  select * into e from public.grp_events where id = p_event;
  if not found or not private.grp_is_member(e.group_id, me) then raise exception 'no_access'; end if;
  if p_answer is null then
    delete from public.grp_event_rsvp where event_id = p_event and user_id = me;
  elsif p_answer in ('yes','maybe','no') then
    insert into public.grp_event_rsvp (event_id, user_id, answer) values (p_event, me, p_answer)
      on conflict (event_id, user_id) do update set answer = excluded.answer, updated_at = now();
  else raise exception 'invalid'; end if;
  update public.grp_event_mentions set answer = p_answer where event_id = p_event and user_id = me;
end $$;

-- Zusagen eines Events (fuer Mitglieder; auch fuer die Spiele-App)
create function public.grp_event_rsvps(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.grp_is_member(private.grp_event_group(p_event), auth.uid()) then raise exception 'no_access'; end if;
  return coalesce((select jsonb_agg(private.grp_person(r.user_id) || jsonb_build_object('answer', r.answer, 'updated_at', r.updated_at)
      order by array_position(array['yes','maybe','no'], r.answer), w.name)
    from public.grp_event_rsvp r join public.wl_profiles w on w.id = r.user_id
    join public.grp_members m on m.user_id = r.user_id and m.group_id = private.grp_event_group(p_event) and m.status = 'member'
    where r.event_id = p_event), '[]'::jsonb);
end $$;

-- frei/belegt fuer Personen, mit denen ich eine Gruppe teile (andere fallen still heraus). Nie Titel oder Grund.
create function public.grp_availability(p_users uuid[], p_from timestamptz, p_to timestamptz, p_skip_event uuid default null)
returns table (user_id uuid, busy boolean) language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_to <= p_from or p_to - p_from > interval '32 days' then raise exception 'invalid'; end if;
  return query select u, private.grp_busy(u, p_from, p_to, p_skip_event)
    from unnest(p_users[1:60]) u where u = me or private.grp_share_group(me, u);
end $$;

-- Ein Event mit allem fuer das Popup: Zusagen, Erwaehnungen (mit frei/belegt), bei "Termin finden" die Vorschlaege mit Stimmen
create function public.grp_event_detail(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); e public.grp_events;
begin
  select * into e from public.grp_events where id = p_event;
  if not found or not private.grp_is_member(e.group_id, me) then raise exception 'no_access'; end if;
  return private.grp_event_json(e, me) || jsonb_build_object(
    'group', (select jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji) from public.grp_groups g where g.id = e.group_id),
    'creator', private.grp_person(e.created_by),
    'rsvps', public.grp_event_rsvps(p_event),
    'mentions', coalesce((select jsonb_agg(private.grp_person(x.user_id) || jsonb_build_object('answer', x.answer,
        'busy', case when e.status = 'fest' then private.grp_busy(x.user_id, e.starts_at, private.grp_end(e.starts_at, e.ends_at, e.all_day), e.id) end))
      from public.grp_event_mentions x where x.event_id = e.id), '[]'::jsonb),
    'slot_list', case when e.status = 'abstimmung' then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'starts_at', s.starts_at,
        'ends_at', s.ends_at, 'all_day', s.all_day,
        'votes', coalesce((select jsonb_agg(private.grp_person(v.user_id) || jsonb_build_object('answer', v.answer))
          from public.grp_slot_votes v where v.slot_id = s.id
            and private.grp_is_member(e.group_id, v.user_id)), '[]'::jsonb),
        'my', (select v.answer from public.grp_slot_votes v where v.slot_id = s.id and v.user_id = me),
        -- wer laut Kalender frei waere (alle Mitglieder)
        'free', (select count(*) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'
          and not private.grp_busy(m.user_id, s.starts_at, private.grp_end(s.starts_at, s.ends_at, s.all_day), e.id)),
        'busy_ids', coalesce((select jsonb_agg(m.user_id) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'
          and private.grp_busy(m.user_id, s.starts_at, private.grp_end(s.starts_at, s.ends_at, s.all_day), e.id)), '[]'::jsonb))
      order by s.starts_at) from public.grp_slots s where s.event_id = e.id), '[]'::jsonb) end,
    'members', (select count(*) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'));
end $$;

-- ---------------------------------------------------------------- Termin finden
-- p_slots: [{ "starts_at": ..., "ends_at": ... | null, "all_day": false }], 2 bis 5 Vorschlaege
create function public.grp_create_poll(p_group uuid, p_type text, p_title text, p_slots jsonb, p_place text default '', p_link text default '',
  p_note text default '', p_mentions uuid[] default '{}') returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); eid uuid; n int := jsonb_array_length(coalesce(p_slots, '[]'::jsonb));
begin
  if not private.grp_is_member(p_group, me) then raise exception 'no_access'; end if;
  if n < 2 or n > 5 then raise exception 'slots_2_to_5'; end if;
  insert into public.grp_events (group_id, type, status, title, place, link, note, created_by)
    values (p_group, coalesce(p_type, 'sonstiges'), 'abstimmung', btrim(p_title), btrim(coalesce(p_place, '')), btrim(coalesce(p_link, '')),
            btrim(coalesce(p_note, '')), me) returning id into eid;
  insert into public.grp_slots (event_id, starts_at, ends_at, all_day)
    select eid, (s->>'starts_at')::timestamptz, nullif(s->>'ends_at', '')::timestamptz, coalesce((s->>'all_day')::boolean, false)
    from jsonb_array_elements(p_slots) s;
  insert into public.grp_event_mentions (event_id, user_id, mentioned_by)
    select eid, u, me from unnest(coalesce(p_mentions, '{}')) u where u <> me and private.grp_is_member(p_group, u) on conflict do nothing;
  return eid;
end $$;

create function public.grp_vote(p_slot uuid, p_answer text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e public.grp_events;
begin
  select ev.* into e from public.grp_slots s join public.grp_events ev on ev.id = s.event_id where s.id = p_slot;
  if not found or not private.grp_is_member(e.group_id, me) then raise exception 'no_access'; end if;
  if e.status <> 'abstimmung' then raise exception 'closed'; end if;
  if p_answer is null then delete from public.grp_slot_votes where slot_id = p_slot and user_id = me;
  elsif p_answer in ('yes','maybe','no') then
    insert into public.grp_slot_votes (slot_id, user_id, answer) values (p_slot, me, p_answer)
      on conflict (slot_id, user_id) do update set answer = excluded.answer, updated_at = now();
  else raise exception 'invalid'; end if;
end $$;

-- Aus dem gewaehlten Vorschlag das feste Event machen (Ersteller oder Admin). Stimmen werden zu Zusagen.
create function public.grp_fix_poll(p_event uuid, p_slot uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e public.grp_events; s public.grp_slots;
begin
  select * into e from public.grp_events where id = p_event;
  if not found or not (private.grp_is_member(e.group_id, me) and (e.created_by = me or private.grp_is_admin(e.group_id, me))) then raise exception 'no_access'; end if;
  if e.status <> 'abstimmung' then raise exception 'closed'; end if;
  select * into s from public.grp_slots where id = p_slot and event_id = p_event;
  if not found then raise exception 'not_found'; end if;
  update public.grp_events set status = 'fest', starts_at = s.starts_at, ends_at = s.ends_at, all_day = s.all_day, updated_at = now() where id = p_event;
  insert into public.grp_event_rsvp (event_id, user_id, answer)
    select p_event, v.user_id, v.answer from public.grp_slot_votes v where v.slot_id = p_slot and private.grp_is_member(e.group_id, v.user_id)
    on conflict (event_id, user_id) do update set answer = excluded.answer, updated_at = now();
  insert into public.grp_event_rsvp (event_id, user_id, answer) values (p_event, me, 'yes') on conflict do nothing;
  update public.grp_event_mentions x set answer = r.answer from public.grp_event_rsvp r where r.event_id = p_event and r.user_id = x.user_id and x.event_id = p_event;
  delete from public.grp_slots where event_id = p_event;
end $$;

-- ---------------------------------------------------------------- Kalender lesen
-- Alles fuer einen Zeitraum: Events meiner Gruppen (oder einer Gruppe), Abstimmungen, Geburtstage (berechnet, nicht gespeichert),
-- Geschenk-Zeitraeume (21 bis 3 Tage vorher, nicht fuer das Geburtstagskind) und, ohne p_group, meine privaten Blocker.
create function public.grp_calendar(p_from timestamptz, p_to timestamptz, p_group uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d0 date := (p_from at time zone 'Europe/Berlin')::date;
  d1 date := (p_to at time zone 'Europe/Berlin')::date;
  today date := private.grp_today();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'invalid'; end if;
  if p_group is not null and not private.grp_is_member(p_group, me) then raise exception 'no_access'; end if;
  return jsonb_build_object(
    'events', coalesce((select jsonb_agg(private.grp_event_json(e, me) order by e.starts_at) from public.grp_events e
      join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member'
      where e.status = 'fest' and (p_group is null or e.group_id = p_group)
        and e.starts_at < p_to and private.grp_end(e.starts_at, e.ends_at, e.all_day) > p_from), '[]'::jsonb),
    'polls', coalesce((select jsonb_agg(private.grp_event_json(e, me) order by e.created_at desc) from public.grp_events e
      join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member'
      where e.status = 'abstimmung' and (p_group is null or e.group_id = p_group)), '[]'::jsonb),
    'birthdays', coalesce((select jsonb_agg(b order by b->>'date') from (
      select private.grp_person(w.id) || jsonb_build_object('date', o.d, 'me', w.id = me,
          'age', case when coalesce(gp.show_age, false) and extract(year from v.birthday) > 1900 then extract(year from o.d)::int - extract(year from v.birthday)::int end,
          'groups', (select jsonb_agg(m2.group_id) from public.grp_members m2 join public.grp_members m3 on m3.group_id = m2.group_id
            and m3.user_id = me and m3.status = 'member' where m2.user_id = w.id and m2.status = 'member' and (p_group is null or m2.group_id = p_group)),
          'wishlist', private.grp_has_wishlist(w.id, me)) as b
      from public.wl_profiles w
      left join public.grp_profile gp on gp.id = w.id
      join public.wl_profile_private v on v.id = w.id and v.birthday is not null
      cross join lateral (select private.grp_bday_in(v.birthday, y) as d
        from generate_series(extract(year from d0)::int, extract(year from d1)::int) y) o
      where o.d between d0 and d1 and private.grp_bday_visible(me, w.id, p_group)) x), '[]'::jsonb),
    -- Geschenk-Zeitraum: fuer Geburtstage, die von heute aus 3 bis 21 Tage entfernt sind (unabhaengig vom angezeigten Zeitraum)
    'gifts', coalesce((select jsonb_agg(private.grp_person(w.id) || jsonb_build_object('birthday', nb, 'days', nb - today,
          'from', nb - 21, 'to', nb - 3, 'phase', case when nb - today >= 17 then 'start' when nb - today >= 8 then 'mitte' else 'kurz' end,
          'wishlist', private.grp_has_wishlist(w.id, me))
        order by nb)
      from public.wl_profiles w
      join public.wl_profile_private v on v.id = w.id and v.birthday is not null
      cross join lateral (select private.grp_next_bday(v.birthday, today) as nb) n
      where w.id <> me and nb - today between 3 and 21 and private.grp_bday_visible(me, w.id, p_group)), '[]'::jsonb),
    'blocks', case when p_group is null then coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'starts_at', b.starts_at,
        'ends_at', b.ends_at, 'all_day', b.all_day) order by b.starts_at)
      from public.grp_private_blocks b where b.owner = me and b.starts_at < p_to and private.grp_end(b.starts_at, b.ends_at, b.all_day) > p_from), '[]'::jsonb)
      else '[]'::jsonb end);
end $$;

-- ---------------------------------------------------------------- Profil: Geburtstag und Benachrichtigungen
create function public.grp_my_settings() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'birthday', (select v.birthday from public.wl_profile_private v where v.id = auth.uid()),
    'show_age', coalesce((select p.show_age from public.grp_profile p where p.id = auth.uid()), false),
    'notify', coalesce((select to_jsonb(n) - 'user_id' - 'updated_at' - 'seen_at' from public.grp_notify_settings n where n.user_id = auth.uid()),
      jsonb_build_object('invites', true, 'new_events', true, 'mentions', true, 'remind_1d', true, 'remind_1h', true, 'birthdays', true, 'gift_hints', true)));
$$;

-- Geburtstag setzen (gleiches Feld wie im Wunschliste-Profil) und Alter freiwillig zeigen
create function public.grp_set_birthday(p_birthday date, p_show_age boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_birthday is not null and (p_birthday > private.grp_today() or p_birthday < date '1900-01-01') then raise exception 'invalid'; end if;
  insert into public.wl_profile_private (id, birthday) values (me, p_birthday) on conflict (id) do update set birthday = excluded.birthday;
  insert into public.grp_profile (id, show_age) values (me, coalesce(p_show_age, false))
    on conflict (id) do update set show_age = excluded.show_age, updated_at = now();
end $$;

create function public.grp_set_notify(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  insert into public.grp_notify_settings (user_id) values (me) on conflict do nothing;
  update public.grp_notify_settings set
    invites = coalesce((p->>'invites')::boolean, invites), new_events = coalesce((p->>'new_events')::boolean, new_events),
    mentions = coalesce((p->>'mentions')::boolean, mentions), remind_1d = coalesce((p->>'remind_1d')::boolean, remind_1d),
    remind_1h = coalesce((p->>'remind_1h')::boolean, remind_1h), birthdays = coalesce((p->>'birthdays')::boolean, birthdays),
    gift_hints = coalesce((p->>'gift_hints')::boolean, gift_hints), updated_at = now()
  where user_id = me;
end $$;

-- ---------------------------------------------------------------- Glocke: "Neu in deinen Gruppen"
-- Liefert { unread, items: [{ kind, at, ... }] }. kind: invite | event | mention | poll | reminder | birthday | gift.
-- Neue Events und Abstimmungen aus stummgeschalteten Gruppen fallen weg, Einladungen und Erwaehnungen nicht.
create function public.grp_feed() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.grp_notify_settings;
  today date := private.grp_today();
  items jsonb;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into s from public.grp_notify_settings where user_id = me;
  if not found then s.invites := true; s.new_events := true; s.mentions := true; s.remind_1d := true; s.remind_1h := true;
    s.birthdays := true; s.gift_hints := true; s.seen_at := '-infinity'; end if;
  select coalesce(jsonb_agg(i order by (i->>'at')::timestamptz desc), '[]'::jsonb) into items from (
    -- Einladungen
    select jsonb_build_object('kind', 'invite', 'at', m.created_at, 'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji),
      'by', private.grp_person(m.invited_by)) i
    from public.grp_members m join public.grp_groups g on g.id = m.group_id
    where s.invites and m.user_id = me and m.status = 'invited'
    union all
    -- neue Events anderer (14 Tage)
    select jsonb_build_object('kind', case when e.status = 'abstimmung' then 'poll' else 'event' end, 'at', e.created_at,
      'event', private.grp_event_json(e, me), 'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji), 'by', private.grp_person(e.created_by))
    from public.grp_events e join public.grp_groups g on g.id = e.group_id
    join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member' and not m.notify_muted
    where s.new_events and e.created_by is distinct from me and e.created_at > now() - interval '14 days'
      and (e.status = 'abstimmung' or e.starts_at > now() - interval '1 day')
      and not exists (select 1 from public.grp_event_mentions x where x.event_id = e.id and x.user_id = me)
    union all
    -- Erwaehnungen
    select jsonb_build_object('kind', 'mention', 'at', x.created_at, 'event', private.grp_event_json(e, me),
      'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji), 'by', private.grp_person(x.mentioned_by), 'answer', x.answer)
    from public.grp_event_mentions x join public.grp_events e on e.id = x.event_id join public.grp_groups g on g.id = e.group_id
    where s.mentions and x.user_id = me and private.grp_is_member(e.group_id, me) and (e.status = 'abstimmung' or e.starts_at > now() - interval '1 day')
    union all
    -- Erinnerungen: zugesagt oder vielleicht, beginnt in 24 Stunden bzw. 1 Stunde
    select jsonb_build_object('kind', 'reminder', 'at', e.starts_at - case when e.starts_at - now() <= interval '1 hour' then interval '1 hour' else interval '1 day' end,
      'soon', e.starts_at - now() <= interval '1 hour', 'event', private.grp_event_json(e, me),
      'group', jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji))
    from public.grp_events e join public.grp_groups g on g.id = e.group_id
    join public.grp_event_rsvp r on r.event_id = e.id and r.user_id = me and r.answer in ('yes','maybe')
    join public.grp_members m on m.group_id = e.group_id and m.user_id = me and m.status = 'member' and not m.notify_muted
    where e.status = 'fest' and e.starts_at > now()
      and ((s.remind_1h and e.starts_at - now() <= interval '1 hour') or (s.remind_1d and e.starts_at - now() <= interval '1 day'))
    union all
    -- Geburtstage heute und morgen
    select jsonb_build_object('kind', 'birthday', 'at', (nb - 1)::timestamp at time zone 'Europe/Berlin', 'person', private.grp_person(w.id), 'date', nb, 'days', nb - today)
    from public.wl_profiles w
    join public.wl_profile_private v on v.id = w.id and v.birthday is not null
    cross join lateral (select private.grp_next_bday(v.birthday, today) as nb) n
    where s.birthdays and w.id <> me and nb - today between 0 and 1 and private.grp_bday_visible(me, w.id, null)
    union all
    -- Geschenk-Hinweise verteilt ueber den Zeitraum: Start (21-19), Mitte (12-10), kurz vorher (4-3 Tage)
    select jsonb_build_object('kind', 'gift', 'at', (nb - case when nb - today >= 19 then 21 when nb - today >= 10 then 12 else 4 end)::timestamp at time zone 'Europe/Berlin',
      'person', private.grp_person(w.id), 'date', nb, 'days', nb - today,
      'wishlist', private.grp_has_wishlist(w.id, me))
    from public.wl_profiles w
    join public.wl_profile_private v on v.id = w.id and v.birthday is not null
    cross join lateral (select private.grp_next_bday(v.birthday, today) as nb) n
    where s.gift_hints and w.id <> me and (nb - today between 19 and 21 or nb - today between 10 and 12 or nb - today between 3 and 4)
      and private.grp_bday_visible(me, w.id, null)
  ) q;
  return jsonb_build_object('items', items,
    'unread', (select count(*) from jsonb_array_elements(items) i where (i->>'at')::timestamptz > s.seen_at and (i->>'at')::timestamptz <= now() + interval '1 minute'),
    'seen_at', s.seen_at);
end $$;

create function public.grp_feed_seen() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  insert into public.grp_notify_settings (user_id, seen_at) values (auth.uid(), now())
    on conflict (user_id) do update set seen_at = now();
end $$;

-- ---------------------------------------------------------------- Ausfuehrungsrechte
do $$
declare f text;
begin
  foreach f in array array['grp_create_group(text, text, text)', 'grp_update_group(uuid, text, text, text)', 'grp_delete_group(uuid)',
    'grp_my_groups()', 'grp_members_of(uuid)', 'grp_invite(uuid, uuid)', 'grp_cancel_invite(uuid, uuid)', 'grp_answer_invite(uuid, boolean)',
    'grp_leave(uuid)', 'grp_remove_member(uuid, uuid)', 'grp_set_role(uuid, uuid, text)', 'grp_set_muted(uuid, boolean)',
    'grp_link_create(uuid)', 'grp_link_disable(uuid)', 'grp_link_preview(text)', 'grp_link_redeem(text)',
    'grp_save_event(uuid, uuid, text, text, timestamptz, timestamptz, boolean, text, text, text, uuid[], text, uuid)',
    'grp_delete_event(uuid)', 'grp_rsvp(uuid, text)', 'grp_event_rsvps(uuid)', 'grp_availability(uuid[], timestamptz, timestamptz, uuid)',
    'grp_event_detail(uuid)', 'grp_create_poll(uuid, text, text, jsonb, text, text, text, uuid[])', 'grp_vote(uuid, text)',
    'grp_fix_poll(uuid, uuid)', 'grp_calendar(timestamptz, timestamptz, uuid)', 'grp_my_settings()', 'grp_set_birthday(date, boolean)', 'grp_invite_handle(uuid, text)',
    'grp_set_notify(jsonb)', 'grp_feed()', 'grp_feed_seen()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['grp_is_member(uuid, uuid)', 'grp_is_admin(uuid, uuid)', 'grp_event_group(uuid)', 'grp_share_group(uuid, uuid)',
    'grp_today()', 'grp_bday_in(date, integer)', 'grp_next_bday(date, date)', 'grp_end(timestamptz, timestamptz, boolean)',
    'grp_busy(uuid, timestamptz, timestamptz, uuid)', 'grp_person(uuid)', 'grp_token()', 'grp_event_json(public.grp_events, uuid)',
    'grp_blocks_limit()', 'grp_bday_visible(uuid, uuid, uuid)', 'grp_invite_user(uuid, uuid, uuid)',
    'grp_forget(uuid, uuid)', 'grp_has_wishlist(uuid, uuid)'] loop
    execute format('revoke all on function private.%s from public, anon', f);
  end loop;
end $$;
-- Policies rufen diese Helfer als angemeldeter Nutzer auf (Schema private bleibt fuer anon/authenticated sonst gesperrt)
grant execute on function private.grp_is_member(uuid, uuid), private.grp_event_group(uuid) to authenticated;
