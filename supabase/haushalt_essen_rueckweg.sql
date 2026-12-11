-- Rueckweg zu haushalt_essen.sql: Essensplaner entfernen. Loescht alle Gerichte, Wochenplaene und Einkaufslisten.
-- Die Seite zeigt im Reiter "Essen" danach einen Ladefehler, der Rest des Haushalts laeuft weiter.
drop function if exists public.hh_meal_state(uuid), public.hh_meal_save(uuid, uuid, jsonb), public.hh_meal_delete(uuid),
  public.hh_meal_days_set(uuid, jsonb), public.hh_shop_set(uuid, jsonb), private.hh_meal_ingredients(jsonb);
drop table if exists public.hh_meal_days, public.hh_shop, public.hh_meals;
