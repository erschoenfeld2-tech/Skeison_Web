-- Rueckweg fuer freunde_bekannte_v2.sql: Datenbank zurueck auf den Stand davor. NUR bei Bedarf, von Hand, mit Freigabe.
-- Vorher die neue Seite zuruecknehmen (Release auf Produktion zurueckrollen); die alte Seite laeuft danach wie zuvor.
-- Die alten Funktionen unten sind aus einer lokalen Supabase mit allen Dateien VOR v2 erzeugt (pg_get_functiondef,
-- hosting/dev/lokal-db/lokal-db.ps1 -RueckwegErzeugen), nicht von Hand abgeschrieben. Lokal getestet: lokal-db.ps1 -RueckwegTesten.
-- Was dabei verloren geht: offene Freundschaftsanfragen zwischen Bekannten (upgrade_requested_by) und die Freigabe der
-- Groessen fuer Bekannte (Groessen sehen danach wieder alle Verbundenen).
begin;

-- 1) Trigger und neue Funktionen entfernen (wl_trust ist durch den Trigger aktuell)
drop trigger wl_sync_trust on public.wl_friendships;
drop function private.wl_sync_trust();
drop function public.wl_request_upgrade(uuid), public.wl_answer_upgrade(uuid, boolean), public.wl_downgrade(uuid),
  public.wl_my_people(), public.wl_request(uuid, text), public.gp_known_request(uuid, text);

-- 2) Bekannte zurueck nach gp_known; offene Bekanntschaftsanfragen waren frueher nur dort
insert into public.gp_known (requester, addressee, status, created_at)
  select requester, addressee, status, created_at from public.wl_friendships where level = 'known'
  on conflict (requester, addressee) do update set status = excluded.status;
delete from public.wl_friendships where status = 'pending' and level = 'known';

-- 3) Groessen wieder fuer alle Verbundenen
drop policy "Groessen: ich, Freunde, Bekannte nur mit Freigabe" on public.wl_profile_sizes;
create policy "Groessen: ich und alle Verbundenen" on public.wl_profile_sizes for select to authenticated
  using (profile = (select auth.uid()) or private.wl_are_friends(profile, (select auth.uid())));
drop function public.wl_set_sizes_for_known(boolean), private.wl_sizes_visible(uuid, uuid);
alter table public.wl_profile_private drop column sizes_for_known;

-- 4) Alte Funktionen (Stand vor v2)
CREATE OR REPLACE FUNCTION private.gp_known_ok(a uuid, b uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.gp_known k where k.status = 'accepted'
    and ((k.requester = a and k.addressee = b) or (k.requester = b and k.addressee = a)));
$function$
;

CREATE OR REPLACE FUNCTION private.wl_can_view(p_list uuid, p_uid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.wl_lists l
    where l.id = p_list and (
      l.owner = p_uid
      or (l.visibility <> 'private' and private.wl_are_friends(l.owner, p_uid) and (
        (l.visibility = 'friends' and coalesce((select t.level from public.wl_trust t where t.owner = l.owner and t.person = p_uid), 'friend') = 'friend')
        or exists (select 1 from public.wl_list_people p where p.list_id = l.id and p.person = p_uid)
        or exists (select 1 from public.wl_list_groups g join public.wl_group_members m on m.group_id = g.group_id
                   where g.list_id = l.id and m.member = p_uid)))));
$function$
;

CREATE OR REPLACE FUNCTION private.wl_is_friend_level(p_owner uuid, p_viewer uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.wl_are_friends(p_owner, p_viewer)
    and coalesce((select t.level from public.wl_trust t where t.owner = p_owner and t.person = p_viewer), 'friend') = 'friend';
$function$
;

CREATE OR REPLACE FUNCTION public.gp_known_answer(p_user uuid, p_accept boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_accept then update public.gp_known set status = 'accepted' where requester = p_user and addressee = me;
  else delete from public.gp_known where requester = p_user and addressee = me and status = 'pending'; end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.gp_known_list()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color,
      'state', case when k.status = 'accepted' then 'known' when k.requester = auth.uid() then 'sent' else 'received' end,
      'friend', private.wl_are_friends(auth.uid(), w.id)) order by k.status, w.name), '[]'::jsonb)
  from public.gp_known k join public.wl_profiles w on w.id = case when k.requester = auth.uid() then k.addressee else k.requester end
  where auth.uid() in (k.requester, k.addressee);
