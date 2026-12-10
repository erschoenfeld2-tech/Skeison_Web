// Fortnite-Katalog fuer die Gaming-Profile: Outfits, Spitzhacken, Ruecken-Accessoires, Haengegleiter, Emotes und Lackierungen
// von fortnite-api.com (/v2/cosmetics/br?language=de, ohne Schluessel). Die Antwort ist gross (rund 18 MB); behalten wird nur,
// was die Auswahl braucht (ID, Name, Seltenheit, Set, Datum, Bild nur wenn es vom ueblichen Muster abweicht). Der verkleinerte
// Katalog wird eine Woche im Browser gespeichert (localStorage gp-fncat-v2). Bilder kommen per URL von fortnite-api.com.
// Fortnite-API ist inoffiziell und nicht mit Epic Games verbunden; Namen und Bilder gehoeren Epic Games.
(function () {
  'use strict';
  var URL_ = 'https://fortnite-api.com/v2/cosmetics/br?language=de', KEY = 'gp-fncat-v2', AGE = 7 * 864e5;
  var IMG = 'https://fortnite-api.com/images/cosmetics/br/';
  // Kategorien in der Reihenfolge der Auswahl: [Art in der Datenbank, Name, Einzahl]
  var KINDS = [['outfit', 'Outfits', 'Outfit'], ['pickaxe', 'Spitzhacken', 'Spitzhacke'], ['backpack', 'Rücken-Accessoires', 'Rücken-Accessoire'],
    ['glider', 'Hängegleiter', 'Hängegleiter'], ['emote', 'Emotes', 'Emote'], ['wrap', 'Lackierungen', 'Lackierung']];
  // Seltenheiten und Reihen mit Farbe (wie im Spiel) und Rang fuer die Sortierung
  var RARITY = {
    common: ['Gewöhnlich', '#b1b1b1', 0], uncommon: ['Ungewöhnlich', '#60aa3a', 1], rare: ['Selten', '#49acf2', 2], epic: ['Episch', '#b15be2', 3],
    legendary: ['Legendär', '#d37841', 4], mythic: ['Mythisch', '#e9c94c', 5], icon: ['Ikonen-Reihe', '#3ad8e0', 6], marvel: ['Marvel-Reihe', '#e2453d', 6],
    dc: ['DC-Reihe', '#5b7fd6', 6], starwars: ['Star Wars-Reihe', '#e7e7e7', 6], gaminglegends: ['Gaming-Legenden-Reihe', '#7b6be0', 6],
    dark: ['Dunkle Reihe', '#b23ad6', 6], shadow: ['Schattenreihe', '#7a7a7a', 6], slurp: ['Schlürfreihe', '#25e0d6', 6], frozen: ['Eisreihe', '#9fd8f5', 6], lava: ['Lavareihe', '#e87a2f', 6]
  };
  var norm = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); };
  var https = function (u) { return /^https:\/\//.test(u || '') ? u : ''; };
  var kinds = {}; KINDS.forEach(function (k) { kinds[k[0]] = k; });

  function build(list) {
    var items = [];
    (list || []).forEach(function (x) {
      var t = x && x.type && x.type.value; if (!kinds[t] || !x.id || !x.name || !/^[A-Za-z0-9_.-]{2,80}$/.test(x.id)) return;
      var im = x.images || {}, src = https(im.smallIcon) || https(im.icon), std = IMG + x.id.toLowerCase() + '/smallicon.png';
      var it = { id: x.id, k: t, n: String(x.name).trim(), r: (x.rarity && x.rarity.value) || 'common' };
      if (src !== std) it.i = src || '';
      if (x.set && x.set.value && !/^Set_\d+$/.test(x.set.value)) it.s = String(x.set.value);   // Platzhalter "Set_10" weglassen
      if (x.added) it.a = String(x.added).slice(0, 10);
      items.push(it);
    });
    return { at: Date.now(), items: items };
  }
  function index(c) {
    c.byId = {}; c.byKind = {}; KINDS.forEach(function (k) { c.byKind[k[0]] = []; });
    c.items.forEach(function (x) {
      if (!('i' in x)) x.i = IMG + x.id.toLowerCase() + '/smallicon.png';
      var r = RARITY[x.r] || [x.r, '#9aa0a6', 1]; x.rn = r[0]; x.c = r[1]; x.rk = r[2];
      x.q = norm(x.n + ' ' + (x.s || '') + ' ' + x.rn);
      c.byId[x.id] = x; c.byKind[x.k].push(x);
    });
    // neueste zuerst (wie im Spind), gleiches Datum nach Name
    KINDS.forEach(function (k) { c.byKind[k[0]].sort(function (a, b) { return String(b.a || '').localeCompare(String(a.a || '')) || a.n.localeCompare(b.n, 'de'); }); });
    // Seltenheiten, die im Katalog vorkommen (fuer den Filter)
    var seen = {}; c.items.forEach(function (x) { seen[x.r] = 1; });
    c.rarities = Object.keys(seen).sort(function (a, b) { return ((RARITY[a] || [0, 0, 1])[2] - (RARITY[b] || [0, 0, 1])[2]) || a.localeCompare(b); })
      .map(function (k) { return { key: k, name: (RARITY[k] || [k])[0], color: (RARITY[k] || [0, '#9aa0a6'])[1] }; });
    return c;
  }
  var pending = null;
  function load() {
    if (pending) return pending;
    try { var c = JSON.parse(localStorage.getItem(KEY)); if (c && c.items && Date.now() - c.at < AGE) return (pending = Promise.resolve(index(c))); } catch (e) { /* neu laden */ }
    pending = fetch(URL_).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) {
        var c = build(j && j.data);
        if (!c.items.length) throw new Error('empty');
        try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) { /* zu gross oder gesperrt: nur fuer diese Sitzung */ }
        return index(c);
      })
      .catch(function (e) { pending = null; throw e; });
    return pending;
  }
  // Auswahl (gp_fn_items [{ kind, item }]) -> fuer die Buehne: { groups: [{ kind, name, items: [...] }], count }
  function resolve(c, rows) {
    var by = {}; KINDS.forEach(function (k) { by[k[0]] = []; });
    (rows || []).forEach(function (r) { var x = c.byId[r.item]; if (x && by[x.k]) by[x.k].push(x); });
    var groups = KINDS.map(function (k) {
      var l = by[k[0]].slice().sort(function (a, b) { return b.rk - a.rk || a.n.localeCompare(b.n, 'de'); });
      return { kind: k[0], name: k[1], one: k[2], items: l.map(function (x) { return { id: x.id, name: x.n, rarity: x.rn, color: x.c, rank: x.rk, set: x.s || '', image: x.i }; }) };
    }).filter(function (g) { return g.items.length; });
    return { groups: groups, count: groups.reduce(function (n, g) { return n + g.items.length; }, 0) };
  }
  window.FnCat = { load: load, resolve: resolve, norm: norm, KINDS: KINDS, RARITY: RARITY };
})();
