-- Freunde und Bekannte v2: EIN System fuer Wunschliste und Gaming, Stufe "Freund" nur beidseitig.
-- ENTWURF, NOCH NICHT ANGEWENDET. Erst auf einer lokalen Supabase (Testdaten) pruefen, dann mit Freigabe live.
-- Setzt alle bisherigen Dateien voraus (README: Wunschliste-Ergaenzungen, danach gaming*.sql).
--
-- Bisher: wl_friendships (Verbindung) + wl_trust (Stufe je Richtung, known/friend) + gp_known (eigene Gaming-Bekannte).
-- Neu:    wl_friendships traegt die Stufe selbst (level known|friend, fuer beide gleich) und eine offene
--         Freundschaftsanfrage zwischen Bekannten (upgrade_requested_by).
--   pending  + friend  Freundschaftsanfrage          pending  + known  Bekanntschaftsanfrage (frueher gp_known)
--   accepted + friend  Freunde (beide wollten es)    accepted + known  Bekannte (z. B. ueber einen Freigabe-Link)
-- Bekannt werden: Freigabe-Link einer Liste oder eines Gaming-Profils, Anfrage auf einem Gaming-Profil, Zurueckstufen.
-- Freund werden: Code, Einladungslink, Freunde von Freunden oder Freundschaftsanfrage an einen Bekannten; immer mit
-- Zustimmung beider Seiten. Zurueckstufen (wl_downgrade) darf jede Seite allein, es gilt fuer beide.
--
-- Groessen sehen ab jetzt nur Freunde; Bekannte nur, wenn man es im Profil freigibt (Abschnitt unten).
-- Abwaertskompatibel (die Live-Seite laeuft bis zum Merge mit dem alten Code weiter):
-- - wl_trust bleibt und wird per Trigger aus level gespiegelt (alte Seite liest daraus "Bekannt").
-- - wl_set_level: 'known' stuft beide zurueck, 'friend' stellt eine Freundschaftsanfrage.
-- - gp_known_request/answer/remove/list arbeiten auf wl_friendships; gp_known bleibt nur fuer den Rueckweg liegen.
-- - gp_view liefert relation wie bisher und zusaetzlich link (Zustand der Verbindung).
-- Reihenfolge live: zuerst diese Datei, danach den neuen Seitenstand ausliefern.

-- ---------------------------------------------------------------- Spalten
alter table public.wl_friendships add column level text not null default 'friend' check (level in ('known','friend'));
alter table public.wl_friendships add column upgrade_requested_by uuid references public.wl_profiles on delete cascade;
alter table public.wl_friendships add constraint wl_friendships_upgrade_check check (upgrade_requested_by is null
  or (status = 'accepted' and level = 'known' and upgrade_requested_by in (requester, addressee)));

-- ---------------------------------------------------------------- Bestand uebernehmen
-- 1) Bestaetigte Verbindungen: hat eine Seite die andere als Bekannt gefuehrt, sind beide Bekannte.
update public.wl_friendships f set level = 'known'
  where f.status = 'accepted' and exists (select 1 from public.wl_trust t where t.level = 'known'
    and ((t.owner = f.requester and t.person = f.addressee) or (t.owner = f.addressee and t.person = f.requester)));

-- 2) Gaming-Bekannte ohne Verbindung in der Wunschliste: Verbindung mit Stufe known (offen oder bestaetigt wie in gp_known)
insert into public.wl_friendships (requester, addressee, status, level, created_at)
  select k.requester, k.addressee, k.status, 'known', k.created_at from public.gp_known k
  where not exists (select 1 from public.wl_friendships f
    where (f.requester = k.requester and f.addressee = k.addressee) or (f.requester = k.addressee and f.addressee = k.requester))
  on conflict do nothing;

-- 3) Offene Freundschaftsanfrage, aber schon Gaming-Bekannte: bestaetigt als known, die Anfrage bleibt als Hochstufung offen
update public.wl_friendships f set status = 'accepted', level = 'known', upgrade_requested_by = f.requester
  where f.status = 'pending' and exists (select 1 from public.gp_known k where k.status = 'accepted'
    and ((k.requester = f.requester and k.addressee = f.addressee) or (k.requester = f.addressee and k.addressee = f.requester)));

