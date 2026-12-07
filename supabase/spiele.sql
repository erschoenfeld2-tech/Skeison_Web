-- Skeison Games (skeison.de/games/ und Android-App "SK Games"), Phase 1: Kartenspiel-Tracker.
-- Ein Treffen (Spieleabend, Bar ...) hat Spieler (Skeison-Konten aus Freunden/Bekannten oder Gaeste ohne Konto) und
-- Runden; je Runde wird der Sieger getippt. Tagessieger, Statistik usw. werden daraus berechnet.
-- Gleiches Skeison-Konto wie Wunschliste und Gaming (public.wl_profiles). Neue Tabellen mit Praefix sp_, nichts
-- Bestehendes wird geaendert (abwaertskompatibel).
--
-- Zugriff (RLS): Ein Treffen sehen und bearbeiten nur sein Ersteller und die Spieler mit Konto (private.sp_can).
-- Spieler mit Konto darf man nur hinzufuegen, wenn man mit ihnen verbunden ist (Freund oder Bekannt, bestaetigt).
-- Nach "Treffen beenden" (ended_at) sind Spieler und Runden fest.
-- Offline: Die Seite vergibt die IDs selbst (uuid) und schickt Aenderungen aus einer Warteschlange nach. Doppelt
-- gesendete Zeilen scheitern am Primaerschluessel (409) und gelten als schon gespeichert.
-- Gelesen wird ueber sp_state() (alles auf einmal, mit Namen und Profilbildern der Mitspieler).

-- ---------------------------------------------------------------------------------------------------------- Tabellen
create table public.sp_games (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  emoji text not null default '🃏' check (char_length(emoji) between 1 and 16),
  builtin boolean not null default false,                                    -- vorab befuellter Katalog
  sort smallint not null default 100,
  created_by uuid default auth.uid() references public.wl_profiles on delete cascade,
  created_at timestamptz not null default now(),
  check (builtin = (created_by is null))
);
create index sp_games_owner on public.sp_games (created_by);

create table public.sp_meetings (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null default auth.uid() references public.wl_profiles on delete cascade,
  place text not null default '' check (char_length(place) <= 60),
  current_game uuid references public.sp_games on delete set null,           -- zuletzt gewaehltes Spiel
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index sp_meetings_owner on public.sp_meetings (created_by, started_at desc);

create table public.sp_meeting_players (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.sp_meetings on delete cascade,
  user_id uuid references public.wl_profiles on delete cascade,              -- Skeison-Konto ...
  guest_name text check (char_length(btrim(guest_name)) between 1 and 30),   -- ... oder Gast ohne Konto (Platzhalter)
  sort smallint not null default 0,
  added_at timestamptz not null default now(),
  check ((user_id is null) <> (guest_name is null)),
  unique (meeting_id, user_id)
);
create index sp_players_user on public.sp_meeting_players (user_id);

create table public.sp_rounds (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.sp_meetings on delete cascade,
  game_id uuid not null references public.sp_games on delete restrict,
  winner uuid not null references public.sp_meeting_players on delete cascade,
  created_by uuid default auth.uid() references public.wl_profiles on delete set null,
  created_at timestamptz not null default now()
);
create index sp_rounds_meeting on public.sp_rounds (meeting_id, created_at);

-- Vorab-Katalog (nur Namen als Text, keine Logos)
insert into public.sp_games (name, emoji, builtin, sort, created_by) values
  ('Uno', '🟥', true, 1, null), ('Skat', '♣️', true, 2, null), ('Doppelkopf', '♠️', true, 3, null),
  ('Mau-Mau', '♥️', true, 4, null), ('Poker', '💰', true, 5, null), ('Schwimmen', '🏊', true, 6, null),
  ('Wizard', '🧙', true, 7, null), ('Phase 10', '🔟', true, 8, null), ('Arschloch', '👑', true, 9, null);

-- ---------------------------------------------------------------------------------------------------------- Hilfen
-- Darf der angemeldete Nutzer das Treffen sehen/bearbeiten? (security definer, sonst ruft RLS sich selbst auf)
create or replace function private.sp_can(p_meeting uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sp_meetings m where m.id = p_meeting and m.created_by = (select auth.uid()))
      or exists (select 1 from public.sp_meeting_players p where p.meeting_id = p_meeting and p.user_id = (select auth.uid()));
$$;
-- Treffen laeuft noch (Spieler/Runden aenderbar)
create or replace function private.sp_open(p_meeting uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sp_meetings m where m.id = p_meeting and m.ended_at is null);
$$;
-- Bestaetigte Verbindung (Freund oder Bekannt) zwischen a und b
create or replace function private.sp_connected(a uuid, b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.wl_friendships f where f.status = 'accepted'
    and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a)));