$function$
;

CREATE OR REPLACE FUNCTION public.gp_known_remove(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  delete from public.gp_known where (requester = me and addressee = p_user) or (requester = p_user and addressee = me);
  if not private.wl_are_friends(me, p_user) then
    delete from public.gp_circle_members m using public.gp_circles c where m.circle = c.id
      and ((c.owner = me and m.member = p_user) or (c.owner = p_user and m.member = me));
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.gp_known_request(p_user uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_user is null or p_user = me or private.gp_tier(p_user, me) is null then raise exception 'no_access'; end if;
  if private.gp_known_ok(me, p_user) then return 'known'; end if;
  if exists (select 1 from public.gp_known where requester = p_user and addressee = me) then
    update public.gp_known set status = 'accepted' where requester = p_user and addressee = me;
    return 'known';
  end if;
  if (select count(*) from public.gp_known where requester = me and status = 'pending') >= 30 then raise exception 'too_many'; end if;
  insert into public.gp_known (requester, addressee) values (me, p_user) on conflict do nothing;
  return 'sent';
end $function$
;

CREATE OR REPLACE FUNCTION public.gp_redeem(p_token text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
  o uuid; vis text; f public.wl_friendships;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select g.id, g.visibility into o, vis from public.gp_share_links s join public.gp_profiles g on g.id = s.owner where s.token = p_token;
  if o is null or vis = 'private' then raise exception 'no_access'; end if;
  if o = me then return o; end if;
  select * into f from public.wl_friendships
    where (requester = me and addressee = o) or (requester = o and addressee = me);
  if (not found or f.status = 'pending')
     and exists (select 1 from public.wl_unfriended u where u.owner = o and u.person = me) then
    raise exception 'no_access';
  end if;
  if f.requester is null then
    insert into public.wl_friendships (requester, addressee, status) values (o, me, 'accepted');
    insert into public.wl_trust (owner, person, level) values (o, me, 'known'), (me, o, 'known')
      on conflict (owner, person) do update set level = 'known';
  elsif f.status = 'pending' then
    update public.wl_friendships set status = 'accepted' where requester = f.requester and addressee = f.addressee;
    if f.requester = me then
      insert into public.wl_trust (owner, person, level) values (o, me, 'known')
        on conflict (owner, person) do update set level = 'known';
    end if;
  end if;
  insert into public.gp_share_people (owner, person) values (o, me) on conflict do nothing;
  return o;
end $function$
;

CREATE OR REPLACE FUNCTION public.gp_view(p_owner uuid, p_as text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid(); t text; v uuid; mine boolean; preview boolean := false;
  pr public.gp_profiles; pub public.gp_public; aud jsonb; sec jsonb; rel text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  t := private.gp_tier(p_owner, me);
  if t is null then raise exception 'no_access'; end if;
  v := me;
  if t = 'me' and p_as in ('friend','known','public') then t := p_as; v := null; preview := true; end if;
  mine := t = 'me';
  select * into pr from public.gp_profiles where id = p_owner;
  select * into pub from public.gp_public where owner = p_owner;
  aud := coalesce(pr.audience, '{}'::jsonb);
  sec := jsonb_build_object(
    'val', private.gp_aud(p_owner, v, t, coalesce(aud->>'val', 'friends')),
    'steam', private.gp_aud(p_owner, v, t, coalesce(aud->>'steam', 'friends')),
    'mc', private.gp_aud(p_owner, v, t, coalesce(aud->>'mc', 'friends')),
    'stats', private.gp_aud(p_owner, v, t, coalesce(aud->>'stats', 'friends')),
    'value', private.gp_aud(p_owner, v, t, coalesce(aud->>'value', 'friends')));
  if not mine and not preview then
    select case when k.status = 'accepted' then 'known' when k.requester = me then 'sent' else 'received' end into rel
      from public.gp_known k where (k.requester = me and k.addressee = p_owner) or (k.requester = p_owner and k.addressee = me);
  end if;
  return (select jsonb_build_object(
    'mine', mine, 'tier', t, 'preview', preview, 'sections', sec, 'relation', coalesce(rel, 'none'),
    'owner', jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color),
    'profile', case when pr.id is null then null else jsonb_build_object(
        'tagline', case when t = 'public' then coalesce(pub.tagline, '') else pr.tagline end,
        'val_agent', case when (sec->>'val')::boolean then pr.val_agent end,
        'pioneer', pr.pioneer,
        'mc_server', case when (sec->>'mc')::boolean then pr.mc_server else '' end,
        'mc_active_skin', pr.mc_active_skin, 'layout', pr.layout)
      || case when mine then jsonb_build_object('id', pr.id, 'visibility', pr.visibility, 'audience', pr.audience, 'tagline_friends', pr.tagline) else '{}'::jsonb end end,
    'public', case when mine then jsonb_build_object('enabled', coalesce(pub.enabled, false), 'tagline', coalesce(pub.tagline, '')) end,
    'accounts', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', a.kind,
        'handle', case when t = 'public' and not a.public_full then private.gp_mask(a.handle) else a.handle end,
        'masked', t = 'public' and not a.public_full,
        'extra', a.extra, 'in_sidebar', a.in_sidebar, 'sort', a.sort, 'checked_at', a.checked_at)
        || case when mine then jsonb_build_object('id', a.id, 'audience', a.audience, 'public_full', a.public_full) else '{}'::jsonb end
        order by a.sort, a.created_at)
      from public.gp_accounts a where a.owner = p_owner and (mine or (a.in_sidebar and private.gp_aud(p_owner, v, t, a.audience)))), '[]'::jsonb),
    'val_items', case when (sec->>'val')::boolean then coalesce((select jsonb_agg(jsonb_build_object('kind', x.kind, 'item', x.item))
      from public.gp_val_items x where x.owner = p_owner), '[]'::jsonb) else '[]'::jsonb end,
    'steam_favs', case when (sec->>'steam')::boolean then coalesce((select jsonb_agg(jsonb_build_object('appid', f.appid, 'name', f.name) order by f.sort, f.appid)
      from public.gp_steam_favs f where f.owner = p_owner), '[]'::jsonb) else '[]'::jsonb end,
    'mc_skins', case when (sec->>'mc')::boolean then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'model', s.model, 'png', s.png) order by s.created_at)
      from public.gp_mc_skins s where s.owner = p_owner), '[]'::jsonb) else '[]'::jsonb end,
    'custom', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'platform', g.platform, 'image', g.image, 'appid', g.appid,
        'hours', g.hours, 'games', g.games, 'launcher', g.launcher, 'stats', g.stats, 'achievements', g.achievements, 'sort', g.sort) || case when mine then jsonb_build_object('audience', g.audience) else '{}'::jsonb end
        order by g.sort, g.created_at)
      from public.gp_custom_games g where g.owner = p_owner and private.gp_aud(p_owner, v, t, g.audience)), '[]'::jsonb),
    'cache', coalesce((select jsonb_object_agg(c.kind, jsonb_build_object(
        'data', case when mine then c.data - '_key' else private.gp_clean(c.data, t, (sec->>'value')::boolean,
          coalesce((select a.public_full from public.gp_accounts a where a.owner = p_owner and a.kind = c.kind), true)) end,
        'error', c.error, 'fetched_at', c.fetched_at))
      from public.gp_cache c where c.owner = p_owner and (mine or (
        case
          when c.kind = 'mcserver' then (sec->>'mc')::boolean
          when c.kind like 'ach:%' then exists (select 1 from public.gp_custom_games g where g.owner = p_owner and g.appid::text = substr(c.kind, 5)
            and private.gp_aud(p_owner, v, t, g.audience))
          else exists (select 1 from public.gp_accounts a where a.owner = p_owner and a.kind = c.kind and a.in_sidebar and private.gp_aud(p_owner, v, t, a.audience))
            and case split_part(c.kind, '-', 1) when 'valorant' then (sec->>'val')::boolean when 'steam' then (sec->>'steam')::boolean
              when 'minecraft' then (sec->>'mc')::boolean else true end
        end))), '{}'::jsonb))
    from public.wl_profiles w where w.id = p_owner);
