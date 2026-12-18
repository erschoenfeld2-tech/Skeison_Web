-- Malochcraft 4: Verlaeufe zu allen Statistiken und Pfad zur Weltkarte. Braucht malochcraft_stats.sql (Token des Collectors).
-- Additiv, mehrfach ausfuehrbar. Rueckweg: malochcraft_zeitreihe_rueckweg.sql.
-- mc_zeitreihe: je Statistik und Stunde nur die Werte, die sich geaendert haben ({uuid: Gesamtwert}).
-- mc_karte: Ordner der vorgerenderten Karte; den Pfad bekommt nur, wer angemeldet ist.

create table if not exists public.mc_zeitreihe (
  seite text not null check (seite ~ '^[a-z0-9-]{2,40}$'),
  schluessel text not null check (length(schluessel) between 1 and 120),
  zeit timestamptz not null,
  werte jsonb not null check (jsonb_typeof(werte) = 'object'),
  primary key (seite, schluessel, zeit)
);
alter table public.mc_zeitreihe enable row level security;
revoke all on public.mc_zeitreihe from anon, authenticated;

create table if not exists public.mc_karte (
  seite text primary key check (seite ~ '^[a-z0-9-]{2,40}$'),
  pfad text not null check (pfad ~ '^/[a-z0-9-]{8,80}/$')
);
alter table public.mc_karte enable row level security;
revoke all on public.mc_karte from anon, authenticated;

create or replace function public.mc_zeitreihe_schreiben(p_seite text, p_token text, p_zeit timestamptz, p_werte jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare h text; n int; grenze timestamptz := date_trunc('day', now() - interval '14 days');
begin
  select hash into h from private.mc_stats_token where seite = p_seite;
  if h is null or p_token is null or length(p_token) < 24 or encode(sha256(convert_to(p_token, 'UTF8')), 'hex') <> h then
    raise exception 'token_falsch' using errcode = '42501';
  end if;
  if p_werte is null or jsonb_typeof(p_werte) <> 'object' or p_zeit is null or p_zeit > now() + interval '1 hour' then raise exception 'ungueltig'; end if;
  if pg_column_size(p_werte) > 3000000 then raise exception 'zu_gross'; end if;
  insert into public.mc_zeitreihe (seite, schluessel, zeit, werte)
    select p_seite, e.key, p_zeit, e.value from jsonb_each(p_werte) e where jsonb_typeof(e.value) = 'object' and length(e.key) between 1 and 120
    on conflict (seite, schluessel, zeit) do update set werte = public.mc_zeitreihe.werte || excluded.werte;
  get diagnostics n = row_count;
  -- aelter als 14 Tage: je Statistik nur noch ein Punkt pro Tag (spaetere Werte gewinnen)
  with doppelt as (
    select schluessel, date_trunc('day', zeit) as tag from public.mc_zeitreihe
    where seite = p_seite and zeit < grenze group by 1, 2 having count(*) > 1
  ), weg as (
    delete from public.mc_zeitreihe z using doppelt d
    where z.seite = p_seite and z.schluessel = d.schluessel and z.zeit < grenze and date_trunc('day', z.zeit) = d.tag
    returning z.schluessel, z.zeit, z.werte
  )
  insert into public.mc_zeitreihe (seite, schluessel, zeit, werte)
    select p_seite, w.schluessel, max(w.zeit), jsonb_object_agg(e.key, e.value order by w.zeit)
    from weg w, jsonb_each(w.werte) e group by w.schluessel, date_trunc('day', w.zeit)
    on conflict (seite, schluessel, zeit) do update set werte = excluded.werte;
  return n;
end $$;

create or replace function public.mc_zeitreihe_lesen(p_seite text, p_schluessel text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(z.schluessel, floor(extract(epoch from z.zeit))::bigint, z.werte) order by z.zeit), '[]'::jsonb)
  from public.mc_zeitreihe z
  where z.seite = p_seite and z.schluessel = any (p_schluessel[1:40]);
$$;

create or replace function public.mc_karte_pfad(p_seite text) returns text language sql stable security definer set search_path = '' as $$
  select pfad from public.mc_karte where seite = p_seite and auth.uid() is not null;
$$;

revoke all on function public.mc_zeitreihe_schreiben(text, text, timestamptz, jsonb), public.mc_zeitreihe_lesen(text, text[]), public.mc_karte_pfad(text) from public, anon, authenticated;
grant execute on function public.mc_zeitreihe_lesen(text, text[]) to anon, authenticated;
-- Der Collector hat kein Konto: Schreiben ist fuer anon freigegeben, geschuetzt durch den Token
grant execute on function public.mc_zeitreihe_schreiben(text, text, timestamptz, jsonb) to anon;
grant execute on function public.mc_karte_pfad(text) to authenticated;
