-- Rueckweg zu 16_hub_werkstatt.sql. Vorher die Edge Function wl-account auf den alten Stand bringen.
-- ACHTUNG: loescht alle Werkstaetten, Modelle und Meldungen. Die Dateien in den Buckets hub-modelle und hub-vorschau
-- muessen davor im Dashboard (Storage) geloescht werden; dort dann auch die beiden leeren Buckets entfernen.
begin;
create or replace function public.hub_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.gp_ohne_karte(x) order by (private.gp_ohne_karte(x)->>'hours')::numeric desc nulls last, x->>'name'), '[]'::jsonb)
  from jsonb_array_elements(private.hub_list_basis()) x;
$$;
drop function private.hub_extra(uuid);
drop policy "Hub-Modelle: eigener Ordner hochladen" on storage.objects;
drop policy "Hub-Modelle: eigener Ordner loeschen" on storage.objects;
drop policy "Hub-Modelle: laden nur mit Freigabe" on storage.objects;
drop policy "Hub-Vorschau: eigener Ordner hochladen" on storage.objects;
drop policy "Hub-Vorschau: eigener Ordner loeschen" on storage.objects;
drop policy "Hub-Vorschau: sichtbar" on storage.objects;
drop function public.hub_werkstaetten(), public.hub_melden(uuid, text), public.hub_admin_ausblenden(uuid, boolean),
  public.hub_vorschau_sichtbar(text), public.hub_datei_sichtbar(text), public.hub_dateien_frei(text);
drop table public.hub_meldung, public.hub_modell, public.hub_werkstatt;
drop function private.hub_modell_grenzen(), private.hub_links_ok(jsonb), private.hub_url_ok(text);
commit;
