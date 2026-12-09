# Watchlist: Quellen und Stand der Daten

Stand: **9. Dezember 2026**. Enthalten sind nur Titel, die bis zu diesem Tag erschienen sind.
Die JSON-Dateien hier werden mit `node tools/watchlist-daten.mjs` erzeugt; Änderungen dort machen, nicht in den JSON-Dateien.

Grundsatz: Was keine der Quellen belegt, bleibt leer (`spielt`, `spielt_jahr`, `laufzeit_min` = null). Jeder Eintrag
trägt in `quelle` die Seite, aus der seine wichtigste Angabe stammt. Die Seiten wurden am 9.12.2026 abgerufen.
Lange Wikipedia-Seiten konnten nur teilweise im Wortlaut gelesen werden; Angaben aus dem Rest sind unten als
„unsicher“ markiert.

## Feldbedeutung

| Feld | Bedeutung |
|---|---|
| `titel` | deutscher Titel laut de.wikipedia; wo es keinen eigenen deutschen Titel gibt, der Originaltitel |
| `original` | Originaltitel, nur wenn er abweicht |
| `typ`, `staffel` | `film`, `serie` oder `special`; Serien je Staffel ein Eintrag |
| `aera` | Abschnitt in der chronologischen Ansicht (grobe Einteilung zur Orientierung, keine offizielle Bezeichnung) |
| `erscheinung_gruppe` | Abschnitt in der Erscheinungs-Ansicht (MCU: Phasen laut Wikipedia; sonst leer = nach Jahrzehnt) |
| `erschienen` | Erstveröffentlichung (US-Start bzw. Serienstart); wo nur das Jahr belegt ist, nur das Jahr |
| `spielt`, `spielt_jahr` | Handlungszeit, nur wenn eine Quelle sie nennt |
| `chrono_pos` | Position in der chronologischen Reihenfolge; `null` = ohne feste Einordnung |
| `laufzeit_min` | Laufzeit der Kinofassung laut Infobox der en.wikipedia (bzw. Tabelle der de.wikipedia), nur Filme |
| `voraussetzungen` | Verbindungen für die Ansicht „Zeitstränge“: `fortsetzung` (nächster Teil/nächste Staffel), `baut_auf` (Figuren oder Ereignisse aus dem anderen Titel), `anschluss` (endet zeitlich dort, wo der andere beginnt). Beleg ist die `quelle` des Ziel-Titels bzw. die Aussage im Feld `grund` |
| `motiv` | eigenes Symbol der Unterreihe (Zeichnung in `watchlist.js`, kein Logo) |

## Zeitstränge: was bewusst fehlt

Eingetragen sind nur Fortsetzungen (Nummerierung, Staffeln, „setzt … fort“) und Verbindungen, die im Feld `grund` aus der Quelle stehen (z. B. Doctor Strange 2 setzt WandaVision und No Way Home voraus, The Marvels bringt Captain Marvel und Ms. Marvel zusammen, Ahsoka führt Rebels weiter, Andor endet, wo Rogue One beginnt). Reine Zeitangaben („spielt kurz nach Civil War“) sind **keine** Abhängigkeit und haben keinen Pfeil. Dadurch fehlen Verbindungen, die Fans vermutlich ziehen würden (z. B. Civil War → Black Panther, Endgame → Loki, The Clone Wars → The Bad Batch, Hobbit → Herr der Ringe); sie ließen sich nachtragen, wenn eine Quelle sie ausdrücklich nennt. Ein Prüfschritt im Erzeuger verhindert, dass ein Titel auf einem später erschienenen aufbaut.

## Marvel Cinematic Universe (`mcu.json`)

- Filme, Daten, Phasen: https://en.wikipedia.org/wiki/List_of_Marvel_Cinematic_Universe_films
- Serien und Specials: https://en.wikipedia.org/wiki/List_of_Marvel_Cinematic_Universe_television_series und
  https://en.wikipedia.org/wiki/List_of_Marvel_Cinematic_Universe_television_series_(Marvel_Studios)
- Reihenfolge und Handlungsjahre: https://en.wikipedia.org/wiki/Marvel_Cinematic_Universe_timeline (folgt der
  Disney+-Reihenfolge und dem Buch „Marvel Studios: The Marvel Cinematic Universe – An Official Timeline“, 2023)
- Deutsche Titel: https://de.wikipedia.org/wiki/Marvel_Cinematic_Universe
- Laufzeiten: Einzelartikel der en.wikipedia (Infobox „Running time“), alle 38 Filme belegt
- Nicht abrufbar: marvel.com (HTTP 403). Die offizielle Liste von Marvel selbst konnte daher nicht geprüft werden.

