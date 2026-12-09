-- Kalender-Import, Abschnitt 1 "Fundament": Einwilligungen, Kalenderquellen, Zeitbloecke (frei/belegt), Stundenplan-Regeln,
-- verschluesselte Termin-Details nur fuer den Besitzer, Frei/Belegt-Anzeige fuer Gruppen, Loesch- und Aufraeumwege.
-- Nur Schema, keine Daten, kein Schluessel. Beliebig oft ausfuehrbar (if not exists / create or replace / drop ... if exists).
-- Reihenfolge: nach gruppen_kalender.sql (braucht grp_groups, grp_members, grp_private_blocks, private.grp_is_member,
-- private.grp_busy, private.grp_end, private.grp_event_json, private.grp_person) und mit den Erweiterungen supabase_vault und pg_cron.
--
-- Grundsaetze
-- * Drei getrennte Einwilligungen (calendar_consents), jede mit "mindestens 16 Jahre" bestaetigt:
--   'import' (Zeiten aus einem Kalender holen), 'details_fuer_mich' (Titel/Ort verschluesselt nur fuer mich speichern),
--   'andere_sehen_belegt' (meine Gruppen sehen "belegt"). Widerruf wirkt sofort (Trigger unten).
-- * Andere sehen nie Titel, Ort, Quelle oder Art, nur zusammengefuehrte Zeitspannen (busy_fuer_gruppe) bzw. frei/belegt bei
--   @Erwaehnungen. Titel/Ort liegen nur als AES-256-GCM-Chiffrat in calendar_events_private; den Schluessel kennt nur die
--   Edge Function kalender-privat (Secret KALENDER_TITEL_KEY), nie die Datenbank.
-- * Tokens und private Kalender-Links liegen nur im Vault (vault.secrets), calendar_sources.secret_id verweist darauf. Der
--   Browser kann secret_id weder lesen noch setzen. Wird eine Quelle geloescht (auch per Konto-Loeschung), verschwindet das
--   Secret mit. Google/Microsoft-Tokens widerruft die Edge Function der spaeteren Abschnitte VOR dem Loeschen beim Anbieter;
--   deshalb loest kalender_quelle_loesen solche Quellen nicht selbst (Fehler 'ueber_edge_function').
-- * Speicherdauer: Zeitbloecke 14 Tage zurueck bis 60 Tage voraus, Titel bis 7 Tage nach Ende (Cron kalender-aufraeumen).

-- ---------------------------------------------------------------- Tabellen
create table if not exists public.calendar_consents (
  user_id uuid not null references auth.users on delete cascade,
  art text not null check (art in ('import','details_fuer_mich','andere_sehen_belegt')),
  ab16_bestaetigt boolean not null,
  erteilt_am timestamptz not null default now(),
  widerrufen_am timestamptz,
  primary key (user_id, art)
);

create table if not exists public.calendar_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  art text not null check (art in ('google','microsoft','ics_link','ics_datei','stundenplan')),
  bezeichnung text not null check (char_length(btrim(bezeichnung)) between 1 and 80),
  secret_id uuid,                               -- Verweis auf vault.secrets.id, nur service_role/Funktionen setzen ihn
  mit_details boolean not null default false,
  status text not null default 'aktiv' check (status in ('aktiv','abgelaufen','fehler','pausiert')),
  last_sync_at timestamptz,
  sichtbar_fuer_andere boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists calendar_sources_user on public.calendar_sources (user_id);

create table if not exists public.calendar_group_visibility (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  gruppe_id uuid not null references public.grp_groups on delete cascade,
  sichtbar boolean not null default true,
  primary key (user_id, gruppe_id)
);
create index if not exists calendar_group_visibility_gruppe on public.calendar_group_visibility (gruppe_id);
-- Private Blocker aus gruppen_kalender (grp_private_blocks) wurden unter "andere erfahren nur frei/belegt beim Erwaehnen"
-- angelegt. Als Zeitspanne in busy_fuer_gruppe erscheinen sie nur, wenn der Besitzer das pro Gruppe ausdruecklich einschaltet.
alter table public.calendar_group_visibility add column if not exists private_blocker_zeigen boolean not null default false;

-- Nur Zeiten, kein Titel, kein Ort. Rundung auf 15 Minuten nach aussen per Trigger.
create table if not exists public.busy_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  source_id uuid not null references public.calendar_sources on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz not null,
  ganztags boolean not null default false,
  check (end_at > start_at),
  check (end_at - start_at <= interval '14 days')
);
create index if not exists busy_blocks_user_start on public.busy_blocks (user_id, start_at);
create index if not exists busy_blocks_source on public.busy_blocks (source_id);

-- Stundenplan: nur Wochentag und Uhrzeit, keine Fach-, Lehrer- oder Raumangaben. wochentag 1 = Montag (ISO).
create table if not exists public.timetable_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  source_id uuid not null references public.calendar_sources on delete cascade,
  wochentag smallint not null check (wochentag between 1 and 7),
  start_zeit time not null,
  end_zeit time not null,
  gueltig_von date not null,
  gueltig_bis date not null,
  zeitzone text not null default 'Europe/Berlin' check (char_length(zeitzone) <= 64),
  check (end_zeit > start_zeit),
  check (gueltig_bis >= gueltig_von and gueltig_bis - gueltig_von <= 400)
);
create index if not exists timetable_rules_source on public.timetable_rules (source_id);
create index if not exists timetable_rules_user on public.timetable_rules (user_id);

-- Termin-Details nur fuer den Besitzer: Titel/Ort ausschliesslich als Chiffrat (Version-Byte + Nonce + AES-GCM, AAD user|source).
-- Keine Klartextspalte, keine Beschreibung, Teilnehmer oder Links. Schreiben nur service_role (Edge Function kalender-privat).
create table if not exists public.calendar_events_private (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  source_id uuid not null references public.calendar_sources on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz not null,
  ganztags boolean not null default false,
  titel_enc bytea not null check (octet_length(titel_enc) between 29 and 1200),
  ort_enc bytea check (ort_enc is null or octet_length(ort_enc) between 29 and 1200),
  schluessel_version smallint not null default 1 check (schluessel_version between 1 and 255),
  check (end_at > start_at),
  check (end_at - start_at <= interval '14 days')
);
create index if not exists calendar_events_private_user_start on public.calendar_events_private (user_id, start_at);
create index if not exists calendar_events_private_source on public.calendar_events_private (source_id);

