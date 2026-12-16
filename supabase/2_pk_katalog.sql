-- Skons: Start-Katalog, Kapsel-Chancen, Specials, Weihnachts-Event 2026, Cobblemon-Event (vorbereitet, inaktiv).
-- Einspielen nach 1_pk_grundlage.sql. Mehrfach ausfuehrbar (Upsert). Rueckweg: 2_pk_katalog_rueckweg.sql
-- Preise: nichts unter 25. Shop-Sachen nur im Shop, Kapsel-Sachen nur aus der Kapsel.
-- Darstellung ueber feste Klassen in site/shared/skons.css (klasse = CSS-Klasse ohne Praefix).
begin;

-- Kapsel-Chancen in Promille (Summe 1000). Reiner Zufall, kein Sicherheitsnetz.
insert into public.pk_chancen (ergebnis, promille, sort) values
  ('niete', 100, 1), ('zurueck', 120, 2), ('gewoehnlich', 480, 3), ('selten', 210, 4), ('episch', 70, 5), ('legendaer', 20, 6)
on conflict (ergebnis) do update set promille = excluded.promille, sort = excluded.sort;

-- Specials statt Tageswert
insert into public.pk_specials (id, name, regel, monat, tag, skons, gratis_kapsel) values
  ('neujahr', 'Neujahr', 'fest', 1, 1, 60, true),
  ('ostern', 'Ostersonntag', 'ostern', null, null, 60, false),
  ('sommermitte', 'Sommermitte', 'fest', 7, 16, 50, true),
  ('heiligabend', 'Heiligabend', 'fest', 12, 24, 50, true),
  ('weihnachten-1', '1. Weihnachtstag', 'fest', 12, 25, 50, false),
  ('weihnachten-2', '2. Weihnachtstag', 'fest', 12, 26, 50, false),
  ('geburtstag', 'Dein Geburtstag', 'geburtstag', null, null, 100, true)
on conflict (id) do update set name = excluded.name, regel = excluded.regel, monat = excluded.monat, tag = excluded.tag,
  skons = excluded.skons, gratis_kapsel = excluded.gratis_kapsel;

