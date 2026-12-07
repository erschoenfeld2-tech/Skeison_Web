-- Beispieldaten fuer den Gruppen-Kalender (NUR lokale Supabase, nie live): zum Selbst-Ausprobieren mit den Testkonten
-- aus testdaten.sql (Passwort lokal-test-1). Laesst sich beliebig oft einspielen; loescht vorher nur die eigenen Demo-Daten
-- (Gruppen und Listen mit "[Demo]" in der Beschreibung, Erics privater Eintrag "Arzt").
--   docker cp hosting/dev/lokal-db/gruppen-kalender-demo.sql supabase_db_skeison:/tmp/demo.sql
--   docker exec supabase_db_skeison psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/demo.sql
-- Achtung: gruppen-kalender-lokal.mjs raeumt beim Start alle Gruppen von Eric, Anna und Cara weg (auch diese Demo).
-- Inhalt:
--   Zock-Runde (Admin Eric; Anna, Ben, Cara): Valorant-Abend uebermorgen, Spieleabend in 9 Tagen mit Abstimmung, Wanderung
--   Familie (Admin Anna; Ben): Eric hat eine OFFENE Einladung von Anna (Karte auf der Wunschliste-Uebersicht, /gruppen/)
--   Caras Geburtstag in 20 Tagen (Freundin von Eric) mit Wunschliste, Doras Liste "Wichteln" mit Datum in 24 Tagen
--   -> in der Wunschliste unter "Besorgen" zwei Besorgungstermine (14 Tage vorher), Erics privater Eintrag "Arzt"
begin;

create temp table d_p on commit drop as
  select p.name, p.id from public.wl_profiles p join auth.users u on u.id = p.id
  where u.email in ('eric@skeison.test','anna@skeison.test','ben@skeison.test','cara@skeison.test','dora@skeison.test');
do $$ begin
  if (select count(*) from d_p) <> 5 then raise exception 'Testkonten fehlen (testdaten.sql einspielen)'; end if;
end $$;

-- alte Demo-Daten weg
delete from public.grp_groups where description like '%[Demo]%';
delete from public.wl_lists where description like '%[Demo]%';
delete from public.grp_private_blocks where title = 'Arzt' and owner = (select id from d_p where name = 'Eric');

create temp table d_t on commit drop as select (now() at time zone 'Europe/Berlin')::date as heute;

-- Geburtstag Cara: in 20 Tagen, 25 Jahre alt (Alter freiwillig sichtbar)
insert into public.wl_profile_private (id, birthday)
  select id, ((select heute from d_t) + 20 - interval '25 years')::date from d_p where name = 'Cara'
  on conflict (id) do update set birthday = excluded.birthday;
insert into public.grp_profile (id, show_age) select id, true from d_p where name = 'Cara'
  on conflict (id) do update set show_age = true;

-- Gruppen
create temp table d_g on commit drop as
with g as (
  insert into public.grp_groups (name, emoji, description, created_by) values
    ('Zock-Runde', '🎮', 'Freitags zocken, ab und zu raus [Demo]', (select id from d_p where name = 'Eric')),
    ('Familie', '🏡', 'Familientermine und Geburtstage [Demo]', (select id from d_p where name = 'Anna'))
  returning id, name)
select * from g;

insert into public.grp_members (group_id, user_id, role, status, invited_by, joined_at)
select g.id, p.id, case when p.name = 'Eric' then 'admin' else 'member' end, 'member', (select id from d_p where name = 'Eric'), now()
from d_g g, d_p p where g.name = 'Zock-Runde' and p.name in ('Eric','Anna','Ben','Cara');
insert into public.grp_members (group_id, user_id, role, status, invited_by, joined_at)
select g.id, p.id, case when p.name = 'Anna' then 'admin' else 'member' end, 'member', (select id from d_p where name = 'Anna'), now()
from d_g g, d_p p where g.name = 'Familie' and p.name in ('Anna','Ben');
-- offene Einladung fuer Eric
insert into public.grp_members (group_id, user_id, status, invited_by)
select g.id, (select id from d_p where name = 'Eric'), 'invited', (select id from d_p where name = 'Anna') from d_g g where g.name = 'Familie';