$$;
-- Spiel sichtbar: Katalog, eigenes, von verbundenen Personen ("gilt fuer die Gruppe") oder in einem eigenen Treffen gespielt
create or replace function private.sp_game_ok(p_game uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sp_games g where g.id = p_game and (g.builtin or g.created_by = (select auth.uid())
      or private.sp_connected(g.created_by, (select auth.uid()))))
    or exists (select 1 from public.sp_rounds r where r.game_id = p_game and private.sp_can(r.meeting_id));
$$;
-- Spieler gehoert zum Treffen
create or replace function private.sp_player_in(p_player uuid, p_meeting uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sp_meeting_players p where p.id = p_player and p.meeting_id = p_meeting);
$$;

-- ---------------------------------------------------------------------------------------------------------- RLS
alter table public.sp_games enable row level security;
alter table public.sp_meetings enable row level security;
alter table public.sp_meeting_players enable row level security;
alter table public.sp_rounds enable row level security;
revoke all on public.sp_games, public.sp_meetings, public.sp_meeting_players, public.sp_rounds from anon, authenticated;
grant select, insert, update, delete on public.sp_games, public.sp_meetings, public.sp_meeting_players, public.sp_rounds to authenticated;

-- created_by direkt pruefen: bei INSERT ... RETURNING sieht der security-definer-Helfer die neue Zeile noch nicht
create policy "Spiele: Katalog, eigene, von Verbundenen" on public.sp_games for select to authenticated using (builtin or created_by = (select auth.uid()) or private.sp_game_ok(id));
create policy "Spiele: eigene anlegen" on public.sp_games for insert to authenticated with check (created_by = (select auth.uid()) and not builtin);
create policy "Spiele: eigene aendern" on public.sp_games for update to authenticated using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()) and not builtin);
create policy "Spiele: eigene loeschen" on public.sp_games for delete to authenticated using (created_by = (select auth.uid()));

-- created_by direkt pruefen: beim Anlegen mit RETURNING (PostgREST return=representation) sieht sp_can die neue Zeile noch nicht
create policy "Treffen: Ersteller und Spieler" on public.sp_meetings for select to authenticated using (created_by = (select auth.uid()) or private.sp_can(id));
create policy "Treffen: selbst anlegen" on public.sp_meetings for insert to authenticated with check (created_by = (select auth.uid()));
create policy "Treffen: Ersteller und Spieler aendern" on public.sp_meetings for update to authenticated using (private.sp_can(id))
  with check (private.sp_can(id));
create policy "Treffen: nur Ersteller loescht" on public.sp_meetings for delete to authenticated using (created_by = (select auth.uid()));

create policy "Spieler: sichtbar im Treffen" on public.sp_meeting_players for select to authenticated using (private.sp_can(meeting_id));
create policy "Spieler: hinzufuegen (Gast, ich, Verbundene)" on public.sp_meeting_players for insert to authenticated
  with check (private.sp_can(meeting_id) and private.sp_open(meeting_id)
    and (user_id is null or user_id = (select auth.uid()) or private.sp_connected(user_id, (select auth.uid()))));
