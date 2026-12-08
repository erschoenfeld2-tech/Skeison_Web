-- Skeison Games, Review 12/2026: Schutz fuer Treffen. Baut auf spiele.sql, spiele_statistik.sql und spiele_kalender.sql auf
-- (danach einspielen). Abwaertskompatibel: die Seite aendert an einem Treffen nur current_game, ended_at und grp_group.
--
-- Fund: Die Policy "Treffen: Ersteller und Spieler aendern" erlaubt jedem Mitspieler (auch per QR-Code beigetreten) jede
-- Spalte zu aendern. Ein Mitspieler konnte sich so zum Ersteller machen (und das Treffen danach loeschen) oder ein
-- beendetes Treffen wieder oeffnen und Runden nachtragen. Der Trigger haelt Ersteller, Beginn und Beitrittscode fest,
-- und ein beendetes Treffen bleibt beendet.

create or replace function private.sp_meeting_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.created_by is distinct from old.created_by or new.started_at is distinct from old.started_at
     or new.join_code is distinct from old.join_code then
    raise exception 'forbidden' using errcode = '42501', hint = 'Ersteller, Beginn und Code eines Treffens bleiben fest';
  end if;
  if old.ended_at is not null and (new.ended_at is distinct from old.ended_at or new.current_game is distinct from old.current_game) then
    raise exception 'forbidden' using errcode = '42501', hint = 'Ein beendetes Treffen bleibt beendet';
  end if;
  return new;
end $$;
revoke execute on function private.sp_meeting_guard() from public, anon;

drop trigger if exists sp_meeting_guard on public.sp_meetings;
create trigger sp_meeting_guard before update on public.sp_meetings for each row execute function private.sp_meeting_guard();