-- ---------------------------------------------------------------- Rechte: RLS an, anon nichts, authenticated nur das Noetige
do $$
declare t text;
begin
  foreach t in array array['calendar_consents','calendar_sources','calendar_group_visibility','busy_blocks','timetable_rules','calendar_events_private'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Einwilligungen: lesen; setzen/widerrufen nur ueber kalender_einwilligung()
grant select on public.calendar_consents to authenticated;
-- Quellen: secret_id ist fuer den Browser weder lesbar noch setzbar
grant select (id, user_id, art, bezeichnung, mit_details, status, last_sync_at, sichtbar_fuer_andere, created_at) on public.calendar_sources to authenticated;
grant insert (art, bezeichnung, mit_details, sichtbar_fuer_andere) on public.calendar_sources to authenticated;
grant update (bezeichnung, sichtbar_fuer_andere, mit_details, status) on public.calendar_sources to authenticated;
-- Gruppen-Schalter: lesen; setzen ueber kalender_gruppe_sichtbar()
grant select on public.calendar_group_visibility to authenticated;
grant select, delete on public.busy_blocks to authenticated;
grant insert (source_id, start_at, end_at, ganztags) on public.busy_blocks to authenticated;
grant select, delete on public.timetable_rules to authenticated;
grant insert (source_id, wochentag, start_zeit, end_zeit, gueltig_von, gueltig_bis, zeitzone) on public.timetable_rules to authenticated;
grant update (wochentag, start_zeit, end_zeit, gueltig_von, gueltig_bis, zeitzone) on public.timetable_rules to authenticated;
-- Details: Besitzer liest und loescht, schreibt nie selbst
grant select, delete on public.calendar_events_private to authenticated;

drop policy if exists "Einwilligungen: nur eigene" on public.calendar_consents;
create policy "Einwilligungen: nur eigene" on public.calendar_consents for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Quellen: eigene lesen" on public.calendar_sources;
drop policy if exists "Quellen: eigene anlegen" on public.calendar_sources;
drop policy if exists "Quellen: eigene aendern" on public.calendar_sources;
create policy "Quellen: eigene lesen" on public.calendar_sources for select to authenticated using (user_id = (select auth.uid()));
create policy "Quellen: eigene anlegen" on public.calendar_sources for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Quellen: eigene aendern" on public.calendar_sources for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Gruppen-Schalter: nur eigene" on public.calendar_group_visibility;
create policy "Gruppen-Schalter: nur eigene" on public.calendar_group_visibility for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Bloecke: eigene lesen" on public.busy_blocks;
drop policy if exists "Bloecke: eigene anlegen" on public.busy_blocks;
drop policy if exists "Bloecke: eigene loeschen" on public.busy_blocks;
create policy "Bloecke: eigene lesen" on public.busy_blocks for select to authenticated using (user_id = (select auth.uid()));
create policy "Bloecke: eigene anlegen" on public.busy_blocks for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Bloecke: eigene loeschen" on public.busy_blocks for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Stundenplan: eigene lesen" on public.timetable_rules;
drop policy if exists "Stundenplan: eigene anlegen" on public.timetable_rules;
drop policy if exists "Stundenplan: eigene aendern" on public.timetable_rules;
drop policy if exists "Stundenplan: eigene loeschen" on public.timetable_rules;
create policy "Stundenplan: eigene lesen" on public.timetable_rules for select to authenticated using (user_id = (select auth.uid()));
create policy "Stundenplan: eigene anlegen" on public.timetable_rules for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Stundenplan: eigene aendern" on public.timetable_rules for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Stundenplan: eigene loeschen" on public.timetable_rules for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Details: eigene lesen" on public.calendar_events_private;
drop policy if exists "Details: eigene loeschen" on public.calendar_events_private;
create policy "Details: eigene lesen" on public.calendar_events_private for select to authenticated using (user_id = (select auth.uid()));
create policy "Details: eigene loeschen" on public.calendar_events_private for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- Helfer
-- Aufruf direkt aus dem Browser (PostgREST-Rolle)? Nur in security-invoker-Triggern aussagekraeftig.
create or replace function private.kal_browser() returns boolean language sql stable set search_path = '' as $$
  select current_user in ('authenticated', 'anon');
$$;
create or replace function private.kal_einwilligung_aktiv(p_user uuid, p_art text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.calendar_consents c where c.user_id = p_user and c.art = p_art
    and c.ab16_bestaetigt and c.widerrufen_am is null);
$$;
create or replace function private.kal_floor15(p timestamptz) returns timestamptz language sql immutable set search_path = '' as $$
  select date_bin(interval '15 minutes', p, timestamptz '2000-01-01 00:00:00+00');
$$;
create or replace function private.kal_ceil15(p timestamptz) returns timestamptz language sql immutable set search_path = '' as $$
  select case when private.kal_floor15(p) = p then p else private.kal_floor15(p) + interval '15 minutes' end;
$$;
create or replace function private.kal_heute() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Europe/Berlin')::date;
$$;
-- Gruppen-Schalter: ohne Eintrag gilt "an" (die Quelle selbst ist ohnehin standardmaessig nicht sichtbar)
create or replace function private.kal_gruppe_an(p_user uuid, p_gruppe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select v.sichtbar from public.calendar_group_visibility v where v.user_id = p_user and v.gruppe_id = p_gruppe), true);
$$;

