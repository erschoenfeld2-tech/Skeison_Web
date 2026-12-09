// Erzeugt die Reihen der Watchlist (site/shared/watchlist-daten/*.json) aus den kompakten Tabellen unten.
//   node tools/watchlist-daten.mjs
// Stand: 9.12.2026, nur bereits erschienene Titel. Herkunft jeder Angabe: site/shared/watchlist-daten/QUELLEN.md.
// Grundsatz: Was keine Quelle belegt, bleibt leer (spielt/spielt_jahr/laufzeit_min = null), nichts wird geraten.
// Spalten je Eintrag (Array):
//   id, titel (deutsch), original, typ ('film'|'serie'|'special'), staffel, unterreihe, aera, erschienen ('JJJJ' oder 'JJJJ-MM-TT'),
//   spielt (Text, nur belegt), spielt_jahr (Zahl, nur belegt), optional, chrono (true = in der Zeitleiste eingeordnet),
//   laufzeit_min (nur Filme mit belegter Laufzeit), grund, quelle (URL)
// Die Reihenfolge der Zeilen IST die chronologische Reihenfolge (chrono_pos). Zeilen mit chrono=false stehen in der
// chronologischen Ansicht unter "Ohne feste Einordnung". release_pos ergibt sich aus dem Erscheinungsdatum.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ZIEL = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site/shared/watchlist-daten');
const W = t => 'https://en.wikipedia.org/wiki/' + t;
const D = t => 'https://de.wikipedia.org/wiki/' + t;

const MCU_TL = W('Marvel_Cinematic_Universe_timeline');
const MCU_TV = W('List_of_Marvel_Cinematic_Universe_television_series_(Marvel_Studios)');
const MCU_FILME = W('List_of_Marvel_Cinematic_Universe_films');

// ------------------------------------------------------------------------------------------------ MCU
const mcu = {
  id: 'mcu', titel: 'Marvel Cinematic Universe', kurz: 'MCU', kuerzel: 'MCU',
  beschreibung: 'Alle Filme und Disney+-Serien von Marvel Studios, von Iron Man (2008) bis heute.',
  hinweis: 'Chronologisch nach der Zeitleiste auf Wikipedia, die der Disney+-Reihenfolge und dem offiziellen Zeitleisten-Buch von Marvel Studios (2023) folgt. ' +
    'Einige Jahresangaben widersprechen sich zwischen Buch und Filmen (z. B. Spider-Man: Homecoming); Marvel vermeidet laut Wikipedia inzwischen genaue Jahreszahlen. ' +
    'Die Netflix-Serien (Daredevil, Jessica Jones …) wurden 2024 in die Disney+-Zeitleiste aufgenommen, sind hier aber nicht enthalten (nicht von Marvel Studios). ' +
    'Spider-Man: Brand New Day und Your Friendly Neighborhood Spider-Man ordnet die Quelle noch nicht ein.',
  standard: 'chrono',
  theme: { akzent: '#e62429', akzent2: '#f5b301', hinter: 'radial-gradient(900px 420px at 100% -10%, rgba(230,36,41,.30), transparent 70%), radial-gradient(700px 360px at 0% 0%, rgba(245,179,1,.14), transparent 70%), #0d0708', muster: 'linien' },
  unterreihen: [
    ['avengers', 'Avengers', 'AV', '#ffc53d'], ['ironman', 'Iron Man', 'IM', '#ff4d4d'], ['cap', 'Captain America', 'CA', '#4f8cff'],
    ['thor', 'Thor', 'TH', '#3dd6ff'], ['hulk', 'Hulk', 'HU', '#4ade80'], ['guardians', 'Guardians of the Galaxy', 'GG', '#c26bff'],
    ['spider', 'Spider-Man', 'SP', '#ff4f7b'], ['antman', 'Ant-Man', 'AM', '#2dd4bf'], ['strange', 'Doctor Strange', 'DS', '#ff8a3d'],
    ['panther', 'Black Panther', 'BP', '#8b6cff'], ['marvels', 'Captain Marvel', 'CM', '#e8e23d'], ['wanda', 'Wanda & Vision', 'WV', '#ff5fe0'],
    ['multi', 'Loki & Multiversum', 'LM', '#9be15d'], ['street', 'Street-Level', 'SL', '#9aa3b5'], ['solo', 'Einzelgeschichten', 'EG', '#f0e6d2']
  ],
  eintraege: [
    ['eyes-of-wakanda', 'Eyes of Wakanda', 'Eyes of Wakanda', 'serie', null, 'panther', 'Vor der Neuzeit', '2025-08-01', '1260 v. Chr. bis 1896 n. Chr. (je Folge anders)', null, true, true, null, 'Animierte Geschichten über Krieger aus Wakanda in verschiedenen Jahrhunderten; steht deshalb ganz am Anfang. Für die Hauptgeschichte nicht nötig.', MCU_TL],
    ['captain-america-1', 'Captain America: The First Avenger', 'Captain America: The First Avenger', 'film', null, 'cap', 'Vor der Neuzeit', '2011-07-22', '1943–1945', 1943, false, true, 124, 'Spielt im Zweiten Weltkrieg und ist damit der früheste Film der Zeitleiste.', W('Captain_America:_The_First_Avenger')],
    ['captain-marvel', 'Captain Marvel', 'Captain Marvel', 'film', null, 'marvels', 'Vor der Neuzeit', '2019-03-08', '1995', 1995, false, true, 124, 'Spielt 1995, also lange vor Iron Man, obwohl er erst 2019 erschien.', W('Captain_Marvel_(film)')],
    ['iron-man', 'Iron Man', 'Iron Man', 'film', null, 'ironman', 'Die Anfänge', '2008-05-02', '2008 (laut Zeitleisten-Buch)', 2008, false, true, 126, 'Der erste MCU-Film. Das Zeitleisten-Buch setzt ihn auf 2008, eine ältere Grafik auf 2010.', W('Iron_Man_(2008_film)')],
    ['iron-man-2', 'Iron Man 2', 'Iron Man 2', 'film', null, 'ironman', 'Die Anfänge', '2010-05-07', '2010 (laut Zeitleisten-Buch)', 2010, false, true, 125, 'Spielt etwa sechs Monate nach Iron Man.', W('Iron_Man_2')],
    ['hulk', 'Der unglaubliche Hulk', 'The Incredible Hulk', 'film', null, 'hulk', 'Die Anfänge', '2008-06-13', '2010 (laut Zeitleisten-Buch)', 2010, false, true, 112, 'Erschien direkt nach Iron Man, spielt laut Zeitleiste aber etwa zur Zeit von Iron Man 2.', W('The_Incredible_Hulk_(film)')],
    ['thor', 'Thor', 'Thor', 'film', null, 'thor', 'Die Anfänge', '2011-05-06', '2010 (laut Zeitleisten-Buch)', 2010, false, true, 114, 'Läuft laut Zeitleiste in derselben Woche wie Iron Man 2 und Hulk.', W('Thor_(film)')],
    ['avengers-1', 'Marvel’s The Avengers', 'The Avengers', 'film', null, 'avengers', 'Die Anfänge', '2012-05-04', '2012', 2012, false, true, 143, 'Führt alle Helden der ersten Phase zusammen.', W('The_Avengers_(2012_film)')],
    ['thor-2', 'Thor – The Dark Kingdom', 'Thor: The Dark World', 'film', null, 'thor', 'Nach New York', '2013-11-08', 'Herbst 2013', 2013, false, true, 112, 'Spielt laut Zeitleiste vor Iron Man 3, obwohl er danach erschien.', W('Thor:_The_Dark_World')],
    ['iron-man-3', 'Iron Man 3', 'Iron Man 3', 'film', null, 'ironman', 'Nach New York', '2013-05-03', 'Dezember 2013 bis Anfang 2014', 2013, false, true, 130, 'Spielt zu Weihnachten nach den Ereignissen von The Avengers.', W('Iron_Man_3')],
    ['captain-america-2', 'The Return of the First Avenger', 'Captain America: The Winter Soldier', 'film', null, 'cap', 'Nach New York', '2014-04-04', 'Frühjahr 2014', 2014, false, true, 136, 'Spielt im Frühjahr 2014.', W('Captain_America:_The_Winter_Soldier')],
    ['guardians-1', 'Guardians of the Galaxy', 'Guardians of the Galaxy', 'film', null, 'guardians', 'Nach New York', '2014-08-01', '2014', 2014, false, true, 122, 'Laut Wikipedia ausdrücklich 2014.', W('Guardians_of_the_Galaxy_(film)')],
    ['guardians-2', 'Guardians of the Galaxy Vol. 2', 'Guardians of the Galaxy Vol. 2', 'film', null, 'guardians', 'Nach New York', '2017-05-05', '2014', 2014, false, true, 136, 'Spielt nur wenige Monate nach Teil 1, noch 2014, obwohl er erst 2017 erschien.', W('Guardians_of_the_Galaxy_Vol._2')],
    ['i-am-groot-s1', 'Ich bin Groot', 'I Am Groot', 'serie', 1, 'guardians', 'Nach New York', '2022-08-10', '2014', 2014, true, true, null, 'Kurzfilme mit Baby-Groot zwischen den Guardians-Filmen. Für die Hauptgeschichte nicht nötig.', MCU_TL],
    ['i-am-groot-s2', 'Ich bin Groot', 'I Am Groot', 'serie', 2, 'guardians', 'Nach New York', '2023-09-06', '2014 (laut Grafik)', 2014, true, true, null, 'Weitere Kurzfilme mit Baby-Groot. Für die Hauptgeschichte nicht nötig.', MCU_TL],
    ['avengers-2', 'Avengers: Age of Ultron', 'Avengers: Age of Ultron', 'film', null, 'avengers', 'Nach New York', '2015-05-01', 'Frühjahr 2015', 2015, false, true, 141, 'Spielt im Frühjahr 2015.', W('Avengers:_Age_of_Ultron')],
    ['ant-man', 'Ant-Man', 'Ant-Man', 'film', null, 'antman', 'Nach New York', '2015-07-17', 'Sommer 2015', 2015, false, true, 117, 'Spielt im Sommer nach Age of Ultron.', W('Ant-Man_(film)')],
    ['captain-america-3', 'The First Avenger: Civil War', 'Captain America: Civil War', 'film', null, 'cap', 'Spaltung und Infinity War', '2016-05-06', 'Frühjahr 2016', 2016, false, true, 147, 'Beginnt ein Jahr nach Age of Ultron.', W('Captain_America:_Civil_War')],
    ['black-widow', 'Black Widow', 'Black Widow', 'film', null, 'solo', 'Spaltung und Infinity War', '2021-07-09', 'Frühjahr bis Sommer 2016', 2016, false, true, 134, 'Spielt direkt nach Civil War, erschien aber erst 2021.', W('Black_Widow_(2021_film)')],
    ['black-panther', 'Black Panther', 'Black Panther', 'film', null, 'panther', 'Spaltung und Infinity War', '2018-02-16', 'Sommer 2016', 2016, false, true, 134, 'Spielt kurz nach Civil War.', W('Black_Panther_(film)')],
    ['spider-man-1', 'Spider-Man: Homecoming', 'Spider-Man: Homecoming', 'film', null, 'spider', 'Spaltung und Infinity War', '2017-07-07', 'Herbst 2016', 2016, false, true, 133, 'Spielt nach Civil War. Die Einblendung „acht Jahre später“ im Film gilt laut Wikipedia als Fehler.', W('Spider-Man:_Homecoming')],
    ['doctor-strange-1', 'Doctor Strange', 'Doctor Strange', 'film', null, 'strange', 'Spaltung und Infinity War', '2016-11-04', 'über ein Jahr, endet Ende 2016', 2016, false, true, 115, 'Die Handlung zieht sich über ein ganzes Jahr und endet Ende 2016.', W('Doctor_Strange_(2016_film)')],
    ['thor-3', 'Thor: Tag der Entscheidung', 'Thor: Ragnarok', 'film', null, 'thor', 'Spaltung und Infinity War', '2017-11-03', 'Herbst 2017', 2017, false, true, 130, 'Spielt vier Jahre nach The Dark Kingdom.', W('Thor:_Ragnarok')],
    ['ant-man-2', 'Ant-Man and the Wasp', 'Ant-Man and the Wasp', 'film', null, 'antman', 'Spaltung und Infinity War', '2018-07-06', 'Frühjahr 2018', 2018, false, true, 118, 'Zwei Jahre nach Civil War und kurz vor Infinity War.', W('Ant-Man_and_the_Wasp')],
    ['avengers-3', 'Avengers: Infinity War', 'Avengers: Infinity War', 'film', null, 'avengers', 'Spaltung und Infinity War', '2018-04-27', 'Frühjahr 2018', 2018, false, true, 149, 'Zwei Jahre nach Civil War.', W('Avengers:_Infinity_War')],
    ['avengers-4', 'Avengers: Endgame', 'Avengers: Endgame', 'film', null, 'avengers', 'Spaltung und Infinity War', '2019-04-26', '2018, nach fünf Jahren Zeitsprung bis 2023', 2023, false, true, 181, 'Beginnt direkt nach Infinity War und endet nach einem Zeitsprung von fünf Jahren 2023.', W('Avengers:_Endgame')],
    ['loki-s1', 'Loki', 'Loki', 'serie', 1, 'multi', 'Nach Endgame', '2021-06-09', 'außerhalb der Zeit', null, false, true, null, 'Spielt außerhalb der normalen Zeitlinie; die Zeitleiste setzt die Serie nach Endgame.', MCU_TL],
    ['what-if-s1', 'What If…?', 'What If...?', 'serie', 1, 'multi', 'Nach Endgame', '2021-08-11', 'in anderen Zeitlinien', null, true, true, null, 'Animierte „Was wäre wenn“-Geschichten in anderen Zeitlinien. Für die Hauptgeschichte nicht nötig.', MCU_TL],
    ['marvel-zombies', 'Marvel Zombies', 'Marvel Zombies', 'serie', null, 'multi', 'Nach Endgame', '2025-09-24', '2023, in einer anderen Realität', 2023, true, true, null, 'Spielt in der Zombie-Realität aus What If…? und nicht in der Hauptzeitlinie.', MCU_TL],
    ['wandavision', 'WandaVision', 'WandaVision', 'serie', null, 'wanda', 'Nach Endgame', '2021-01-15', 'Herbst 2023', 2023, false, true, null, 'Spielt drei Wochen nach Endgame.', MCU_TL],
    ['shang-chi', 'Shang-Chi and the Legend of the Ten Rings', 'Shang-Chi and the Legend of the Ten Rings', 'film', null, 'solo', 'Nach Endgame', '2021-09-03', 'Frühjahr 2024', 2024, false, true, 132, 'Spielt im Frühjahr 2024.', W('Shang-Chi_and_the_Legend_of_the_Ten_Rings')],
    ['falcon-winter-soldier', 'The Falcon and the Winter Soldier', 'The Falcon and the Winter Soldier', 'serie', null, 'cap', 'Nach Endgame', '2021-03-19', 'Frühjahr bis Sommer 2024', 2024, false, true, null, 'Spielt sechs Monate nach Endgame; Sam Wilson übernimmt das Schild.', MCU_TL],
    ['spider-man-2', 'Spider-Man: Far From Home', 'Spider-Man: Far From Home', 'film', null, 'spider', 'Nach Endgame', '2019-07-02', 'Sommer 2024', 2024, false, true, 129, 'Beginnt acht Monate nach Endgame, 2024.', W('Spider-Man:_Far_From_Home')],
    ['eternals', 'Eternals', 'Eternals', 'film', null, 'solo', 'Nach Endgame', '2021-11-05', '2024', 2024, false, true, 156, 'Die Gegenwartshandlung spielt 2024.', W('Eternals_(film)')],
    ['spider-man-3', 'Spider-Man: No Way Home', 'Spider-Man: No Way Home', 'film', null, 'spider', 'Nach Endgame', '2021-12-17', 'Herbst bis Dezember 2024', 2024, false, true, 148, 'Schließt direkt an Far From Home an.', W('Spider-Man:_No_Way_Home')],
    ['doctor-strange-2', 'Doctor Strange in the Multiverse of Madness', 'Doctor Strange in the Multiverse of Madness', 'film', null, 'strange', 'Nach Endgame', '2022-05-06', 'Herbst 2024', 2024, false, true, 126, 'Setzt WandaVision und No Way Home voraus.', W('Doctor_Strange_in_the_Multiverse_of_Madness')],
    ['hawkeye', 'Hawkeye', 'Hawkeye', 'serie', null, 'street', 'Nach Endgame', '2021-11-24', 'Weihnachten 2024', 2024, false, true, null, 'Spielt in der Weihnachtszeit 2024.', MCU_TL],
    ['moon-knight', 'Moon Knight', 'Moon Knight', 'serie', null, 'solo', 'Neue Helden', '2022-03-30', 'Frühjahr 2025', 2025, false, true, null, 'Spielt im Frühjahr 2025.', MCU_TL],
    ['black-panther-2', 'Black Panther: Wakanda Forever', 'Black Panther: Wakanda Forever', 'film', null, 'panther', 'Neue Helden', '2022-11-11', 'Frühjahr 2025', 2025, false, true, 161, 'Spielt im Frühjahr 2025.', W('Black_Panther:_Wakanda_Forever')],
    ['echo', 'Echo', 'Echo', 'serie', null, 'street', 'Neue Helden', '2024-01-09', 'Mai 2025', 2025, false, true, null, 'Spielt nach Hawkeye, im Mai 2025.', MCU_TL],
    ['she-hulk', 'She-Hulk: Die Anwältin', 'She-Hulk: Attorney at Law', 'serie', null, 'hulk', 'Neue Helden', '2022-08-18', 'Ende 2024 bis Herbst 2025', 2025, false, true, null, 'Die Handlung reicht von Ende 2024 bis Herbst 2025.', MCU_TL],
    ['ms-marvel', 'Ms. Marvel', 'Ms. Marvel', 'serie', null, 'marvels', 'Neue Helden', '2022-06-08', 'Herbst 2025', 2025, false, true, null, 'Führt Kamala Khan ein, die in The Marvels wiederkommt.', MCU_TL],
    ['thor-4', 'Thor: Love and Thunder', 'Thor: Love and Thunder', 'film', null, 'thor', 'Neue Helden', '2022-07-08', 'Herbst 2025', 2025, false, true, 119, 'Spielt laut Zeitleiste im Herbst 2025.', W('Thor:_Love_and_Thunder')],
    ['ironheart', 'Ironheart', 'Ironheart', 'serie', null, 'ironman', 'Neue Helden', '2025-06-24', 'Ende 2025', 2025, false, true, null, 'Riri Williams aus Wakanda Forever; spielt Ende 2025.', MCU_TL],
    ['werewolf-by-night', 'Werewolf by Night', 'Werewolf by Night', 'special', null, 'solo', 'Neue Helden', '2022-10-07', 'Herbst 2025 (laut Buch, unsicher)', null, true, true, null, 'Eigenständiges Horror-Special; das Zeitleisten-Buch ordnet es nur unsicher ein.', MCU_TL],
    ['guardians-holiday', 'The Guardians of the Galaxy Holiday Special', 'The Guardians of the Galaxy Holiday Special', 'special', null, 'guardians', 'Neue Helden', '2022-11-25', 'Dezember 2025', 2025, true, true, null, 'Weihnachts-Special vor Guardians Vol. 3. Kurz, aber für die Hauptgeschichte nicht nötig.', MCU_TL],
    ['ant-man-3', 'Ant-Man and the Wasp: Quantumania', 'Ant-Man and the Wasp: Quantumania', 'film', null, 'antman', 'Neue Helden', '2023-02-17', '2026', 2026, false, true, 124, 'Laut Wikipedia 2026.', W('Ant-Man_and_the_Wasp:_Quantumania')],
    ['guardians-3', 'Guardians of the Galaxy Vol. 3', 'Guardians of the Galaxy Vol. 3', 'film', null, 'guardians', 'Neue Helden', '2023-05-05', '2026', 2026, false, true, 150, 'Spielt laut Zeitleiste 2026.', W('Guardians_of_the_Galaxy_Vol._3')],
    ['secret-invasion', 'Secret Invasion', 'Secret Invasion', 'serie', null, 'solo', 'Neue Helden', '2023-06-21', '2026', 2026, false, true, null, 'Nick Fury und die Skrulls; spielt laut Zeitleiste 2026.', MCU_TL],
    ['the-marvels', 'The Marvels', 'The Marvels', 'film', null, 'marvels', 'Neue Helden', '2023-11-10', '2026', 2026, false, true, 105, 'Bringt Captain Marvel, Ms. Marvel und Monica Rambeau zusammen.', W('The_Marvels')],
    ['loki-s2', 'Loki', 'Loki', 'serie', 2, 'multi', 'Neue Helden', '2023-10-05', 'außerhalb der Zeit', null, false, true, null, 'Spielt wieder außerhalb der normalen Zeitlinie; steht laut Zeitleiste hier.', MCU_TL],
    ['what-if-s2', 'What If…?', 'What If...?', 'serie', 2, 'multi', 'Neue Helden', '2023-12-22', 'in anderen Zeitlinien', null, true, true, null, 'Weitere „Was wäre wenn“-Geschichten. Für die Hauptgeschichte nicht nötig.', MCU_TL],
    ['deadpool-wolverine', 'Deadpool & Wolverine', 'Deadpool & Wolverine', 'film', null, 'solo', 'Neue Helden', '2024-07-26', '2024 (laut Zeitleiste)', 2024, false, true, 128, 'Verbindet die alte X-Men-Reihe mit dem MCU; die Zeitleiste setzt ihn hier ein.', W('Deadpool_%26_Wolverine')],
    ['agatha', 'Agatha All Along', 'Agatha All Along', 'serie', null, 'wanda', 'Neue Helden', '2024-09-18', '2026', 2026, false, true, null, 'Agatha aus WandaVision; spielt laut Zeitleiste 2026.', MCU_TL],
    ['what-if-s3', 'What If…?', 'What If...?', 'serie', 3, 'multi', 'Neue Helden', '2024-12-22', 'in anderen Zeitlinien', null, true, true, null, 'Letzte Staffel der „Was wäre wenn“-Geschichten. Für die Hauptgeschichte nicht nötig.', MCU_TL],
    ['daredevil-ba-s1', 'Daredevil: Born Again', 'Daredevil: Born Again', 'serie', 1, 'street', 'Ab 2026', '2025-03-04', 'Prolog Ende 2025, sonst Ende 2026 bis Anfang 2027', 2026, false, true, null, 'Spielt größtenteils Ende 2026.', MCU_TL],
    ['captain-america-4', 'Captain America: Brave New World', 'Captain America: Brave New World', 'film', null, 'cap', 'Ab 2026', '2025-02-14', 'November 2026 bis Anfang 2027', 2027, false, true, 118, 'Sam Wilson als neuer Captain America; spielt vor allem Anfang 2027.', W('Captain_America:_Brave_New_World')],
    ['thunderbolts', 'Thunderbolts*', 'Thunderbolts*', 'film', null, 'solo', 'Ab 2026', '2025-05-02', 'später 2027', 2027, false, true, 127, 'Spielt nach Brave New World.', W('Thunderbolts*')],
    ['fantastic-four', 'The Fantastic Four: First Steps', 'The Fantastic Four: First Steps', 'film', null, 'solo', 'Ab 2026', '2025-07-25', '1964, in einem anderen Universum', 1964, false, true, 114, 'Spielt in einem eigenen Universum (Erde-828) im Jahr 1964; die Zeitleiste setzt ihn nach Erscheinen ein.', W('The_Fantastic_Four:_First_Steps')],
    ['wonder-man', 'Wonder Man', 'Wonder Man', 'serie', null, 'solo', 'Ab 2026', '2026-01-27', 'Ende 2025 bis Mitte 2027', 2027, false, true, null, 'Die Handlung reicht von Ende 2025 bis Mitte 2027.', MCU_TL],
    ['daredevil-ba-s2', 'Daredevil: Born Again', 'Daredevil: Born Again', 'serie', 2, 'street', 'Ab 2026', '2026-03-24', '2027 (laut Grafik)', 2027, false, true, null, 'Setzt Staffel 1 fort.', MCU_TL],
    ['punisher-special', 'The Punisher: One Last Kill', 'The Punisher: One Last Kill', 'special', null, 'street', 'Ab 2026', '2026-05-12', '2027 (laut Grafik)', 2027, true, true, null, 'Special mit dem Punisher nach Daredevil: Born Again. Für die Hauptgeschichte nicht nötig.', MCU_TL],
    ['visionquest', 'VisionQuest', 'VisionQuest', 'serie', null, 'wanda', 'Ab 2026', '2026-10-13', '2028', 2028, false, true, null, 'Vision nach WandaVision; spielt laut Zeitleiste 2028.', MCU_TV],
    ['spider-man-4', 'Spider-Man: Brand New Day', 'Spider-Man: Brand New Day', 'film', null, 'spider', 'Ohne feste Einordnung', '2026-07-31', null, null, false, false, 145, 'Die Wikipedia-Zeitleiste ordnet den Film noch nicht ein. Er setzt No Way Home fort.', W('Spider-Man:_Brand_New_Day')],
    ['spider-man-friendly', 'Your Friendly Neighborhood Spider-Man', 'Your Friendly Neighborhood Spider-Man', 'serie', null, 'spider', 'Ohne feste Einordnung', '2025-01-29', 'in einem eigenen Universum', null, true, false, null, 'Animierte Serie in einem eigenen Universum außerhalb der Hauptzeitlinie.', MCU_TV]
  ]
};
const MCU_PHASE = { 2008: 1, 2009: 1, 2010: 1, 2011: 1, 2012: 1, 2013: 2, 2014: 2, 2015: 2 };
mcu.erscheinung_gruppe = e => {
  // Phasen laut Wikipedia (Filmliste/Serienliste); Phase 3 endet mit Far From Home (Juli 2019)
  const d = e.erschienen;
  if (MCU_PHASE[+d.slice(0, 4)]) return 'Phase ' + MCU_PHASE[+d.slice(0, 4)];
  if (d <= '2019-07-02') return 'Phase 3';
  if (d < '2023-01-01') return 'Phase 4';
  if (d < '2025-07-01') return 'Phase 5';
  return 'Phase 6';
};
// Phase-5/6-Ausnahmen laut Wikipedia: Ironheart (Juni 2025) gehoert noch zu Phase 5, Eyes of Wakanda (Aug 2025) zu Phase 6
mcu.phase_fix = { ironheart: 'Phase 5', 'eyes-of-wakanda': 'Phase 6', 'i-am-groot-s1': 'Phase 4', 'werewolf-by-night': 'Phase 4', 'guardians-holiday': 'Phase 4' };

