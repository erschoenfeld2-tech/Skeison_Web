-- Tests zu 1_wl_termine.sql und 2_wl_preise.sql. Laeuft in einer Transaktion und rollt zurueck.
begin;
do $$
declare anna uuid; ben uuid; lst uuid; it uuid; n integer;
  u constant text := 'https://shop.example/preis-test';
begin
  select id into anna from auth.users where email = 'anna@skeison.test';
  select id into ben from auth.users where email = 'eric@skeison.test';
  update public.wl_sale_days set offen = true where day <= current_date and coalesce(end_day, day) >= current_date;   -- laufende Aktion fuer den Test ausblenden
  insert into public.wl_lists (owner, title, visibility) values (anna, 'Preis-Test', 'private') returning id into lst;
  insert into public.wl_items (list_id, title, url, price, currency) values (lst, 'Testwunsch', u, 100, 'EUR') returning id into it;

  assert exists (select 1 from public.wl_price_queue(1000) q where q.url = u), 'neuer Link ist dran';
  perform public.wl_price_store(jsonb_build_array(jsonb_build_object('url', u, 'price', 90, 'currency', 'EUR')));
  assert (select price_now from public.wl_items where id = it) = 90, 'Preis gespeichert';
  assert not exists (select 1 from public.wl_price_queue(1000) q where q.url = u), 'hoechstens ein Abruf am Tag';

  update public.wl_price_links set last_try = now() - interval '2 days' where url = u;
  assert not exists (select 1 from public.wl_price_queue(1000) q where q.url = u), 'ohne Anlass nur woechentlich';
  update public.wl_lists set event_date = current_date + 10 where id = lst;
  assert exists (select 1 from public.wl_price_queue(1000) q where q.url = u), 'mit Anlass taeglich';

  perform public.wl_price_store(jsonb_build_array(jsonb_build_object('url', u, 'price', 90, 'currency', 'EUR')));
  assert (select count(*) from public.wl_price_history where item_id = it) = 1, 'Verlauf nur bei Aenderung';
  perform public.wl_price_store(jsonb_build_array(jsonb_build_object('url', u, 'price', 20, 'currency', 'EUR')));
  assert (select price_now from public.wl_items where id = it) = 90, 'Sprung wartet';
  perform public.wl_price_store(jsonb_build_array(jsonb_build_object('url', u, 'price', 20, 'currency', 'EUR')));
  assert (select price_now from public.wl_items where id = it) = 20, 'Sprung bestaetigt';

  for n in 1..3 loop
    perform public.wl_price_store(jsonb_build_array(jsonb_build_object('url', u, 'price', null, 'currency', 'EUR')));
  end loop;
  assert (select price_state from public.wl_items where id = it) = 'nicht_pruefbar', 'nicht pruefbar';
  assert (select price_now from public.wl_items where id = it) = 20, 'alter Preis bleibt';
  update public.wl_price_links set last_try = now() - interval '8 days' where url = u;
  assert not exists (select 1 from public.wl_price_queue(1000) q where q.url = u), 'nicht pruefbar nur monatlich';

  update public.wl_price_links set fails = 0 where url = u;
  update public.wl_items set received = true where id = it;
  assert not exists (select 1 from public.wl_price_queue(1000) q where q.url = u), 'erhalten nie';
  update public.wl_items set received = false where id = it;
  update public.wl_lists set archived = true where id = lst;
  assert not exists (select 1 from public.wl_price_queue(1000) q where q.url = u), 'archiviert nie';
  update public.wl_lists set archived = false where id = lst;
  insert into public.wl_reservations (item_id, user_id, quantity) values (it, ben, 1);
  assert not exists (select 1 from public.wl_price_queue(1000) q where q.url = u), 'voll reserviert nie';

  -- Besitzer sieht keinen Verlauf
  perform set_config('request.jwt.claims', json_build_object('sub', anna, 'role', 'authenticated')::text, true);
  assert not exists (select 1 from public.wl_price_history_list(lst)), 'Besitzer ohne Verlauf';
  update public.wl_items set url = u || '-neu' where id = it;
  assert (select price_now is null and price_state is null from public.wl_items where id = it), 'neuer Link setzt zurueck';
  assert not exists (select 1 from public.wl_price_history where item_id = it), 'Verlauf geloescht';

  -- Termine: nur Admin pflegt
  begin
    perform public.wl_term_delete('2027-02-14');
    raise exception 'haette scheitern muessen';
  exception when others then assert sqlerrm = 'not_admin' or exists (select 1 from public.wl_admins where user_id = anna), sqlerrm;
  end;

  -- hoechstens eine Erinnerung je Woche
  delete from public.wl_notices where kind = 'termin';
  perform private.wl_term_remind('2027-05-02');
  perform private.wl_term_remind('2027-05-07');
  assert (select count(*) from public.wl_notices where user_id = anna and kind = 'termin') = 1, 'hoechstens eine je Woche';
  assert private.wl_sale_active('2027-11-26') and not private.wl_sale_active('2027-07-13'), 'offene Termine zaehlen nicht';
  -- Steam-Termine: neu anlegen, verschieben, Admin-Aenderung bleibt
  perform public.wl_term_steam('[{"title":"Steam Herbst-Sale","day":"2027-11-24","end":"2027-12-01"}]');
  assert exists (select 1 from public.wl_sale_days where day = '2027-11-24' and quelle = 'steam'), 'Steam neu';
  perform public.wl_term_steam('[{"title":"Steam Herbst-Sale","day":"2027-11-23","end":"2027-11-30"}]');
  assert (select count(*) from public.wl_sale_days where title = 'Steam Herbst-Sale') = 1 and exists (select 1 from public.wl_sale_days where day = '2027-11-23'), 'Steam verschoben';
  update public.wl_sale_days set quelle = null where day = '2027-11-23';
  perform public.wl_term_steam('[{"title":"Steam Herbst-Sale","day":"2027-11-25","end":"2027-12-02"}]');
  assert exists (select 1 from public.wl_sale_days where day = '2027-11-23') and not exists (select 1 from public.wl_sale_days where day = '2027-11-25'), 'Admin bleibt';
  raise notice 'wl-preise: alle Tests bestanden';
end $$;
rollback;