-- Private Blocker in dieser Gruppe als Zeitspanne zeigen? Nur mit eigenem Schalter (Standard aus), Gruppe sichtbar
-- und aktiver Einwilligung 'andere_sehen_belegt'.
create or replace function private.kal_blocker_an(p_user uuid, p_gruppe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.kal_einwilligung_aktiv(p_user, 'andere_sehen_belegt')
    and exists (select 1 from public.calendar_group_visibility v
      where v.user_id = p_user and v.gruppe_id = p_gruppe and v.sichtbar and v.private_blocker_zeigen);
$$;

-- ---------------------------------------------------------------- Trigger: Einwilligungen
-- Widerruf (oder ab16 zurueckgenommen) wirkt sofort:
--   andere_sehen_belegt -> alle Quellen sichtbar_fuer_andere = false
--   details_fuer_mich   -> alle Termin-Details loeschen, mit_details = false
--   import              -> alle Quellen loeschen (Bloecke, Regeln, Details und Vault-Secrets per Kaskade/Trigger)
create or replace function private.kal_consent_widerruf() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (old.ab16_bestaetigt and old.widerrufen_am is null) and not (new.ab16_bestaetigt and new.widerrufen_am is null) then
    if new.art = 'andere_sehen_belegt' then
      update public.calendar_sources set sichtbar_fuer_andere = false where user_id = new.user_id and sichtbar_fuer_andere;
      update public.calendar_group_visibility set private_blocker_zeigen = false where user_id = new.user_id and private_blocker_zeigen;
    elsif new.art = 'details_fuer_mich' then
      delete from public.calendar_events_private where user_id = new.user_id;
      update public.calendar_sources set mit_details = false where user_id = new.user_id and mit_details;
    elsif new.art = 'import' then
      delete from public.calendar_sources where user_id = new.user_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists kal_consent_widerruf on public.calendar_consents;
create trigger kal_consent_widerruf after update on public.calendar_consents for each row execute function private.kal_consent_widerruf();

-- ---------------------------------------------------------------- Trigger: Quellen
create or replace function private.kal_source_pruefen() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if private.kal_browser() then
      new.secret_id := null; new.status := 'aktiv'; new.last_sync_at := null; new.created_at := now();
    end if;
    if not private.kal_einwilligung_aktiv(new.user_id, 'import') then raise exception 'einwilligung_fehlt' using detail = 'import'; end if;
    if (select count(*) from public.calendar_sources s where s.user_id = new.user_id) >= 10 then raise exception 'too_many'; end if;
    if new.mit_details and not private.kal_einwilligung_aktiv(new.user_id, 'details_fuer_mich') then
      raise exception 'einwilligung_fehlt' using detail = 'details_fuer_mich'; end if;
    if new.sichtbar_fuer_andere and not private.kal_einwilligung_aktiv(new.user_id, 'andere_sehen_belegt') then
      raise exception 'einwilligung_fehlt' using detail = 'andere_sehen_belegt'; end if;
    new.bezeichnung := btrim(new.bezeichnung);
    return new;
  end if;
  -- UPDATE
  if new.user_id is distinct from old.user_id or new.art is distinct from old.art or new.id is distinct from old.id
     or new.created_at is distinct from old.created_at then raise exception 'unveraenderlich'; end if;
  if private.kal_browser() then
    if new.secret_id is distinct from old.secret_id or new.last_sync_at is distinct from old.last_sync_at then raise exception 'no_access'; end if;
    -- der Browser darf nur pausieren und wieder fortsetzen
    if new.status is distinct from old.status and not (new.status = 'pausiert' or (old.status = 'pausiert' and new.status = 'aktiv')) then
      raise exception 'no_access'; end if;
  end if;
  if new.mit_details and not old.mit_details and not private.kal_einwilligung_aktiv(new.user_id, 'details_fuer_mich') then
    raise exception 'einwilligung_fehlt' using detail = 'details_fuer_mich'; end if;
  if new.sichtbar_fuer_andere and not old.sichtbar_fuer_andere and not private.kal_einwilligung_aktiv(new.user_id, 'andere_sehen_belegt') then
    raise exception 'einwilligung_fehlt' using detail = 'andere_sehen_belegt'; end if;
  new.bezeichnung := btrim(new.bezeichnung);
  return new;
end $$;
drop trigger if exists kal_source_pruefen on public.calendar_sources;
create trigger kal_source_pruefen before insert or update on public.calendar_sources for each row execute function private.kal_source_pruefen();

-- "Details nur fuer mich" ausgeschaltet: die gespeicherten Titel sofort loeschen
create or replace function private.kal_source_details_aus() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.mit_details and not new.mit_details then delete from public.calendar_events_private where source_id = new.id; end if;
  return null;
end $$;
drop trigger if exists kal_source_details_aus on public.calendar_sources;
create trigger kal_source_details_aus after update on public.calendar_sources for each row execute function private.kal_source_details_aus();

-- Quelle weg (Verknuepfung loesen, Widerruf, Konto-Loeschung per Kaskade): zugehoeriges Vault-Secret loeschen.
-- Einziger Zweck dieser security-definer-Funktion.
create or replace function private.kal_source_secret_weg() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.secret_id is not null then delete from vault.secrets where id = old.secret_id; end if;
  return null;
end $$;
drop trigger if exists kal_source_secret_weg on public.calendar_sources;
create trigger kal_source_secret_weg after delete on public.calendar_sources for each row execute function private.kal_source_secret_weg();

-- ---------------------------------------------------------------- Trigger: Zeitbloecke
-- Besitzer immer aus der Quelle, nach aussen auf 15 Minuten runden. Aus dem Browser nur im Fenster -14/+60 Tage
-- und hoechstens 3000 Bloecke je Nutzer.
create or replace function private.kal_block_pruefen() returns trigger language plpgsql set search_path = '' as $$
declare owner uuid;
begin
  select s.user_id into owner from public.calendar_sources s where s.id = new.source_id;
  if owner is null then raise exception 'not_found'; end if;
  new.user_id := owner;
  new.start_at := private.kal_floor15(new.start_at);
  new.end_at := private.kal_ceil15(new.end_at);
  if private.kal_browser() then
    if new.end_at <= now() - interval '14 days' or new.start_at >= now() + interval '60 days' then raise exception 'ausserhalb_fenster'; end if;
    if (select count(*) from public.busy_blocks b where b.user_id = owner) >= 3000 then raise exception 'too_many'; end if;
  end if;
  return new;
end $$;
drop trigger if exists kal_block_pruefen on public.busy_blocks;
create trigger kal_block_pruefen before insert or update on public.busy_blocks for each row execute function private.kal_block_pruefen();

-- ---------------------------------------------------------------- Stundenplan
create or replace function private.kal_regel_pruefen() returns trigger language plpgsql set search_path = '' as $$
declare q_user uuid; q_art text;
begin
  if tg_op = 'UPDATE' and new.source_id is distinct from old.source_id then raise exception 'unveraenderlich'; end if;
  select s.user_id, s.art into q_user, q_art from public.calendar_sources s where s.id = new.source_id;
  if q_user is null then raise exception 'not_found'; end if;
  if q_art <> 'stundenplan' then raise exception 'invalid' using detail = 'nur fuer Quellen der Art stundenplan'; end if;
  new.user_id := q_user;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.zeitzone) then raise exception 'invalid' using detail = 'zeitzone'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.timetable_rules r where r.source_id = new.source_id) >= 100 then raise exception 'too_many'; end if;
  return new;
