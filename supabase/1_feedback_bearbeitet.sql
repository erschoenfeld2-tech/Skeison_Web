-- Feedback: Status "Bearbeitet" + automatische Löschung 7 Tage nach Erledigung
-- Einspielen VOR der Seite (Supabase SQL-Editor). Rückweg: 1_feedback_bearbeitet_rueckweg.sql
begin;

alter table public.wl_feedback add column if not exists erledigt_am timestamptz;

-- Admin hakt ab: erledigt/abgelehnt setzt erledigt_am, andere Status leeren es
create or replace function public.wl_feedback_update(p_id uuid, p_status text, p_reply text default null)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not private.wl_is_admin() then raise exception 'not_admin'; end if;
  update public.wl_feedback
     set status = p_status,
         reply = coalesce(left(p_reply, 1000), reply),
         erledigt_am = case when p_status in ('erledigt', 'abgelehnt') then coalesce(erledigt_am, now()) else null end,
         updated_at = now()
   where id = p_id;
  if not found then raise exception 'not_found'; end if;
end $$;

-- Nutzer sehen eigene Einträge nur bis 7 Tage nach Erledigung (Absicherung, falls der Job ausfällt)
drop policy if exists "Feedback: eigenes lesen, Admins alles" on public.wl_feedback;
create policy "Feedback: eigenes lesen, Admins alles" on public.wl_feedback
  for select to authenticated
  using (
    (user_id = (select auth.uid()) and (erledigt_am is null or erledigt_am > now() - interval '7 days'))
    or (select private.wl_is_admin())
  );

-- Nächtlicher Aufräum-Job (03:15 UTC)
select cron.unschedule(jobid) from cron.job where jobname = 'wl_feedback_aufraeumen';
select cron.schedule('wl_feedback_aufraeumen', '15 3 * * *',
  $job$delete from public.wl_feedback where status in ('erledigt', 'abgelehnt') and erledigt_am < now() - interval '7 days'$job$);

commit;

-- Prüfen:
-- select jobname, schedule, command from cron.job where jobname = 'wl_feedback_aufraeumen';