// ------------------------------------------------------------------------------------------------ Star Wars
const SW_SER = W('List_of_Star_Wars_television_series');
const SW_TALES = W('Star_Wars_Tales_(TV_anthology)');
const starwars = {
  id: 'star-wars', titel: 'Star Wars', kurz: 'Star Wars', kuerzel: 'SW',
  beschreibung: 'Die Skywalker-Saga, die Anthology-Filme und die Serien von Lucasfilm.',
  hinweis: 'Die chronologische Reihenfolge ergibt sich aus den Zeitangaben der Wikipedia-Artikel (z. B. „fünf Jahre nach Die Rückkehr der Jedi-Ritter“). ' +
    'Eine offizielle Liste von starwars.com war nicht abrufbar; genaue BBY/ABY-Jahre stehen deshalb nicht dabei. Wo Serien zur gleichen Zeit spielen, ist die Reihenfolge untereinander nicht festgelegt. ' +
    'Die Ära-Abschnitte sind eine grobe Einteilung zur Orientierung.',
  standard: 'chrono',
  theme: { akzent: '#ffe81f', akzent2: '#7fb2ff', hinter: 'radial-gradient(1200px 500px at 50% -20%, rgba(127,178,255,.16), transparent 70%), #05060b', muster: 'sterne' },
  unterreihen: [
    ['saga', 'Skywalker-Saga', 'SK', '#ffe81f'], ['anthology', 'Anthology-Filme', 'AN', '#ff9f43'], ['klonkriege', 'Klonkriege', 'KK', '#5fa8ff'],
    ['imperium', 'Zeit des Imperiums', 'IM', '#ff5c5c'], ['mando', 'Mandalorian & Neue Republik', 'MN', '#b8c4d6'], ['republik', 'Hohe Republik', 'HR', '#e9d7a3'],
    ['erste-ordnung', 'Erste Ordnung', 'EO', '#ff6ad5'], ['geschichten', 'Geschichten & Visionen', 'GV', '#5ee6c6']
  ],
  eintraege: [
    ['junge-jedi-s1', 'Die Abenteuer der jungen Jedi', 'Young Jedi Adventures', 'serie', 1, 'republik', 'Hohe Republik', '2023-05-04', 'in der Hohen Republik', null, true, true, null, 'Kinderserie in der Zeit der Hohen Republik, lange vor den Filmen. Für die Saga nicht nötig.', SW_SER],
    ['junge-jedi-s2', 'Die Abenteuer der jungen Jedi', 'Young Jedi Adventures', 'serie', 2, 'republik', 'Hohe Republik', '2024-08-14', 'in der Hohen Republik', null, true, true, null, 'Zweite Staffel der Kinderserie. Für die Saga nicht nötig.', SW_SER],
    ['junge-jedi-s3', 'Die Abenteuer der jungen Jedi', 'Young Jedi Adventures', 'serie', 3, 'republik', 'Hohe Republik', '2025-12-08', 'in der Hohen Republik', null, true, true, null, 'Dritte Staffel der Kinderserie. Für die Saga nicht nötig.', SW_SER],
    ['acolyte', 'The Acolyte', 'The Acolyte', 'serie', null, 'republik', 'Hohe Republik', '2024-06-04', 'etwa 100 Jahre vor Episode I', null, false, true, null, 'Spielt am Ende der Hohen Republik, etwa 100 Jahre vor Die dunkle Bedrohung.', W('Star_Wars:_The_Acolyte')],
    ['episode-1', 'Episode I – Die dunkle Bedrohung', 'Star Wars: Episode I – The Phantom Menace', 'film', null, 'saga', 'Fall der Jedi', '1999-05-19', null, null, false, true, 134, 'Beginn der Skywalker-Saga: Anakin als Kind.', W('Star_Wars:_Episode_I_%E2%80%93_The_Phantom_Menace')],
    ['episode-2', 'Episode II – Angriff der Klonkrieger', 'Star Wars: Episode II – Attack of the Clones', 'film', null, 'saga', 'Fall der Jedi', '2002-05-16', null, null, false, true, 142, 'Der Beginn der Klonkriege.', W('Star_Wars:_Episode_II_%E2%80%93_Attack_of_the_Clones')],
    ['clone-wars-film', 'Star Wars: The Clone Wars (Film)', 'Star Wars: The Clone Wars', 'film', null, 'klonkriege', 'Fall der Jedi', '2008-08-15', 'zwischen Episode II und III', null, false, true, 98, 'Kinofilm, mit dem die Clone-Wars-Serie beginnt; spielt zwischen Episode II und III.', W('Star_Wars:_The_Clone_Wars_(film)')],
    ...[['2008-10-03'], ['2009'], ['2010'], ['2011'], ['2012'], ['2014'], ['2020-02-21']].map(([d], i) =>
      ['clone-wars-s' + (i + 1), 'Star Wars: The Clone Wars', 'Star Wars: The Clone Wars', 'serie', i + 1, 'klonkriege', 'Fall der Jedi', d, 'zwischen Episode II und III', null, false, true, null,
        i === 6 ? 'Die letzte Staffel endet mit dem Ende der Klonkriege, parallel zu Episode III.' : 'Die Klonkriege zwischen Episode II und III.', D('Star_Wars:_The_Clone_Wars_(Fernsehserie)')]),
    ['tales-of-the-jedi', 'Star Wars: Tales of the Jedi', 'Tales of the Jedi', 'serie', null, 'geschichten', 'Fall der Jedi', '2022-10-26', 'zur Zeit der Prequel-Filme', null, true, true, null, 'Kurze Geschichten aus der Zeit der Prequel-Filme. Für die Saga nicht nötig.', SW_TALES],
    ['episode-3', 'Episode III – Die Rache der Sith', 'Star Wars: Episode III – Revenge of the Sith', 'film', null, 'saga', 'Fall der Jedi', '2005-05-19', 'Ende der Klonkriege', null, false, true, 140, 'Das Ende der Klonkriege und Anakins Fall.', W('Star_Wars:_Episode_III_%E2%80%93_Revenge_of_the_Sith')],
    ...[['2021-05-04'], ['2023-01-04'], ['2024-02-21']].map(([d], i) =>
      ['bad-batch-s' + (i + 1), 'Star Wars: The Bad Batch', 'Star Wars: The Bad Batch', 'serie', i + 1, 'klonkriege', 'Herrschaft des Imperiums', d, 'nach Order 66', null, false, true, null,
        i ? 'Setzt die vorige Staffel fort.' : 'Beginnt kurz nach Order 66 und spielt zwischen The Clone Wars und Rebels.', D('Star_Wars:_The_Bad_Batch')]),
    ['tales-of-the-empire', 'Star Wars: Tales of the Empire', 'Tales of the Empire', 'serie', null, 'geschichten', 'Herrschaft des Imperiums', '2024-05-04', 'in verschiedenen Zeiten', null, true, false, null, 'Die Folgen spielen zu verschiedenen Zeiten, von den Klonkriegen bis nach dem Fall des Imperiums. Für die Saga nicht nötig.', SW_TALES],
    ['maul-shadow-lord', 'Star Wars: Maul – Shadow Lord', 'Star Wars: Maul – Shadow Lord', 'serie', null, 'klonkriege', 'Herrschaft des Imperiums', '2026-04-06', 'etwa ein Jahr nach den Klonkriegen', null, false, true, null, 'Spielt rund ein Jahr nach den Klonkriegen; überschneidet sich zeitlich mit The Bad Batch.', W('Star_Wars:_Maul_%E2%80%93_Shadow_Lord')],
    ['solo', 'Solo: A Star Wars Story', 'Solo: A Star Wars Story', 'film', null, 'anthology', 'Herrschaft des Imperiums', '2018-05-25', 'etwa zehn Jahre vor Episode IV', null, false, true, 135, 'Spielt etwa zehn Jahre vor Eine neue Hoffnung.', W('Solo:_A_Star_Wars_Story')],
    ['obi-wan', 'Obi-Wan Kenobi', 'Obi-Wan Kenobi', 'serie', null, 'imperium', 'Herrschaft des Imperiums', '2022-05-27', 'zehn Jahre nach Episode III', null, false, true, null, 'Spielt zehn Jahre nach Order 66, also kurz nach Solo.', W('Obi-Wan_Kenobi_(miniseries)')],
    ['tales-of-the-underworld', 'Star Wars: Tales of the Underworld', 'Tales of the Underworld', 'serie', null, 'geschichten', 'Herrschaft des Imperiums', '2025-05-04', 'zur Zeit des Imperiums', null, true, true, null, 'Geschichten aus der Unterwelt während der Herrschaft des Imperiums. Für die Saga nicht nötig.', SW_TALES],
    ['andor-s1', 'Andor', 'Andor', 'serie', 1, 'imperium', 'Herrschaft des Imperiums', '2022-09-21', 'fünf Jahre vor Rogue One', null, false, true, null, 'Beginnt fünf Jahre vor Rogue One; die Staffel erzählt ein Jahr.', W('Andor')],
    ...[['2014-10-03'], ['2015'], ['2016'], ['2017']].map(([d], i) =>
      ['rebels-s' + (i + 1), 'Star Wars Rebels', 'Star Wars Rebels', 'serie', i + 1, 'imperium', 'Herrschaft des Imperiums', d, i ? 'in den Jahren vor Episode IV' : '14 Jahre nach Episode III', null, false, true, null,
        i ? 'Setzt die vorige Staffel fort; die Serie führt bis kurz vor Eine neue Hoffnung.' : 'Beginnt 14 Jahre nach Episode III und fünf Jahre vor Rogue One, also etwa zur Zeit von Andor.', D('Star_Wars_Rebels')]),
    ['andor-s2', 'Andor', 'Andor', 'serie', 2, 'imperium', 'Herrschaft des Imperiums', '2025-04-22', 'die vier Jahre bis Rogue One', null, false, true, null, 'Erzählt die nächsten vier Jahre und endet dort, wo Rogue One beginnt.', W('Andor')],
    ['rogue-one', 'Rogue One: A Star Wars Story', 'Rogue One: A Star Wars Story', 'film', null, 'anthology', 'Zeitalter der Rebellion', '2016-12-16', 'unmittelbar vor Episode IV', null, false, true, 134, 'Endet unmittelbar vor Eine neue Hoffnung.', W('Rogue_One')],
    ['episode-4', 'Episode IV – Eine neue Hoffnung', 'Star Wars (A New Hope)', 'film', null, 'saga', 'Zeitalter der Rebellion', '1977-05-25', null, null, false, true, 121, 'Der erste Star-Wars-Film (früher „Krieg der Sterne“).', W('Star_Wars_(film)')],
    ['episode-5', 'Episode V – Das Imperium schlägt zurück', 'The Empire Strikes Back', 'film', null, 'saga', 'Zeitalter der Rebellion', '1980-05-21', null, null, false, true, 124, 'Fortsetzung von Episode IV.', W('The_Empire_Strikes_Back')],
    ['episode-6', 'Episode VI – Die Rückkehr der Jedi-Ritter', 'Return of the Jedi', 'film', null, 'saga', 'Zeitalter der Rebellion', '1983-05-25', null, null, false, true, 132, 'Der Fall des Imperiums.', W('Return_of_the_Jedi')],
    ['mandalorian-s1', 'The Mandalorian', 'The Mandalorian', 'serie', 1, 'mando', 'Neue Republik', '2019-11-12', 'fünf Jahre nach Episode VI', null, false, true, null, 'Beginnt fünf Jahre nach Die Rückkehr der Jedi-Ritter.', W('The_Mandalorian')],
    ['skeleton-crew', 'Star Wars: Skeleton Crew', 'Star Wars: Skeleton Crew', 'serie', null, 'mando', 'Neue Republik', '2024-12-02', 'etwa fünf Jahre nach dem Fall des Imperiums', null, false, true, null, 'Spielt etwa fünf Jahre nach dem Fall des Imperiums, ungefähr zur Zeit von The Mandalorian.', W('Star_Wars:_Skeleton_Crew')],
    ['mandalorian-s2', 'The Mandalorian', 'The Mandalorian', 'serie', 2, 'mando', 'Neue Republik', '2020-10-30', null, null, false, true, null, 'Setzt Staffel 1 fort.', W('The_Mandalorian')],
    ['boba-fett', 'Das Buch von Boba Fett', 'The Book of Boba Fett', 'serie', null, 'mando', 'Neue Republik', '2021-12-29', 'nach Episode VI', null, false, true, null, 'Spielt nach Die Rückkehr der Jedi-Ritter; Wikipedia beschreibt sie als „Staffel 2,5“ von The Mandalorian, darum vor Staffel 3.', W('The_Book_of_Boba_Fett')],
    ['mandalorian-s3', 'The Mandalorian', 'The Mandalorian', 'serie', 3, 'mando', 'Neue Republik', '2023-03-01', null, null, false, true, null, 'Setzt Staffel 2 und Das Buch von Boba Fett fort.', W('The_Mandalorian')],
    ['ahsoka', 'Ahsoka', 'Ahsoka', 'serie', null, 'mando', 'Neue Republik', '2023-08-22', 'nach dem Fall des Imperiums', null, false, true, null, 'Spielt nach dem Fall des Imperiums in der Zeit von The Mandalorian; führt Geschichten aus Rebels weiter. Genauer Zeitpunkt nicht belegt.', W('Star_Wars:_Ahsoka')],
    ['mandalorian-grogu', 'The Mandalorian and Grogu', 'The Mandalorian and Grogu', 'film', null, 'mando', 'Neue Republik', '2026-05-22', 'nach dem Fall des Imperiums', null, false, true, 132, 'Kinofilm als Fortsetzung der Serie The Mandalorian. Genauer Zeitpunkt nicht belegt, darum nach Staffel 3.', W('The_Mandalorian_and_Grogu')],
    ['resistance-s1', 'Star Wars Resistance', 'Star Wars Resistance', 'serie', 1, 'erste-ordnung', 'Aufstieg der Ersten Ordnung', '2018-10-07', 'sechs Monate vor Episode VII', null, true, true, null, 'Beginnt sechs Monate vor Das Erwachen der Macht und trifft am Ende auf den Film. Für die Saga nicht nötig.', W('Star_Wars_Resistance')],
    ['episode-7', 'Episode VII – Das Erwachen der Macht', 'Star Wars: The Force Awakens', 'film', null, 'saga', 'Aufstieg der Ersten Ordnung', '2015-12-18', null, null, false, true, 138, 'Beginn der Sequel-Trilogie.', W('Star_Wars:_The_Force_Awakens')],
    ['resistance-s2', 'Star Wars Resistance', 'Star Wars Resistance', 'serie', 2, 'erste-ordnung', 'Aufstieg der Ersten Ordnung', '2019-10-06', 'während Episode VIII', null, true, true, null, 'Läuft parallel zu Die letzten Jedi. Für die Saga nicht nötig.', W('Star_Wars_Resistance')],
    ['episode-8', 'Episode VIII – Die letzten Jedi', 'Star Wars: The Last Jedi', 'film', null, 'saga', 'Aufstieg der Ersten Ordnung', '2017-12-15', null, null, false, true, 152, 'Setzt Episode VII direkt fort.', W('Star_Wars:_The_Last_Jedi')],
    ['episode-9', 'Episode IX – Der Aufstieg Skywalkers', 'Star Wars: The Rise of Skywalker', 'film', null, 'saga', 'Aufstieg der Ersten Ordnung', '2019-12-20', null, null, false, true, 141, 'Ende der Skywalker-Saga.', W('Star_Wars:_The_Rise_of_Skywalker')],
    ...[['2021-09-22'], ['2023-05-04'], ['2025-10-29']].map(([d], i) =>
      ['visionen-s' + (i + 1), 'Star Wars: Visionen', 'Star Wars: Visions', 'serie', i + 1, 'geschichten', 'Ohne feste Einordnung', d, null, null, true, false, null, 'Anime-Kurzfilme, die nicht an die offizielle Zeitleiste gebunden sind.', SW_SER])
  ]
};