end $$;
drop trigger if exists kal_regel_pruefen on public.timetable_rules;
create trigger kal_regel_pruefen before insert or update on public.timetable_rules for each row execute function private.kal_regel_pruefen();

-- Regeln in busy_blocks ausrollen: heute-14 bis heute+60 Tage (Ortsdatum Europe/Berlin), Uhrzeit in der Zeitzone der Regel,
-- dadurch korrekt ueber Sommer-/Winterzeit. Die Bloecke einer Stundenplan-Quelle werden immer komplett neu erzeugt.
-- p_heute nur fuer Tests (z. B. Fenster ueber die Zeitumstellung); sonst das heutige Datum in Berlin.
drop function if exists private.kal_stundenplan_ausrollen(uuid);
create or replace function private.kal_stundenplan_ausrollen(p_source uuid default null, p_heute date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare heute date := coalesce(p_heute, private.kal_heute()); n integer;
begin
  delete from public.busy_blocks b using public.calendar_sources s
    where b.source_id = s.id and s.art = 'stundenplan' and (p_source is null or s.id = p_source);
  insert into public.busy_blocks (user_id, source_id, start_at, end_at, ganztags)
    select s.user_id, s.id, (g.d::date + r.start_zeit) at time zone r.zeitzone, (g.d::date + r.end_zeit) at time zone r.zeitzone, false
    from public.calendar_sources s
    join public.timetable_rules r on r.source_id = s.id
    cross join lateral generate_series(greatest(r.gueltig_von, heute - 14)::timestamp, least(r.gueltig_bis, heute + 60)::timestamp, interval '1 day') g(d)
    where s.art = 'stundenplan' and (p_source is null or s.id = p_source) and extract(isodow from g.d) = r.wochentag;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function private.kal_regel_ausrollen() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.kal_stundenplan_ausrollen(case when tg_op = 'DELETE' then old.source_id else new.source_id end);
  if tg_op = 'UPDATE' and new.source_id is distinct from old.source_id then perform private.kal_stundenplan_ausrollen(old.source_id); end if;
  return null;
end $$;
drop trigger if exists kal_regel_ausrollen on public.timetable_rules;
create trigger kal_regel_ausrollen after insert or update or delete on public.timetable_rules for each row execute function private.kal_regel_ausrollen();

-- ---------------------------------------------------------------- Trigger: Termin-Details
-- Besitzer aus der Quelle; nur wenn die Quelle "Details nur fuer mich" an hat und die Einwilligung aktiv ist (auch fuer service_role).
create or replace function private.kal_termin_pruefen() returns trigger language plpgsql set search_path = '' as $$
declare q_user uuid; q_details boolean;
begin
  select s.user_id, s.mit_details into q_user, q_details from public.calendar_sources s where s.id = new.source_id;
  if q_user is null then raise exception 'not_found'; end if;
  if not q_details or not private.kal_einwilligung_aktiv(q_user, 'details_fuer_mich') then raise exception 'einwilligung_fehlt' using detail = 'details_fuer_mich'; end if;
  new.user_id := q_user;
  return new;
end $$;
drop trigger if exists kal_termin_pruefen on public.calendar_events_private;
create trigger kal_termin_pruefen before insert or update on public.calendar_events_private for each row execute function private.kal_termin_pruefen();

-- ---------------------------------------------------------------- Frei/Belegt fuer andere
-- Ist p_user zwischen p_from und p_to laut importierten Bloecken belegt, so wie p_viewer es sehen darf?
-- Nur mit Gruppe (p_group): ohne Gruppe zaehlen importierte Bloecke nie (altes Verhalten fuer alte Aufrufe).
-- Fuer sich selbst zaehlen alle eigenen Quellen. Fuer andere nur Quellen mit sichtbar_fuer_andere (nicht pausiert), aktive
-- Einwilligung 'andere_sehen_belegt', beide Mitglied genau dieser Gruppe und deren Gruppen-Schalter an.
create or replace function private.kal_import_belegt(p_user uuid, p_viewer uuid, p_from timestamptz, p_to timestamptz, p_group uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_group is null then false
    when p_user = p_viewer then
      exists (select 1 from public.busy_blocks b where b.user_id = p_user and b.start_at < p_to and b.end_at > p_from)
    else
      private.kal_einwilligung_aktiv(p_user, 'andere_sehen_belegt')
      and exists (select 1 from public.busy_blocks b join public.calendar_sources q on q.id = b.source_id
        where b.user_id = p_user and q.sichtbar_fuer_andere and q.status <> 'pausiert' and b.start_at < p_to and b.end_at > p_from)
      and exists (select 1 from public.grp_members x join public.grp_members y on y.group_id = x.group_id
        where x.user_id = p_user and y.user_id = p_viewer and x.status = 'member' and y.status = 'member'
          and x.group_id = p_group and private.kal_gruppe_an(p_user, x.group_id))
    end;
$$;

-- grp_busy (Zusagen, private Blocker) plus importierte Bloecke nach denselben Regeln wie busy_fuer_gruppe
create or replace function private.grp_busy_in(p_user uuid, p_from timestamptz, p_to timestamptz, p_skip uuid, p_group uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.grp_busy(p_user, p_from, p_to, p_skip) or private.kal_import_belegt(p_user, auth.uid(), p_from, p_to, p_group);
$$;

-- Zusammengefuehrte Belegt-Spannen aller angenommenen Mitglieder einer Gruppe (Aufrufer muss Mitglied sein, Fenster <= 62 Tage).
-- Quellen: importierte Bloecke (Regeln wie oben) und die privaten Blocker aus gruppen_kalender, diese nur, wenn der Besitzer
-- sie in genau dieser Gruppe ausdruecklich zeigt (private.kal_blocker_an; ohne Schalter bleibt es bei frei/belegt beim Erwaehnen).
-- Keine Quelle, keine Art, kein Titel. Ueberlappende und aneinanderstossende Spannen werden je Person zusammengefuehrt.
create or replace function private.rpc_busy_fuer_gruppe(p_gruppe uuid, p_von timestamptz, p_bis timestamptz)
returns table (user_id uuid, start_at timestamptz, end_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_gruppe is null or not private.grp_is_member(p_gruppe, me) then raise exception 'no_access'; end if;
  if p_von is null or p_bis is null or p_bis <= p_von or p_bis - p_von > interval '62 days' then raise exception 'invalid'; end if;
  return query
  with mitglieder as (
    select m.user_id as u from public.grp_members m where m.group_id = p_gruppe and m.status = 'member'
  ), roh as (
    select b.user_id as u, private.kal_floor15(b.start_at) as s, private.kal_ceil15(b.end_at) as e
    from public.busy_blocks b
    join mitglieder mm on mm.u = b.user_id
    join public.calendar_sources q on q.id = b.source_id
    where q.sichtbar_fuer_andere and q.status <> 'pausiert' and b.start_at < p_bis and b.end_at > p_von
      and private.kal_einwilligung_aktiv(b.user_id, 'andere_sehen_belegt') and private.kal_gruppe_an(b.user_id, p_gruppe)
    union all
    select pb.owner, private.kal_floor15(pb.starts_at), private.kal_ceil15(private.grp_end(pb.starts_at, pb.ends_at, pb.all_day))
    from public.grp_private_blocks pb
    join mitglieder mm on mm.u = pb.owner
    where pb.starts_at < p_bis and private.grp_end(pb.starts_at, pb.ends_at, pb.all_day) > p_von
      and private.kal_blocker_an(pb.owner, p_gruppe)
  ), sortiert as (
    select r.u, r.s, r.e, max(r.e) over (partition by r.u order by r.s, r.e rows between unbounded preceding and 1 preceding) as bis_dahin
    from roh r
  ), inseln as (
    select x.u, x.s, x.e, sum(case when x.bis_dahin is null or x.s > x.bis_dahin then 1 else 0 end) over (partition by x.u order by x.s, x.e) as insel
    from sortiert x
  )
  select i.u, min(i.s), max(i.e) from inseln i group by i.u, i.insel order by 1, 2;
end $$;

-- @Erwaehnungen und "Termin finden" nehmen die importierten Bloecke mit (nur nach den Regeln oben, nie mit Titel).
-- grp_availability bekommt die Gruppe als optionalen 5. Parameter (alte Seite ohne Gruppe: keine importierten Bloecke,
-- genau wie bisher). Signatur aendert sich, deshalb drop + create.
drop function if exists public.grp_availability(uuid[], timestamptz, timestamptz, uuid);
create or replace function public.grp_availability(p_users uuid[], p_from timestamptz, p_to timestamptz, p_skip_event uuid default null, p_group uuid default null)
returns table (user_id uuid, busy boolean) language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_to <= p_from or p_to - p_from > interval '32 days' then raise exception 'invalid'; end if;
  if p_group is not null and not private.grp_is_member(p_group, me) then raise exception 'no_access'; end if;
  return query select u, private.grp_busy_in(u, p_from, p_to, p_skip_event, p_group)
    from unnest(p_users[1:60]) u
    where u = me or (case when p_group is null then private.grp_share_group(me, u) else private.grp_is_member(p_group, u) end);
end $$;

create or replace function public.grp_event_detail(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); e public.grp_events;
begin
  select * into e from public.grp_events where id = p_event;
  if not found or not private.grp_is_member(e.group_id, me) then raise exception 'no_access'; end if;
  return private.grp_event_json(e, me) || jsonb_build_object(
    'group', (select jsonb_build_object('id', g.id, 'name', g.name, 'emoji', g.emoji) from public.grp_groups g where g.id = e.group_id),
    'creator', private.grp_person(e.created_by),
    'rsvps', public.grp_event_rsvps(p_event),
    'mentions', coalesce((select jsonb_agg(private.grp_person(x.user_id) || jsonb_build_object('answer', x.answer,
        'busy', case when e.status = 'fest' then private.grp_busy_in(x.user_id, e.starts_at, private.grp_end(e.starts_at, e.ends_at, e.all_day), e.id, e.group_id) end))
      from public.grp_event_mentions x where x.event_id = e.id), '[]'::jsonb),
    'slot_list', case when e.status = 'abstimmung' then coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'starts_at', s.starts_at,
        'ends_at', s.ends_at, 'all_day', s.all_day,
        'votes', coalesce((select jsonb_agg(private.grp_person(v.user_id) || jsonb_build_object('answer', v.answer))
          from public.grp_slot_votes v where v.slot_id = s.id
            and private.grp_is_member(e.group_id, v.user_id)), '[]'::jsonb),
        'my', (select v.answer from public.grp_slot_votes v where v.slot_id = s.id and v.user_id = me),
        -- wer laut Kalender frei waere (alle Mitglieder)
        'free', (select count(*) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'
          and not private.grp_busy_in(m.user_id, s.starts_at, private.grp_end(s.starts_at, s.ends_at, s.all_day), e.id, e.group_id)),
        'busy_ids', coalesce((select jsonb_agg(m.user_id) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'
          and private.grp_busy_in(m.user_id, s.starts_at, private.grp_end(s.starts_at, s.ends_at, s.all_day), e.id, e.group_id)), '[]'::jsonb))
      order by s.starts_at) from public.grp_slots s where s.event_id = e.id), '[]'::jsonb) end,
    'members', (select count(*) from public.grp_members m where m.group_id = e.group_id and m.status = 'member'));
