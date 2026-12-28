// Essensplaner im Haushaltsmanager (Reiter "Essen"): Gerichte als Karten mit groben Zutaten, Wochenplan per Shuffle,
// Einkaufsliste "Brauchen / Haben" aus dem Plan ab heute. Vergangene Tage gelten ab 0 Uhr als gegessen (nur aus dem Datum).
// Daten ueber supabase/haushalt_essen.sql (hh_meal_state laedt alles, Aenderungen ueber hh_meal_save, hh_meal_delete,
// hh_meal_days_set, hh_shop_set). Fenster und Helfer kommen aus haushalt.js (window.HH).
(function () {
  'use strict';
  var H = window.HH; if (!H) return;
  var esc = H.esc;
  var E = null, eHid = null, eAt = 0, loading = null, week = 0, mainEl = null, spinning = false;
  var WD = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
  var WS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  // Symbole zur Auswahl, nach Art sortiert
  var FOODS = [
    ['Gerichte', '🍝 🍕 🍔 🌭 🥪 🌮 🌯 🫔 🥙 🧆 🍟 🥘 🫕 🍲 🍛 🍜 🍣 🍱 🍙 🍘 🥟 🥠 🥡 🍤 🍢 🥗 🥣 🥫'],
    ['Fleisch, Fisch und Ei', '🍗 🍖 🥩 🥓 🐟 🐠 🦐 🦑 🐙 🦪 🦀 🦞 🥚 🍳'],
    ['Beilagen und Brot', '🍚 🥔 🍠 🌽 🍞 🥖 🥐 🫓 🥨 🥯 🧀 🫘 🌰 🥜'],
    ['Gemüse', '🥕 🥦 🥬 🥒 🌶️ 🫑 🍅 🍆 🥑 🍄 🧅 🧄 🫒 🎃'],
    ['Süßes und Obst', '🥞 🧇 🍰 🥧 🧁 🍩 🍪 🍫 🍮 🍨 🍯 🍎 🍌 🍓 🫐 🍒 🍑 🍍 🥭 🥥 🍋'],
    ['Sonstiges', '🍽️ 🥢 🔥 🥡 🫖 ☕ 🥤 🧂']];
  // Vorschlaege: je Kueche oder Art eine Gruppe; je Gericht Name, Symbol, Zutaten "Name|Menge"
  var IDEA_GROUPS = [
    ['Pasta & Pizza', [
      ['Spaghetti Bolognese', '🍝', ['Spaghetti|500 g', 'Hackfleisch|400 g', 'Passierte Tomaten|500 g', 'Zwiebel|1', 'Knoblauch|2 Zehen', 'Parmesan|']],
      ['Pizza', '🍕', ['Pizzateig|1', 'Passierte Tomaten|200 g', 'Mozzarella|2', 'Salami|']],
      ['Lasagne', '🧀', ['Lasagneplatten|1 Packung', 'Hackfleisch|500 g', 'Passierte Tomaten|500 g', 'Milch|500 ml', 'Butter|', 'Mehl|', 'Käse|200 g']],
      ['Carbonara', '🥓', ['Spaghetti|500 g', 'Guanciale oder Speck|150 g', 'Eier|4', 'Pecorino|']],
      ['Pesto-Nudeln', '🌿', ['Nudeln|500 g', 'Pesto|1 Glas', 'Parmesan|', 'Kirschtomaten|250 g']],
      ['Pilzrisotto', '🍄', ['Risottoreis|300 g', 'Champignons|400 g', 'Zwiebel|1', 'Brühe|1 l', 'Parmesan|']]]],
    ['Hausmannskost', [
      ['Schnitzel mit Pommes', '🍖', ['Schnitzel|4', 'Eier|2', 'Mehl|', 'Paniermehl|', 'Pommes|1 Packung', 'Zitrone|1']],
      ['Frikadellen mit Püree', '🥔', ['Hackfleisch|500 g', 'Zwiebel|1', 'Brötchen|1', 'Eier|1', 'Kartoffeln|1 kg', 'Milch|']],
      ['Käsespätzle', '🧀', ['Spätzle|500 g', 'Käse|300 g', 'Zwiebel|2', 'Butter|']],
      ['Kartoffelpuffer', '🍎', ['Kartoffeln|1 kg', 'Eier|2', 'Zwiebel|1', 'Apfelmus|1 Glas']],
      ['Würstchen mit Kartoffelsalat', '🌭', ['Würstchen|8', 'Kartoffeln|1 kg', 'Gewürzgurken|1 Glas', 'Mayonnaise|']],
      ['Gulasch', '🍲', ['Gulaschfleisch|600 g', 'Zwiebel|3', 'Paprika|2', 'Tomatenmark|', 'Nudeln|500 g']],
      ['Grünkohl mit Pinkel', '🥬', ['Grünkohl|1 kg', 'Pinkel|4', 'Kasseler|400 g', 'Kartoffeln|1 kg', 'Zwiebel|2']]]],
    ['Asien', [
      ['Gebratener Reis', '🍚', ['Reis|250 g', 'Eier|3', 'Erbsen|200 g', 'Sojasoße|']],
      ['Ramen', '🍜', ['Ramen-Nudeln|400 g', 'Brühe|1,5 l', 'Eier|4', 'Pak Choi|2', 'Frühlingszwiebeln|1 Bund']],
      ['Sushi', '🍣', ['Sushireis|400 g', 'Nori-Blätter|1 Packung', 'Lachs|200 g', 'Gurke|1', 'Avocado|1', 'Sojasoße|']],
      ['Pad Thai', '🥜', ['Reisnudeln|300 g', 'Tofu oder Garnelen|300 g', 'Eier|2', 'Erdnüsse|50 g', 'Limette|1', 'Sojasprossen|']],
      ['Gyoza', '🥟', ['Gyoza|1 Packung', 'Sojasoße|', 'Frühlingszwiebeln|1 Bund', 'Reis|250 g']],
      ['Bibimbap', '🥢', ['Reis|300 g', 'Rinderhack|300 g', 'Spinat|200 g', 'Möhren|2', 'Eier|4', 'Gochujang|']],
      ['Sommerrollen', '🦐', ['Reispapier|1 Packung', 'Glasnudeln|100 g', 'Garnelen|200 g', 'Möhren|2', 'Gurke|1', 'Minze|']]]],
    ['Indien & Orient', [
      ['Gemüsecurry', '🍛', ['Kokosmilch|1 Dose', 'Currypaste|', 'Süßkartoffel|2', 'Kichererbsen|1 Dose', 'Spinat|200 g', 'Reis|250 g']],
      ['Butter Chicken', '🍗', ['Hähnchen|600 g', 'Joghurt|200 g', 'Passierte Tomaten|400 g', 'Sahne|200 ml', 'Garam Masala|', 'Naan|1 Packung']],
      ['Linsen-Dal', '🫘', ['Rote Linsen|300 g', 'Kokosmilch|1 Dose', 'Zwiebel|1', 'Ingwer|', 'Reis|250 g']],
      ['Falafel', '🧆', ['Falafel|1 Packung', 'Fladenbrot|1', 'Hummus|1 Becher', 'Gurke|1', 'Tomaten|3']],
      ['Döner selbst gemacht', '🥙', ['Fladenbrot|1', 'Hähnchen|500 g', 'Salat|1', 'Tomaten|2', 'Rotkohl|', 'Joghurtsoße|']],
      ['Shakshuka', '🍳', ['Eier|6', 'Gehackte Tomaten|2 Dosen', 'Paprika|2', 'Zwiebel|1', 'Fladenbrot|1']]]],
    ['Mittelmeer', [
      ['Ofengemüse mit Feta', '🥕', ['Kartoffeln|800 g', 'Paprika|2', 'Zucchini|1', 'Feta|200 g']],
      ['Lachs mit Reis', '🐟', ['Lachs|2 Filets', 'Reis|250 g', 'Brokkoli|1']],
      ['Paella', '🥘', ['Paellareis|300 g', 'Garnelen|300 g', 'Hähnchen|300 g', 'Erbsen|150 g', 'Paprika|1', 'Safran|']],
      ['Gyros mit Tzatziki', '🥒', ['Gyros|600 g', 'Joghurt|500 g', 'Gurke|1', 'Knoblauch|2 Zehen', 'Pita|4']],
      ['Ratatouille', '🍆', ['Aubergine|1', 'Zucchini|2', 'Paprika|2', 'Gehackte Tomaten|1 Dose', 'Baguette|1']],
      ['Quiche', '🥧', ['Quicheteig|1', 'Eier|3', 'Sahne|200 ml', 'Speck|150 g', 'Lauch|1']]]],
    ['Amerika', [
      ['Burger', '🍔', ['Burgerbrötchen|4', 'Hackfleisch|500 g', 'Salat|1', 'Tomaten|2', 'Käsescheiben|4']],
      ['Tacos', '🌮', ['Taco-Schalen|1 Packung', 'Hackfleisch|400 g', 'Salat|1', 'Tomaten|2', 'Käse|150 g', 'Salsa|1 Glas']],
      ['Wraps', '🌯', ['Tortilla-Wraps|8', 'Hähnchen|400 g', 'Paprika|1', 'Salat|1', 'Schmand|1 Becher']],
      ['Chili sin Carne', '🌶️', ['Kidneybohnen|1 Dose', 'Mais|1 Dose', 'Gehackte Tomaten|2 Dosen', 'Paprika|2', 'Zwiebel|1', 'Reis|250 g']],
      ['Mac and Cheese', '🧀', ['Makkaroni|400 g', 'Cheddar|300 g', 'Milch|400 ml', 'Butter|', 'Mehl|']],
      ['Ceviche', '🍋', ['Weißfisch (sehr frisch)|400 g', 'Limetten|6', 'Rote Zwiebel|1', 'Koriander|', 'Süßkartoffel|1']]]],
    ['Afrika', [
      ['Couscous mit Gemüse', '🥣', ['Couscous|300 g', 'Kichererbsen|1 Dose', 'Zucchini|1', 'Möhren|2', 'Harissa|']],
      ['Hähnchen-Tajine', '🫖', ['Hähnchenschenkel|4', 'Zwiebel|2', 'Oliven|1 Glas', 'Salzzitrone|1', 'Couscous|250 g']],
      ['Jollof-Reis', '🔥', ['Langkornreis|400 g', 'Gehackte Tomaten|1 Dose', 'Paprika|2', 'Zwiebel|2', 'Hähnchen|500 g', 'Scotch Bonnet oder Chili|1']],
      ['Erdnusseintopf', '🥜', ['Erdnussbutter|150 g', 'Süßkartoffel|2', 'Gehackte Tomaten|1 Dose', 'Spinat|200 g', 'Reis|250 g']]]],
    ['Suppen & Salate', [
      ['Tomatensuppe', '🍅', ['Gehackte Tomaten|2 Dosen', 'Zwiebel|1', 'Sahne|200 ml', 'Baguette|1']],
      ['Kartoffelsuppe', '🥔', ['Kartoffeln|1 kg', 'Möhren|3', 'Lauch|1', 'Würstchen|4']],
      ['Kürbissuppe', '🎃', ['Hokkaido-Kürbis|1', 'Kokosmilch|1 Dose', 'Zwiebel|1', 'Ingwer|', 'Brot|']],
      ['Linseneintopf', '🥫', ['Linsen|300 g', 'Suppengrün|1 Bund', 'Kartoffeln|500 g', 'Würstchen|4', 'Essig|']],
      ['Caesar Salad', '🥗', ['Römersalat|2', 'Hähnchen|400 g', 'Parmesan|', 'Croûtons|', 'Caesar-Dressing|']],
      ['Poke Bowl', '🥑', ['Reis|300 g', 'Lachs|300 g', 'Avocado|1', 'Gurke|1', 'Edamame|150 g', 'Sojasoße|']]]],
    ['Süßes & Frühstück', [
      ['Pfannkuchen', '🥞', ['Mehl|250 g', 'Milch|500 ml', 'Eier|3', 'Apfelmus|1 Glas']],
      ['Waffeln', '🧇', ['Mehl|250 g', 'Butter|125 g', 'Zucker|80 g', 'Eier|3', 'Milch|250 ml', 'Puderzucker|']],
      ['Milchreis', '🍒', ['Milchreis|250 g', 'Milch|1 l', 'Zucker|', 'Kirschen|1 Glas', 'Zimt|']],
      ['Kaiserschmarrn', '🍓', ['Mehl|200 g', 'Eier|4', 'Milch|300 ml', 'Rosinen|', 'Zwetschgenkompott|1 Glas']],
      ['Brunch', '🥐', ['Brötchen|8', 'Croissants|4', 'Eier|6', 'Aufschnitt|', 'Käse|', 'Marmelade|', 'Orangensaft|1 l']]]],
    ['Schnell & Abendbrot', [
      ['Abendbrot', '🍞', ['Brot|1', 'Butter|', 'Aufschnitt|', 'Käse|', 'Gurke|1', 'Tomaten|3']],
      ['Flammkuchen', '🫓', ['Flammkuchenteig|2', 'Schmand|1 Becher', 'Speck|150 g', 'Zwiebel|2']],
      ['Toast Hawaii', '🍍', ['Toast|8 Scheiben', 'Kochschinken|8 Scheiben', 'Ananas|1 Dose', 'Käsescheiben|8']],
      ['Fischstäbchen', '🐠', ['Fischstäbchen|1 Packung', 'Kartoffeln|800 g', 'Spinat|400 g']],
      ['Raclette', '🫕', ['Raclettekäse|800 g', 'Kartoffeln|1 kg', 'Paprika|2', 'Champignons|250 g', 'Mais|1 Dose', 'Aufschnitt|']],
      ['Grillen', '🔥', ['Grillwürste|8', 'Grillfleisch|600 g', 'Baguette|2', 'Salat|1', 'Grillsoße|', 'Grillkohle|']]]]];
  var IDEAS = [];
  IDEA_GROUPS.forEach(function (g, gi) { g[1].forEach(function (x) { IDEAS.push([x[0], x[1], x[2], gi]); }); });
  var ideaGroup = 0, ideasOpen = false, such = '', suchHid = null;

  // ---------------------------------------------------------------- Datum (Tage als 'YYYY-MM-DD', gerechnet zur Mittagszeit in UTC)
  function dt(s) { return new Date(s + 'T12:00:00Z'); }
  function ds(d) { return d.toISOString().slice(0, 10); }
  function add(s, n) { var d = dt(s); d.setUTCDate(d.getUTCDate() + n); return ds(d); }
  function wdi(s) { return (dt(s).getUTCDay() + 6) % 7; }
  function monday(s) { return add(s, -wdi(s)); }
  function short(s) { var d = dt(s); return d.getUTCDate() + '.' + (d.getUTCMonth() + 1) + '.'; }
  function kw(s) { var d = dt(add(s, 3 - wdi(s))), y = new Date(Date.UTC(d.getUTCFullYear(), 0, 4)); return 1 + Math.round(((d - y) / 864e5 - 3 + (y.getUTCDay() + 6) % 7) / 7); }
  // Heute aus der Uhr des Geraets (Berlin); der Server liefert sein Heute mit, beim Tageswechsel zaehlt das neuere
  function localToday() { try { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date()); } catch (e) { return ds(new Date()); } }
  function today() { var l = localToday(); return E && E.today > l ? E.today : l; }

  // ---------------------------------------------------------------- Daten
  function hid() { var S = H.state(); return S && S.household; }
  async function fetchState(force) {
    var h = hid(); if (!h) return;
    if (!force && E && eHid === h && Date.now() - eAt < 30000) return;
    if (loading) return loading;
    loading = Api.rpc('hh_meal_state', { p_household: h }).then(function (r) { E = r; eHid = h; eAt = Date.now(); }).finally(function () { loading = null; });
    return loading;
  }
  function meal(id) { return E && E.meals.filter(function (m) { return m.id === id; })[0]; }
  function dayEntry(s) { return E && E.days.filter(function (d) { return d.day === s; })[0]; }
  function keyOf(n) { return String(n || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
  function shopOf(k) { return E && E.shop.filter(function (x) { return x.key === k; })[0]; }
  async function save(fn, msg) {
    try { await fn(); await fetchState(true); paint(); if (msg) H.toast(msg); }
    catch (e) { H.toast(H.errText(e)); await fetchState(true).catch(function () {}); paint(); throw e; }
  }

  // Mengen zusammenzaehlen: gleiche Einheit wird addiert ("200 g" + "300 g" = "500 g"), sonst aneinandergehaengt
  function sumQty(list) {
    var by = {}, order = [], rest = [];
    list.forEach(function (q) {
      q = String(q || '').trim(); if (!q) return;
      var m = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(q);
      if (!m) { if (rest.indexOf(q) < 0) rest.push(q); return; }
      var u = m[2].trim(), k = u.toLowerCase();
      if (!(k in by)) { by[k] = { n: 0, u: u }; order.push(k); }
      by[k].n += parseFloat(m[1].replace(',', '.'));
    });
    return order.map(function (k) { var n = Math.round(by[k].n * 100) / 100; return String(n).replace('.', ',') + (by[k].u ? ' ' + by[k].u : ''); }).concat(rest).join(' + ');
  }

  // Zeitraum der Einkaufsliste: ab heute bis Sonntag der gezeigten Woche (mindestens diese Woche)
  function shopRange() { var t = today(), end = add(monday(t), 6 + 7 * Math.max(0, week)); return [t, end]; }
  function needs() {
    var r = shopRange(), by = {}, order = [];
    E.days.forEach(function (d) {
      if (d.day < r[0] || d.day > r[1] || !d.meal_id) return;
      var m = meal(d.meal_id); if (!m) return;
      m.ingredients.forEach(function (i) {
        var k = keyOf(i.n); if (!k) return;
        if (!by[k]) { by[k] = { key: k, name: i.n, qty: [], days: [], meals: [], last: d.day }; order.push(k); }
        by[k].qty.push(i.q);
        if (by[k].days.indexOf(d.day) < 0) by[k].days.push(d.day);
        if (by[k].meals.indexOf(m.name) < 0) by[k].meals.push(m.name);
        if (d.day > by[k].last) by[k].last = d.day;
      });
    });
    return order.map(function (k) { var x = by[k]; x.q = sumQty(x.qty); x.s = shopOf(k); return x; })
      .sort(function (a, b) { return a.days[0] < b.days[0] ? -1 : a.days[0] > b.days[0] ? 1 : a.name.localeCompare(b.name, 'de'); });
  }

  // ---------------------------------------------------------------- Suche (Name, Zutaten, Kueche/Art, Notiz)
  // Gross/klein egal; "kaese", "kase" und "K\u00e4se" finden dasselbe, ebenso "Croutons" die Cro\u00fbtons
  function plain(x) { return String(x || '').toLowerCase().replace(/\u00df/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function umschrift(x) { return plain(String(x || '').toLowerCase().replace(/\u00e4/g, 'ae').replace(/\u00f6/g, 'oe').replace(/\u00fc/g, 'ue')); }
  function words() { return such.trim().split(/\s+/).filter(Boolean); }
  function hit(texts) {
    var t = texts.join(' | '), a = plain(t), b = umschrift(t);
    return words().every(function (w) { return a.indexOf(plain(w)) >= 0 || b.indexOf(umschrift(w)) >= 0; });
  }
  function ideaTexts(x) { return [x[0], IDEA_GROUPS[x[3]][0]].concat(x[2].map(function (i) { return i.split('|')[0]; })); }
  function mealHit(m) {
    var idea = IDEAS.filter(function (x) { return keyOf(x[0]) === keyOf(m.name); })[0];
    return hit([m.name, m.note, idea ? IDEA_GROUPS[idea[3]][0] : ''].concat(m.ingredients.map(function (i) { return i.n; })));
  }
  function freshIdeas() {
    var have = E.meals.map(function (m) { return keyOf(m.name); });
    return IDEAS.map(function (x, i) { return [x, i]; }).filter(function (p) { return have.indexOf(keyOf(p[0][0])) < 0; });
  }
  function ideaBtn(p) { return '<button type="button" data-e="idea" data-i="' + p[1] + '"><span class="em" aria-hidden="true">' + p[0][1] + '</span><span>' + esc(p[0][0]) + '</span></button>'; }
  function mealCount() { return words().length ? E.meals.filter(mealHit).length + ' von ' + E.meals.length : String(E.meals.length); }
  // Alles unter dem Suchfeld; wird beim Tippen allein neu gezeichnet, damit das Feld den Fokus behaelt
  function dishesHtml() {
    var add = '<button class="ess-card add" type="button" data-e="new"><span class="em">\uff0b</span><b>Neues Gericht</b><small>Name, Symbol, grobe Zutaten</small></button>';
    if (!words().length) return '<div class="ess-cards">' + E.meals.map(mealCard).join('') + add + '</div>' + ideasHtml();
    var own = E.meals.filter(mealHit), ideas = freshIdeas().filter(function (p) { return hit(ideaTexts(p[0])); });
    if (!own.length && !ideas.length) return '<div class="ess-nix"><p><b>Nichts gefunden f\u00fcr \u201e' + esc(such.trim()) + '\u201c.</b><br>Vielleicht anders geschrieben? Oder leg es als eigenes Gericht an.</p>' +
      '<button class="btn ghost small" type="button" data-e="suchweg">Suche l\u00f6schen</button><button class="btn small" type="button" data-e="new">Neues Gericht</button></div>';
    return (own.length ? '<div class="ess-cards">' + own.map(mealCard).join('') + '</div>' : '<p class="ess-none">Noch nicht bei euren Gerichten.</p>') +
      (ideas.length ? '<div class="ess-ideas"><p class="muted small">Passende Ideen (' + ideas.length + '): antippen \u00fcbernimmt das Gericht mit Zutaten.</p><div class="ess-idealist">' + ideas.map(ideaBtn).join('') + '</div></div>' : '');
  }
  function searchPaint() {
    var box = mainEl.querySelector('[data-treffer]'); if (!box) return;
    box.innerHTML = dishesHtml();
    mainEl.querySelector('[data-zahl]').textContent = mealCount();
    mainEl.querySelector('.ess-such button').hidden = !such;
  }
  function searchClear() {
    such = ''; var i = mainEl.querySelector('#essSuche'); if (!i) return;
    i.value = ''; searchPaint(); i.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- Ansicht
  function render(main) {
    mainEl = main;
    if (!E || eHid !== hid()) main.innerHTML = '<p class="loading">Lädt …</p>';
    else paint();
    fetchState(false).then(function () { if (mainEl === main && document.body.contains(main) && isHere()) paint(); })
      .catch(function (e) { if (isHere() && (!E || eHid !== hid())) main.innerHTML = '<div class="empty" style="margin-top:20px"><span class="em">📡</span><b>Essensplan lädt nicht</b>' + H.errText(e) +
        '<p style="margin:14px 0 0"><button class="btn" type="button" data-e="retry">Noch einmal</button></p></div>'; });
  }
  function isHere() { var b = document.querySelector('#tabs [data-v="essen"]'); return b && b.classList.contains('on'); }

  function paint() {
    if (!mainEl || !E || !isHere() || spinning) return;
    var t = today(), mon = add(monday(t), 7 * week), tm = dayEntry(t), nx = dayEntry(add(t, 1));
    var cur = tm && (tm.meal_id ? meal(tm.meal_id) : null), nxt = nx && nx.meal_id ? meal(nx.meal_id) : null;
    var n = needs(), need = n.filter(function (x) { return !(x.s && x.s.have); });
    var extra = E.shop.filter(function (x) { return x.need && !x.have && !n.some(function (y) { return y.key === x.key; }); });
    var have = E.shop.filter(function (x) { return x.have; });
    var days = []; for (var i = 0; i < 7; i++) days.push(add(mon, i));
    var open = days.filter(function (s) { return s >= t; }), planned = open.filter(function (s) { var d = dayEntry(s); return d && (d.meal_id || d.label); }).length;
    var r = shopRange();
    if (suchHid !== eHid) { such = ''; suchHid = eHid; }
    var si = mainEl.querySelector('#essSuche'), caret = si && si === document.activeElement ? [si.selectionStart, si.selectionEnd] : null;

    mainEl.innerHTML = '<div class="view ess">' +
      // Kopf: heute und morgen
      '<section class="card hello ess-hero"><div><p class="eyebrow">Essen heute · ' + esc(WD[wdi(t)]) + ', ' + short(t) + '</p>' +
        '<h1>' + (cur ? '<span class="em">' + esc(cur.emoji) + '</span> ' + esc(cur.name) : tm && tm.label ? '🍴 ' + esc(tm.label) : 'Noch nichts geplant') + '</h1>' +
        '<p>' + (nxt ? 'Morgen: ' + esc(nxt.emoji + ' ' + nxt.name) : nx && nx.label ? 'Morgen: ' + esc(nx.label) : E.meals.length ? 'Würfel dir die Woche zusammen, einzelne Tage lassen sich festhalten.' : 'Leg zuerst ein paar Gerichte als Karten an, dann wird gewürfelt.') + '</p>' +
        '<div class="stats"><span class="stat"><b>' + E.meals.length + '</b> Gerichte</span><span class="stat"><b>' + (need.length + extra.length) + '</b> zu kaufen</span><span class="stat"><b>' + have.length + '</b> da</span></div></div>' +
        '<button class="btn ess-dice" type="button" data-e="shuffle"' + (E.meals.length ? '' : ' disabled') + '><span class="dice" aria-hidden="true">🎲</span>Woche shuffeln</button></section>' +
      // Woche
      '<section><div class="sec-h"><h2>Woche</h2><div class="ess-nav"><button class="icon-btn" type="button" data-e="wk" data-n="-1" aria-label="Woche davor"' + (week <= -2 ? ' disabled' : '') + '>‹</button>' +
        '<span>' + (week === 0 ? 'Diese Woche' : week === 1 ? 'Nächste Woche' : week === -1 ? 'Letzte Woche' : 'KW ' + kw(mon)) + ' · ' + short(mon) + '–' + short(add(mon, 6)) + '</span>' +
        '<button class="icon-btn" type="button" data-e="wk" data-n="1" aria-label="Woche danach"' + (week >= 5 ? ' disabled' : '') + '>›</button></div></div>' +
        '<div class="ess-week">' + days.map(function (s) { return dayCard(s, t); }).join('') + '</div>' +
        '<div class="ess-weekbar"><span class="muted small">' + (open.length ? planned + ' von ' + open.length + ' Tagen geplant · 📌 bleibt beim Shuffeln stehen' : 'Diese Woche ist vorbei, alles abgehakt.') + '</span>' +
        (open.length ? '<button class="btn ghost small" type="button" data-e="clear">Woche leeren</button>' : '') + '</div></section>' +
      // Einkauf
      '<section><div class="sec-h"><h2>Einkaufsliste</h2><span>' + short(r[0]) + '–' + short(r[1]) + '</span></div>' +
        '<div class="ess-shop">' +
          '<div class="card ess-col"><div class="ess-col-h"><b>🛒 Brauchen</b><span class="tag gold">' + (need.length + extra.length) + '</span>' +
            ((need.length + extra.length) ? '<button class="btn ghost small" type="button" data-e="copy" title="Liste kopieren oder teilen">Teilen</button>' : '') + '</div>' +
            '<form class="ess-add" data-e-add><input class="inp" name="n" maxlength="40" placeholder="Noch etwas dazu, z. B. Kaffee" autocomplete="off" aria-label="Sache für die Einkaufsliste"><button class="btn small" type="submit">+</button></form>' +
            ((need.length + extra.length) ? '<ul class="ess-items">' + need.map(function (x) { return item(x, false); }).join('') + extra.map(function (x) { return item({ key: x.key, name: x.name, q: x.qty, days: [], meals: [], manual: true }, false); }).join('') + '</ul>'
              : '<p class="ess-none">' + (n.length ? 'Alles da. 🎉' : 'Plan die Woche, dann steht hier, was fehlt.') + '</p>') + '</div>' +
          '<div class="card ess-col have"><div class="ess-col-h"><b>🏠 Haben</b><span class="tag">' + have.length + '</span></div>' +
            (have.length ? '<ul class="ess-items">' + have.map(function (x) {
              var nd = n.filter(function (y) { return y.key === x.key; })[0];
              return item({ key: x.key, name: x.name, q: nd ? nd.q : x.qty, days: nd ? nd.days : [], meals: nd ? nd.meals : [], always: x.always, until: x.have_until }, true);
            }).join('') + '</ul>' : '<p class="ess-none">Abgehakt Gekauftes landet hier. Salz, Öl und Co. einmal auf ♾ „immer da“ stellen.</p>') + '</div>' +
        '</div></section>' +
      // Gerichte mit Suche
      '<section><div class="sec-h"><h2>Gerichte</h2><span data-zahl>' + mealCount() + '</span></div>' +
        '<div class="ess-such"><input class="inp" id="essSuche" type="text" inputmode="search" enterkeyhint="search" maxlength="50" autocomplete="off" spellcheck="false" placeholder="Gericht oder Zutat suchen" aria-label="Gerichte durchsuchen" value="' + esc(such) + '">' +
          '<button type="button" data-e="suchweg" aria-label="Suche l\u00f6schen"' + (such ? '' : ' hidden') + '>\u00d7</button></div>' +
        '<div data-treffer>' + dishesHtml() + '</div></section></div>';
    if (caret) { si = mainEl.querySelector('#essSuche'); si.focus({ preventScroll: true }); si.setSelectionRange(caret[0], caret[1]); }
  }

  function dayCard(s, t) {
    var d = dayEntry(s), m = d && d.meal_id ? meal(d.meal_id) : null, past = s < t, isT = s === t;
    var cls = 'ess-day' + (past ? ' past' : '') + (isT ? ' today' : '') + (d && d.locked ? ' locked' : '') + (m || (d && d.label) ? '' : ' empty');
    return '<button class="' + cls + '" type="button" data-e="day" data-day="' + s + '">' +
      '<span class="wd">' + WS[wdi(s)] + ' <small>' + short(s) + '</small>' + (d && d.locked && !past ? '<i class="pin" title="Festgehalten">📌</i>' : '') + '</span>' +
      '<span class="em">' + (m ? esc(m.emoji) : d && d.label ? '🍴' : past ? '·' : '＋') + '</span>' +
      '<span class="nm">' + (m ? esc(m.name) : d && d.label ? esc(d.label) : past ? '–' : 'frei') + '</span>' +
      (past ? '<span class="ok" title="Tag ist vorbei">✓</span>' : isT ? '<span class="now">heute</span>' : '') + '</button>';
  }
  function item(x, isHave) {
    var sub = x.days && x.days.length ? x.days.map(function (s) { return WS[wdi(s)]; }).join(', ') + ' · ' + x.meals.join(', ') : x.manual ? 'von Hand' : x.always ? 'immer da' : '';
    return '<li class="ess-item' + (isHave ? ' on' : '') + '"><button class="ess-tick" type="button" data-e="tick" data-k="' + esc(x.key) + '" aria-pressed="' + isHave + '" aria-label="' + esc(x.name) + (isHave ? ' wieder auf die Liste' : ' abhaken') + '">' + (isHave ? '✓' : '') + '</button>' +
      '<span class="g"><b>' + esc(x.name) + '</b>' + (x.q ? ' <span class="q">' + esc(x.q) + '</span>' : '') + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' +
      (isHave ? '<button class="ess-inf' + (x.always ? ' on' : '') + '" type="button" data-e="always" data-k="' + esc(x.key) + '" aria-pressed="' + !!x.always + '" title="' + (x.always ? 'Immer da (antippen: nur für diesen Plan)' : 'Als „immer da“ merken') + '">♾</button>' : '') + '</li>';
  }
  function mealCard(m) {
    var t = today(), next = E.days.filter(function (d) { return d.meal_id === m.id && d.day >= t; })[0], last = E.days.filter(function (d) { return d.meal_id === m.id && d.day < t; }).pop();
    return '<button class="ess-card" type="button" data-e="meal" data-id="' + esc(m.id) + '"><span class="em">' + esc(m.emoji) + '</span><b>' + esc(m.name) + '</b>' +
      '<small>' + (m.ingredients.length ? esc(m.ingredients.slice(0, 4).map(function (i) { return i.n; }).join(', ')) + (m.ingredients.length > 4 ? ' …' : '') : 'ohne Zutaten') + '</small>' +
      (next ? '<span class="when gold">' + (next.day === t ? 'heute' : WS[wdi(next.day)] + ' ' + short(next.day)) + '</span>' : last ? '<span class="when">zuletzt ' + short(last.day) + '</span>' : '') + '</button>';
  }
  // Vorschlaege: unter 6 Gerichten offen, danach hinter einem Knopf. Immer nur eine Gruppe, damit die Seite kurz bleibt.
  function ideasHtml() {
    var fresh = freshIdeas();
    if (!fresh.length) return '';
    var open = ideasOpen || E.meals.length < 6;
    if (!open) return '<div class="ess-ideas"><button class="btn ghost small" type="button" data-e="ideas" aria-expanded="false">Ideen für neue Gerichte (' + fresh.length + ')</button></div>';
    var groups = IDEA_GROUPS.map(function (g, i) { return i; }).filter(function (i) { return fresh.some(function (p) { return p[0][3] === i; }); });
    if (groups.indexOf(ideaGroup) < 0) ideaGroup = groups[0];
    return '<div class="ess-ideas"><p class="muted small">Ideen: antippen übernimmt das Gericht mit Zutaten (danach frei änderbar).</p>' +
      '<div class="ess-groups" role="group" aria-label="Art oder Küche">' + groups.map(function (i) {
        return '<button class="chip' + (i === ideaGroup ? ' on' : '') + '" type="button" data-e="group" data-i="' + i + '" aria-pressed="' + (i === ideaGroup) + '">' + esc(IDEA_GROUPS[i][0]) + '</button>'; }).join('') + '</div>' +
      '<div class="ess-idealist">' + fresh.filter(function (p) { return p[0][3] === ideaGroup; }).map(ideaBtn).join('') + '</div>' +
      (E.meals.length < 6 ? '' : '<p style="margin:8px 0 0"><button class="btn ghost small" type="button" data-e="ideas" aria-expanded="true">Ideen schließen</button></p>') + '</div>';
  }

  // ---------------------------------------------------------------- Shuffle
  function shuffled(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; } return a; }
  // Gerichte fuer die Tage waehlen: keine Wiederholung in der Woche, Gerichte der letzten 7 Tage erst, wenn die Karten nicht reichen
  function pick(targets, weekDays) {
    var t = today(), keep = weekDays.filter(function (s) { return targets.indexOf(s) < 0; }).map(function (s) { var d = dayEntry(s); return d && d.meal_id; }).filter(Boolean);
    var recent = E.days.filter(function (d) { return d.meal_id && d.day < t && d.day >= add(t, -7); }).map(function (d) { return d.meal_id; });
    var ids = E.meals.map(function (m) { return m.id; });
    var fresh = shuffled(ids.filter(function (id) { return keep.indexOf(id) < 0 && recent.indexOf(id) < 0; }));
    var old = shuffled(ids.filter(function (id) { return keep.indexOf(id) < 0 && recent.indexOf(id) >= 0; }));
    var pool = fresh.concat(old), out = {};
    targets.forEach(function (s) { if (!pool.length) pool = shuffled(ids); out[s] = pool.shift(); });
    return out;
  }
  async function shuffle(only) {
    if (spinning || !E.meals.length) return;
    var t = today(), mon = add(monday(t), 7 * week), weekDays = [];
    for (var i = 0; i < 7; i++) weekDays.push(add(mon, i));
    var targets = only ? [only] : weekDays.filter(function (s) { var d = dayEntry(s); return s >= t && !(d && d.locked); });
    if (!targets.length) return H.toast(weekDays.some(function (s) { return s >= t; }) ? 'Alle Tage sind festgehalten 📌' : 'Diese Woche ist schon vorbei');
    var res = pick(targets, weekDays);
    if (only && E.meals.length > 1) { var d0 = dayEntry(only); var tries = 0; while (d0 && res[only] === d0.meal_id && tries++ < 10) res = pick(targets, weekDays); }
    await spin(targets, res);
    await save(function () {
      return Api.rpc('hh_meal_days_set', { p_household: hid(), p_days: targets.map(function (s) { var d = dayEntry(s); return { day: s, meal: res[s], label: '', locked: !!(d && d.locked) }; }) });
    }, only ? null : '🎲 ' + targets.length + (targets.length === 1 ? ' Tag' : ' Tage') + ' neu verteilt');
  }
  // Kurzes Durchlaufen der Karten wie bei einem Spielautomaten, Tag fuer Tag bleibt eine stehen
  function spin(targets, res) {
    var quiet = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var cards = targets.map(function (s) { return mainEl.querySelector('.ess-day[data-day="' + s + '"]'); }).filter(Boolean);
    if (quiet || !cards.length) return Promise.resolve();
    spinning = true;
    var btn = mainEl.querySelector('.ess-dice'); if (btn) btn.classList.add('rolling');
    return new Promise(function (done) {
      var left = cards.length;
      cards.forEach(function (c, i) {
        c.classList.add('spin'); c.classList.remove('empty');
        var em = c.querySelector('.em'), nm = c.querySelector('.nm');
        var iv = setInterval(function () { var m = E.meals[Math.floor(Math.random() * E.meals.length)]; em.textContent = m.emoji; nm.textContent = m.name; }, 70);
        setTimeout(function () {
          clearInterval(iv); var m = meal(res[c.dataset.day]); if (m) { em.textContent = m.emoji; nm.textContent = m.name; }
          c.classList.remove('spin'); c.classList.add('landed');
          if (--left === 0) setTimeout(function () { spinning = false; if (btn) btn.classList.remove('rolling'); done(); }, 260);
        }, 520 + i * 140);
      });
    });
  }

  // ---------------------------------------------------------------- Fenster: Tag
  function dayDialog(s) {
    var t = today(), d = dayEntry(s) || { meal_id: null, label: '', locked: false }, m = d.meal_id ? meal(d.meal_id) : null;
    var title = WD[wdi(s)] + ', ' + short(s);
    if (s < t) {
      return H.openDlg({ eyebrow: 'Essensplan · vorbei', title: title,
        body: '<div class="ess-past"><span class="em">' + (m ? esc(m.emoji) : '🍴') + '</span><div><b>' + (m ? esc(m.name) : d.label ? esc(d.label) : 'Nichts eingetragen') + '</b>' +
          '<p class="muted" style="margin:4px 0 0">✓ Der Tag ist vorbei und automatisch abgehakt.</p></div></div>' + (m ? ingList(m) : ''),
        foot: (m ? '<button class="btn ghost" type="button" data-open-meal>Gericht ansehen</button>' : '') + '<button class="btn" type="button" data-close>Schließen</button>',
        init: function () { var b = document.querySelector('#dlgFoot [data-open-meal]'); if (b) b.onclick = function () { mealDialog(m); }; } });
    }
    var sel = d.meal_id;
    H.openDlg({ eyebrow: 'Essensplan' + (s === t ? ' · heute' : ''), title: title,
      body: (E.meals.length ? '<div class="field"><span class="lb">Gericht</span><div class="ess-pick" data-pick>' + E.meals.map(function (x) {
          return '<button type="button" data-id="' + esc(x.id) + '" class="' + (x.id === sel ? 'on' : '') + '" aria-pressed="' + (x.id === sel) + '"><span class="em">' + esc(x.emoji) + '</span><span>' + esc(x.name) + '</span></button>'; }).join('') + '</div></div>'
          : '<p class="muted">Noch keine Gerichte angelegt.</p>') +
        '<div class="field"><label for="eL">Oder ohne Gericht</label><input class="inp" id="eL" maxlength="40" placeholder="z. B. Essen gehen, Reste, bei Oma" value="' + esc(d.label) + '">' +
          '<div class="chips" style="margin-top:6px">' + ['Essen gehen', 'Reste', 'Bestellen', 'Jeder für sich'].map(function (x) { return '<button class="chip" type="button" data-lbl>' + x + '</button>'; }).join('') + '</div></div>' +
        '<label class="ess-lock"><input type="checkbox" id="eK"' + (d.locked ? ' checked' : '') + '><span><b>📌 Festhalten</b><small>Bleibt stehen, wenn die Woche neu geshuffelt wird</small></span></label>',
      foot: '<button class="btn ghost left" type="button" data-roll' + (E.meals.length ? '' : ' disabled') + '>🎲 Zufällig</button>' + (d.meal_id || d.label ? '<button class="btn ghost" type="button" data-empty>Leeren</button>' : '') +
        '<button class="btn" type="button" data-submit>Speichern</button>',
      init: function (b) {
        b.addEventListener('click', function (e) {
          var p = e.target.closest('[data-pick] button');
          if (p) { sel = sel === p.dataset.id ? null : p.dataset.id; b.querySelectorAll('[data-pick] button').forEach(function (x) { var on = x.dataset.id === sel; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); }); if (sel) b.querySelector('#eL').value = ''; }
          var l = e.target.closest('[data-lbl]'); if (l) { b.querySelector('#eL').value = l.textContent; sel = null; b.querySelectorAll('[data-pick] button').forEach(function (x) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); }); }
        });
        b.querySelector('#eL').addEventListener('input', function () { if (this.value.trim()) { sel = null; b.querySelectorAll('[data-pick] button.on').forEach(function (x) { x.classList.remove('on'); }); } });
        var f = document.getElementById('dlgFoot');
        f.querySelector('[data-roll]').onclick = function () { H.closeDlg(); shuffle(s); };
        var em = f.querySelector('[data-empty]'); if (em) em.onclick = function () { H.closeDlg(); save(function () { return Api.rpc('hh_meal_days_set', { p_household: hid(), p_days: [{ day: s, meal: null, label: '', locked: false }] }); }, 'Tag geleert'); };
      },
      submit: async function (b) {
        var lb = b.querySelector('#eL').value.trim(), lk = b.querySelector('#eK').checked;
        await Api.rpc('hh_meal_days_set', { p_household: hid(), p_days: [{ day: s, meal: sel, label: sel ? '' : lb, locked: lk }] });
        H.closeDlg(); await fetchState(true); paint(); H.toast('Gespeichert');
      } });
  }
  function ingList(m) {
    return m.ingredients.length ? '<div class="sec-h" style="margin-top:16px"><h2>Zutaten</h2><span>' + m.ingredients.length + '</span></div><ul class="ess-ing">' +
      m.ingredients.map(function (i) { return '<li><span>' + esc(i.n) + '</span><span class="q">' + esc(i.q) + '</span></li>'; }).join('') + '</ul>' : '';
  }

  // ---------------------------------------------------------------- Fenster: Gericht
  function ingRow(i) {
    return '<div class="ess-ingrow" data-ing><input class="inp" data-n maxlength="40" placeholder="Zutat" value="' + esc(i.n) + '" aria-label="Zutat">' +
      '<input class="inp q" data-q maxlength="20" placeholder="Menge" value="' + esc(i.q) + '" aria-label="Menge"><button class="icon-btn" type="button" data-rm aria-label="Zutat entfernen">×</button></div>';
  }
  // Symbolauswahl in Gruppen; jedes Symbol nur einmal, ein fremdes (aelteres) Symbol bleibt waehlbar
  function symbolsHtml(sel) {
    var seen = {}, groups = FOODS.map(function (g) { return [g[0], g[1].split(' ').filter(function (e) { if (seen[e]) return false; seen[e] = 1; return true; })]; });
    if (sel && !seen[sel]) groups.unshift(['Gewählt', [sel]]);
    return groups.map(function (g) {
      return '<p>' + esc(g[0]) + '</p><div class="emojis">' + g[1].map(function (e) {
        return '<button type="button" class="' + (e === sel ? 'on' : '') + '" aria-pressed="' + (e === sel) + '">' + esc(e) + '</button>'; }).join('') + '</div>'; }).join('');
  }
  function mealDialog(m, pre) {
    var isNew = !m; m = m || pre || { name: '', emoji: '🍝', ingredients: [], note: '' };
    var rows = m.ingredients.length ? m.ingredients : [{ n: '', q: '' }, { n: '', q: '' }, { n: '', q: '' }];
    var t = today(), next = !isNew && E.days.filter(function (d) { return d.meal_id === m.id && d.day >= t; }).map(function (d) { return WS[wdi(d.day)] + ' ' + short(d.day); });
    H.openDlg({ eyebrow: 'Gericht' + (next && next.length ? ' · geplant ' + next.join(', ') : ''), title: m.name || 'Neues Gericht',
      body: '<div class="field"><label for="mN">Name</label><input class="inp" id="mN" maxlength="50" required value="' + esc(m.name) + '" placeholder="z. B. Spaghetti Bolognese"' + (isNew ? ' autofocus' : '') + '></div>' +
        '<div class="field"><span class="lb">Symbol</span><div class="ess-symbols" data-emoji>' + symbolsHtml(m.emoji) + '</div></div>' +
        '<div class="field"><span class="lb">Zutaten (grob reicht)</span><div class="ess-ings" data-ings>' + rows.map(ingRow).join('') + '</div>' +
          '<p style="margin:6px 0 0"><button class="btn ghost small" type="button" data-addrow>+ Zutat</button></p></div>' +
        '<div class="field"><label for="mT">Notiz (optional)</label><textarea class="inp" id="mT" maxlength="300" placeholder="z. B. Rezept-Link, für 4 Personen, dauert 30 Minuten">' + esc(m.note) + '</textarea></div>',
      foot: (isNew ? '' : '<button class="btn danger left" type="button" data-del>Löschen</button>') + '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>' + (isNew ? 'Anlegen' : 'Speichern') + '</button>',
      init: function (b) {
        b.addEventListener('click', function (e) {
          var em = e.target.closest('[data-emoji] button'); if (em) b.querySelectorAll('[data-emoji] button').forEach(function (x) { x.classList.toggle('on', x === em); x.setAttribute('aria-pressed', x === em); });
          var rm = e.target.closest('[data-rm]'); if (rm) { var r = rm.closest('[data-ing]'); if (b.querySelectorAll('[data-ing]').length > 1) r.remove(); else r.querySelectorAll('input').forEach(function (x) { x.value = ''; }); }
          if (e.target.closest('[data-addrow]')) { b.querySelector('[data-ings]').insertAdjacentHTML('beforeend', ingRow({ n: '', q: '' })); var l = b.querySelectorAll('[data-ing] [data-n]'); l[l.length - 1].focus(); }
        });
        // Enter in der letzten Zutat legt eine neue Zeile an statt zu speichern
        b.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter' || !e.target.closest('[data-ing]')) return;
          e.preventDefault(); var all = b.querySelectorAll('[data-ing]'), row = e.target.closest('[data-ing]');
          if (row === all[all.length - 1]) b.querySelector('[data-addrow]').click(); else row.nextElementSibling.querySelector('[data-n]').focus();
        });
        // gewaehltes Symbol in den sichtbaren Teil holen
        var box = b.querySelector('[data-emoji]'), cur = box.querySelector('.on');
        if (cur) requestAnimationFrame(function () { box.scrollTop += cur.getBoundingClientRect().top - box.getBoundingClientRect().top - 40; });
        b.querySelector('#mN').addEventListener('input', function () { document.getElementById('dlgTitle').textContent = this.value || 'Neues Gericht'; });
        var del = document.querySelector('#dlgFoot [data-del]');
        if (del) del.onclick = function () { H.confirmDlg(m.name + ' löschen?', 'Die Karte verschwindet; Tage, an denen sie ab heute geplant ist, werden frei.', 'Löschen', function () {
          return save(function () { return Api.rpc('hh_meal_delete', { p_id: m.id }); }, 'Gericht gelöscht'); }); };
      },
      submit: async function (b) {
        var name = b.querySelector('#mN').value.trim(); if (!name) throw H.userErr('Bitte einen Namen eintragen.');
        var ing = Array.prototype.map.call(b.querySelectorAll('[data-ing]'), function (r) { return { n: r.querySelector('[data-n]').value.trim(), q: r.querySelector('[data-q]').value.trim() }; })
          .filter(function (i) { return i.n; });
        var emo = (b.querySelector('[data-emoji] .on') || {}).textContent || '🍽️';
        await Api.rpc('hh_meal_save', { p_household: hid(), p_id: isNew ? null : m.id, p: { name: name, emoji: emo, ingredients: ing, note: b.querySelector('#mT').value.trim() } });
        H.closeDlg(); await fetchState(true); paint(); H.toast(isNew ? emo + ' ' + name + ' angelegt' : 'Gespeichert');
      } });
  }

  // ---------------------------------------------------------------- Einkauf
  async function tick(k) {
    var n = needs(), nd = n.filter(function (x) { return x.key === k; })[0], s = shopOf(k), t = today();
    var name = nd ? nd.name : s ? s.name : k, p;
    if (s && s.have) p = { name: name, qty: s.qty || '', need: !nd, have: false };                 // zurueck auf die Liste
    else p = { name: name, qty: s ? s.qty : '', need: false, have: true, until: nd ? nd.last : t };  // gekauft: gilt bis zum letzten Tag, an dem es gebraucht wird
    // sofort zeigen, Server danach
    var old = JSON.stringify(E.shop);
    E.shop = E.shop.filter(function (x) { return x.key !== k; });
    if (p.need || p.have) E.shop.push({ key: k, name: name, qty: p.qty, need: p.need, have: p.have, always: false, have_until: p.until || null });
    paint();
    try { await Api.rpc('hh_shop_set', { p_household: hid(), p: p }); fetchState(true).then(paint).catch(function () {}); }
    catch (e) { E.shop = JSON.parse(old); paint(); H.toast(H.errText(e)); }
  }
  async function always(k) {
    var s = shopOf(k); if (!s) return;
    var nd = needs().filter(function (x) { return x.key === k; })[0];
    var p = s.always ? { name: s.name, qty: s.qty, need: false, have: true, until: nd ? nd.last : today() } : { name: s.name, qty: s.qty, need: false, have: true, until: null };
    await save(function () { return Api.rpc('hh_shop_set', { p_household: hid(), p: p }); }, s.always ? 'Gilt nur noch für diesen Plan' : '♾ ' + s.name + ' ist ab jetzt immer da');
  }
  function listText() {
    var n = needs().filter(function (x) { return !(x.s && x.s.have); });
    var extra = E.shop.filter(function (x) { return x.need && !x.have && !n.some(function (y) { return y.key === x.key; }); });
    return 'Einkaufsliste\n' + n.map(function (x) { return '- ' + x.name + (x.q ? ' (' + x.q + ')' : ''); }).concat(extra.map(function (x) { return '- ' + x.name; })).join('\n');
  }

  // ---------------------------------------------------------------- Klicks
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-e]'); if (!b || !mainEl || !mainEl.contains(b) || !E) return;
    var a = b.dataset.e;
    if (a === 'retry') return render(mainEl);
    if (a === 'wk') { week = Math.max(-2, Math.min(5, week + +b.dataset.n)); return paint(); }
    if (a === 'shuffle') return shuffle().catch(function () {});
    if (a === 'day') return spinning ? null : dayDialog(b.dataset.day);
    if (a === 'suchweg') return searchClear();
    if (a === 'new') return mealDialog(null);
    if (a === 'meal') return mealDialog(meal(b.dataset.id));
    if (a === 'ideas') { ideasOpen = b.getAttribute('aria-expanded') !== 'true'; return paint(); }
    if (a === 'group') { ideaGroup = +b.dataset.i; paint(); var g = mainEl.querySelector('.ess-groups .on'); return g && g.focus({ preventScroll: true }); }
    if (a === 'idea') { var x = IDEAS[+b.dataset.i]; return mealDialog(null, { name: x[0], emoji: x[1], note: '', ingredients: x[2].map(function (s) { var p = s.split('|'); return { n: p[0], q: p[1] }; }) }); }
    if (a === 'tick') return tick(b.dataset.k);
    if (a === 'always') return always(b.dataset.k).catch(function () {});
    if (a === 'copy') {
      var txt = listText();
      if (navigator.share && /Android|iPhone|iPad/i.test(navigator.userAgent)) return navigator.share({ title: 'Einkaufsliste', text: txt }).catch(function () {});
      if (navigator.clipboard) return navigator.clipboard.writeText(txt).then(function () { H.toast('Liste kopiert'); }, function () { H.toast('Kopieren ging nicht'); });
    }
    if (a === 'clear') {
      var t = today(), mon = add(monday(t), 7 * week), ds7 = [];
      for (var i = 0; i < 7; i++) { var s = add(mon, i), d = dayEntry(s); if (s >= t && d && !d.locked) ds7.push(s); }
      if (!ds7.length) return H.toast('Nichts zu leeren (📌 festgehaltene Tage bleiben)');
      return H.confirmDlg('Woche leeren?', ds7.length + (ds7.length === 1 ? ' Tag wird' : ' Tage werden') + ' frei. Festgehaltene 📌 Tage bleiben.', 'Leeren', function () {
        return save(function () { return Api.rpc('hh_meal_days_set', { p_household: hid(), p_days: ds7.map(function (s) { return { day: s, meal: null, label: '', locked: false }; }) }); }, 'Woche geleert'); });
    }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'essSuche' || !E || !mainEl) return;
    such = e.target.value; searchPaint();
  });
  document.addEventListener('keydown', function (e) {
    if (e.target.id !== 'essSuche') return;
    if (e.key === 'Escape' && such) { e.preventDefault(); searchClear(); }
    else if (e.key === 'Enter') e.target.blur(); // Handy: Tastatur schliessen, Treffer ansehen
  });
  document.addEventListener('submit', function (e) {
    var f = e.target.closest('[data-e-add]'); if (!f || !E) return;
    e.preventDefault();
    var v = f.n.value.trim(); if (!v) return;
    f.n.value = '';
    save(function () { return Api.rpc('hh_shop_set', { p_household: hid(), p: { name: v.slice(0, 40), qty: '', need: true, have: false } }); }, v + ' steht auf der Liste')
      .then(function () { var i = mainEl.querySelector('[data-e-add] input'); if (i) i.focus(); }).catch(function () {});
  });
  // Um 0 Uhr springt der Tag: Ansicht neu zeichnen, damit gestern abgehakt ist
  var lastDay = localToday();
  setInterval(function () { var l = localToday(); if (l !== lastDay) { lastDay = l; if (E) { E.today = l; fetchState(true).then(paint).catch(paint); } } }, 30000);

  window.HHEssen = { render: render };
})();
