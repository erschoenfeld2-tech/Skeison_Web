// Fortnite-Katalog fuer die Gaming-Profile: Outfits, Spitzhacken, Ruecken-Accessoires, Haengegleiter, Emotes und Lackierungen
// von fortnite-api.com (/v2/cosmetics/br?language=de, ohne Schluessel). Die Antwort ist gross (rund 18 MB); behalten wird nur,
// was die Auswahl braucht (ID, Name, Seltenheit, Set, Datum, Bild nur wenn es vom ueblichen Muster abweicht). Der verkleinerte
// Katalog wird eine Woche im Browser gespeichert (localStorage gp-fncat-v3). Bilder kommen per URL von fortnite-api.com.
// Herkunft (o) aus den gameplayTags (responseFlags=2): s Shop, b Battle Pass, f gratis (Event, Quest, Aktion ...), p Paket/Crew.
// Preise liefert die Schnittstelle nur fuer den heutigen Shop; der Wert ist deshalb eine grobe Schaetzung je Art und Seltenheit.
// Fortnite-API ist inoffiziell und nicht mit Epic Games verbunden; Namen und Bilder gehoeren Epic Games.
(function () {
  'use strict';
  var URL_ = 'https://fortnite-api.com/v2/cosmetics/br?language=de&responseFlags=2', KEY = 'gp-fncat-v3', AGE = 7 * 864e5;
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
  // Geschaetzte Shop-Preise in V-Bucks je Art: [gewoehnlich, ungewoehnlich, selten, episch, legendaer]; Reihen (Marvel, DC,
  // Star Wars, Gaming-Legenden, Mythisch) wie legendaer, uebrige Reihen (Ikonen, Dunkel, Schatten, Schluerf, Eis, Lava) wie episch
  var VB = { outfit: [500, 800, 1200, 1500, 2000], pickaxe: [300, 500, 800, 1200, 1500], backpack: [100, 200, 300, 500, 800],
    glider: [300, 500, 800, 1200, 1500], emote: [100, 200, 500, 800, 800], wrap: [200, 300, 500, 700, 1000] };
  var STUFE = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, mythic: 4, marvel: 4, dc: 4, starwars: 4, gaminglegends: 4 };
  // Euro: V-Bucks-Pakete seit 19.03.2026 (800 = 8,99 €, 2.400 = 22,99 €, 4.500 = 36,99 €, 12.500 = 89,99 €); gerechnet mit dem
  // 4.500er-Paket, rund 0,82 € je 100 V-Bucks
  var EUR_JE_100_VB = 36.99 / 45;
  function srcOf(tags) {
    var t = (tags || []).filter(function (x) { return /^Cosmetics\.Source\./.test(x); }).join(' ');
    if (!t) return '';
    if (/BattlePass|SparksPass|MusicPass|LegoPass|OGPass|FestivalPass/i.test(t)) return 'b';
    if (/ItemShop|SeasonShop/i.test(t)) return 's';
    if (/RMT|CrewPack|StarterPack|VMT|Bundle/i.test(t)) return 'p';
    return 'f';
  }
  function vbOf(x) { var p = VB[x.k]; if (!p) return 0; var st = STUFE[x.r]; return p[st == null ? (RARITY[x.r] ? 3 : 1) : st]; }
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
      var o = srcOf(x.gameplayTags); if (o && o !== 's') it.o = o;   // Shop und unbekannt zaehlen als Shop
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
      return { kind: k[0], name: k[1], one: k[2], items: l.map(function (x) { return { id: x.id, name: x.n, rarity: x.rn, color: x.c, rank: x.rk, set: x.s || '', image: x.i, src: x.o || 's', vb: x.o ? 0 : vbOf(x) }; }) };
    }).filter(function (g) { return g.items.length; });
    // Wert (grobe Schaetzung): nur Shop-Gegenstaende; Battle Pass, Gratis und Pakete/Crew getrennt gezaehlt
    var vb = 0, shop = 0, pass = 0, free = 0, packs = 0, rows2 = {};
    KINDS.forEach(function (k) { by[k[0]].forEach(function (x) {
      if (x.o === 'b') { pass++; return; } if (x.o === 'f') { free++; return; } if (x.o === 'p') { packs++; return; }
      var v = vbOf(x); vb += v; shop++;
      var r = rows2[k[0]] = rows2[k[0]] || { kind: k[0], name: k[1], one: k[2], count: 0, vb: 0 }; r.count++; r.vb += v;
    }); });
    var value = { vb: vb, eur: Math.round(vb * EUR_JE_100_VB / 100), shop: shop, pass: pass, free: free, packs: packs, eurPer100Vb: Math.round(EUR_JE_100_VB * 100) / 100,
      rows: KINDS.map(function (k) { return rows2[k[0]]; }).filter(Boolean) };
    return { groups: groups, count: groups.reduce(function (n, g) { return n + g.items.length; }, 0), value: value };
  }
  window.FnCat = { vbOf: vbOf, EUR_JE_100_VB: EUR_JE_100_VB, load: load, resolve: resolve, norm: norm, KINDS: KINDS, RARITY: RARITY };
})();