**Unsicher:**
- Handlungsjahre: wörtlich gelesen sind Captain Marvel 1995, Endgame endet 2023, Guardians 1/2 2014, Far From Home 2024,
  Eternals 2024, Hawkeye Weihnachten 2024, Doctor Strange endet Ende 2016, Quantumania 2026 sowie die relativen Angaben
  (Iron Man 2 sechs Monate nach Iron Man, Civil War ein Jahr nach Age of Ultron usw.). Die übrigen Jahre stammen aus
  dem nicht wörtlich gelesenen Teil der Zeitleisten-Seite.
- Reihenfolge ab Phase 4 (u. a. Deadpool & Wolverine, Fantastic Four in einem eigenen Universum, Loki, What If…?)
  stammt ebenfalls aus diesem Teil.
- Spider-Man: Brand New Day (31.7.2026) und Your Friendly Neighborhood Spider-Man ordnet die Quelle nicht ein → `chrono_pos` null.
- Phasen-Zuordnung einzelner Serien (I Am Groot, Specials) nach den Abschnitten der Serienliste.
- Netflix-Serien (Daredevil, Jessica Jones …) sind nicht enthalten. X-Men '97 ebenfalls nicht (keine belegte Einordnung).

## Star Wars (`star-wars.json`)

- Filme: https://en.wikipedia.org/wiki/List_of_Star_Wars_films
- Serien: https://en.wikipedia.org/wiki/List_of_Star_Wars_television_series
- Deutsche Titel: https://de.wikipedia.org/wiki/Star_Wars und die deutschen Serienartikel
- Handlungszeit je Titel: Einzelartikel der en.wikipedia (The Acolyte, Solo, Obi-Wan Kenobi, Andor, The Mandalorian,
  The Book of Boba Fett, Ahsoka, Skeleton Crew, Maul – Shadow Lord, Resistance, Tales-Anthologie) und de.wikipedia
  (The Clone Wars, Rebels, The Bad Batch, Rogue One)
- Laufzeiten: Einzelartikel der en.wikipedia (alle Filme belegt)
- Nicht abrufbar: starwars.com-Zeitleiste (HTTP 404), Wookieepedia (HTTP 402). Darum **keine BBY/ABY-Jahre**.

**Unsicher / eigene Einordnung aus relativen Angaben:**
- Die Reihenfolge ergibt sich aus Sätzen wie „zehn Jahre nach Order 66“ (Obi-Wan), „etwa zehn Jahre vor Eine neue
  Hoffnung“ (Solo), „14 Jahre nach Episode III und fünf Jahre vor Rogue One“ (Rebels), „fünf Jahre vor Rogue One“ (Andor).
- Zeitgleiche Titel (Andor S1 / Rebels, Bad Batch / Maul, Mandalorian / Skeleton Crew / Ahsoka) haben untereinander
  keine belegte Reihenfolge.
- Book of Boba Fett vor Mandalorian Staffel 3: „Staffel 2,5“ steht nur im nicht wörtlich gelesenen Teil.
- Ahsoka und The Mandalorian and Grogu: genauer Zeitpunkt nicht belegt, nach Mandalorian Staffel 3 eingeordnet.
- Tales of the Empire und Star Wars: Visionen ohne feste Einordnung (Folgen in verschiedenen Zeiten bzw. nicht an die Zeitleiste gebunden).
- Clone Wars Staffel 2–6 und Rebels Staffel 2–4: nur das Startjahr belegt.
- Ära-Abschnitte (Hohe Republik, Fall der Jedi, …) sind eine Orientierung, keine Quellenangabe.
- Tales of the Jedi/Empire/Underworld: kein eigener deutscher Titel gefunden → Originaltitel.
- Nicht enthalten: Visions Presents – The Ninth Jedi (2026, Einordnung unbelegt), Holiday Special, Ewok-Filme, Droids/Ewoks (nicht im Kanon bzw. unbelegt).

## X-Men (`x-men.json`)

- https://en.wikipedia.org/wiki/X-Men_(film_series), https://de.wikipedia.org/wiki/X-Men_(Filmreihe) (Titel, Jahre, Laufzeiten)
- Deadpool & Wolverine: https://en.wikipedia.org/wiki/Deadpool_%26_Wolverine (Laufzeit, Datum)

