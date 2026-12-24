-- Monatsaufgaben ab Januar 2027: leichter zu schaffen, mehr Skons (Feedback Eric 22.12.2026). Nach 7_pk_aufgaben.sql.
-- Nur vorhandene Pruefungen, keine neuen Funktionen; aendert ausschliesslich den Katalog. Mehrfach ausfuehrbar.
-- Achtung: 7_pk_aufgaben.sql erneut auszufuehren setzt die alten Werte zurueck, danach diese Datei noch einmal ausfuehren.
begin;
update public.pk_aufgaben a set titel = n.titel, text = n.text, ziel = n.ziel, skons = n.skons
from (values
  ('m-abholen',   'Bleib dran',                       'Hol an 12 Tagen deine Skons ab. Lücken sind erlaubt.', 12, 80),
  ('m-wuensche',  'Halte deine Wunschliste frisch',   'Trag 3 neue Wünsche ein.', 3, 70),
  ('m-haushalt',  'Pack im Haushalt mit an',          'Erledige 3 Haushaltsaufgaben.', 3, 70),
  ('m-termin',    'Plane etwas zusammen',             'Leg einen Termin im Gruppen-Kalender an oder sag zu.', 1, 70),
  ('m-spielrunde','Spieleabend',                      'Spiel eine Runde mit, die in Skeison Games eingetragen ist.', 1, 70),
  ('m-karten',    'Sammler',                          'Nimm 5 Karten in deine Sammlung auf.', 5, 70),
  ('m-vorschlag', 'Hilf beim Schenken',               'Mach einen Vorschlag auf der Liste eines Freundes.', 1, 70),
  ('m-geschenk',  'Besorge etwas für einen Geburtstag','Reserviere etwas auf der Liste eines Freundes, der in den nächsten 45 Tagen Geburtstag oder einen Anlass hat.', 1, 100),
  ('m-gekauft',   'Geschenk besorgt',                 'Hak etwas Reserviertes als gekauft ab.', 1, 80),
  ('m-freund',    'Neue Leute',                       'Füge einen neuen Freund hinzu.', 1, 80),
  ('m-anlass',    'Plane voraus',                     'Leg eine Wunschliste mit Anlass und Datum an.', 1, 70)
) n(id, titel, text, ziel, skons)
where a.id = n.id and a.art = 'monat';
commit;
-- Pruefen: select id, ziel, skons from public.pk_aufgaben where art = 'monat' order by sort;
