-- Tests zu supabase/1_rb_steam_stunden.sql. Laeuft komplett in einer Transaktion und wird zurueckgerollt:
-- erst die Datei ohne ihr begin/commit einspielen, dann diese Pruefungen (siehe rb-steam-stunden-test.sh).
do $$
declare a uuid := gen_random_uuid(); m int; f boolean;
  sp text := '{"dienst":"steam","jahr":%s,"minuten":%s,"quelle":"scan","eintraege":[%s]}';
begin
  insert into auth.users (id, email) values (a, 'stunden-' || a || '@skeison.test');
  insert into public.wl_profiles (id, name, code) values (a, 'Stunden-' || left(a::text, 8), private.wl_new_code()) on conflict (id) do nothing;
  insert into public.gp_profiles (id) values (a) on conflict do nothing;
  insert into public.gp_cache (owner, kind, data) values (a, 'steam', '{"totalHours":5000,"library":[
    {"name":"Nur 2024","hours":100},{"name":"Geteilt","hours":900},{"name":"Cities: Skylines","hours":50}]}');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  -- ein Spiel nur in diesem Jahr: 100 / 0,5 = 200 Std.
  perform public.rb_speichern(format(sp, 2024, 'null', '{"art":"spiel","rang":1,"name":"Nur 2024","wert":"50 %"}')::jsonb);
  select minuten, minuten_geschaetzt into m, f from public.rb_rueckblick where user_id = a and jahr = 2024;
  assert f and abs(m - 12000) <= 60, 'exakt: ' || coalesce(m::text, 'null');

  -- geteiltes Spiel: Summe der Anteile darf die Gesamtstunden nicht ueberschreiten
  perform public.rb_speichern(format(sp, 2025, 'null', '{"art":"spiel","rang":1,"name":"Geteilt","wert":"50 %"}')::jsonb);
  perform public.rb_speichern(format(sp, 2026, 'null', '{"art":"spiel","rang":1,"name":"geteilt","wert":"25%"}')::jsonb);
  assert (select sum(minuten / 60.0 * case jahr when 2025 then 0.5 else 0.25 end) from public.rb_rueckblick where user_id = a and jahr in (2025, 2026)) <= 902, 'geteilt: Schranke';
  assert (select abs(minuten / 60 - 900) <= 5 from public.rb_rueckblick where user_id = a and jahr = 2025), 'geteilt: 2025';
  assert (select abs(minuten / 60 - 1800) <= 10 from public.rb_rueckblick where user_id = a and jahr = 2026), 'geteilt: 2026';

  -- echte Zeit hat Vorrang und wird abgezogen: 2025 = 1000 Std. -> fuer 2026 bleiben 400 -> 1600 Std.
  perform public.rb_speichern(format(sp, 2025, '60000', '{"art":"spiel","rang":1,"name":"Geteilt","wert":"50 %"}')::jsonb);
  assert (select minuten = 60000 and not minuten_geschaetzt from public.rb_rueckblick where user_id = a and jahr = 2025), 'echt bleibt';
  assert (select abs(minuten / 60 - 1600) <= 10 from public.rb_rueckblick where user_id = a and jahr = 2026), 'echt abgezogen';

  -- unveraendert gespeicherte Schaetzung bleibt Schaetzung, geaenderter Wert wird echt
  select minuten into m from public.rb_rueckblick where user_id = a and jahr = 2024;
  perform public.rb_speichern(format(sp, 2024, m, '{"art":"spiel","rang":1,"name":"Nur 2024","wert":"50 %"}')::jsonb);
  assert (select minuten_geschaetzt from public.rb_rueckblick where user_id = a and jahr = 2024), 'bleibt geschaetzt';
  perform public.rb_speichern(format(sp, 2024, '777', '{"art":"spiel","rang":1,"name":"Nur 2024","wert":"50 %"}')::jsonb);
  assert (select minuten = 777 and not minuten_geschaetzt from public.rb_rueckblick where user_id = a and jahr = 2024), 'selbst eingetragen';

  -- ohne passendes Spiel oder ohne Prozent: keine Zeit
  perform public.rb_speichern(format(sp, 2023, 'null', '{"art":"spiel","rang":1,"name":"Unbekannt","wert":"90 %"},{"art":"spiel","rang":2,"name":"Nur 2024","wert":""}')::jsonb);
  assert (select minuten is null and not minuten_geschaetzt from public.rb_rueckblick where user_id = a and jahr = 2023), 'ohne Grundlage';
  -- Satzzeichen im Namen egal
  perform public.rb_speichern(format(sp, 2022, 'null', '{"art":"spiel","rang":1,"name":"Cities Skylines","wert":"25 %"}')::jsonb);
  assert (select minuten = 12000 and minuten_geschaetzt from public.rb_rueckblick where user_id = a and jahr = 2022), 'Name';
  assert (select bool_or((x->>'minuten_geschaetzt')::boolean) from jsonb_array_elements(public.rb_view()->'rueckblicke') x), 'rb_view liefert die Markierung';
  raise notice 'rb-steam-stunden: alle Tests ok';
end $$;
