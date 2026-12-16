-- Rueckweg zu 6_pk_weihnachten.sql (vorher 7_pk_aufgaben_rueckweg.sql). Neue Weihnachtssachen verschwinden auch aus dem Besitz
-- (Kaskade); die drei alten Weihnachtssachen aus 2_pk_katalog.sql bleiben und laufen wieder bis 6.1.
-- Bonus-Buchungen bleiben im Ledger stehen (nur-anhaengen).
begin;
drop function if exists public.pk_bonus_abholen(text);
drop function if exists public.pk_boni_offen();
drop function if exists private.pk_bonus_offen(uuid, public.pk_boni, date);
drop index if exists public.pk_ledger_bonus_einmal;
drop table if exists public.pk_boni;

delete from public.pk_items where event = 'weihnachten-2026' and id not in ('x26-farbe-tanne', 'x26-sticker-schneemann', 'x26-rahmen-schnee',
  'x26-paket-lebkuchen', 'x26-schrift-lichterkette', 'x26-design-winternacht');
update public.pk_items set aktiv_bis = '2027-01-06' where event = 'weihnachten-2026';

delete from public.pk_equipped where slot not in ('farbe', 'unterstrich', 'schrift', 'animation', 'rahmen', 'sticker', 'design');
alter table public.pk_equipped drop constraint if exists pk_equipped_slot_check;
alter table public.pk_equipped add constraint pk_equipped_slot_check check (slot in ('farbe', 'unterstrich', 'schrift', 'animation', 'rahmen', 'sticker', 'design'));
alter table public.pk_items drop constraint if exists pk_items_bereich_art;
alter table public.pk_items drop constraint if exists pk_items_bereich_check;
alter table public.pk_items drop column if exists bereich;
alter table public.pk_items drop constraint if exists pk_items_art_check;
alter table public.pk_items add constraint pk_items_art_check check (art in ('farbe', 'unterstrich', 'schrift', 'animation', 'rahmen', 'sticker', 'emoji', 'emoji_paket', 'design'));

-- pk_anlegen und pk_kosmetik wie in 1_pk_grundlage.sql
create or replace function public.pk_anlegen(p_slot text, p_item text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); a text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_slot not in ('farbe', 'unterstrich', 'schrift', 'animation', 'rahmen', 'sticker', 'design') then raise exception 'slot'; end if;
  if p_item is null then
    delete from public.pk_equipped where user_id = me and slot = p_slot;
    return jsonb_build_object('slot', p_slot, 'item', null);
  end if;
  select i.art into a from public.pk_inventory v join public.pk_items i on i.id = v.item_id where v.user_id = me and v.item_id = p_item;
  if a is null then raise exception 'nicht_im_besitz'; end if;
  if a <> p_slot then raise exception 'falscher_slot'; end if;
  insert into public.pk_equipped (user_id, slot, item_id) values (me, p_slot, p_item)
    on conflict (user_id, slot) do update set item_id = excluded.item_id;
  return jsonb_build_object('slot', p_slot, 'item', p_item);
end $$;

create or replace function public.pk_kosmetik(p_ids uuid[]) returns table (user_id uuid, slot text, item_id text, klasse text, wert text)
language sql stable security definer set search_path = '' as $$
  select e.user_id, e.slot, i.id, i.klasse, i.wert
  from public.pk_equipped e join public.pk_items i on i.id = e.item_id
  where e.user_id = any (p_ids[1:200]) and private.pk_sichtbar(e.user_id, auth.uid());
$$;
commit;