end $$;

-- ---------------------------------------------------------------- RPCs fuer den Besitzer
-- Einwilligung erteilen (p_ab16 muss true sein) oder widerrufen. 'details_fuer_mich' und 'andere_sehen_belegt' setzen 'import' voraus.
-- Widerruf von 'import' loescht alle Quellen; solange Google/Microsoft verknuepft sind, erst ueber die Edge Function loesen.
create or replace function private.rpc_kalender_einwilligung(p_art text, p_erteilen boolean, p_ab16 boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_art is null or p_art not in ('import','details_fuer_mich','andere_sehen_belegt') then raise exception 'invalid'; end if;
  if coalesce(p_erteilen, false) then
    if not coalesce(p_ab16, false) then raise exception 'ab16_fehlt'; end if;
    if p_art <> 'import' and not private.kal_einwilligung_aktiv(me, 'import') then raise exception 'einwilligung_fehlt' using detail = 'import'; end if;
    insert into public.calendar_consents (user_id, art, ab16_bestaetigt, erteilt_am, widerrufen_am) values (me, p_art, true, now(), null)
      on conflict (user_id, art) do update set ab16_bestaetigt = true, erteilt_am = now(), widerrufen_am = null;
  else
    if p_art = 'import' and exists (select 1 from public.calendar_sources s where s.user_id = me and s.art in ('google','microsoft') and s.secret_id is not null) then
      raise exception 'ueber_edge_function'; end if;
    -- mit 'import' fallen auch die beiden anderen weg (sie setzen 'import' voraus)
    update public.calendar_consents set widerrufen_am = now()
      where user_id = me and widerrufen_am is null and (art = p_art or p_art = 'import');
  end if;
  return coalesce((select jsonb_object_agg(c.art, jsonb_build_object('aktiv', c.ab16_bestaetigt and c.widerrufen_am is null,
      'erteilt_am', c.erteilt_am, 'widerrufen_am', c.widerrufen_am)) from public.calendar_consents c where c.user_id = me), '{}'::jsonb);
end $$;

-- Schalter pro Gruppe: "in dieser Gruppe belegt zeigen"
create or replace function private.rpc_kalender_gruppe_sichtbar(p_gruppe uuid, p_sichtbar boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not private.grp_is_member(p_gruppe, me) then raise exception 'no_access'; end if;
  insert into public.calendar_group_visibility (user_id, gruppe_id, sichtbar) values (me, p_gruppe, coalesce(p_sichtbar, true))
    on conflict (user_id, gruppe_id) do update set sichtbar = excluded.sichtbar;
end $$;

-- Schalter pro Gruppe: "private Eintraege als Zeitspanne zeigen" (Standard aus, braucht 'andere_sehen_belegt')
create or replace function private.rpc_kalender_gruppe_blocker(p_gruppe uuid, p_an boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not private.grp_is_member(p_gruppe, me) then raise exception 'no_access'; end if;
  if coalesce(p_an, false) and not private.kal_einwilligung_aktiv(me, 'andere_sehen_belegt') then
    raise exception 'einwilligung_fehlt' using detail = 'andere_sehen_belegt'; end if;
  insert into public.calendar_group_visibility (user_id, gruppe_id, private_blocker_zeigen) values (me, p_gruppe, coalesce(p_an, false))
    on conflict (user_id, gruppe_id) do update set private_blocker_zeigen = excluded.private_blocker_zeigen;
end $$;

-- Verknuepfung loesen: Quelle loeschen; Bloecke, Regeln und Details per Kaskade, Vault-Secret per Trigger.
create or replace function private.rpc_kalender_quelle_loesen(p_source uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); q public.calendar_sources;
begin
  select * into q from public.calendar_sources where id = p_source and user_id = me;
  if me is null or not found then raise exception 'not_found'; end if;
  -- Google/Microsoft: Token zuerst beim Anbieter widerrufen (Edge Function der Abschnitte 4/5), die loescht danach selbst
  if q.art in ('google','microsoft') and q.secret_id is not null then raise exception 'ueber_edge_function'; end if;
  delete from public.calendar_sources where id = p_source;
end $$;

-- Nur die Termin-Details loeschen (eine Quelle oder alle), Zeitbloecke bleiben. Liefert die Anzahl.
create or replace function private.rpc_kalender_details_loeschen(p_source uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n integer;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  delete from public.calendar_events_private where user_id = me and (p_source is null or source_id = p_source);
  get diagnostics n = row_count;
  return n;
end $$;

-- Auskunft (Art. 15/20): Quellen, Bloecke, Regeln, Einwilligungen und Gruppen-Schalter, ohne Titel/Ort (die liegen
-- verschluesselt vor; im Klartext liefert sie nur kalender-privat 'liste').
create or replace function private.rpc_kalender_meine_daten() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  return jsonb_build_object(
    'erstellt_am', now(),
    'einwilligungen', coalesce((select jsonb_agg(jsonb_build_object('art', c.art, 'ab16_bestaetigt', c.ab16_bestaetigt, 'erteilt_am', c.erteilt_am,
      'widerrufen_am', c.widerrufen_am) order by c.art) from public.calendar_consents c where c.user_id = me), '[]'::jsonb),
    'quellen', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'art', s.art, 'bezeichnung', s.bezeichnung, 'mit_details', s.mit_details,
      'status', s.status, 'last_sync_at', s.last_sync_at, 'sichtbar_fuer_andere', s.sichtbar_fuer_andere, 'created_at', s.created_at,
      'zugang_gespeichert', s.secret_id is not null) order by s.created_at) from public.calendar_sources s where s.user_id = me), '[]'::jsonb),
    'bloecke', coalesce((select jsonb_agg(jsonb_build_object('source_id', b.source_id, 'start_at', b.start_at, 'end_at', b.end_at, 'ganztags', b.ganztags)
      order by b.start_at) from public.busy_blocks b where b.user_id = me), '[]'::jsonb),
    'stundenplan', coalesce((select jsonb_agg(jsonb_build_object('source_id', r.source_id, 'wochentag', r.wochentag, 'start_zeit', r.start_zeit,
      'end_zeit', r.end_zeit, 'gueltig_von', r.gueltig_von, 'gueltig_bis', r.gueltig_bis, 'zeitzone', r.zeitzone)
      order by r.wochentag, r.start_zeit) from public.timetable_rules r where r.user_id = me), '[]'::jsonb),
    'termine_mit_details', (select count(*) from public.calendar_events_private t where t.user_id = me),
    'gruppen_schalter', coalesce((select jsonb_agg(jsonb_build_object('gruppe_id', v.gruppe_id, 'sichtbar', v.sichtbar, 'private_blocker_zeigen', v.private_blocker_zeigen))
      from public.calendar_group_visibility v where v.user_id = me), '[]'::jsonb));
