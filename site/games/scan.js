// Skeison Games, Sammlung: Kamera, Texterkennung (Tesseract.js, liegt in vendor/tesseract), Abgleich mit den
// Kartendatenbanken und Bildvergleich. Nur Werkzeuge, die Oberflaeche steht in sammlung.js.
//
// Quellen und ihre Regeln:
// - Pokemon: TCGdex (api.tcgdex.net, Deutsch bevorzugt). Preise: pricing.cardmarket (trend / trend-holo).
// - Magic: Scryfall (api.scryfall.com): mindestens 100 ms zwischen Anfragen, Antworten werden zwischengespeichert,
//   Bilder unveraendert mit Illustrator. Preise: prices.eur / eur_foil (bei deutschen Drucken oft leer -> englischer Druck).
// - Yu-Gi-Oh!: YGOPRODeck (db.ygoprodeck.com): hoechstens 20 Anfragen je Sekunde, Bilder NICHT verlinken -> Edge Function
//   sc-ref-image legt sie im Bucket sc-ref ab. Preis: card_prices[0].cardmarket_price (guenstigster Druck).
// Der Bildvergleich (perceptual hash, DCT 8x8 aus 32x32) laeuft auf dem Geraet; Aehnlichkeit = 1 - Hamming/64.
(function () {
  'use strict';
  var BASE = (document.currentScript && document.currentScript.src || location.href).replace(/[^/]*$/, '');
  var TESS = BASE + 'vendor/tesseract/';
  var CARD_W = 630, CARD_H = 880;          // Seitenverhaeltnis 63 x 88 mm
  var SCAN_MIN = 0.8;                       // Bildvergleich ab dem das Abzeichen "Gescannt" vergeben wird

  // ---------------------------------------------------------------- Abrufe mit Abstand und Zwischenspeicher
  var GAP = { 'api.tcgdex.net': 60, 'api.scryfall.com': 110, 'db.ygoprodeck.com': 80 };
  var last = {}, chain = {};
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function cacheGet(url, maxAge) {
    try { var c = JSON.parse(localStorage.getItem('sc-api:' + url)); if (c && Date.now() - c.t < maxAge) return c.d; } catch (e) {}
    return undefined;
  }
  function cachePut(url, d) {
    try { localStorage.setItem('sc-api:' + url, JSON.stringify({ t: Date.now(), d: d })); }
    catch (e) { try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('sc-api:') === 0) localStorage.removeItem(k); }); } catch (x) {} }
  }
  // maxAge: wie lange eine Antwort gilt (Kartendaten 7 Tage, Preise 20 Stunden); 404 -> null
  function getJSON(url, maxAge) {
    maxAge = maxAge == null ? 7 * 864e5 : maxAge;
    var hit = cacheGet(url, maxAge); if (hit !== undefined) return Promise.resolve(hit);
    var host = new URL(url).host, gap = GAP[host] || 100;
    var run = (chain[host] || Promise.resolve()).then(async function () {
      var since = Date.now() - (last[host] || 0); if (since < gap) await wait(gap - since);
      last[host] = Date.now();
      var r;
      try { r = await fetch(url, { headers: { Accept: 'application/json' } }); } catch (e) { var n = new Error('network'); n.code = 'network'; throw n; }
      if (r.status === 404 || r.status === 400) { cachePut(url, null); return null; }
      if (r.status === 429) { await wait(1000); r = await fetch(url, { headers: { Accept: 'application/json' } }); }
      if (!r.ok) { var e2 = new Error('source_' + r.status); e2.code = 'source'; throw e2; }
      var d = await r.json(); cachePut(url, d); return d;
    });
    chain[host] = run.catch(function () {});
    return run;
  }

  // ---------------------------------------------------------------- Kamera
  // In der Android-App (window.GamesNative) zuerst die Android-Berechtigung holen, sonst scheitert getUserMedia sofort
  function nativeCamera() {
    if (!window.GamesNative) return Promise.resolve(true);
    return new Promise(function (ok) {
      var done = false, fin = function (v) { if (!done) { done = true; window.SGCamera = null; ok(v); } };
      window.SGCamera = fin; setTimeout(function () { fin(true); }, 30000);
      try { window.GamesNative.postMessage(JSON.stringify({ t: 'camera' })); } catch (e) { fin(true); }
    });
  }
  async function openCamera(video) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { var e = new Error('no_camera'); e.code = 'no_camera'; throw e; }
    if (!(await nativeCamera())) { var d = new Error('denied'); d.name = 'NotAllowedError'; throw d; }
    var stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    video.muted = true; video.setAttribute('muted', ''); video.setAttribute('playsinline', ''); video.setAttribute('autoplay', '');
    video.srcObject = stream;
    await video.play().catch(function () {});
    if (!video.videoWidth) await new Promise(function (r) { video.onloadedmetadata = r; setTimeout(r, 3000); });
    return stream;
  }
  function stopCamera(stream) { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); }
  // Rahmen (Kartenformat) mittig im Videobild: 78 % der Hoehe bzw. hoechstens 90 % der Breite
  function guide(vw, vh) {
    var h = vh * 0.78, w = h * 63 / 88;
    if (w > vw * 0.9) { w = vw * 0.9; h = w * 88 / 63; }
    return { x: (vw - w) / 2, y: (vh - h) / 2, w: w, h: h };
  }
  // Ausschnitt im Rahmen auf 630 x 880 bringen; danach die Kartenkanten suchen und gerade zuschneiden
  function capture(video) {
    var g = guide(video.videoWidth, video.videoHeight), c = document.createElement('canvas');
    // etwas Rand mitnehmen, damit die Kantensuche Platz hat
    var mx = g.w * 0.06, my = g.h * 0.06;
    c.width = CARD_W; c.height = CARD_H;
    var big = document.createElement('canvas'); big.width = Math.round(CARD_W * 1.12); big.height = Math.round(CARD_H * 1.12);
    big.getContext('2d').drawImage(video, g.x - mx, g.y - my, g.w + 2 * mx, g.h + 2 * my, 0, 0, big.width, big.height);
    var r = findCard(big);
    c.getContext('2d').drawImage(big, r.x, r.y, r.w, r.h, 0, 0, CARD_W, CARD_H);
    return c;
  }
  // Kartenkanten: staerkster Helligkeitssprung in den aeusseren Streifen (Spalten- und Zeilensummen)
  function findCard(cv) {
    var w = cv.width, h = cv.height, d = cv.getContext('2d').getImageData(0, 0, w, h).data;
    var col = new Float32Array(w), row = new Float32Array(h), lum = function (i) { return d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; };
    for (var y = 1; y < h; y++) for (var x = 1; x < w; x++) {
      var i = (y * w + x) * 4, l = lum(i);
      col[x] += Math.abs(l - lum(i - 4)); row[y] += Math.abs(l - lum(i - w * 4));
    }
    var peak = function (arr, a, b) { var best = a, v = -1; for (var k = a; k < b; k++) if (arr[k] > v) { v = arr[k]; best = k; } return { k: best, v: v }; };
    var mean = function (arr) { var s = 0; for (var k = 0; k < arr.length; k++) s += arr[k]; return s / arr.length; };
    var mc = mean(col), mr = mean(row);
    var L = peak(col, 2, Math.round(w * 0.14)), R = peak(col, Math.round(w * 0.86), w - 2);
    var T = peak(row, 2, Math.round(h * 0.14)), B = peak(row, Math.round(h * 0.86), h - 2);
    // Nur uebernehmen, wenn die Kanten deutlich sind und das Format ungefaehr passt; sonst der Rahmen selbst
    var fx = w * 0.06 / 1.12, fy = h * 0.06 / 1.12, fb = { x: fx, y: fy, w: w - 2 * fx, h: h - 2 * fy };
    if (L.v < mc * 2.2 || R.v < mc * 2.2 || T.v < mr * 2.2 || B.v < mr * 2.2) return fb;
    var r = { x: L.k, y: T.k, w: R.k - L.k, h: B.k - T.k }, ratio = r.w / r.h;
    return ratio > 0.66 && ratio < 0.78 && r.w > w * 0.7 ? r : fb;
  }
  function fromImage(img) {
    var c = document.createElement('canvas'); c.width = CARD_W; c.height = CARD_H;
    c.getContext('2d').drawImage(img, 0, 0, CARD_W, CARD_H); return c;
  }

  // ---------------------------------------------------------------- Texterkennung
  var worker = null, loading = null;
  function loadScript(src) {
    return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('ocr_load')); }; document.head.appendChild(s); });
  }
  function ocrReady() {
    if (worker) return Promise.resolve(worker);
    if (!loading) loading = (async function () {
      if (!window.Tesseract) await loadScript(TESS + 'tesseract.min.js');
      worker = await Tesseract.createWorker('eng', 1, {
        workerPath: TESS + 'worker.min.js', corePath: TESS + 'core', langPath: TESS + 'lang', gzip: true, workerBlobURL: false, cacheMethod: 'none'
      });
      await worker.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-. ', preserve_interword_spaces: '1' });
      return worker;
    })().catch(function (e) { loading = null; throw e; });
    return loading;
  }
  // Bereich ausschneiden und vergroessern. Modus: gray (Graustufen mit Kontrastdehnung), otsu (zusaetzlich schwarz/weiss
  // nach Otsu), plain (Farbbild unveraendert, bei Yu-Gi-Oh! besser); invert fuer helle Schrift auf dunklem Grund
  function prep(card, r, o) {
    var sx = r[0] * CARD_W, sy = r[1] * CARD_H, sw = (r[2] - r[0]) * CARD_W, sh = (r[3] - r[1]) * CARD_H;
    var c = document.createElement('canvas'); c.width = Math.round(sw * o.s); c.height = Math.round(sh * o.s);
    var x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(card, sx, sy, sw, sh, 0, 0, c.width, c.height);
    if (o.m === 'plain') return c;
    var im = x.getImageData(0, 0, c.width, c.height), d = im.data, lo = 255, hi = 0, i, l, hist = new Array(256).fill(0);
    for (i = 0; i < d.length; i += 4) { l = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = l; if (l < lo) lo = l; if (l > hi) hi = l; }
    var span = Math.max(1, hi - lo);
    for (i = 0; i < d.length; i += 4) { l = (d[i] - lo) * 255 / span; if (o.inv) l = 255 - l; d[i] = l; hist[Math.round(l)]++; }
    var th = -1;
    if (o.m === 'otsu') {
      var tot = d.length / 4, sum = 0, sB = 0, wB = 0, best = 0;
      for (i = 0; i < 256; i++) sum += i * hist[i];
      for (i = 0; i < 256; i++) {
        wB += hist[i]; if (!wB) continue; var wF = tot - wB; if (!wF) break;
        sB += i * hist[i]; var mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
        if (v > best) { best = v; th = i; }
      }
    }
    for (i = 0; i < d.length; i += 4) { l = th < 0 ? d[i] : d[i] > th ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = l; }
    x.putImageData(im, 0, 0); return c;
  }
  // Durchgaenge je Kartenart: Bereich (Anteile der Karte x0, y0, x1, y1), Seitenmodus psm (6 Block, 7 Zeile), Groesse s,
  // Modus m, invert. Reihenfolge nach Trefferquote in Versuchen mit verrauschten 1080p-Bildern (siehe Bericht Phase 3).
  var PASSES = {
    // Nummer unten links (neuere Karten) bzw. unten rechts (aeltere); Block-Modus liest die kursiven Ziffern am besten
    pokemon: [
      { r: [0.0, 0.875, 0.62, 0.985], psm: '6', s: 3.5, m: 'gray' },
      { r: [0.0, 0.86, 1.0, 0.99], psm: '6', s: 3, m: 'otsu' },
      { r: [0.0, 0.915, 0.5, 0.985], psm: '6', s: 2.4, m: 'gray' },
      { r: [0.38, 0.875, 1.0, 0.985], psm: '6', s: 3.5, m: 'gray' },
      { r: [0.0, 0.86, 1.0, 0.99], psm: '6', s: 2.4, m: 'gray' },
      { r: [0.0, 0.875, 0.62, 0.985], psm: '6', s: 3.5, m: 'gray', inv: true },
      { r: [0.38, 0.875, 1.0, 0.985], psm: '6', s: 3.5, m: 'gray', inv: true }
    ],
    // Nummer und Set links unten (neuere Rahmen in einer Zeile, aeltere in zwei Zeilen), helle Schrift auf Schwarz
    magic: [
      { r: [0.02, 0.925, 0.5, 0.995], psm: '6', s: 2.4, m: 'gray', inv: true },
      { r: [0.02, 0.925, 0.5, 0.995], psm: '6', s: 2.4, m: 'gray' },
      { r: [0.02, 0.9, 0.62, 0.995], psm: '6', s: 2.4, m: 'gray', inv: true },
      { r: [0.02, 0.9, 0.62, 0.995], psm: '6', s: 2.4, m: 'gray' }
    ],
    // Set-Code rechts unter dem Bild (z. B. LOB-DE001); eng schneiden, sonst stoeren Bildrand und Textkasten
    yugioh: [
      { r: [0.6, 0.7, 0.97, 0.745], psm: '7', s: 4, m: 'plain' },
      { r: [0.6, 0.7, 0.97, 0.745], psm: '7', s: 4, m: 'gray' },
      { r: [0.66, 0.705, 0.94, 0.742], psm: '7', s: 4, m: 'plain' },
      { r: [0.66, 0.705, 0.94, 0.742], psm: '7', s: 4, m: 'gray' },
      { r: [0.55, 0.69, 0.99, 0.76], psm: '6', s: 4, m: 'plain' },
      { r: [0.55, 0.69, 0.99, 0.76], psm: '6', s: 4, m: 'gray' }
    ]
  };
  function clean(s) { return String(s || '').toUpperCase().replace(/[|\\]/g, '/').replace(/\s+/g, ' ').trim(); }
  // O und I in Zahlen sind meist 0 und 1
  function digits(s) { return s.replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2'); }
  function parse(cat, text) {
    var t = clean(text), m;
    if (cat === 'pokemon') {
      m = /([0-9OIL]{1,3})\s*\/\s*([0-9OIL]{2,3})/.exec(t);
      var abbr = /\b([A-Z]{3})\s+(?:DE|EN|FR|IT|ES)\b/.exec(t);
      if (!m) {
        // Schraegstrich nicht erkannt ("136189", "028202"): 6 Ziffern = 3/3, 5 Ziffern = 2/3
        var run = /(?:^|[^0-9])([0-9]{5,6})(?:[^0-9]|$)/.exec(t);
        if (!run) return null;
        var cut = run[1].length - 3;
        return { number: run[1].slice(0, cut), total: run[1].slice(cut), set: abbr ? abbr[1] : null, raw: t, guessed: true };
      }
      return { number: digits(m[1]), total: digits(m[2]), set: abbr ? abbr[1] : null, raw: t };
    }
    if (cat === 'magic') {
      var set = /\b([A-Z0-9]{3,5})\s*[.\-•·]?\s*(?:EN|DE|FR|IT|ES|JA)\b/.exec(t);
      var num = /\b([0-9OIL]{1,4})\s*(?:\/\s*[0-9]{1,4})?\s*[CURMLST]?\b/.exec(t.replace(set ? set[0] : '', ' '));
      if (!set && !num) return null;
      return { number: num ? String(+digits(num[1])) : null, set: set ? set[1] : null, raw: t };
    }
    if (cat === 'yugioh') {
      // Sprachkuerzel aus zwei Buchstaben, danach drei Ziffern (O/Q/D werden oft fuer 0 gelesen, gelegentlich doppelt)
      m = /([A-Z0-9]{2,5})\s*-\s*(EN|DE|FR|IT|ES|PT|SP|JP|KR|E|G)?\s*([0-9OQDIL]{3,4})\b/.exec(t);
      if (!m) return null;
      var n3 = digits(m[3]); if (n3.length === 4) n3 = n3.slice(1);
      var lg = m[2] && m[2].length === 2 ? m[2] : m[2] === 'G' ? 'DE' : 'EN';
      return { set: m[1], lang: lg, number: n3, code: m[1] + '-' + lg + n3, raw: t };
    }
    return null;
  }
  // Eingabe von Hand: wie gelesen, bei Magic zusaetzlich "DOM 168" oder "dom/168"
  function parseInput(cat, q) {
    if (cat === 'magic') {
      var m = /^\s*([A-Za-z0-9]{3,5})\s*[ \/#-]\s*([0-9]{1,4}[a-z]?)\s*$/.exec(q);
      if (m) return { set: m[1].toUpperCase(), number: String(+m[2].replace(/[a-z]$/, '')) + (m[2].match(/[a-z]$/) || [''])[0], raw: q };
    }
    var p = parse(cat, q); return p && p.guessed ? null : p;
  }
  // Mehrere Durchgaenge (Bereiche, normal/invertiert); einzelne Lesungen verwechseln Ziffern (8/6/5/3), daher wird
  // abgestimmt: sobald dieselbe Lesung zweimal kommt, gilt sie; sonst die erste. Andere Lesungen stehen in alts.
  function keyOf(p) { return [p.set || '', p.number || '', p.total || '', p.code || ''].join('|'); }
  async function readCode(card, cat) {
    var w = await ocrReady(), passes = PASSES[cat] || [], tried = [], seen = [], count = {};
    for (var i = 0; i < passes.length; i++) {
      var o = passes[i];
      await w.setParameters({ tessedit_pageseg_mode: o.psm });
      var res = await w.recognize(prep(card, o.r, o)), txt = clean(res.data.text);
      tried.push(txt);
      var p = parse(cat, txt);
      if (!(p && p.number && (cat !== 'magic' || p.set))) continue;
      var k = keyOf(p);
      if (!count[k]) { count[k] = 0; seen.push(p); }
      if (++count[k] >= 2) return withAlts(p, seen);
    }
    if (seen.length) return withAlts(seen[0], seen);
    return { number: null, set: null, raw: tried.filter(Boolean).join(' | ') };
  }
  function withAlts(p, seen) { var k = keyOf(p); p.alts = seen.filter(function (x) { return keyOf(x) !== k; }).slice(0, 2); return p; }

  // ---------------------------------------------------------------- Kartendatenbanken
  var TCG = 'https://api.tcgdex.net/v2/', SCRY = 'https://api.scryfall.com/', YGO = 'https://db.ygoprodeck.com/api/v7/';
  function tcgImg(base, q) { return base ? base + '/' + (q || 'low') + '.webp' : null; }
  function tcgSetOf(id) { return id.slice(0, id.lastIndexOf('-')); }
  // Digitale Pocket-Sets (A1, A2, P-A ...) gehoeren nicht in eine Sammlung echter Karten
  function realSet(id) { return !/^(A\d|P-A|B\d)/.test(id); }
  async function tcgSets(lang) {
    var list = await getJSON(TCG + lang + '/sets'); var m = {};
    (list || []).forEach(function (s) { m[s.id] = s; }); return m;
  }
  function fromTcg(c, lang) {
    var setId = c.set ? c.set.id : tcgSetOf(c.id);
    return { source: 'tcgdex', ref: c.id, lang: lang, name: c.name, set_id: setId, set_name: c.set ? c.set.name : null, number: c.localId,
      rarity: c.rarity || null, artist: c.illustrator || null, image_url: c.image || null, energy: c.category === 'Energie' ? energyOf(c) : null,
      variants: c.variants || null, thumb: tcgImg(c.image) };
  }
  // Pokemon nach Nummer (+ Gesamtzahl, Set-Kuerzel): Kandidaten aus allen Sets mit dieser Nummer
  async function tcgByNumber(p) {
    var out = [];
    for (var li = 0; li < 2 && !out.length; li++) {
      var lang = li ? 'en' : 'de', ids = [String(+p.number), p.number.padStart(3, '0')].filter(function (x, i, a) { return a.indexOf(x) === i; });
      var sets = await tcgSets(lang), seen = {};
      for (var k = 0; k < ids.length; k++) {
        var list = await getJSON(TCG + lang + '/cards?localId=' + encodeURIComponent(ids[k])) || [];
        list.forEach(function (c) {
          var sid = tcgSetOf(c.id), s = sets[sid];
          if (seen[c.id] || !realSet(sid) || !s) return; seen[c.id] = 1;
          var cnt = s.cardCount || {};
          if (p.total && +p.total !== cnt.official && +p.total !== cnt.total) return;
          out.push({ id: c.id, lang: lang, s: s });
        });
      }
      // Set-Kuerzel (z. B. SVI) aus den Set-Details vergleichen und nach vorn sortieren
      if (p.set && out.length > 1) {
        for (var j = 0; j < out.length && j < 12; j++) {
          var det = await getJSON(TCG + lang + '/sets/' + out[j].s.id);
          out[j].abbr = det && det.abbreviation && det.abbreviation.official;
        }
        out.sort(function (a, b) { return (b.abbr === p.set) - (a.abbr === p.set); });
      }
    }
    var cards = [];
    for (var i = 0; i < out.length && i < 8; i++) { var c = await getJSON(TCG + out[i].lang + '/cards/' + out[i].id); if (c) cards.push(fromTcg(c, out[i].lang)); }
    return cards;
  }
  async function tcgSearch(q) {
    var list = await getJSON(TCG + 'de/cards?name=like:' + encodeURIComponent(q)) || [];
    list = list.filter(function (c) { return realSet(tcgSetOf(c.id)); }).slice(0, 30);
    var sets = await tcgSets('de');
    return list.map(function (c) {
      var s = sets[tcgSetOf(c.id)] || {};
      return { source: 'tcgdex', ref: c.id, lang: 'de', name: c.name, set_id: s.id || tcgSetOf(c.id), set_name: s.name || null, number: c.localId, image_url: c.image || null, thumb: tcgImg(c.image), partial: true };
    });
  }
  async function tcgFull(c) { var d = await getJSON(TCG + c.lang + '/cards/' + c.ref); return d ? fromTcg(d, c.lang) : c; }

  function fromScry(c) {
    var img = c.image_uris || (c.card_faces && c.card_faces[0] && c.card_faces[0].image_uris) || {};
    return { source: 'scryfall', ref: c.id, lang: c.lang || 'en', name: c.printed_name || c.name, set_id: c.set, set_name: c.set_name, number: c.collector_number,
      rarity: c.rarity, artist: c.artist || null, image_url: img.normal || null, thumb: img.small || img.normal || null, foil: !!(c.finishes && c.finishes.indexOf('foil') >= 0), prices: c.prices };
  }
  async function scryByCode(p) {
    if (!p.set) return [];
    var set = p.set.toLowerCase(), out = [];
    if (p.number) {
      var de = await getJSON(SCRY + 'cards/' + set + '/' + p.number + '/de');
      var en = de ? null : await getJSON(SCRY + 'cards/' + set + '/' + p.number);
      if (de || en) out.push(fromScry(de || en));
    }
    return out;
  }
  async function scrySearch(q) {
    var r = await getJSON(SCRY + 'cards/search?unique=prints&order=released&q=' + encodeURIComponent(q + ' (lang:de or lang:en)'));
    return ((r && r.data) || []).slice(0, 30).map(fromScry);
  }

  function ygoEn(code) { var m = /^([A-Z0-9]{2,5})-([A-Z]{0,2})(\d{3})$/.exec(code); return m ? m[1] + '-EN' + m[3] : code; }
  async function ygoByCode(p) {
    if (!p.code) return [];
    // englischer Code ist der Schluessel bei YGOPRODeck; fruehe Sets haben keinen Sprachteil (SDY-006)
    var info = await getJSON(YGO + 'cardsetsinfo.php?setcode=' + encodeURIComponent(ygoEn(p.code)));
    if (!info || !info.id) info = await getJSON(YGO + 'cardsetsinfo.php?setcode=' + encodeURIComponent(p.set + '-' + p.number));
    if (!info || !info.id) return [];
    var d = await getJSON(YGO + 'cardinfo.php?id=' + info.id + '&language=de');
    var c = d && d.data && d.data[0];
    return [{ source: 'ygoprodeck', ref: String(info.id), lang: c ? 'de' : 'en', name: c ? c.name : info.name, set_id: p.code.split('-')[0], set_name: info.set_name,
      number: p.code, rarity: info.set_rarity || null, image_url: null, thumb: null, ygoPrice: c && c.card_prices && c.card_prices[0] && c.card_prices[0].cardmarket_price }];
  }
  async function ygoSearch(q) {
    var d = await getJSON(YGO + 'cardinfo.php?language=de&num=30&offset=0&fname=' + encodeURIComponent(q));
    return ((d && d.data) || []).map(function (c) {
      var s = (c.card_sets || [])[0] || {};
      return { source: 'ygoprodeck', ref: String(c.id), lang: 'de', name: c.name, set_id: s.set_code ? s.set_code.split('-')[0] : null, set_name: s.set_name || null,
        number: s.set_code || null, rarity: s.set_rarity || null, image_url: null, thumb: null, ygoPrice: c.card_prices && c.card_prices[0] && c.card_prices[0].cardmarket_price };
    });
  }

  // Mit alts: Treffer der abgestimmten Lesung zuerst, danach die der anderen Lesungen (ohne Doppelte)
  async function match(cat, p) {
    var list = await match1(cat, p), have = {};
    list.forEach(function (c) { have[c.ref] = 1; });
    for (var i = 0; p && p.alts && i < p.alts.length; i++) {
      (await match1(cat, p.alts[i])).forEach(function (c) { if (!have[c.ref]) { have[c.ref] = 1; list.push(c); } });
    }
    return list;
  }
  function match1(cat, p) {
    if (!p || (cat === 'magic' ? !p.set : cat === 'yugioh' ? !p.code : !p.number)) return Promise.resolve([]);
    return cat === 'pokemon' ? tcgByNumber(p) : cat === 'magic' ? scryByCode(p) : cat === 'yugioh' ? ygoByCode(p) : Promise.resolve([]);
  }
  function search(cat, q) { return cat === 'pokemon' ? tcgSearch(q) : cat === 'magic' ? scrySearch(q) : cat === 'yugioh' ? ygoSearch(q) : Promise.resolve([]); }
  function full(c) { return c.source === 'tcgdex' && c.partial ? tcgFull(c) : Promise.resolve(c); }

  // ---------------------------------------------------------------- Energie (eigene Typen, keine Original-Symbole)
  var ENERGY = { pflanzen: 'grass', feuer: 'fire', wasser: 'water', elektro: 'lightning', psycho: 'psychic', kampf: 'fighting', finsternis: 'darkness', metall: 'metal', feen: 'fairy',
    grass: 'grass', fire: 'fire', water: 'water', lightning: 'lightning', psychic: 'psychic', fighting: 'fighting', darkness: 'darkness', metal: 'metal', fairy: 'fairy' };
  function energyOf(c) {
    var k = String(c.name || '').toLowerCase().split(/[-\s]/)[0];
    return { etype: ENERGY[k] || 'other', special: /spezial|special/i.test(c.energyType || '') };
  }

  // ---------------------------------------------------------------- Richtpreise (Cardmarket, EUR)
  async function price(card) {
    if (card.source === 'tcgdex') {
      var d = await getJSON(TCG + (card.lang || 'de') + '/cards/' + card.ref, 20 * 36e5);
      var cm = d && d.pricing && d.pricing.cardmarket; if (!cm) return null;
      var holo = card.variant === 'holo' || card.variant === 'reverse';
      var v = holo ? (cm['trend-holo'] || cm['avg30-holo'] || cm.trend) : (cm.trend || cm.avg30 || cm.avg);
      return v == null ? null : +v;
    }
    if (card.source === 'scryfall') {
      var s = await getJSON(SCRY + 'cards/' + card.ref, 20 * 36e5);
      var pick = function (x) { return x && x.prices ? (card.variant === 'foil' ? x.prices.eur_foil : x.prices.eur) || x.prices.eur || x.prices.eur_foil : null; };
      var e = pick(s);
      if (e == null && s && s.lang !== 'en') e = pick(await getJSON(SCRY + 'cards/' + s.set + '/' + s.collector_number, 20 * 36e5));
      return e == null ? null : +e;
    }
    if (card.source === 'ygoprodeck') {
      var y = await getJSON(YGO + 'cardinfo.php?id=' + card.ref, 20 * 36e5);
      var p = y && y.data && y.data[0] && y.data[0].card_prices && y.data[0].card_prices[0];
      return p && p.cardmarket_price != null ? +p.cardmarket_price : null;
    }
    return null;
  }

  // ---------------------------------------------------------------- Bildvergleich (perceptual hash)
  var COS = (function () { var t = []; for (var u = 0; u < 8; u++) { t[u] = []; for (var x = 0; x < 32; x++) t[u][x] = Math.cos((2 * x + 1) * u * Math.PI / 64); } return t; })();
  // r = Ausschnitt als Anteile [x0, y0, x1, y1]
  function phash(src, r) {
    var c = document.createElement('canvas'); c.width = c.height = 32;
    var x = c.getContext('2d'), sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
    x.filter = 'blur(0.5px)'; x.drawImage(src, sw * r[0], sh * r[1], sw * (r[2] - r[0]), sh * (r[3] - r[1]), 0, 0, 32, 32);
    var d = x.getImageData(0, 0, 32, 32).data, g = new Float32Array(1024);
    for (var i = 0; i < 1024; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    var f = [];
    for (var u = 0; u < 8; u++) for (var v = 0; v < 8; v++) {
      var s = 0; for (var yy = 0; yy < 32; yy++) for (var xx = 0; xx < 32; xx++) s += g[yy * 32 + xx] * COS[u][xx] * COS[v][yy];
      f.push(s);
    }
    var ac = f.slice(1), med = ac.slice().sort(function (a, b) { return a - b; })[31];
    return f.map(function (val, k) { return k === 0 ? 0 : val > med ? 1 : 0; });
  }
  function similar(a, b) { var h = 0; for (var i = 1; i < 64; i++) if (a[i] !== b[i]) h++; return 1 - h / 63; }
  function loadImg(url) {
    return new Promise(function (ok, no) { var i = new Image(); i.crossOrigin = 'anonymous'; i.onload = function () { ok(i); }; i.onerror = function () { no(new Error('image')); }; i.src = url; });
  }
  // Bildfeld je Kartenart: Karten derselben Reihe haben fast denselben Rahmen, unterscheiden sich aber im Bild
  var ART = { pokemon: [0.08, 0.1, 0.92, 0.5], magic: [0.08, 0.11, 0.92, 0.55], yugioh: [0.13, 0.18, 0.87, 0.71] };
  function bestOf(card, rh, r, step) {
    var best = 0;
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++)
      best = Math.max(best, similar(phash(card, [r[0] + dx * step, r[1] + dy * step, r[2] + dx * step, r[3] + dy * step]), rh));
    return best;
  }
  // Foto gegen Referenzbild: ganze Karte (40 %) und Bildfeld (60 %), kleine Verschiebungen im Zuschnitt ausgleichen
  async function compare(card, url, cat) {
    var ref = await loadImg(url), all = [0, 0, 1, 1], art = ART[cat];
    var rw = phash(ref, all), whole = 0;
    [0, 0.015, 0.03].forEach(function (i) { whole = Math.max(whole, similar(phash(card, [i, i, 1 - i, 1 - i]), rw)); });
    var score = art ? 0.4 * whole + 0.6 * bestOf(card, phash(ref, art), art, 0.015) : whole;
    return Math.round(score * 1000) / 1000;
  }

  window.SCScan = {
    CARD_W: CARD_W, CARD_H: CARD_H, SCAN_MIN: SCAN_MIN, openCamera: openCamera, stopCamera: stopCamera, guide: guide, capture: capture, fromImage: fromImage,
    findCard: findCard, ocrReady: ocrReady, readCode: readCode, parse: parse, parseInput: parseInput, match: match, search: search, full: full, price: price, compare: compare, phash: phash, similar: similar,
    tcgImg: tcgImg, getJSON: getJSON
  };
})();
