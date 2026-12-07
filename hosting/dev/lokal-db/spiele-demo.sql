-- Beispieldaten fuer Skeison Games (Statistik-Screenshots, Ausprobieren) auf der LOKALEN Supabase.
-- 30 Spieleabende von Eric ueber 2025 und 2026 mit Anna, Ben, Cara, Dora, Finn und den Gaesten Kurt und Oma Lene.
-- Immer gleich (fester Zufallsstartwert); erneutes Einspielen ersetzt die alten Beispieldaten. Entfernen: nur den delete-Teil ausfuehren.
--   Get-Content hosting\dev\lokal-db\spiele-demo.sql -Raw | docker exec -i supabase_db_skeison psql -U postgres -d postgres
\set ON_ERROR_STOP 1
delete from public.sp_meetings where id::text like 'dede0000-%';

do $$
declare
  ppl text[] := array['Eric', 'Anna', 'Ben', 'Cara', 'Dora', 'Finn', 'Kurt', 'Oma Lene'];
  -- Gewicht fuer Siege (Eric und Anna gewinnen oefter) und wie oft jemand dabei ist
  luck numeric[] := array[1.6, 1.4, 1.0, 0.8, 0.9, 0.7, 1.1, 0.6];
  come numeric[] := array[1.0, 0.85, 0.6, 0.45, 0.4, 0.35, 0.25, 0.15];
  places text[] := array['Bar', 'Bei Anna', 'Küche', 'Kneipe um die Ecke', 'Garten', ''];
  games text[] := array['Uno', 'Uno', 'Uno', 'Skat', 'Doppelkopf', 'Mau-Mau', 'Wizard', 'Phase 10', 'Schwimmen'];
  eric uuid := (select id from public.wl_profiles where name = 'Eric');
  i int; j int; k int; n int; mid uuid; pid uuid; t0 timestamptz; g uuid; best int; score numeric; s numeric;
  seats uuid[]; who int[]; gn text; pl text;
begin
  perform setseed(0.42);
  for i in 1..30 loop
    mid := ('dede0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid;
    -- etwa alle drei Wochen, Start 10.01.2025, Abends
    t0 := '2025-01-10 19:30+01'::timestamptz + ((i - 1) * 23 + floor(random() * 6)::int) * interval '1 day';
    pl := places[1 + floor(random() * array_length(places, 1))::int];
    insert into public.sp_meetings (id, created_by, place, started_at, ended_at)
      values (mid, eric, pl, t0, t0 + interval '3 hours');
    seats := '{}'; who := '{}';
    for j in 1..array_length(ppl, 1) loop
      if j = 1 or random() < come[j] or (j = 2 and cardinality(who) < 2) then
        pid := gen_random_uuid();
        insert into public.sp_meeting_players (id, meeting_id, user_id, guest_name, sort)
          values (pid, mid, case when j <= 6 then (select id from public.wl_profiles where name = ppl[j]) end,
                  case when j > 6 then ppl[j] end, cardinality(who));
        seats := seats || pid; who := who || j;
      end if;
    end loop;
    gn := games[1 + floor(random() * array_length(games, 1))::int]; g := (select id from public.sp_games where builtin and name = gn);
    n := 6 + floor(random() * 10)::int;
    for k in 1..n loop
      if random() < 0.15 then gn := games[1 + floor(random() * array_length(games, 1))::int]; g := (select id from public.sp_games where builtin and name = gn); end if;
      best := 1; score := -1;
      for j in 1..cardinality(seats) loop
        s := random() * luck[who[j]];
        if s > score then score := s; best := j; end if;
      end loop;
      insert into public.sp_rounds (meeting_id, game_id, winner, created_by, created_at)
        values (mid, g, seats[best], eric, t0 + k * interval '6 minutes');
    end loop;
  end loop;
end $$;

select count(*) as treffen, (select count(*) from public.sp_rounds where meeting_id::text like 'dede0000-%') as runden
from public.sp_meetings where id::text like 'dede0000-%';