end $$;


-- ---------------------------------------------------------------- Oeffentliche RPCs: schlanke security-invoker-Huellen
-- Die Arbeit machen die security-definer-Funktionen private.rpc_* (Schema private ist nicht ueber die API erreichbar,
-- so wie Supabase es empfiehlt); jede prueft selbst auth.uid() und die Mitgliedschaft.
create or replace function public.busy_fuer_gruppe(p_gruppe uuid, p_von timestamptz, p_bis timestamptz)
returns table (user_id uuid, start_at timestamptz, end_at timestamptz) language sql stable security invoker set search_path = '' as $$
  select * from private.rpc_busy_fuer_gruppe(p_gruppe, p_von, p_bis);
$$;
create or replace function public.kalender_einwilligung(p_art text, p_erteilen boolean, p_ab16 boolean default false) returns jsonb
language sql security invoker set search_path = '' as $$ select private.rpc_kalender_einwilligung(p_art, p_erteilen, p_ab16); $$;
create or replace function public.kalender_gruppe_sichtbar(p_gruppe uuid, p_sichtbar boolean) returns void
language sql security invoker set search_path = '' as $$ select private.rpc_kalender_gruppe_sichtbar(p_gruppe, p_sichtbar); $$;
create or replace function public.kalender_gruppe_blocker(p_gruppe uuid, p_an boolean) returns void
language sql security invoker set search_path = '' as $$ select private.rpc_kalender_gruppe_blocker(p_gruppe, p_an); $$;
create or replace function public.kalender_quelle_loesen(p_source uuid) returns void
language sql security invoker set search_path = '' as $$ select private.rpc_kalender_quelle_loesen(p_source); $$;
create or replace function public.kalender_details_loeschen(p_source uuid default null) returns integer
language sql security invoker set search_path = '' as $$ select private.rpc_kalender_details_loeschen(p_source); $$;
create or replace function public.kalender_meine_daten() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.rpc_kalender_meine_daten(); $$;

