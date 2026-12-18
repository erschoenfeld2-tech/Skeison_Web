-- Rueckweg zu 2_wl_preise.sql (vorher die alte Edge Function wl-price-check wieder einspielen ist nicht noetig)
begin;
select cron.schedule('wl-price-check', '*/5 5-6 * * *', $$select private.wl_sale_tick(false)$$);
drop function public.wl_price_history_list(uuid);
create or replace function public.wl_price_queue(p_limit integer default 40)
returns table (url text, currency text, price numeric) language sql stable security definer set search_path = '' as $$
  select i.url, min(i.currency), min(i.price) from public.wl_items i join public.wl_lists l on l.id = i.list_id
  where i.url is not null and i.price is not null and not i.received and not l.archived
  group by i.url
  having max(coalesce(i.price_checked_at, '-infinity')) < now() - interval '6 hours'
  order by max(coalesce(i.price_checked_at, '-infinity')) limit p_limit;
$$;
create or replace function public.wl_price_store(p_rows jsonb) returns integer language sql security definer set search_path = '' as $$
  with r as (select x->>'url' url, nullif(x->>'price', '')::numeric price, x->>'currency' cur from jsonb_array_elements(p_rows) x),
  u as (
    update public.wl_items i set price_now = case when r.price is not null and r.cur = i.currency then round(r.price, 2) end, price_checked_at = now()
    from r where i.url = r.url returning 1)
  select count(*)::int from u;
$$;
create or replace function private.wl_items_price_reset() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.url is distinct from old.url then new.price_now := null; new.price_checked_at := null; end if;
  return new;
end $$;
drop table public.wl_price_history;
drop table public.wl_price_links;
alter table public.wl_items drop column price_state;
commit;
