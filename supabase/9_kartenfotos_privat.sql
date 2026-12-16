-- Kartenfotos (Bucket sc-photos) nur fuer den Besitzer: Freunde sehen fremde Sammlungen weiter, aber ohne eigene Fotos.
-- BEREITS LIVE EINGESPIELT (16.12.2026, Stand hier aus der Live-Datenbank uebernommen). Rueckweg: 9_kartenfotos_privat_rueckweg.sql
begin;

drop policy if exists "Kartenfotos: lesen wie die Vitrine" on storage.objects;
drop policy if exists "Kartenfotos: nur der Besitzer liest" on storage.objects;
create policy "Kartenfotos: nur der Besitzer liest" on storage.objects for select to authenticated
  using (bucket_id = 'sc-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop function if exists private.sc_photo_visible(text);

-- Fremde Sammlung: ohne owner, ohne photo_path
create or replace function public.sc_collection(p_owner uuid default null::uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  me uuid := auth.uid();
  o uuid := coalesce(p_owner, auth.uid());
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if o <> me and not exists (select 1 from public.wl_friendships f where f.status = 'accepted'
       and ((f.requester = o and f.addressee = me) or (f.addressee = o and f.requester = me))) then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'owner', (select jsonb_build_object('id', w.id, 'name', w.name, 'avatar', w.avatar, 'avatar_url', w.avatar_url, 'color', w.color) from public.wl_profiles w where w.id = o),
    'mine', o = me,
    'today', current_date,
    'showcases', (select jsonb_agg(jsonb_build_object('category', c.cat,
        'visibility', coalesce(s.visibility, 'friends'), 'visible', private.sc_visible(o, c.cat)) order by c.ord)
      from (values ('pokemon', 1), ('magic', 2), ('yugioh', 3), ('other', 4)) c(cat, ord)
      left join public.sc_showcases s on s.owner = o and s.category = c.cat),
    -- Fremde Sammlung: ohne owner, ohne photo_path (Fotos sind privat)
    'cards', coalesce((select jsonb_agg((to_jsonb(k) - 'owner' - (case when o = me then '' else 'photo_path' end))
        || jsonb_build_object('price', p.eur, 'price_on', p.fetched_on)
        order by k.category, k.set_name nulls last, k.number nulls last, k.name)
      from public.sc_cards k left join public.sc_prices p on p.source = k.source and p.ref = k.ref and p.variant = k.variant
      where k.owner = o and private.sc_visible(o, k.category)), '[]'::jsonb),
    'energy', case when private.sc_visible(o, 'pokemon') then coalesce((select jsonb_agg(jsonb_build_object('etype', e.etype, 'rarity', e.rarity, 'count', e.count))
      from public.sc_energy e where e.owner = o and e.count > 0), '[]'::jsonb) else '[]'::jsonb end);
end $function$;

commit;