**Umstritten:** Die Chronologie ist widersprüchlich (zwei Zeitlinien ab Zukunft ist Vergangenheit, Logan nicht sicher
zuzuordnen). Standard ist darum die Erscheinungsreihenfolge. Belegte Handlungsjahre: Origins ab 1845, Erste Entscheidung
1944/1962, Zukunft ist Vergangenheit 2023/1973. Apocalypse 1983 und Dark Phoenix 1992 nur aus dem nicht wörtlich
gelesenen Teil (unsicher). X-Men, X2, Der letzte Widerstand, Deadpool 1/2, Logan, New Mutants: kein belegtes Jahr.

## Harry Potter & Wizarding World (`wizarding-world.json`)

- https://de.wikipedia.org/wiki/Harry_Potter_(Filmreihe) (Titel, Jahre, Dauer, Schuljahre)
- https://de.wikipedia.org/wiki/Phantastische_Tierwesen_(Filmreihe) (Titel, 1927 für Teil 2)
- https://en.wikipedia.org/wiki/Fantastic_Beasts_(film_series) (1926 für Teil 1, „fünf Jahre nach“ Teil 2)
- Laufzeiten Tierwesen: Einzelartikel der en.wikipedia
- HBO-Serie: https://en.wikipedia.org/wiki/Harry_Potter_(TV_series) – Start 25.12.2026, daher nicht enthalten.

**Unsicher:** Kalenderjahre der Harry-Potter-Handlung nennen die gelesenen Seiten nicht (nur Schuljahre) → leer.

## Herr der Ringe & Hobbit (`mittelerde.json`)

- https://de.wikipedia.org/wiki/Der_Herr_der_Ringe_(Filmtrilogie), https://de.wikipedia.org/wiki/Der_Hobbit_(Filmtrilogie)
- https://en.wikipedia.org/wiki/The_Lord_of_the_Rings:_The_Rings_of_Power (Staffel 3: 11.–24.11.2026, erschienen)
- https://en.wikipedia.org/wiki/The_Lord_of_the_Rings:_The_War_of_the_Rohirrim (etwa 200 Jahre vor Bilbos Ringfund)
- https://en.wikipedia.org/wiki/The_Hobbit_(film_series) (60 Jahre vor dem Herrn der Ringe)
- Laufzeiten (Kinofassung): Einzelartikel der en.wikipedia

**Unsicher:** Jahre des Dritten Zeitalters (z. B. D.Z. 2941) waren auf keiner abrufbaren Seite zu finden → nicht angegeben.
Herr-der-Ringe-Kinostarts nur mit Jahr. The Hunt for Gollum (2027) nicht enthalten.

## DC: DCEU & DCU (`dc.json`)

- https://en.wikipedia.org/wiki/DC_Extended_Universe (Filmtabelle mit US-Starts, Zeitleiste der Handlung)
- https://en.wikipedia.org/wiki/DC_Universe_(franchise) (Kapitel 1 „Gods and Monsters“, Verhältnis DCEU ↔ DCU, Chronologie)

**Unsicher:** Laufzeiten stehen in beiden Artikeln nicht → leer (Dashboard-Stunden zählen DC darum nicht mit).
Deutsche Titel nicht geprüft → Originaltitel. Peacemaker Staffel 1 nur mit Jahr (2022) belegt. Starttermine von
Creature Commandos, Peacemaker Staffel 2 und Lanterns nur aus einer Zusammenfassung der Seite. Die DCU-Reihenfolge
(Clayface → Creature Commandos → Superman → Peacemaker 2 → Supergirl → Lanterns) ebenfalls nur aus der Zusammenfassung;
wörtlich belegt sind „Clayface vor Creature Commandos und Superman“, „Peacemaker 2 einen Monat nach Superman“, „Supergirl
zwischen Superman und Man of Tomorrow“. Im DCEU ist die Reihenfolge von Shazam! Fury of the Gods, Aquaman and the Lost
Kingdom und The Flash nicht festgelegt. Elseworlds (Joker, The Batman, The Penguin) bewusst nicht enthalten.

## MonsterVerse (`monsterverse.json`)

- https://en.wikipedia.org/wiki/Monsterverse und die Einzelartikel der fünf Filme, von Monarch: Legacy of Monsters
  und Skull Island (Starttermine und Laufzeiten aus den Infoboxen)

**Unsicher:** Eine offizielle Gesamtreihenfolge gibt es nicht; sie folgt den Handlungsjahren bzw. relativen Angaben.
King of the Monsters, Godzilla vs. Kong und The New Empire haben kein Handlungsjahr. Die Jahresliste von Monarch Staffel 2
ab Folge 3 nur aus einer Zusammenfassung. Originaltitel (deutsche Titel nicht geprüft).

