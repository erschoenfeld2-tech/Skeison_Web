-- Rueckblicke ohne API-Schluessel: Warteschlange fuer den Worker auf dem Server-PC (wie der 3D-Druck).
-- Nach rb_rueckblicke.sql einspielen.
--   Seite --rb-auslesen--> rb_auftrag (wartet) <--rb_auftrag_holen / rb_auftrag_fertig-- tools/rb-worker.js (Server-PC)
--   Seite fragt alle paar Sekunden rb_auftrag_status(id), bis der Vorschlag da ist.
-- Der Worker liest die Bilder mit dem dort angemeldeten Claude Code (Abo, kein API-Schluessel) und schreibt den
-- fertigen Vorschlag zurueck. Gespeichert wird weiterhin erst nach "Uebernehmen" (rb_speichern).
-- Scheitert das Auslesen am Dienst, gibt rb_auftrag_fertig den Scan zurueck (zaehlt nicht).

create table public.rb_auftrag (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.wl_profiles on delete cascade,
  scan_id bigint references public.rb_scan on delete set null,
  pfade text[] not null check (cardinality(pfade) between 1 and 6),
  status text not null default 'wartet' check (status in ('wartet', 'laeuft', 'fertig', 'fehler')),
  vorschlag jsonb,
  fehler text check (fehler is null or fehler in ('upstream', 'refusal', 'not_found', 'too_big', 'offline', 'timeout')),
  erstellt timestamptz not null default now(),
  gestartet timestamptz,
  fertig timestamptz
);
create index rb_auftrag_wartet on public.rb_auftrag (erstellt) where status = 'wartet';
create index rb_auftrag_user on public.rb_auftrag (user_id, erstellt desc);

-- Lebenszeichen des Workers (eine Zeile); rb-auslesen nimmt nur Auftraege an, wenn er in den letzten 3 Minuten da war
create table public.rb_worker (
  id int primary key default 1 check (id = 1),
  gesehen timestamptz not null default now(),
  info jsonb not null default '{}'::jsonb
);

alter table public.rb_auftrag enable row level security;
alter table public.rb_worker enable row level security;
revoke all on public.rb_auftrag, public.rb_worker from anon, authenticated;
-- keine Policies: gelesen wird nur ueber rb_auftrag_status, geschrieben nur mit Service-Role

-- Liegengebliebenes beenden: wartet laenger als 15 min oder laeuft laenger als 10 min -> fehler (Scan zurueck)
create function private.rb_auftrag_aufraeumen() returns void language plpgsql security definer set search_path = '' as $$
declare a record;
begin
  for a in update public.rb_auftrag set status = 'fehler', fehler = 'timeout', fertig = now()
    where (status = 'wartet' and erstellt < now() - interval '15 minutes') or (status = 'laeuft' and gestartet < now() - interval '10 minutes')
    returning scan_id
  loop
    if a.scan_id is not null then delete from public.rb_scan where id = a.scan_id; end if;
  end loop;
  -- fertige Auftraege nach 7 Tagen weg (die Bilder bleiben, die gehoeren dem Rueckblick oder raeumt rb-auslesen auf)
  delete from public.rb_auftrag where status in ('fertig', 'fehler') and erstellt < now() - interval '7 days';
end $$;

-- Ist der Worker gerade da?
create function private.rb_worker_da() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rb_worker where gesehen > now() - interval '3 minutes');
$$;

-- rb-auslesen (Service-Role): Auftrag anlegen; der Scan ist schon gebucht
create function public.rb_auftrag_neu(p_user uuid, p_scan bigint, p_pfade text[]) returns uuid language plpgsql security definer set search_path = '' as $$
declare aid uuid;
begin
  perform private.rb_auftrag_aufraeumen();
  insert into public.rb_auftrag (user_id, scan_id, pfade) values (p_user, p_scan, p_pfade) returning id into aid;
  return aid;
end $$;