// ------------------------------------------------------------------------------------------------ X-Men
const XM = D('X-Men_(Filmreihe)'), XMEN = W('X-Men_(film_series)');
const xmen = {
  id: 'x-men', titel: 'X-Men', kurz: 'X-Men', kuerzel: 'XM',
  beschreibung: 'Die X-Men-Filme von 20th Century Fox (2000–2020) und Deadpool & Wolverine.',
  hinweis: 'Die Reihenfolge der X-Men ist umstritten: Mit Zukunft ist Vergangenheit entsteht eine neue Zeitlinie, die alte läuft laut Wikipedia parallel weiter, ' +
    'und mehrere Filme widersprechen sich. Darum ist hier die Erscheinungsreihenfolge Standard. Die chronologische Ansicht ist nur ein Vorschlag nach den belegten Handlungsjahren; ' +
    'Filme ohne belegtes Jahr stehen dort in Erscheinungsreihenfolge.',
  standard: 'release',
  theme: { akzent: '#ffcc00', akzent2: '#2f6bff', hinter: 'radial-gradient(900px 420px at 100% -10%, rgba(47,107,255,.32), transparent 70%), radial-gradient(600px 320px at 0% 0%, rgba(255,204,0,.10), transparent 70%), #05070f', muster: 'x' },
  unterreihen: [
    ['haupt', 'X-Men (erste Trilogie)', 'XM', '#ffcc00'], ['prequel', 'Prequel-Reihe', 'PR', '#4f9bff'], ['wolverine', 'Wolverine', 'WO', '#ff8c2e'],
    ['deadpool', 'Deadpool', 'DP', '#ff3b52'], ['mutants', 'New Mutants', 'NM', '#9b7bff']
  ],
  eintraege: [
    ['origins', 'X-Men Origins: Wolverine', 'X-Men Origins: Wolverine', 'film', null, 'wolverine', 'Vorgeschichte', '2009', 'ab 1845', 1845, false, true, 107, 'Beginnt 1845 mit Wolverines Kindheit und erzählt seine Vorgeschichte.', XM],
    ['first-class', 'X-Men: Erste Entscheidung', 'X-Men: First Class', 'film', null, 'prequel', 'Vorgeschichte', '2011', '1944 und 1962', 1962, false, true, 132, 'Prolog 1944, Haupthandlung 1962: die Anfänge von Professor X und Magneto.', XM],
    ['x-men-1', 'X-Men', 'X-Men', 'film', null, 'haupt', 'Alte Zeitlinie', '2000', null, null, false, true, 104, 'Der erste Film der Reihe; ein Handlungsjahr nennt die Quelle nicht.', XM],
    ['x-men-2', 'X-Men 2', 'X2', 'film', null, 'haupt', 'Alte Zeitlinie', '2003', null, null, false, true, 133, 'Setzt X-Men fort.', XM],
    ['x-men-3', 'X-Men: Der letzte Widerstand', 'X-Men: The Last Stand', 'film', null, 'haupt', 'Alte Zeitlinie', '2006', null, null, false, true, 104, 'Abschluss der ersten Trilogie.', XM],
    ['wolverine-2', 'Wolverine: Weg des Kriegers', 'The Wolverine', 'film', null, 'wolverine', 'Alte Zeitlinie', '2013', null, null, false, true, 126, 'Laut Wikipedia eine Fortsetzung innerhalb der alten Zeitlinie, nach Der letzte Widerstand.', XM],
    ['dofp', 'X-Men: Zukunft ist Vergangenheit', 'X-Men: Days of Future Past', 'film', null, 'prequel', 'Neue Zeitlinie', '2014', '2023 und 1973', 1973, false, true, 151, 'Verbindet beide Besetzungen: Rahmenhandlung 2023, Zeitreise ins Jahr 1973. Danach gibt es eine neue Zeitlinie.', XM],
    ['apocalypse', 'X-Men: Apocalypse', 'X-Men: Apocalypse', 'film', null, 'prequel', 'Neue Zeitlinie', '2016', '1983 (laut Wikipedia-Zusammenfassung)', 1983, false, true, 144, 'Zweiter Film der neuen Zeitlinie.', XM],
    ['dark-phoenix', 'X-Men: Dark Phoenix', 'Dark Phoenix', 'film', null, 'prequel', 'Neue Zeitlinie', '2019', '1992 (laut Wikipedia-Zusammenfassung)', 1992, false, true, 114, 'Letzter Film der Prequel-Reihe.', XM],
    ['new-mutants', 'The New Mutants', 'The New Mutants', 'film', null, 'mutants', 'Eigenständig', '2020', null, null, true, true, 94, 'Eigenständiger Horrorfilm ohne belegtes Handlungsjahr. Für die Hauptgeschichte nicht nötig.', XM],
    ['deadpool-1', 'Deadpool', 'Deadpool', 'film', null, 'deadpool', 'Eigenständig', '2016', null, null, false, true, 108, 'Eigenständig, ohne belegtes Handlungsjahr; steht in Erscheinungsreihenfolge.', XM],
    ['logan', 'Logan – The Wolverine', 'Logan', 'film', null, 'wolverine', 'Eigenständig', '2017', null, null, false, true, 137, 'Wolverines Abschied. Ob Logan zu einer der Zeitlinien gehört, sehen selbst die Macher unterschiedlich.', XMEN],
    ['deadpool-2', 'Deadpool 2', 'Deadpool 2', 'film', null, 'deadpool', 'Eigenständig', '2018', null, null, false, true, 120, 'Setzt Deadpool fort.', XM],
    ['deadpool-wolverine', 'Deadpool & Wolverine', 'Deadpool & Wolverine', 'film', null, 'deadpool', 'Eigenständig', '2024-07-26', null, null, false, true, 128, 'Erster Film nach der Übernahme durch Disney; verbindet die Reihe mit dem MCU.', W('Deadpool_%26_Wolverine')]
  ]
};

// ------------------------------------------------------------------------------------------------ Wizarding World
const HP = D('Harry_Potter_(Filmreihe)'), FB = D('Phantastische_Tierwesen_(Filmreihe)');
const hp = {
  id: 'wizarding-world', titel: 'Harry Potter & Wizarding World', kurz: 'Wizarding World', kuerzel: 'HP',
  beschreibung: 'Die acht Harry-Potter-Filme und die drei Phantastische-Tierwesen-Filme.',
  hinweis: 'Chronologisch kommen die Phantastischen Tierwesen (1920er-Jahre) vor Harry Potter. Die HBO-Serie startet erst am 25. Dezember 2026 und ist darum noch nicht enthalten.',
  standard: 'chrono',
  theme: { akzent: '#d4a640', akzent2: '#7a1f2b', hinter: 'radial-gradient(900px 420px at 100% -10%, rgba(122,31,43,.55), transparent 70%), radial-gradient(600px 320px at 0% 0%, rgba(212,166,64,.12), transparent 70%), #0b0507', muster: 'funken' },
  unterreihen: [['harry', 'Harry Potter', 'HP', '#d4a640'], ['tierwesen', 'Phantastische Tierwesen', 'PT', '#4fb39a']],
  eintraege: [
    ['tierwesen-1', 'Phantastische Tierwesen und wo sie zu finden sind', 'Fantastic Beasts and Where to Find Them', 'film', null, 'tierwesen', 'Grindelwalds Zeit', '2016', '1926', 1926, false, true, 133, 'Spielt 1926 in New York, rund 65 Jahre vor Harry Potter.', W('Fantastic_Beasts_(film_series)')],
    ['tierwesen-2', 'Phantastische Tierwesen: Grindelwalds Verbrechen', 'Fantastic Beasts: The Crimes of Grindelwald', 'film', null, 'tierwesen', 'Grindelwalds Zeit', '2018', '1927', 1927, false, true, 134, 'Spielt 1927, ein paar Monate nach Teil 1.', FB],
    ['tierwesen-3', 'Phantastische Tierwesen: Dumbledores Geheimnisse', 'Fantastic Beasts: The Secrets of Dumbledore', 'film', null, 'tierwesen', 'Grindelwalds Zeit', '2022', 'fünf Jahre nach Teil 2', null, false, true, 142, 'Spielt fünf Jahre nach Grindelwalds Verbrechen.', W('Fantastic_Beasts_(film_series)')],
    ...[['stein-der-weisen', 'Harry Potter und der Stein der Weisen', "Harry Potter and the Philosopher's Stone", '2001', 152],
      ['kammer', 'Harry Potter und die Kammer des Schreckens', 'Harry Potter and the Chamber of Secrets', '2002', 152],
      ['askaban', 'Harry Potter und der Gefangene von Askaban', 'Harry Potter and the Prisoner of Azkaban', '2004', 141],
      ['feuerkelch', 'Harry Potter und der Feuerkelch', 'Harry Potter and the Goblet of Fire', '2005', 157],
      ['phoenix', 'Harry Potter und der Orden des Phönix', 'Harry Potter and the Order of the Phoenix', '2007', 138],
      ['halbblutprinz', 'Harry Potter und der Halbblutprinz', 'Harry Potter and the Half-Blood Prince', '2009', 153]].map(([id, t, o, j, min], i) =>
      [id, t, o, 'film', null, 'harry', 'Harrys Schulzeit', j, (i + 1) + '. Schuljahr', null, false, true, min, 'Harrys ' + (i + 1) + '. Jahr in Hogwarts.', HP]),
    ['heiligtuemer-1', 'Harry Potter und die Heiligtümer des Todes: Teil 1', 'Harry Potter and the Deathly Hallows – Part 1', 'film', null, 'harry', 'Die letzte Schlacht', '2010', 'nach dem 6. Schuljahr', null, false, true, 145, 'Kein Schuljahr mehr: Harry, Ron und Hermine suchen die Horkruxe.', HP],
    ['heiligtuemer-2', 'Harry Potter und die Heiligtümer des Todes: Teil 2', 'Harry Potter and the Deathly Hallows – Part 2', 'film', null, 'harry', 'Die letzte Schlacht', '2011', 'direkt nach Teil 1', null, false, true, 130, 'Setzt Teil 1 fort, bis zur Schlacht um Hogwarts; der Epilog spielt 19 Jahre später.', HP]
  ]
};

// ------------------------------------------------------------------------------------------------ Mittelerde
const HDR = D('Der_Herr_der_Ringe_(Filmtrilogie)'), HOB = D('Der_Hobbit_(Filmtrilogie)'), ROP = W('The_Lord_of_the_Rings:_The_Rings_of_Power');
const hdr = {
  id: 'mittelerde', titel: 'Herr der Ringe & Hobbit', kurz: 'Mittelerde', kuerzel: 'HdR',
  beschreibung: 'Die Herr-der-Ringe- und Hobbit-Trilogien, Die Ringe der Macht und Die Schlacht der Rohirrim.',
  hinweis: 'Chronologisch beginnt Mittelerde mit Die Ringe der Macht im Zweiten Zeitalter. Die Schlacht der Rohirrim spielt etwa 200 Jahre vor dem Hobbit, der Hobbit 60 Jahre vor dem Herrn der Ringe. ' +
    'Genaue Jahreszahlen nennen die gelesenen Quellen nicht. The Hunt for Gollum erscheint erst 2027.',
  standard: 'chrono',
  theme: { akzent: '#d9b44a', akzent2: '#2f6b3a', hinter: 'radial-gradient(900px 420px at 100% -10%, rgba(47,107,58,.45), transparent 70%), radial-gradient(600px 320px at 0% 0%, rgba(217,180,74,.12), transparent 70%), #060a06', muster: 'blatt' },
  unterreihen: [['ringe-der-macht', 'Die Ringe der Macht', 'RM', '#7fc8ff'], ['rohirrim', 'Die Schlacht der Rohirrim', 'RO', '#e08a3c'], ['hobbit', 'Der Hobbit', 'HO', '#9fd36b'], ['hdr', 'Der Herr der Ringe', 'HR', '#d9b44a']],
  eintraege: [
    ...[['2022-09-01'], ['2024-08-29'], ['2026-11-11']].map(([d], i) =>
      ['ringe-der-macht-s' + (i + 1), 'Der Herr der Ringe: Die Ringe der Macht', 'The Lord of the Rings: The Rings of Power', 'serie', i + 1, 'ringe-der-macht', 'Zweites Zeitalter', d, 'im Zweiten Zeitalter', null, false, true, null,
        i ? 'Setzt die vorige Staffel fort.' : 'Spielt im Zweiten Zeitalter, Tausende Jahre vor dem Hobbit: das Schmieden der Ringe.', ROP]),
    ['rohirrim', 'Der Herr der Ringe: Die Schlacht der Rohirrim', 'The Lord of the Rings: The War of the Rohirrim', 'film', null, 'rohirrim', 'Drittes Zeitalter', '2024-12-13', 'etwa 200 Jahre vor dem Hobbit', null, true, true, 134, 'Anime-Film, etwa 200 Jahre bevor Bilbo den Ring findet. Für die Hauptgeschichte nicht nötig.', W('The_Lord_of_the_Rings:_The_War_of_the_Rohirrim')],
    ['hobbit-1', 'Der Hobbit: Eine unerwartete Reise', 'The Hobbit: An Unexpected Journey', 'film', null, 'hobbit', 'Drittes Zeitalter', '2012-12-14', '60 Jahre vor dem Herrn der Ringe', null, false, true, 169, 'Spielt 60 Jahre vor Der Herr der Ringe, erschien aber danach.', HOB],
    ['hobbit-2', 'Der Hobbit: Smaugs Einöde', 'The Hobbit: The Desolation of Smaug', 'film', null, 'hobbit', 'Drittes Zeitalter', '2013-12-13', null, null, false, true, 161, 'Setzt Eine unerwartete Reise fort.', HOB],
    ['hobbit-3', 'Der Hobbit: Die Schlacht der Fünf Heere', 'The Hobbit: The Battle of the Five Armies', 'film', null, 'hobbit', 'Drittes Zeitalter', '2014-12-17', null, null, false, true, 144, 'Abschluss der Hobbit-Trilogie.', HOB],
    ['hdr-1', 'Der Herr der Ringe: Die Gefährten', 'The Lord of the Rings: The Fellowship of the Ring', 'film', null, 'hdr', 'Ringkrieg', '2001', 'im Dritten Zeitalter', null, false, true, 178, 'Beginn der Ringkriegs-Trilogie (Kinofassung).', HDR],
    ['hdr-2', 'Der Herr der Ringe: Die zwei Türme', 'The Lord of the Rings: The Two Towers', 'film', null, 'hdr', 'Ringkrieg', '2002', null, null, false, true, 179, 'Setzt Die Gefährten fort.', HDR],
    ['hdr-3', 'Der Herr der Ringe: Die Rückkehr des Königs', 'The Lord of the Rings: The Return of the King', 'film', null, 'hdr', 'Ringkrieg', '2003', null, null, false, true, 201, 'Abschluss der Trilogie.', HDR]
  ]
};