insert into public.pk_items (id, art, name, quelle, stufe, preis, klasse, wert, event, aktiv_von, aktiv_bis, aktiv, sort) values
-- ------------------------------------------------ Shop
  -- Einzel-Emojis (25)
  ('emoji-dino', 'emoji', 'Dino', 'shop', null, 25, null, '🦖', null, null, null, true, 100),
  ('emoji-drache', 'emoji', 'Drache', 'shop', null, 25, null, '🐉', null, null, null, true, 101),
  ('emoji-eule', 'emoji', 'Eule', 'shop', null, 25, null, '🦉', null, null, null, true, 102),
  ('emoji-wal', 'emoji', 'Wal', 'shop', null, 25, null, '🐳', null, null, null, true, 103),
  ('emoji-donut', 'emoji', 'Donut', 'shop', null, 25, null, '🍩', null, null, null, true, 104),
  ('emoji-gitarre', 'emoji', 'Gitarre', 'shop', null, 25, null, '🎸', null, null, null, true, 105),
  ('emoji-berg', 'emoji', 'Berg', 'shop', null, 25, null, '🏔️', null, null, null, true, 106),
  ('emoji-planet', 'emoji', 'Planet', 'shop', null, 25, null, '🪐', null, null, null, true, 107),
  -- Status-Sticker neben dem Namen (50)
  ('sticker-kaffee', 'sticker', 'Kaffee', 'shop', null, 50, null, '☕', null, null, null, true, 200),
  ('sticker-kopfhoerer', 'sticker', 'Kopfhörer', 'shop', null, 50, null, '🎧', null, null, null, true, 201),
  ('sticker-schlafen', 'sticker', 'Müde', 'shop', null, 50, null, '💤', null, null, null, true, 202),
  ('sticker-flamme', 'sticker', 'Flamme', 'shop', null, 50, null, '🔥', null, null, null, true, 203),
  ('sticker-party', 'sticker', 'Party', 'shop', null, 50, null, '🎉', null, null, null, true, 204),
  ('sticker-buch', 'sticker', 'Leseratte', 'shop', null, 50, null, '📚', null, null, null, true, 205),
  -- Namensfarben (250)
  ('farbe-koralle', 'farbe', 'Koralle', 'shop', null, 250, 'farbe-koralle', null, null, null, null, true, 300),
  ('farbe-minze', 'farbe', 'Minze', 'shop', null, 250, 'farbe-minze', null, null, null, null, true, 301),
  ('farbe-flieder', 'farbe', 'Flieder', 'shop', null, 250, 'farbe-flieder', null, null, null, null, true, 302),
  ('farbe-himmel', 'farbe', 'Himmel', 'shop', null, 250, 'farbe-himmel', null, null, null, null, true, 303),
  ('farbe-sonne', 'farbe', 'Sonne', 'shop', null, 250, 'farbe-sonne', null, null, null, null, true, 304),
  ('farbe-rose', 'farbe', 'Rose', 'shop', null, 250, 'farbe-rose', null, null, null, null, true, 305),
  -- Unterstriche (300)
  ('unterstrich-doppelt', 'unterstrich', 'Doppelt', 'shop', null, 300, 'unterstrich-doppelt', null, null, null, null, true, 400),
  ('unterstrich-punkte', 'unterstrich', 'Gepunktet', 'shop', null, 300, 'unterstrich-punkte', null, null, null, null, true, 401),
  ('unterstrich-welle', 'unterstrich', 'Welle', 'shop', null, 300, 'unterstrich-welle', null, null, null, null, true, 402),
  ('unterstrich-gelb', 'unterstrich', 'Gelbe Linie', 'shop', null, 300, 'unterstrich-gelb', null, null, null, null, true, 403),
  -- Emoji-Pakete (300)
  ('paket-weltraum', 'emoji_paket', 'Weltraum', 'shop', null, 300, null, '🚀 🛸 ☄️ 🌌 👨‍🚀 🌠', null, null, null, true, 500),
  ('paket-ozean', 'emoji_paket', 'Ozean', 'shop', null, 300, null, '🐠 🐬 🦑 🐚 🪸 🌊', null, null, null, true, 501),
  ('paket-herbstwald', 'emoji_paket', 'Herbstwald', 'shop', null, 300, null, '🍂 🦔 🍄 🌰 🍁 🐿️', null, null, null, true, 502),
  -- Namenszuege (450)
  ('schrift-kapitaelchen', 'schrift', 'Kapitälchen', 'shop', null, 450, 'schrift-kapitaelchen', null, null, null, null, true, 600),
  ('schrift-kursiv', 'schrift', 'Kursiv', 'shop', null, 450, 'schrift-kursiv', null, null, null, null, true, 601),
  ('schrift-breit', 'schrift', 'Breit', 'shop', null, 450, 'schrift-breit', null, null, null, null, true, 602),
  ('schrift-serif', 'schrift', 'Buchschrift', 'shop', null, 450, 'schrift-serif', null, null, null, null, true, 603),
  -- Rahmen (400-800)
  ('rahmen-goldring', 'rahmen', 'Goldring', 'shop', null, 400, 'rahmen-goldring', null, null, null, null, true, 700),
  ('rahmen-blaetter', 'rahmen', 'Blätter', 'shop', null, 500, 'rahmen-blaetter', null, null, null, null, true, 701),
  ('rahmen-sterne', 'rahmen', 'Sterne', 'shop', null, 600, 'rahmen-sterne', null, null, null, null, true, 702),
  ('rahmen-wellen', 'rahmen', 'Wellen', 'shop', null, 700, 'rahmen-wellen', null, null, null, null, true, 703),
  ('rahmen-doppelring', 'rahmen', 'Doppelring', 'shop', null, 800, 'rahmen-doppelring', null, null, null, null, true, 704),
  -- Animationen (900)
  ('animation-schimmer', 'animation', 'Schimmer', 'shop', null, 900, 'animation-schimmer', null, null, null, null, true, 800),
  ('animation-pulsieren', 'animation', 'Pulsieren', 'shop', null, 900, 'animation-pulsieren', null, null, null, null, true, 801),

