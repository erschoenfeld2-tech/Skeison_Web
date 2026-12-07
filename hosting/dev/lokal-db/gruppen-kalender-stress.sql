-- Grenzfaelle fuer den Gruppen-Kalender (NUR lokal, nach gruppen-kalender-demo.sql): lange Namen und Titel, viele Events an
-- einem Tag, Event ueber Mitternacht und ueber den Monatswechsel, mehrtaegig ganztaegig. Fuer Screenshot-Pruefungen.
-- Wird mit der Demo wieder entfernt ("[Demo]" in der Beschreibung).
begin;
create temp table s_p on commit drop as
  select p.name, p.id from public.wl_profiles p join auth.users u on u.id = p.id
  where u.email in ('eric@skeison.test','anna@skeison.test','ben@skeison.test');
create temp table s_t on commit drop as select (now() at time zone 'Europe/Berlin')::date as heute;
delete from public.grp_groups where name = 'Die unglaublich lange Gruppe der Zocker' and description like '%[Demo]%';

create temp table s_g on commit drop as
with g as (insert into public.grp_groups (name, emoji, description, created_by)
  values ('Die unglaublich lange Gruppe der Zocker', '👨‍👩‍👧',
    'Eine Beschreibung, die so lang ist, dass sie garantiert mehr als eine Zeile braucht und zeigt, ob alles sauber umbricht [Demo]',
    (select id from s_p where name = 'Eric')) returning id)
select id from g;
insert into public.grp_members (group_id, user_id, role, status, invited_by, joined_at)
select (select id from s_g), p.id, case when p.name = 'Eric' then 'admin' else 'member' end, 'member', (select id from s_p where name = 'Eric'), now() from s_p p;

insert into public.grp_events (group_id, type, title, starts_at, ends_at, all_day, place, note, created_by)
select (select id from s_g), x.type, x.title,
  ((select heute from s_t) + x.d1 + x.t1) at time zone 'Europe/Berlin',
  case when x.d2 is null then null else ((select heute from s_t) + x.d2 + x.t2) at time zone 'Europe/Berlin' end,
  x.ad, x.place, x.note, (select id from s_p where name = 'Anna')
from (values
  ('zocken', 'Ein extrem langer Event-Titel, so lang wie erlaubt: achtzig Zeichen insgesamt!!', 3, time '10:00', 3, time '12:00', false,
   'Ein sehr langer Ort mit Straße, Hausnummer, Hinterhof, drittem Stock links und Klingel', 'Lange Notiz ' || repeat('mit vielen Wörtern ', 20)),
  ('draussen', 'Frühstück', 3, time '08:00', 3, time '09:00', false, '', ''),
  ('feiern', 'Mittagessen', 3, time '12:30', null, null, false, '', ''),
  ('sonstiges', 'Termin am Nachmittag', 3, time '15:00', null, null, false, '', ''),
  ('zocken', 'Abendrunde', 3, time '20:00', null, null, false, '', ''),
  ('zocken', 'Nachtrunde bis spät', 3, time '22:30', 4, time '02:00', false, '', ''),
  ('feiern', 'Silvesterparty', -1, time '00:00', -1, time '00:00', false, '', '')
) as x(type, title, d1, t1, d2, t2, ad, place, note);

-- Silvester: 31.12. 21:00 bis 01.01. 03:00 (dieses oder naechstes Jahr, je nachdem was kommt); mehrtaegig ganztaegig 3 Tage
update public.grp_events set
  starts_at = (make_date(extract(year from (select heute from s_t))::int, 12, 31) + time '21:00') at time zone 'Europe/Berlin',
  ends_at = (make_date(extract(year from (select heute from s_t))::int + 1, 1, 1) + time '03:00') at time zone 'Europe/Berlin'
where title = 'Silvesterparty' and group_id = (select id from s_g);
insert into public.grp_events (group_id, type, title, starts_at, ends_at, all_day, created_by)
select (select id from s_g), 'draussen', 'Hüttenwochenende',
  ((select heute from s_t) + 18)::timestamp at time zone 'Europe/Berlin', ((select heute from s_t) + 20)::timestamp at time zone 'Europe/Berlin', true,
  (select id from s_p where name = 'Ben');
-- Erics Zusagen, damit die Zaehler gefuellt sind
insert into public.grp_event_rsvp (event_id, user_id, answer)
select e.id, p.id, (array['yes','maybe','no'])[1 + (abs(hashtext(e.title || p.name)) % 3)]
from public.grp_events e, s_p p where e.group_id = (select id from s_g);
commit;