-- ---------------------------------------------------------------- wl_trust aus level spiegeln (alte Seite)
create function private.wl_sync_trust() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'accepted' and new.level = 'known' then
    insert into public.wl_trust (owner, person, level) values (new.requester, new.addressee, 'known'), (new.addressee, new.requester, 'known')
      on conflict (owner, person) do update set level = 'known';
  else
    delete from public.wl_trust where (owner = new.requester and person = new.addressee) or (owner = new.addressee and person = new.requester);
  end if;
  return new;
end $$;
create trigger wl_sync_trust after insert or update of status, level on public.wl_friendships
  for each row execute function private.wl_sync_trust();
-- einmal fuer den Bestand
delete from public.wl_trust;
insert into public.wl_trust (owner, person, level)
  select requester, addressee, 'known' from public.wl_friendships where status = 'accepted' and level = 'known'
  union all
  select addressee, requester, 'known' from public.wl_friendships where status = 'accepted' and level = 'known'
  on conflict do nothing;

-- ---------------------------------------------------------------- Stufen-Helfer
-- wl_are_friends bleibt "bestaetigt verbunden" (Freund oder Bekannt), wie bisher in allen Policies.
create or replace function private.wl_is_friend_level(p_owner uuid, p_viewer uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.wl_friendships f where f.status = 'accepted' and f.level = 'friend'
    and ((f.requester = p_owner and f.addressee = p_viewer) or (f.requester = p_viewer and f.addressee = p_owner)));
$$;

-- Zustand der Verbindung aus Sicht von a: { status none|pending|accepted, level, out (a hat angefragt), upgrade sent|received }
create function private.wl_link(a uuid, b uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('status', f.status, 'level', f.level, 'out', f.requester = a,
      'upgrade', case when f.upgrade_requested_by = a then 'sent' when f.upgrade_requested_by = b then 'received' end)
    from public.wl_friendships f where (f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a)),
    jsonb_build_object('status', 'none'));
$$;

create or replace function private.wl_can_view(p_list uuid, p_uid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.wl_lists l
    where l.id = p_list and (
      l.owner = p_uid
      or (l.visibility <> 'private' and private.wl_are_friends(l.owner, p_uid) and (
        (l.visibility = 'friends' and private.wl_is_friend_level(l.owner, p_uid))
        or exists (select 1 from public.wl_list_people p where p.list_id = l.id and p.person = p_uid)
        or exists (select 1 from public.wl_list_groups g join public.wl_group_members m on m.group_id = g.group_id
                   where g.list_id = l.id and m.member = p_uid)))));
$$;

-- Gaming: Bekannte sind jetzt die Bekannten der Wunschliste (gp_tier bleibt unveraendert und nutzt das hier)
create or replace function private.gp_known_ok(a uuid, b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.wl_are_friends(a, b);
$$;

-- Ueber einen Freigabe-Link (Liste oder Gaming-Profil) verbinden: neu = Bekannte. Eine offene Anfrage wird bestaetigt:
-- vom Besitzer mit seiner Stufe; vom Gast als Bekannte, eine Freundschaftsanfrage des Gastes bleibt als Hochstufung offen.
create function private.wl_connect_known(p_owner uuid, p_guest uuid) returns void language plpgsql security definer set search_path = '' as $$
declare f public.wl_friendships;
begin
  select * into f from public.wl_friendships
    where (requester = p_guest and addressee = p_owner) or (requester = p_owner and addressee = p_guest);
  if not found then
    insert into public.wl_friendships (requester, addressee, status, level) values (p_owner, p_guest, 'accepted', 'known');
  elsif f.status = 'pending' and f.requester = p_owner then
    update public.wl_friendships set status = 'accepted' where requester = f.requester and addressee = f.addressee;
  elsif f.status = 'pending' then
    update public.wl_friendships set status = 'accepted', level = 'known',
      upgrade_requested_by = case when f.level = 'friend' then p_guest end
      where requester = f.requester and addressee = f.addressee;
  end if;
end $$;

-- ---------------------------------------------------------------- Freundschaft unter Bekannten
-- Ich moechte mit einem Bekannten befreundet sein. Hat er es schon angefragt, seid ihr sofort Freunde.
-- Ergebnis: requested | already_requested | friends | already_friends
create function public.wl_request_upgrade(p_other uuid) returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); f public.wl_friendships;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into f from public.wl_friendships
    where status = 'accepted' and ((requester = me and addressee = p_other) or (requester = p_other and addressee = me));
  if not found then raise exception 'no_access'; end if;
  if f.level = 'friend' then return 'already_friends'; end if;
  if f.upgrade_requested_by = me then return 'already_requested'; end if;
  if f.upgrade_requested_by = p_other then
    update public.wl_friendships set level = 'friend', upgrade_requested_by = null where requester = f.requester and addressee = f.addressee;
    return 'friends';
  end if;
  update public.wl_friendships set upgrade_requested_by = me where requester = f.requester and addressee = f.addressee;
  return 'requested';
