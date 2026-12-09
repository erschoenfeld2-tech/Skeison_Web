-- Rückweg zu 1_feedback_bearbeitet.sql
begin;
select cron.unschedule(jobid) from cron.job where jobname = 'wl_feedback_aufraeumen';
drop policy if exists "Feedback: eigenes lesen, Admins alles" on public.wl_feedback;
create policy "Feedback: eigenes lesen, Admins alles" on public.wl_feedback
  for select to authenticated
  using ((user_id = (select auth.uid())) or (select private.wl_is_admin()));
create or replace function public.wl_feedback_update(p_id uuid, p_status text, p_reply text default null)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not private.wl_is_admin() then raise exception 'not_admin'; end if;
  update public.wl_feedback set status = p_status, reply = coalesce(left(p_reply, 1000), reply), updated_at = now() where id = p_id;
  if not found then raise exception 'not_found'; end if;
end $$;
alter table public.wl_feedback drop column if exists erledigt_am;
commit;
