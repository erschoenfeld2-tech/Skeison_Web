-- Skeison Games, Phase 2: Statistik, Gaeste mit Konto verknuepfen, Beitreten per QR-Code am Tisch.
-- Baut auf spiele.sql auf (danach einspielen). Abwaertskompatibel: nur eine neue Spalte (join_code) und neue Funktionen.
--
-- Statistik (sp_stats): gerechnet wird NUR ueber Treffen, die der Aufrufer angelegt hat oder bei denen er mitspielt
-- (wie RLS bei sp_meetings). Personen werden ueber einen Schluessel gefuehrt: die Konto-ID oder fuer Gaeste
-- 'g:' || Name in Kleinbuchstaben. Gaeste mit gleichem Namen zaehlen also ueber die eigenen Treffen hinweg zusammen,
-- werden aber nie einem Konto zugeordnet, solange niemand sie verknuepft (sp_link_guest).
-- Tage und Jahre nach deutscher Zeit (Europe/Berlin).

-- ---------------------------------------------------------------------------------------------------------- QR-Beitritt
alter table public.sp_meetings add column if not exists join_code text not null
  default encode(extensions.gen_random_bytes(6), 'hex') check (char_length(join_code) between 8 and 32);

-- Am Tisch beitreten: der QR-Code auf dem Handy des Erstellers enthaelt Treffen und Code. Wer ihn scannt (mit Konto),
-- wird Mitspieler, auch ohne mit allen verbunden zu sein (man sitzt ja am selben Tisch). Nur solange das Treffen laeuft.
create or replace function public.sp_join(p_meeting uuid, p_code text) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  pid uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.wl_profiles where id = me) then raise exception 'no_profile'; end if;
  if not exists (select 1 from public.sp_meetings where id = p_meeting and join_code = p_code and ended_at is null) then
    raise exception 'invalid_code';
  end if;
  select id into pid from public.sp_meeting_players where meeting_id = p_meeting and user_id = me;
  if pid is not null then return pid; end if;
  insert into public.sp_meeting_players (meeting_id, user_id, sort)
    values (p_meeting, me, coalesce((select max(sort) + 1 from public.sp_meeting_players where meeting_id = p_meeting), 0))
    returning id into pid;
  return pid;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Gast verknuepfen
-- Einen Gast-Platzhalter einem Konto zuordnen (sich selbst oder einer verbundenen Person). p_all: auch alle anderen
-- Gaeste mit demselben Namen in Treffen, die ich angelegt habe. Geht auch bei beendeten Treffen (nur Zuordnung,
-- Runden bleiben). Ist die Person in einem Treffen schon dabei, bleibt der Gast dort stehen. Liefert die Anzahl.
create or replace function public.sp_link_guest(p_player uuid, p_user uuid, p_all boolean default false) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  g record;
  n integer := 0;
  r record;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select p.*, m.created_by into g from public.sp_meeting_players p join public.sp_meetings m on m.id = p.meeting_id where p.id = p_player;
  if g is null or g.guest_name is null then raise exception 'not_guest'; end if;
  if not private.sp_can(g.meeting_id) then raise exception 'forbidden'; end if;
  if p_user is null or not (p_user = me or private.sp_connected(p_user, me)) then raise exception 'not_connected'; end if;
  if exists (select 1 from public.sp_meeting_players where meeting_id = g.meeting_id and user_id = p_user) then raise exception 'already_in'; end if;
  for r in
    select p.id, p.meeting_id from public.sp_meeting_players p join public.sp_meetings m on m.id = p.meeting_id
    where p.id = p_player
       or (p_all and m.created_by = me and lower(btrim(p.guest_name)) = lower(btrim(g.guest_name)))
  loop
    if not exists (select 1 from public.sp_meeting_players where meeting_id = r.meeting_id and user_id = p_user) then
      update public.sp_meeting_players set user_id = p_user, guest_name = null where id = r.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------------------------------------- Sichten fuer die Statistik
-- Sichtbare Treffen des Nutzers p_me (optional nur ein Jahr)
create or replace function private.sp_vm(p_me uuid, p_year integer)
returns table (id uuid, started_at timestamptz, ended_at timestamptz, place text, day date)
language sql stable security definer set search_path = '' as $$
  select m.id, m.started_at, m.ended_at, m.place, (m.started_at at time zone 'Europe/Berlin')::date
  from public.sp_meetings m
  where (m.created_by = p_me or exists (select 1 from public.sp_meeting_players x where x.meeting_id = m.id and x.user_id = p_me))
    and (p_year is null or extract(year from m.started_at at time zone 'Europe/Berlin') = p_year);
