-- Wohnzimmer-Ansicht: das heutige (und morgige) Essen aus dem Essensplaner als reine Information (Feedback 11.12.).
-- Reihenfolge: nach haushalt_dashboard.sql und haushalt_essen.sql. Nur eine neue Funktion, nichts Bestehendes geaendert
-- (hh_dashboard bleibt wie es ist; die alte Ansicht ruft die neue Funktion nicht auf). Mehrfach ausfuehrbar.
-- Rueckweg: haushalt_dashboard_essen_rueckweg.sql.
--
-- Wie hh_dashboard ohne Anmeldung, nur mit dem Geraete-Schluessel (private.hh_view_household prueft und merkt last_seen).
-- Liefert { today: {name, emoji, label} | null, tomorrow: ... | null }. Ein Tag ohne Gericht und ohne Text ist null.
create or replace function public.hh_dashboard_essen(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare hid uuid := private.hh_view_household(p_token); heute date := private.hh_today();
begin
  return jsonb_build_object(
    'today', (select jsonb_build_object('name', coalesce(m.name, ''), 'emoji', coalesce(m.emoji, '🍽️'), 'label', md.label)
      from public.hh_meal_days md left join public.hh_meals m on m.id = md.meal_id
      where md.household_id = hid and md.day = heute and (m.id is not null or md.label <> '')),
    'tomorrow', (select jsonb_build_object('name', coalesce(m.name, ''), 'emoji', coalesce(m.emoji, '🍽️'), 'label', md.label)
      from public.hh_meal_days md left join public.hh_meals m on m.id = md.meal_id
      where md.household_id = hid and md.day = heute + 1 and (m.id is not null or md.label <> '')));
end $$;
revoke all on function public.hh_dashboard_essen(text) from public;
grant execute on function public.hh_dashboard_essen(text) to anon, authenticated;
