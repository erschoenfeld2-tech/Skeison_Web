-- Rueckweg zu haushalt_dashboard.sql: Wohnzimmer-Ansicht entfernen. Alle gekoppelten Tablets zeigen danach einen
-- Ladefehler (die Funktion fehlt); nach erneutem Einspielen muessen sie neu gekoppelt werden.
drop function if exists public.hh_dashboard(text), private.hh_view_household(text), public.hh_view_devices(uuid),
  public.hh_view_device_revoke(uuid), public.hh_view_device_create(uuid, text);
drop table if exists public.hh_view_devices;