// ------------------------------------------------------------------------------------------------ DC
// Quellen: en.wikipedia DC Extended Universe und DC Universe (franchise); Laufzeiten aus der Infobox der Einzelartikel (Filme).
// Titel: Originaltitel (deutsche Titel nicht geprueft).
const DCEU = W('DC_Extended_Universe'), DCU = W('DC_Universe_(franchise)');
const dc = {
  id: 'dc', titel: 'DC: DCEU & DCU', kurz: 'DC', kuerzel: 'DC',
  beschreibung: 'Das DC Extended Universe (2013–2023), das neue DC Universe von James Gunn ab 2024 und optional die Elseworlds.',
  hinweis: 'Zwei getrennte Welten: das DC Extended Universe (2013–2023) und das neue DC Universe (ab Dezember 2024, Kapitel 1 „Gods and Monsters“), laut Wikipedia ein „Soft Reboot“. ' +
    'The Suicide Squad und Peacemaker Staffel 1 gelten weitgehend auch im neuen DCU. Die DCEU-Filme nennen laut Wikipedia selten genaue Jahre; die Reihenfolge von Shazam! Fury of the Gods, Aquaman and the Lost Kingdom und The Flash ist darum nur ungefähr. ' +
    'Im DCU spielt Clayface (2026) als erster Film nicht in Erscheinungsreihenfolge. Joker, Joker: Folie à Deux, The Batman und The Penguin gehören zu „DC Elseworlds“ (eigene Welten) und stehen als optionaler Abschnitt am Ende. Laufzeiten aus den Infoboxen der englischen Einzelartikel.',
  standard: 'chrono',
  theme: { akzent: '#2f7bff', akzent2: '#f5c518', muster: 'sterne' },
  unterreihen: [
    ['justice', 'Justice League & Superman (DCEU)', 'JL', '#5b8dff'], ['wonder', 'Wonder Woman', 'WW', '#e8483f'], ['aquaman', 'Aquaman', 'AQ', '#2ec4b6'],
    ['shazam', 'Shazam!', 'SH', '#ffd23f'], ['squad', 'Suicide Squad, Harley & Peacemaker', 'SQ', '#ff4fa3'], ['einzel', 'Einzelfilme', 'EF', '#9aa3b5'],
    ['superman', 'Superman & Supergirl (DCU)', 'SU', '#ff4d4d'], ['monster', 'Creature Commandos & Clayface', 'CC', '#b07cff'], ['lanterns', 'Lanterns', 'LA', '#3ddc84'],
    ['joker', 'Joker (Elseworlds)', 'JO', '#9b5de5'], ['reeves', 'The Batman & The Penguin (Elseworlds)', 'BA', '#8d99ae']
  ],
  eintraege: [
    ['wonder-woman', 'Wonder Woman', 'Wonder Woman', 'film', null, 'wonder', 'DCEU (2013–2023)', '2017-06-02', '1918 (Rahmen in der Gegenwart nach Batman v Superman)', 1918, false, true, 141, 'Spielt im Ersten Weltkrieg und ist damit der früheste DCEU-Film, obwohl er erst 2017 erschien.', DCEU],
    ['wonder-woman-1984', 'Wonder Woman 1984', 'Wonder Woman 1984', 'film', null, 'wonder', 'DCEU (2013–2023)', '2020-12-25', '1984', 1984, false, true, 151, 'Spielt 1984, also lange vor Man of Steel.', DCEU],
    ['man-of-steel', 'Man of Steel', 'Man of Steel', 'film', null, 'justice', 'DCEU (2013–2023)', '2013-06-14', 'nach den beiden Wonder-Woman-Filmen', null, false, true, 143, 'Der erste DCEU-Film; laut Wikipedia spielt er nach Wonder Woman und Wonder Woman 1984.', DCEU],
    ['batman-v-superman', 'Batman v Superman: Dawn of Justice', 'Batman v Superman: Dawn of Justice', 'film', null, 'justice', 'DCEU (2013–2023)', '2016-03-25', '18 Monate nach Man of Steel', null, false, true, 151, 'Spielt 18 Monate nach Man of Steel.', DCEU],
    ['suicide-squad', 'Suicide Squad', 'Suicide Squad', 'film', null, 'squad', 'DCEU (2013–2023)', '2016-08-05', 'etwa ein Jahr nach Batman v Superman', null, false, true, 123, 'Spielt etwa ein Jahr nach Supermans Tod in Batman v Superman.', DCEU],
    ['justice-league', 'Justice League', 'Justice League', 'film', null, 'justice', 'DCEU (2013–2023)', '2017-11-17', 'etwa zwei Jahre nach Supermans Tod', null, false, true, 120, 'Spielt etwa zwei Jahre nach Supermans Tod in Batman v Superman.', DCEU],
    ['zack-snyders-justice-league', 'Zack Snyder’s Justice League', 'Zack Snyder’s Justice League', 'film', null, 'justice', 'DCEU (2013–2023)', '2021-03-18', 'wie Justice League', null, true, true, 242, 'Die Fassung von Zack Snyder erzählt die Geschichte von Justice League neu. Wikipedia führt sie als eigenen Eintrag; für die Reihenfolge reicht eine der beiden Fassungen.', DCEU],
    ['aquaman', 'Aquaman', 'Aquaman', 'film', null, 'aquaman', 'DCEU (2013–2023)', '2018-12-21', 'direkt nach Zack Snyder’s Justice League (laut Jason Momoa)', null, false, true, 143, 'Spielt laut Hauptdarsteller Jason Momoa direkt nach Zack Snyder’s Justice League.', DCEU],
    ['shazam', 'Shazam!', 'Shazam!', 'film', null, 'shazam', 'DCEU (2013–2023)', '2019-04-05', 'Weihnachtszeit 2018', 2018, false, true, 132, 'Spielt zur Weihnachtszeit 2018, nach Aquaman.', DCEU],
    ['birds-of-prey', 'Birds of Prey', 'Birds of Prey', 'film', null, 'squad', 'DCEU (2013–2023)', '2020-02-07', '2020', 2020, false, true, 109, 'Harley Quinn nach Suicide Squad; spielt 2020.', DCEU],
    ['the-suicide-squad', 'The Suicide Squad', 'The Suicide Squad', 'film', null, 'squad', 'DCEU (2013–2023)', '2021-08-05', '2021', 2021, false, true, 132, 'Eigenständige Fortsetzung von Suicide Squad (2016); gilt laut Wikipedia weitgehend auch im neuen DCU.', DCEU],
    ['peacemaker-s1', 'Peacemaker', 'Peacemaker', 'serie', 1, 'squad', 'DCEU (2013–2023)', '2022', 'fünf Monate nach The Suicide Squad', null, false, true, null, 'Ableger von The Suicide Squad. Laut Wikipedia auch im neuen DCU gültig, bis auf den Auftritt der alten Justice League.', DCEU],
    ['black-adam', 'Black Adam', 'Black Adam', 'film', null, 'einzel', 'DCEU (2013–2023)', '2022-10-21', 'kurz nach Peacemaker (Hinweis in einer Zeitung)', null, false, true, 125, 'Spielt laut einem Zeitungs-Hinweis im Film kurz nach Peacemaker.', DCEU],
    ['shazam-2', 'Shazam! Fury of the Gods', 'Shazam! Fury of the Gods', 'film', null, 'shazam', 'DCEU (2013–2023)', '2023-03-17', 'etwa zwei Jahre nach Shazam!', null, false, true, 130, 'Spielt etwa zwei Jahre nach Shazam!.', DCEU],
    ['aquaman-2', 'Aquaman and the Lost Kingdom', 'Aquaman and the Lost Kingdom', 'film', null, 'aquaman', 'DCEU (2013–2023)', '2023-12-22', 'vier Jahre nach Aquaman', null, false, true, 124, 'Spielt vier Jahre nach Aquaman. Wo genau er zwischen den letzten DCEU-Filmen liegt, sagt die Quelle nicht.', DCEU],
    ['the-flash', 'The Flash', 'The Flash', 'film', null, 'einzel', 'DCEU (2013–2023)', '2023-06-16', '2023 (und 2013 in einer anderen Zeitlinie)', 2023, false, true, 144, 'Spielt 2023 und in einer anderen Zeitlinie 2013; setzt die Zeitlinie zurück.', DCEU],
    ['blue-beetle', 'Blue Beetle', 'Blue Beetle', 'film', null, 'einzel', 'DCEU (2013–2023)', '2023-08-18', null, null, false, true, 127, 'Laut Wikipedia der letzte Film der DCEU-Zeitleiste; Jaime Reyes kommt im neuen DCU wieder.', DCEU],
    ['clayface', 'Clayface', 'Clayface', 'film', null, 'monster', 'DCU: Gods and Monsters', '2026-10-23', 'vor Creature Commandos und Superman', null, false, true, 108, 'Laut Wikipedia der erste DCU-Film, der nicht in Erscheinungsreihenfolge spielt: vor Creature Commandos und Superman.', DCU],
    ['creature-commandos-s1', 'Creature Commandos', 'Creature Commandos', 'serie', 1, 'monster', 'DCU: Gods and Monsters', '2024-12-05', 'vor Superman', null, false, true, null, 'Animierte Serie und erster Teil von Kapitel 1 „Gods and Monsters“; spielt vor Superman.', DCU],
    ['superman', 'Superman', 'Superman', 'film', null, 'superman', 'DCU: Gods and Monsters', '2025-07-11', 'Mitte 2025', 2025, false, true, 129, 'Der eigentliche Start des neuen DCU; Superman ist zu dem Zeitpunkt seit drei Jahren bekannt.', DCU],
    ['peacemaker-s2', 'Peacemaker', 'Peacemaker', 'serie', 2, 'squad', 'DCU: Gods and Monsters', '2025-08-21', 'einen Monat nach Superman', null, false, true, null, 'Spielt einen Monat nach Superman und schon in der neuen Welt.', DCU],
    ['supergirl', 'Supergirl', 'Supergirl', 'film', null, 'superman', 'DCU: Gods and Monsters', '2026-06-26', 'zwischen Superman und Man of Tomorrow', null, false, true, 108, 'Spielt zwischen Superman und dem kommenden Man of Tomorrow.', DCU],
    ['lanterns-s1', 'Lanterns', 'Lanterns', 'serie', 1, 'lanterns', 'DCU: Gods and Monsters', '2026-08-16', '2016 und 2026', 2026, false, true, null, 'Spielt in zwei Zeitebenen, 2016 und 2026; dazwischen liegen die Ereignisse von Superman.', DCU],
    ['joker', 'Joker', 'Joker', 'film', null, 'joker', 'DC Elseworlds (eigene Welten)', '2019-10-04', '1981', 1981, true, true, 122, 'Eigene Welt außerhalb von DCEU und DCU (Elseworlds); Arthur Fleck in Gotham 1981.', W('Joker_(2019_film)')],
    ['joker-2', 'Joker: Folie à Deux', 'Joker: Folie à Deux', 'film', null, 'joker', 'DC Elseworlds (eigene Welten)', '2024-10-04', 'zwei Jahre nach Joker', null, true, true, 138, 'Fortsetzung von Joker.', W('Joker:_Folie_%C3%A0_Deux')],
    ['the-batman', 'The Batman', 'The Batman', 'film', null, 'reeves', 'DC Elseworlds (eigene Welten)', '2022-03-04', null, null, true, true, 176, 'Batman von Matt Reeves mit Robert Pattinson; eigene Welt (Elseworlds).', W('The_Batman_(film)')],
    ['the-penguin-s1', 'The Penguin', 'The Penguin', 'serie', 1, 'reeves', 'DC Elseworlds (eigene Welten)', '2024-09-19', 'November 2022, eine Woche nach The Batman', 2022, true, true, null, 'Ableger von The Batman; 8 Folgen.', W('The_Penguin_(TV_series)')]
  ]
};

// ------------------------------------------------------------------------------------------------ MonsterVerse
// Quellen: en.wikipedia Monsterverse und die Artikel der Filme/Serien (Laufzeit aus der Infobox). Originaltitel.
const monsterverse = {
  id: 'monsterverse', titel: 'MonsterVerse: Godzilla & Kong', kurz: 'MonsterVerse', kuerzel: 'MV',
  beschreibung: 'Godzilla, Kong und die Monarch-Serie: Filme ab 2014 und die Serien von Apple TV und Netflix.',
  hinweis: 'Eine offizielle Gesamtreihenfolge nennt Wikipedia nicht. Die Reihenfolge hier folgt den genannten Handlungsjahren (Kong: Skull Island 1973, Godzilla 2014, Monarch 2015 bzw. 2017) ' +
    'und den relativen Angaben (King of the Monsters fünf Jahre nach Godzilla, The New Empire drei Jahre nach Godzilla vs. Kong). Monarch springt zwischen mehreren Jahrzehnten. Godzilla x Kong: Supernova erscheint erst im März 2027.',
  standard: 'chrono',
  theme: { akzent: '#35d0a0', akzent2: '#ff7a1a', muster: 'wellen' },
  unterreihen: [['kong', 'Kong & Skull Island', 'KO', '#d98c3f'], ['godzilla', 'Godzilla', 'GO', '#4fd1ff'], ['monarch', 'Monarch', 'MO', '#e6d36a'], ['titanen', 'Godzilla x Kong', 'GK', '#ff5c8a']],
  eintraege: [
    ['kong-skull-island', 'Kong: Skull Island', 'Kong: Skull Island', 'film', null, 'kong', 'Vor der Enthüllung', '2017-03-10', '1973 (Prolog 1944)', 1973, false, true, 118, 'Spielt 1973 und ist damit der früheste Film, obwohl er nach Godzilla erschien.', W('Kong:_Skull_Island')],
    ['skull-island-s1', 'Skull Island', 'Skull Island', 'serie', 1, 'kong', 'Vor der Enthüllung', '2023-06-22', '1993', 1993, true, true, null, 'Animierte Netflix-Serie als Fortsetzung von Kong: Skull Island; spielt 1993. Für die Hauptgeschichte nicht nötig.', W('Skull_Island_(TV_series)')],
    ['godzilla-2014', 'Godzilla', 'Godzilla', 'film', null, 'godzilla', 'Die Titanen tauchen auf', '2014-05-16', '2014 (Rückblicke 1954 und 1999)', 2014, false, true, 123, 'Der erste Film der Reihe; die Welt erfährt von den Riesenmonstern.', W('Godzilla_(2014_film)')],
    ['monarch-s1', 'Monarch: Legacy of Monsters', 'Monarch: Legacy of Monsters', 'serie', 1, 'monarch', 'Die Titanen tauchen auf', '2023-11-17', '2015, mit Rückblicken in die 1950er', 2015, false, true, null, 'Spielt nach den Ereignissen von Godzilla (2014) und erzählt in Rückblicken die Anfänge von Monarch.', W('Monarch:_Legacy_of_Monsters')],
    ['monarch-s2', 'Monarch: Legacy of Monsters', 'Monarch: Legacy of Monsters', 'serie', 2, 'monarch', 'Die Titanen tauchen auf', '2026-02-27', '2017 und 1957 (weitere Zeitebenen)', 2017, false, true, null, 'Setzt Staffel 1 fort; die Gegenwartshandlung spielt 2017.', W('Monarch:_Legacy_of_Monsters')],
    ['godzilla-kotm', 'Godzilla: King of the Monsters', 'Godzilla: King of the Monsters', 'film', null, 'godzilla', 'Die Titanen tauchen auf', '2019-05-31', 'fünf Jahre nach Godzilla (2014)', null, false, true, 131, 'Fortsetzung von Godzilla; spielt fünf Jahre nach der Enthüllung der Monster.', W('Godzilla:_King_of_the_Monsters_(2019_film)')],
    ['godzilla-vs-kong', 'Godzilla vs. Kong', 'Godzilla vs. Kong', 'film', null, 'titanen', 'Godzilla und Kong', '2021-03-31', 'in der Gegenwart', null, false, true, 113, 'Fortsetzung von Kong: Skull Island und King of the Monsters: Die beiden Stränge treffen sich.', W('Godzilla_vs._Kong')],
    ['godzilla-x-kong', 'Godzilla x Kong: The New Empire', 'Godzilla x Kong: The New Empire', 'film', null, 'titanen', 'Godzilla und Kong', '2024-03-29', 'drei Jahre nach Godzilla vs. Kong', null, false, true, 115, 'Fortsetzung von Godzilla vs. Kong.', W('Godzilla_x_Kong:_The_New_Empire')]
  ]
};

// ------------------------------------------------------------------------------------------------ Conjuring-Universum
// Quellen: en.wikipedia The Conjuring Universe (Zeitleisten-Tabelle), de.wikipedia Conjuring-Universum (deutsche Titel).
// Laufzeiten aus der Infobox der englischen Einzelartikel.
const CJ = W('The_Conjuring_Universe');
const conjuring = {
  id: 'conjuring', titel: 'Conjuring-Universum', kurz: 'Conjuring', kuerzel: 'CJ',
  beschreibung: 'Die Conjuring-Filme mit den Warrens, dazu Annabelle und The Nun.',
  hinweis: 'Alle neun Filme spielen laut englischer Wikipedia zwischen 1952 und 1986; die Reihenfolge folgt deren Zeitleisten-Tabelle. Die deutsche Wikipedia nennt für einzelne Filme abweichende Jahre. ' +
    'Lloronas Fluch zählt laut englischer Wikipedia nicht offiziell dazu und fehlt. Conjuring: First Communion erscheint erst 2027. Laufzeiten aus den Infoboxen der englischen Einzelartikel.',
  standard: 'chrono',
  theme: { akzent: '#d8b26e', akzent2: '#9b2f3c', muster: 'nebel' },
  unterreihen: [['nonne', 'The Nun', 'TN', '#a78bfa'], ['annabelle', 'Annabelle', 'AN', '#ff8fb1'], ['conjuring', 'Die Warrens (Hauptreihe)', 'CJ', '#e8d5a3']],
  eintraege: [
    ['the-nun', 'The Nun', 'The Nun', 'film', null, 'nonne', 'Vor den Warrens', '2018-09-07', '1952', 1952, false, true, 96, 'Spielt 1952 und ist damit der früheste Film; Ableger von Conjuring 2 (der Dämon Valak).', CJ],
    ['the-nun-2', 'The Nun II', 'The Nun II', 'film', null, 'nonne', 'Vor den Warrens', '2023-09-08', '1956', 1956, false, true, 110, 'Fortsetzung von The Nun; spielt 1956.', CJ],
    ['annabelle-2', 'Annabelle 2', 'Annabelle: Creation', 'film', null, 'annabelle', 'Vor den Warrens', '2017-08-11', '1958', 1958, false, true, 110, 'Vorgeschichte zu Annabelle; spielt 1958.', CJ],
    ['annabelle', 'Annabelle', 'Annabelle', 'film', null, 'annabelle', 'Die Fälle der Warrens', '2014-10-03', '1970', 1970, false, true, 99, 'Ableger von Conjuring, spielt laut Zeitleiste 1970 und damit vor dem ersten Conjuring-Fall.', CJ],
    ['conjuring-1', 'Conjuring – Die Heimsuchung', 'The Conjuring', 'film', null, 'conjuring', 'Die Fälle der Warrens', '2013-07-19', '1971', 1971, false, true, 112, 'Der erste Film der Reihe; spielt 1971.', CJ],
    ['annabelle-3', 'Annabelle 3', 'Annabelle Comes Home', 'film', null, 'annabelle', 'Die Fälle der Warrens', '2019-06-26', '1972', 1972, false, true, 106, 'Dritter Annabelle-Film; spielt nach Annabelle und Conjuring.', CJ],
    ['conjuring-2', 'Conjuring 2', 'The Conjuring 2', 'film', null, 'conjuring', 'Die Fälle der Warrens', '2016-06-10', '1977 (London, Enfield)', 1977, false, true, 134, 'Fortsetzung von Conjuring; der Fall in Enfield bei London.', CJ],
    ['conjuring-3', 'Conjuring 3: Im Bann des Teufels', 'The Conjuring: The Devil Made Me Do It', 'film', null, 'conjuring', 'Die Fälle der Warrens', '2021-06-04', '1981', 1981, false, true, 112, 'Dritter Film der Hauptreihe; spielt 1981 rund um einen Gerichtsprozess.', CJ],
    ['conjuring-4', 'Conjuring 4: Das letzte Kapitel', 'The Conjuring: Last Rites', 'film', null, 'conjuring', 'Die Fälle der Warrens', '2025-09-05', '1986', 1986, false, true, 135, 'Vierter Film der Hauptreihe; spielt 1986.', CJ]
  ]
};

