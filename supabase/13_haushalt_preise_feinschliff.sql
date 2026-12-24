-- Zwei kleine Korrekturen. Mehrfach ausfuehrbar. Rueckweg: 13_haushalt_preise_feinschliff_rueckweg.sql

-- 1. Haushalt: Wer den Haushalt verlaesst oder entfernt wird, dessen gekoppelte Wohnzimmer-Ansichten sind sofort getrennt.
--    Ueber einen Ausloeser, damit jeder Weg aus hh_members zaehlt (auch geloeschte Konten).
create or replace function private.hh_view_beim_austritt() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.hh_view_devices set revoked_at = now()
    where household_id = old.household_id and created_by = old.user_id and revoked_at is null;
  return old;
end $$;
revoke all on function private.hh_view_beim_austritt() from public, anon, authenticated;
-- before delete: bei einem geloeschten Konto ist created_by dann noch gesetzt
drop trigger if exists hh_view_beim_austritt on public.hh_members;
create trigger hh_view_beim_austritt before delete on public.hh_members
  for each row execute function private.hh_view_beim_austritt();
-- Altbestand: Ansichten von Leuten, die schon weg sind
update public.hh_view_devices d set revoked_at = now()
  where d.revoked_at is null and not exists (
    select 1 from public.hh_members m where m.household_id = d.household_id and m.user_id = d.created_by);

-- 2. Games: Der Monatslauf (p_owner null) erneuert alle Preise, die vor diesem Monat geholt wurden. Bisher zaehlte
--    "aelter als ein Monat"; Preise von Mitte Dezember waeren so am 1. bis 3. Januar uebersprungen worden.
--    Abruf auf Anfrage eines Nutzers bleibt bei einem Monat.
create or replace function public.sc_price_queue(p_limit integer, p_owner uuid default null)
returns table (source text, ref text, variant text, lang text)
language sql stable security definer set search_path = '' as $$
  select k.source, k.ref, k.variant, min(k.lang)
  from public.sc_cards k
  left join public.sc_prices p on p.source = k.source and p.ref = k.ref and p.variant = k.variant
  where k.source in ('tcgdex', 'scryfall', 'ygoprodeck') and (p_owner is null or k.owner = p_owner)
    and (p.fetched_on is null
      or (p_owner is null and p.fetched_on < date_trunc('month', current_date)::date)
      or (p_owner is not null and p.fetched_on <= current_date - interval '1 month'))
  group by k.source, k.ref, k.variant, p.fetched_on
  order by p.fetched_on nulls first, k.source, k.ref
  limit greatest(0, least(p_limit, 500));
$$;
revoke all on function public.sc_price_queue(integer, uuid) from public, anon, authenticated;
grant execute on function public.sc_price_queue(integer, uuid) to service_role;