## Conjuring-Universum (`conjuring.json`)

- https://en.wikipedia.org/wiki/The_Conjuring_Universe (US-Starts, Zeitleisten-Tabelle 1952–1986, Ableger/Fortsetzungen)
- https://de.wikipedia.org/wiki/Conjuring-Universum (deutsche Titel)

**Unsicher:** Laufzeiten nur aus einer Zusammenfassung → leer. Die deutsche Wikipedia nennt für einzelne Filme
andere Jahre als die englische Zeitleiste (z. B. Conjuring 1968 statt 1971). Lloronas Fluch zählt laut en.wikipedia
nicht offiziell dazu und fehlt.

## Fast & Furious (`fast-furious.json`)

- https://en.wikipedia.org/wiki/Fast_%26_Furious (US-Starts, „Fast & Furious 6 ist der letzte Film vor Tokyo Drift“,
  „Furious 7 knüpft an das Ende von Tokyo Drift an“)
- https://de.wikipedia.org/wiki/Fast_%26_Furious_(Filmreihe) (deutsche Titel, Laufzeiten, chronologische Liste)

**Unsicher:** Die Stelle von Hobbs & Shaw (zwischen Teil 8 und 9) ergibt sich nur aus der Reihenfolge der deutschen
Chronologie-Liste, nicht aus einem ausdrücklichen Satz. Kurzfilme und Spy Racers nicht enthalten. Fortsetzungs-Pfeile
der Hauptreihe folgen der Nummerierung.

## Nachtrag 9.12.2026 (spät): Laufzeiten DC und Conjuring

Laufzeiten der Filme jetzt aus der Infobox der englischen Einzelartikel (z. B. https://en.wikipedia.org/wiki/Man_of_Steel_(film),
https://en.wikipedia.org/wiki/The_Conjuring), abgerufen als Wikitext. Serien bleiben ohne Laufzeit.

## Transformers (`transformers.json`)

- https://en.wikipedia.org/wiki/Transformers_(film_series) (US-Starts der sieben Realfilme, Laufzeiten in der Infobox)
- Einzelartikel: Bumblebee (film) („Set in 1987“), Transformers: Rise of the Beasts („Set in 1994“, „sequel to Bumblebee“),
  Revenge of the Fallen / Dark of the Moon / Age of Extinction („four years later“) / The Last Knight („sequel to …“), Transformers One
- https://de.wikipedia.org/wiki/Transformers_(Filmreihe) (deutsche Titel)

**Unsicher:** Handlungsjahre der Bay-Filme nennen die Artikel nicht. Ob Transformers One zur selben Filmwelt gehört, steht nur als
Meldung von 2017 im Artikel → optional, ohne feste Einordnung. Kurzfilme fehlen.

## Vampire Diaries, The Originals, Legacies (`vampire-diaries.json`)

- https://en.wikipedia.org/wiki/List_of_The_Vampire_Diaries_episodes, …/List_of_The_Originals_episodes, …/List_of_Legacies_episodes
  (Staffeln, Folgenzahl, Erstausstrahlung USA)
- https://en.wikipedia.org/wiki/The_Originals_(TV_series) (Ableger, Backdoor-Pilot, Staffel 4 fünf / Staffel 5 sieben Jahre später,
  Staffel 5 als weicher Backdoor-Pilot für Legacies), https://en.wikipedia.org/wiki/Legacies_(TV_series) („Two years after … The Originals“)
- Staffelartikel: The Vampire Diaries season 4 (Folge 20 „The Originals“, 25.4.2013), season 7 und The Originals season 3
  (Crossover: TVD 7×14 „Moonlight on the Bayou“ → TO 3×14 „A Streetcar Named Desire“, beide 26.2.2016)
- de.wikipedia Vampire Diaries, The Originals (Fernsehserie), Legacies (deutsche Titel)

**Unsicher:** Die Reihenfolge der parallel laufenden Staffeln folgt nur der US-Erstausstrahlung (Staffelstart), keine offizielle
Sehreihenfolge. Handlungsjahre nicht angegeben.

## James Bond 007 (`james-bond.json`)

- https://en.wikipedia.org/wiki/James_Bond_in_film (Tabelle der 25 Eon-Filme mit Darsteller)
- Einzelartikel je Film: Infobox (erstes Datum, Laufzeit); „sequel to“ bei Quantum of Solace, Spectre, No Time to Die
- https://de.wikipedia.org/wiki/James_Bond (deutsche Titel; „Craig-Filme erzählen eine übergreifende Geschichte“, ältere Filme
  mit kaum Bezügen)

