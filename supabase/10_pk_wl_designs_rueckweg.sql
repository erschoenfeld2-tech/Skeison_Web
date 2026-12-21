-- Rueckweg zu 10_pk_wl_designs.sql: nur deaktivieren (gezogene Designs bleiben im Besitz, sonst loescht die Kaskade Inventar).
update public.pk_items set aktiv = false where id like 'k-design-wl-%';
