-- Rueckweg zu 13_haushalt_preise_feinschliff.sql (getrennte Ansichten bleiben getrennt)
drop trigger if exists hh_view_beim_austritt on public.hh_members;
drop function if exists private.hh_view_beim_austritt();
create or replace function public.sc_price_queue(p_limit integer, p_owner uuid default null)
returns table (source text, ref text, variant text, lang text)
language sql stable security definer set search_path = '' as $$
  select k.source, k.ref, k.variant, min(k.lang)
  from public.sc_cards k
  left join public.sc_prices p on p.source = k.source and p.ref = k.ref and p.variant = k.variant
  where k.source in ('tcgdex', 'scryfall', 'ygoprodeck') and (p_owner is null or k.owner = p_owner)
    and (p.fetched_on is null or p.fetched_on <= current_date - interval '1 month')
  group by k.source, k.ref, k.variant, p.fetched_on
  order by p.fetched_on nulls first, k.source, k.ref
  limit greatest(0, least(p_limit, 500));
$$;