end $function$
;

CREATE OR REPLACE FUNCTION public.wl_accept_friend(p_other uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  delete from public.wl_unfriended where owner = auth.uid() and person = p_other;
  update public.wl_friendships set status = 'accepted' where requester = p_other and addressee = auth.uid();
$function$
;

CREATE OR REPLACE FUNCTION public.wl_add_friend(p_handle text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
  h text := btrim(p_handle);
  n text; c text; other uuid; f public.wl_friendships;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if position('#' in h) = 0 then return 'invalid'; end if;
  n := btrim(regexp_replace(h, '#[^#]*$', '')); c := upper(btrim(substring(h from '#([^#]*)$')));
  select id into other from public.wl_profiles where code = c and lower(name) = lower(n);
  if other is null then return 'not_found'; end if;
  if other = me then return 'self'; end if;
  delete from public.wl_unfriended where owner = me and person = other;
  select * into f from public.wl_friendships
    where (requester = me and addressee = other) or (requester = other and addressee = me);
  if found then
    if f.status = 'accepted' then return 'already_friends'; end if;
    if f.requester = me then return 'already_requested'; end if;
    update public.wl_friendships set status = 'accepted' where requester = other and addressee = me;
    return 'accepted';
  end if;
  insert into public.wl_friendships (requester, addressee) values (me, other);
  return 'requested';
end $function$
;

CREATE OR REPLACE FUNCTION public.wl_friend_link_preview(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', p.id, 'name', p.name, 'avatar', p.avatar, 'color', p.color, 'theme', p.theme,
    'status', case
      when auth.uid() is null then null
      when auth.uid() = p.id then 'self'
      when private.wl_are_friends(p.id, auth.uid()) and private.wl_is_friend_level(p.id, auth.uid())
        and private.wl_is_friend_level(auth.uid(), p.id) then 'friends'
      when private.wl_are_friends(p.id, auth.uid()) then 'known'
      else 'none' end)
  from public.wl_friend_links k join public.wl_profiles p on p.id = k.owner
  where k.token = p_token;
$function$
;

CREATE OR REPLACE FUNCTION public.wl_friend_link_redeem(p_token text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid(); o uuid; f public.wl_friendships;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select owner into o from public.wl_friend_links where token = p_token;
  if o is null then raise exception 'no_access'; end if;
  if o = me then return o; end if;
  if exists (select 1 from public.wl_unfriended u where u.owner = o and u.person = me) then raise exception 'no_access'; end if;
  -- Ich entscheide mich bewusst fuer diese Person: eine eigene fruehere Sperre faellt weg
  delete from public.wl_unfriended where owner = me and person = o;
  select * into f from public.wl_friendships
    where (requester = me and addressee = o) or (requester = o and addressee = me);
  if not found then
    insert into public.wl_friendships (requester, addressee, status) values (o, me, 'accepted');
  elsif f.status = 'pending' then
    update public.wl_friendships set status = 'accepted' where requester = f.requester and addressee = f.addressee;
  end if;
  delete from public.wl_trust where (owner = o and person = me) or (owner = me and person = o);
  return o;
end $function$
;

CREATE OR REPLACE FUNCTION public.wl_friends_of(p_via uuid)
 RETURNS TABLE(id uuid, name text, avatar text, color text, status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_via = me or not private.wl_is_friend_level(p_via, me) then raise exception 'no_access'; end if;
  return query
  select p.id, p.name, p.avatar, p.color,
    case when f.status = 'accepted' then 'friends' when f.requester = me then 'requested' when f.requester is not null then 'incoming' else 'none' end
  from public.wl_friendships v
  join public.wl_profiles p on p.id = case when v.requester = p_via then v.addressee else v.requester end
  left join public.wl_friendships f on (f.requester = me and f.addressee = p.id) or (f.requester = p.id and f.addressee = me)
  where v.status = 'accepted' and p_via in (v.requester, v.addressee) and p.id <> me and p.discoverable
    and private.wl_is_friend_level(p_via, p.id)
    and not exists (select 1 from public.wl_unfriended u where u.owner = p.id and u.person = me)
  order by p.name;
end $function$
;

CREATE OR REPLACE FUNCTION public.wl_redeem(p_token text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := auth.uid();
  l public.wl_lists; f public.wl_friendships;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select li.* into l from public.wl_share_links s join public.wl_lists li on li.id = s.list_id where s.token = p_token;
  if not found or l.visibility = 'private' or l.archived then raise exception 'no_access'; end if;
  if l.owner = me then return l.id; end if;
  select * into f from public.wl_friendships
    where (requester = me and addressee = l.owner) or (requester = l.owner and addressee = me);
  if (not found or f.status = 'pending')
     and exists (select 1 from public.wl_unfriended u where u.owner = l.owner and u.person = me) then
    raise exception 'no_access';
  end if;
  if f.requester is null then
    insert into public.wl_friendships (requester, addressee, status) values (l.owner, me, 'accepted');
    insert into public.wl_trust (owner, person, level) values (l.owner, me, 'known'), (me, l.owner, 'known')
      on conflict (owner, person) do update set level = 'known';
  elsif f.status = 'pending' then
    update public.wl_friendships set status = 'accepted' where requester = f.requester and addressee = f.addressee;
    if f.requester = me then
      insert into public.wl_trust (owner, person, level) values (l.owner, me, 'known')
        on conflict (owner, person) do update set level = 'known';
    end if;
  end if;
  insert into public.wl_list_people (list_id, person) values (l.id, me) on conflict do nothing;
  return l.id;
end $function$
;

CREATE OR REPLACE FUNCTION public.wl_remove_friend(p_other uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid(); was_friend boolean;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  was_friend := private.wl_are_friends(me, p_other);
  delete from public.wl_friendships where (requester = me and addressee = p_other) or (requester = p_other and addressee = me);
  delete from public.wl_group_members m using public.wl_groups g where m.group_id = g.id
    and ((g.owner = me and m.member = p_other) or (g.owner = p_other and m.member = me));
  delete from public.wl_list_people p using public.wl_lists l where p.list_id = l.id
    and ((l.owner = me and p.person = p_other) or (l.owner = p_other and p.person = me));
  delete from public.wl_contacts where (owner = me and friend = p_other) or (owner = p_other and friend = me);
  delete from public.wl_trust where (owner = me and person = p_other) or (owner = p_other and person = me);
  delete from public.wl_suggestions s using public.wl_lists l where s.list_id = l.id
    and ((l.owner = me and s.author = p_other) or (l.owner = p_other and s.author = me));
  -- Offene (noch nicht gekaufte) Reservierungen beider Seiten freigeben, damit andere den Wunsch wieder reservieren koennen.
  -- Schon Gekauftes bleibt: das Geschenk gibt es ja bereits.
  delete from public.wl_reservations r using public.wl_items i, public.wl_lists l where r.item_id = i.id and i.list_id = l.id
    and not r.purchased and ((l.owner = me and r.user_id = p_other) or (l.owner = p_other and r.user_id = me));
  if was_friend then
    insert into public.wl_unfriended (owner, person) values (me, p_other) on conflict do nothing;
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.wl_request_via(p_via uuid, p_other uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid(); f public.wl_friendships;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_other = me then return 'self'; end if;
  if p_via = me or not private.wl_is_friend_level(p_via, me) or not private.wl_is_friend_level(p_via, p_other)
     or not exists (select 1 from public.wl_profiles where id = p_other and discoverable)
     or exists (select 1 from public.wl_unfriended u where u.owner = p_other and u.person = me) then
    raise exception 'no_access';
  end if;
  delete from public.wl_unfriended where owner = me and person = p_other;
  select * into f from public.wl_friendships
    where (requester = me and addressee = p_other) or (requester = p_other and addressee = me);
  if found then
    if f.status = 'accepted' then return 'already_friends'; end if;
    if f.requester = me then return 'already_requested'; end if;
    update public.wl_friendships set status = 'accepted' where requester = p_other and addressee = me;
    return 'accepted';
  end if;
  insert into public.wl_friendships (requester, addressee) values (me, p_other);
  return 'requested';
end $function$
;

CREATE OR REPLACE FUNCTION public.wl_set_level(p_other uuid, p_level text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_level not in ('known','friend') then raise exception 'bad_level'; end if;
  if not private.wl_are_friends(auth.uid(), p_other) then raise exception 'no_access'; end if;
  insert into public.wl_trust (owner, person, level) values (auth.uid(), p_other, p_level)
    on conflict (owner, person) do update set level = excluded.level;
end $function$
;

revoke all on function public.gp_known_request(uuid) from public, anon;
grant execute on function public.gp_known_request(uuid) to authenticated;

-- 5) Zum Schluss: Hilfsfunktionen und Spalten
drop function private.wl_link(uuid, uuid), private.wl_connect_known(uuid, uuid);
alter table public.wl_friendships drop constraint wl_friendships_upgrade_check, drop column upgrade_requested_by, drop column level;

commit;