// ------------------------------------------------------------------------------------------------ Fast & Furious
// Quellen: en.wikipedia Fast & Furious (Zeitleiste), de.wikipedia Fast & Furious (Filmreihe) (deutsche Titel, Laufzeiten, Reihenfolge).
const FFD = D('Fast_%26_Furious_(Filmreihe)');
const fastfurious = {
  id: 'fast-furious', titel: 'Fast & Furious', kurz: 'Fast & Furious', kuerzel: 'FF',
  beschreibung: 'Die zehn Filme der Hauptreihe und Hobbs & Shaw.',
  hinweis: 'Tokyo Drift erschien 2006 als dritter Film, spielt aber laut Wikipedia erst nach Fast & Furious 6; Teil 7 knüpft an sein Ende an. Darum ist die chronologische Reihenfolge Standard. ' +
    'Die Kurzfilme (Turbo-Charged Prelude, Los Bandoleros) und die Zeichentrickserie Spy Racers sind nicht enthalten. Der letzte Film, Fast Forever, erscheint erst 2028.',
  standard: 'chrono',
  theme: { akzent: '#ff6a00', akzent2: '#00c2ff', muster: 'linien' },
  unterreihen: [['haupt', 'Hauptreihe (Toretto)', 'FF', '#ff8a2e'], ['tokio', 'Tokyo Drift', 'TD', '#ff3d7f'], ['hobbs', 'Hobbs & Shaw', 'HS', '#7bd389']],
  eintraege: [
    ['ff-1', 'The Fast and the Furious', 'The Fast and the Furious', 'film', null, 'haupt', 'Vor Tokyo Drift', '2001-06-22', null, null, false, true, 103, 'Der Anfang der Reihe.', FFD],
    ['ff-2', '2 Fast 2 Furious', '2 Fast 2 Furious', 'film', null, 'haupt', 'Vor Tokyo Drift', '2003-06-06', null, null, false, true, 103, 'Fortsetzung; laut Wikipedia der einzige Film der Hauptreihe ohne Vin Diesel.', FFD],
    ['ff-4', 'Fast & Furious – Neues Modell. Originalteile.', 'Fast & Furious', 'film', null, 'haupt', 'Vor Tokyo Drift', '2009-04-03', 'fünf Jahre nach Teil 1, vor Tokyo Drift', null, false, true, 102, 'Spielt fünf Jahre nach dem ersten Film und noch vor Tokyo Drift.', FFD],
    ['ff-5', 'Fast & Furious Five', 'Fast Five', 'film', null, 'haupt', 'Vor Tokyo Drift', '2011-04-29', 'vor Tokyo Drift', null, false, true, 130, 'Spielt ebenfalls vor Tokyo Drift.', FFD],
    ['ff-6', 'Fast & Furious 6', 'Fast & Furious 6', 'film', null, 'haupt', 'Vor Tokyo Drift', '2013-05-24', 'vor Tokyo Drift', null, false, true, 131, 'Laut Wikipedia der letzte Film, der vor Tokyo Drift spielt.', FFD],
    ['tokyo-drift', 'The Fast and the Furious: Tokyo Drift', 'The Fast and the Furious: Tokyo Drift', 'film', null, 'tokio', 'Ab Tokyo Drift', '2006-06-16', 'nach Fast & Furious 6', null, false, true, 104, 'Erschien als dritter Film, spielt aber erst nach Fast & Furious 6.', FFD],
    ['ff-7', 'Fast & Furious 7', 'Furious 7', 'film', null, 'haupt', 'Ab Tokyo Drift', '2015-04-03', 'anfangs parallel zum Ende von Tokyo Drift', null, false, true, 137, 'Knüpft an das Ende von Tokyo Drift an.', FFD],
    ['ff-8', 'Fast & Furious 8', 'The Fate of the Furious', 'film', null, 'haupt', 'Ab Tokyo Drift', '2017-04-14', null, null, false, true, 136, 'Setzt Teil 7 fort.', FFD],
    ['hobbs-shaw', 'Fast & Furious: Hobbs & Shaw', 'Fast & Furious Presents: Hobbs & Shaw', 'film', null, 'hobbs', 'Ab Tokyo Drift', '2019-08-02', null, null, true, true, 137, 'Ableger mit Hobbs und Shaw; die deutsche Wikipedia ordnet ihn zwischen Teil 8 und 9 ein. Die Hauptreihe geht ohne ihn weiter.', FFD],
    ['ff-9', 'Fast & Furious 9', 'F9', 'film', null, 'haupt', 'Ab Tokyo Drift', '2021-06-25', 'zwei Jahre nach Teil 8', null, false, true, 145, 'Spielt zwei Jahre nach Fast & Furious 8.', FFD],
    ['ff-10', 'Fast & Furious 10', 'Fast X', 'film', null, 'haupt', 'Ab Tokyo Drift', '2023-05-19', 'zwei Jahre nach Teil 9', null, false, true, 141, 'Spielt zwei Jahre nach Teil 9 und zehn Jahre nach Fast Five.', FFD]
  ]
};

// ------------------------------------------------------------------------------------------------ Transformers
// Quellen: en.wikipedia Transformers (film series) (Starts, Laufzeiten-Summe der Infobox), Einzelartikel (Infobox-Laufzeit,
// "Set in 1987/1994", "sequel to ..."), de.wikipedia Transformers (Filmreihe) (deutsche Titel).
const TFS = W('Transformers_(film_series)');
const transformers = {
  id: 'transformers', titel: 'Transformers', kurz: 'Transformers', kuerzel: 'TF',
  beschreibung: 'Die Realfilme von Michael Bay bis Aufstieg der Bestien, dazu der Animationsfilm Transformers One.',
  hinweis: 'Bumblebee spielt laut Wikipedia 1987, Aufstieg der Bestien 1994 und ist die Fortsetzung von Bumblebee; beide stehen darum vor den Bay-Filmen ab 2007. ' +
    'Ära des Untergangs spielt vier Jahre nach Transformers 3. In welchen Jahren die Bay-Filme sonst spielen, nennen die Artikel nicht. ' +
    'Transformers One (2024, animiert) erzählt die Herkunft von Optimus Prime und Megatron auf Cybertron; ob er zur selben Filmwelt gehört, ist nicht eindeutig belegt, darum optional und ohne feste Einordnung. Kurzfilme fehlen.',
  standard: 'chrono',
  theme: { akzent: '#e8432e', akzent2: '#ffcf33', muster: 'linien' },
  unterreihen: [['bumblebee', 'Bumblebee & Bestien', 'BB', '#ffcf33'], ['bay', 'Bay-Filme', 'TF', '#e8432e'], ['one', 'Transformers One', 'T1', '#8fb4ff']],
  eintraege: [
    ['bumblebee', 'Bumblebee', 'Bumblebee', 'film', null, 'bumblebee', 'Vor 2007', '2018-12-21', '1987', 1987, false, true, 114, 'Spielt 1987: Bumblebee landet auf der Erde und freundet sich mit Charlie an.', W('Bumblebee_(film)')],
    ['bestien', 'Transformers: Aufstieg der Bestien', 'Transformers: Rise of the Beasts', 'film', null, 'bumblebee', 'Vor 2007', '2023-06-09', '1994', 1994, false, true, 127, 'Fortsetzung von Bumblebee; spielt 1994 in Brooklyn.', W('Transformers:_Rise_of_the_Beasts')],
    ['tf-1', 'Transformers', 'Transformers', 'film', null, 'bay', 'Bay-Filme', '2007-07-03', null, null, false, true, 143, 'Der erste Film von Michael Bay.', W('Transformers_(film)')],
    ['tf-2', 'Transformers – Die Rache', 'Transformers: Revenge of the Fallen', 'film', null, 'bay', 'Bay-Filme', '2009-06-24', null, null, false, true, 150, 'Fortsetzung von Transformers (2007).', W('Transformers:_Revenge_of_the_Fallen')],
    ['tf-3', 'Transformers 3', 'Transformers: Dark of the Moon', 'film', null, 'bay', 'Bay-Filme', '2011-06-29', null, null, false, true, 154, 'Fortsetzung von Die Rache.', W('Transformers:_Dark_of_the_Moon')],
    ['tf-4', 'Transformers: Ära des Untergangs', 'Transformers: Age of Extinction', 'film', null, 'bay', 'Bay-Filme', '2014-06-27', 'vier Jahre nach Transformers 3', null, false, true, 165, 'Fortsetzung von Transformers 3, spielt vier Jahre später; neue Hauptfigur Cade Yeager.', W('Transformers:_Age_of_Extinction')],
    ['tf-5', 'Transformers: The Last Knight', 'Transformers: The Last Knight', 'film', null, 'bay', 'Bay-Filme', '2017-06-21', null, null, false, true, 149, 'Fortsetzung von Ära des Untergangs.', W('Transformers:_The_Last_Knight')],
    ['tf-one', 'Transformers One', 'Transformers One', 'film', null, 'one', 'Animationsfilm', '2024-09-20', 'auf Cybertron', null, true, false, 104, 'Animierte Herkunftsgeschichte von Optimus Prime und Megatron; Verbindung zu den Realfilmen nicht eindeutig belegt.', W('Transformers_One')]
  ]
};

// ------------------------------------------------------------------------------------------------ Vampire Diaries, The Originals, Legacies
// Quellen: en.wikipedia List of ... episodes (Staffeln, Folgen, Ausstrahlung), The Originals (TV series) und Legacies (TV series)
// (Ableger, Backdoor-Pilot, "two years after"), Staffelartikel TVD 4/7 und Originals 3 (Crossover-Folgen), de.wikipedia (deutsche Titel).
// Reihenfolge = Erstausstrahlung in den USA (die Serien liefen parallel).
const TVDL = W('List_of_The_Vampire_Diaries_episodes'), TOL = W('List_of_The_Originals_episodes'), LGL = W('List_of_Legacies_episodes');
const tvd = {
  id: 'vampire-diaries', titel: 'Vampire Diaries, The Originals & Legacies', kurz: 'Vampire Diaries', kuerzel: 'VD',
  beschreibung: 'Die drei Serien aus Mystic Falls und New Orleans, Staffel für Staffel.',
  hinweis: 'Die Serien liefen teils gleichzeitig; die Reihenfolge folgt der Erstausstrahlung in den USA. ' +
    'Backdoor-Pilot von The Originals: Vampire Diaries Staffel 4, Folge 20 „The Originals“ (25.04.2013). ' +
    'Crossover: beginnt in Vampire Diaries Staffel 7, Folge 14 „Moonlight on the Bayou“ und endet in The Originals Staffel 3, Folge 14 „A Streetcar Named Desire“ (beide 26.02.2016). ' +
    'The Originals Staffel 5 dient laut Wikipedia als weicher Backdoor-Pilot für Legacies; Legacies spielt zwei Jahre nach The Originals. Staffelweise eingetragen, Laufzeiten gibt es für Serien nicht.',
  standard: 'chrono',
  theme: { akzent: '#b3122e', akzent2: '#6d5bd0', muster: 'nebel' },
  unterreihen: [['tvd', 'Vampire Diaries', 'VD', '#d64545'], ['originals', 'The Originals', 'TO', '#c9a24b'], ['legacies', 'Legacies', 'LG', '#7f8cff']],
  eintraege: [
    ['tvd-s1', 'Vampire Diaries', 'The Vampire Diaries', 'serie', 1, 'tvd', 'Mystic Falls', '2009-09-10', null, null, false, true, null, '22 Folgen.', TVDL],
    ['tvd-s2', 'Vampire Diaries', 'The Vampire Diaries', 'serie', 2, 'tvd', 'Mystic Falls', '2010-09-09', null, null, false, true, null, '22 Folgen.', TVDL],
    ['tvd-s3', 'Vampire Diaries', 'The Vampire Diaries', 'serie', 3, 'tvd', 'Mystic Falls', '2011-09-15', null, null, false, true, null, '22 Folgen.', TVDL],
    ['tvd-s4', 'Vampire Diaries', 'The Vampire Diaries', 'serie', 4, 'tvd', 'Mystic Falls', '2012-10-11', null, null, false, true, null, '23 Folgen; Folge 20 „The Originals“ ist der Backdoor-Pilot von The Originals.', W('The_Vampire_Diaries_season_4')],
    ['tvd-s5', 'Vampire Diaries', 'The Vampire Diaries', 'serie', 5, 'tvd', 'Parallel zu The Originals', '2013-10-03', null, null, false, true, null, '22 Folgen; startete am selben Tag wie The Originals.', TVDL],
    ['to-s1', 'The Originals', 'The Originals', 'serie', 1, 'originals', 'Parallel zu The Originals', '2013-10-03', null, null, false, true, null, '22 Folgen; Ableger von Vampire Diaries um die Mikaelsons in New Orleans.', TOL],
    ['tvd-s6', 'Vampire Diaries', 'The Vampire Diaries', 'serie', 6, 'tvd', 'Parallel zu The Originals', '2014-10-02', null, null, false, true, null, '22 Folgen.', TVDL],
    ['to-s2', 'The Originals', 'The Originals', 'serie', 2, 'originals', 'Parallel zu The Originals', '2014-10-06', null, null, false, true, null, '22 Folgen.', TOL],
    ['tvd-s7', 'Vampire Diaries', 'The Vampire Diaries', 'serie', 7, 'tvd', 'Parallel zu The Originals', '2015-10-08', null, null, false, true, null, '22 Folgen; Folge 14 beginnt das Crossover mit The Originals.', W('The_Vampire_Diaries_season_7')],
    ['to-s3', 'The Originals', 'The Originals', 'serie', 3, 'originals', 'Parallel zu The Originals', '2015-10-08', null, null, false, true, null, '22 Folgen; Folge 14 beendet das Crossover mit Vampire Diaries.', W('The_Originals_season_3')],
    ['tvd-s8', 'Vampire Diaries', 'The Vampire Diaries', 'serie', 8, 'tvd', 'Parallel zu The Originals', '2016-10-21', null, null, false, true, null, '16 Folgen; letzte Staffel.', TVDL],
    ['to-s4', 'The Originals', 'The Originals', 'serie', 4, 'originals', 'Nach Vampire Diaries', '2017-03-17', 'fünf Jahre nach Staffel 3', null, false, true, null, '13 Folgen; spielt fünf Jahre nach Staffel 3.', W('The_Originals_(TV_series)')],
    ['to-s5', 'The Originals', 'The Originals', 'serie', 5, 'originals', 'Nach Vampire Diaries', '2018-04-18', 'sieben Jahre nach Staffel 4', null, false, true, null, '13 Folgen; spielt sieben Jahre nach Staffel 4 und bereitet Legacies vor.', W('The_Originals_(TV_series)')],
    ['lg-s1', 'Legacies', 'Legacies', 'serie', 1, 'legacies', 'Nach Vampire Diaries', '2018-10-25', 'zwei Jahre nach The Originals', null, false, true, null, '16 Folgen; Hope Mikaelson an der Salvatore-Schule, zwei Jahre nach The Originals.', W('Legacies_(TV_series)')],
    ['lg-s2', 'Legacies', 'Legacies', 'serie', 2, 'legacies', 'Nach Vampire Diaries', '2019-10-10', null, null, false, true, null, '16 Folgen.', LGL],
    ['lg-s3', 'Legacies', 'Legacies', 'serie', 3, 'legacies', 'Nach Vampire Diaries', '2021-01-21', null, null, false, true, null, '16 Folgen.', LGL],
    ['lg-s4', 'Legacies', 'Legacies', 'serie', 4, 'legacies', 'Nach Vampire Diaries', '2021-10-14', null, null, false, true, null, '20 Folgen; letzte Staffel.', LGL]
  ]
};