end $$;

-- Freundschaftsanfrage eines Bekannten annehmen oder ablehnen (abgelehnt: ihr bleibt Bekannte)
create function public.wl_answer_upgrade(p_other uuid, p_accept boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  update public.wl_friendships set level = case when p_accept then 'friend' else level end, upgrade_requested_by = null
    where status = 'accepted' and upgrade_requested_by = p_other and ((requester = me and addressee = p_other) or (requester = p_other and addressee = me));
  if not found then raise exception 'no_access'; end if;
end $$;

-- Freund auf Bekannte zurueckstufen (gilt fuer beide); auch eine eigene offene Freundschaftsanfrage zurueckziehen
create function public.wl_downgrade(p_other uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  update public.wl_friendships set level = 'known', upgrade_requested_by = null
    where status = 'accepted' and ((requester = me and addressee = p_other) or (requester = p_other and addressee = me));
  if not found then raise exception 'no_access'; end if;
end $$;

-- Alle meine Verbindungen und Anfragen (fuer den Baustein "Personen", shared/meine-leute.js)
create function public.wl_my_people() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color,
      'theme', w.theme, 'status', f.status, 'level', f.level, 'out', f.requester = auth.uid(),
      'upgrade', case when f.upgrade_requested_by = auth.uid() then 'sent' when f.upgrade_requested_by = w.id then 'received' end,
      'gaming', exists (select 1 from public.gp_profiles g where g.id = w.id), 'since', f.created_at)
    order by f.status desc, f.level desc, w.name), '[]'::jsonb)
  from public.wl_friendships f
  join public.wl_profiles w on w.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee);
$$;

-- ---------------------------------------------------------------- Bestehende Funktionen auf die Stufe umstellen
-- Freund per Name#CODE; bei Bekannten wird daraus eine Freundschaftsanfrage
create or replace function public.wl_add_friend(p_handle text) returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  h text := btrim(p_handle);
  n text; c text; other uuid; f public.wl_friendships; r text;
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
  if not found then
    insert into public.wl_friendships (requester, addressee, level) values (me, other, 'friend');
    return 'requested';
  end if;
  if f.status = 'accepted' then
    if f.level = 'friend' then return 'already_friends'; end if;
    r := public.wl_request_upgrade(other);
    return case r when 'friends' then 'accepted' when 'already_requested' then 'already_requested' else 'upgrade_requested' end;
  end if;
  if f.requester = me then
    if f.level = 'known' then update public.wl_friendships set level = 'friend' where requester = me and addressee = other; return 'requested'; end if;
    return 'already_requested';
  end if;
  -- Gegenanfrage: annehmen. War es nur eine Bekanntschaftsanfrage, bleibt meine Freundschaftsanfrage offen.
  if f.level = 'friend' then
    update public.wl_friendships set status = 'accepted' where requester = other and addressee = me;
    return 'accepted';
  end if;
  update public.wl_friendships set status = 'accepted', upgrade_requested_by = me where requester = other and addressee = me;
  return 'upgrade_requested';
end $$;

