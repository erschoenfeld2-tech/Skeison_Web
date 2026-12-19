-- Rueckweg zu favoriten.sql. Loescht die gesetzten Sterne (Freundschaften bleiben unberuehrt).
-- Die Seite blendet danach alle Sterne von selbst wieder aus.
drop trigger if exists wl_favorites_weg on public.wl_friendships;
drop function if exists private.wl_favorites_weg();
drop function if exists public.wl_fav_set(uuid, boolean);
drop function if exists public.wl_my_favs();
drop table if exists public.wl_favorites;
