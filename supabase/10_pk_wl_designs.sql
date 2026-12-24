-- Skons: die Wunschlisten-Designs als legendaere Seiten-Designs in der normalen Kapsel (Kapsel-Update 21.12.2026).
-- Farben und Verzierungen: site/shared/skons.css (Klasse design-wl-<id>). Polarlicht fehlt, das gibt es schon als k-design-polarlicht.
-- Ostern und Sommer erst ab 01.02.2027 ziehbar, Weihnachten nur bis 06.01.2027 (zum naechsten Advent aktiv_von/aktiv_bis neu setzen).
-- Abwaertskompatibel: alter Code kennt die Klasse nicht und zeigt dann nur den Streifen (wie bisher).
insert into public.pk_items (id, art, name, quelle, stufe, preis, klasse, wert, event, aktiv_von, aktiv_bis, aktiv, sort) values
  ('k-design-wl-geschenkpapier', 'design', 'Geschenkpapier', 'kapsel', 'legendaer', null, 'design-wl-geschenkpapier', null, null, null, null, true, 4100),
  ('k-design-wl-pixel', 'design', 'Pixel-Inventar', 'kapsel', 'legendaer', null, 'design-wl-pixel', null, null, null, null, true, 4101),
  ('k-design-wl-kaufhaus', 'design', 'Concept Store', 'kapsel', 'legendaer', null, 'design-wl-kaufhaus', null, null, null, null, true, 4102),
  ('k-design-wl-magazin', 'design', 'Magazin', 'kapsel', 'legendaer', null, 'design-wl-magazin', null, null, null, null, true, 4103),
  ('k-design-wl-weihnacht', 'design', 'Weihnachten', 'kapsel', 'legendaer', null, 'design-wl-weihnacht', null, null, null, '2027-01-06', true, 4104),
  ('k-design-wl-ostern', 'design', 'Ostern', 'kapsel', 'legendaer', null, 'design-wl-ostern', null, null, '2027-02-01', null, true, 4105),
  ('k-design-wl-herbst', 'design', 'Herbst', 'kapsel', 'legendaer', null, 'design-wl-herbst', null, null, null, null, true, 4106),
  ('k-design-wl-winter', 'design', 'Verschneiter Winter', 'kapsel', 'legendaer', null, 'design-wl-winter', null, null, null, null, true, 4107),
  ('k-design-wl-gold', 'design', 'Schwarz & Gold', 'kapsel', 'legendaer', null, 'design-wl-gold', null, null, null, null, true, 4108),
  ('k-design-wl-sommer', 'design', 'Sommer', 'kapsel', 'legendaer', null, 'design-wl-sommer', null, null, '2027-02-01', null, true, 4109),
  ('k-design-wl-barbie', 'design', 'Barbie-Pink', 'kapsel', 'legendaer', null, 'design-wl-barbie', null, null, null, null, true, 4110)
on conflict (id) do update set name = excluded.name, stufe = excluded.stufe, klasse = excluded.klasse, aktiv_von = excluded.aktiv_von,
  aktiv_bis = excluded.aktiv_bis, aktiv = excluded.aktiv, sort = excluded.sort;