-- Offene Anfrage annehmen (mit der angefragten Stufe) oder die Freundschaftsanfrage eines Bekannten
create or replace function public.wl_accept_friend(p_other uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  delete from public.wl_unfriended where owner = me and person = p_other;
  update public.wl_friendships set status = 'accepted' where requester = p_other and addressee = me and status = 'pending';
  if not found then
    update public.wl_friendships set level = 'friend', upgrade_requested_by = null
      where status = 'accepted' and upgrade_requested_by = p_other and ((requester = me and addressee = p_other) or (requester = p_other and addressee = me));
  end if;
end $$;

-- Alte Seite: Stufe umschalten. known stuft beide zurueck, friend fragt an (niemand wird einseitig Freund).
create or replace function public.wl_set_level(p_other uuid, p_level text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_level not in ('known','friend') then raise exception 'bad_level'; end if;
  if p_level = 'known' then perform public.wl_downgrade(p_other); else perform public.wl_request_upgrade(p_other); end if;
end $$;

-- Verbindung beenden: wie bisher, zusaetzlich Gaming-Freigaben, Kreise und alte Gaming-Bekanntschaft beider Seiten
create or replace function public.wl_remove_friend(p_other uuid) returns void language plpgsql security definer set search_path = '' as $$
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
  delete from public.wl_reservations r using public.wl_items i, public.wl_lists l where r.item_id = i.id and i.list_id = l.id
    and not r.purchased and ((l.owner = me and r.user_id = p_other) or (l.owner = p_other and r.user_id = me));
  delete from public.gp_share_people where (owner = me and person = p_other) or (owner = p_other and person = me);
  delete from public.gp_circle_members m using public.gp_circles c where m.circle = c.id
    and ((c.owner = me and m.member = p_other) or (c.owner = p_other and m.member = me));
  delete from public.gp_known where (requester = me and addressee = p_other) or (requester = p_other and addressee = me);
  if was_friend then
    insert into public.wl_unfriended (owner, person) values (me, p_other) on conflict do nothing;
  end if;
end $$;

-- Listen-Link einloesen: Bekannte (siehe wl_connect_known), Gesperrte kommen nicht hinein
create or replace function public.wl_redeem(p_token text) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); l public.wl_lists;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select li.* into l from public.wl_share_links s join public.wl_lists li on li.id = s.list_id where s.token = p_token;
  if not found or l.visibility = 'private' or l.archived then raise exception 'no_access'; end if;
  if l.owner = me then return l.id; end if;
  if not private.wl_are_friends(l.owner, me) and exists (select 1 from public.wl_unfriended u where u.owner = l.owner and u.person = me) then
    raise exception 'no_access';
  end if;
  perform private.wl_connect_known(l.owner, me);
  insert into public.wl_list_people (list_id, person) values (l.id, me) on conflict do nothing;
  return l.id;
end $$;

-- Gaming-Profil-Link einloesen: genauso
create or replace function public.gp_redeem(p_token text) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); o uuid; vis text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select g.id, g.visibility into o, vis from public.gp_share_links s join public.gp_profiles g on g.id = s.owner where s.token = p_token;
  if o is null or vis = 'private' then raise exception 'no_access'; end if;
  if o = me then return o; end if;
  if not private.wl_are_friends(o, me) and exists (select 1 from public.wl_unfriended u where u.owner = o and u.person = me) then
    raise exception 'no_access';
  end if;
  perform private.wl_connect_known(o, me);
  insert into public.gp_share_people (owner, person) values (o, me) on conflict do nothing;
  return o;
end $$;

-- Einladungslink: Wer ihn teilt, laedt zur Freundschaft ein. Neue oder offene Verbindung = Freunde.
-- Bekannte werden NICHT mehr automatisch Freunde: daraus wird eine Freundschaftsanfrage (Besitzer hat zurueckgestuft?).
create or replace function public.wl_friend_link_redeem(p_token text) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); o uuid; f public.wl_friendships;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select owner into o from public.wl_friend_links where token = p_token;
  if o is null then raise exception 'no_access'; end if;
  if o = me then return o; end if;
  if exists (select 1 from public.wl_unfriended u where u.owner = o and u.person = me) then raise exception 'no_access'; end if;
  delete from public.wl_unfriended where owner = me and person = o;
  select * into f from public.wl_friendships
    where (requester = me and addressee = o) or (requester = o and addressee = me);
  if not found then
    insert into public.wl_friendships (requester, addressee, status, level) values (o, me, 'accepted', 'friend');
  elsif f.status = 'pending' then
    update public.wl_friendships set status = 'accepted', level = 'friend' where requester = f.requester and addressee = f.addressee;
  elsif f.level = 'known' then
    perform public.wl_request_upgrade(o);
  end if;
  return o;
end $$;