-- ---------------------------------------------------------------- Nur service_role (Edge Functions)
-- Token oder privaten Kalender-Link im Vault ablegen bzw. ersetzen und secret_id setzen.
create or replace function public.kalender_quelle_secret_setzen(p_source uuid, p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.calendar_sources; sid uuid; nm text := 'kalender_quelle_' || p_source::text;
begin
  select * into q from public.calendar_sources where id = p_source for update;
  if not found then raise exception 'not_found'; end if;
  if p_secret is null or char_length(p_secret) not between 1 and 8000 then raise exception 'invalid'; end if;
  if q.secret_id is not null and exists (select 1 from vault.secrets v where v.id = q.secret_id) then
    perform vault.update_secret(q.secret_id, p_secret);
  else
    delete from vault.secrets v where v.name = nm;
    sid := vault.create_secret(p_secret, nm, 'Kalender-Quelle: Zugang (Token oder privater Link). Nur service_role.');
    update public.calendar_sources set secret_id = sid where id = p_source;
  end if;
end $$;

create or replace function public.kalender_quelle_secret_lesen(p_source uuid) returns text
language sql stable security definer set search_path = '' as $$
  select d.decrypted_secret from public.calendar_sources s join vault.decrypted_secrets d on d.id = s.secret_id where s.id = p_source;
$$;

-- Alle Bloecke und Termin-Details einer Quelle atomar ersetzen. Nur das Fenster jetzt-14 Tage bis jetzt+60 Tage wird
-- uebernommen, Spannen ueber 14 Tage verworfen (die Edge Function teilt lange Termine vorher). Termine nur, wenn die Quelle
-- "Details nur fuer mich" an hat und die Einwilligung aktiv ist. p_blocks: [{start_at, end_at, ganztags}],
-- p_events: [{start_at, end_at, ganztags, titel_enc (Base64), ort_enc (Base64|null), schluessel_version}]
create or replace function public.kalender_quelle_ersetzen(p_source uuid, p_blocks jsonb, p_events jsonb default '[]'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.calendar_sources; nb integer := 0; ne integer := 0; details boolean;
begin
  select * into q from public.calendar_sources where id = p_source for update;
  if not found then raise exception 'not_found'; end if;
  if q.status = 'pausiert' then raise exception 'pausiert'; end if;
  if jsonb_typeof(coalesce(p_blocks, '[]'::jsonb)) <> 'array' or jsonb_typeof(coalesce(p_events, '[]'::jsonb)) <> 'array' then raise exception 'invalid'; end if;
  if jsonb_array_length(coalesce(p_blocks, '[]'::jsonb)) > 3000 or jsonb_array_length(coalesce(p_events, '[]'::jsonb)) > 3000 then raise exception 'too_many'; end if;
  details := q.mit_details and private.kal_einwilligung_aktiv(q.user_id, 'details_fuer_mich');
  delete from public.busy_blocks where source_id = p_source;
  delete from public.calendar_events_private where source_id = p_source;
  insert into public.busy_blocks (user_id, source_id, start_at, end_at, ganztags)
    select q.user_id, p_source, t.s, t.e, t.g from (
      select (x->>'start_at')::timestamptz s, (x->>'end_at')::timestamptz e, coalesce((x->>'ganztags')::boolean, false) g
      from jsonb_array_elements(coalesce(p_blocks, '[]'::jsonb)) x) t
    where t.e > t.s and t.e - t.s <= interval '14 days' and t.e > now() - interval '14 days' and t.s < now() + interval '60 days';
  get diagnostics nb = row_count;
  if details then
    insert into public.calendar_events_private (user_id, source_id, start_at, end_at, ganztags, titel_enc, ort_enc, schluessel_version)
      select q.user_id, p_source, t.s, t.e, t.g, t.ti, t.o, t.v from (
        select (x->>'start_at')::timestamptz s, (x->>'end_at')::timestamptz e, coalesce((x->>'ganztags')::boolean, false) g,
          decode(x->>'titel_enc', 'base64') ti, case when nullif(x->>'ort_enc', '') is null then null else decode(x->>'ort_enc', 'base64') end o,
          coalesce((x->>'schluessel_version')::smallint, 1::smallint) v
        from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) x) t
      where t.ti is not null and t.e > t.s and t.e - t.s <= interval '14 days' and t.e > now() - interval '14 days' and t.s < now() + interval '60 days';
    get diagnostics ne = row_count;
  end if;
  update public.calendar_sources set last_sync_at = now(), status = 'aktiv' where id = p_source;
  return jsonb_build_object('bloecke', nb, 'termine', ne, 'details', details);
end $$;

-- ---------------------------------------------------------------- Aufraeumen (taeglich 03:15 UTC)
create or replace function private.kalender_aufraeumen() returns jsonb language plpgsql security definer set search_path = '' as $$
declare a integer; b integer; c integer; d integer;
begin
  delete from public.busy_blocks where end_at < now() - interval '14 days';
  get diagnostics a = row_count;
  delete from public.calendar_events_private where end_at < now() - interval '7 days';
  get diagnostics b = row_count;
  delete from public.timetable_rules where gueltig_bis < private.kal_heute() - 14;
  get diagnostics c = row_count;
  d := private.kal_stundenplan_ausrollen(null);
  return jsonb_build_object('bloecke', a, 'termine', b, 'regeln', c, 'ausgerollt', d);
end $$;

do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'kalender-aufraeumen';
    perform cron.schedule('kalender-aufraeumen', '15 3 * * *', 'select private.kalender_aufraeumen()');
  else
    raise notice 'pg_cron fehlt: Job kalender-aufraeumen nicht angelegt';
  end if;
end $$;

-- ---------------------------------------------------------------- Ausfuehrungsrechte
do $$
declare f text;
begin
  foreach f in array array['busy_fuer_gruppe(uuid, timestamptz, timestamptz)', 'grp_availability(uuid[], timestamptz, timestamptz, uuid, uuid)',
    'grp_event_detail(uuid)', 'kalender_einwilligung(text, boolean, boolean)', 'kalender_gruppe_sichtbar(uuid, boolean)',
    'kalender_gruppe_blocker(uuid, boolean)', 'kalender_quelle_loesen(uuid)', 'kalender_details_loeschen(uuid)', 'kalender_meine_daten()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['kalender_quelle_secret_setzen(uuid, text)', 'kalender_quelle_secret_lesen(uuid)', 'kalender_quelle_ersetzen(uuid, jsonb, jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['kal_browser()', 'kal_einwilligung_aktiv(uuid, text)', 'kal_floor15(timestamptz)', 'kal_ceil15(timestamptz)', 'kal_heute()',
    'kal_gruppe_an(uuid, uuid)', 'kal_blocker_an(uuid, uuid)', 'kal_consent_widerruf()', 'kal_source_pruefen()', 'kal_source_details_aus()', 'kal_source_secret_weg()',
    'kal_block_pruefen()', 'kal_regel_pruefen()', 'kal_stundenplan_ausrollen(uuid, date)', 'kal_regel_ausrollen()', 'kal_termin_pruefen()',
    'kal_import_belegt(uuid, uuid, timestamptz, timestamptz, uuid)', 'grp_busy_in(uuid, timestamptz, timestamptz, uuid, uuid)', 'kalender_aufraeumen()'] loop
    execute format('revoke all on function private.%s from public, anon, authenticated', f);
  end loop;
  -- Arbeitsfunktionen der oeffentlichen Huellen: nur angemeldete Nutzer (ueber die Huelle)
  foreach f in array array['rpc_busy_fuer_gruppe(uuid, timestamptz, timestamptz)', 'rpc_kalender_einwilligung(text, boolean, boolean)',
    'rpc_kalender_gruppe_sichtbar(uuid, boolean)', 'rpc_kalender_gruppe_blocker(uuid, boolean)', 'rpc_kalender_quelle_loesen(uuid)', 'rpc_kalender_details_loeschen(uuid)', 'rpc_kalender_meine_daten()'] loop
    execute format('revoke all on function private.%s from public, anon', f);
    execute format('grant execute on function private.%s to authenticated', f);
  end loop;
end $$;
-- Von security-invoker-Triggern aufgerufen (Browser-Rolle) bzw. von service_role in den Triggern
grant execute on function private.kal_browser(), private.kal_einwilligung_aktiv(uuid, text), private.kal_floor15(timestamptz),
  private.kal_ceil15(timestamptz) to authenticated, service_role;
