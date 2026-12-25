// Skeison Games, Sammlung: Kamera, Texterkennung (Tesseract.js, liegt in vendor/tesseract), Abgleich mit den
// Kartendatenbanken und Bildvergleich. Nur Werkzeuge, die Oberflaeche steht in sammlung.js.
//
// Quellen und ihre Regeln:
// - Pokemon: TCGdex (api.tcgdex.net, Deutsch bevorzugt).
// - Magic: Scryfall (api.scryfall.com): mindestens 100 ms zwischen Anfragen, Antworten werden zwischengespeichert,
//   Bilder unveraendert mit Illustrator.
// - Yu-Gi-Oh!: YGOPRODeck (db.ygoprodeck.com): hoechstens 20 Anfragen je Sekunde, Bilder NICHT verlinken -> Edge Function
//   sc-ref-image legt sie im Bucket sc-ref ab.
// Richtwerte (Preise) holt nur der Server: supabase/functions/sc-prices (monatlich und auf Anfrage).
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
  // noStore: Antwort nicht in localStorage ablegen (z. B. viele Einzelkarten nur fuer die Pokedex-Nummer)
  function getJSON(url, maxAge, noStore) {
    maxAge = maxAge == null ? 7 * 864e5 : maxAge;
    var hit = cacheGet(url, maxAge); if (hit !== undefined) return Promise.resolve(hit);
    var host = new URL(url).host, gap = GAP[host] || 100;
    var run = (chain[host] || Promise.resolve()).then(async function () {
      var since = Date.now() - (last[host] || 0); if (since < gap) await wait(gap - since);
      last[host] = Date.now();
      var r;
      try { r = await fetch(url, { headers: { Accept: 'application/json' } }); } catch (e) { var n = new Error('network'); n.code = 'network'; throw n; }
      if (r.status === 404 || r.status === 400) { if (!noStore) cachePut(url, null); return null; }
      if (r.status === 429) { await wait(1000); r = await fetch(url, { headers: { Accept: 'application/json' } }); }
      if (!r.ok) { var e2 = new Error('source_' + r.status); e2.code = 'source'; throw e2; }
      var d = await r.json(); if (!noStore) cachePut(url, d); return d;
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
    // Webcam am Rechner (Maus/Touchpad): Bild liegt quer, die Karte nutzt nur ~78 % der Hoehe -> so hoch aufgeloest wie
    // die Kamera kann (bis 4K); Handy wie bisher Full HD (hochkant ist die Karte ohnehin gross genug)
    var desk = !!(window.matchMedia && matchMedia('(pointer: fine)').matches);
    var stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: desk ? 3840 : 1920 }, height: { ideal: desk ? 2160 : 1080 } } });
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
  // Ausschnitt im Rahmen auf 630 x 880 bringen: zuerst schraege/gekippte Karte suchen und entzerren (findQuad, warp),
  // sonst achsenparallele Kanten (findCard), sonst der Rahmen selbst
  function capture(video) {
    var g = guide(video.videoWidth, video.videoHeight);
    // reichlich Rand in voller Aufloesung, damit gedrehte Karten ganz drin sind
    // (nur innerhalb des Videobilds, sonst entstuende am leeren Rand eine falsche Kante)
    var vw = video.videoWidth, vh = video.videoHeight, wide = document.createElement('canvas');
    var x0 = Math.max(0, Math.round(g.x - g.w * 0.12)), y0 = Math.max(0, Math.round(g.y - g.h * 0.12));
    wide.width = Math.min(vw, Math.round(g.x + g.w * 1.12)) - x0; wide.height = Math.min(vh, Math.round(g.y + g.h * 1.12)) - y0;
    wide.getContext('2d').drawImage(video, x0, y0, wide.width, wide.height, 0, 0, wide.width, wide.height);
    var q = findQuad(wide), hiH = 0;
    if (q) hiH = Math.max(CARD_H, Math.min(CARD_H * 2, Math.round((Math.hypot(q[0][0] - q[3][0], q[0][1] - q[3][1]) + Math.hypot(q[1][0] - q[2][0], q[1][1] - q[2][1])) / 2)));
    // Fuer die Texterkennung in voller Aufloesung entzerren (hi), fuer Anzeige, Bildvergleich und Foto 630 x 880
    var hi = q && warp(wide, q, Math.round(hiH * 63 / 88), hiH);
    if (hi) {
      var out = document.createElement('canvas'); out.width = CARD_W; out.height = CARD_H;
      var ox = out.getContext('2d'); ox.imageSmoothingQuality = 'high'; ox.drawImage(hi, 0, 0, CARD_W, CARD_H);
      out.hi = hi; return out;
    }
    var c = document.createElement('canvas'), mx = g.w * 0.06, my = g.h * 0.06;
    c.width = CARD_W; c.height = CARD_H;
    var big = document.createElement('canvas'); big.width = Math.round(CARD_W * 1.12); big.height = Math.round(CARD_H * 1.12);
    big.getContext('2d').drawImage(video, g.x - mx, g.y - my, g.w + 2 * mx, g.h + 2 * my, 0, 0, big.width, big.height);
    var r = findCard(big);
    c.getContext('2d').drawImage(big, r.x, r.y, r.w, r.h, 0, 0, CARD_W, CARD_H);
    return c;
  }
  // Kartenkanten mit Perspektive: auf einem verkleinerten Bild die vier Kanten von aussen nach innen suchen (Farbgradient),
  // je Kante eine Gerade robust einpassen (RANSAC), Ecken schneiden und die Karte entzerrt auf 630 x 880 bringen.
  // Gibt null zurueck, wenn keine glaubwuerdige Karte gefunden wird (dann gilt der Rahmen bzw. findCard).
  function findQuad(cv) {
    var S = 360 / cv.width, w = Math.round(cv.width * S), h = Math.round(cv.height * S);
    var sm = document.createElement('canvas'); sm.width = w; sm.height = h;
    var sx = sm.getContext('2d'); sx.filter = 'blur(1px)'; sx.drawImage(cv, 0, 0, w, h);
    var d = sx.getImageData(0, 0, w, h).data, mag = new Float32Array(w * h), all = [];
    for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
      var best = 0;
      for (var ch = 0; ch < 3; ch++) {
        var i = (y * w + x) * 4 + ch, r = w * 4;
        var gx = d[i - r + 4] + 2 * d[i + 4] + d[i + r + 4] - d[i - r - 4] - 2 * d[i - 4] - d[i + r - 4];
        var gy = d[i + r - 4] + 2 * d[i + r] + d[i + r + 4] - d[i - r - 4] - 2 * d[i - r] - d[i - r + 4];
        var m = Math.abs(gx) + Math.abs(gy); if (m > best) best = m;
      }
      mag[y * w + x] = best; if (!(x % 4) && !(y % 4)) all.push(best);
    }
    all.sort(function (a, b) { return a - b; });
    var T = Math.max(60, all[Math.floor(all.length * 0.8)] * 1.1);
    // Erste starke Kante von aussen: x = f(y) fuer links/rechts, y = f(x) fuer oben/unten
    var side = function (horiz, fromEnd) {
      var pts = [], n = horiz ? w : h, m2 = horiz ? h : w;
      for (var a = Math.round(n * 0.12); a < n * 0.88; a += 2) {
        for (var k = 0; k < m2 * 0.45; k++) {
          var b = fromEnd ? m2 - 2 - k : 1 + k, v = horiz ? mag[b * w + a] : mag[a * w + b];
          if (v > T) { pts.push([a, b]); break; }
        }
      }
      return fit(pts);
    };
    // Gerade b = p*a + q mit RANSAC (Toleranz 1,5 px), danach kleinste Quadrate ueber die Inlier
    function fit(pts) {
      if (pts.length < 20) return null;
      var bestIn = null, seed = 7;
      var rnd = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      for (var it = 0; it < 80; it++) {
        var p1 = pts[Math.floor(rnd() * pts.length)], p2 = pts[Math.floor(rnd() * pts.length)];
        if (Math.abs(p2[0] - p1[0]) < pts.length * 0.3) continue;
        var pp = (p2[1] - p1[1]) / (p2[0] - p1[0]), qq = p1[1] - pp * p1[0];
        var inl = pts.filter(function (pt) { return Math.abs(pt[1] - (pp * pt[0] + qq)) < 1.5; });
        if (!bestIn || inl.length > bestIn.length) bestIn = inl;
      }
      if (!bestIn || bestIn.length < Math.max(15, pts.length * 0.4)) return null;
      var n = bestIn.length, sa = 0, sb = 0, saa = 0, sab = 0;
      bestIn.forEach(function (pt) { sa += pt[0]; sb += pt[1]; saa += pt[0] * pt[0]; sab += pt[0] * pt[1]; });
      var den = n * saa - sa * sa; if (!den) return null;
      var P = (n * sab - sa * sb) / den; return { p: P, q: (sb - P * sa) / n };
    }
    var L = side(false, false), R = side(false, true), T2 = side(true, false), B = side(true, true);
    if (!L || !R || !T2 || !B) return null;
    // Schnittpunkt von x = Lp*y + Lq (senkrecht) und y = Tp*x + Tq (waagerecht)
    var cut = function (v, hz) { var y = (hz.p * v.q + hz.q) / (1 - hz.p * v.p); return [(v.p * y + v.q) / S, y / S]; };
    var q = [cut(L, T2), cut(R, T2), cut(R, B), cut(L, B)];
    var len = function (a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    var wt = len(q[0], q[1]), wb = len(q[3], q[2]), hl = len(q[0], q[3]), hr = len(q[1], q[2]);
    var ratio = (wt + wb) / (hl + hr);
    if (ratio < 0.6 || ratio > 0.85 || Math.min(wt, wb) < cv.width * 0.45 || Math.min(hl, hr) < cv.height * 0.45) return null;
    if (Math.max(wt, wb) / Math.min(wt, wb) > 1.35 || Math.max(hl, hr) / Math.min(hl, hr) > 1.35) return null;
    return q;
  }
  // Perspektivische Entzerrung: Homographie Ziel (0,0)-(W,H) -> Viereck q, bilinear abtasten
  function warp(cv, q, W, H) {
    var src = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height), sd = src.data, sw = cv.width, sh = cv.height;
    var dst = [[0, 0], [W, 0], [W, H], [0, H]], A = [], bb = [];
    for (var k = 0; k < 4; k++) {
      var X = dst[k][0], Y = dst[k][1], u = q[k][0], v = q[k][1];
      A.push([X, Y, 1, 0, 0, 0, -u * X, -u * Y]); bb.push(u);
      A.push([0, 0, 0, X, Y, 1, -v * X, -v * Y]); bb.push(v);
    }
    var hm = solve(A, bb); if (!hm) return null;
    var out = document.createElement('canvas'); out.width = W; out.height = H;
    var ox = out.getContext('2d'), od = ox.createImageData(W, H), o = od.data;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var z = hm[6] * x + hm[7] * y + 1, fx = (hm[0] * x + hm[1] * y + hm[2]) / z, fy = (hm[3] * x + hm[4] * y + hm[5]) / z;
      var x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0, t = (y * W + x) * 4;
      if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) { o[t + 3] = 255; continue; }
      var i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      for (var c = 0; c < 3; c++) o[t + c] = (sd[i00 + c] * (1 - ax) + sd[i10 + c] * ax) * (1 - ay) + (sd[i01 + c] * (1 - ax) + sd[i11 + c] * ax) * ay;
      o[t + 3] = 255;
    }
    ox.putImageData(od, 0, 0); return out;
  }
  // Gauss-Elimination fuer das 8x8-System der Homographie
  function solve(A, b) {
    var n = b.length, M = A.map(function (r, i) { return r.concat([b[i]]); });
    for (var c = 0; c < n; c++) {
      var piv = c; for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-9) return null;
      var tmp = M[c]; M[c] = M[piv]; M[piv] = tmp;
      for (r = 0; r < n; r++) if (r !== c) { var f = M[r][c] / M[c][c]; for (var k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map(function (r, i) { return r[n] / r[i]; });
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
  // Kastenfilter (waagerecht, dann senkrecht) fuer das Unscharf-Maskieren
  function boxBlur(src, out, W, H, r) {
    var tmp = new Float32Array(W * H), x, y, s, n;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      s = 0; n = 0; for (var k = Math.max(0, x - r); k <= Math.min(W - 1, x + r); k++) { s += src[y * W + k]; n++; } tmp[y * W + x] = s / n;
    }
    for (x = 0; x < W; x++) for (y = 0; y < H; y++) {
      s = 0; n = 0; for (var j = Math.max(0, y - r); j <= Math.min(H - 1, y + r); j++) { s += tmp[j * W + x]; n++; } out[y * W + x] = s / n;
    }
  }
  // Textzeile im Bereich r finden (fuer einzeilige Codes): dunkle Flecken in Schrifthoehe o.th (Anteil der Kartenhoehe)
  // sammeln, die groesste Gruppe auf einer Hoehe ist die Zeile. Gibt den engen Ausschnitt zurueck oder null.
  function locate(card, r, o) {
    var src = card.hi || card, k = 2, W = Math.round((r[2] - r[0]) * CARD_W * k), H = Math.round((r[3] - r[1]) * CARD_H * k);
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var x = c.getContext('2d'); x.drawImage(src, r[0] * src.width, r[1] * src.height, (r[2] - r[0]) * src.width, (r[3] - r[1]) * src.height, 0, 0, W, H);
    var d = x.getImageData(0, 0, W, H).data, g = new Float32Array(W * H), bl = new Float32Array(W * H), i;
    for (i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    var th = o.th * CARD_H * k;
    boxBlur(g, bl, W, H, Math.max(3, Math.round(th)));
    var ink = new Uint8Array(W * H), seen = new Uint8Array(W * H), comps = [];
    for (i = 0; i < g.length; i++) ink[i] = g[i] < bl[i] - 18 ? 1 : 0;
    for (i = 0; i < g.length; i++) {
      if (!ink[i] || seen[i]) continue;
      var st = [i], x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0, edge = false; seen[i] = 1;
      while (st.length) {
        var p = st.pop(), px = p % W, py = (p - px) / W; n++;
        if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
        if (!px || !py || px === W - 1 || py === H - 1) edge = true;
        [p - 1, p + 1, p - W, p + W].forEach(function (q) { if (q >= 0 && q < W * H && !seen[q] && ink[q] && Math.abs(q % W - px) <= 1) { seen[q] = 1; st.push(q); } });
      }
      var h = y1 - y0 + 1, w = x1 - x0 + 1;
      if (!edge && h > th * 0.5 && h < th * 1.7 && w < th * 2.5 && n > th) comps.push({ x0: x0, x1: x1, y0: y0, y1: y1, cy: (y0 + y1) / 2 });
    }
    if (comps.length < 3) return null;
    // Gruppe: Flecken, deren Mitte hoechstens eine halbe Schrifthoehe auseinanderliegt; die mit den meisten gewinnt
    var best = null;
    comps.forEach(function (a) {
      var grp = comps.filter(function (b) { return Math.abs(b.cy - a.cy) < th * 0.5; });
      if (!best || grp.length > best.length) best = grp;
    });
    if (best.length < 3) return null;
    var bx0 = W, by0 = H, bx1 = 0, by1 = 0;
    best.forEach(function (b) { bx0 = Math.min(bx0, b.x0); bx1 = Math.max(bx1, b.x1); by0 = Math.min(by0, b.y0); by1 = Math.max(by1, b.y1); });
    var pad = (by1 - by0) * 0.6, fx = (r[2] - r[0]) / W, fy = (r[3] - r[1]) / H;
    return [r[0] + Math.max(0, bx0 - pad) * fx, r[1] + Math.max(0, by0 - pad) * fy, r[0] + Math.min(W, bx1 + pad) * fx, r[1] + Math.min(H, by1 + pad) * fy];
  }
  // Bereich ausschneiden und vergroessern (aus dem hochaufgeloesten Bild, falls vorhanden). plain: Farbbild unveraendert;
  // sonst Graustufen, schaerfen (k), Kontrast nach Perzentilen dehnen, inv fuer helle Schrift auf dunklem Grund
  function prep(card, r, o) {
    if (o.th) { var lr = locate(card, r, o); if (!lr) return null; r = lr; }
    // Groesse des Ausschnitts bezogen auf 630 x 880, gelesen aus dem hochaufgeloesten Bild, wenn es eines gibt
    var src = card.hi || card, SW = src.width, SH = src.height;
    var c = document.createElement('canvas'); c.width = Math.round((r[2] - r[0]) * CARD_W * o.s); c.height = Math.round((r[3] - r[1]) * CARD_H * o.s);
    var x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, r[0] * SW, r[1] * SH, (r[2] - r[0]) * SW, (r[3] - r[1]) * SH, 0, 0, c.width, c.height);
    if (o.m === 'plain') return c;
    var im = x.getImageData(0, 0, c.width, c.height), d = im.data, i, l, W = c.width, H = c.height;
    var g = new Float32Array(W * H), bl = new Float32Array(W * H);
    for (i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    // Unschaerfe ausgleichen (Unscharf maskieren mit Kastenfilter, Radius ~ 1/3 der Vergroesserung)
    var rad = Math.max(1, Math.round(o.s / 1.5));
    boxBlur(g, bl, W, H, rad);
    var amt = o.k == null ? 1.2 : o.k;
    for (i = 0; i < g.length; i++) g[i] = g[i] + amt * (g[i] - bl[i]);
    // Kontrast nach Perzentilen (1 % / 99 %), damit Spiegelungen und einzelne dunkle Punkte nicht die Dehnung verhindern
    var hs = new Array(256).fill(0);
    for (i = 0; i < g.length; i++) hs[Math.max(0, Math.min(255, Math.round(g[i])))]++;
    var lo = 0, hi = 255, acc = 0;
    for (i = 0; i < 256; i++) { acc += hs[i]; if (acc > g.length * 0.01) { lo = i; break; } }
    for (acc = 0, i = 255; i >= 0; i--) { acc += hs[i]; if (acc > g.length * 0.01) { hi = i; break; } }
    var span = Math.max(1, hi - lo);
    for (i = 0; i < g.length; i++) { l = Math.max(0, Math.min(255, (g[i] - lo) * 255 / span)); if (o.inv) l = 255 - l; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = l; }
    x.putImageData(im, 0, 0); return c;
  }
  // Durchgaenge je Kartenart: Bereich (Anteile der Karte x0, y0, x1, y1), Seitenmodus psm (6 Block, 7 Zeile), Groesse s,
  // Modus m (plain Farbe, sonst Graustufen; Tesseract liest Farbbilder oft besser), inv, Schaerfen k (Standard 1,2), th = erst die Textzeile suchen (Schrifthoehe).
  // Reihenfolge nach Trefferquote auf dem Scan-Pruefstand (40 Karten, Handy hochkant, Bericht Review 12/2026).
  var PASSES = {
    // Nummer unten links (neuere Karten) bzw. unten rechts (aeltere); Block-Modus liest die kursiven Ziffern am besten
    pokemon: [
      { r: [0.0, 0.86, 1.0, 0.99], psm: '6', s: 2.5, m: 'plain' },
      { r: [0.0, 0.86, 1.0, 0.99], psm: '11', s: 2.5, m: 'gray', k: 0 },
      { r: [0.0, 0.875, 0.62, 0.985], psm: '6', s: 3, m: 'plain' },
      { r: [0.38, 0.875, 1.0, 0.985], psm: '6', s: 3, m: 'plain' },
      // enge Ecken unten rechts (aeltere Karten) und unten links
      { r: [0.62, 0.93, 1.0, 1.0], psm: '6', s: 4, m: 'plain' },
      { r: [0.0, 0.93, 0.45, 1.0], psm: '6', s: 4, m: 'plain' },
      { r: [0.0, 0.875, 0.62, 0.985], psm: '6', s: 3.5, m: 'gray', k: 0 },
      { r: [0.38, 0.875, 1.0, 0.985], psm: '6', s: 3.5, m: 'gray', k: 0 }
    ],
    // Nummer und Set links unten (neuere Rahmen in einer Zeile, aeltere in zwei Zeilen), helle Schrift auf Schwarz
    magic: [
      { r: [0.0, 0.9, 0.6, 1.0], psm: '6', s: 3, m: 'plain' },
      { r: [0.02, 0.925, 0.5, 0.995], psm: '6', s: 2.4, m: 'gray', inv: true },
      { r: [0.0, 0.9, 0.6, 1.0], psm: '11', s: 3, m: 'gray', inv: true, k: 0 },
      { r: [0.02, 0.9, 0.62, 0.995], psm: '6', s: 2.4, m: 'gray', inv: true },
      { r: [0.02, 0.9, 0.62, 0.995], psm: '6', s: 2.4, m: 'gray' }
    ],
    // Set-Code rechts unter dem Bild (z. B. LOB-DE001): zuerst die Zeile suchen (th = Schrifthoehe), dann eng lesen;
    // wenn keine Zeile gefunden wird, der feste Ausschnitt
    yugioh: [
      { r: [0.55, 0.69, 0.99, 0.775], psm: '7', s: 3, m: 'gray', k: 0, th: 0.014 },
      { r: [0.55, 0.69, 0.99, 0.775], psm: '7', s: 3, m: 'plain', th: 0.014 },
      { r: [0.55, 0.69, 0.99, 0.775], psm: '7', s: 2.5, m: 'gray', k: 0.6, th: 0.014 },
      { r: [0.55, 0.69, 0.99, 0.775], psm: '7', s: 3.5, m: 'gray', k: 0, th: 0.014 },
      { r: [0.6, 0.7, 0.97, 0.745], psm: '7', s: 4, m: 'plain' },
      { r: [0.66, 0.705, 0.94, 0.742], psm: '7', s: 4, m: 'plain' }
    ]
  };
  function clean(s) { return String(s || '').toUpperCase().replace(/[|\\]/g, '/').replace(/\s+/g, ' ').trim(); }
  // O und I in Zahlen sind meist 0 und 1
  function digits(s) { return s.replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2'); }
  function parse(cat, text) {
    var t = clean(text), m;
    if (cat === 'pokemon') {
      // Nummer/Gesamtzahl; Geheimseltene liegen ueber der Gesamtzahl, aber nicht weit (199/165)
      var re = /([0-9OIL]{1,3})\s*\/[\s.]*([0-9OIL]{2,3})/g;
      while ((m = re.exec(t)) && +digits(m[1]) > +digits(m[2]) * 1.6 + 10) {}
      var abbr = /\b([A-Z]{3})\s+(?:DE|EN|FR|IT|ES)\b/.exec(t);
      if (!m) {
        // Schraegstrich nicht erkannt ("136189", "028202"): 6 Ziffern = 3/3, 5 Ziffern = 2/3; Jahreszahlen (©2020) zaehlen nicht
        var runs = t.match(/(?:^|[^0-9])([0-9]{5,6})(?=[^0-9]|$)/g) || [], run = null;
        runs.forEach(function (x) { var v = x.replace(/[^0-9]/g, ''); if (!run && !/^(19|20)[0-9]{2}|(19|20)[0-9]{2}$/.test(v)) run = [x, v]; });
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
      // Set aus zwei Buchstaben und zwei Ziffern (CT13, RA01): O/I an dritter Stelle sind Ziffern
      if (/^[A-Z]{2}[OQDIL][0-9]$/.test(m[1])) m[1] = m[1].slice(0, 2) + digits(m[1].charAt(2)) + m[1].charAt(3);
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
  // not: Lesungen (keyOf), die schon probiert wurden und nicht passten; dann laufen alle Durchgaenge auf der Suche nach einer anderen
  async function readCode(card, cat, not) {
    var w = await ocrReady(), passes = PASSES[cat] || [], tried = [], seen = [], count = {};
    for (var i = 0; i < passes.length; i++) {
      var o = passes[i];
      await w.setParameters({ tessedit_pageseg_mode: o.psm });
      var img = prep(card, o.r, o); if (!img) continue;
      var res = await w.recognize(img), txt = clean(res.data.text);
      tried.push(txt);
      var p = parse(cat, txt);
      if (!(p && p.number && (cat !== 'magic' || p.set))) continue;
      var k = p.key = keyOf(p);
      if (not && not.indexOf(k) >= 0) continue;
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
          if (p.totals ? p.totals.indexOf(cnt.official) < 0 && p.totals.indexOf(cnt.total) < 0 : p.total && +p.total !== cnt.official && +p.total !== cnt.total) return;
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
    for (var i = 0; i < out.length && i < 12; i++) { var c = await withImage(await getJSON(TCG + out[i].lang + '/cards/' + out[i].id)); if (c) cards.push(Object.assign(fromTcg(c, out[i].lang), { total: String((out[i].s.cardCount || {}).official || '') || null })); }
    return cards;
  }
  // Namenssuche tolerant: Akzente egal (Pokemon = Pokémon), Bindestrich/Leerzeichen egal (Ho Oh = Ho-Oh).
  // TCGdex sucht nur Teilstrings mit genauen Zeichen, daher mehrere Abfragen und hier fein filtern.
  function fold(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ß/g, 'ss'); }
  function squash(s) { return fold(s).replace(/[\s\-‐–_'’.:]+/g, ''); }
  function nameHit(name, q) { return squash(name).indexOf(squash(q)) >= 0; }
  // Reihenfolge: gleicher Name, dann Name beginnt so, dann Rest (sonst wie die Quelle)
  function byRelevance(list, q, nameOf) {
    var k = squash(q);
    var w = function (c) { var n = squash(nameOf(c)); return n === k ? 0 : n.indexOf(k) === 0 ? 1 : 2; };
    return list.map(function (c, i) { return [w(c), i, c]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (x) { return x[2]; });
  }
  function queryVariants(q) {
    var t = String(q).trim().replace(/\s+/g, ' ');
    var out = [t, t.replace(/[\s_]+/g, '-'), t.replace(/[-_]+/g, ' '), fold(t) === t.toLowerCase() ? '' : fold(t)];
    // ohne Akzent getippt: Wortanfang bis vor den ersten Vokal ab dem 4. Zeichen ("Flabebe" -> "Flab", "Pokemon" -> "Pok"),
    // der Teilstring findet die Fassung mit Akzent, nameHit filtert danach genau
    var w = fold(t).split(/[\s\-_]/)[0], m = /^.{3}[^aeiouy]*/.exec(w);
    if (m && m[0].length < w.length) out.push(m[0]);
    return out.filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  }
  async function tcgSearch(q) {
    var seen = {}, list = [], vs = queryVariants(q);
    for (var i = 0; i < vs.length; i++) {
      var part = await getJSON(TCG + 'de/cards?name=like:' + encodeURIComponent(vs[i])) || [];
      part.forEach(function (c) { if (!seen[c.id] && nameHit(c.name, q)) { seen[c.id] = 1; list.push(c); } });
    }
    list = byRelevance(list.filter(function (c) { return realSet(tcgSetOf(c.id)); }), q, function (c) { return c.name; });
    var sets = await tcgSets('de');
    await fillImages(list);
    return list.map(function (c) {
      var s = sets[tcgSetOf(c.id)] || {};
      return { source: 'tcgdex', ref: c.id, lang: 'de', name: c.name, set_id: s.id || tcgSetOf(c.id), set_name: s.name || null, number: c.localId, image_url: c.image || null, thumb: tcgImg(c.image), partial: true };
    });
  }
  // ---------------------------------------------------------------- Setliste (fehlende Karten)
  // Vollstaendige Kartenliste eines Sets: [{ key, number, name, img }]. Eigener, kleiner Zwischenspeicher (7 Tage),
  // weil die Rohantworten (v. a. Scryfall) fuer localStorage zu gross sind.
  function setKey(source, number) {
    var n = String(number || '').trim().toUpperCase();
    if (source === 'ygoprodeck') { var m = /(\d+)$/.exec(n); return m ? String(+m[1]) : n; }
    return n.replace(/^0+(?=\d)/, '');
  }
  async function setList(source, setId, setName, lang) {
    var ck = 'sc-set2:' + source + ':' + setId + ':' + (lang || '');
    try { var c = JSON.parse(localStorage.getItem(ck)); if (c && Date.now() - c.t < 7 * 864e5) return c.d; } catch (e) {}
    var out = [];
    if (source === 'tcgdex') {
      var s = await getJSON(TCG + (lang || 'de') + '/sets/' + encodeURIComponent(setId), null, true);
      if (!s || !(s.cards || []).length) s = await getJSON(TCG + 'en/sets/' + encodeURIComponent(setId), null, true);
      await fillImages((s && s.cards) || []);
      out = ((s && s.cards) || []).map(function (x) { return { key: setKey(source, x.localId), number: x.localId, name: x.name, img: x.image ? x.image + '/low.webp' : null }; });
    } else if (source === 'scryfall') {
      var url = SCRY + 'cards/search?unique=prints&order=set&q=' + encodeURIComponent('e:' + setId);
      for (var pg = 0; url && pg < 8; pg++) {
        var r = await getJSON(url, null, true); if (!r) break;
        (r.data || []).forEach(function (x) {
          var im = x.image_uris || (x.card_faces && x.card_faces[0] && x.card_faces[0].image_uris) || {};
          out.push({ key: setKey(source, x.collector_number), number: x.collector_number, name: x.printed_name || x.name, img: im.small || null });
        });
        url = r.has_more ? r.next_page : null;
      }
    } else if (source === 'ygoprodeck' && setName) {
      // YGOPRODeck nimmt den Setnamen; Nummer aus dem englischen Code (LOB-EN027) bzw. dem alten ohne Sprachteil (LOB-027)
      var d = await getJSON(YGO + 'cardinfo.php?language=de&cardset=' + encodeURIComponent(setName), null, true);
      if (!d || !(d.data || []).length) d = await getJSON(YGO + 'cardinfo.php?cardset=' + encodeURIComponent(setName), null, true);
      var re = new RegExp('^' + String(setId).replace(/[^A-Z0-9]/gi, '') + '-(?:EN)?(\\d{2,4})$', 'i'), seen = {};
      ((d && d.data) || []).forEach(function (x) {
        (x.card_sets || []).forEach(function (cs) {
          var m = cs.set_name === setName && re.exec(cs.set_code || ''); if (!m) return;
          var k = String(+m[1]); if (seen[k]) return; seen[k] = 1;
          out.push({ key: k, number: cs.set_code, name: x.name, img: null, ygo: String(x.id) });
        });
      });
      out.sort(function (a, b) { return +a.key - +b.key; });
    }
    try { localStorage.setItem(ck, JSON.stringify({ t: Date.now(), d: out })); } catch (e) {}
    return out;
  }
  // Dieselbe Karte in einer anderen Sprache (fuer "Sprache aendern"); null, wenn TCGdex sie dort nicht kennt
  async function inLang(ref, lang) {
    var c = await getJSON(TCG + encodeURIComponent(lang) + '/cards/' + encodeURIComponent(ref));
    if (!c) return null;
    return { name: c.name || null, set_name: c.set ? c.set.name : null, image_url: c.image || null };
  }
  async function tcgFull(c) { var d = await withImage(await getJSON(TCG + c.lang + '/cards/' + c.ref)); return d ? fromTcg(d, c.lang) : c; }
  // Deutsche Karten aelterer Sets haben bei TCGdex oft kein Bild: dann das Bild der englischen, sonst der franzoesischen
  // Fassung (gleiche ID). Fuer ganze Trefferlisten in Buendeln zu 80 IDs, damit es bei wenigen Abfragen bleibt.
  async function fillImages(cards) {
    var langs = ['en', 'fr'];
    for (var l = 0; l < langs.length; l++) {
      var miss = cards.filter(function (c) { return !c.image; });
      for (var i = 0; i < miss.length; i += 80) {
        var part = miss.slice(i, i + 80), ids = part.map(function (c) { return encodeURIComponent(c.id); }).join('|');
        var got = await getJSON(TCG + langs[l] + '/cards?id=eq:' + ids).catch(function () { return null; }), m = {};
        (got || []).forEach(function (x) { m[x.id] = x.image; });
        part.forEach(function (c) { if (m[c.id]) c.image = m[c.id]; });
      }
    }
  }
  async function withImage(c) { if (c) await fillImages([c]); return c; }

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
  // Scryfall liefert 175 Treffer je Seite; weitere Seiten ueber .next() (Scryfall faltet Akzente selbst)
  async function scrySearch(q, url) {
    var r = await getJSON(url || SCRY + 'cards/search?unique=prints&order=released&q=' + encodeURIComponent(q.replace(/[-_]+/g, ' ') + ' (lang:de or lang:en)'));
    var out = ((r && r.data) || []).map(fromScry);
    if (r && r.has_more && r.next_page) out.next = function () { return scrySearch(q, r.next_page); };
    return out;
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
  // YGOPRODeck: Seiten zu 60 ueber offset; ohne Treffer die Schreibvarianten (Bindestrich/Leerzeichen/Akzente) probieren
  var YGO_N = 60;
  async function ygoSearch(q, v, offset) {
    var d = null, vs = v != null ? [v] : queryVariants(q);
    for (var i = 0; i < vs.length; i++) {
      d = await getJSON(YGO + 'cardinfo.php?language=de&num=' + YGO_N + '&offset=' + (offset || 0) + '&fname=' + encodeURIComponent(vs[i]));
      if (d && d.data && d.data.length) { v = vs[i]; break; }
    }
    var rows = ((d && d.data) || []).filter(function (c) { return nameHit(c.name, q); });
    var out = ygoRows(rows);
    if (d && d.meta && d.meta.rows_remaining > 0) out.next = function () { return ygoSearch(q, v, d.meta.next_page_offset); };
    return out;
  }
  function ygoRows(list) {
    return list.map(function (c) {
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
  // Pokemon: kleine, unscharfe Ziffern werden oft verwechselt (8 als 5, 6 als 5 ...). Liefert Lesungen mit je einer
  // getauschten Ziffer in der Nummer; als Gesamtzahl gelten die gelesene und ihre Verwechslungen, soweit es ein Set mit
  // dieser Kartenzahl gibt. Nur Datenbankabfragen, keine neue Texterkennung.
  var MIX = { 0: '86', 1: '7', 3: '85', 5: '863', 6: '58', 7: '1', 8: '6530', 9: '8' };
  function swaps(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) (MIX[s[i]] || '').split('').forEach(function (d) { out.push(s.slice(0, i) + d + s.slice(i + 1)); });
    return out;
  }
  async function variants(cat, p) {
    if (cat !== 'pokemon' || !p || !p.number) return [];
    var sets = await tcgSets('de'), real = {};
    Object.keys(sets).forEach(function (k) { var c = sets[k].cardCount || {}; real[c.official] = real[c.total] = 1; });
    var totals = p.total ? [p.total].concat(swaps(p.total)).map(Number).filter(function (t) { return real[t]; }) : null;
    var nums = swaps(p.number.padStart(3, '0')).filter(function (n) { return +n > 0 && (!totals || +n <= Math.max.apply(null, totals) * 1.6 + 10); });
    var out = nums.map(function (n) { return { number: n, total: null, totals: totals, set: p.set }; });
    // gleiche Nummer, nur die Gesamtzahl verlesen
    if (totals && totals.length > 1) out.unshift({ number: p.number, total: null, totals: totals.filter(function (t) { return t !== +p.total; }), set: p.set });
    return out.slice(0, 6);
  }
  function match1(cat, p) {
    if (!p || (cat === 'magic' ? !p.set : cat === 'yugioh' ? !p.code : !p.number)) return Promise.resolve([]);
    return cat === 'pokemon' ? tcgByNumber(p) : cat === 'magic' ? scryByCode(p) : cat === 'yugioh' ? ygoByCode(p) : Promise.resolve([]);
  }
  function search(cat, q) { return cat === 'pokemon' ? tcgSearch(q) : cat === 'magic' ? scrySearch(q) : cat === 'yugioh' ? ygoSearch(q) : Promise.resolve([]); }
  // Pokedex-Nummer einer TCGdex-Karte (0 = keine, z. B. Trainer); sammlung.js merkt sich das Ergebnis selbst
  async function dexOf(ref, lang) {
    var d = await getJSON(TCG + (lang || 'de') + '/cards/' + encodeURIComponent(ref), null, true);
    if (!d && lang !== 'en') d = await getJSON(TCG + 'en/cards/' + encodeURIComponent(ref), null, true);
    return d && d.dexId && d.dexId.length ? +d.dexId[0] || 0 : 0;
  }
  function full(c) { return c.source === 'tcgdex' && c.partial ? tcgFull(c) : Promise.resolve(c); }

  // ---------------------------------------------------------------- Energie (eigene Typen, keine Original-Symbole)
  var ENERGY = { pflanzen: 'grass', feuer: 'fire', wasser: 'water', elektro: 'lightning', psycho: 'psychic', kampf: 'fighting', finsternis: 'darkness', metall: 'metal', feen: 'fairy',
    grass: 'grass', fire: 'fire', water: 'water', lightning: 'lightning', psychic: 'psychic', fighting: 'fighting', darkness: 'darkness', metal: 'metal', fairy: 'fairy' };
  function energyOf(c) {
    var k = String(c.name || '').toLowerCase().split(/[-\s]/)[0];
    return { etype: ENERGY[k] || 'other', special: /spezial|special/i.test(c.energyType || '') };
  }

  // ---------------------------------------------------------------- Richtpreise (Cardmarket, EUR)
  // Richtwerte holt der Server (Edge Function sc-prices), nicht mehr die Seite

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

  // nur was sammlung.js braucht
  window.SCScan = {
    SCAN_MIN: SCAN_MIN, openCamera: openCamera, stopCamera: stopCamera, guide: guide, capture: capture, fromImage: fromImage, ocrReady: ocrReady,
    readCode: readCode, parseInput: parseInput, match: match, match1: match1, variants: variants, search: search, full: full, inLang: inLang, setList: setList, setKey: setKey, dexOf: dexOf, fold: fold, compare: compare
  };
})();