$$;
-- Spieler dieser Treffen mit Schluessel (Konto-ID oder g:gastname)
create or replace function private.sp_vp(p_me uuid, p_year integer)
returns table (meeting_id uuid, player_id uuid, pkey text, user_id uuid, guest_name text, name text, avatar text, avatar_url text, color text, day date)
language sql stable security definer set search_path = '' as $$
  select p.meeting_id, p.id, coalesce(p.user_id::text, 'g:' || lower(btrim(p.guest_name))), p.user_id, p.guest_name,
    coalesce(w.name, btrim(p.guest_name)), w.avatar, w.avatar_url, w.color, m.day
  from private.sp_vm(p_me, p_year) m
  join public.sp_meeting_players p on p.meeting_id = m.id
  left join public.wl_profiles w on w.id = p.user_id;
$$;
-- Runden dieser Treffen mit Schluessel des Siegers
create or replace function private.sp_vr(p_me uuid, p_year integer)
returns table (id uuid, meeting_id uuid, game_id uuid, winner_key text, created_at timestamptz, day date)
language sql stable security definer set search_path = '' as $$
  select r.id, r.meeting_id, r.game_id, coalesce(p.user_id::text, 'g:' || lower(btrim(p.guest_name))), r.created_at, m.day
  from private.sp_vm(p_me, p_year) m
  join public.sp_rounds r on r.meeting_id = m.id
  join public.sp_meeting_players p on p.id = r.winner;
$$;
-- Tagessieger je beendetem Treffen (meiste Siege; bei Gleichstand mehrere)
create or replace function private.sp_vday(p_me uuid, p_year integer)
returns table (meeting_id uuid, pkey text, wins bigint)
language sql stable security definer set search_path = '' as $$
  with w as (select r.meeting_id, r.winner_key, count(*) c from private.sp_vr(p_me, p_year) r
             join public.sp_meetings m on m.id = r.meeting_id where m.ended_at is not null group by 1, 2)
  select w.meeting_id, w.winner_key, w.c from w where w.c = (select max(c) from w w2 where w2.meeting_id = w.meeting_id);
$$;