// ------------------------------------------------------------------------------------------------ James Bond
// Quellen: en.wikipedia James Bond in film (Eon-Filme, Darsteller), Einzelartikel (Infobox: erstes Datum und Laufzeit, "sequel to"),
// de.wikipedia James Bond (deutsche Titel; Craig-Filme erzaehlen eine uebergreifende Geschichte, aeltere Filme kaum Bezuege).
const JBF = W('James_Bond_in_film'), JBD = D('James_Bond');
const bond = {
  id: 'james-bond', titel: 'James Bond 007', kurz: 'James Bond', kuerzel: '007',
  beschreibung: 'Alle 25 Eon-Filme von Dr. No bis Keine Zeit zu sterben, nach Darstellern.',
  hinweis: 'Die Bond-Filme schaut man in Erscheinungsreihenfolge; die älteren Filme haben laut deutscher Wikipedia kaum Bezüge untereinander, Verbindungen sind darum nur bei Daniel Craig eingezeichnet. ' +
    'Casino Royale (2006) startet die Reihe neu; die fünf Craig-Filme erzählen eine durchgehende Geschichte. Erscheinungsdatum = erstes Datum der englischen Infobox (teils Premiere). ' +
    'Nicht enthalten: die Filme außerhalb von Eon (Casino Royale 1967, Sag niemals nie 1983). Ein 26. Eon-Film ist bis zum 9.12.2026 nicht erschienen.',
  standard: 'release',
  theme: { akzent: '#c9a54a', akzent2: '#d23c3c', muster: 'linien' },
  unterreihen: [['connery', 'Sean Connery', 'SC', '#5fa8d3'], ['lazenby', 'George Lazenby', 'GL', '#8ac926'], ['moore', 'Roger Moore', 'RM', '#ffb84d'],
    ['dalton', 'Timothy Dalton', 'TD', '#ff6b6b'], ['brosnan', 'Pierce Brosnan', 'PB', '#b28dff'], ['craig', 'Daniel Craig (Neustart)', 'DC', '#e0c068']],
  eintraege: [
    ['dr-no', 'James Bond – 007 jagt Dr. No', 'Dr. No', 'film', null, 'connery', 'Klassische Reihe (1962–2002)', '1962-10-05', null, null, false, true, 110, 'Der erste Eon-Film.', W('Dr._No_(film)')],
    ['liebesgruesse', 'Liebesgrüße aus Moskau', 'From Russia with Love', 'film', null, 'connery', 'Klassische Reihe (1962–2002)', '1963-10-10', null, null, false, true, 115, 'Zweiter Connery-Film.', W('From_Russia_with_Love_(film)')],
    ['goldfinger', 'Goldfinger', 'Goldfinger', 'film', null, 'connery', 'Klassische Reihe (1962–2002)', '1964-09-17', null, null, false, true, 110, 'Dritter Connery-Film.', W('Goldfinger_(film)')],
    ['feuerball', 'Feuerball', 'Thunderball', 'film', null, 'connery', 'Klassische Reihe (1962–2002)', '1965-12-09', null, null, false, true, 130, 'Vierter Connery-Film.', W('Thunderball_(film)')],
    ['zweimal', 'Man lebt nur zweimal', 'You Only Live Twice', 'film', null, 'connery', 'Klassische Reihe (1962–2002)', '1967-06-12', null, null, false, true, 117, 'Fünfter Connery-Film.', W('You_Only_Live_Twice_(film)')],
    ['majestaet', 'Im Geheimdienst Ihrer Majestät', "On Her Majesty's Secret Service", 'film', null, 'lazenby', 'Klassische Reihe (1962–2002)', '1969-12-18', null, null, false, true, 142, 'Einziger Film mit George Lazenby.', W("On_Her_Majesty's_Secret_Service_(film)")],
    ['diamantenfieber', 'Diamantenfieber', 'Diamonds Are Forever', 'film', null, 'connery', 'Klassische Reihe (1962–2002)', '1971-12-14', null, null, false, true, 120, 'Connerys letzter Eon-Film.', W('Diamonds_Are_Forever_(film)')],
    ['leben-sterben', 'Leben und sterben lassen', 'Live and Let Die', 'film', null, 'moore', 'Klassische Reihe (1962–2002)', '1973-06-27', null, null, false, true, 121, 'Erster Film mit Roger Moore.', W('Live_and_Let_Die_(film)')],
    ['goldener-colt', 'Der Mann mit dem goldenen Colt', 'The Man with the Golden Gun', 'film', null, 'moore', 'Klassische Reihe (1962–2002)', '1974-12-18', null, null, false, true, 125, 'Zweiter Moore-Film.', W('The_Man_with_the_Golden_Gun_(film)')],
    ['spion', 'Der Spion, der mich liebte', 'The Spy Who Loved Me', 'film', null, 'moore', 'Klassische Reihe (1962–2002)', '1977-07-07', null, null, false, true, 125, 'Dritter Moore-Film.', W('The_Spy_Who_Loved_Me_(film)')],
    ['moonraker', 'Moonraker – Streng geheim', 'Moonraker', 'film', null, 'moore', 'Klassische Reihe (1962–2002)', '1979-06-26', null, null, false, true, 126, 'Vierter Moore-Film.', W('Moonraker_(film)')],
    ['toedliche-mission', 'In tödlicher Mission', 'For Your Eyes Only', 'film', null, 'moore', 'Klassische Reihe (1962–2002)', '1981-06-24', null, null, false, true, 127, 'Fünfter Moore-Film.', W('For_Your_Eyes_Only_(film)')],
    ['octopussy', 'Octopussy', 'Octopussy', 'film', null, 'moore', 'Klassische Reihe (1962–2002)', '1983-06-06', null, null, false, true, 131, 'Sechster Moore-Film.', W('Octopussy')],
    ['angesicht', 'Im Angesicht des Todes', 'A View to a Kill', 'film', null, 'moore', 'Klassische Reihe (1962–2002)', '1985-05-15', null, null, false, true, 131, 'Moores letzter Bond-Film.', W('A_View_to_a_Kill')],
    ['hauch', 'Der Hauch des Todes', 'The Living Daylights', 'film', null, 'dalton', 'Klassische Reihe (1962–2002)', '1987-06-29', null, null, false, true, 131, 'Erster Film mit Timothy Dalton.', W('The_Living_Daylights')],
    ['lizenz', 'Lizenz zum Töten', 'Licence to Kill', 'film', null, 'dalton', 'Klassische Reihe (1962–2002)', '1989-06-13', null, null, false, true, 133, 'Daltons zweiter und letzter Bond-Film.', W('Licence_to_Kill')],
    ['goldeneye', 'GoldenEye', 'GoldenEye', 'film', null, 'brosnan', 'Klassische Reihe (1962–2002)', '1995-11-13', null, null, false, true, 130, 'Erster Film mit Pierce Brosnan.', W('GoldenEye')],
    ['morgen', 'Der Morgen stirbt nie', 'Tomorrow Never Dies', 'film', null, 'brosnan', 'Klassische Reihe (1962–2002)', '1997-12-09', null, null, false, true, 119, 'Zweiter Brosnan-Film.', W('Tomorrow_Never_Dies')],
    ['welt', 'Die Welt ist nicht genug', 'The World Is Not Enough', 'film', null, 'brosnan', 'Klassische Reihe (1962–2002)', '1999-11-08', null, null, false, true, 128, 'Dritter Brosnan-Film.', W('The_World_Is_Not_Enough')],
    ['anderer-tag', 'Stirb an einem anderen Tag', 'Die Another Day', 'film', null, 'brosnan', 'Klassische Reihe (1962–2002)', '2002-11-20', null, null, false, true, 133, 'Brosnans letzter Bond-Film.', W('Die_Another_Day')],
    ['casino-royale', 'Casino Royale', 'Casino Royale', 'film', null, 'craig', 'Neustart mit Daniel Craig (2006–2021)', '2006-11-14', null, null, false, true, 144, 'Neustart der Reihe: Bond wird 00-Agent.', W('Casino_Royale_(2006_film)')],
    ['quantum', 'Ein Quantum Trost', 'Quantum of Solace', 'film', null, 'craig', 'Neustart mit Daniel Craig (2006–2021)', '2008-10-29', null, null, false, true, 106, 'Fortsetzung von Casino Royale.', W('Quantum_of_Solace')],
    ['skyfall', 'Skyfall', 'Skyfall', 'film', null, 'craig', 'Neustart mit Daniel Craig (2006–2021)', '2012-10-23', null, null, false, true, 143, 'Dritter Craig-Film; Teil der durchgehenden Craig-Geschichte.', JBD],
    ['spectre', 'Spectre', 'Spectre', 'film', null, 'craig', 'Neustart mit Daniel Craig (2006–2021)', '2015-10-26', null, null, false, true, 148, 'Fortsetzung von Skyfall.', W('Spectre_(2015_film)')],
    ['keine-zeit', 'Keine Zeit zu sterben', 'No Time to Die', 'film', null, 'craig', 'Neustart mit Daniel Craig (2006–2021)', '2021-09-28', 'fünf Jahre nach Spectre', null, false, true, 163, 'Fortsetzung von Spectre und Craigs letzter Bond-Film.', W('No_Time_to_Die')]
  ]
};

// ------------------------------------------------------------------------------------------------ Star Trek
// Quellen: en.wikipedia Star Trek (Serienuebersicht), List of Star Trek films (US-Starts), Serien-/Episodenlisten (Staffelstarts),
// Einzelartikel (Jahrhundert/Jahr aus dem Einleitungssatz, Laufzeit aus der Infobox). Originaltitel.
// Innerhalb eines Jahrhunderts nach Erscheinen sortiert: genauere Jahre nennen die Artikel nur fuer Picard (2399) und Prodigy (2383).
const STL = W('List_of_Star_Trek_films'), ST = W('Star_Trek');
const stE = (id, titel, ur, aera, datum, spielt, jahr, grund, quelle, staffel = null) => [id, titel, titel, 'serie', staffel, ur, aera, datum, spielt, jahr, false, true, null, grund, quelle];
const stF = (id, titel, ur, aera, datum, spielt, min, grund, quelle = STL) => [id, titel, titel, 'film', null, ur, aera, datum, spielt, null, false, true, min, grund, quelle];
const startrek = {
  id: 'star-trek', titel: 'Star Trek', kurz: 'Star Trek', kuerzel: 'ST',
  beschreibung: 'Alle Serien (je Staffel) und Kinofilme, in der Prime-Zeitlinie vom 22. bis ins 32. Jahrhundert, dazu die Kelvin-Filme.',
  hinweis: 'Geordnet nach Jahrhunderten laut Wikipedia: Enterprise im 22., Discovery (Staffel 1–2), Strange New Worlds, die Originalserie, die Zeichentrickserie und die Filme I–VI im 23., ' +
    'Section 31 im frühen 24., The Next Generation, Deep Space Nine, Voyager, Lower Decks, Prodigy (2383) und Picard (ab 2399) im 24. Jahrhundert, Discovery ab Staffel 3 und Starfleet Academy im 32. ' +
    'Innerhalb eines Jahrhunderts nennen die Artikel kaum genaue Jahre; dort entscheidet das Erscheinen (so laufen TNG, DS9 und Voyager verzahnt). ' +
    'Die drei Filme ab 2009 spielen in einer anderen Zeitlinie (Kelvin) und stehen am Ende. Short Treks fehlt; Strange New Worlds Staffel 5 erscheint erst 2027.',
  standard: 'chrono',
  theme: { akzent: '#f2c14e', akzent2: '#3d7fff', muster: 'sterne' },
  unterreihen: [['enterprise', 'Enterprise', 'ENT', '#9bb0c9'], ['discovery', 'Discovery', 'DIS', '#4da3ff'], ['snw', 'Strange New Worlds', 'SNW', '#7bd6ff'],
    ['tos', 'Originalserie & Filme I–VI', 'TOS', '#f2c14e'], ['sektion31', 'Section 31', 'S31', '#8a8f98'], ['tng', 'The Next Generation', 'TNG', '#e05252'],
    ['ds9', 'Deep Space Nine', 'DS9', '#c49a6c'], ['voyager', 'Voyager', 'VOY', '#5ec4a8'], ['lowerdecks', 'Lower Decks', 'LD', '#ff8c42'],
    ['prodigy', 'Prodigy', 'PRO', '#b48cff'], ['picard', 'Picard', 'PIC', '#a7c957'], ['academy', 'Starfleet Academy', 'SFA', '#ff6fa5'], ['kelvin', 'Kelvin-Zeitlinie', 'KEL', '#ffd60a']],
  eintraege: [
    stE('ent-s1', 'Star Trek: Enterprise', 'enterprise', 'Prime: 22. Jahrhundert', '2001-09-26', '22. Jahrhundert, rund 100 Jahre vor der Originalserie', null, 'Das früheste Kapitel: das erste Warp-Raumschiff der Erde.', W('Star_Trek:_Enterprise'), 1),
    stE('ent-s2', 'Star Trek: Enterprise', 'enterprise', 'Prime: 22. Jahrhundert', '2002-09-18', null, null, '26 Folgen.', W('List_of_Star_Trek:_Enterprise_episodes'), 2),
    stE('ent-s3', 'Star Trek: Enterprise', 'enterprise', 'Prime: 22. Jahrhundert', '2003-09-10', null, null, '24 Folgen.', W('List_of_Star_Trek:_Enterprise_episodes'), 3),
    stE('ent-s4', 'Star Trek: Enterprise', 'enterprise', 'Prime: 22. Jahrhundert', '2004-10-08', null, null, '22 Folgen; letzte Staffel.', W('List_of_Star_Trek:_Enterprise_episodes'), 4),
    stE('dis-s1', 'Star Trek: Discovery', 'discovery', 'Prime: 23. Jahrhundert', '2017-09-24', 'etwa zehn Jahre vor der Originalserie', null, 'Beginnt etwa zehn Jahre vor der Originalserie.', W('Star_Trek:_Discovery'), 1),
    stE('dis-s2', 'Star Trek: Discovery', 'discovery', 'Prime: 23. Jahrhundert', '2019-01-17', '23. Jahrhundert', null, 'Am Ende der Staffel springt die Discovery ins 32. Jahrhundert.', W('Star_Trek:_Discovery'), 2),
    stE('snw-s1', 'Star Trek: Strange New Worlds', 'snw', 'Prime: 23. Jahrhundert', '2022-05-05', '23. Jahrhundert', null, 'Ableger von Discovery mit Captain Pike auf der Enterprise.', W('Star_Trek:_Strange_New_Worlds'), 1),
    stE('snw-s2', 'Star Trek: Strange New Worlds', 'snw', 'Prime: 23. Jahrhundert', '2023-06-15', null, null, '10 Folgen.', W('Star_Trek:_Strange_New_Worlds'), 2),
    stE('snw-s3', 'Star Trek: Strange New Worlds', 'snw', 'Prime: 23. Jahrhundert', '2025-07-17', null, null, '10 Folgen.', W('Star_Trek:_Strange_New_Worlds'), 3),
    stE('snw-s4', 'Star Trek: Strange New Worlds', 'snw', 'Prime: 23. Jahrhundert', '2026-07-23', null, null, '10 Folgen.', W('Star_Trek:_Strange_New_Worlds'), 4),
    stE('tos-s1', 'Star Trek', 'tos', 'Prime: 23. Jahrhundert', '1966-09-08', '23. Jahrhundert', null, 'Die Originalserie mit Kirk und Spock.', W('List_of_Star_Trek:_The_Original_Series_episodes'), 1),
    stE('tos-s2', 'Star Trek', 'tos', 'Prime: 23. Jahrhundert', '1967-09-15', null, null, '26 Folgen.', W('List_of_Star_Trek:_The_Original_Series_episodes'), 2),
    stE('tos-s3', 'Star Trek', 'tos', 'Prime: 23. Jahrhundert', '1968-09-20', null, null, '24 Folgen; letzte Staffel.', W('List_of_Star_Trek:_The_Original_Series_episodes'), 3),
    stE('tas-s1', 'Star Trek: The Animated Series', 'tos', 'Prime: 23. Jahrhundert', '1973-09-08', '23. Jahrhundert', null, 'Zeichentrickserie mit der Crew der Originalserie.', W('Star_Trek:_The_Animated_Series'), 1),
    stE('tas-s2', 'Star Trek: The Animated Series', 'tos', 'Prime: 23. Jahrhundert', '1974-09-07', null, null, '6 Folgen.', W('Star_Trek:_The_Animated_Series'), 2),
    stF('tmp', 'Star Trek: The Motion Picture', 'tos', 'Prime: 23. Jahrhundert', '1979-12-07', null, 132, 'Erster Kinofilm mit der Crew der Originalserie.'),
    stF('khan', 'Star Trek II: The Wrath of Khan', 'tos', 'Prime: 23. Jahrhundert', '1982-06-04', null, 113, 'Fortsetzung der Folge „Space Seed“ (Staffel 1) und Beginn einer Geschichte über drei Filme.', W('Star_Trek_II:_The_Wrath_of_Khan')),
    stF('spock', 'Star Trek III: The Search for Spock', 'tos', 'Prime: 23. Jahrhundert', '1984-06-01', null, 105, 'Zweiter Teil der Geschichte, die mit Star Trek II beginnt.', W('Star_Trek_III:_The_Search_for_Spock')),
    stF('heimkehr', 'Star Trek IV: The Voyage Home', 'tos', 'Prime: 23. Jahrhundert', '1986-11-26', null, 122, 'Schließt die Geschichte aus Star Trek II und III ab.', W('Star_Trek_IV:_The_Voyage_Home')),
    stF('final-frontier', 'Star Trek V: The Final Frontier', 'tos', 'Prime: 23. Jahrhundert', '1989-06-09', null, 106, 'Fünfter Film der Originalcrew.'),
    stF('undiscovered', 'Star Trek VI: The Undiscovered Country', 'tos', 'Prime: 23. Jahrhundert', '1991-12-06', null, 110, 'Letzter Film nur mit der Originalcrew.'),
    stF('section-31', 'Star Trek: Section 31', 'sektion31', 'Prime: 24. Jahrhundert', '2025-01-24', 'frühes 24. Jahrhundert', 95, 'Fernsehfilm um die geheime Abteilung Section 31.', W('Star_Trek:_Section_31')),
    stE('tng-s1', 'Star Trek: The Next Generation', 'tng', 'Prime: 24. Jahrhundert', '1987-09-28', 'letztes Drittel des 24. Jahrhunderts', null, 'Picard und die Enterprise-D.', W('Star_Trek:_The_Next_Generation'), 1),
    stE('tng-s2', 'Star Trek: The Next Generation', 'tng', 'Prime: 24. Jahrhundert', '1988-11-21', null, null, '22 Folgen.', W('List_of_Star_Trek:_The_Next_Generation_episodes'), 2),
    stE('tng-s3', 'Star Trek: The Next Generation', 'tng', 'Prime: 24. Jahrhundert', '1989-09-25', null, null, '26 Folgen.', W('List_of_Star_Trek:_The_Next_Generation_episodes'), 3),
    stE('tng-s4', 'Star Trek: The Next Generation', 'tng', 'Prime: 24. Jahrhundert', '1990-09-24', null, null, '26 Folgen.', W('List_of_Star_Trek:_The_Next_Generation_episodes'), 4),
    stE('tng-s5', 'Star Trek: The Next Generation', 'tng', 'Prime: 24. Jahrhundert', '1991-09-23', null, null, '26 Folgen.', W('List_of_Star_Trek:_The_Next_Generation_episodes'), 5),
    stE('tng-s6', 'Star Trek: The Next Generation', 'tng', 'Prime: 24. Jahrhundert', '1992-09-21', null, null, '26 Folgen.', W('List_of_Star_Trek:_The_Next_Generation_episodes'), 6),
    stE('ds9-s1', 'Star Trek: Deep Space Nine', 'ds9', 'Prime: 24. Jahrhundert', '1993-01-03', '24. Jahrhundert', null, 'Die Raumstation Deep Space Nine.', W('Star_Trek:_Deep_Space_Nine'), 1),
    stE('tng-s7', 'Star Trek: The Next Generation', 'tng', 'Prime: 24. Jahrhundert', '1993-09-20', null, null, '26 Folgen; letzte Staffel.', W('List_of_Star_Trek:_The_Next_Generation_episodes'), 7),
    stE('ds9-s2', 'Star Trek: Deep Space Nine', 'ds9', 'Prime: 24. Jahrhundert', '1993-09-25', null, null, '26 Folgen.', W('List_of_Star_Trek:_Deep_Space_Nine_episodes'), 2),
    stE('ds9-s3', 'Star Trek: Deep Space Nine', 'ds9', 'Prime: 24. Jahrhundert', '1994-09-24', null, null, '26 Folgen.', W('List_of_Star_Trek:_Deep_Space_Nine_episodes'), 3),
    stF('generations', 'Star Trek Generations', 'tng', 'Prime: 24. Jahrhundert', '1994-11-18', null, 118, 'Übergang von der Originalcrew zur Crew von The Next Generation.', ST),
    stE('voy-s1', 'Star Trek: Voyager', 'voyager', 'Prime: 24. Jahrhundert', '1995-01-16', '24. Jahrhundert', null, 'Die Voyager versucht, in den Alpha-Quadranten heimzukehren.', W('Star_Trek:_Voyager'), 1),
    stE('voy-s2', 'Star Trek: Voyager', 'voyager', 'Prime: 24. Jahrhundert', '1995-08-28', null, null, '26 Folgen.', W('List_of_Star_Trek:_Voyager_episodes'), 2),
    stE('ds9-s4', 'Star Trek: Deep Space Nine', 'ds9', 'Prime: 24. Jahrhundert', '1995-09-30', null, null, '26 Folgen.', W('List_of_Star_Trek:_Deep_Space_Nine_episodes'), 4),
    stE('voy-s3', 'Star Trek: Voyager', 'voyager', 'Prime: 24. Jahrhundert', '1996-09-04', null, null, '26 Folgen.', W('List_of_Star_Trek:_Voyager_episodes'), 3),
    stE('ds9-s5', 'Star Trek: Deep Space Nine', 'ds9', 'Prime: 24. Jahrhundert', '1996-09-28', null, null, '26 Folgen.', W('List_of_Star_Trek:_Deep_Space_Nine_episodes'), 5),
    stF('first-contact', 'Star Trek: First Contact', 'tng', 'Prime: 24. Jahrhundert', '1996-11-22', null, 111, 'Zweiter Film der Next-Generation-Crew.'),
    stE('voy-s4', 'Star Trek: Voyager', 'voyager', 'Prime: 24. Jahrhundert', '1997-09-03', null, null, '26 Folgen.', W('List_of_Star_Trek:_Voyager_episodes'), 4),
    stE('ds9-s6', 'Star Trek: Deep Space Nine', 'ds9', 'Prime: 24. Jahrhundert', '1997-09-27', null, null, '26 Folgen.', W('List_of_Star_Trek:_Deep_Space_Nine_episodes'), 6),
    stE('ds9-s7', 'Star Trek: Deep Space Nine', 'ds9', 'Prime: 24. Jahrhundert', '1998-09-30', null, null, '26 Folgen; letzte Staffel.', W('List_of_Star_Trek:_Deep_Space_Nine_episodes'), 7),
    stE('voy-s5', 'Star Trek: Voyager', 'voyager', 'Prime: 24. Jahrhundert', '1998-10-14', null, null, '26 Folgen.', W('List_of_Star_Trek:_Voyager_episodes'), 5),
    stF('insurrection', 'Star Trek: Insurrection', 'tng', 'Prime: 24. Jahrhundert', '1998-12-11', null, 103, 'Dritter Film der Next-Generation-Crew.'),
    stE('voy-s6', 'Star Trek: Voyager', 'voyager', 'Prime: 24. Jahrhundert', '1999-09-22', null, null, '26 Folgen.', W('List_of_Star_Trek:_Voyager_episodes'), 6),
    stE('voy-s7', 'Star Trek: Voyager', 'voyager', 'Prime: 24. Jahrhundert', '2000-10-04', null, null, '26 Folgen; die Voyager kehrt zur Erde zurück.', W('List_of_Star_Trek:_Voyager_episodes'), 7),
    stF('nemesis', 'Star Trek: Nemesis', 'tng', 'Prime: 24. Jahrhundert', '2002-12-13', null, 117, 'Vierter und letzter Film der Next-Generation-Crew.', W('Star_Trek:_Nemesis')),
    stE('ld-s1', 'Star Trek: Lower Decks', 'lowerdecks', 'Prime: 24. Jahrhundert', '2020-08-06', 'spätes 24. Jahrhundert', null, 'Animierte Komödie um die untere Crew der Cerritos.', W('Star_Trek:_Lower_Decks'), 1),
    stE('ld-s2', 'Star Trek: Lower Decks', 'lowerdecks', 'Prime: 24. Jahrhundert', '2021-08-12', null, null, '10 Folgen.', W('Star_Trek:_Lower_Decks'), 2),
    stE('prodigy-s1', 'Star Trek: Prodigy', 'prodigy', 'Prime: 24. Jahrhundert', '2021-10-28', '2383', 2383, 'Spielt 2383, fünf Jahre nach der Heimkehr der Voyager.', W('Star_Trek:_Prodigy'), 1),
    stE('ld-s3', 'Star Trek: Lower Decks', 'lowerdecks', 'Prime: 24. Jahrhundert', '2022-08-25', null, null, '10 Folgen.', W('Star_Trek:_Lower_Decks'), 3),
    stE('ld-s4', 'Star Trek: Lower Decks', 'lowerdecks', 'Prime: 24. Jahrhundert', '2023-09-07', null, null, '10 Folgen.', W('Star_Trek:_Lower_Decks'), 4),
    stE('prodigy-s2', 'Star Trek: Prodigy', 'prodigy', 'Prime: 24. Jahrhundert', '2024-07-01', null, null, '20 Folgen.', W('Star_Trek:_Prodigy'), 2),
    stE('ld-s5', 'Star Trek: Lower Decks', 'lowerdecks', 'Prime: 24. Jahrhundert', '2024-10-24', null, null, '10 Folgen; letzte Staffel.', W('Star_Trek:_Lower_Decks'), 5),
    stE('picard-s1', 'Star Trek: Picard', 'picard', 'Prime: 24. Jahrhundert', '2020-01-23', '2399', 2399, 'Beginnt 2399, 20 Jahre nach Picards letztem Auftritt in Nemesis.', W('Star_Trek:_Picard'), 1),
    stE('picard-s2', 'Star Trek: Picard', 'picard', 'Prime: 24. Jahrhundert', '2022-03-03', null, null, '10 Folgen.', W('Star_Trek:_Picard'), 2),
    stE('picard-s3', 'Star Trek: Picard', 'picard', 'Prime: 24. Jahrhundert', '2023-02-16', null, null, '10 Folgen; letzte Staffel.', W('Star_Trek:_Picard'), 3),
    stE('dis-s3', 'Star Trek: Discovery', 'discovery', 'Prime: 32. Jahrhundert', '2020-10-15', '32. Jahrhundert', null, 'Ab hier spielt Discovery im 32. Jahrhundert.', W('Star_Trek:_Discovery'), 3),
    stE('dis-s4', 'Star Trek: Discovery', 'discovery', 'Prime: 32. Jahrhundert', '2021-11-18', null, null, '13 Folgen.', W('Star_Trek:_Discovery'), 4),
    stE('dis-s5', 'Star Trek: Discovery', 'discovery', 'Prime: 32. Jahrhundert', '2024-04-04', null, null, '10 Folgen; letzte Staffel.', W('Star_Trek:_Discovery'), 5),
    stE('academy-s1', 'Star Trek: Starfleet Academy', 'academy', 'Prime: 32. Jahrhundert', '2026-01-15', '32. Jahrhundert', null, 'Der erste neue Kadettenjahrgang seit über hundert Jahren, in der Zeit von Discovery ab Staffel 3.', W('Star_Trek:_Starfleet_Academy'), 1),
    stF('st-2009', 'Star Trek (2009)', 'kelvin', 'Kelvin-Zeitlinie', '2009-05-08', 'andere Zeitlinie, ab 2233', 127, 'Neustart in einer anderen Zeitlinie (Kelvin).', W('Star_Trek_(2009_film)')),
    stF('into-darkness', 'Star Trek Into Darkness', 'kelvin', 'Kelvin-Zeitlinie', '2013-05-17', null, 132, 'Fortsetzung von Star Trek (2009).', W('Star_Trek_Into_Darkness')),
    stF('beyond', 'Star Trek Beyond', 'kelvin', 'Kelvin-Zeitlinie', '2016-07-22', null, 122, 'Dritter Film der Kelvin-Zeitlinie.', W('Star_Trek_Beyond'))
  ]
};