-- ------------------------------------------------ Kapsel: Gewoehnlich
  ('k-farbe-polar', 'farbe', 'Polareis', 'kapsel', 'gewoehnlich', null, 'farbe-polar', null, null, null, null, true, 1000),
  ('k-farbe-lava', 'farbe', 'Lava', 'kapsel', 'gewoehnlich', null, 'farbe-lava', null, null, null, null, true, 1001),
  ('k-farbe-moos', 'farbe', 'Moos', 'kapsel', 'gewoehnlich', null, 'farbe-moos', null, null, null, null, true, 1002),
  ('k-farbe-pflaume', 'farbe', 'Pflaume', 'kapsel', 'gewoehnlich', null, 'farbe-pflaume', null, null, null, null, true, 1003),
  ('k-sticker-klee', 'sticker', 'Glücksklee', 'kapsel', 'gewoehnlich', null, null, '🍀', null, null, null, true, 1010),
  ('k-sticker-stern', 'sticker', 'Stern', 'kapsel', 'gewoehnlich', null, null, '⭐', null, null, null, true, 1011),
  ('k-sticker-mond', 'sticker', 'Mond', 'kapsel', 'gewoehnlich', null, null, '🌙', null, null, null, true, 1012),
  ('k-sticker-blase', 'sticker', 'Seifenblase', 'kapsel', 'gewoehnlich', null, null, '🫧', null, null, null, true, 1013),
  ('k-emoji-qualle', 'emoji', 'Qualle', 'kapsel', 'gewoehnlich', null, null, '🪼', null, null, null, true, 1020),
  ('k-emoji-kaktus', 'emoji', 'Kaktus', 'kapsel', 'gewoehnlich', null, null, '🌵', null, null, null, true, 1021),
  ('k-unterstrich-strich', 'unterstrich', 'Gestrichelt', 'kapsel', 'gewoehnlich', null, 'unterstrich-strich', null, null, null, null, true, 1030),
-- Kapsel: Selten
  ('k-rahmen-mond', 'rahmen', 'Mondsichel', 'kapsel', 'selten', null, 'rahmen-mond', null, null, null, null, true, 2000),
  ('k-rahmen-kristall', 'rahmen', 'Kristall', 'kapsel', 'selten', null, 'rahmen-kristall', null, null, null, null, true, 2001),
  ('k-rahmen-ranken', 'rahmen', 'Ranken', 'kapsel', 'selten', null, 'rahmen-ranken', null, null, null, null, true, 2002),
  ('k-paket-nacht', 'emoji_paket', 'Nachttiere', 'kapsel', 'selten', null, null, '🦇 🦉 🐺 🦝 🌙 ✨', null, null, null, true, 2010),
  ('k-paket-suess', 'emoji_paket', 'Süßes', 'kapsel', 'selten', null, null, '🧁 🍬 🍭 🍫 🍰 🍪', null, null, null, true, 2011),
  ('k-schrift-kontur', 'schrift', 'Kontur', 'kapsel', 'selten', null, 'schrift-kontur', null, null, null, null, true, 2020),
-- Kapsel: Episch
  ('k-animation-funkeln', 'animation', 'Funkeln', 'kapsel', 'episch', null, 'animation-funkeln', null, null, null, null, true, 3000),
  ('k-animation-regenbogen', 'animation', 'Regenbogen', 'kapsel', 'episch', null, 'animation-regenbogen', null, null, null, null, true, 3001),
  ('k-rahmen-funkenflug', 'rahmen', 'Funkenflug', 'kapsel', 'episch', null, 'rahmen-funkenflug', null, null, null, null, true, 3010),
  ('k-rahmen-nebel', 'rahmen', 'Nebel', 'kapsel', 'episch', null, 'rahmen-nebel', null, null, null, null, true, 3011),
