// Skeison Games, Reiter "Sammlung": Vitrinen je Kartenart, Lieblingskarten, Album nach Sets, 3D-Karte, Richtpreise,
// Energie-Zaehler, Scan (scan.js) und Melden. Keine Spiellogik. Daten: supabase/spiele_sammlung.sql (RPC sc_collection).
// games.js reicht seine Helfer als window.SG herein und ruft Sammlung.render() / Sammlung.click(e).
//
// Regeln aus dem Konzept:
// - Abzeichen "Gescannt" nur bei Live-Kamera + erkanntem Code mit Datenbanktreffer + Bildvergleich ab SCScan.SCAN_MIN.
//   Von Hand gesuchte oder eingetragene Karten bekommen es nie. Der Text verspricht keine Echtheit.
// - Rueckseite der 3D-Karte ist ein eigenes Skeison-Motiv, nie die Original-Rueckseite. Rueckseiten sind keine Karten.
// - Energiekarten (Pokemon) nur als Zaehler mit eigenen Symbolen, getrennt nach normal / Holo-Reverse / Spezial.
// - Keine Logos der Marken, Namen nur als Text. Scryfall-Bilder unveraendert (kein Glanz darueber), mit Illustrator.
// - Eigene Fotos liegen privat (Bucket sc-photos) und werden nur ueber signierte Links geladen.
(function () {
  'use strict';
  var SG = null;
  var CATS = [
    { k: 'pokemon', n: 'Pokémon', src: 'TCGdex', scan: true },
    { k: 'magic', n: 'Magic', src: 'Scryfall', scan: true },
    { k: 'yugioh', n: 'Yu-Gi-Oh!', src: 'YGOPRODeck', scan: true },
    { k: 'other', n: 'Uno & Sonstige', src: null, scan: false }
  ];
  var VIS = { me: 'Nur ich', friends: 'Freunde', circle: 'Freunde und Bekannte' };
  var VARIANTS = { pokemon: ['normal', 'holo', 'reverse', 'first'], magic: ['normal', 'foil'], yugioh: ['normal', 'first'], other: ['normal'] };
  var VNAME = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse Holo', first: '1. Auflage', foil: 'Foil' };
  // Kartensprachen (sc_cards.lang, zwei Buchstaben); TCGdex kennt Name und Bild in diesen Sprachen
  var LANGS = { de: 'Deutsch', en: 'Englisch', fr: 'Französisch', it: 'Italienisch', es: 'Spanisch', pt: 'Portugiesisch', nl: 'Niederländisch', pl: 'Polnisch', ja: 'Japanisch', ko: 'Koreanisch', zh: 'Chinesisch' };
  var COND = { mint: 'Mint', nm: 'Near Mint', ex: 'Excellent', gd: 'Good', lp: 'Light Played', pl: 'Played', po: 'Poor' };
  var ETYPES = [
    ['grass', 'Pflanze', '#5fbf4a', '<path d="M5 19c0-8 6-14 14-14 0 8-6 14-14 14zM5 19l7-7"/>'],
    ['fire', 'Feuer', '#ff6a3d', '<path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-3 2-4 2.5-6.5 1.6 1 2.5 2.4 2.5 4.5 1.2-2 .6-5 0-8z"/>'],
    ['water', 'Wasser', '#3aa0ff', '<path d="M12 3.5s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>'],
    ['lightning', 'Elektro', '#f5c518', '<path d="M13.5 2.5 5.5 13.5h6l-1.5 8 8.5-11.5h-6z"/>'],
    ['psychic', 'Psycho', '#c46bff', '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r=".6"/>'],
    ['fighting', 'Kampf', '#d08a4a', '<path d="M12 3.5 20.5 12 12 20.5 3.5 12z"/><path d="M8 12h8M12 8v8"/>'],
    ['darkness', 'Finsternis', '#7b78a6', '<path d="M15.5 3.8a8.5 8.5 0 1 0 4.7 13.4A7 7 0 0 1 15.5 3.8z"/>'],
    ['metal', 'Metall', '#a9b3bd', '<path d="M12 3 19.8 7.5v9L12 21l-7.8-4.5v-9z"/><circle cx="12" cy="12" r="3"/>'],
    ['fairy', 'Fee', '#ff8fc8', '<path d="M12 2.5c.9 5 3.1 7.6 8 9.5-4.9 1.9-7.1 4.5-8 9.5-.9-5-3.1-7.6-8-9.5 4.9-1.9 7.1-4.5 8-9.5z"/>'],
    ['other', 'Sonstige', '#ecebe6', '<circle cx="12" cy="12" r="7.5"/><path d="M12 8v4.5M12 15.5v.5"/>']
  ];
  var ERAR = [['normal', 'Normal'], ['reverse', 'Holo-Reverse'], ['special', 'Spezial']];
  var FAN = 'Skeison Games ist ein inoffizielles Fan-Projekt und steht in keiner Verbindung zu Nintendo, The Pokémon Company, Konami, ' +
    'Wizards of the Coast oder Mattel. Alle Marken und Kartenbilder gehören ihren Inhabern.';
  // Pflichttext der Wizards of the Coast Fan Content Policy (im Original)
  var WOTC = 'Skeison Games is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. ' +
    'Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.';

  var st = { owner: null, cat: 'pokemon', data: {}, err: {}, loading: {}, photos: {}, people: null, pricing: false, tried: {} };
  var esc = function (s) { return SG.esc(s); };

  // ---------------------------------------------------------------- Hilfen
  function eur(v) { return v == null || isNaN(v) ? '–' : (+v).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }); }
  function catOf(k) { return CATS.filter(function (c) { return c.k === k; })[0]; }
  function okey(o) { return o || 'me'; }
  function cur() { return st.data[okey(st.owner)] || null; }
  // Eigener Preis (nur diese Sammlung) vor dem gemeinsamen Richtwert
  function cardPrice(c) { return c.manual_price != null ? +c.manual_price : c.source === 'manual' || c.price == null ? null : +c.price; }
  function stand(d) { return new Date(d + 'T12:00:00').toLocaleDateString('de-DE'); }
  function uuid() { return SG.uuid(); }
  // Bildadresse: Referenzbild der Quelle (TCGdex-Basis + Groesse, Scryfall direkt, Yu-Gi-Oh! aus sc-ref) oder eigenes Foto
  function refUrl(c, big) {
    var u = c.image_url; if (!u) return null;
    if (u.indexOf('sc-ref:') === 0) return Api.publicUrl('sc-ref', u.slice(7));
    if (u.indexOf('https://assets.tcgdex.net/') === 0) return u + (big ? '/high.webp' : '/low.webp');
    if (u.indexOf('https://cards.scryfall.io/') === 0) return big ? u : u.replace('/normal/', '/small/');
    return null;
  }
  function photoUrl(c) { return c.photo_path ? st.photos[c.photo_path] || null : null; }
  function imgOf(c, big) { return refUrl(c, big) || photoUrl(c); }
  function energySvg(t, size) {
    var e = ETYPES.filter(function (x) { return x[0] === t; })[0] || ETYPES[ETYPES.length - 1];
    return '<svg class="sc-esym" viewBox="0 0 24 24" width="' + (size || 30) + '" height="' + (size || 30) + '" style="--ec:' + e[2] + '" aria-hidden="true">' +
      '<rect x="1" y="1" width="22" height="22" rx="7"/><g>' + e[3] + '</g></svg>';
  }

  // ---------------------------------------------------------------- Laden
  async function load(owner) {
    var k = okey(owner);
    if (st.loading[k]) return st.loading[k];
    st.loading[k] = (async function () {
      try {
        var d = await Api.rpc('sc_collection', { p_owner: owner || null });
        st.data[k] = d; st.err[k] = null; SG.setLocal('sc-' + k, d);
        await signPhotos(d);
        if (!owner) refreshPrices();
      } catch (e) {
        if (!st.data[k]) { var c = SG.getLocal('sc-' + k, null); if (c) st.data[k] = c; }
        st.err[k] = e;
      } finally { st.loading[k] = null; st.tried[k] = true; }
      if (SG.view() === 'sammlung' && !SG.dlgOpen()) SG.render();
    })();
    return st.loading[k];
  }
  async function signPhotos(d) {
    // signierte Links gelten 1 Stunde: nach 50 Minuten neu holen, sonst fehlen bei lange offener Seite die Fotos
    var now = Date.now(), at = st.photoAt = st.photoAt || {};
    // Kartenfotos sind privat: nur die eigenen signieren (fremde Sammlungen liefern ohnehin kein photo_path, Server-Regel: nur der Besitzer liest)
    var ich = SG.me(), mine = ich ? String(ich.id || ich) + '/' : null;
    var paths = (d.cards || []).map(function (c) { return c.photo_path; }).filter(function (p) { return p && mine && p.indexOf(mine) === 0 && (!st.photos[p] || now - at[p] > 50 * 6e4); });
    if (!paths.length) return;
    try { var m = await Api.signedUrls('sc-photos', paths, 3600); for (var p in m) { st.photos[p] = m[p]; at[p] = now; } } catch (e) { /* ohne Fotos weiter */ }
  }
  // Richtwerte: holt und speichert nur der Server (Edge Function sc-prices, monatlich und auf Anfrage). Die Seite fragt fuer
  // eigene Karten ohne Richtwert oder mit Richtwert aelter als ein Monat nach; der Server prueft das selbst noch einmal.
  async function refreshPrices() {
    if (st.pricing) return; st.pricing = true;
    var d = st.data.me, changed = false, alt = new Date(Date.now() - 31 * 864e5).toISOString().slice(0, 10);
    try {
      var seen = {}, todo = (d && d.cards || []).filter(function (c) {
        var k = c.source + '|' + c.ref + '|' + c.variant;
        if (c.source === 'manual' || seen[k] || (c.price_on && c.price_on > alt)) return false;
        return (seen[k] = true);
      }).slice(0, 20);
      if (!todo.length) return;
      var r = await Api.fn('sc-prices', { cards: todo.map(function (c) { return { source: c.source, ref: c.ref, variant: c.variant }; }) });
      (r && r.prices || []).forEach(function (p) {
        d.cards.forEach(function (x) { if (x.source === p.source && x.ref === p.ref && x.variant === p.variant) { x.price = p.eur; x.price_on = p.fetched_on; changed = true; } });
      });
    } catch (e) { /* ohne Netz: beim naechsten Laden */ }
    finally {
      st.pricing = false;
      if (changed) { SG.setLocal('sc-me', d); if (SG.view() === 'sammlung' && !SG.dlgOpen()) SG.render(); }
    }
  }

  // ---------------------------------------------------------------- Zeichnen
  function render() {
    var k = okey(st.owner), d = st.data[k];
    if (!d && !st.tried[k]) { var c = SG.getLocal('sc-' + k, null); if (c) st.data[k] = d = c; load(st.owner); }
    if (!st.people) { st.people = SG.getLocal('people', []); SG.people().then(function (p) { st.people = p; if (SG.view() === 'sammlung' && !SG.dlgOpen()) SG.render(); }); }
    var h = '<div class="view sc">' + owners();
    if (!d) {
      h += st.err[k] ? '<div class="empty"><span class="em">📡</span><b>Laden hat nicht geklappt</b>' + SG.errText(st.err[k]) + '<p><button class="btn" type="button" data-sc-reload>Neu laden</button></p></div>'
        : '<p class="loading">Lädt …</p>';
      return h + fanNote() + '</div>';
    }
    if (st.err[k]) h += '<p class="sc-off">Offline: letzter Stand.</p>';
    h += shelfTabs(d) + shelf(d) + fanNote() + '</div>';
    return h;
  }
  function owners() {
    var friends = (st.people || []).filter(function (p) { return p.status === 'accepted'; });
    if (!friends.length) return '';
    var me = SG.me();
    var chip = function (id, p, label) {
      var on = (st.owner || null) === (id || null);
      return '<button class="sc-chip' + (on ? ' on' : '') + '" type="button" data-sc-owner="' + (id || '') + '"' + (on ? ' aria-pressed="true"' : '') + '>' + SG.av(p, 'sm') + '<span>' + esc(label) + '</span></button>';
    };
    return '<div class="sc-owners" role="group" aria-label="Wessen Sammlung">' + chip(null, me, 'Meine') +
      friends.map(function (p) { return chip(p.id, p, (p.fav ? '★ ' : '') + String(p.name || '').split(' ')[0]); }).join('') + '</div>';
  }
  function stats(d, cat) {
    var n = 0, v = 0, priced = 0, on = null;
    d.cards.forEach(function (c) {
      if (c.category !== cat) return; n += c.qty;
      var p = cardPrice(c); if (p != null) { v += p * c.qty; priced++; }
      // aeltester Stand der verwendeten Richtwerte (eigene Preise zaehlen nicht)
      if (p != null && c.manual_price == null && c.price_on && (!on || c.price_on < on)) on = c.price_on;
    });
    return { n: n, v: priced ? v : null, on: on };
  }
  function shelfTabs(d) {
    return '<nav class="sc-tabs" aria-label="Vitrinen">' + CATS.map(function (c) {
      var s = stats(d, c.k), sc = (d.showcases || []).filter(function (x) { return x.category === c.k; })[0] || {}, on = st.cat === c.k;
      return '<button type="button" class="sc-tab' + (on ? ' on' : '') + '" data-sc-cat="' + c.k + '"' + (on ? ' aria-current="true"' : '') + '><b>' + esc(c.n) + '</b>' +
        '<small>' + (sc.visible === false ? '🔒 nicht freigegeben' : s.n + ' Karten' + (s.v != null ? ' · ' + eur(s.v) : '')) + '</small></button>';
    }).join('') + '</nav>';
  }
  function shelf(d) {
    var c = catOf(st.cat), sc = (d.showcases || []).filter(function (x) { return x.category === c.k; })[0] || { visibility: 'friends', visible: true };
    var who = d.mine ? 'Deine' : esc(String(d.owner && d.owner.name || '').split(' ')[0]) + 's';
    if (!sc.visible) return '<section class="card sc-shelf"><div class="empty"><span class="em">🔒</span><b>Nicht freigegeben</b>' + who + ' Vitrine „' + esc(c.n) + '“ ist nur für ' + (sc.visibility === 'me' ? 'die Besitzerin oder den Besitzer selbst' : 'Freunde') + ' sichtbar.</div></section>';
    var s = stats(d, c.k), cards = d.cards.filter(function (x) { return x.category === c.k; });
    var h = '<section class="card sc-shelf"><div class="sc-head"><div><p class="eyebrow">' + who + ' Vitrine</p><h1>' + esc(c.n) + '</h1>' +
      '<p class="sc-sum"><b>' + s.n + '</b> ' + (s.n === 1 ? 'Karte' : 'Karten') + (s.v != null ? ' · <b>' + eur(s.v) + '</b> <span class="sc-rw" title="Richtwert aus Cardmarket-Preisen, keine Bewertung">Richtwert' + (s.on ? ', Stand ' + stand(s.on) : '') + '</span>' : '') + '</p></div>';
    if (d.mine) {
      h += '<div class="sc-acts"><label class="sc-vis"><span>Sichtbar für</span><select data-sc-vis>' + Object.keys(VIS).map(function (v) {
        return '<option value="' + v + '"' + (sc.visibility === v ? ' selected' : '') + '>' + VIS[v] + '</option>'; }).join('') + '</select></label>' +
        (c.scan ? '<button class="btn" type="button" data-sc-scan>📷 Scannen</button><button class="btn ghost" type="button" data-sc-search>Suchen</button>'
          : '<button class="btn" type="button" data-sc-manual>＋ Karte eintragen</button>') + '</div>';
    }
    h += '</div>';
    st.groups = {};
    if (cards.length) h += findBar(cards.length);
    var fav = stacks(cards).filter(function (g) { return g.items.some(function (x) { return x.favorite; }); });
    if (fav.length) h += '<h2 class="sc-h">★ Lieblingskarten</h2><div class="sc-favs">' + fav.map(tile).join('') + '</div>';
    if (c.k === 'pokemon') h += energyBlock(d);
    if (!cards.length) {
      h += '<div class="empty sc-empty"><span class="em">🗂️</span><b>Noch keine Karten</b>' + (d.mine ? (c.scan ? 'Scanne eine Karte mit der Kamera oder suche sie von Hand.' : 'Trage eine Karte mit Foto und Namen ein.') : 'Hier liegt noch nichts.') + '</div>';
    } else h += sortBar(c.k) + '<div class="sc-list" id="scList">' + listHtml(c, cards) + '</div>';
    h += sourceNote(c.k) + '</section>';
    return h;
  }
  // Kartenliste der Vitrine (ohne Kopf, Lieblingskarten und Energie): wird bei der Suche allein neu gezeichnet,
  // damit das Suchfeld den Fokus behaelt
  function listHtml(c, all) {
    var cards = all.filter(hit), m = sortMode();
    if (!cards.length) return '<div class="empty sc-empty"><span class="em">🔎</span><b>Keine Karte gefunden</b>Keine Karte in dieser Vitrine passt zu „' + esc(st.q) + '“.</div>';
    if (m === 'dex' && c.k === 'pokemon') return dexView(cards);
    if (m === 'price-desc' || m === 'price-asc') return priceView(cards, m === 'price-asc');
    var groups = {}, order = [];
    cards.forEach(function (x) { var g = x.set_name || (c.k === 'other' ? 'Karten' : 'Ohne Set'); if (!groups[g]) { groups[g] = []; order.push(g); } groups[g].push(x); });
    return order.map(function (g) {
      var v = 0, any = false; groups[g].forEach(function (x) { var p = cardPrice(x); if (p != null) { v += p * x.qty; any = true; } });
      return setBlock(g, groups[g], any ? eur(v) : '');
    }).join('');
  }
  // ---------------------------------------------------------------- Suche nach Kartennamen (nur Anzeige, gemerkt bis zum Neuladen)
  function hit(x) { var q = SCScan.fold(st.q || '').trim(); return !q || SCScan.fold(x.name).indexOf(q) >= 0; }
  function findBar(n) {
    return '<div class="sc-find"><label for="scFind" class="sc-findl">Finden</label><input class="inp" id="scFind" type="search" data-sc-q autocomplete="off" spellcheck="false" ' +
      'placeholder="Kartenname in ' + (n === 1 ? 'einer Karte' : n + ' Karten') + '" value="' + esc(st.q || '') + '" aria-controls="scList"></div>';
  }
  function onFind(e) {
    var inp = e.target.closest && e.target.closest('[data-sc-q]'); if (!inp) return;
    st.q = inp.value;
    clearTimeout(st.findT);
    st.findT = setTimeout(function () {
      var box = document.querySelector('.sc-list'), d = cur(); if (!box || !d) return;
      st.groups = {};
      // Stapel der Lieblingskarten bleiben aufklappbar
      stacks(d.cards.filter(function (x) { return x.category === st.cat && x.favorite; }));
      box.innerHTML = listHtml(catOf(st.cat), d.cards.filter(function (x) { return x.category === st.cat; }));
    }, 120);
  }
  // Nach Preis: eigener Preis vor dem Richtwert (cardPrice), Karten ohne Preis immer ans Ende
  function priceView(cards, asc) {
    var gs = stacks(cards), withP = [], without = [];
    gs.forEach(function (g) { g.price = cardPrice(g.items[0]); (g.price == null ? without : withP).push(g); });
    withP.sort(function (a, b) { return (asc ? a.price - b.price : b.price - a.price) || String(a.items[0].name).localeCompare(b.items[0].name, 'de'); });
    without.sort(function (a, b) { return String(a.items[0].name).localeCompare(b.items[0].name, 'de'); });
    return (withP.length ? '<h2 class="sc-h">' + (asc ? 'Günstigste zuerst' : 'Teuerste zuerst') + '<small>' + withP.length + '</small></h2><div class="sc-grid">' + withP.map(tile).join('') + '</div>' : '') +
      (without.length ? '<h2 class="sc-h">Ohne Preis<small>' + without.length + '</small></h2><div class="sc-grid">' + without.map(tile).join('') + '</div>' : '');
  }
  // ---------------------------------------------------------------- Fehlende Karten eines Sets
  // Je Set umschaltbar (gemerkt im Browser): ganze Setliste in Nummernfolge, vorhandene Karten normal, fehlende grau.
  // Die Setliste kommt aus der Quelle (TCGdex/Scryfall/YGOPRODeck) und wird 7 Tage zwischengespeichert. Kein SQL.
  function setOf(cards) {
    var n = {}, best = null;
    cards.forEach(function (x) { if (x.source === 'manual' || !x.set_id) return; var k = x.source + '|' + x.set_id; n[k] = (n[k] || 0) + 1; if (!best || n[k] > n[best.k]) best = { k: k, source: x.source, id: x.set_id, name: x.set_name, lang: x.lang }; });
    return best;
  }
  function missMap() { if (!st.miss) st.miss = SG.getLocal('sc-miss', {}); return st.miss; }
  function setBlock(g, cards, worth) {
    var gs = stacks(cards), s = setOf(cards), on = s && missMap()[s.k], list = on ? (st.sets = st.sets || {})[s.k] : null;
    var btn = s ? '<button type="button" class="sc-misst' + (on ? ' on' : '') + '" data-sc-miss="' + esc(s.k) + '" aria-pressed="' + !!on + '">' + (on ? 'Fehlende ausblenden' : 'Fehlende zeigen') + '</button>' : '';
    var count = gs.length + '', body;
    if (on && list === undefined) { loadSet(s); body = '<p class="loading sc-setload">Lade die Kartenliste des Sets …</p><div class="sc-grid">' + gs.map(tile).join('') + '</div>'; }
    else if (on && (list === null || !list.length)) body = '<p class="hint">' + (list === null ? 'Die Kartenliste des Sets ist gerade nicht erreichbar.' : 'Für dieses Set gibt es keine Kartenliste.') + '</p><div class="sc-grid">' + gs.map(tile).join('') + '</div>';
    else if (on) {
      var byKey = {}, used = {}, have = 0, cells = [];
      gs.forEach(function (st1, i) { var k = SCScan.setKey(s.source, st1.items[0].number); (byKey[k] = byKey[k] || []).push(i); });
      list.forEach(function (x) {
        var own = byKey[x.key];
        if (own && !used[x.key]) { used[x.key] = 1; have++; own.forEach(function (i) { cells.push(tile(gs[i])); }); }
        else if (!own && hit(x)) cells.push(ghost(x));
      });
      gs.forEach(function (st1, i) { var k = SCScan.setKey(s.source, st1.items[0].number); if (!used[k] || byKey[k].indexOf(i) < 0) cells.push(tile(st1)); });
      count = have + '/' + list.length;
      body = '<div class="sc-prog" role="progressbar" aria-label="' + esc(g) + ': ' + have + ' von ' + list.length + '" aria-valuemin="0" aria-valuemax="' + list.length + '" aria-valuenow="' + have + '"><i style="width:' + (100 * have / list.length).toFixed(1) + '%"></i></div><div class="sc-grid">' + cells.join('') + '</div>';
    } else body = '<div class="sc-grid">' + gs.map(tile).join('') + '</div>';
    return '<h2 class="sc-h">' + esc(g) + '<small>' + count + (worth ? ' · ' + worth : '') + '</small>' + btn + '</h2>' + body;
  }
  // Yu-Gi-Oh!: Trefferlisten haben keine Bildadresse (YGOPRODeck verbietet das Verlinken). Sichtbare Platzhalter holen
  // ihr Bild ueber sc-ref-image nach (einmal je Karte, hoechstens 3 gleichzeitig).
  function noImg(ygo) { return '<span class="sc-noimg"' + (ygo ? ' data-ygo="' + esc(ygo) + '"' : '') + '>🂠</span>'; }
  var ygoGot = {}, ygoWait = [], ygoRun = 0;
  function ygoUrl(id) {
    return ygoGot[id] || (ygoGot[id] = new Promise(function (ok, no) { ygoWait.push({ id: id, ok: ok, no: no }); ygoNext(); }));
  }
  function ygoNext() {
    if (ygoRun >= 3 || !ygoWait.length) return;
    var j = ygoWait.shift(); ygoRun++;
    Api.fn('sc-ref-image', { id: j.id })
      .then(function (r) { j.ok(Api.publicUrl('sc-ref', r.path)); }, function (e) { delete ygoGot[j.id]; j.no(e); })
      .finally(function () { ygoRun--; ygoNext(); });
    ygoNext();
  }
  function lazyYgo() {
    if (!('IntersectionObserver' in window) || !('MutationObserver' in window)) return;
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target, id = el.getAttribute('data-ygo'); io.unobserve(el); if (!id) return; el.removeAttribute('data-ygo');
        ygoUrl(id).then(function (u) {
          if (!el.isConnected) return;
          var i = new Image(); i.alt = ''; i.referrerPolicy = 'no-referrer'; i.src = u; el.replaceWith(i);
        }, function () { /* Platzhalter bleibt */ });
      });
    }, { rootMargin: '120px' });
    var scan = function () { Array.prototype.forEach.call(document.querySelectorAll('[data-ygo]'), function (el) { io.observe(el); }); };
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  }
  function ghost(x) {
    return '<div class="sc-card sc-miss" aria-label="Fehlt: ' + esc(x.name) + ' ' + esc(x.number) + '"><span class="sc-img">' +
      (x.img ? '<img src="' + esc(x.img) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : noImg(x.ygo)) + '<span class="sc-missl">fehlt</span></span>' +
      '<span class="sc-meta"><b>' + esc(x.name) + '</b><small>' + esc(x.number) + '</small></span></div>';
  }
  async function loadSet(s) {
    var b = st.setBusy = st.setBusy || {}; if (b[s.k]) return; b[s.k] = 1;
    try { st.sets[s.k] = await SCScan.setList(s.source, s.id, s.name, s.lang); } catch (e) { st.sets[s.k] = null; }
    finally { b[s.k] = 0; if (SG.view() === 'sammlung' && !SG.dlgOpen()) SG.render(); }
  }
  // Gleiche Karten (gleiche Quelle, Karte und Variante; eigene Karten: gleicher Name und gleiche Serie) als ein Stapel.
  // Nur Anzeige: jedes Exemplar bleibt eine eigene Zeile mit Foto, Zustand und Abzeichen und ist im Stapel einzeln erreichbar.
  function stackKey(c) {
    return c.category + '|' + (c.source === 'manual' || !c.ref ? 'm|' + SCScan.fold(c.name).trim() + '|' + SCScan.fold(c.set_name || '').trim() : c.source + '|' + c.ref + '|' + c.variant);
  }
  function stacks(cards) {
    var m = {}, out = [];
    cards.forEach(function (c) {
      var k = stackKey(c);
      if (!m[k]) { m[k] = { key: k, items: [] }; out.push(m[k]); }
      m[k].items.push(c);
    });
    out.forEach(function (g) { st.groups[g.key] = g.items; });
    return out;
  }
  function tile(g) {
    var items = g.items, c = items[0], many = items.length > 1;
    // Bild: Datenbankbild, sonst das erste eigene Foto im Stapel
    var u = imgOf(c, false); for (var i = 1; !u && i < items.length; i++) u = imgOf(items[i], false);
    var qty = items.reduce(function (s, x) { return s + (x.qty || 1); }, 0), p = cardPrice(c);
    var scanned = items.some(function (x) { return x.scanned; }), fav = items.some(function (x) { return x.favorite; });
    var dex = g.dex ? '#' + String(g.dex).padStart(3, '0') : '';
    return '<button class="sc-card" type="button" ' + (many ? 'data-sc-stack="' + esc(g.key) + '" aria-label="' + esc(c.name) + ', ' + items.length + ' Exemplare, ' + qty + ' Stück"' : 'data-sc-card="' + c.id + '"') + '><span class="sc-img">' +
      (u ? '<img src="' + esc(u) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="sc-noimg">🂠</span>') +
      (scanned ? '<span class="sc-scanned" title="Per Kamera erfasst und mit dem Datenbankbild abgeglichen">Gescannt</span>' : '') +
      (qty > 1 ? '<span class="sc-qty">×' + qty + '</span>' : '') + (fav ? '<span class="sc-fav" aria-label="Lieblingskarte">★</span>' : '') + '</span>' +
      '<span class="sc-meta"><span class="sc-nm"><b>' + esc(c.name) + '</b>' + (c.rarity ? '<i class="sc-rar" title="Seltenheit: ' + esc(c.rarity) + '">' + esc(c.rarity) + '</i>' : '') + '</span><small>' + esc([dex, c.number, c.variant !== 'normal' ? VNAME[c.variant] : ''].filter(Boolean).join(' · ')) + '</small>' +
      '<small class="sc-p">' + eur(p) + (many ? ' <span class="sc-stk">' + items.length + ' Exemplare</span>' : '') + '</small></span></button>';
  }
  // Einfacher Klick oeffnet Karte bzw. Stapel, Doppelklick (am Handy Doppeltipp) zeigt die Karte gross mit Zoom.
  // Der einfache Klick wartet dafuer kurz, ob ein zweiter kommt.
  var DBL = 300;
  function tapCard(kind, key) {
    var t = st.tap, now = Date.now();
    if (t && t.key === kind + key && now - t.at < DBL) { clearTimeout(t.timer); st.tap = null; zoomDialog(kind, key); return; }
    if (t) clearTimeout(t.timer);
    st.tap = { key: kind + key, at: now, timer: setTimeout(function () { st.tap = null; if (SG.dlgOpen()) return; if (kind === 'c') detail(key); else stackDialog(key); }, DBL) };
  }
  // Grosse Ansicht im Popup (kein Vollbild): Mausrad, Pinch, Klick/Tipp zum Rein- und Rauszoomen, Ziehen verschiebt
  function zoomDialog(kind, key) {
    var items = kind === 'c' ? [find(key)].filter(Boolean) : (st.groups || {})[key] || [];
    var c = items[0]; if (!c) return;
    var u = null; for (var i = 0; !u && i < items.length; i++) u = refUrl(items[i], true) || photoUrl(items[i]);
    SG.openDlg({
      eyebrow: catOf(c.category).n + (c.rarity ? ' · ' + c.rarity : ''), title: c.name,
      body: '<div class="sc-zoom">' + (u ? '<img src="' + esc(u) + '" alt="' + esc(c.name) + '" draggable="false" referrerpolicy="no-referrer">' : '<span class="sc-noimg">🂠</span>') + '</div>' +
        (u ? '<div class="sc-zbar"><button type="button" class="btn ghost small" data-z="-1" aria-label="Verkleinern">−</button><span class="sc-zval" aria-live="polite">100 %</span>' +
          '<button type="button" class="btn ghost small" data-z="1" aria-label="Vergrößern">+</button><button type="button" class="btn ghost small" data-z="0">Einpassen</button></div>' +
          '<p class="hint">Mausrad oder zwei Finger zoomen, Klick bzw. Tipp zoomt hinein und wieder heraus, gezoomt lässt sich das Bild ziehen.</p>' : ''),
      foot: '<button class="btn ghost" type="button" id="scZDet">' + (kind === 'c' ? 'Details' : 'Alle Exemplare') + '</button><button class="btn" type="button" data-close>Schließen</button>',
      init: function (b) {
        onClose();
        var dl = b.closest('dialog'); if (dl) dl.classList.add('dlg-zoom');
        var off = u ? zoomer(b) : function () {};
        cleanup = function () { off(); if (dl) dl.classList.remove('dlg-zoom'); };
        document.getElementById('scZDet').addEventListener('click', function () { if (kind === 'c') detail(key); else stackDialog(key); });
      }
    });
  }
  function zoomer(root) {
    var box = root.querySelector('.sc-zoom'), img = box.querySelector('img'), val = root.querySelector('.sc-zval');
    var s = 1, x = 0, y = 0, MAX = 5, pts = {}, n = 0, drag = null, pinch = null;
    function clamp() {
      var w = img.offsetWidth, h = img.offsetHeight, bw = box.clientWidth, bh = box.clientHeight;
      var mx = Math.max(0, (w * s - bw) / 2), my = Math.max(0, (h * s - bh) / 2);
      x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
    }
    function apply(anim) {
      img.style.transition = anim ? 'transform .2s ease-out' : 'none';
      img.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + s.toFixed(3) + ')';
      box.classList.toggle('on', s > 1.01); if (val) val.textContent = Math.round(s * 100) + ' %';
    }
    // Punkt (relativ zur Mitte des Rahmens) bleibt beim Zoomen an seiner Stelle
    function zoomAt(ns, cx, cy, anim) {
      ns = Math.max(1, Math.min(MAX, ns)); var k = ns / s;
      x = cx - (cx - x) * k; y = cy - (cy - y) * k; s = ns; if (s === 1) { x = 0; y = 0; }
      clamp(); apply(anim);
    }
    function rel(e) { var r = box.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; }
    function wheel(e) { e.preventDefault(); var p = rel(e); zoomAt(s * Math.exp(-e.deltaY * 0.0018), p[0], p[1]); }
    function down(e) {
      pts[e.pointerId] = [e.clientX, e.clientY]; n = Object.keys(pts).length;
      try { box.setPointerCapture(e.pointerId); } catch (x1) {}
      if (n === 1) drag = { x: e.clientX, y: e.clientY, ox: x, oy: y, moved: false };
      else if (n === 2) {
        var a = Object.keys(pts).map(function (k) { return pts[k]; }), r = box.getBoundingClientRect();
        pinch = { d: Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) || 1, s: s, cx: (a[0][0] + a[1][0]) / 2 - r.left - r.width / 2, cy: (a[0][1] + a[1][1]) / 2 - r.top - r.height / 2 };
        if (drag) drag.moved = true;
      }
    }
    function move(e) {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = [e.clientX, e.clientY];
      if (pinch && n >= 2) {
        var a = Object.keys(pts).map(function (k) { return pts[k]; });
        zoomAt(pinch.s * Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) / pinch.d, pinch.cx, pinch.cy);
      } else if (drag) {
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
        if (drag.moved && s > 1) { x = drag.ox + dx; y = drag.oy + dy; clamp(); apply(); }
      }
    }
    function up(e) {
      if (!pts[e.pointerId]) return;
      delete pts[e.pointerId]; n = Object.keys(pts).length;
      if (n < 2) pinch = null;
      if (n === 0 && drag) {
        // Klick ohne Ziehen: hinein (an der Stelle) bzw. wieder ganz heraus
        if (!drag.moved) { var p = rel(e); if (s > 1.01) zoomAt(1, 0, 0, true); else zoomAt(2.5, p[0], p[1], true); }
        drag = null;
      }
    }
    function cancel(e) { delete pts[e.pointerId]; n = Object.keys(pts).length; if (!n) { drag = null; pinch = null; } }
    function bar(e) {
      var z = e.target.closest('[data-z]'); if (!z) return;
      var v = +z.dataset.z; zoomAt(v === 0 ? 1 : s * (v > 0 ? 1.5 : 1 / 1.5), 0, 0, true);
    }
    function key(e) {
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(s * 1.5, 0, 0, true); }
      else if (e.key === '-') { e.preventDefault(); zoomAt(s / 1.5, 0, 0, true); }
      else if (e.key === '0') { e.preventDefault(); zoomAt(1, 0, 0, true); }
    }
    box.addEventListener('wheel', wheel, { passive: false });
    box.addEventListener('pointerdown', down); box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', cancel);
    var zb = root.querySelector('.sc-zbar'); if (zb) zb.addEventListener('click', bar);
    document.addEventListener('keydown', key);
    apply();
    return function () { document.removeEventListener('keydown', key); };
  }
  // Stapel aufklappen: Popup mit allen Exemplaren, jedes oeffnet die bekannte Kartenansicht
  function stackDialog(key) {
    var items = (st.groups || {})[key]; if (!items || !items.length) return;
    var c0 = items[0], qty = items.reduce(function (s, x) { return s + (x.qty || 1); }, 0);
    SG.openDlg({
      eyebrow: catOf(c0.category).n + ' · ' + qty + ' Stück', title: c0.name,
      body: '<p class="hint">' + esc([c0.set_name, c0.number, VNAME[c0.variant]].filter(Boolean).join(' · ')) + '. Jedes Exemplar behält Foto, Zustand und Abzeichen.</p>' +
        '<div class="sc-copies">' + items.map(function (x, i) {
          var u = photoUrl(x) || imgOf(x, false);
          return '<button type="button" class="sc-copy" data-sc-copy="' + x.id + '">' + (u ? '<img src="' + esc(u) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="sc-noimg">🂠</span>') +
            '<span><b>Exemplar ' + (i + 1) + (x.qty > 1 ? ' · ×' + x.qty : '') + '</b><small>' + esc([COND[x.condition] || x.condition, x.photo_path ? 'eigenes Foto' : '', x.manual_price != null ? 'eigener Preis ' + eur(+x.manual_price) : ''].filter(Boolean).join(' · ')) + '</small>' +
            (x.scanned || x.favorite ? '<small>' + (x.scanned ? '<span class="sc-scanned">Gescannt</span> ' : '') + (x.favorite ? '★ Lieblingskarte' : '') + '</small>' : '') + '</span></button>';
        }).join('') + '</div>',
      foot: '<button class="btn" type="button" data-close>Schließen</button>',
      init: function (b) {
        b.querySelector('.sc-copies').addEventListener('click', function (e) { var x = e.target.closest('[data-sc-copy]'); if (x) detail(x.dataset.scCopy); });
      }
    });
  }

  // Sortierung der Vitrine: nach Set (Standard), nach Preis (auf-/absteigend) und bei Pokemon nach Pokedex-Nummer.
  // Die Pokedex-Nummer steht nicht in sc_cards, sie kommt einmalig von TCGdex und wird je Karte lokal gemerkt (0 = keine Nummer).
  // "dex" gilt nur fuer Pokemon, in den anderen Vitrinen zeigt es nach Set.
  function sortMode() { if (!st.sort) st.sort = SG.getLocal('sc-sort', 'set'); return st.sort === 'dex' && st.cat !== 'pokemon' ? 'set' : st.sort; }
  function sortBar(cat) {
    var m = sortMode(), b = function (k, n, t) { return '<button type="button" data-sc-sort="' + k + '"' + (t ? ' title="' + t + '"' : '') + (m === k ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + n + '</button>'; };
    return '<div class="sc-sort" role="group" aria-label="Sortierung"><span>Sortieren</span>' + b('set', 'Nach Set') + (cat === 'pokemon' ? b('dex', 'Nach Pokédex-Nr.') : '') +
      b('price-desc', 'Preis ↓', 'Teuerste zuerst') + b('price-asc', 'Preis ↑', 'Günstigste zuerst') + '</div>';
  }
  function dexMap() { if (!st.dex) st.dex = SG.getLocal('sc-dex', {}); return st.dex; }
  function dexView(cards) {
    var map = dexMap(), gs = stacks(cards), missing = [];
    gs.forEach(function (g) {
      var c = g.items[0];
      g.dex = c.source === 'tcgdex' && c.ref ? map[c.ref] : 0;
      if (g.dex === undefined) { g.dex = null; if (!(st.dexTried || {})[c.ref]) missing.push(c); }
    });
    if (missing.length) loadDex(missing);
    var num = function (n) { return parseInt(String(n || '').replace(/^\D+/, ''), 10) || 0; };
    gs.sort(function (a, b) {
      var da = a.dex || Infinity, db = b.dex || Infinity;
      if (da !== db) return da - db;
      var x = a.items[0], y = b.items[0];
      return da === Infinity ? String(x.name).localeCompare(y.name, 'de') || String(x.set_name || '').localeCompare(y.set_name || '', 'de')
        : String(x.set_name || '').localeCompare(y.set_name || '', 'de') || num(x.number) - num(y.number);
    });
    var withNo = gs.filter(function (g) { return g.dex; }), without = gs.filter(function (g) { return !g.dex; });
    return (missing.length ? '<p class="loading sc-dexload">Lade Pokédex-Nummern … noch ' + missing.length + '</p>' : '') +
      (withNo.length ? '<h2 class="sc-h">Nach Pokédex-Nummer<small>' + withNo.length + '</small></h2><div class="sc-grid">' + withNo.map(tile).join('') + '</div>' : '') +
      (without.length ? '<h2 class="sc-h">Ohne Pokédex-Nummer<small>' + without.length + (missing.length ? ' · noch nicht geladen' : ' · Trainer und andere') + '</small></h2><div class="sc-grid">' + without.map(tile).join('') + '</div>' : '');
  }
  async function loadDex(list) {
    if (st.dexBusy) return; st.dexBusy = true;
    var map = dexMap(), n = 0, tried = st.dexTried = st.dexTried || {};
    try {
      for (var i = 0; i < list.length; i++) {
        // jede Karte hoechstens einmal je Seitenaufruf versuchen (ohne Netz bleibt sie bis zum naechsten Laden unter "Ohne")
        var c = list[i]; if (tried[c.ref] || map[c.ref] !== undefined) continue; tried[c.ref] = 1;
        try { map[c.ref] = await SCScan.dexOf(c.ref, c.lang); } catch (e) { if (e && e.code === 'network') { list.forEach(function (x) { tried[x.ref] = 1; }); break; } continue; }
        // alle 12 Karten zwischendurch zeigen
        if (++n % 12 === 0) { SG.setLocal('sc-dex', map); if (SG.view() === 'sammlung' && !SG.dlgOpen()) SG.render(); }
      }
    } finally {
      st.dexBusy = false; SG.setLocal('sc-dex', map);
      if (SG.view() === 'sammlung' && !SG.dlgOpen() && sortMode() === 'dex') SG.render();
    }
  }
  function energyBlock(d) {
    var m = {}; (d.energy || []).forEach(function (e) { m[e.etype + '|' + e.rarity] = e.count; });
    var shown = ETYPES.filter(function (t) { return d.mine || ERAR.some(function (r) { return m[t[0] + '|' + r[0]]; }); });
    if (!shown.length) return '';
    return '<h2 class="sc-h">Energie<small>als Zähler, nicht als Karten</small></h2><div class="sc-energy table-wrap"><table><thead><tr><th>Typ</th>' +
      ERAR.map(function (r) { return '<th>' + r[1] + '</th>'; }).join('') + '</tr></thead><tbody>' + shown.map(function (t) {
        return '<tr><th scope="row"><span class="sc-et">' + energySvg(t[0], 26) + '<span>' + t[1] + '</span></span></th>' + ERAR.map(function (r) {
          var n = m[t[0] + '|' + r[0]] || 0;
          return '<td>' + (d.mine ? '<span class="sc-cnt"><button type="button" data-sc-e="' + t[0] + '|' + r[0] + '|-1" aria-label="' + t[1] + ' ' + r[1] + ' weniger"' + (n ? '' : ' disabled') + '>−</button><b>' + n + '</b>' +
            '<button type="button" data-sc-e="' + t[0] + '|' + r[0] + '|1" aria-label="' + t[1] + ' ' + r[1] + ' mehr">+</button></span>' : '<b>' + n + '</b>') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  function sourceNote(k) {
    if (k === 'pokemon') return '<p class="sc-src">Kartendaten und Bilder: TCGdex. Preise: Cardmarket über TCGdex, täglich, Richtwert.</p>';
    if (k === 'magic') return '<p class="sc-src">Kartendaten und Bilder: Scryfall. Preise: Cardmarket über Scryfall, täglich, Richtwert.</p><p class="sc-src" lang="en">' + esc(WOTC) + '</p>';
    if (k === 'yugioh') return '<p class="sc-src">Kartendaten: YGOPRODeck, Bilder einmal übernommen und selbst gespeichert. Preise: Cardmarket über YGOPRODeck, täglich, Richtwert.</p>';
    return '<p class="sc-src">Eigene Fotos und eigene Preisangaben.</p>';
  }
  function fanNote() { return '<footer class="sc-fan"><p>' + esc(FAN) + '</p></footer>'; }

  // ---------------------------------------------------------------- Klicks im Reiter
  function click(e) {
    var b = e.target.closest('button, select'); if (!b || b.disabled) return false;
    var d = b.dataset;
    if ('scOwner' in d) { st.owner = d.scOwner || null; SG.render(); if (!st.data[okey(st.owner)] || st.err[okey(st.owner)]) load(st.owner); return true; }
    if (d.scCat) { st.cat = d.scCat; SG.render(); return true; }
    if ('scReload' in d) { st.tried = {}; load(st.owner); SG.render(); return true; }
    if (d.scCard || d.scStack) { tapCard(d.scCard ? 'c' : 's', d.scCard || d.scStack); return true; }
    if (d.scMiss) { var mm = missMap(); if (mm[d.scMiss]) delete mm[d.scMiss]; else { mm[d.scMiss] = 1; if (st.sets && st.sets[d.scMiss] === null) delete st.sets[d.scMiss]; } SG.setLocal('sc-miss', mm); SG.render(); return true; }
    if (d.scSort) { st.sort = d.scSort; SG.setLocal('sc-sort', st.sort); SG.render(); return true; }
    if ('scScan' in d) { scanDialog(); return true; }
    if ('scSearch' in d) { searchDialog(); return true; }
    if ('scManual' in d) { manualDialog(); return true; }
    if (d.scE) { energy(d.scE.split('|')); return true; }
    return 'scVis' in d;
  }
  function change(e) {
    var s = e.target.closest('[data-sc-vis]'); if (!s) return false;
    var v = s.value, d = st.data.me, sc = d.showcases.filter(function (x) { return x.category === st.cat; })[0], old = sc.visibility;
    sc.visibility = v; s.disabled = true;
    Api.upsert('sc_showcases', [{ owner: Api.user.id, category: st.cat, visibility: v }])
      .then(function () { SG.toast('Vitrine sichtbar für: ' + VIS[v]); SG.setLocal('sc-me', d); },
        function (x) { sc.visibility = old; SG.toast(SG.errText(x).replace(/<[^>]+>/g, '')); })
      .finally(function () { SG.render(); });
    return true;
  }
  async function energy(a) {
    var d = st.data.me, delta = +a[2], row = (d.energy || []).filter(function (x) { return x.etype === a[0] && x.rarity === a[1]; })[0];
    if (!row) { row = { etype: a[0], rarity: a[1], count: 0 }; d.energy = (d.energy || []).concat([row]); }
    var before = row.count; row.count = Math.max(0, before + delta); SG.render();
    try { row.count = await Api.rpc('sc_energy_add', { p_type: a[0], p_rarity: a[1], p_delta: delta }); SG.setLocal('sc-me', d); }
    catch (x) { row.count = before; SG.toast('Nicht gespeichert, bitte noch einmal.'); }
    SG.render();
  }

  // ---------------------------------------------------------------- 3D-Karte
  var BACK = '<div class="sc-back"><div class="sc-back-in"><img src="icon.svg" alt="" width="72" height="72"><b>Skeison</b><small>Sammlung</small></div></div>';
  function card3d(c, front, glare) {
    var holo = /holo|reverse|foil/.test(c.variant) ? ' holo' : '';
    return '<div class="sc3d" tabindex="0" role="img" aria-label="' + esc(c.name) + ', zum Drehen ziehen, Tippen dreht um">' +
      '<div class="sc3d-in"><div class="sc3d-f">' + (front ? '<img src="' + esc(front) + '" alt="" draggable="false" referrerpolicy="no-referrer">' : '<span class="sc-noimg">🂠</span>') +
      (glare ? '<i class="sc3d-glare' + holo + '"></i>' : '') + '</div><div class="sc3d-b">' + BACK + '</div></div></div>';
  }
  function spin(root) {
    var el = root.querySelector('.sc3d'); if (!el) return function () {};
    var inner = el.querySelector('.sc3d-in'), glare = el.querySelector('.sc3d-glare');
    var rx = 0, ry = 0, flipped = false, drag = null, raf = 0, gyro = null;
    function apply() {
      raf = 0;
      inner.style.transform = 'rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + (ry + (flipped ? 180 : 0)).toFixed(2) + 'deg)';
      if (glare) { glare.style.setProperty('--gx', (50 + ry * 1.4) + '%'); glare.style.setProperty('--gy', (50 - rx * 1.6) + '%'); glare.style.opacity = Math.min(0.9, 0.15 + (Math.abs(rx) + Math.abs(ry)) / 30); }
    }
    function later() { if (!raf) raf = requestAnimationFrame(apply); }
    function settle() { inner.classList.add('ease'); rx = 0; ry = 0; later(); setTimeout(function () { inner.classList.remove('ease'); }, 450); }
    el.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, rx: rx, ry: ry, moved: false }; el.setPointerCapture(e.pointerId); inner.classList.remove('ease'); });
    el.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
      ry = drag.ry + dx * 0.6; rx = Math.max(-40, Math.min(40, drag.rx - dy * 0.4)); later();
    });
    function up() {
      if (!drag) return;
      var moved = drag.moved; drag = null;
      // Weit genug gedreht: auf der anderen Seite liegen bleiben
      if (moved && Math.abs(ry) > 90) flipped = !flipped;
      if (!moved) flipped = !flipped;
      settle();
    }
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flipped = !flipped; settle(); } });
    // Neigungssensor (Handy): leicht mitkippen, solange nicht gezogen wird
    gyro = function (e) {
      if (drag || e.beta == null) return;
      rx = Math.max(-20, Math.min(20, (e.beta - 40) * -0.45)); ry = Math.max(-25, Math.min(25, e.gamma * 0.6)); later();
    };
    window.addEventListener('deviceorientation', gyro);
    apply();
    return function () { window.removeEventListener('deviceorientation', gyro); };
  }

  // ---------------------------------------------------------------- Karte ansehen / bearbeiten / melden
  var cleanup = null;
  function onClose() { if (cleanup) { try { cleanup(); } catch (e) {} cleanup = null; } }
  function find(id) { var d = cur(); return d && d.cards.filter(function (c) { return c.id === id; })[0]; }
  function detail(id, showPhoto) {
    var d = cur(), c = find(id); if (!c) return;
    var ref = refUrl(c, true), ph = photoUrl(c), front = showPhoto && ph ? ph : ref || ph;
    var glare = !(c.source === 'scryfall' && front === ref);       // Scryfall-Bilder unveraendert lassen
    var p = cardPrice(c), mine = d.mine;
    var facts = [
      c.set_name ? ['Set', c.set_name + (c.set_id ? ' (' + c.set_id + ')' : '')] : null,
      c.number ? ['Nummer', c.number] : null,
      c.rarity ? ['Seltenheit', c.rarity] : null,
      ['Variante', VNAME[c.variant] || c.variant], ['Zustand', COND[c.condition] || c.condition],
      c.category !== 'other' ? ['Sprache', LANGS[c.lang] || String(c.lang || 'de').toUpperCase()] : null,
      c.artist ? ['Illustration', c.artist] : null,
      ['Preis', eur(p) + (c.qty > 1 && p != null ? ' · ×' + c.qty + ' = ' + eur(p * c.qty) : '') + (c.manual_price != null ? ' (eigener Preis)' : c.source !== 'manual' && c.price_on ? ' (Richtwert, Stand ' + stand(c.price_on) + ')' : '')],
      c.manual_price != null && c.source !== 'manual' ? ['Richtwert', c.price == null ? 'keiner' : eur(+c.price) + (c.price_on ? ' (Stand ' + stand(c.price_on) + ')' : '')] : null
    ].filter(Boolean);
    var body = '<div class="sc-detail">' + card3d(c, front, glare) +
      (ref && ph ? '<p class="sc-toggle"><button class="btn ghost small" type="button" data-sc-photo>' + (front === ph ? 'Datenbankbild zeigen' : 'Eigenes Foto zeigen') + '</button></p>' : '') +
      '<p class="hint">Ziehen dreht die Karte, Tippen zeigt die Rückseite (eigenes Skeison-Motiv).</p>' +
      (c.scanned ? '<p class="sc-badge-line"><span class="sc-scanned">Gescannt</span> Per Kamera erfasst, Code erkannt und Bild mit der Datenbank verglichen (' + Math.round((c.scan_score || 0) * 100) + ' %). Kein Echtheitsnachweis.</p>' : '') +
      '<dl class="sc-facts">' + facts.map(function (f) { return '<dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd>'; }).join('') + '</dl>' +
      '<p class="sc-rwnote">Richtwert: Trend bzw. Durchschnitt von Cardmarket, einmal im Monat vom Server geprüft. Keine Bewertung und kein Angebot.</p>';
    if (mine) {
      body += '<fieldset class="sc-edit"><legend>Bearbeiten</legend><div class="sc-2">' +
        '<div class="field"><label for="scQty">Anzahl</label><input class="inp" id="scQty" type="number" min="1" max="999" value="' + c.qty + '"></div>' +
        '<div class="field"><label for="scVar">Variante</label><select class="inp" id="scVar">' + (VARIANTS[c.category] || ['normal']).map(function (v) { return '<option value="' + v + '"' + (v === c.variant ? ' selected' : '') + '>' + VNAME[v] + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="scCond">Zustand</label><select class="inp" id="scCond">' + Object.keys(COND).map(function (v) { return '<option value="' + v + '"' + (v === c.condition ? ' selected' : '') + '>' + COND[v] + '</option>'; }).join('') + '</select></div>' +
        (c.category === 'other' ? '' : '<div class="field"><label for="scLang">Sprache</label><select class="inp" id="scLang">' + Object.keys(LANGS).concat(LANGS[c.lang] || !c.lang ? [] : [c.lang]).map(function (v) { return '<option value="' + esc(v) + '"' + (v === (c.lang || 'de') ? ' selected' : '') + '>' + esc(LANGS[v] || v.toUpperCase()) + '</option>'; }).join('') + '</select></div>') + '</div>' +
        (c.category === 'other' ? '' : '<p class="hint sc-langnote">Die Sprache ändert nichts am Richtwert (Cardmarket gilt für alle Sprachen).' + (c.source === 'tcgdex' ? ' Name und Bild kommen, wenn vorhanden, in der neuen Sprache.' : '') + '</p>') +
        ('<div class="field"><label for="scPrice">Eigener Preis in € (optional' + (c.source === 'manual' ? '' : ', gilt nur für deine Sammlung') + ')</label><input class="inp" id="scPrice" type="text" inputmode="decimal" autocomplete="off" value="' + (c.manual_price == null ? '' : c.manual_price) + '"></div>') +
        '<label class="check"><input type="checkbox" id="scFav"' + (c.favorite ? ' checked' : '') + '> Lieblingskarte (steht oben in der Vitrine)</label></fieldset>';
    }
    SG.openDlg({
      eyebrow: catOf(c.category).n, title: c.name, body: body,
      foot: mine ? '<button class="btn danger" type="button" id="scDel">Löschen</button><button class="btn ghost" type="button" data-close>Schließen</button><button class="btn" type="button" data-submit>Speichern</button>'
        : '<button class="btn danger" type="button" id="scReport">Melden</button><button class="btn" type="button" data-close>Schließen</button>',
      init: function (b) {
        onClose(); cleanup = spin(b);
        var t = b.querySelector('[data-sc-photo]'); if (t) t.addEventListener('click', function () { detail(id, front !== ph); });
        var del = document.getElementById('scDel'); if (del) del.addEventListener('click', function () { removeCard(c); });
        var rep = document.getElementById('scReport'); if (rep) rep.addEventListener('click', function () { reportDialog(c); });
      },
      submit: mine ? async function (b) {
        var qty = Math.round(+b.querySelector('#scQty').value);
        if (!(qty >= 1 && qty <= 999)) throw SG.userErr('Anzahl zwischen 1 und 999.');
        var patch = { qty: qty, variant: b.querySelector('#scVar').value, condition: b.querySelector('#scCond').value, favorite: b.querySelector('#scFav').checked };
        var lg = b.querySelector('#scLang');
        if (lg && lg.value !== (c.lang || 'de')) {
          patch.lang = lg.value;
          // Pokemon: Name, Setname und Bild in der neuen Sprache (gleiche Karte bei TCGdex); fehlt etwas, bleibt das Alte
          if (c.source === 'tcgdex') { try { var t = await SCScan.inLang(c.ref, lg.value); if (t) { if (t.name) patch.name = t.name; if (t.set_name) patch.set_name = t.set_name; if (t.image_url) patch.image_url = t.image_url; } } catch (x) {} }
        }
        var pr = b.querySelector('#scPrice');
        if (pr) { var v = pr.value.trim().replace(',', '.'); if (v && !(+v >= 0 && +v <= 100000)) throw SG.userErr('Preis zwischen 0 und 100.000 €.'); patch.manual_price = v ? Math.round(+v * 100) / 100 : null; }
        await Api.update('sc_cards', 'id=eq.' + c.id, patch);
        var variantChanged = patch.variant !== c.variant;
        Object.assign(c, patch); if (variantChanged) { c.price = null; c.price_on = null; }
        SG.setLocal('sc-me', st.data.me); SG.closeDlg(); SG.toast('Gespeichert.');
        if (variantChanged) refreshPrices();
      } : null
    });
  }
  function removeCard(c) {
    SG.openDlg({
      eyebrow: 'Sammlung', title: 'Karte löschen?', body: '<p>„' + esc(c.name) + '“' + (c.qty > 1 ? ' (alle ' + c.qty + ' Stück)' : '') + ' wird aus deiner Vitrine entfernt' + (c.photo_path ? ', dein Foto auch' : '') + '.</p>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn danger" type="button" data-submit>Löschen</button>',
      submit: async function () {
        await Api.remove('sc_cards', 'id=eq.' + c.id);
        if (c.photo_path) Api.removeFiles('sc-photos', [c.photo_path]).catch(function () {});
        var d = st.data.me; d.cards = d.cards.filter(function (x) { return x.id !== c.id; }); SG.setLocal('sc-me', d);
        SG.closeDlg(); SG.toast('Gelöscht.');
      }
    });
  }
  function reportDialog(c) {
    SG.openDlg({
      eyebrow: 'Melden', title: 'Karte melden',
      body: '<p>„' + esc(c.name) + '“ melden, z. B. bei einem unpassenden Foto oder wenn du Rechte an einem Bild hast. Die Meldung geht an Skeison, nicht an die Person.</p>' +
        '<div class="field"><label for="scWhy">Grund</label><textarea class="inp" id="scWhy" rows="4" maxlength="500" required autofocus></textarea></div>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>Melden</button>',
      submit: async function (b) {
        var r = b.querySelector('#scWhy').value.trim();
        if (r.length < 3) throw SG.userErr('Bitte kurz den Grund nennen.');
        try { await Api.rpc('sc_report', { p_card: c.id, p_reason: r }); }
        catch (e) { if (/too_many/.test(e.code)) throw SG.userErr('Heute sind schon genug Meldungen eingegangen. Bitte morgen noch einmal.'); throw e; }
        SG.closeDlg(); SG.toast('Danke, die Meldung ist eingegangen.');
      }
    });
  }

  // ---------------------------------------------------------------- Scan
  function candList(list) {
    if (!list.length) return '<p class="muted">Keine passende Karte gefunden.</p>';
    return '<div class="sc-cands">' + candItems(list, 0) + '</div>';
  }
  function candItems(list, from) {
    return list.map(function (c, i) {
      var u = c.thumb || (c.source === 'ygoprodeck' ? null : c.image_url);
      // data-ref/data-set: welche Karte (fuer Tests und den Scan-Pruefstand)
      return '<button type="button" class="sc-cand" data-cand="' + (i + from) + '" data-ref="' + esc(c.ref) + '" data-set="' + esc((c.set_id || '') + '/' + (c.number || '')) + '">' + (u ? '<img src="' + esc(u) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : noImg(c.source === 'ygoprodeck' && c.ref)) +
        '<span><b>' + esc(c.name) + '</b><small>' + esc([c.set_name, c.number].filter(Boolean).join(' · ')) + '</small>' + (c.energy ? '<small>Energie → Zähler</small>' : '') + '</span></button>';
    }).join('');
  }
  // Suchtreffer seitenweise: zuerst 40, dann "Mehr laden" (oder automatisch beim Scrollen ans Ende).
  // res.next() holt bei Scryfall/YGOPRODeck die naechste Seite der Quelle; TCGdex liefert alle auf einmal.
  var PAGE = 40;
  function pager(out, res, pick, keep) {
    keep = keep || function () { return true; };
    var all = res.filter(keep), next = res.next || null, shown = 0, busy = false;
    if (!all.length && !next) { out.innerHTML = candList([]); return; }
    out.innerHTML = '<p class="sc-count" aria-live="polite"></p><div class="sc-cands"></div><p class="sc-more"><button class="btn ghost" type="button" data-sc-more>Mehr laden</button></p>';
    var box = out.querySelector('.sc-cands'), btn = out.querySelector('[data-sc-more]'), cnt = out.querySelector('.sc-count');
    function update() {
      var rest = all.length - shown;
      cnt.textContent = shown < all.length || next ? shown + ' von ' + all.length + (next ? '+' : '') + ' Treffern' : all.length + ' Treffer';
      btn.hidden = !(rest > 0 || next);
      btn.disabled = false; btn.textContent = rest > 0 ? 'Mehr laden (' + rest + ' weitere' + (next ? ' und mehr' : '') + ')' : 'Weitere Treffer laden';
    }
    async function more() {
      if (busy || !out.isConnected) return; busy = true;
      try {
        while (shown >= all.length && next) {
          btn.disabled = true; btn.textContent = 'Lädt …';
          var r = await next(); next = r.next || null; r.filter(keep).forEach(function (x) { all.push(x); });
        }
        var end = Math.min(all.length, shown + PAGE);
        box.insertAdjacentHTML('beforeend', candItems(all.slice(shown, end), shown)); shown = end;
      } catch (e) { SG.toast(SG.errText(e).replace(/<[^>]+>/g, '')); }
      finally { busy = false; if (out.isConnected) update(); }
    }
    btn.addEventListener('click', more);
    box.addEventListener('click', function (e) { var x = e.target.closest('[data-cand]'); if (x) pick(all[+x.dataset.cand], x); });
    if ('IntersectionObserver' in window) {
      // erster Aufruf kommt sofort beim Beobachten: der zaehlt nicht, nachgeladen wird erst beim Scrollen
      var first = true, io = new IntersectionObserver(function (es) {
        if (!out.isConnected) return io.disconnect();
        if (first) { first = false; return; }
        if (es[0].isIntersecting && !btn.hidden && !busy) more();
      },
        { root: out.closest('.dlg-body'), rootMargin: '120px' });
      io.observe(btn);
    }
    more();
  }
  function scanDialog() {
    var cat = st.cat, stream = null, shot = null, live = false;
    var stop = function () { SCScan.stopCamera(stream); stream = null; };
    SG.openDlg({
      eyebrow: catOf(cat).n + ' · Scan', title: 'Karte scannen',
      body: '<div class="sc-cam"><video id="scVideo" playsinline muted></video><div class="sc-frame" id="scFrame"></div></div>' +
        '<p class="hint" id="scHint">Karte gerade in den Rahmen halten, gut beleuchtet, ohne Spiegelung. Gelesen wird die Kartennummer bzw. der Set-Code.</p>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" id="scShoot" disabled>Aufnehmen</button>',
      init: async function (b) {
        onClose(); cleanup = stop;
        var v = b.querySelector('#scVideo');
        try {
          stream = await SCScan.openCamera(v); live = true;
          var fr = b.querySelector('#scFrame'), g = SCScan.guide(v.videoWidth || 1280, v.videoHeight || 720);
          fr.style.cssText = 'left:' + (g.x / (v.videoWidth || 1280) * 100) + '%;top:' + (g.y / (v.videoHeight || 720) * 100) + '%;width:' + (g.w / (v.videoWidth || 1280) * 100) + '%;height:' + (g.h / (v.videoHeight || 720) * 100) + '%';
          var btn = document.getElementById('scShoot'); btn.disabled = false;
          btn.addEventListener('click', function () { shot = SCScan.capture(v); stop(); afterShot(cat, shot, live); });
          SCScan.ocrReady().catch(function () {});        // Texterkennung schon laden
        } catch (e) {
          b.querySelector('.sc-cam').outerHTML = '<div class="empty"><span class="em">📷</span><b>Keine Kamera</b>' +
            (e && e.name === 'NotAllowedError' ? 'Der Zugriff auf die Kamera wurde nicht erlaubt.' : 'Die Kamera ließ sich nicht öffnen.') +
            '<p><button class="btn" type="button" id="scToSearch">Von Hand suchen</button></p></div>';
          b.querySelector('#scToSearch').addEventListener('click', function () { searchDialog(); });
        }
      }
    });
  }
  // Treffer nach Bildaehnlichkeit mit dem Foto sortieren (kleine Vorschaubilder, schnell)
  async function rank(list, card, cat) {
    for (var i = 0; i < list.length && i < 12; i++) {
      if (!list[i].thumb) continue;
      try { list[i].sim = await SCScan.compare(card, list[i].thumb, cat); } catch (e) { /* ohne Bild hinten */ }
    }
    list.sort(function (a, b) { return (b.sim || 0) - (a.sim || 0); });
  }
  async function afterShot(cat, card, live) {
    var code = null, list = [], err = null;
    SG.openDlg({
      eyebrow: catOf(cat).n + ' · Scan', title: 'Karte erkennen',
      body: '<div class="sc-shot"><img id="scShot" alt="Aufgenommene Karte"></div><p class="hint" id="scStat">Lese Nummer …</p><div id="scRes"></div>',
      foot: '<button class="btn ghost" type="button" id="scAgain">Neu aufnehmen</button><button class="btn ghost" type="button" data-close>Abbrechen</button>',
      init: function (b) {
        b.querySelector('#scShot').src = card.toDataURL('image/jpeg', 0.8);
        document.getElementById('scAgain').addEventListener('click', function () { scanDialog(); });
      }
    });
    var body = document.getElementById('dlgBody');
    try { code = await SCScan.readCode(card, cat); } catch (e) { err = e; }
    var ocrHit = !!(code && (code.number || code.code));
    try { if (ocrHit) list = await SCScan.match(cat, code); } catch (e) { err = e; }
    await rank(list, card, cat);
    // Kein Treffer oder keiner gleicht dem Foto wie fuers Abzeichen noetig (Ziffer verlesen, z. B. 8 als 5): weitere Lesungen probieren
    var bestSim = list.length ? list[0].sim || 0 : 0;
    if (ocrHit && !err && (!list.length || (list[0].thumb && bestSim < SCScan.SCAN_MIN))) {
      try {
        var tried = [code.key].concat((code.alts || []).map(function (a) { return a.key; }));
        var code2 = await SCScan.readCode(card, cat, tried);
        if (code2.number || code2.code) {
          var more = await SCScan.match(cat, code2), have = {};
          list.forEach(function (c) { have[c.ref] = 1; });
          more = more.filter(function (c) { return !have[c.ref]; });
          await rank(more, card, cat);
          if (more.length && (!list.length || (more[0].sim || 0) > bestSim)) { list = more.concat(list); code = code2; }
        }
      } catch (e) { /* bei den ersten Treffern bleiben */ }
      // weiter keine aehnliche Karte: Lesungen mit verwechselten Ziffern; eine gilt nur, wenn ihre Karte dem Foto wie fuers Abzeichen gleicht
      try {
        var vs = (list.length ? list[0].sim || 0 : 0) < SCScan.SCAN_MIN ? await SCScan.variants(cat, code) : [];
        if (vs.length) body.querySelector('#scStat').textContent = 'Prüfe ähnliche Nummern …';
        for (var vi = 0; vi < vs.length && body.isConnected; vi++) {
          var vm = await SCScan.match1(cat, vs[vi]), seen = {};
          list.forEach(function (c) { seen[c.ref] = 1; });
          vm = vm.filter(function (c) { return !seen[c.ref]; });
          if (!vm.length) continue;
          await rank(vm, card, cat);
          if ((vm[0].sim || 0) >= SCScan.SCAN_MIN) { // nur bei klarer Aehnlichkeit, sonst bleibt die gelesene Nummer
            list = vm.concat(list);
            code = Object.assign({}, code, { number: vs[vi].number, total: vm[0].total || null });
          }
          if ((list[0].sim || 0) >= SCScan.SCAN_MIN) break;
        }
      } catch (e) { /* bei den bisherigen Treffern bleiben */ }
    }
    if (!body.isConnected) return;
    var label = !code ? '' : cat === 'yugioh' ? (code.code || '') : cat === 'magic' ? [code.set, code.number].filter(Boolean).join(' ') : [code.number, code.total].filter(Boolean).join('/') + (code.set ? ' ' + code.set : '');
    body.querySelector('#scStat').innerHTML = err && err.code === 'network' ? 'Keine Verbindung zu den Kartendaten.' :
      ocrHit ? 'Erkannt: <b>' + esc(label) + '</b>' + (list.length ? ' · ' + list.length + (list.length === 1 ? ' Treffer' : ' Treffer') : '') : 'Nummer nicht lesbar. Code eintippen oder nach Namen suchen.';
    var ph = { pokemon: 'z. B. 136/189', magic: 'z. B. ONE 100', yugioh: 'z. B. LOB-DE001' }[cat];
    body.querySelector('#scRes').innerHTML = (list.length ? '<p class="sc-q">Welche ist es?</p>' + candList(list) : '') +
      '<div class="field"><label for="scCode">Code ' + (ocrHit ? 'korrigieren' : 'eingeben') + ' oder Name</label><div class="inline"><input class="inp" id="scCode" placeholder="' + ph + '" value="' + esc(label) + '"><button class="btn ghost" type="button" id="scLook">Suchen</button></div>' +
      '<p class="hint">Mit geändertem Code oder Namen gibt es kein Abzeichen „Gescannt“.</p></div><div id="scRes2"></div>';
    var pickFrom = function (arr, viaOcr) {
      return function (e) {
        var x = e.target.closest('[data-cand]'); if (!x) return;
        confirmScan(cat, card, arr[+x.dataset.cand], live && viaOcr);
      };
    };
    var c1 = body.querySelector('#scRes .sc-cands'); if (c1) c1.addEventListener('click', pickFrom(list, true));
    var look = async function () {
      var q = body.querySelector('#scCode').value.trim(); if (!q) return;
      var out = body.querySelector('#scRes2'); out.innerHTML = '<p class="loading">Suche …</p>';
      var res = [];
      try {
        var p = SCScan.parseInput(cat, q);
        if (p && (p.number || p.code)) res = await SCScan.match(cat, p);
        if (!res.length) res = await SCScan.search(cat, q);
      } catch (e) { out.innerHTML = '<p class="err">' + SG.errText(e) + '</p>'; return; }
      pager(out, res, function (c) { confirmScan(cat, card, c, false); });
    };
    body.querySelector('#scLook').addEventListener('click', look);
    body.querySelector('#scCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); look(); } });
  }
  // Referenzbild fuer Vergleich und Ablage: Yu-Gi-Oh! ueber die Edge Function (selbst gespeichert, nicht verlinkt)
  async function refFor(c) {
    if (c.source === 'ygoprodeck') {
      var r = await Api.fn('sc-ref-image', { id: c.ref });
      c.image_url = 'sc-ref:' + r.path; return Api.publicUrl('sc-ref', r.path);
    }
    if (c.source === 'tcgdex') return c.image_url ? c.image_url + '/high.webp' : null;
    return c.image_url;
  }
  async function confirmScan(cat, shot, cand, viaOcr) {
    SG.openDlg({ eyebrow: catOf(cat).n + ' · Scan', title: 'Vergleiche Bild …', body: '<p class="loading">Lade Kartendaten und vergleiche dein Foto mit dem Datenbankbild …</p>' });
    var c = null, score = null, ref = null, note = '';
    try {
      c = await SCScan.full(cand);
      ref = await refFor(c);
      if (ref) score = await SCScan.compare(shot, ref, cat);
    } catch (e) { if (!c) { SG.openDlg({ eyebrow: 'Scan', title: 'Das hat nicht geklappt', body: '<p class="err">' + SG.errText(e) + '</p>', foot: '<button class="btn" type="button" data-close>Schließen</button>' }); return; } }
    var badge = !!(viaOcr && score != null && score >= SCScan.SCAN_MIN);
    if (!viaOcr) note = 'Von Hand gewählt: ohne Abzeichen „Gescannt“.';
    else if (score == null) note = 'Kein Datenbankbild zum Vergleichen: ohne Abzeichen.';
    else if (!badge) note = 'Bildvergleich ' + Math.round(score * 100) + ' % (nötig ' + Math.round(SCScan.SCAN_MIN * 100) + ' %): wird ohne Abzeichen gespeichert. Tipp: gerader halten, weniger Spiegelung.';
    else note = 'Bildvergleich ' + Math.round(score * 100) + ' %: Abzeichen „Gescannt“.';
    if (c.energy) return energyConfirm(c);
    var vars = VARIANTS[cat];
    SG.openDlg({
      eyebrow: catOf(cat).n + ' · Scan', title: c.name,
      body: '<div class="sc-pair"><figure><img src="' + shot.toDataURL('image/jpeg', 0.8) + '" alt=""><figcaption>Dein Foto</figcaption></figure>' +
        '<figure>' + (ref ? '<img src="' + esc(ref) + '" alt="" referrerpolicy="no-referrer">' : '<span class="sc-noimg">🂠</span>') + '<figcaption>' + esc([c.set_name, c.number].filter(Boolean).join(' · ')) + '</figcaption></figure></div>' +
        '<p class="' + (badge ? 'sc-badge-line' : 'hint') + '">' + (badge ? '<span class="sc-scanned">Gescannt</span> ' : '') + esc(note) + '</p>' +
        '<div class="sc-2"><div class="field"><label for="scVar">Variante</label><select class="inp" id="scVar">' + vars.map(function (v) { return '<option value="' + v + '">' + VNAME[v] + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="scQty">Anzahl</label><input class="inp" id="scQty" type="number" min="1" max="999" value="1"></div></div>' +
        '<label class="check"><input type="checkbox" id="scKeep" checked> Mein Foto speichern (privat, sichtbar wie die Vitrine)</label>',
      foot: '<button class="btn ghost" type="button" id="scBack">Andere Karte</button><button class="btn" type="button" data-submit>In die Vitrine</button>',
      init: function () { document.getElementById('scBack').addEventListener('click', function () { afterShot(cat, shot, viaOcr); }); },
      submit: async function (b) {
        var qty = Math.round(+b.querySelector('#scQty').value);
        if (!(qty >= 1 && qty <= 999)) throw SG.userErr('Anzahl zwischen 1 und 999.');
        var keep = b.querySelector('#scKeep').checked || badge;     // Abzeichen braucht das Foto
        await saveCard(cat, c, { variant: b.querySelector('#scVar').value, qty: qty, shot: keep ? shot : null, scanned: badge, score: score });
      }
    });
    if (badge) { var k = document.getElementById('scKeep'); k.checked = true; k.disabled = true; k.parentNode.insertAdjacentHTML('beforeend', ' <small class="muted">(nötig fürs Abzeichen)</small>'); }
  }
  function energyConfirm(c) {
    var r0 = c.energy.special ? 'special' : 'normal';
    SG.openDlg({
      eyebrow: 'Pokémon · Energie', title: 'Energie zählen',
      body: '<p class="sc-eline">' + energySvg(c.energy.etype, 40) + '<span>Energiekarten werden nicht als Karten gezeigt, sondern gezählt: <b>' + esc((ETYPES.filter(function (t) { return t[0] === c.energy.etype; })[0] || ETYPES[9])[1]) + '</b>.</span></p>' +
        '<div class="sc-2"><div class="field"><label for="scER">Seltenheit</label><select class="inp" id="scER">' + ERAR.map(function (r) { return '<option value="' + r[0] + '"' + (r[0] === r0 ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="scEN">Anzahl</label><input class="inp" id="scEN" type="number" min="1" max="999" value="1"></div></div>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>Hinzuzählen</button>',
      submit: async function (b) {
        var n = Math.round(+b.querySelector('#scEN').value); if (!(n >= 1 && n <= 999)) throw SG.userErr('Anzahl zwischen 1 und 999.');
        var r = b.querySelector('#scER').value, cnt = await Api.rpc('sc_energy_add', { p_type: c.energy.etype, p_rarity: r, p_delta: n });
        var d = st.data.me, row = (d.energy || []).filter(function (x) { return x.etype === c.energy.etype && x.rarity === r; })[0];
        if (row) row.count = cnt; else d.energy = (d.energy || []).concat([{ etype: c.energy.etype, rarity: r, count: cnt }]);
        SG.setLocal('sc-me', d); st.cat = 'pokemon'; SG.closeDlg(); SG.toast('Energie gezählt: ' + cnt + '.');
      }
    });
  }
  function toBlob(canvas) { return new Promise(function (ok) { canvas.toBlob(ok, 'image/jpeg', 0.85); }); }
  async function saveCard(cat, c, o) {
    var id = uuid(), me = Api.user.id, path = null;
    if (o.shot) { path = me + '/' + id + '.jpg'; await Api.upload('sc-photos', path, await toBlob(o.shot)); }
    var row = { id: id, category: cat, source: c.source, ref: c.ref, lang: c.lang || 'de', name: c.name, set_id: c.set_id || null, set_name: c.set_name || null,
      number: c.number || null, rarity: c.rarity || null, artist: c.artist || null, image_url: c.image_url || null, photo_path: path, variant: o.variant, qty: o.qty,
      scanned: !!o.scanned, scan_score: o.score == null ? null : Math.round(o.score * 1000) / 1000, scanned_at: o.scanned ? new Date().toISOString() : null };
    try { await Api.insert('sc_cards', [row]); }
    catch (e) { if (path) Api.removeFiles('sc-photos', [path]).catch(function () {}); throw e; }
    var d = st.data.me || { cards: [], energy: [], showcases: [], mine: true };
    row.price = null; row.price_on = null; row.favorite = false; row.condition = 'nm'; row.created_at = new Date().toISOString();
    d.cards.push(row); SG.setLocal('sc-me', d);
    if (path) await signPhotos({ cards: [row] });
    st.cat = cat; SG.closeDlg(); SG.toast(o.scanned ? 'Gescannt und in die Vitrine gelegt.' : 'In die Vitrine gelegt.');
    refreshPrices();
  }

  // ---------------------------------------------------------------- Von Hand
  function searchDialog() {
    var cat = st.cat, res = [];
    var ph = { pokemon: 'Name oder 136/189', magic: 'Name oder ONE 100', yugioh: 'Name oder LOB-DE001' }[cat];
    SG.openDlg({
      eyebrow: catOf(cat).n, title: 'Karte suchen',
      body: '<div class="field"><label for="scQ">Name oder Code</label><div class="inline"><input class="inp" id="scQ" placeholder="' + ph + '" autofocus><button class="btn" type="button" id="scGo">Suchen</button></div>' +
        '<p class="hint">Von Hand eingetragene Karten bekommen kein Abzeichen „Gescannt“.</p></div><div id="scOut"></div>',
      foot: '<button class="btn ghost" type="button" data-close>Schließen</button>',
      init: function (b) {
        var go = async function () {
          var q = b.querySelector('#scQ').value.trim(), out = b.querySelector('#scOut'); if (q.length < 2) return;
          out.innerHTML = '<p class="loading">Suche …</p>';
          try {
            var p = SCScan.parseInput(cat, q); res = [];
            if (p && (p.number || p.code)) res = await SCScan.match(cat, p);
            if (!res.length) res = await SCScan.search(cat, q);
          } catch (e) { out.innerHTML = '<p class="err">' + SG.errText(e) + '</p>'; return; }
          pager(out, res, async function (cand, x) {
            x.disabled = true;
            try { var c = await SCScan.full(cand); if (c.source === 'ygoprodeck') await refFor(c); manualConfirm(cat, c); }
            catch (er) { x.disabled = false; SG.toast(SG.errText(er).replace(/<[^>]+>/g, '')); }
          }, function (x) { return !/r(ü|ue)ckseite|card back/i.test(x.name); });
        };
        b.querySelector('#scGo').addEventListener('click', go);
        b.querySelector('#scQ').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      }
    });
  }
  function manualConfirm(cat, c) {
    if (c.energy) return energyConfirm(c);
    var u = c.source === 'tcgdex' && c.image_url ? c.image_url + '/low.webp' : c.image_url && c.image_url.indexOf('sc-ref:') === 0 ? Api.publicUrl('sc-ref', c.image_url.slice(7)) : c.image_url;
    SG.openDlg({
      eyebrow: catOf(cat).n, title: c.name,
      body: '<div class="sc-one">' + (u ? '<img src="' + esc(u) + '" alt="" referrerpolicy="no-referrer">' : '') + '<p>' + esc([c.set_name, c.number, c.rarity].filter(Boolean).join(' · ')) + '</p></div>' +
        '<div class="sc-2"><div class="field"><label for="scVar">Variante</label><select class="inp" id="scVar">' + VARIANTS[cat].map(function (v) { return '<option value="' + v + '">' + VNAME[v] + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="scQty">Anzahl</label><input class="inp" id="scQty" type="number" min="1" max="999" value="1"></div></div>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>In die Vitrine</button>',
      submit: async function (b) {
        var qty = Math.round(+b.querySelector('#scQty').value); if (!(qty >= 1 && qty <= 999)) throw SG.userErr('Anzahl zwischen 1 und 999.');
        await saveCard(cat, c, { variant: b.querySelector('#scVar').value, qty: qty, shot: null, scanned: false, score: null });
      }
    });
  }
  // Uno und Sonstige: Foto (Kamera oder Datei) und Name, Preis optional
  function manualDialog() {
    var img = null;
    SG.openDlg({
      eyebrow: 'Uno & Sonstige', title: 'Karte eintragen',
      body: '<div class="field"><label for="scName">Name</label><input class="inp" id="scName" maxlength="120" required autofocus></div>' +
        '<div class="field"><label for="scSet">Spiel oder Serie (optional)</label><input class="inp" id="scSet" maxlength="120" placeholder="z. B. Uno Flip"></div>' +
        '<div class="field"><label for="scFile">Foto</label><input class="inp" id="scFile" type="file" accept="image/*" capture="environment"></div><div class="sc-one" id="scPrev"></div>' +
        '<div class="sc-2"><div class="field"><label for="scQty">Anzahl</label><input class="inp" id="scQty" type="number" min="1" max="999" value="1"></div>' +
        '<div class="field"><label for="scPrice">Eigener Preis in € (optional)</label><input class="inp" id="scPrice" type="text" inputmode="decimal" autocomplete="off"></div></div>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>In die Vitrine</button>',
      init: function (b) {
        b.querySelector('#scFile').addEventListener('change', function (e) {
          var f = e.target.files && e.target.files[0]; if (!f) return;
          var i = new Image(); i.onload = function () { img = SCScan.fromImage(i); URL.revokeObjectURL(i.src); b.querySelector('#scPrev').innerHTML = '<img src="' + img.toDataURL('image/jpeg', 0.8) + '" alt="Vorschau">'; };
          i.src = URL.createObjectURL(f);
        });
      },
      submit: async function (b) {
        var name = b.querySelector('#scName').value.trim(); if (!name) throw SG.userErr('Bitte einen Namen eingeben.');
        var qty = Math.round(+b.querySelector('#scQty').value); if (!(qty >= 1 && qty <= 999)) throw SG.userErr('Anzahl zwischen 1 und 999.');
        var pv = b.querySelector('#scPrice').value.trim().replace(',', '.'); if (pv && !(+pv >= 0 && +pv <= 100000)) throw SG.userErr('Preis zwischen 0 und 100.000 €.');
        var id = uuid(), path = null, me = Api.user.id;
        if (img) { path = me + '/' + id + '.jpg'; await Api.upload('sc-photos', path, await toBlob(img)); }
        var row = { id: id, category: 'other', source: 'manual', ref: null, name: name, set_name: b.querySelector('#scSet').value.trim() || null, photo_path: path, qty: qty,
          manual_price: pv ? Math.round(+pv * 100) / 100 : null };
        try { await Api.insert('sc_cards', [row]); } catch (e) { if (path) Api.removeFiles('sc-photos', [path]).catch(function () {}); throw e; }
        Object.assign(row, { variant: 'normal', condition: 'nm', favorite: false, scanned: false, lang: 'de', created_at: new Date().toISOString() });
        st.data.me.cards.push(row); SG.setLocal('sc-me', st.data.me); if (path) await signPhotos({ cards: [row] });
        SG.closeDlg(); SG.toast('In die Vitrine gelegt.');
      }
    });
  }

  window.Sammlung = {
    init: function (sg) { SG = sg; sg.onDlgClose(onClose); document.addEventListener('input', onFind); lazyYgo(); },
    render: render, click: click, change: change,
    // Fuer das Hub-Profil: Lieblingskarten anderer als 3D-Karten (Fotos ueber signierte Adressen, nur wenn freigegeben)
    showcase: async function (cards) {
      await signPhotos({ cards: cards });
      return cards.map(function (c) {
        var ref = refUrl(c, true), front = ref || photoUrl(c);
        return '<figure class="sc-mini">' + card3d(c, front, !(c.source === 'scryfall' && front === ref)) + '<figcaption>' + esc(c.name) + (c.set_name ? '<small>' + esc(c.set_name) + (c.number ? ' · ' + esc(c.number) : '') + '</small>' : '') + '</figcaption></figure>';
      }).join('');
    },
    spinAll: function (root) { var offs = Array.prototype.map.call(root.querySelectorAll('.sc-mini'), function (f) { return spin(f); }); return function () { offs.forEach(function (f) { f(); }); }; },
    reset: function () { st = { owner: null, cat: 'pokemon', data: {}, err: {}, loading: {}, photos: {}, people: null, pricing: false, tried: {} }; }
  };
})();