// ------------------------------------------------------------------------------------------------ Jurassic Park & Jurassic World
// Quellen: en.wikipedia Jurassic Park (franchise) (US-Starts, Handlungsabstaende), Einzelartikel (Laufzeit, "sequel to"),
// Jurassic World Camp Cretaceous / Chaos Theory und die Episodenliste (Staffeln, Einordnung). Originaltitel.
const JPF = W('Jurassic_Park_(franchise)'), JCC = W('List_of_Jurassic_World_Camp_Cretaceous_episodes'), JCT = W('Jurassic_World:_Chaos_Theory');
const jurassic = {
  id: 'jurassic', titel: 'Jurassic Park & Jurassic World', kurz: 'Jurassic', kuerzel: 'JP',
  beschreibung: 'Die sieben Kinofilme und die Zeichentrickserien Camp Cretaceous und Chaos Theory.',
  hinweis: 'Camp Cretaceous spielt laut Wikipedia vor, während und nach Jurassic World und später während Fallen Kingdom; die Serie steht darum zwischen den beiden Filmen. ' +
    'Chaos Theory spielt sechs Jahre nach Camp Cretaceous, vor und während Dominion. Dominion spielt vier Jahre nach Fallen Kingdom, Rebirth fünf Jahre nach Dominion. ' +
    'Das Special „Hidden Adventure“ (2022) fehlt; der achte Film erscheint erst 2028.',
  standard: 'chrono',
  theme: { akzent: '#f4a259', akzent2: '#5b8e3d', muster: 'blatt' },
  unterreihen: [['park', 'Jurassic Park', 'JP', '#f4a259'], ['world', 'Jurassic World', 'JW', '#69b578'], ['camp', 'Camp Cretaceous', 'CC', '#ffd166'], ['chaos', 'Chaos Theory', 'CT', '#ef6f6c']],
  eintraege: [
    ['jp-1', 'Jurassic Park', 'Jurassic Park', 'film', null, 'park', 'Jurassic Park', '1993-06-11', 'Isla Nublar', null, false, true, 127, 'Der Anfang: der Park auf Isla Nublar.', W('Jurassic_Park_(film)')],
    ['jp-2', 'The Lost World: Jurassic Park', 'The Lost World: Jurassic Park', 'film', null, 'park', 'Jurassic Park', '1997-05-23', 'Isla Sorna', null, false, true, 129, 'Zweiter Film; spielt auf der Zuchtinsel Isla Sorna.', W('The_Lost_World:_Jurassic_Park')],
    ['jp-3', 'Jurassic Park III', 'Jurassic Park III', 'film', null, 'park', 'Jurassic Park', '2001-07-18', 'Isla Sorna', null, false, true, 92, 'Dritter und letzter Film der ersten Trilogie.', W('Jurassic_Park_III')],
    ['jw-1', 'Jurassic World', 'Jurassic World', 'film', null, 'world', 'Jurassic World', '2015-06-12', 'Isla Nublar', null, false, true, 124, 'Der neue Park auf den Resten des alten.', W('Jurassic_World')],
    ['cc-s1', 'Jurassic World: Camp Cretaceous', 'Jurassic World Camp Cretaceous', 'serie', 1, 'camp', 'Jurassic World', '2020-09-18', 'vor und während Jurassic World', null, true, true, null, 'Zeichentrickserie; Staffel 1 hängt ganz an Jurassic World.', JCC],
    ['cc-s2', 'Jurassic World: Camp Cretaceous', 'Jurassic World Camp Cretaceous', 'serie', 2, 'camp', 'Jurassic World', '2021-01-22', null, null, true, true, null, '8 Folgen.', JCC],
    ['cc-s3', 'Jurassic World: Camp Cretaceous', 'Jurassic World Camp Cretaceous', 'serie', 3, 'camp', 'Jurassic World', '2021-05-21', null, null, true, true, null, '10 Folgen.', JCC],
    ['cc-s4', 'Jurassic World: Camp Cretaceous', 'Jurassic World Camp Cretaceous', 'serie', 4, 'camp', 'Jurassic World', '2021-12-03', null, null, true, true, null, '11 Folgen.', JCC],
    ['cc-s5', 'Jurassic World: Camp Cretaceous', 'Jurassic World Camp Cretaceous', 'serie', 5, 'camp', 'Jurassic World', '2022-07-21', 'während Fallen Kingdom', null, true, true, null, '12 Folgen; letzte Staffel.', JCC],
    ['jw-2', 'Jurassic World: Fallen Kingdom', 'Jurassic World: Fallen Kingdom', 'film', null, 'world', 'Jurassic World', '2018-06-22', null, null, false, true, 128, 'Fortsetzung von Jurassic World: Rettung der Dinosaurier vor dem Vulkan.', W('Jurassic_World:_Fallen_Kingdom')],
    ['ct-s1', 'Jurassic World: Chaos Theory', 'Jurassic World: Chaos Theory', 'serie', 1, 'chaos', 'Dinosaurier auf der ganzen Welt', '2024-05-24', 'sechs Jahre nach Camp Cretaceous', null, true, true, null, 'Direkte Fortsetzung von Camp Cretaceous.', JCT],
    ['ct-s2', 'Jurassic World: Chaos Theory', 'Jurassic World: Chaos Theory', 'serie', 2, 'chaos', 'Dinosaurier auf der ganzen Welt', '2024-10-17', null, null, true, true, null, '10 Folgen.', JCT],
    ['ct-s3', 'Jurassic World: Chaos Theory', 'Jurassic World: Chaos Theory', 'serie', 3, 'chaos', 'Dinosaurier auf der ganzen Welt', '2025-04-03', null, null, true, true, null, '10 Folgen.', JCT],
    ['ct-s4', 'Jurassic World: Chaos Theory', 'Jurassic World: Chaos Theory', 'serie', 4, 'chaos', 'Dinosaurier auf der ganzen Welt', '2025-11-20', 'während Dominion', null, true, true, null, '9 Folgen.', JCT],
    ['jw-3', 'Jurassic World Dominion', 'Jurassic World Dominion', 'film', null, 'world', 'Dinosaurier auf der ganzen Welt', '2022-06-10', 'vier Jahre nach Fallen Kingdom', null, false, true, 147, 'Fortsetzung von Fallen Kingdom; Dinosaurier leben überall neben Menschen.', W('Jurassic_World_Dominion')],
    ['jw-4', 'Jurassic World Rebirth', 'Jurassic World Rebirth', 'film', null, 'world', 'Dinosaurier auf der ganzen Welt', '2025-07-02', 'fünf Jahre nach Dominion', null, false, true, 134, 'Eigenständige Fortsetzung von Dominion.', W('Jurassic_World_Rebirth')]
  ]
};

// ------------------------------------------------------------------------------------------------ Alien & Predator
// Quellen: en.wikipedia Alien (franchise), Predator (franchise) und Einzelartikel (US-Start und Laufzeit aus der Infobox, Handlungsjahr
// aus Handlung/Einleitung). Alien 2122 und Aliens 2179 nur rechnerisch aus "Alien: Isolation spielt 2137, 15 Jahre nach Alien und
// 42 Jahre vor Aliens" (Alien (franchise)). Originaltitel.
const AF = W('Alien_(franchise)');
const alien = {
  id: 'alien-predator', titel: 'Alien & Predator', kurz: 'Alien & Predator', kuerzel: 'AP',
  beschreibung: 'Die Alien-Filme samt Prometheus und Alien: Earth, die Predator-Filme und die beiden Alien-vs.-Predator-Filme.',
  hinweis: 'Zuerst die Predator-Filme (Killer of Killers spielt in den Jahren 841, 1609 und 1942, Prey 1719, Predator 1987, Predator 2 1997, The Predator zwischen Predator 2 und Predators), ' +
    'dann die beiden Alien-vs.-Predator-Filme (2004, optional) und danach die Alien-Reihe: Prometheus (2093), Covenant (2104), Alien: Earth (2120), Alien, Romulus (2142, zwischen Alien und Aliens), Aliens, Alien 3 und Resurrection (200 Jahre nach Alien 3). ' +
    'Die Jahre 2122 (Alien) und 2179 (Aliens) sind aus einem Satz über das Spiel Alien: Isolation errechnet. Predator: Badlands hat kein belegtes Jahr und steht ohne feste Einordnung.',
  standard: 'chrono',
  theme: { akzent: '#7fd36b', akzent2: '#c0392b', muster: 'nebel' },
  unterreihen: [['predator', 'Predator', 'PR', '#e4572e'], ['avp', 'Alien vs. Predator', 'AvP', '#c9a227'], ['prequel', 'Prometheus & Covenant', 'PC', '#8ecae6'],
    ['earth', 'Alien: Earth', 'AE', '#4cc9f0'], ['alien', 'Alien', 'AL', '#7fd36b']],
  eintraege: [
    ['killer-of-killers', 'Predator: Killer of Killers', 'Predator: Killer of Killers', 'film', null, 'predator', 'Predator', '2025-06-06', '841, 1609 und 1942', 841, false, true, 85, 'Animierter Episodenfilm: Wikinger, Samurai, Zweiter Weltkrieg.', W('Predator:_Killer_of_Killers')],
    ['prey', 'Prey', 'Prey', 'film', null, 'predator', 'Predator', '2022-08-05', '1719', 1719, false, true, 99, 'Vorgeschichte zu Predator, in den Great Plains 1719.', W('Prey_(2022_film)')],
    ['predator-1', 'Predator', 'Predator', 'film', null, 'predator', 'Predator', '1987-06-12', '1987', 1987, false, true, 107, 'Der erste Predator-Film, im Dschungel von Guatemala.', W('Predator_(film)')],
    ['predator-2', 'Predator 2', 'Predator 2', 'film', null, 'predator', 'Predator', '1990-11-21', '1997', 1997, false, true, 108, 'Eigenständige Fortsetzung, zehn Jahre nach dem ersten Film in Los Angeles.', W('Predator_2')],
    ['avp', 'Alien vs. Predator', 'Alien vs. Predator', 'film', null, 'avp', 'Alien vs. Predator', '2004-08-13', '2004', 2004, true, true, 101, 'Erster Crossover-Film, auf der Bouvetinsel.', W('Alien_vs._Predator_(film)')],
    ['avp-2', 'Aliens vs. Predator: Requiem', 'Aliens vs. Predator: Requiem', 'film', null, 'avp', 'Alien vs. Predator', '2007-12-25', null, null, true, true, 94, 'Fortsetzung von Alien vs. Predator.', W('Aliens_vs._Predator:_Requiem')],
    ['the-predator', 'The Predator', 'The Predator', 'film', null, 'predator', 'Predator', '2018-09-14', 'Gegenwart, zwischen Predator 2 und Predators', null, false, true, 107, 'Vierter Predator-Film; spielt zwischen Predator 2 und Predators.', W('The_Predator_(film)')],
    ['predators', 'Predators', 'Predators', 'film', null, 'predator', 'Predator', '2010-07-09', null, null, false, true, 107, 'Söldner auf einem fremden Jagdplaneten.', W('Predators_(2010_film)')],
    ['prometheus', 'Prometheus', 'Prometheus', 'film', null, 'prequel', 'Alien', '2012-06-08', '2089–2093', 2093, false, true, 124, 'Vorgeschichte zu Alien.', W('Prometheus_(2012_film)')],
    ['covenant', 'Alien: Covenant', 'Alien: Covenant', 'film', null, 'prequel', 'Alien', '2017-05-19', '2104', 2104, false, true, 122, 'Fortsetzung von Prometheus.', W('Alien:_Covenant')],
    ['alien-earth-s1', 'Alien: Earth', 'Alien: Earth', 'serie', 1, 'earth', 'Alien', '2025-08-12', '2120, zwei Jahre vor Alien', 2120, false, true, null, 'Erste Serie der Reihe, auf der Erde.', W('Alien:_Earth')],
    ['alien-1', 'Alien', 'Alien', 'film', null, 'alien', 'Alien', '1979-05-25', '2122 (errechnet)', 2122, false, true, 116, 'Der erste Film mit Ripley und der Nostromo.', W('Alien_(film)')],
    ['romulus', 'Alien: Romulus', 'Alien: Romulus', 'film', null, 'alien', 'Alien', '2024-08-16', '2142', 2142, false, true, 119, 'Spielt zwischen Alien und Aliens.', W('Alien:_Romulus')],
    ['aliens', 'Aliens', 'Aliens', 'film', null, 'alien', 'Alien', '1986-07-18', '2179 (errechnet), 57 Jahre nach Alien', 2179, false, true, 137, 'Fortsetzung von Alien; Ripley war 57 Jahre im Kälteschlaf.', W('Aliens_(film)')],
    ['alien-3', 'Alien 3', 'Alien 3', 'film', null, 'alien', 'Alien', '1992-05-22', null, null, false, true, 114, 'Dritter Film mit Ripley.', W('Alien_3')],
    ['resurrection', 'Alien Resurrection', 'Alien Resurrection', 'film', null, 'alien', 'Alien', '1997-11-26', '200 Jahre nach Alien 3', null, false, true, 109, 'Spielt 200 Jahre nach Alien 3; Ripley als Klon.', W('Alien_Resurrection')],
    ['badlands', 'Predator: Badlands', 'Predator: Badlands', 'film', null, 'predator', 'Predator', '2025-11-07', 'auf dem Planeten Genna', null, false, false, 107, 'Ein junger Predator auf dem Todesplaneten Genna, mit einer Androidin von Weyland-Yutani.', W('Predator:_Badlands')]
  ]
};