create policy "Spieler: aendern solange offen" on public.sp_meeting_players for update to authenticated
  using (private.sp_can(meeting_id) and private.sp_open(meeting_id))
  with check (private.sp_can(meeting_id) and private.sp_open(meeting_id)
    and (user_id is null or user_id = (select auth.uid()) or private.sp_connected(user_id, (select auth.uid()))));
create policy "Spieler: entfernen solange offen" on public.sp_meeting_players for delete to authenticated
  using (private.sp_can(meeting_id) and private.sp_open(meeting_id));

create policy "Runden: sichtbar im Treffen" on public.sp_rounds for select to authenticated using (private.sp_can(meeting_id));
create policy "Runden: tippen solange offen" on public.sp_rounds for insert to authenticated
  with check (private.sp_can(meeting_id) and private.sp_open(meeting_id) and private.sp_player_in(winner, meeting_id)
    and private.sp_game_ok(game_id) and created_by = (select auth.uid()));
create policy "Runden: rueckgaengig solange offen" on public.sp_rounds for delete to authenticated
  using (private.sp_can(meeting_id) and private.sp_open(meeting_id));

-- ---------------------------------------------------------------------------------------------------------- Lesen
-- Ein Treffen als jsonb: Spieler (mit Name, Emoji, Bild, Farbe aus wl_profiles bzw. Gastname) und Runden
create or replace function private.sp_meeting_json(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'created_by', m.created_by, 'place', m.place, 'current_game', m.current_game,
    'started_at', m.started_at, 'ended_at', m.ended_at,
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'user_id', p.user_id, 'guest_name', p.guest_name, 'sort', p.sort,
        'name', coalesce(w.name, p.guest_name), 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color) order by p.sort, p.added_at)
      from public.sp_meeting_players p left join public.wl_profiles w on w.id = p.user_id where p.meeting_id = m.id), '[]'::jsonb),
    'rounds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'game_id', r.game_id, 'winner', r.winner, 'created_at', r.created_at)
        order by r.created_at) from public.sp_rounds r where r.meeting_id = m.id), '[]'::jsonb))
  from public.sp_meetings m where m.id = p_id;
$$;

-- Alles fuer die Seite: eigenes Profil, sichtbare Spiele, laufende Treffen, die letzten 10 beendeten
create or replace function public.sp_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.wl_profiles where id = me) then raise exception 'no_profile'; end if;
  return jsonb_build_object(
    'me', (select jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color)
      from public.wl_profiles w where w.id = me),
    'games', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji, 'builtin', g.builtin,
        'mine', g.created_by = me) order by g.builtin desc, g.sort, lower(g.name))
      from public.sp_games g where private.sp_game_ok(g.id)), '[]'::jsonb),
    'open', coalesce((select jsonb_agg(private.sp_meeting_json(x.id) order by x.started_at desc) from (
        select m.id, m.started_at from public.sp_meetings m where m.ended_at is null and private.sp_can(m.id)
        order by m.started_at desc limit 5) x), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(private.sp_meeting_json(x.id) order by x.ended_at desc) from (
        select m.id, m.ended_at from public.sp_meetings m where m.ended_at is not null and private.sp_can(m.id)
        order by m.ended_at desc limit 10) x), '[]'::jsonb),
    'now', now());
end $$;

revoke execute on function public.sp_state() from public, anon;
grant execute on function public.sp_state() to authenticated;
revoke execute on function private.sp_can(uuid), private.sp_open(uuid), private.sp_connected(uuid, uuid), private.sp_game_ok(uuid),
  private.sp_player_in(uuid, uuid), private.sp_meeting_json(uuid) from public, anon;
grant execute on function private.sp_can(uuid), private.sp_open(uuid), private.sp_connected(uuid, uuid), private.sp_game_ok(uuid),
  private.sp_player_in(uuid, uuid) to authenticated;