-- Worker: Lebenszeichen (jede Minute), dabei Liegengebliebenes aufraeumen
create function public.rb_worker_puls(p_info jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.rb_worker (id, gesehen, info) values (1, now(), coalesce(p_info, '{}'::jsonb))
    on conflict (id) do update set gesehen = now(), info = excluded.info;
  perform private.rb_auftrag_aufraeumen();
end $$;

-- Worker beim Start: was noch "laeuft", war ein abgebrochener Lauf -> wieder in die Warteschlange
create function public.rb_worker_neustart() returns int language sql security definer set search_path = '' as $$
  with x as (update public.rb_auftrag set status = 'wartet', gestartet = null where status = 'laeuft' returning 1) select count(*)::int from x;
$$;

-- Worker: aeltesten wartenden Auftrag nehmen (oder null)
create function public.rb_auftrag_holen() returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.rb_auftrag;
begin
  select * into a from public.rb_auftrag where status = 'wartet' order by erstellt limit 1 for update skip locked;
  if a.id is null then return null; end if;
  update public.rb_auftrag set status = 'laeuft', gestartet = now() where id = a.id;
  return jsonb_build_object('id', a.id, 'user_id', a.user_id, 'pfade', to_jsonb(a.pfade));
end $$;

-- Worker: Ergebnis. Mit p_fehler 'upstream', 'not_found', 'too_big' oder 'timeout' wird der Scan zurueckgegeben;
-- bei 'refusal' und bei einem Vorschlag (auch "nicht erkannt") bleibt er gezaehlt.
create function public.rb_auftrag_fertig(p_id uuid, p_vorschlag jsonb, p_fehler text) returns void language plpgsql security definer set search_path = '' as $$
declare s bigint;
begin
  update public.rb_auftrag set status = case when p_fehler is null then 'fertig' else 'fehler' end,
    vorschlag = case when p_fehler is null then p_vorschlag end, fehler = p_fehler, fertig = now()
    where id = p_id and status = 'laeuft' returning scan_id into s;
  if p_fehler is not null and p_fehler <> 'refusal' and s is not null then
    delete from public.rb_scan where id = s;
  end if;
end $$;

-- Seite: Stand eines eigenen Auftrags. { status, vorschlag?, fehler?, platz? (in der Warteschlange), scans }
create function public.rb_auftrag_status(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); a public.rb_auftrag;
begin
  if me is null then raise exception 'unauthorized'; end if;
  perform private.rb_auftrag_aufraeumen();
  select * into a from public.rb_auftrag where id = p_id and user_id = me;
  if a.id is null then raise exception 'not_found'; end if;
  return jsonb_build_object('status', a.status, 'vorschlag', a.vorschlag, 'fehler', a.fehler,
    'platz', case when a.status = 'wartet' then (select count(*) from public.rb_auftrag w where w.status in ('wartet', 'laeuft') and w.erstellt <= a.erstellt) end,
    'worker', private.rb_worker_da(),
    'scans', jsonb_build_object('limit', 10, 'genutzt', (select count(*) from public.rb_scan s where s.user_id = me and s.jahr = private.rb_jahr())));
end $$;

revoke all on function private.rb_auftrag_aufraeumen(), private.rb_worker_da() from public, anon, authenticated;
grant execute on function private.rb_worker_da() to service_role;
revoke all on function public.rb_auftrag_neu(uuid, bigint, text[]), public.rb_worker_puls(jsonb), public.rb_worker_neustart(),
  public.rb_auftrag_holen(), public.rb_auftrag_fertig(uuid, jsonb, text), public.rb_auftrag_status(uuid) from public, anon, authenticated;
grant execute on function public.rb_auftrag_neu(uuid, bigint, text[]), public.rb_worker_puls(jsonb), public.rb_worker_neustart(),
  public.rb_auftrag_holen(), public.rb_auftrag_fertig(uuid, jsonb, text) to service_role;
grant execute on function public.rb_auftrag_status(uuid) to authenticated;

-- rb-auslesen fragt vor dem Buchen, ob der Worker da ist
create function public.rb_worker_bereit() returns boolean language sql stable security definer set search_path = '' as $$
  select private.rb_worker_da();
$$;
revoke all on function public.rb_worker_bereit() from public, anon, authenticated;
grant execute on function public.rb_worker_bereit() to service_role;
