-- Rueckweg zu 1_wl_termine.sql (erst 2_wl_preise_rueckweg.sql ausfuehren)
begin;
select cron.unschedule('wl-term-remind');
-- alte Fassung der Angebots-Nachricht (ohne Einstellungen)
create or replace function private.wl_deal_notify(p_day date) returns integer language plpgsql security definer set search_path = '' as $$
declare s record; u record; n integer := 0; cnt integer; save numeric; people integer; top jsonb; v_tag text; v_body text;
begin
  select * into s from public.wl_sale_days where day = p_day and notify;
  if not found then return 0; end if;
  v_tag := 'deals-' || p_day;
  for u in select id from public.wl_profiles loop
    select count(*), coalesce(sum((d.price - d.price_now) * greatest(d.open_qty, 1)) filter (where d.currency = 'EUR'), 0), count(distinct d.owner_id)
      into cnt, save, people from private.wl_deal_items(u.id) d;
    continue when cnt = 0;
    select coalesce(jsonb_agg(x), '[]'::jsonb) into top from (
      select jsonb_build_object('title', d.title, 'owner', d.owner_name, 'pct', d.pct, 'list', d.list_id, 'price', d.price, 'now', d.price_now, 'currency', d.currency) x
      from private.wl_deal_items(u.id) d order by d.pct desc limit 3) t;
    v_body := 'Auf den Listen deiner Freunde und Bekannten ' || case when cnt = 1 then 'ist gerade 1 Wunsch' else 'sind gerade ' || cnt || ' Wünsche' end
      || ' reduziert' || case when save > 0 then '. Du kannst bis zu ' || private.wl_eur(save) || ' sparen.' else '.' end;
    insert into public.wl_notices as w (user_id, tag, kind, title, body, href, data)
      values (u.id, v_tag, 'deals', s.emoji || ' ' || s.title, v_body, './?seite=angebote',
        jsonb_build_object('count', cnt, 'save', round(save, 2), 'people', people, 'day', p_day, 'top', top))
      on conflict (user_id, tag) do update set body = excluded.body, data = excluded.data, title = excluded.title;
    n := n + 1;
  end loop;
  return n;
end $$;
drop function private.wl_term_remind(date);
drop function public.wl_term_steam(jsonb);
drop function private.wl_sale_active(date);
drop function public.wl_term_delete(date);
drop function public.wl_term_save(date, date, date, text, text, text, integer, integer, boolean);
drop function public.wl_prefs_save(boolean, boolean, boolean);
drop table public.wl_prefs;
delete from public.wl_notices where kind = 'termin';
delete from public.wl_sale_days where day in ('2026-12-17', '2026-12-24') or day >= '2027-01-01';
alter table public.wl_sale_days drop constraint wl_sale_days_ende, drop column end_day, drop column lead_days, drop column tail_days,
  drop column kind, drop column offen, drop column quelle;
commit;
