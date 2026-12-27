-- Rueckweg zu 15_gp_spiele_ausblenden.sql: Huellen weg, die alten Funktionen zurueck nach public (mit ihren Rechten).
-- Die gespeicherten Listen in gp_profiles.layout.ohne bleiben; die Seite filtert sie weiter im Browser.
begin;
drop function public.hub_list();
drop function public.gp_showcase();
drop function public.gp_games();
drop function public.rb_view(uuid);
alter function private.hub_list_basis() set schema public;
alter function public.hub_list_basis() rename to hub_list;
alter function private.gp_showcase_basis() set schema public;
alter function public.gp_showcase_basis() rename to gp_showcase;
alter function private.gp_games_basis() set schema public;
alter function public.gp_games_basis() rename to gp_games;
alter function private.rb_view_basis(uuid) set schema public;
alter function public.rb_view_basis(uuid) rename to rb_view;
grant execute on function public.hub_list() to anon, authenticated;
grant execute on function public.gp_showcase(), public.gp_games(), public.rb_view(uuid) to authenticated;
drop function private.gp_ohne_karte(jsonb);
drop function private.gp_ohne_w(jsonb, text, text);
drop function private.gp_ohne(uuid);
commit;