-- ---------------------------------------------------------------------------------------------------------- Statistik
-- Alles fuer den Reiter Statistik: p_year = Jahr (Jahresrueckblick ab 1. Januar) oder null fuer alle Jahre.
create or replace function public.sp_stats(p_year integer default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mk text := auth.uid()::text;
  v_years jsonb; v_summary jsonb; v_people jsonb; v_history jsonb; v_badges jsonb;
begin
  if me is null then raise exception 'not_authenticated'; end if;

  select coalesce(jsonb_agg(y order by y desc), '[]'::jsonb) into v_years
  from (select distinct extract(year from day)::int y from private.sp_vm(me, null)) x;

  -- Ueberblick des Zeitraums
  with vm as (select * from private.sp_vm(me, p_year)), vr as (select * from private.sp_vr(me, p_year)),
  dw as (select pkey, count(*) n from private.sp_vday(me, p_year) group by 1),
  rw as (select winner_key pkey, count(*) n from vr group by 1),
  who as (select distinct on (pkey) pkey, name, avatar, avatar_url, color, guest_name from private.sp_vp(me, p_year) order by pkey, day desc),
  top as (select w.*, coalesce(dw.n, 0) day_wins, coalesce(rw.n, 0) round_wins from who w left join dw using (pkey) left join rw using (pkey)
          where coalesce(dw.n, 0) + coalesce(rw.n, 0) > 0 order by coalesce(dw.n, 0) desc, coalesce(rw.n, 0) desc, w.name limit 1),
  tg as (select g.name, g.emoji, count(*) n from vr join public.sp_games g on g.id = vr.game_id group by 1, 2 order by 3 desc, 1 limit 1),
  tp as (select place, count(*) n from vm where btrim(place) <> '' group by 1 order by 2 desc, 1 limit 1)
  select jsonb_build_object(
    'meetings', (select count(*) from vm), 'rounds', (select count(*) from vr),
    'ended', (select count(*) from vm where ended_at is not null),
    'players', (select count(distinct pkey) from private.sp_vp(me, p_year)),
    'top_game', (select to_jsonb(tg) from tg), 'top_place', (select to_jsonb(tp) from tp),
    'winner', (select jsonb_build_object('key', pkey, 'name', name, 'avatar', avatar, 'avatar_url', avatar_url, 'color', color, 'guest', guest_name is not null,
       'day_wins', day_wins, 'round_wins', round_wins) from top),
    'first', (select min(day) from vm), 'last', (select max(day) from vm))
  into v_summary;

  -- Personen (inkl. mir): Treffen zusammen, Siege, Tagessiege, Pausen, Lieblingsspiel, Serien, Direktvergleich mit mir
  with vp as (select * from private.sp_vp(me, p_year)), vr as (select * from private.sp_vr(me, p_year)),
  who as (select distinct on (pkey) pkey, user_id, guest_name, name, avatar, avatar_url, color from vp order by pkey, day desc),
  met as (select pkey, count(distinct meeting_id) n, max(day) last_day from vp group by 1),
  -- groesste Luecke zwischen zwei Treffen dieser Person (in Tagen)
  gaps as (select pkey, max(gap) longest from (select pkey, day - lag(day) over (partition by pkey order by day) gap from (select distinct pkey, day from vp) d) x group by 1),
  played as (select vp.pkey, count(vr.id) n from vp join vr on vr.meeting_id = vp.meeting_id group by 1),
  won as (select winner_key pkey, count(*) n from vr group by 1),
  dw as (select pkey, count(*) n from private.sp_vday(me, p_year) group by 1),
  fav as (select distinct on (vp.pkey) vp.pkey, g.name, g.emoji, count(*) n from vp join vr on vr.meeting_id = vp.meeting_id join public.sp_games g on g.id = vr.game_id
          group by 1, 2, 3 order by vp.pkey, count(*) desc, g.name),
  best as (select distinct on (winner_key) winner_key pkey, g.name, g.emoji, count(*) n from vr join public.sp_games g on g.id = vr.game_id
           group by 1, 2, 3 order by winner_key, count(*) desc, g.name),
  -- Serien: alle Runden in Treffen der Person, zeitlich sortiert; Inseln aufeinanderfolgender Siege
  seq as (select vp.pkey, vr.created_at, vr.winner_key = vp.pkey win,
            row_number() over (partition by vp.pkey order by vr.created_at, vr.id) rn
          from vp join vr on vr.meeting_id = vp.meeting_id),
  isl as (select pkey, rn - row_number() over (partition by pkey order by rn) grp from seq where win),
  streak as (select pkey, max(c) longest from (select pkey, grp, count(*) c from isl group by 1, 2) s group by 1),
  dry as (select s.pkey, count(*) filter (where s.created_at > coalesce(l.last_win, '-infinity')) n
          from seq s left join (select pkey, max(created_at) last_win from seq where win group by 1) l using (pkey) group by s.pkey),
  -- Direktvergleich: Runden in Treffen, in denen ich und die Person beide mitspielten
  h2h as (select o.pkey, count(*) n, count(*) filter (where vr.winner_key = mk) mine, count(*) filter (where vr.winner_key = o.pkey) theirs
          from vp o join vp i on i.meeting_id = o.meeting_id and i.pkey = mk join vr on vr.meeting_id = o.meeting_id
          where o.pkey <> mk group by 1)
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', w.pkey, 'user_id', w.user_id, 'guest', w.guest_name is not null, 'name', w.name,
      -- fuer "Konto zuordnen": ein Platz dieses Gastes, bevorzugt in einem eigenen Treffen
      'player_id', case when w.guest_name is not null then (select x.player_id from vp x join public.sp_meetings mm on mm.id = x.meeting_id
         where x.pkey = w.pkey order by (mm.created_by = me) desc, x.day desc limit 1) end, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color,
      'me', w.pkey = mk, 'meetings', met.n, 'last_day', met.last_day, 'longest_pause', gaps.longest,
      'rounds', coalesce(played.n, 0), 'wins', coalesce(won.n, 0), 'day_wins', coalesce(dw.n, 0),
      'rate', case when coalesce(played.n, 0) > 0 then round(100.0 * coalesce(won.n, 0) / played.n) end,
      'fav_game', case when fav.pkey is not null then jsonb_build_object('name', fav.name, 'emoji', fav.emoji, 'rounds', fav.n) end,
      'best_game', case when best.pkey is not null then jsonb_build_object('name', best.name, 'emoji', best.emoji, 'wins', best.n) end,
      'streak', coalesce(streak.longest, 0), 'dry', coalesce(dry.n, 0),
      'h2h', case when h2h.pkey is not null then jsonb_build_object('rounds', h2h.n, 'mine', h2h.mine, 'theirs', h2h.theirs) end)
    order by coalesce(won.n, 0) desc, coalesce(dw.n, 0) desc, w.name), '[]'::jsonb)
  into v_people
  from who w join met using (pkey) left join gaps using (pkey) left join played using (pkey) left join won using (pkey) left join dw using (pkey)
    left join fav using (pkey) left join best using (pkey) left join streak using (pkey) left join dry using (pkey) left join h2h using (pkey);

  -- Tagessieger-Historie (beendete Treffen, neueste zuerst, hoechstens 100)
  select coalesce(jsonb_agg(h order by h->>'started_at' desc), '[]'::jsonb) into v_history from (
    select jsonb_build_object('id', m.id, 'day', m.day, 'started_at', m.started_at, 'place', m.place,
      'rounds', (select count(*) from public.sp_rounds r where r.meeting_id = m.id),
      'players', (select count(*) from public.sp_meeting_players p where p.meeting_id = m.id),
      'winners', coalesce((select jsonb_agg(jsonb_build_object('key', d.pkey, 'name', p.name, 'avatar', p.avatar, 'avatar_url', p.avatar_url, 'color', p.color,
          'guest', p.guest_name is not null, 'wins', d.wins) order by p.name)
        from private.sp_vday(me, p_year) d join private.sp_vp(me, p_year) p on p.meeting_id = d.meeting_id and p.pkey = d.pkey
        where d.meeting_id = m.id), '[]'::jsonb)) h
    from private.sp_vm(me, p_year) m where m.ended_at is not null order by m.started_at desc limit 100) x;

  -- Abzeichen (immer ueber alle Jahre): Spiel-Koenig je Jahr und Spiel (mind. 5 Runden, eindeutig meiste Siege),
  -- Jahressieger (meiste Tagessiege eines Jahres), Stammgast (ab 20 Treffen), Serie (ab 5 Siegen am Stueck)
  with vr as (select *, extract(year from day)::int y from private.sp_vr(me, null)),
  gy as (select y, game_id, winner_key, count(*) c, sum(count(*)) over (partition by y, game_id) total,
           rank() over (partition by y, game_id order by count(*) desc) rk, count(*) over (partition by y, game_id, count(*)) same
         from vr group by 1, 2, 3),
  kings as (select gy.winner_key pkey, 'king' kind, g.emoji, g.name || '-König ' || gy.y label, gy.y from gy join public.sp_games g on g.id = gy.game_id
            where gy.rk = 1 and gy.total >= 5 and gy.same = 1),
  dyear as (select extract(year from m.day)::int y, d.pkey, count(*) c from private.sp_vday(me, null) d join private.sp_vm(me, null) m on m.id = d.meeting_id group by 1, 2),
  champs as (select pkey, 'year' kind, '🏆' emoji, 'Jahressieger ' || y label, y from (
               select *, rank() over (partition by y order by c desc) rk, count(*) over (partition by y, c) same from dyear) x where rk = 1 and same = 1),
  regs as (select pkey, 'regular' kind, '🍺' emoji, 'Stammgast' label, null::int y from private.sp_vp(me, null) group by pkey having count(distinct meeting_id) >= 20),
  seq as (select vp.pkey, vr.winner_key = vp.pkey win, row_number() over (partition by vp.pkey order by vr.created_at, vr.id) rn
          from private.sp_vp(me, null) vp join vr on vr.meeting_id = vp.meeting_id),
  isl as (select pkey, rn - row_number() over (partition by pkey order by rn) grp from seq where win),
  streaks as (select pkey, 'streak' kind, '🔥' emoji, 'Serie: ' || max(c) || ' Siege am Stück' label, null::int y
              from (select pkey, grp, count(*) c from isl group by 1, 2) s group by pkey having max(c) >= 5)
  select coalesce(jsonb_agg(jsonb_build_object('key', pkey, 'kind', kind, 'emoji', emoji, 'label', label, 'year', y) order by y desc nulls last, kind, label), '[]'::jsonb)
  into v_badges from (select * from kings union all select * from champs union all select * from regs union all select * from streaks) b;

  return jsonb_build_object('year', p_year, 'years', v_years, 'me', mk, 'summary', v_summary, 'people', v_people,
    'history', v_history, 'badges', v_badges);
