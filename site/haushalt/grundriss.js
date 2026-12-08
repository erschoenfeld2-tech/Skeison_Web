// Grundriss-Geometrie fuer den Haushaltsmanager (ohne DOM): freie Raumformen im Raster und Flaechen in Zeichnungen.
// Raster: ein Raum ist eine Liste von Feldern [x, y, form] (siehe supabase/haushalt_grundriss.sql). Gerechnet wird
// intern in halben Feldern (Faktor 2), damit Haelften und Diagonalen ganzzahlige Ecken haben. Alle Stuecke sind im
// Uhrzeigersinn (Bildschirm, y nach unten) angegeben; gemeinsame Kanten zweier Stuecke laufen deshalb gegeneinander
// und heben sich beim Umriss auf.
(function () {
  'use strict';
  var PIECES = {
    F: [[0, 0], [2, 0], [2, 2], [0, 2]],
    N: [[0, 0], [2, 0], [2, 1], [0, 1]], S: [[0, 1], [2, 1], [2, 2], [0, 2]],
    W: [[0, 0], [1, 0], [1, 2], [0, 2]], E: [[1, 0], [2, 0], [2, 2], [1, 2]],
    NW: [[0, 0], [2, 0], [0, 2]], NE: [[0, 0], [2, 0], [2, 2]], SE: [[2, 0], [2, 2], [0, 2]], SW: [[0, 0], [2, 2], [0, 2]]
  };
  var COMP = { N: 'S', S: 'N', W: 'E', E: 'W', NW: 'SE', SE: 'NW', NE: 'SW', SW: 'NE' };
  var HALVES = ['N', 'E', 'S', 'W'], DIAGS = ['NW', 'NE', 'SE', 'SW'];

  function area(f) { return f === 'F' ? 1 : 0.5; }
  // Felder eines Raums (Rechteck ohne cells: volle Felder)
  function cellsOf(r) {
    if (r.cells && r.cells.length) return r.cells.map(function (c) { return [c[0], c[1], c[2]]; });
    var a = [];
    for (var y = r.y; y < r.y + r.h; y++) for (var x = r.x; x < r.x + r.w; x++) a.push([x, y, 'F']);
    return a;
  }
  // doppelte Felder weg, zwei sich ergaenzende Stuecke im selben Feld werden ein volles Feld
  function normalize(cells) {
    var by = {}, out = [];
    cells.forEach(function (c) {
      var k = c[0] + ',' + c[1], o = by[k];
      if (!o) { by[k] = [c[0], c[1], c[2]]; out.push(by[k]); return; }
      if (o[2] === 'F' || c[2] === 'F' || COMP[o[2]] === c[2]) o[2] = 'F';
      else o[2] = c[2];
    });
    return out.sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
  }
  function bbox(cells) {
    var x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    cells.forEach(function (c) { x0 = Math.min(x0, c[0]); y0 = Math.min(y0, c[1]); x1 = Math.max(x1, c[0]); y1 = Math.max(y1, c[1]); });
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  // true, wenn die Felder genau ein volles Rechteck sind (dann speichert die Seite cells = null)
  function isRect(cells) {
    var b = bbox(cells);
    return cells.length === b.w * b.h && cells.every(function (c) { return c[2] === 'F'; });
  }
  function surface(cells) { return cells.reduce(function (s, c) { return s + area(c[2]); }, 0); }

  // Kanten aller Stuecke in halben Feldern, zerlegt in Einzelschritte. Rueckgabe: offene Kanten (Umriss) und Paare
  // von Stueck-Nummern, die sich eine Kante teilen (fuer den Zusammenhang).
  function edgesOf(cells) {
    var edges = {}, owner = {}, links = [];
    cells.forEach(function (c, i) {
      var pts = PIECES[c[2]].map(function (p) { return [c[0] * 2 + p[0], c[1] * 2 + p[1]]; });
      for (var j = 0; j < pts.length; j++) {
        var a = pts[j], b = pts[(j + 1) % pts.length], dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]);
        var n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
        for (var s = 0; s < n; s++) {
          var p = [a[0] + dx * s, a[1] + dy * s], q = [p[0] + dx, p[1] + dy];
          var k = p + '>' + q, rk = q + '>' + p;
          if (edges[rk]) { delete edges[rk]; links.push([i, owner[rk]]); delete owner[rk]; }
          else { edges[k] = [p, q]; owner[k] = i; }
        }
      }
    });
    return { open: Object.keys(edges).map(function (k) { return edges[k]; }), links: links, keys: edges };
  }
  // Umriss als geschlossene Linienzuege (in halben Feldern), gerade Stuecke zusammengefasst
  function outline(cells) {
    var open = edgesOf(cells).open, from = {}, loops = [];
    open.forEach(function (e) { var k = String(e[0]); (from[k] = from[k] || []).push(e); });
    var used = new Set();
    open.forEach(function (e0) {
      if (used.has(e0)) return;
      var loop = [], e = e0, guard = 0;
      while (e && !used.has(e) && guard++ < 5000) {
        used.add(e); loop.push(e[0]);
        var nx = (from[String(e[1])] || []).filter(function (x) { return !used.has(x); })[0];
        e = nx;
      }
      // Ecken auf einer Geraden weglassen
      var pts = loop.filter(function (p, i) {
        var a = loop[(i - 1 + loop.length) % loop.length], b = loop[(i + 1) % loop.length];
        return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
      });
      if (pts.length >= 3) loops.push(pts);
    });
    return loops;
  }
  // SVG-Pfad relativ zur Ecke (ox, oy) in Feldern
  function pathD(cells, ox, oy) {
    return outline(cells).map(function (l) {
      return 'M' + l.map(function (p) { return +(p[0] / 2 - ox).toFixed(2) + ' ' + +(p[1] / 2 - oy).toFixed(2); }).join('L') + 'Z';
    }).join('');
  }
  // Zusammenhaengende Teile (Listen von Feldern); Stuecke haengen zusammen, wenn sie sich eine Kante teilen
  function components(cells) {
    var par = cells.map(function (_, i) { return i; });
    function find(i) { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; }
    edgesOf(cells).links.forEach(function (l) { par[find(l[0])] = find(l[1]); });
    var groups = {};
    cells.forEach(function (c, i) { var r = find(i); (groups[r] = groups[r] || []).push(c); });
    return Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return surface(b) - surface(a); });
  }
  // Beschriftung: groesstes Rechteck aus vollen Feldern, sonst das Feld des ersten Stuecks
  function labelBox(cells) {
    var full = {}, b = bbox(cells), best = null;
    cells.forEach(function (c) { if (c[2] === 'F') full[c[0] + ',' + c[1]] = 1; });
    for (var y = b.y; y < b.y + b.h; y++) for (var x = b.x; x < b.x + b.w; x++) {
      if (!full[x + ',' + y]) continue;
      for (var w = 1; x + w <= b.x + b.w && full[(x + w - 1) + ',' + y]; w++) {
        var h = 1;
        while (y + h < b.y + b.h && (function () { for (var i = 0; i < w; i++) if (!full[(x + i) + ',' + (y + h)]) return false; return true; })()) h++;
        // Flaeche zaehlt, ein Hauch Bevorzugung fuer quadratischere Kaesten
        var score = w * h + Math.min(w, h) * 0.01;
        if (!best || score > best.s) best = { x: x, y: y, w: w, h: h, s: score };
      }
    }
    if (best) return best;
    var c = cells[0];
    return { x: c[0], y: c[1], w: 1, h: 1 };
  }
  // Welches Stueck eines Feldes liegt unter dem Punkt (fx, fy in 0..1)?
  function pieceHas(f, fx, fy) {
    switch (f) {
      case 'F': return true;
      case 'N': return fy < 0.5; case 'S': return fy >= 0.5; case 'W': return fx < 0.5; case 'E': return fx >= 0.5;
      case 'NW': return fx + fy < 1; case 'SE': return fx + fy >= 1; case 'NE': return fx >= fy; case 'SW': return fx < fy;
    }
    return false;
  }
  function fits(a, b) { return a !== 'F' && b !== 'F' && COMP[a] === b; }
  // Verschiebt Felder
  function shift(cells, dx, dy) { return cells.map(function (c) { return [c[0] + dx, c[1] + dy, c[2]]; }); }
  // Teilen sich zwei Feld-Listen eine Kante (liegen aneinander)?
  function touching(a, b) {
    var ka = edgesOf(a).keys, kb = edgesOf(b).keys;
    return Object.keys(ka).some(function (k) { var e = ka[k]; return kb[e[1] + '>' + e[0]]; });
  }

  // ------------------------------------------------------------------ Zeichnung: Flaechen erkennen
  // Linien (Waende und Bereichsgrenzen, [x1, y1, x2, y2] in Feldern) werden an allen Schnitt- und Beruehrpunkten
  // geteilt; dann laufen wir jede Kante als "linke Hand an der Wand" ab. Jede so gefundene innere Masche mit positiver
  // Flaeche ist eine geschlossene Flaeche. Offene Enden (Wand ohne Anschluss) werden vorher abgeschnitten.
  function faces(lines) {
    var EPS = 1e-6, segs = lines.filter(function (l) { return Math.hypot(l[2] - l[0], l[3] - l[1]) > EPS; });
    var cut = segs.map(function () { return [0, 1]; });
    for (var i = 0; i < segs.length; i++) for (var j = i + 1; j < segs.length; j++) {
      var a = segs[i], b = segs[j], r = [a[2] - a[0], a[3] - a[1]], s = [b[2] - b[0], b[3] - b[1]];
      var den = r[0] * s[1] - r[1] * s[0], qp = [b[0] - a[0], b[1] - a[1]];
      if (Math.abs(den) < EPS) {
        // parallel: bei gleicher Linie Endpunkte der jeweils anderen einschneiden
        if (Math.abs(qp[0] * r[1] - qp[1] * r[0]) > EPS) continue;
        [[b[0], b[1], i, a], [b[2], b[3], i, a], [a[0], a[1], j, b], [a[2], a[3], j, b]].forEach(function (p) {
          var g = p[3], L = (g[2] - g[0]) * (g[2] - g[0]) + (g[3] - g[1]) * (g[3] - g[1]);
          var t = ((p[0] - g[0]) * (g[2] - g[0]) + (p[1] - g[1]) * (g[3] - g[1])) / L;
          if (t > EPS && t < 1 - EPS) cut[p[2]].push(t);
        });
        continue;
      }
      var t1 = (qp[0] * s[1] - qp[1] * s[0]) / den, t2 = (qp[0] * r[1] - qp[1] * r[0]) / den;
      if (t1 < -EPS || t1 > 1 + EPS || t2 < -EPS || t2 > 1 + EPS) continue;
      cut[i].push(Math.min(1, Math.max(0, t1))); cut[j].push(Math.min(1, Math.max(0, t2)));
    }
    var key = function (x, y) { return Math.round(x * 1000) + ',' + Math.round(y * 1000); };
    var pts = {}, adj = {}, ek = {};
    segs.forEach(function (l, i) {
      var ts = cut[i].sort(function (a, b) { return a - b; });
      for (var k = 0; k + 1 < ts.length; k++) {
        if (ts[k + 1] - ts[k] < EPS) continue;
        var x1 = l[0] + (l[2] - l[0]) * ts[k], y1 = l[1] + (l[3] - l[1]) * ts[k], x2 = l[0] + (l[2] - l[0]) * ts[k + 1], y2 = l[1] + (l[3] - l[1]) * ts[k + 1];
        var p = key(x1, y1), q = key(x2, y2); if (p === q || ek[p + '|' + q]) continue;
        ek[p + '|' + q] = ek[q + '|' + p] = 1;
        pts[p] = [x1, y1]; pts[q] = [x2, y2];
        (adj[p] = adj[p] || []).push(q); (adj[q] = adj[q] || []).push(p);
      }
    });
    // offene Enden abschneiden
    var changed = true;
    while (changed) {
      changed = false;
      Object.keys(adj).forEach(function (p) {
        if (adj[p].length === 1) { var q = adj[p][0]; adj[q] = adj[q].filter(function (x) { return x !== p; }); delete adj[p]; changed = true; }
        else if (!adj[p].length) delete adj[p];
      });
    }
    // Nachbarn nach Winkel sortieren
    Object.keys(adj).forEach(function (p) {
      var o = pts[p];
      adj[p].sort(function (a, b) { return Math.atan2(pts[a][1] - o[1], pts[a][0] - o[0]) - Math.atan2(pts[b][1] - o[1], pts[b][0] - o[0]); });
    });
    var seen = {}, out = [];
    Object.keys(adj).forEach(function (p0) {
      adj[p0].forEach(function (q0) {
        if (seen[p0 + '>' + q0]) return;
        var loop = [], p = p0, q = q0, guard = 0;
        while (!seen[p + '>' + q] && guard++ < 2000) {
          seen[p + '>' + q] = 1; loop.push(pts[p]);
          // naechste Kante: an q die im Uhrzeigersinn vorige Richtung (rechts herum, y nach unten = links herum am Bildschirm)
          var list = adj[q], i = list.indexOf(p), n = list[(i - 1 + list.length) % list.length];
          p = q; q = n;
        }
        var A = 0; for (var k = 0; k < loop.length; k++) { var u = loop[k], w = loop[(k + 1) % loop.length]; A += u[0] * w[1] - w[0] * u[1]; }
        if (A / 2 > 0.05 && loop.length >= 3) out.push({ pts: loop, area: A / 2 });
      });
    });
    return out;
  }
  function polyArea(pts) { var A = 0; for (var k = 0; k < pts.length; k++) { var u = pts[k], w = pts[(k + 1) % pts.length]; A += u[0] * w[1] - w[0] * u[1]; } return Math.abs(A / 2); }
  function inPoly(pts, x, y) {
    var c = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var a = pts[i], b = pts[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  // Punkt sicher im Inneren (fuer Beschriftung und Zuordnung alter Flaechen): Mitte der breitesten waagrechten Strecke
  // durch die Hoehe des Schwerpunkts, ersatzweise der Schwerpunkt
  function inner(pts) {
    var cx = 0, cy = 0, A = 0;
    for (var k = 0; k < pts.length; k++) { var u = pts[k], w = pts[(k + 1) % pts.length], c = u[0] * w[1] - w[0] * u[1]; A += c; cx += (u[0] + w[0]) * c; cy += (u[1] + w[1]) * c; }
    if (Math.abs(A) < 1e-9) return pts[0];
    cx /= 3 * A; cy /= 3 * A;
    if (inPoly(pts, cx, cy)) return [cx, cy];
    var xs = [];
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var a = pts[i], b = pts[j];
      if ((a[1] > cy) !== (b[1] > cy)) xs.push((b[0] - a[0]) * (cy - a[1]) / (b[1] - a[1]) + a[0]);
    }
    xs.sort(function (a, b) { return a - b; });
    var best = null;
    for (var m = 0; m + 1 < xs.length; m += 2) if (!best || xs[m + 1] - xs[m] > best[1] - best[0]) best = [xs[m], xs[m + 1]];
    return best ? [(best[0] + best[1]) / 2, cy] : [cx, cy];
  }

  // Abstand Punkt - Strecke und Lage t (0..1) auf der Strecke
  function nearSeg(s, x, y) {
    var dx = s[2] - s[0], dy = s[3] - s[1], L = dx * dx + dy * dy, t = L ? ((x - s[0]) * dx + (y - s[1]) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    var px = s[0] + dx * t, py = s[1] + dy * t;
    return { d: Math.hypot(x - px, y - py), t: t, len: Math.sqrt(L) };
  }
  // Umrisse (in Feldern) zu Waenden: in halbe Schritte zerlegen, doppelte (gemeinsame Kanten) einmal, gerade Stuecke zusammen
  function wallsFromLoops(loops) {
    var steps = {}, k = function (a, b) { return a < b ? a + '|' + b : b + '|' + a; };
    loops.forEach(function (l) {
      for (var i = 0; i < l.length; i++) {
        var a = l[i], b = l[(i + 1) % l.length], n = Math.round(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) * 2);
        for (var s = 0; s < n; s++) {
          var p = [a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n], q = [a[0] + (b[0] - a[0]) * (s + 1) / n, a[1] + (b[1] - a[1]) * (s + 1) / n];
          steps[k(p.join(','), q.join(','))] = [p, q];
        }
      }
    });
    var left = Object.keys(steps), used = {}, out = [];
    left.forEach(function (key) {
      if (used[key]) return; used[key] = 1;
      var s = steps[key], a = s[0].slice(), b = s[1].slice(), dx = b[0] - a[0], dy = b[1] - a[1], go = true;
      while (go) { go = false; var nb = [b[0] + dx, b[1] + dy], kk = k(b.join(','), nb.join(',')); if (steps[kk] && !used[kk]) { used[kk] = 1; b = nb; go = true; } }
      go = true;
      while (go) { go = false; var na = [a[0] - dx, a[1] - dy], ka = k(na.join(','), a.join(',')); if (steps[ka] && !used[ka]) { used[ka] = 1; a = na; go = true; } }
      out.push([a[0], a[1], b[0], b[1]]);
    });
    return out;
  }

  window.Grundriss = { PIECES: PIECES, COMP: COMP, HALVES: HALVES, DIAGS: DIAGS, area: area, cellsOf: cellsOf, normalize: normalize, bbox: bbox,
    isRect: isRect, surface: surface, outline: outline, pathD: pathD, components: components, labelBox: labelBox, pieceHas: pieceHas, fits: fits,
    shift: shift, touching: touching, faces: faces, polyArea: polyArea, inPoly: inPoly, inner: inner, nearSeg: nearSeg, wallsFromLoops: wallsFromLoops };
})();
