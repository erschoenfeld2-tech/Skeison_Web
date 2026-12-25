/* Lumi - kleiner Pixel-Begleiter mit festem Platz auf der Seite. Einbinden: <script src="lumi.js" defer></script>
   Sitzplaetze: Elemente mit data-lumi-sitz (Lumi sitzt auf deren Oberkante), sonst unten rechts/links.
   "Animationen pausieren" (assets/fx.js) laesst Lumi still in der Ecke stehen, im verdeckten Tab ruht Lumi.
   API: Lumi.play(name), Lumi.pause(true|false), Lumi.hide(), Lumi.show(). Lumi folgt nie dem Mauszeiger. */
(function () {
  'use strict';
  if (window.Lumi) return;
  var Z = (document.currentScript && document.currentScript.getAttribute('data-z')) || '2147483000';
  var W = 56, H = 46, VW = 72, VH = 76, OX = 8, OY = 24, GROUND = 66, AIR = 14; // GROUND: Standlinie im sichtbaren Bild
  var C = { k: '#17181b', w: '#e8fbf8', s: '#bdeee6', p: '#ff9db4', c: '#38e1ff', v: '#8f7bff', m: '#ff6fd0', y: '#ffc800', d: '#4b5263', g: '#5dff9b', rot: '#e53935' };
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var sp = document.createElement('canvas'), sg = sp.getContext('2d', { willReadFrequently: true });
  var cv = document.createElement('canvas'), vg = cv.getContext('2d');
  var cable = document.createElement('div'), fx = document.createElement('div');
  sp.width = W; sp.height = H; cv.width = VW; cv.height = VH + AIR;
  var g = sg, vel = { x: 0, y: 0 };
  [cv, cable, fx].forEach(function (e) { e.setAttribute('aria-hidden', 'true'); e.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:' + Z; });
  cv.style.imageRendering = 'pixelated';
  cable.style.display = 'none';
  var scale = 1, stand = false; // stand: ruhendes Bild ist gezeichnet
  function still() { return !!(window.FX && FX.still); }
  function resize() {
    var d = window.devicePixelRatio || 1;
    scale = Math.max(1, Math.round(1.4 * d)) / d; // ganze Geraete-Pixel, damit es scharf bleibt
    cv.style.width = VW * scale + 'px'; cv.style.height = (VH + AIR) * scale + 'px';
  }
  var home = null, gx = 0, gy = 0, act = null, actStart = 0, nextAt = 0, offSince = 0, lastScroll = 0;
  var blinkAt = 2000, happyUntil = 0, paused = false, hidden = false, pointer = null, st = {};
  // Muetze: jedes Jahr vom 1.12. bis einschliesslich 15.1. in jedem Design, sonst nur in den Weihnachtsdesigns
  var FEST = /^(design-(tannenzauber|schneegestoeber|zuckerstange|wl-weihnacht)|bx-(tanne|schnee|zucker))$/;
  var muetzeVorher = false;
  function winterzeit() { var d = new Date(); return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 15); }
  function muetze() { return winterzeit() || FEST.test(document.documentElement.getAttribute('data-sks-design') || ''); }
  function r(col, x, y, w, h) { g.fillStyle = C[col]; g.fillRect(Math.round(x), Math.round(y), w, h); }
  function blob(col, x, y, w, h, cut) {
    for (var i = 0; i < h; i++) {
      var d = Math.min(i, h - 1 - i), inset = d < cut.length ? cut[d] : 0;
      r(col, x + inset, y + i, w - 2 * inset, 1);
    }
  }
  function outline() {
    var img = g.getImageData(0, 0, W, H), d = img.data, a = new Uint8Array(W * H), x, y, i;
    for (i = 0; i < W * H; i++) a[i] = d[i * 4 + 3] > 0 ? 1 : 0;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      i = y * W + x;
      if (!a[i] && ((x && a[i - 1]) || (x < W - 1 && a[i + 1]) || (y && a[i - W]) || (y < H - 1 && a[i + W]))) {
        d[i * 4] = 23; d[i * 4 + 1] = 24; d[i * 4 + 2] = 27; d[i * 4 + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }

  // Figur ins kleine Zwischenbild zeichnen. f = Gesichtsausdruck und Haltung.
  function sprite(t, f) {
    var asleep = f.eyes === 'zu', happy = f.eyes === 'froh' || t < happyUntil;
    var hy = 8 + Math.round(Math.sin(t / (asleep ? 900 : 420)));
    var by = 32 + Math.round(Math.sin(t / (asleep ? 900 : 420) - 0.9));
    g = sg; g.clearRect(0, 0, W, H);
    var lagX = 0, lagY = 0, speed = 0;
    // Kiemen: lose Datenpixel, wellen nacheinander und ziehen nach
    ['c', 'v', 'm'].forEach(function (col, i) {
      [-1, 1].forEach(function (s) {
        var wave = Math.sin(t / (asleep ? 1100 : 300) - i * 0.9 + s) * (asleep ? 1 : 1.6);
        var droop = asleep ? 3 : happy ? -2 : 0;
        var cx = 28.5, ex = cx + s * [18, 20, 18][i] + lagX, ey = hy + [3, 11, 19][i] + wave + droop + lagY;
        var rx = cx + s * 12.5, ry = hy + [6, 11, 16][i];
        r(col, rx - 1, ry, 2, 2);
        r(col, (rx + ex) / 2 - 1, (ry + ey) / 2 - 0.5, 2, 2);
        r(col, ex - 2.5, ey - 2, 5, 5);
      });
    });
    var tw = Math.round(Math.sin(t / (speed > 120 ? 90 : 350)) * 2), dir = vel.x > 40 ? -1 : 1;
    var tx = dir > 0 ? 37 : 15;
    r('s', tx, by + 5, 4, 3); r('s', tx + dir * 3 - (dir < 0 ? 0 : 0), by + 2 + tw, 3, 4);
    blob('w', 22, by, 13, 9, [3, 1]);
    r('c', 26, by + 3, 4, 4); if (Math.sin(t / 600) > 0.6) r('w', 27, by + 4, 2, 2);
    blob('w', 17, hy, 23, 22, [5, 3, 2, 1, 1]);
    r('s', 19, hy + 19, 19, 2);
    if (muetze()) {
      [[29, 5], [26, 9], [24, 12], [23, 13], [21, 16], [20, 17]].forEach(function (z, i) { r('rot', z[0], hy - 7 + i, z[1], 1); });
      blob('w', 18, hy - 1, 21, 3, [1]);
      blob('w', 34, hy - 6, 6, 6, [2, 1]);
    }
    outline();
    // Gesicht: schaut nur kurz hin, wenn der Zeiger ganz nah ist
    var lx = f.lx || 0, ly = f.ly || 0;
    if (pointer && !asleep) {
      var dx = pointer.x + scrollX - gx, dy = pointer.y + scrollY - (gy - 22 * scale), n = Math.hypot(dx, dy);
      if (n < 110 && n > 1) { lx = Math.round(dx / n * 2); ly = Math.round(dy / n * 1.5); }
    }
    if (t > blinkAt + 140) blinkAt = t + 1800 + Math.random() * 3500;
    [22, 32].forEach(function (x) {
      x += lx; var y = hy + 8 + ly;
      if (asleep || t > blinkAt) r('k', x, y + 3, 4, 1);
      else if (happy) { r('k', x, y + 3, 1, 1); r('k', x + 1, y + 2, 2, 1); r('k', x + 3, y + 3, 1, 1); }
      else if (f.eyes === 'gross') { r('k', x - 1, y - 1, 5, 6); r('w', x, y, 2, 2); }
      else { r('k', x, y, 3, 5); r('w', x + 1, y + 1, 2, 1); }
    });
    r('p', 20 + lx, hy + 15, 3, 2); r('p', 35 + lx, hy + 15, 3, 2);
    if (f.mouth === 'o') { r('k', 27 + lx, hy + 14, 3, 4); r('m', 28 + lx, hy + 15, 1, 2); }
    else if (happy) { r('k', 27 + lx, hy + 15, 4, 1); r('m', 28 + lx, hy + 16, 2, 2); }
    else [[26, 15], [27, 16], [28, 15], [29, 16], [30, 15]].forEach(function (p) { r('k', p[0] + lx, hy + p[1], 1, 1); });
  }

  function ease(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
  function v(col, x, y, w, h) { vg.fillStyle = C[col]; vg.fillRect(Math.round(x), Math.round(y), w, h); }
  function hole(open) { // Loch mit leuchtendem Rand
    if (open <= 0.05) return;
    var w = Math.round(22 * open);
    [[-4, 0.55], [-3, 0.85], [-2, 1], [-1, 1], [0, 1], [1, 0.85], [2, 0.55]].forEach(function (l) {
      var hw = Math.round(w * l[1]);
      v('c', 36 - hw - 1, GROUND + l[0], hw * 2 + 2, 1); v('k', 36 - hw + 1, GROUND + l[0], Math.max(0, hw * 2 - 2), 1);
    });
  }
  function spot(px, py, color, rise, ms) { // Teilchen relativ zur Figur
    var e = document.createElement('span');
    e.style.cssText = 'position:absolute;left:' + (gx - VW / 2 * scale + px * scale) + 'px;top:' + (gy - GROUND * scale + py * scale) + 'px;width:' + 2 * scale + 'px;height:' + 2 * scale + 'px;background:' + C[color];
    fx.appendChild(e);
    e.animate([{ transform: 'translate(0,0)', opacity: 1 }, { transform: 'translate(' + (Math.random() * 16 - 8) + 'px,' + rise + 'px)', opacity: 0 }], { duration: ms }).onfinish = function () { e.remove(); };
  }
  function zzz(t) {
    if (t < (st.z || 0)) return; st.z = t + 1200;
    var e = document.createElement('span'); e.textContent = 'z';
    e.style.cssText = 'position:absolute;left:' + (gx + 12 * scale) + 'px;top:' + (gy - 40 * scale) + 'px;font:700 12px system-ui,sans-serif;color:' + C.c;
    fx.appendChild(e);
    e.animate([{ transform: 'translate(0,0)', opacity: 1 }, { transform: 'translate(12px,-28px)', opacity: 0 }], { duration: 1700 }).onfinish = function () { e.remove(); };
  }

  /* ---------- Sitzplaetze ---------- */
  function homes() {
    var out = [], half = VW / 2 * scale, tall = 50 * scale;
    document.querySelectorAll('[data-lumi-sitz]').forEach(function (el) {
      var b = el.getBoundingClientRect();
      if (b.width && b.top > tall && b.top < innerHeight - 10) out.push({ el: el, at: 0.82 }, { el: el, at: 0.18 });
    });
    var vw = document.documentElement.clientWidth;
    if (!out.length) out.push({ x: vw - half - 6, fy: true }, { x: half + 6, fy: true });
    return out;
  }
  function place() {
    if (!home) return;
    if (home.el) { var b = home.el.getBoundingClientRect(); gx = b.left + scrollX + b.width * home.at; gy = b.top + scrollY + 2; }
    else { gx = home.x + scrollX; if (home.fy) gy = scrollY + innerHeight - (VH - GROUND) * scale; else gy = home.y; }
  }
  function newHome() {
    var list = homes().filter(function (h) { return !home || h.el !== home.el || h.at !== home.at || h.x !== home.x; });
    if (!list.length) list = homes();
    home = list[Math.random() * list.length | 0]; if (home.fy) home = { x: home.x, y: scrollY + innerHeight - (VH - GROUND) * scale };
    place();
  }
  function visible() { var y = gy - scrollY; return y > 30 && y < innerHeight + 10; }

  /* ---------- Nummern. p = 0..1, f = Figur, out: dx, dy, clip, show ---------- */
  var ACTS = {
    ruhe: { ms: 5000, start: function () { st.ms = 20000 + Math.random() * 20000; }, run: function (p, t, f) { f.lx = p > 0.3 && p < 0.45 ? -2 : p > 0.6 && p < 0.75 ? 2 : 0; } },
    // Ein Stueck weiterhuepfen
    wandern: { ms: 1800, start: function () {
      st.key = home.el ? 'at' : 'x'; st.from = home[st.key];
      var d = (Math.random() < 0.5 ? -1 : 1) * (home.el ? 0.15 + Math.random() * 0.15 : 50 + Math.random() * 60);
      var lo = home.el ? 0.12 : VW / 2 * scale, hi = home.el ? 0.88 : document.documentElement.clientWidth - VW / 2 * scale;
      if (st.from + d < lo || st.from + d > hi) d = -d;
      st.to = Math.max(lo, Math.min(hi, st.from + d));
    }, run: function (p, t, f, o) {
      home[st.key] = st.from + (st.to - st.from) * ease(p); place();
      o.dy = -Math.abs(Math.sin(p * Math.PI * 3)) * 6; f.lx = st.to > st.from ? 2 : -2;
    } },
    // Loch auf, abtauchen, woanders wieder raus
    loch: { ms: 4200, run: function (p, t, f, o) {
      if (p < 0.45) { o.hole = ease(p / 0.1) * (1 - ease((p - 0.38) / 0.07)); o.dy = 46 * ease((p - 0.14) / 0.2); o.clip = true; f.eyes = 'gross'; f.mouth = p > 0.14 ? 'o' : null; }
      else { if (!st.moved) { st.moved = true; newHome(); } ACTS.raus.run((p - 0.45) / 0.55, t, f, o); }
    } },
    raus: { ms: 2400, run: function (p, t, f, o) {
      o.clip = p < 0.8; o.hole = ease(p / 0.18) * (1 - ease((p - 0.82) / 0.16));
      var up = ease((p - 0.22) / 0.45);
      o.dy = p < 0.22 ? 46 : 46 * (1 - up) - Math.sin(Math.max(0, Math.min(1, (p - 0.67) / 0.2)) * Math.PI) * 6;
      if (p > 0.3 && p < 0.55) { f.eyes = 'gross'; f.lx = p < 0.42 ? -2 : 2; }
      if (p > 0.7) f.eyes = 'froh';
    } },
    // In Pixelstreifen zerfallen und woanders zusammensetzen
    glitch: { ms: 1800, run: function (p, t, f, o) {
      if (p >= 0.5 && !st.moved) { st.moved = true; newHome(); }
      o.glitch = 1 - Math.abs(p - 0.5) * 2;
    } },
    // Kleiner Laptop: tippt, Code-Pixel steigen auf
    tippen: { ms: 6000, run: function (p, t, f, o) {
      f.ly = 2; if (p > 0.85) { f.eyes = 'froh'; f.ly = 0; }
      o.over = function () {
        v('k', 25, 53, 22, 12); v('d', 26, 54, 20, 10); v('c', 34, 58, 4, 3); v('k', 22, 64, 28, 3); v('d', 23, 65, 26, 1);
        v('w', 27 + (Math.floor(t / 130) % 3) * 3, 63, 3, 2); v('w', 42 - (Math.floor(t / 170) % 3) * 3, 63, 3, 2);
      };
      if (t > (st.c || 0)) { st.c = t + 260; spot(20 + Math.random() * 32, 48, ['g', 'c', 'y'][Math.random() * 3 | 0], -34, 900); }
    } },
    // Ein Datenpixel faellt, Lumi schnappt es
    snack: { ms: 4500, run: function (p, t, f, o) {
      if (p < 0.45) { var y = 4 + 40 * (p / 0.45); f.ly = -2; f.mouth = p > 0.3 ? 'o' : null; o.over = function () { v('k', 33, y - 1, 6, 6); v('y', 34, y, 4, 4); }; }
      else if (p < 0.75) { f.eyes = 'froh'; o.dy = Math.floor(t / 140) % 2; }
      else { f.eyes = 'froh'; if (!st.h) { st.h = true; spot(36, 30, 'm', -30, 1000); spot(44, 34, 'm', -24, 1200); } }
    } },
    // Am Ballon abheben, Ballon platzt, plumps
    ballon: { ms: 6500, run: function (p, t, f, o) {
      var up = p < 0.7 ? 20 * ease(p / 0.45) : 20 * (1 - Math.pow(Math.min(1, (p - 0.7) / 0.1), 2));
      o.dy = -up; if (p < 0.7) { o.dx = Math.sin(t / 500) * 4 * ease(p / 0.3); f.eyes = p > 0.2 ? 'froh' : null; }
      else if (p < 0.85) { f.eyes = 'gross'; f.mouth = 'o'; }
      if (p < 0.7) o.under = function () {
        var bx = 56 + (o.dx || 0), by = 20 - up;
        for (var i = 0; i < 18; i++) v('k', bx - i * 0.6, by + 12 + i, 1, 1);
        v('k', bx - 5, by - 6, 11, 18); v('k', bx - 7, by - 3, 15, 12); v('m', bx - 4, by - 5, 9, 16); v('m', bx - 6, by - 2, 13, 10); v('w', bx - 3, by - 2, 2, 3);
      };
      else if (!st.pop) { st.pop = true; for (var i = 0; i < 10; i++) spot(52 + Math.random() * 10, 2 + Math.random() * 10, 'm', 18, 600); }
    } },
    // An einem Ladekabel von oben abseilen
    kabel: { ms: 7000, start: function () {
      var vw = document.documentElement.clientWidth;
      home = { x: vw - 50 * scale, y: scrollY + Math.min(230, innerHeight * 0.45) }; place();
    }, run: function (p, t, f, o) {
      var drop = p < 0.3 ? ease(p / 0.3) : p > 0.8 ? 1 - ease((p - 0.8) / 0.2) : 1;
      var len = gy - scrollY + 60;
      o.dy = -(len / scale) * (1 - drop); o.dx = Math.sin(t / 480) * 7 * drop; o.cable = true;
      f.eyes = p > 0.45 && p < 0.7 ? 'froh' : null;
    }, end: function () { play('loch'); } },
    // Vom Seitenrand hereinschauen
    gucken: { ms: 5000, start: function () {
      var vw = document.documentElement.clientWidth;
      st.side = Math.random() < 0.5 ? -1 : 1;
      home = { x: st.side < 0 ? VW / 2 * scale : vw - VW / 2 * scale, y: scrollY + innerHeight * (0.35 + Math.random() * 0.4) }; place();
    }, run: function (p, t, f, o) {
      var out = ease(p / 0.15) * (1 - ease((p - 0.85) / 0.15));
      if (p > 0.45 && p < 0.55) out *= 0.55;
      o.dx = st.side * (62 - 34 * out); o.edge = st.side; f.lx = -st.side * 2;
    }, end: function () { play('raus', newHome); } },
    schlafen: { ms: 14000, run: function (p, t, f, o) {
      if (p < 0.12) { f.mouth = 'o'; f.eyes = 'zu'; } else { f.eyes = 'zu'; zzz(t); }
      if (p > 0.95) { f.eyes = 'gross'; o.dy = -Math.sin((p - 0.95) / 0.05 * Math.PI) * 5; }
    } },
    huepfen: { ms: 1600, run: function (p, t, f, o) { o.dy = -Math.abs(Math.sin(p * Math.PI * 3)) * 9 * (1 - p); f.eyes = 'froh'; } }
  };
  // Von selbst: selten und abwechselnd, dazwischen rueckt Lumi etwas weiter. Laptop und Essen gibt es nur per Klick.
  var SHOW = ['loch', 'glitch', 'ballon', 'kabel', 'gucken', 'schlafen'], bag = [], walk = true;
  var CLICK = ['tippen', 'snack', 'huepfen'], clicks = 0;
  function play(name, before) {
    if (!ACTS[name]) return;
    cable.style.display = 'none'; st = {};
    if (before) before();
    act = name; actStart = performance.now();
    if (ACTS[name].start) ACTS[name].start();
  }
  function random() {
    walk = !walk;
    if (!walk) return play('wandern');
    if (!bag.length) bag = SHOW.slice().sort(function () { return Math.random() - 0.5; });
    play(bag.pop());
  }

  function frame(t) {
    requestAnimationFrame(frame);
    if (hidden || paused || (window.FX && FX.idle && act)) return;
    var ruhig = still();
    if (muetze() !== muetzeVorher) { muetzeVorher = muetze(); stand = false; } // Designwechsel auch im Standbild zeigen
    if (!ruhig) stand = false; else if (stand) return;
    if (reduced || ruhig) { home = { x: document.documentElement.clientWidth - VW / 2 * scale, fy: true }; act = 'ruhe'; actStart = t; }
    place();
    // Weggescrollt: nach kurzer Pause kommt Lumi im sichtbaren Bereich wieder raus
    var busy = act === 'kabel' || act === 'gucken';
    if (!visible() && !busy) {
      if (!offSince) offSince = t;
      if (t - offSince > 900 && t - lastScroll > 600) { offSince = 0; play(Math.random() < 0.7 ? 'raus' : 'glitch', newHome); if (act === 'glitch') { st.moved = true; actStart -= 900; } }
    } else offSince = 0;
    var a = ACTS[act], p = (t - actStart) / (st.ms || a.ms);
    if (p >= 1) {
      cable.style.display = 'none';
      if (a.end) a.end(); else if (act === 'ruhe') random(); else play('ruhe');
      a = ACTS[act]; p = Math.max(0, (performance.now() - actStart) / (st.ms || a.ms));
    }
    var f = {}, o = { dx: 0, dy: 0 };
    if (ruhig) stand = true; else a.run(p, t, f, o);
    a = null;
    sprite(t, f);
    vg.setTransform(1, 0, 0, 1, 0, 0); vg.clearRect(0, 0, VW, VH + AIR); vg.translate(0, AIR); // Luft nach oben fuer den Ballon
    // Sprite darf ueber den oberen Bildrand hinaus (Kabel), darum wird das ganze Bild verschoben
    var lift = o.cable ? o.dy : 0, slide = o.cable ? o.dx : 0;
    var sx = OX + (o.cable ? 0 : o.dx || 0), sy = OY + (o.cable ? 0 : o.dy || 0);
    if (o.hole) hole(o.hole);
    if (o.under) o.under();
    vg.save();
    if (o.clip) { vg.beginPath(); vg.rect(0, -AIR, VW, GROUND + AIR); vg.clip(); }
    if (o.glitch) {
      for (var row = 0; row < H; row += 3) {
        if (o.glitch > 0.75 && Math.random() < (o.glitch - 0.75) * 4) continue;
        vg.drawImage(sp, 0, row, W, 3, sx + Math.round((Math.random() - 0.5) * 26 * o.glitch), sy + row, W, 3);
      }
      if (Math.random() < 0.4) spot(14 + Math.random() * 44, 24 + Math.random() * 40, Math.random() < 0.5 ? 'c' : 'm', 0, 250);
    } else vg.drawImage(sp, Math.round(sx), Math.round(sy));
    vg.restore();
    if (o.over) o.over();
    var left = gx - VW / 2 * scale + slide * scale, top = gy - (GROUND + AIR) * scale + lift * scale;
    cv.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
    // Am Seitenrand nie breiter als die Seite werden (kein Querscrollen)
    var vw = document.documentElement.clientWidth, cl = Math.max(0, -(left - scrollX)), cr = Math.max(0, left - scrollX + VW * scale - vw);
    cv.style.clipPath = cl || cr ? 'inset(0 ' + cr + 'px 0 ' + cl + 'px)' : 'none';
    if (o.cable) {
      var end = gy - GROUND * scale + lift * scale + (OY + 9) * scale;
      cable.style.cssText += ';display:block;width:' + 2 * scale + 'px;background:' + C.d + ';left:' + (gx + slide * scale) + 'px;top:' + scrollY + 'px;height:' + Math.max(0, end - scrollY) + 'px';
    }
  }

  function start() {
    resize();
    // Behaelter ohne Hoehe mit overflow sichtbar: Lumi steht in Seitenkoordinaten
    var box = document.createElement('div');
    box.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:0;overflow-x:clip;overflow-y:visible;pointer-events:none;z-index:' + Z;
    box.appendChild(cable); box.appendChild(cv); box.appendChild(fx);
    document.body.appendChild(box);
    var lastW = innerWidth; // nur bei neuer Breite umziehen: am Handy aendert die Adressleiste beim Scrollen die Hoehe
    addEventListener('resize', function () { resize(); stand = false; if (innerWidth !== lastW) { lastW = innerWidth; newHome(); } });
    addEventListener('scroll', function () { stand = false; lastScroll = performance.now(); }, { passive: true });
    addEventListener('pointermove', function (e) { pointer = { x: e.clientX, y: e.clientY }; }, { passive: true });
    addEventListener('pointerdown', function (e) {
      if (hidden || Math.hypot(e.clientX + scrollX - gx, e.clientY + scrollY - (gy - 20 * scale)) > 26 * scale) return;
      happyUntil = performance.now() + 1200;
      for (var i = 0; i < 5; i++) spot(22 + Math.random() * 28, 28, 'm', -34, 800 + i * 120);
      if (still() || reduced) return;
      if (act === 'ruhe' || act === 'schlafen') play(CLICK[clicks++ % CLICK.length]);
    }, { passive: true });
    newHome(); play('raus');
    requestAnimationFrame(frame);
  }
  window.Lumi = {
    play: function (n) { play(n); },
    pause: function (x) { paused = x !== false; },
    hide: function () { hidden = true; cv.style.display = cable.style.display = fx.style.display = 'none'; },
    show: function () { hidden = false; cv.style.display = fx.style.display = ''; play('raus'); },
    get act() { return act; },
    get pos() { return { x: gx - scrollX, y: gy - scrollY }; }
  };
  if (document.readyState === 'complete') start(); else addEventListener('load', start);
})();
