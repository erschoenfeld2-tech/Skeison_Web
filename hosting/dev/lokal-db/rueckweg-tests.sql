-- Pruefungen nach supabase/freunde_bekannte_v2_rueckweg.sql (lokal-db.ps1 -RueckwegTesten haengt sie in derselben
-- Transaktion an und rollt am Ende zurueck). Testdaten wie in testdaten.sql, v2 war eingespielt.
create schema t;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'FEHLER: %', msg; end if;
  raise notice 'ok  %', msg;
end $$;
create function t.id(n text) returns uuid language sql security definer as $$ select id from public.wl_profiles where name = n $$;
grant usage on schema t to authenticated;

select t.ok(not exists (select 1 from information_schema.columns where table_name = 'wl_friendships' and column_name in ('level','upgrade_requested_by')), 'Spalten level/upgrade_requested_by entfernt');
select t.ok(not exists (select 1 from information_schema.columns where table_name = 'wl_profile_private' and column_name = 'sizes_for_known'), 'sizes_for_known entfernt');
select t.ok(to_regprocedure('public.wl_my_people()') is null and to_regprocedure('private.wl_link(uuid,uuid)') is null, 'neue Funktionen entfernt');
select t.ok(to_regprocedure('public.gp_known_request(uuid)') is not null, 'alte gp_known_request(uuid) wieder da');
select t.ok((select status from public.gp_known where requester = t.id('Eric') and addressee = t.id('Finn')) = 'accepted', 'Finn wieder Gaming-Bekannt');
select t.ok((select status from public.gp_known where requester = t.id('Gina') and addressee = t.id('Eric')) = 'pending', 'Ginas Bekanntschaftsanfrage wieder in gp_known');
select t.ok(not exists (select 1 from public.wl_friendships where requester = t.id('Gina') and addressee = t.id('Eric')), 'Ginas Anfrage nicht mehr in der Wunschliste');
select t.ok((select count(*) from public.wl_trust where owner = t.id('Eric') and person = t.id('Ben') and level = 'known') = 1, 'wl_trust fuer Ben (Bekannt) da');

select set_config('request.jwt.claims', json_build_object('sub', t.id('Eric'), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', t.id('Eric')::text, true);
set local role authenticated;
select public.wl_set_level(t.id('Anna'), 'known');
select t.ok(public.gp_view(t.id('Finn')) ? 'relation' and not (public.gp_view(t.id('Finn')) ? 'link'), 'gp_view wie vorher (relation, ohne link)');
select t.ok(jsonb_array_length(public.gp_known_list()) >= 1, 'alter Editor: gp_known_list');
reset role;
select t.ok((select level from public.wl_trust where owner = t.id('Eric') and person = t.id('Anna')) = 'known', 'alte Seite: wl_set_level setzt wl_trust einseitig wie frueher');
drop schema t cascade;
