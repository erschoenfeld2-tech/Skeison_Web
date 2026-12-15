-- Rueckweg zu haushalt_rotation_auswahl.sql: Kreis wieder wie in haushalt_rhythmus.sql, Funktion und Spalte entfernen.
-- Personen, die herausgenommen waren, sind danach wieder in der Rotation.
create or replace function private.hh_pool(t public.hh_tasks) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.user_id order by coalesce(array_position(t.rot_order, m.user_id), 100000), m.joined_at, m.user_id), '{}')
  from public.hh_members m
  where m.household_id = t.household_id
    and (t.group_id is null or exists (select 1 from public.hh_group_members g where g.group_id = t.group_id and g.user_id = m.user_id));
$$;
revoke all on function private.hh_pool(public.hh_tasks) from public, anon, authenticated;
drop function if exists public.hh_task_rot_skip(uuid, uuid[]);
alter table public.hh_tasks drop column if exists rot_skip;