-- Vorschau des Einladungslinks: Stufe aus level, dazu eine offene Hochstufung
create or replace function public.wl_friend_link_preview(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'avatar', p.avatar, 'color', p.color, 'theme', p.theme,
    'status', case
      when auth.uid() is null then null
      when auth.uid() = p.id then 'self'
      when private.wl_is_friend_level(p.id, auth.uid()) then 'friends'
      when private.wl_are_friends(p.id, auth.uid()) then 'known'
      else 'none' end,
    'upgrade', case when auth.uid() is not null and auth.uid() <> p.id then private.wl_link(auth.uid(), p.id)->>'upgrade' end)
  from public.wl_friend_links k join public.wl_profiles p on p.id = k.owner
  where k.token = p_token;
$$;

-- Freunde von Freunden: Status kennt jetzt auch known; bei Bekannten wird die Anfrage eine Hochstufung
create or replace function public.wl_friends_of(p_via uuid)
returns table (id uuid, name text, avatar text, color text, status text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_via = me or not private.wl_is_friend_level(p_via, me) then raise exception 'no_access'; end if;
  return query
  select p.id, p.name, p.avatar, p.color,
    case when f.status = 'accepted' and f.level = 'friend' then 'friends'
         when f.status = 'accepted' and f.upgrade_requested_by = me then 'requested'
         when f.status = 'accepted' and f.upgrade_requested_by is not null then 'incoming'
         when f.status = 'accepted' then 'known'
         when f.requester = me then 'requested' when f.requester is not null then 'incoming' else 'none' end
  from public.wl_friendships v
  join public.wl_profiles p on p.id = case when v.requester = p_via then v.addressee else v.requester end
  left join public.wl_friendships f on (f.requester = me and f.addressee = p.id) or (f.requester = p.id and f.addressee = me)
  where v.status = 'accepted' and p_via in (v.requester, v.addressee) and p.id <> me and p.discoverable
    and private.wl_is_friend_level(p_via, p.id)
    and not exists (select 1 from public.wl_unfriended u where u.owner = p.id and u.person = me)
  order by p.name;
end $$;

create or replace function public.wl_request_via(p_via uuid, p_other uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); f public.wl_friendships; r text;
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
    if f.status = 'accepted' then
      if f.level = 'friend' then return 'already_friends'; end if;
      r := public.wl_request_upgrade(p_other);
      return case r when 'friends' then 'accepted' when 'already_requested' then 'already_requested' else 'upgrade_requested' end;
    end if;
    if f.requester = me then
      if f.level = 'known' then update public.wl_friendships set level = 'friend' where requester = me and addressee = p_other; return 'requested'; end if;
      return 'already_requested';
    end if;
    update public.wl_friendships set status = 'accepted', upgrade_requested_by = case when f.level = 'known' then me end
      where requester = p_other and addressee = me;
    return case when f.level = 'friend' then 'accepted' else 'upgrade_requested' end;
  end if;
  insert into public.wl_friendships (requester, addressee, level) values (me, p_other, 'friend');
  return 'requested';
end $$;

-- ---------------------------------------------------------------- Anfrage an jemanden, dessen Profil ich sehen darf
-- (oeffentliches Gaming-Profil oder schon verbunden). p_level: known = Bekannte, friend = Freundschaft.
-- Ergebnis: sent | known | friends | upgrade_requested | already_requested
create function public.wl_request(p_user uuid, p_level text default 'friend') returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); f public.wl_friendships; r text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_level not in ('known','friend') then raise exception 'bad_level'; end if;
  if p_user is null or p_user = me or private.gp_tier(p_user, me) is null then raise exception 'no_access'; end if;
  select * into f from public.wl_friendships
    where (requester = me and addressee = p_user) or (requester = p_user and addressee = me);
  if found and f.status = 'accepted' then
    if f.level = 'friend' then return 'friends'; end if;
    if p_level = 'known' then return 'known'; end if;
    r := public.wl_request_upgrade(p_user);
    return case r when 'friends' then 'friends' when 'already_requested' then 'already_requested' else 'upgrade_requested' end;
  end if;
  if found and f.requester = p_user then
    -- Gegenanfrage annehmen; wollte ich mehr als angefragt, bleibt meine Freundschaftsanfrage offen
    update public.wl_friendships set status = 'accepted',
      upgrade_requested_by = case when f.level = 'known' and p_level = 'friend' then me end
      where requester = p_user and addressee = me;
    return case when f.level = 'friend' then 'friends' when p_level = 'friend' then 'upgrade_requested' else 'known' end;
  end if;
  if found then
    if p_level = 'friend' and f.level = 'known' then update public.wl_friendships set level = 'friend' where requester = me and addressee = p_user; end if;
    return 'sent';
  end if;
  if exists (select 1 from public.wl_unfriended u where u.owner = p_user and u.person = me) then raise exception 'no_access'; end if;
  if (select count(*) from public.wl_friendships where requester = me and status = 'pending') >= 30 then raise exception 'too_many'; end if;
  delete from public.wl_unfriended where owner = me and person = p_user;
  insert into public.wl_friendships (requester, addressee, level) values (me, p_user, p_level);
  return 'sent';