-- Events (Zeiten in Berliner Zeit)
create temp table d_e on commit drop as
with e as (
  insert into public.grp_events (group_id, type, status, title, starts_at, ends_at, all_day, place, link, note, created_by)
  select (select id from d_g where name = 'Zock-Runde'), x.type, x.status, x.title,
    case when x.st is null then null else ((select heute from d_t) + x.tag + x.st) at time zone 'Europe/Berlin' end,
    case when x.en is null then null else ((select heute from d_t) + x.tag + x.en) at time zone 'Europe/Berlin' end,
    x.all_day, x.place, x.link, x.note, (select id from d_p where name = x.von)
  from (values
    ('zocken', 'fest', 'Valorant-Abend', 2, time '20:00', time '23:30', false, '', 'https://discord.com', 'Wer Lust hat, kommt in den Voice-Channel', 'Eric'),
    ('spielrunde', 'abstimmung', 'Spieleabend bei Anna', 9, null, null, false, 'Bei Anna', '', 'Bringt Snacks mit', 'Anna'),
    ('draussen', 'fest', 'Wanderung am See', 15, time '00:00', time '23:59', true, 'Parkplatz am See', '', '', 'Ben')
  ) as x(type, status, title, tag, st, en, all_day, place, link, note, von)
  returning id, title)
select * from e;
insert into public.grp_events (group_id, type, title, starts_at, ends_at, place, created_by)
select (select id from d_g where name = 'Familie'), 'feiern', 'Oma 80. Geburtstag',
  ((select heute from d_t) + 12 + time '14:00') at time zone 'Europe/Berlin', ((select heute from d_t) + 12 + time '19:00') at time zone 'Europe/Berlin',
  'Gasthaus Linde', (select id from d_p where name = 'Anna');

-- Zusagen und eine offene Erwaehnung fuer Eric
insert into public.grp_event_rsvp (event_id, user_id, answer)
select (select id from d_e where title = 'Valorant-Abend'), p.id, x.a
from (values ('Eric','yes'), ('Anna','yes'), ('Ben','maybe')) x(n, a) join d_p p on p.name = x.n;
insert into public.grp_event_rsvp (event_id, user_id, answer)
select (select id from d_e where title = 'Wanderung am See'), p.id, 'yes' from d_p p where p.name in ('Ben','Cara');
insert into public.grp_event_mentions (event_id, user_id, mentioned_by)
select (select id from d_e where title = 'Wanderung am See'), (select id from d_p where name = 'Eric'), (select id from d_p where name = 'Ben');

-- Abstimmung "Termin finden" mit drei Vorschlaegen
insert into public.grp_slots (event_id, starts_at, ends_at)
select (select id from d_e where title = 'Spieleabend bei Anna'),
  ((select heute from d_t) + x.tag + time '19:00') at time zone 'Europe/Berlin', ((select heute from d_t) + x.tag + time '23:00') at time zone 'Europe/Berlin'
from (values (8), (9), (10)) x(tag);
insert into public.grp_slot_votes (slot_id, user_id, answer)
select s.id, (select id from d_p where name = 'Anna'), 'yes' from public.grp_slots s where s.event_id = (select id from d_e where title = 'Spieleabend bei Anna');

-- Erics privater Eintrag (andere sehen nur "belegt")
insert into public.grp_private_blocks (owner, title, starts_at, ends_at)
select id, 'Arzt', ((select heute from d_t) + 5 + time '10:00') at time zone 'Europe/Berlin', ((select heute from d_t) + 5 + time '11:30') at time zone 'Europe/Berlin'
from d_p where name = 'Eric';

-- Wunschlisten mit Datum (fuer die Besorgungstermine 14 Tage vorher)
create temp table d_l on commit drop as
with l as (
  insert into public.wl_lists (owner, title, description, emoji, event_date, visibility)
  select (select id from d_p where name = x.n), x.title, x.descr, x.emoji, (select heute from d_t) + x.tag, 'friends'
  from (values ('Cara', 'Zum Geburtstag', 'Kleinigkeiten reichen völlig [Demo]', '🎂', 20),
               ('Dora', 'Wichteln', 'Budget 20 Euro [Demo]', '🎄', 24)) x(n, title, descr, emoji, tag)
  returning id, title)
select * from l;
insert into public.wl_items (list_id, title, price, priority, note)
select (select id from d_l where title = x.l), x.t, x.p, x.prio, ''
from (values ('Zum Geburtstag', 'Brettspiel Azul', 34.99, 3), ('Zum Geburtstag', 'Gutschein Kino', 25.00, 2), ('Zum Geburtstag', 'Pflanze fürs Büro', 15.00, 1),
             ('Wichteln', 'Kuschelsocken', 12.00, 2), ('Wichteln', 'Teesorte Winterzauber', 8.50, 1)) x(l, t, p, prio);

commit;

select 'Demo eingespielt: ' || (select count(*) from public.grp_groups where description like '%[Demo]%') || ' Gruppen, '
  || (select count(*) from public.grp_events e join public.grp_groups g on g.id = e.group_id where g.description like '%[Demo]%') || ' Events' as ergebnis;
