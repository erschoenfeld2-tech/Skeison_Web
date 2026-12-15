-- Haushalt: einzelne Mitglieder aus einer abwechselnden Aufgabe (Rotation) herausnehmen (Feedback 11.12.).
-- Reihenfolge: nach haushalt_rhythmus.sql (ersetzt private.hh_pool aus dieser Datei). Additiv und mehrfach ausfuehrbar.
-- Rueckweg: haushalt_rotation_auswahl_rueckweg.sql.
--
-- hh_tasks.rot_skip: Personen, die bei dieser Aufgabe nicht an der Reihe sind. Gilt nur fuer mode = 'rotation'
-- (frei/Plan/fest unveraendert). Der Kreis (private.hh_pool) laesst sie aus; Zuteilung, "Als naechstes", Kalender,
-- Dashboard und Widget folgen damit von selbst. Die Seite liest die Auswahl aus dem vorhandenen Feld "pool"
-- (hh_task_json) und speichert sie nach hh_task_save mit hh_task_rot_skip. Abwaertskompatibel: ohne Eintrag
-- (Standard '{}') ist alles wie bisher; die alte Seite kennt die neue Funktion nicht und ruft sie nicht auf.

alter table public.hh_tasks add column if not exists rot_skip uuid[] not null default '{}';

-- Kreis einer Aufgabe: wie in haushalt_rhythmus.sql, bei Rotation ohne die herausgenommenen Personen
create or replace function private.hh_pool(t public.hh_tasks) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.user_id order by coalesce(array_position(t.rot_order, m.user_id), 100000), m.joined_at, m.user_id), '{}')
  from public.hh_members m
  where m.household_id = t.household_id
    and (t.group_id is null or exists (select 1 from public.hh_group_members g where g.group_id = t.group_id and g.user_id = m.user_id))
    and not (t.mode = 'rotation' and m.user_id = any(t.rot_skip));
$$;

-- Auswahl speichern (jedes Mitglied darf, wie hh_task_save). Mindestens eine Person muss im Kreis bleiben.
-- Danach die Person neu bestimmen (war die herausgenommene gerade dran, ist die naechste im Kreis dran).
create or replace function public.hh_task_rot_skip(p_task uuid, p_skip uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t public.hh_tasks; sk uuid[];
begin
  select * into t from public.hh_tasks where id = p_task;
  if not found or private.hh_role(t.household_id, me) is null then raise exception 'forbidden'; end if;
  if coalesce(array_length(p_skip, 1), 0) > 20 then raise exception 'bad_skip'; end if;
  select coalesce(array_agg(distinct x), '{}') into sk from unnest(coalesce(p_skip, '{}')) x
    where x in (select user_id from public.hh_members where household_id = t.household_id);
  update public.hh_tasks set rot_skip = sk, updated_at = now() where id = t.id returning * into t;
  if t.mode = 'rotation' and coalesce(array_length(private.hh_pool(t), 1), 0) = 0 then raise exception 'bad_skip'; end if;
  perform private.hh_reassign(t.id);
end $$;

revoke all on function public.hh_task_rot_skip(uuid, uuid[]) from public, anon;
grant execute on function public.hh_task_rot_skip(uuid, uuid[]) to authenticated;
revoke all on function private.hh_pool(public.hh_tasks) from public, anon, authenticated;