end $$;

-- ---------------------------------------------------------------- Gaming-Bekannte: alte Funktionen als Huelle
drop function public.gp_known_request(uuid);
create function public.gp_known_request(p_user uuid, p_level text default 'known') returns text language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  r := public.wl_request(p_user, p_level);
  return case when r in ('known','friends') then 'known' else 'sent' end;
end $$;

create or replace function public.gp_known_answer(p_user uuid, p_accept boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_accept then perform public.wl_accept_friend(p_user);
  else
    delete from public.wl_friendships where requester = p_user and addressee = me and status = 'pending';
    if not found then
      update public.wl_friendships set upgrade_requested_by = null
        where status = 'accepted' and upgrade_requested_by = p_user and ((requester = me and addressee = p_user) or (requester = p_user and addressee = me));
    end if;
  end if;
end $$;

-- Entfernen im alten Editor: beendet eine Bekanntschaft bzw. Anfrage; Freunde bleiben unberuehrt
create or replace function public.gp_known_remove(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if private.wl_is_friend_level(me, p_user) then return; end if;
  perform public.wl_remove_friend(p_user);
end $$;

-- Bekannte und offene Anfragen (alter Editor): state known | sent | received
create or replace function public.gp_known_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color,
      'state', case when f.status = 'accepted' then 'known' when f.requester = auth.uid() then 'sent' else 'received' end,
      'friend', false) order by f.status, w.name), '[]'::jsonb)
  from public.wl_friendships f join public.wl_profiles w on w.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee) and (f.status = 'pending' or f.level = 'known');
$$;

-- gp_view: relation aus wl_friendships statt gp_known (Werte wie bisher: known | sent | received | none), dazu link.
-- Nur diese Stellen ersetzen, der Rest der Funktion bleibt wie er ist (wie in gaming_launcher.sql).
do $$
declare f oid; d text;
begin
  select p.oid into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'gp_view';
  d := pg_get_functiondef(f);
  d := replace(d, $r$select case when k.status = 'accepted' then 'known' when k.requester = me then 'sent' else 'received' end into rel
      from public.gp_known k where (k.requester = me and k.addressee = p_owner) or (k.requester = p_owner and k.addressee = me);$r$,
    $r$select case when k.status = 'accepted' then 'known' when k.requester = me then 'sent' else 'received' end into rel
      from public.wl_friendships k where (k.requester = me and k.addressee = p_owner) or (k.requester = p_owner and k.addressee = me);$r$);
  d := replace(d, $r$'relation', coalesce(rel, 'none'),$r$, $r$'relation', coalesce(rel, 'none'), 'link', case when not mine and not preview then private.wl_link(me, p_owner) end,$r$);
  if position('public.gp_known k' in d) > 0 or position('''link''' in d) = 0 then raise exception 'gp_view: Ersetzung fehlgeschlagen'; end if;
  execute d;
end $$;

-- ---------------------------------------------------------------- Groessen: Standard nur Freunde, Bekannte nur mit Freigabe
-- Bisher sah jede bestaetigte Verbindung (auch Bekannte) die Groessen. Jetzt nur Freunde, ausser man schaltet im Profil
-- "Groessen auch Bekannten zeigen" ein (wl_profile_private.sizes_for_known; die Seite erklaert vorher, was das bewirkt).
alter table public.wl_profile_private add column sizes_for_known boolean not null default false;