end $$;

-- Treffen als jsonb jetzt mit join_code (fuer den QR-Code am Tisch)
create or replace function private.sp_meeting_json(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'created_by', m.created_by, 'place', m.place, 'current_game', m.current_game,
    'started_at', m.started_at, 'ended_at', m.ended_at, 'join_code', case when m.ended_at is null then m.join_code end,
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'user_id', p.user_id, 'guest_name', p.guest_name, 'sort', p.sort,
        'name', coalesce(w.name, p.guest_name), 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color) order by p.sort, p.added_at)
      from public.sp_meeting_players p left join public.wl_profiles w on w.id = p.user_id where p.meeting_id = m.id), '[]'::jsonb),
    'rounds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'game_id', r.game_id, 'winner', r.winner, 'created_at', r.created_at)
        order by r.created_at) from public.sp_rounds r where r.meeting_id = m.id), '[]'::jsonb))
  from public.sp_meetings m where m.id = p_id;
$$;

revoke execute on function public.sp_join(uuid, text), public.sp_link_guest(uuid, uuid, boolean), public.sp_stats(integer) from public, anon;
grant execute on function public.sp_join(uuid, text), public.sp_link_guest(uuid, uuid, boolean), public.sp_stats(integer) to authenticated;
revoke execute on function private.sp_vm(uuid, integer), private.sp_vp(uuid, integer), private.sp_vr(uuid, integer), private.sp_vday(uuid, integer)
  from public, anon, authenticated;