// ------------------------------------------------------------------------------------------------ Motive und Abhaengigkeiten
// Motive: eigene einfache Zeichnungen (site/shared/watchlist.js, MOTIVE), keine Logos oder Marken-Nachzeichnungen.
const MOTIV = {
  mcu: { reihe: 'comic', avengers: 'verbund', ironman: 'reaktor', cap: 'schild', thor: 'hammer', hulk: 'faust', guardians: 'kassette', spider: 'netz', antman: 'ameise',
    strange: 'mandala', panther: 'kralle', marvels: 'stern', wanda: 'spirale', multi: 'zweige', street: 'stadt', solo: 'spot' },
  'star-wars': { reihe: 'schwert', saga: 'schwert', anthology: 'planet', klonkriege: 'gefecht', imperium: 'station', mando: 'raumschiff', republik: 'tempel', 'erste-ordnung': 'dreieck', geschichten: 'buch' },
  'x-men': { reihe: 'x', haupt: 'x', prequel: 'sanduhr', wolverine: 'krallen', deadpool: 'schwerter', mutants: 'dna' },
  'wizarding-world': { reihe: 'zauberstab', harry: 'blitz', tierwesen: 'koffer' },
  mittelerde: { reihe: 'ring', 'ringe-der-macht': 'amboss', rohirrim: 'banner', hobbit: 'tuer', hdr: 'ring' },
  dc: { reihe: 'raute', justice: 'raute', wonder: 'krone', aquaman: 'dreizack', shazam: 'blitz', squad: 'zielscheibe', einzel: 'spot', superman: 'umhang', monster: 'flicken', lanterns: 'laterne', joker: 'treppe', reeves: 'regen' },
  monsterverse: { reihe: 'zacken', kong: 'insel', godzilla: 'zacken', monarch: 'radar', titanen: 'faust' },
  conjuring: { reihe: 'kerze', nonne: 'kerze', annabelle: 'puppe', conjuring: 'haus' },
  'fast-furious': { reihe: 'lenkrad', haupt: 'lenkrad', tokio: 'drift', hobbs: 'faust' },
  transformers: { reihe: 'zahnrad', bay: 'zahnrad', bumblebee: 'wabe', one: 'funke' },
  'vampire-diaries': { reihe: 'mond', tvd: 'mond', originals: 'lilie', legacies: 'schule' },
  'james-bond': { reihe: 'fliege', connery: 'fliege', lazenby: 'ring', moore: 'martini', dalton: 'uhr', brosnan: 'satellit', craig: 'karte' },
  'star-trek': { reihe: 'warp', enterprise: 'raumschiff', discovery: 'spirale', snw: 'planet', tos: 'warp', sektion31: 'maske', tng: 'stern', ds9: 'station', voyager: 'kompass',
    lowerdecks: 'werkzeug', prodigy: 'funke', picard: 'traube', academy: 'schule', kelvin: 'zweige' },
  jurassic: { reihe: 'fussabdruck', park: 'farn', world: 'fussabdruck', camp: 'zelt', chaos: 'kompass' },
  'alien-predator': { reihe: 'ei', predator: 'dreieck', avp: 'gefecht', prequel: 'planet', earth: 'erde', alien: 'ei' }
};
// Abhaengigkeiten fuer die Ansicht "Zeitstraenge": ziel: [[quelle, art], ...]
//   f = Fortsetzung (Teil 2 nach Teil 1, naechste Staffel, "setzt ... fort")
//   b = baut auf (Figuren/Ereignisse aus dem anderen Titel, so im Feld grund bzw. im verlinkten Artikel belegt)
//   a = Anschluss (endet dort, wo der andere Titel beginnt; nur zeitlich, kein Muss)
// Reine Zeitangaben ("spielt nach X") sind KEINE Abhaengigkeit und fehlen hier bewusst.
const kette = (ids, art = 'f') => Object.fromEntries(ids.slice(1).map((id, i) => [id, [[ids[i], art]]]));
const mischen = (...teile) => { const o = {}; for (const t of teile) for (const [k, v] of Object.entries(t)) o[k] = (o[k] || []).concat(v); return o; };
const ABH = {
  mcu: mischen(
    kette(['iron-man', 'iron-man-2']), kette(['thor', 'thor-2', 'thor-3', 'thor-4']), kette(['captain-america-1', 'captain-america-2', 'captain-america-3']),
    kette(['guardians-1', 'guardians-2', 'guardians-3']), kette(['i-am-groot-s1', 'i-am-groot-s2']), kette(['avengers-1', 'avengers-2']), kette(['avengers-3', 'avengers-4']),
    kette(['ant-man', 'ant-man-2', 'ant-man-3']), kette(['spider-man-1', 'spider-man-2', 'spider-man-3', 'spider-man-4']), kette(['doctor-strange-1', 'doctor-strange-2']),
    kette(['black-panther', 'black-panther-2']), kette(['loki-s1', 'loki-s2']), kette(['what-if-s1', 'what-if-s2', 'what-if-s3']), kette(['daredevil-ba-s1', 'daredevil-ba-s2']),
    { 'avengers-1': [['iron-man-2', 'b'], ['hulk', 'b'], ['thor', 'b'], ['captain-america-1', 'b']],
      'iron-man-3': [['avengers-1', 'b']], 'falcon-winter-soldier': [['avengers-4', 'b']], 'captain-america-4': [['falcon-winter-soldier', 'b']],
      'doctor-strange-2': [['wandavision', 'b'], ['spider-man-3', 'b']], echo: [['hawkeye', 'b']], ironheart: [['black-panther-2', 'b']],
      'the-marvels': [['captain-marvel', 'b'], ['ms-marvel', 'b']], agatha: [['wandavision', 'b']], visionquest: [['wandavision', 'b']] }),
  'star-wars': mischen(
    kette(['episode-1', 'episode-2', 'episode-3']), kette(['episode-4', 'episode-5', 'episode-6', 'episode-7', 'episode-8', 'episode-9']),
    kette(['clone-wars-film', 'clone-wars-s1', 'clone-wars-s2', 'clone-wars-s3', 'clone-wars-s4', 'clone-wars-s5', 'clone-wars-s6', 'clone-wars-s7']),
    kette(['bad-batch-s1', 'bad-batch-s2', 'bad-batch-s3']), kette(['rebels-s1', 'rebels-s2', 'rebels-s3', 'rebels-s4']), kette(['andor-s1', 'andor-s2']),
    kette(['mandalorian-s1', 'mandalorian-s2', 'boba-fett', 'mandalorian-s3', 'mandalorian-grogu']), kette(['resistance-s1', 'resistance-s2']),
    kette(['junge-jedi-s1', 'junge-jedi-s2', 'junge-jedi-s3']), kette(['visionen-s1', 'visionen-s2', 'visionen-s3']),
    { 'mandalorian-s3': [['mandalorian-s2', 'f']], ahsoka: [['rebels-s4', 'b']], 'rogue-one': [['andor-s2', 'a']], 'episode-4': [['rogue-one', 'a']] }),
  'x-men': mischen(kette(['x-men-1', 'x-men-2', 'x-men-3', 'wolverine-2']), kette(['dofp', 'apocalypse', 'dark-phoenix']), kette(['deadpool-1', 'deadpool-2', 'deadpool-wolverine']),
    { dofp: [['first-class', 'b'], ['x-men-3', 'b']] }),
  'wizarding-world': mischen(kette(['tierwesen-1', 'tierwesen-2', 'tierwesen-3']), kette(['stein-der-weisen', 'kammer', 'askaban', 'feuerkelch', 'phoenix', 'halbblutprinz', 'heiligtuemer-1', 'heiligtuemer-2'])),
  mittelerde: mischen(kette(['ringe-der-macht-s1', 'ringe-der-macht-s2', 'ringe-der-macht-s3']), kette(['hobbit-1', 'hobbit-2', 'hobbit-3']), kette(['hdr-1', 'hdr-2', 'hdr-3'])),
  // DC: Fortsetzungen nach Titel (WW84, Shazam 2, Aquaman 2, Peacemaker S2), Ableger laut Wikipedia (Peacemaker von The Suicide Squad,
  // The Suicide Squad als eigenstaendige Fortsetzung), Supergirl setzt Superman fort
  dc: mischen(kette(['wonder-woman', 'wonder-woman-1984']), kette(['shazam', 'shazam-2']), kette(['aquaman', 'aquaman-2']), kette(['peacemaker-s1', 'peacemaker-s2']),
    { 'the-suicide-squad': [['suicide-squad', 'b']], 'peacemaker-s1': [['the-suicide-squad', 'b']], supergirl: [['superman', 'b']],
      'joker-2': [['joker', 'f']], 'the-penguin-s1': [['the-batman', 'b']] }),
  monsterverse: mischen(kette(['godzilla-2014', 'godzilla-kotm']), kette(['godzilla-vs-kong', 'godzilla-x-kong']), kette(['monarch-s1', 'monarch-s2']),
    { 'godzilla-vs-kong': [['kong-skull-island', 'b'], ['godzilla-kotm', 'b']], 'skull-island-s1': [['kong-skull-island', 'b']], 'monarch-s1': [['godzilla-2014', 'b']] }),
  conjuring: mischen(kette(['conjuring-1', 'conjuring-2', 'conjuring-3', 'conjuring-4']), kette(['the-nun', 'the-nun-2']),
    { annabelle: [['conjuring-1', 'b']], 'annabelle-2': [['annabelle', 'b']], 'annabelle-3': [['annabelle-2', 'f']], 'the-nun': [['conjuring-2', 'b']] }),
  'fast-furious': mischen(kette(['ff-1', 'ff-2', 'ff-4', 'ff-5', 'ff-6', 'ff-7', 'ff-8', 'ff-9', 'ff-10']), { 'ff-7': [['tokyo-drift', 'a']] }),
  // Transformers: "sequel to" laut Einzelartikeln; Bumblebee -> Aufstieg der Bestien ebenso
  transformers: mischen(kette(['tf-1', 'tf-2', 'tf-3', 'tf-4', 'tf-5']), kette(['bumblebee', 'bestien'])),
  // Vampire Diaries: Staffeln je Serie; The Originals aus dem Backdoor-Pilot in TVD 4; Crossover TVD 7 -> Originals 3 (Anschluss);
  // Legacies als Ableger von The Originals (Staffel 5 als weicher Backdoor-Pilot)
  'vampire-diaries': mischen(kette(['tvd-s1', 'tvd-s2', 'tvd-s3', 'tvd-s4', 'tvd-s5', 'tvd-s6', 'tvd-s7', 'tvd-s8']), kette(['to-s1', 'to-s2', 'to-s3', 'to-s4', 'to-s5']),
    kette(['lg-s1', 'lg-s2', 'lg-s3', 'lg-s4']), { 'to-s1': [['tvd-s4', 'b']], 'to-s3': [['tvd-s7', 'a']], 'lg-s1': [['to-s5', 'b']] }),
  // Bond: nur die Craig-Filme haengen zusammen (en: "sequel to" bei Quantum, Spectre, Keine Zeit; de: durchgehende Geschichte -> Skyfall baut auf)
  'james-bond': mischen(kette(['casino-royale', 'quantum']), kette(['skyfall', 'spectre', 'keine-zeit']), { skyfall: [['quantum', 'b']] }),
  // Star Trek: Staffeln je Serie; Filme II-IV als Geschichte ueber drei Filme; Kelvin-Fortsetzungen; Ableger laut Einleitung
  'star-trek': mischen(kette(['ent-s1', 'ent-s2', 'ent-s3', 'ent-s4']), kette(['dis-s1', 'dis-s2', 'dis-s3', 'dis-s4', 'dis-s5']), kette(['snw-s1', 'snw-s2', 'snw-s3', 'snw-s4']),
    kette(['tos-s1', 'tos-s2', 'tos-s3']), kette(['tas-s1', 'tas-s2']), kette(['tng-s1', 'tng-s2', 'tng-s3', 'tng-s4', 'tng-s5', 'tng-s6', 'tng-s7']),
    kette(['ds9-s1', 'ds9-s2', 'ds9-s3', 'ds9-s4', 'ds9-s5', 'ds9-s6', 'ds9-s7']), kette(['voy-s1', 'voy-s2', 'voy-s3', 'voy-s4', 'voy-s5', 'voy-s6', 'voy-s7']),
    kette(['ld-s1', 'ld-s2', 'ld-s3', 'ld-s4', 'ld-s5']), kette(['prodigy-s1', 'prodigy-s2']), kette(['picard-s1', 'picard-s2', 'picard-s3']),
    kette(['khan', 'spock', 'heimkehr']), kette(['st-2009', 'into-darkness', 'beyond']),
    { 'snw-s1': [['dis-s2', 'b']], khan: [['tos-s1', 'b']], generations: [['tng-s7', 'b']], 'picard-s1': [['nemesis', 'b']] }),
  // Jurassic: Filmtrilogie nach Nummer, World-Filme "sequel to", Chaos Theory als direkte Fortsetzung von Camp Cretaceous
  jurassic: mischen(kette(['jp-1', 'jp-2', 'jp-3']), kette(['jw-1', 'jw-2', 'jw-3']), kette(['cc-s1', 'cc-s2', 'cc-s3', 'cc-s4', 'cc-s5', 'ct-s1', 'ct-s2', 'ct-s3', 'ct-s4']),
    { 'jw-4': [['jw-3', 'b']], 'cc-s1': [['jw-1', 'b']] }),
  // Alien & Predator: Fortsetzungen laut Einzelartikeln; Predator 2 als eigenstaendige Fortsetzung
  'alien-predator': mischen(kette(['alien-1', 'aliens', 'alien-3', 'resurrection']), kette(['prometheus', 'covenant']), kette(['avp', 'avp-2']),
    { 'predator-2': [['predator-1', 'b']] })
};
const ART = { f: 'fortsetzung', b: 'baut_auf', a: 'anschluss' };

// ------------------------------------------------------------------------------------------------ Ausgabe
const REIHEN = [mcu, dc, starwars, xmen, hp, hdr, monsterverse, conjuring, fastfurious, transformers, tvd, bond, startrek, jurassic, alien];
const KEYS = ['id', 'titel', 'original', 'typ', 'staffel', 'unterreihe', 'aera', 'erschienen', 'spielt', 'spielt_jahr', 'optional', 'chrono', 'laufzeit_min', 'grund', 'quelle'];
fs.mkdirSync(ZIEL, { recursive: true });
const index = [];
for (const r of REIHEN) {
  const ur = new Set(r.unterreihen.map(u => u[0]));
  const rows = r.eintraege.map(a => { const o = {}; KEYS.forEach((k, i) => { o[k] = a[i]; }); return o; });
  const ids = new Set();
  rows.forEach(e => {
    if (ids.has(e.id)) throw new Error(r.id + ': doppelte id ' + e.id);
    ids.add(e.id);
    if (!ur.has(e.unterreihe)) throw new Error(r.id + '/' + e.id + ': Unterreihe ' + e.unterreihe + ' fehlt');
    if (!/^\d{4}(-\d\d-\d\d)?$/.test(e.erschienen) || e.erschienen > '2026-12-09') throw new Error(r.id + '/' + e.id + ': Datum ' + e.erschienen);
    if (!/^https:\/\//.test(e.quelle)) throw new Error(r.id + '/' + e.id + ': Quelle');
    if (e.typ !== 'film' && e.laufzeit_min) throw new Error(r.id + '/' + e.id + ': Laufzeit nur fuer Filme');
  });
  const byId = Object.fromEntries(rows.map(e => [e.id, e]));
  const abh = ABH[r.id] || {};
  for (const [ziel, liste] of Object.entries(abh)) {
    if (!byId[ziel]) throw new Error(r.id + ': Abhaengigkeit, Ziel ' + ziel + ' fehlt');
    for (const [q, art] of liste) {
      if (!byId[q]) throw new Error(r.id + '/' + ziel + ': Abhaengigkeit ' + q + ' fehlt');
      if (!ART[art]) throw new Error(r.id + '/' + ziel + ': Art ' + art);
      // Fortsetzung und "baut auf" setzen voraus, dass die Quelle vorher erschienen ist
      if (art !== 'a' && byId[q].erschienen > byId[ziel].erschienen) throw new Error(r.id + '/' + ziel + ': ' + q + ' erschien spaeter');
    }
    byId[ziel].abh = liste.map(([id, art]) => ({ id, art: ART[art] }));
  }
  const motiv = MOTIV[r.id] || {};
  r.unterreihen.forEach(u => { if (!motiv[u[0]]) throw new Error(r.id + ': Motiv fuer ' + u[0] + ' fehlt'); });
  let c = 0;
  rows.forEach(e => { e.chrono_pos = e.chrono ? ++c : null; });
  [...rows].sort((a, b) => a.erschienen.localeCompare(b.erschienen) || (a.staffel || 0) - (b.staffel || 0)).forEach((e, i) => { e.release_pos = i + 1; });
  const out = rows.map(e => ({
    id: e.id, titel: e.titel, original: e.original === e.titel ? undefined : e.original, typ: e.typ, staffel: e.staffel, unterreihe: e.unterreihe,
    aera: e.aera, erscheinung_gruppe: r.phase_fix && r.phase_fix[e.id] || (r.erscheinung_gruppe ? r.erscheinung_gruppe(e) : null),
    erschienen: e.erschienen, erscheinungsjahr: +e.erschienen.slice(0, 4), spielt: e.spielt, spielt_jahr: e.spielt_jahr, optional: e.optional,
    chrono_pos: e.chrono_pos, release_pos: e.release_pos, laufzeit_min: e.laufzeit_min, grund: e.grund, quelle: e.quelle, voraussetzungen: e.abh
  }));
  const datei = {
    id: r.id, titel: r.titel, kurz: r.kurz, kuerzel: r.kuerzel, motiv: motiv.reihe, beschreibung: r.beschreibung, hinweis: r.hinweis, standard: r.standard, stand: '2026-12-09',
    theme: r.theme, unterreihen: r.unterreihen.map(([id, name, kuerzel, farbe]) => ({ id, name, kuerzel, farbe, motiv: motiv[id] })), eintraege: out
  };
  fs.writeFileSync(path.join(ZIEL, r.id + '.json'), JSON.stringify(datei, null, 1) + '\n');
  index.push({ id: r.id, titel: r.titel, kurz: r.kurz, kuerzel: r.kuerzel, motiv: motiv.reihe, beschreibung: r.beschreibung, theme: r.theme, anzahl: out.length });
  console.log(r.id + ': ' + out.length + ' Eintraege, ' + Object.values(abh).flat().length + ' Abhaengigkeiten');
}
fs.writeFileSync(path.join(ZIEL, 'index.json'), JSON.stringify({ stand: '2026-12-09', reihen: index }, null, 1) + '\n');
