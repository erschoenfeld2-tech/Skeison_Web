-- Skeison Games, Phase 4: Treffen mit dem Gruppen-Kalender verbinden und Kacheln fuer das Hub-Profil.
-- Reihenfolge: nach gruppen_kalender.sql, spiele.sql, spiele_statistik.sql und spiele_sammlung.sql. Abwaertskompatibel
-- (nur neue Spalten und Funktionen; sp_meeting_json liefert zwei Felder mehr).
--
-- 1) sp_meetings.grp_group: Gruppe, in deren Kalender das Ergebnis beim Beenden eingetragen wird.
--    sp_meetings.grp_event: Event (Art "zocken"), aus dem das Treffen mit "Treffen starten" kam.
--    Nur Mitglieder der Gruppe duerfen sie setzen; das Event muss zur Gruppe gehoeren.
-- 2) sp_profile_cards(p_user): Kacheln "Kartenabende" und "Vitrine" fuer das Profil-Fenster im Hub der App.
--    Nichts davon ist oeffentlich: nur fuer angemeldete Personen, die mit der Person verbunden sind (Freund/Bekannt)
--    oder mit ihr an einem Treffen sassen; die Vitrine nur nach deren Sichtbarkeit (sc_showcases).

alter table public.sp_meetings add column if not exists grp_group uuid references public.grp_groups on delete set null;
alter table public.sp_meetings add column if not exists grp_event uuid references public.grp_events on delete set null;

create or replace function private.sp_grp_check() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.grp_event is not null then
    if new.grp_group is null then new.grp_group := private.grp_event_group(new.grp_event); end if;
    if private.grp_event_group(new.grp_event) is distinct from new.grp_group then raise exception 'invalid_group'; end if;
  end if;
  if new.grp_group is not null and (tg_op = 'INSERT' or new.grp_group is distinct from old.grp_group or new.grp_event is distinct from old.grp_event)
     and not private.grp_is_member(new.grp_group, auth.uid()) then
    raise exception 'no_access';
  end if;
  return new;
end $$;
drop trigger if exists sp_grp_check on public.sp_meetings;
create trigger sp_grp_check before insert or update of grp_group, grp_event on public.sp_meetings
  for each row execute function private.sp_grp_check();

-- Treffen als jsonb, jetzt mit grp_group und grp_event
create or replace function private.sp_meeting_json(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'created_by', m.created_by, 'place', m.place, 'current_game', m.current_game,
    'started_at', m.started_at, 'ended_at', m.ended_at, 'join_code', case when m.ended_at is null then m.join_code end,
    'grp_group', m.grp_group, 'grp_event', m.grp_event,
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'user_id', p.user_id, 'guest_name', p.guest_name, 'sort', p.sort,
        'name', coalesce(w.name, p.guest_name), 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color) order by p.sort, p.added_at)
      from public.sp_meeting_players p left join public.wl_profiles w on w.id = p.user_id where p.meeting_id = m.id), '[]'::jsonb),
    'rounds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'game_id', r.game_id, 'winner', r.winner, 'created_at', r.created_at)
        order by r.created_at) from public.sp_rounds r where r.meeting_id = m.id), '[]'::jsonb))
  from public.sp_meetings m where m.id = p_id;
$$;
revoke execute on function private.sp_meeting_json(uuid) from public, anon;

-- --------------------------------------------------------------------------------------------- Hub: Profil-Kacheln
-- Kartenabende (dieses Jahr): Treffen, Tagessiege, Lieblingsspiel (meiste Runden), Abzeichen (meiste Rundensiege in einem Spiel,
-- mindestens 3). Nur fuer Verbundene (Freund/Bekannt) oder wer mit der Person an einem Treffen sass, und gezaehlt werden nur
-- Treffen, die der Betrachter ohnehin sehen darf (private.sp_can, wie RLS): nichts ueber fremde Runden.
-- Vitrine: bis zu 3 Lieblingskarten, nur aus Vitrinen, die der Betrachter sehen darf (private.sc_visible, wie RLS).
create or replace function public.sp_profile_cards(p_user uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  y int := extract(year from now() at time zone 'Europe/Berlin')::int;
  v_games jsonb := null; v_vitrine jsonb;
  v_meet int; v_days int; v_fav jsonb; v_badges jsonb; v_ids uuid[];
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_user = me or private.sp_connected(me, p_user) or exists (select 1 from public.sp_meeting_players a
       join public.sp_meeting_players b on b.meeting_id = a.meeting_id where a.user_id = me and b.user_id = p_user) then
    v_ids := array(select m.id from public.sp_meetings m
      where m.ended_at is not null and extract(year from m.started_at at time zone 'Europe/Berlin')::int = y and private.sp_can(m.id)
        and exists (select 1 from public.sp_meeting_players p where p.meeting_id = m.id and p.user_id = p_user));
    v_meet := coalesce(array_length(v_ids, 1), 0);
    -- Tagessieg: meiste Rundensiege im Treffen (Gleichstand zaehlt fuer alle)
    with w as (select r.meeting_id, r.winner, count(*) n from public.sp_rounds r where r.meeting_id = any (v_ids) group by 1, 2),
         t as (select meeting_id, max(n) n from w group by 1)
    select count(*)::int into v_days from t join w on w.meeting_id = t.meeting_id and w.n = t.n
      join public.sp_meeting_players p on p.id = w.winner and p.user_id = p_user;
    select jsonb_build_object('name', g.name, 'emoji', g.emoji, 'rounds', count(*)) into v_fav
      from public.sp_rounds r join public.sp_games g on g.id = r.game_id
      where r.meeting_id = any (v_ids)
      group by g.id, g.name, g.emoji order by count(*) desc, g.name limit 1;
    with gw as (
      select r.game_id, p.user_id, count(*) n from public.sp_rounds r
      join public.sp_meeting_players p on p.id = r.winner and p.user_id is not null
      where r.meeting_id = any (v_ids) group by 1, 2)
    select coalesce(jsonb_agg(jsonb_build_object('game', g.name, 'emoji', g.emoji, 'wins', gw.n) order by gw.n desc, g.name), '[]'::jsonb) into v_badges
      from gw join public.sp_games g on g.id = gw.game_id
      where gw.user_id = p_user and gw.n >= 3 and gw.n = (select max(x.n) from gw x where x.game_id = gw.game_id);
    if v_meet > 0 then
      v_games := jsonb_build_object('year', y, 'meetings', v_meet, 'day_wins', v_days, 'favorite', v_fav, 'badges', v_badges);
    end if;
  end if;

  select coalesce(jsonb_agg(c.j order by c.ord), '[]'::jsonb) into v_vitrine from (
    select jsonb_build_object('id', k.id, 'category', k.category, 'source', k.source, 'name', k.name, 'set_name', k.set_name, 'number', k.number,
      'variant', k.variant, 'image_url', k.image_url, 'photo_path', case when p_user = me then k.photo_path end, 'scanned', k.scanned) j,
      row_number() over (order by k.updated_at desc) ord
    from public.sc_cards k
    where k.owner = p_user and k.favorite and private.sc_visible(p_user, k.category)
    order by k.updated_at desc limit 3) c;

  return jsonb_build_object('games', v_games, 'vitrine', v_vitrine);
end $$;
revoke execute on function public.sp_profile_cards(uuid) from public, anon;
grant execute on function public.sp_profile_cards(uuid) to authenticated;
