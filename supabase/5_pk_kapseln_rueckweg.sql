-- Rueckweg zu 5_pk_kapseln.sql: nur noch die normale Kapsel (wie 1_pk_grundlage.sql). Vorher 7 und 6 zurueck.
-- Buchungen mit Grund 'aufgabe'/'bonus' bleiben stehen (Ledger ist nur-anhaengen), der Check wird deshalb NOT VALID gesetzt.
-- Gutscheine anderer Kapseln verfallen; gezogene Sachen bleiben im Besitz.
begin;
drop function if exists public.pk_kapsel_ziehen(text, integer, boolean);
drop function if exists private.pk_gutschein_geben(uuid, text, integer);
drop function if exists private.pk_kapsel_jetzt(public.pk_kapseln, date);
drop function if exists private.pk_duplikat_skons(text);
drop table if exists public.pk_kapsel_gutscheine, public.pk_kapsel_chancen, public.pk_kapseln;
alter table public.pk_pulls drop column if exists kapsel;

alter table public.pk_ledger drop constraint if exists pk_ledger_grund_check;
alter table public.pk_ledger add constraint pk_ledger_grund_check check (grund in ('daily', 'special', 'meilenstein', 'kauf', 'kapsel', 'kapsel_zurueck',
  'upload', 'name', 'admin', 'mc_shop')) not valid;

-- pk_ziehen und pk_status wie in 1_pk_grundlage.sql
create or replace function public.pk_ziehen(p_anzahl integer default 1, p_gratis boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); w public.pk_wallet; heute date := private.pk_heute(); kosten int; r int; acc int; erg text;
  it public.pk_items; n int; back int; dup boolean; out jsonb := '[]'::jsonb; gutschrift int := 0;
  erg_row record;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_anzahl not in (1, 10) or (p_gratis and p_anzahl <> 1) then raise exception 'anzahl'; end if;
  if (select created_at from auth.users where id = me) > now() - interval '3 days' then raise exception 'konto_zu_neu'; end if;
  if (select sum(promille) from public.pk_chancen) <> 1000 then raise exception 'chancen_kaputt'; end if;
  perform private.pk_wallet_sicher(me);
  select * into w from public.pk_wallet where user_id = me for update;
  perform private.pk_tempo(me);
  kosten := case when p_gratis then 0 when p_anzahl = 10 then 900 else 100 end;
  if p_gratis and w.gratis_kapseln < 1 then raise exception 'keine_gratis'; end if;
  if w.stand < kosten then raise exception 'zu_wenig'; end if;
  update public.pk_wallet set stand = stand - kosten, gratis_kapseln = gratis_kapseln - case when p_gratis then 1 else 0 end where user_id = me;
  insert into public.pk_ledger (user_id, betrag, grund, notiz) values (me, -kosten, 'kapsel', p_anzahl || case when p_gratis then 'x gratis' else 'x' end);
  for k in 1..p_anzahl loop
    r := private.pk_zufall(1000); acc := 0; erg := null;
    for erg_row in (select ergebnis, promille from public.pk_chancen order by sort, ergebnis) loop
      acc := acc + erg_row.promille;
      if r < acc then erg := erg_row.ergebnis; exit; end if;
    end loop;
    it := null; back := 0; dup := false;
    if erg = 'zurueck' then
      back := 50 + 10 * private.pk_zufall(11);
    elsif erg in ('gewoehnlich', 'selten', 'episch', 'legendaer') then
      select count(*) into n from public.pk_items i where i.quelle = 'kapsel' and i.stufe = erg and private.pk_item_jetzt(i, heute);
      if n = 0 then back := 30; dup := true;
      else
        select * into it from public.pk_items i where i.quelle = 'kapsel' and i.stufe = erg and private.pk_item_jetzt(i, heute)
          order by i.sort, i.id offset private.pk_zufall(n) limit 1;
        if exists (select 1 from public.pk_inventory where user_id = me and item_id = it.id) then back := 30; dup := true;
        else insert into public.pk_inventory (user_id, item_id, herkunft) values (me, it.id, 'kapsel'); end if;
      end if;
    end if;
    if back > 0 then
      insert into public.pk_ledger (user_id, betrag, grund, item_id, notiz) values (me, back, 'kapsel_zurueck', it.id, case when dup then 'duplikat' else 'zurueck' end);
      gutschrift := gutschrift + back;
    end if;
    insert into public.pk_pulls (user_id, ergebnis, item_id, skons, duplikat, gratis) values (me, erg, it.id, back, dup, p_gratis);
    out := out || jsonb_build_object('ergebnis', erg, 'item', case when it.id is null then null else
      jsonb_build_object('id', it.id, 'name', it.name, 'art', it.art, 'klasse', it.klasse, 'wert', it.wert, 'event', it.event) end,
      'skons', back, 'duplikat', dup);
  end loop;
  update public.pk_wallet set stand = stand + gutschrift where user_id = me returning * into w;
  return jsonb_build_object('ziehungen', out, 'stand', w.stand, 'gratis_kapseln', w.gratis_kapseln);
end $$;

create or replace function public.pk_status() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); w public.pk_wallet; heute date := private.pk_heute(); ab timestamptz;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  perform private.pk_wallet_sicher(me);
  select * into w from public.pk_wallet where user_id = me;
  select created_at + interval '3 days' into ab from auth.users where id = me;
  return jsonb_build_object(
    'stand', w.stand, 'serie', case when w.letzter_tag >= heute - 1 or (w.letzter_tag = heute - 2 and w.schutz_monat is distinct from to_char(heute, 'YYYY-MM')) then w.serie else 0 end,
    'beste_serie', w.beste_serie, 'heute', heute, 'abgeholt', w.letzter_tag is not null and w.letzter_tag >= heute,
    'schutz_frei', w.schutz_monat is distinct from to_char(heute, 'YYYY-MM'), 'gratis_kapseln', w.gratis_kapseln,
    'name_frei', w.name_frei, 'kapsel_ab', ab, 'kapsel_ok', ab <= now(),
    'name_offen', exists (select 1 from public.pk_name_freigaben where user_id = me and verbraucht_am is null),
    'special', (select to_jsonb(s) from private.pk_special(me, heute) s),
    'equipped', coalesce((select jsonb_object_agg(e.slot, jsonb_build_object('id', i.id, 'klasse', i.klasse, 'wert', i.wert, 'name', i.name))
                 from public.pk_equipped e join public.pk_items i on i.id = e.item_id where e.user_id = me), '{}'::jsonb),
    'besitz', coalesce((select jsonb_agg(item_id order by created_at) from public.pk_inventory where user_id = me), '[]'::jsonb));
end $$;
commit;