-- Kapsel: Legendaer (Seiten-Designs fuers ganze Konto, aendern nur Akzente)
  ('k-design-polarlicht', 'design', 'Polarlicht', 'kapsel', 'legendaer', null, 'design-polarlicht', null, null, null, null, true, 4000),
  ('k-design-kupfer', 'design', 'Kupfer', 'kapsel', 'legendaer', null, 'design-kupfer', null, null, null, null, true, 4001),
  ('k-design-wald', 'design', 'Wald', 'kapsel', 'legendaer', null, 'design-wald', null, null, null, null, true, 4002),
  ('k-design-nachthimmel', 'design', 'Nachthimmel', 'kapsel', 'legendaer', null, 'design-nachthimmel', null, null, null, null, true, 4003),

-- ------------------------------------------------ Weihnachts-Event 2026 (zusaetzlich in ihrer Stufe, 1.12.2026 bis 6.1.2027)
  ('x26-farbe-tanne', 'farbe', 'Tannengrün', 'kapsel', 'gewoehnlich', null, 'farbe-tanne', null, 'weihnachten-2026', '2026-12-01', '2027-01-06', true, 5000),
  ('x26-sticker-schneemann', 'sticker', 'Schneemann', 'kapsel', 'gewoehnlich', null, null, '⛄', 'weihnachten-2026', '2026-12-01', '2027-01-06', true, 5001),
  ('x26-rahmen-schnee', 'rahmen', 'Schneerahmen', 'kapsel', 'selten', null, 'rahmen-schnee', null, 'weihnachten-2026', '2026-12-01', '2027-01-06', true, 5010),
  ('x26-paket-lebkuchen', 'emoji_paket', 'Lebkuchen', 'kapsel', 'selten', null, null, '🍪 🎄 ⛄ 🎁 🦌 🔔 🕯️ ❄️', 'weihnachten-2026', '2026-12-01', '2027-01-06', true, 5011),
  ('x26-schrift-lichterkette', 'schrift', 'Lichterkette', 'kapsel', 'episch', null, 'schrift-lichterkette', null, 'weihnachten-2026', '2026-12-01', '2027-01-06', true, 5020),
  ('x26-design-winternacht', 'design', 'Winternacht', 'kapsel', 'legendaer', null, 'design-winternacht', null, 'weihnachten-2026', '2026-12-01', '2027-01-06', true, 5030),

-- ------------------------------------------------ Cobblemon-Event: vorbereitet, INAKTIV (aktiv=false, Daten setzen beim Serverstart)
-- Eigene Motive, keine echten Namen oder Bilder aus Pokemon.
  ('cob-sticker-fangkugel', 'sticker', 'Fangkugel', 'kapsel', 'gewoehnlich', null, null, '⚪', 'cobblemon', null, null, false, 6000),
  ('cob-farbe-wiese', 'farbe', 'Wildwiese', 'kapsel', 'gewoehnlich', null, 'farbe-wiese', null, 'cobblemon', null, null, false, 6001),
  ('cob-paket-begleiter', 'emoji_paket', 'Wilde Begleiter', 'kapsel', 'selten', null, null, '🦎 🐢 🦊 🌿 🔥 💧', 'cobblemon', null, null, false, 6010),
  ('cob-rahmen-wildnis', 'rahmen', 'Wildnis', 'kapsel', 'episch', null, 'rahmen-wildnis', null, 'cobblemon', null, null, false, 6020),

-- ------------------------------------------------ Belohnungen (nicht kaufbar, nicht ziehbar)
  ('rahmen-hundert', 'rahmen', 'Hundert', 'belohnung', null, null, 'rahmen-hundert', null, null, null, null, true, 9000)
on conflict (id) do update set art = excluded.art, name = excluded.name, quelle = excluded.quelle, stufe = excluded.stufe,
  preis = excluded.preis, klasse = excluded.klasse, wert = excluded.wert, event = excluded.event, aktiv_von = excluded.aktiv_von,
  aktiv_bis = excluded.aktiv_bis, aktiv = excluded.aktiv, sort = excluded.sort;

commit;

-- Cobblemon-Event spaeter einschalten (Beispiel):
-- update public.pk_items set aktiv = true, aktiv_von = '2027-03-01', aktiv_bis = '2027-03-31' where event = 'cobblemon';
-- Pruefen: select ergebnis, promille from public.pk_chancen order by sort;  -- Summe 1000