**Unsicher:** Erscheinungsdatum ist das erste Datum der Infobox, teils eine Premiere (z. B. Feuerball: Tokio). Skyfall baut nur laut
der deutschen Zusammenfassung auf Ein Quantum Trost auf (kein „sequel to“). Nicht-Eon-Filme fehlen bewusst.

## Abruf

Alle Seiten am 9.12.2026 als Wikitext (`index.php?action=raw`) abgerufen. Die API (`api.php`) antwortete nach einigen Abrufen
mit **HTTP 429 (Too Many Requests, Ratenbegrenzung von Wikimedia)**; mit Pausen und über `action=raw` ging es danach.
`de.wikipedia.org/wiki/The_Originals` ist eine Begriffsklärung (richtig: „The Originals (Fernsehserie)“),
„Liste der James-Bond-Filme“ gibt es auf de.wikipedia nicht (HTTP 404).

## DC Elseworlds (in `dc.json`, optionaler Abschnitt)

- https://en.wikipedia.org/wiki/DC_Universe_(franchise) (Abschnitt „DC Elseworlds“: Joker, Joker: Folie à Deux, The Batman, The Penguin bestätigt)
- Einzelartikel Joker (2019 film) („In 1981“), Joker: Folie à Deux („sequel“, „two years prior“), The Batman (film),
  The Penguin (TV series) („spin-off from The Batman“, „November 2022, one week after …“): Start, Laufzeit aus der Infobox

**Unsicher:** Für The Batman nennt der Artikel kein Handlungsjahr. Weitere Elseworlds (Superman & Lois, Zeichentrick) nicht aufgenommen.

## Star Trek (`star-trek.json`)

- https://en.wikipedia.org/wiki/Star_Trek (Serienübersicht), https://en.wikipedia.org/wiki/List_of_Star_Trek_films (US-Starts)
- Episodenlisten bzw. Serienartikel je Serie (Staffelstarts, Folgen) und Einleitungen (Jahrhundert; Picard 2399, Prodigy 2383,
  Discovery „zehn Jahre vor der Originalserie“, ab Staffel 3 32. Jahrhundert), Filmartikel (Infobox-Laufzeit; II–IV als Geschichte über
  drei Filme; Kelvin-Zeitlinie ab 2009)

**Unsicher:** Innerhalb eines Jahrhunderts nach Erscheinen sortiert (TNG, DS9, Voyager, Lower Decks verzahnt), weil die Artikel kaum
genaue Jahre nennen. Strange New Worlds vor der Originalserie nur als Ableger von Discovery Staffel 2 eingeordnet. Originaltitel
(deutsche Titel nicht geprüft). Short Treks fehlt. DS9 Staffel 1 laut Episodenliste 3.1.1993 (Übersicht: 4.1.).

## Jurassic Park & Jurassic World (`jurassic.json`)

- https://en.wikipedia.org/wiki/Jurassic_Park_(franchise) (US-Starts; Dominion „vier Jahre nach Fallen Kingdom“, Rebirth „fünf Jahre nach Dominion“)
- Einzelartikel (Laufzeit; „sequel to …“, Rebirth „standalone sequel“), Jurassic World Camp Cretaceous und dessen Episodenliste,
  Jurassic World: Chaos Theory („direct sequel“, „six years after“, „before and during Dominion“)

**Unsicher:** Camp Cretaceous überspannt Jurassic World bis Fallen Kingdom, steht darum als Block zwischen beiden Filmen; welche
Staffel genau wann spielt, nennt der Artikel nicht. Beide Zeichentrickserien sind optional.

## Alien & Predator (`alien-predator.json`)

- https://en.wikipedia.org/wiki/Alien_(franchise) (Filmliste; „Alien: Isolation spielt 2137, 15 Jahre nach Alien und 42 Jahre vor Aliens“)
- Einzelartikel der Alien- und Predator-Filme und von Alien: Earth (Infobox: US-Start, Laufzeit; Handlung: Jahre)

**Unsicher:** Alien 2122 und Aliens 2179 sind nur errechnet. Alien 3 ohne Jahr. Die Zeitleiste über beide Reihen hinweg ergibt sich
nur aus den genannten Jahren (Predator bis heute, Alien ab 2089); dass beide in einer Welt spielen, zeigen die AvP-Filme.
Predator: Badlands ohne Jahr, ohne feste Einordnung. Killer of Killers spielt in drei Epochen (841, 1609, 1942) und steht nach dem
frühesten Jahr vorne. Originaltitel.
