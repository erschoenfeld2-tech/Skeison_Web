-- Rueckweg zu 11_pk_aufgaben_januar.sql: Ziele und Skons wie in 7_pk_aufgaben.sql
begin;
update public.pk_aufgaben a set text = coalesce(n.text, a.text), ziel = n.ziel, skons = n.skons
from (values
  ('m-abholen', 'Hol an 15 Tagen deine Skons ab.', 15, 60), ('m-wuensche', null, 3, 50), ('m-haushalt', null, 3, 50), ('m-termin', null, 1, 50),
  ('m-spielrunde', null, 1, 50), ('m-karten', null, 5, 50), ('m-vorschlag', null, 1, 50), ('m-geschenk', null, 1, 80),
  ('m-gekauft', null, 1, 60), ('m-freund', null, 1, 60), ('m-anlass', null, 1, 50)
) n(id, text, ziel, skons)
where a.id = n.id and a.art = 'monat';
commit;