-- Als security definer: Bekannte duerfen wl_profile_private selbst nicht lesen
create function private.wl_sizes_visible(p_profile uuid, p_viewer uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_profile = p_viewer or private.wl_is_friend_level(p_profile, p_viewer)
    or (private.wl_are_friends(p_profile, p_viewer)
        and coalesce((select v.sizes_for_known from public.wl_profile_private v where v.id = p_profile), false));
$$;
drop policy "Groessen: ich und alle Verbundenen" on public.wl_profile_sizes;
create policy "Groessen: ich, Freunde, Bekannte nur mit Freigabe" on public.wl_profile_sizes for select to authenticated
  using (private.wl_sizes_visible(profile, (select auth.uid())));

create function public.wl_set_sizes_for_known(p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  insert into public.wl_profile_private (id, sizes_for_known) values (me, coalesce(p_on, false))
    on conflict (id) do update set sizes_for_known = excluded.sizes_for_known;
end $$;

-- ---------------------------------------------------------------- Rechte
revoke all on function private.wl_sync_trust(), private.wl_link(uuid, uuid), private.wl_connect_known(uuid, uuid),
  public.wl_request_upgrade(uuid), public.wl_answer_upgrade(uuid, boolean), public.wl_downgrade(uuid), public.wl_my_people(),
  public.wl_request(uuid, text), public.gp_known_request(uuid, text), private.wl_sizes_visible(uuid, uuid), public.wl_set_sizes_for_known(boolean) from public, anon;
grant execute on function private.wl_link(uuid, uuid), public.wl_request_upgrade(uuid), public.wl_answer_upgrade(uuid, boolean),
  public.wl_downgrade(uuid), public.wl_my_people(), public.wl_request(uuid, text), public.gp_known_request(uuid, text),
  private.wl_sizes_visible(uuid, uuid), public.wl_set_sizes_for_known(boolean) to authenticated;

-- ---------------------------------------------------------------- Rueckweg (nur bei Bedarf, von Hand)
-- Die alte Seite funktioniert mit dem neuen Stand weiter; zurueck geht es so:
-- 1) Neue Seite zuruecknehmen (Release auf Produktion zurueckrollen).
-- 2) wl_trust ist durch den Trigger aktuell. Trigger und neue Funktionen entfernen:
--      drop trigger wl_sync_trust on public.wl_friendships; drop function private.wl_sync_trust();
--      drop function public.wl_request_upgrade(uuid), public.wl_answer_upgrade(uuid, boolean), public.wl_downgrade(uuid),
--        public.wl_my_people(), public.wl_request(uuid, text), public.gp_known_request(uuid, text);
-- 3) Alte Funktionen in dieser Reihenfolge neu einspielen (nur die genannten create-Bloecke):
--      wunschliste_sharing.sql: wl_can_view, wl_set_level
--      wunschliste_profile_suggestions.sql: wl_is_friend_level (als create or replace)
--      wunschliste_fixes.sql: wl_remove_friend, wl_add_friend, wl_accept_friend, wl_redeem, wl_friends_of, wl_request_via
--      wunschliste_friend_links.sql: wl_friend_link_preview, wl_friend_link_redeem
--      gaming.sql: gp_redeem; gaming_ausbau.sql: gp_known_ok, gp_known_request(uuid), gp_known_answer, gp_known_remove, gp_known_list
--      gp_view: die beiden Ersetzungen oben umgekehrt ausfuehren; danach gaming_profilbild.sql (avatar_url) fuer gp_known_list
--    Bei allen mit "create or replace"; gp_known_request vorher: drop function public.gp_known_request(uuid, text);
-- 4) Bekannte, die nur hier entstanden sind, zurueck nach gp_known (sonst bleiben sie Bekannte in der Wunschliste):
--      insert into public.gp_known (requester, addressee, status, created_at)
--        select requester, addressee, status, created_at from public.wl_friendships where level = 'known' on conflict do nothing;
-- 4b) Groessen wieder fuer alle Verbundenen:
--      drop policy "Groessen: ich, Freunde, Bekannte nur mit Freigabe" on public.wl_profile_sizes;
--      create policy "Groessen: ich und alle Verbundenen" on public.wl_profile_sizes for select to authenticated
--        using (profile = (select auth.uid()) or private.wl_are_friends(profile, (select auth.uid())));
--      drop function public.wl_set_sizes_for_known(boolean), private.wl_sizes_visible(uuid, uuid);
--      alter table public.wl_profile_private drop column sizes_for_known;
-- 5) Erst zum Schluss: drop function private.wl_link(uuid, uuid), private.wl_connect_known(uuid, uuid);
--      alter table public.wl_friendships drop constraint wl_friendships_upgrade_check, drop column upgrade_requested_by, drop column level;
