// Malochcraft 4: Verlaeufe zu jeder Statistik (eigene SVG-Linien, keine Fremdbibliothek). Daten: mc_zeitreihe_lesen
// (supabase/malochcraft_zeitreihe.sql), je Stunde nur Aenderungen; Luecken werden mit dem letzten Wert gefuellt.
(function () {
  'use strict';
  var MC = window.MC; if (!MC) return;
  var el = MC.el, NS = 'http://www.w3.org/2000/svg';
  var FARBEN = ['#8fd14f', '#4fc8c4', '#e9d66b', '#c3a6e8', '#f29e7a'];
  var SPANNEN = [['24h', '24 Std.', 864e2], ['7t', '7 Tage', 7 * 864e2], ['30t', '30 Tage', 30 * 864e2], ['alle', 'Gesamt', 0]];
  var cache = {}, spanne = '7t';
  function svg(tag, attr) { var e = document.createElementNS(NS, tag); for (var k in attr) e.setAttribute(k, attr[k]); return e; }

  function laden(keys) {
    var id = keys.join(',');
    if (!cache[id] || Date.now() - cache[id].t > 5 * 60000) {
      cache[id] = { t: Date.now(), p: SkKonto.api().then(function (A) { return A.pub('mc_zeitreihe_lesen', { p_seite: MC.seite, p_schluessel: keys }); }) };
      cache[id].p.catch(function () { delete cache[id]; });
    }
    return cache[id].p;
  }

  // Zeilen [schluessel, sekunden, {uuid: wert}] -> Zeitpunkte mit fortgeschriebenem Stand je Spieler (Schluessel addiert)
  function reihen(zeilen) {
    var stand = {}, punkte = [], i = 0;
    while (i < zeilen.length) {
      var t = zeilen[i][1];
      for (; i < zeilen.length && zeilen[i][1] === t; i++) { var w = zeilen[i][2]; for (var u in w) (stand[u] || (stand[u] = {}))[zeilen[i][0]] = w[u]; }
      var s = {}; for (var id in stand) { var n = 0; for (var k in stand[id]) n += stand[id][k]; s[id] = n; }
      punkte.push({ t: t, w: s });
    }
    return punkte;
  }
  function summe(w) { var s = 0; for (var u in w) s += w[u]; return s; }
  function datum(t, kurz) { return new Date(t * 1000).toLocaleString('de-DE', kurz ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }

  // box: Ziel, keys: Statistik-Schluessel (werden addiert), fmt: Zahlenformat
  function zeigen(box, keys, fmt) {
    box.textContent = ''; box.classList.add('verlauf');
    var kopf = el('div', 'v-kopf'), wahlZ = el('div', 'chips'), wahlS = el('div', 'chips v-spieler'), flaeche = el('div', 'v-flaeche'), info = el('p', 'muted klein v-info');
    kopf.appendChild(el('h3', '', 'Verlauf')); kopf.appendChild(wahlZ); box.appendChild(kopf); box.appendChild(flaeche); box.appendChild(info); box.appendChild(wahlS);
    var punkte = null, an = { alle: 0 }, nr = keys.join(',');
    box.setAttribute('data-keys', nr);
    flaeche.appendChild(el('p', 'muted klein', 'Verlauf wird geladen …'));
    if (!window.SkKonto) { leer('Verlauf gerade nicht verfügbar.'); return; }
    laden(keys).then(function (z) { if (box.getAttribute('data-keys') !== nr) return; punkte = reihen(z || []); zeichnen(); },
      function () { if (box.getAttribute('data-keys') === nr) leer('Verlauf gerade nicht verfügbar.'); });

    function leer(text) { flaeche.textContent = ''; flaeche.appendChild(el('p', 'muted klein v-leer', text)); }
    function name(u) { var p = ((MC.daten && MC.daten.spieler) || []).filter(function (x) { return x.uuid === u; })[0]; return p ? p.name : u.slice(0, 8); }
    function zeichnen() {
      wahlZ.textContent = '';
      SPANNEN.forEach(function (s) {
        var b = el('button', 'chip', s[1]); b.type = 'button'; b.setAttribute('aria-pressed', spanne === s[0] ? 'true' : 'false'); b.setAttribute('aria-selected', spanne === s[0] ? 'true' : 'false');
        b.addEventListener('click', function () { spanne = s[0]; zeichnen(); }); wahlZ.appendChild(b);
      });
      wahlS.textContent = ''; info.textContent = '';
      if (!punkte.length) { leer('Noch keine Aufzeichnung. Die Werte werden ab jetzt stündlich gesammelt.'); return; }
      var letzte = punkte[punkte.length - 1], dauer = SPANNEN.filter(function (s) { return s[0] === spanne; })[0][2];
      var bis = Math.floor(Date.now() / 1000), von = dauer ? bis - dauer : punkte[0].t;
      // Stand am linken Rand: letzter Punkt davor
      var sicht = punkte.filter(function (p) { return p.t >= von; }), davor = punkte.filter(function (p) { return p.t < von; }).pop();
      if (davor) sicht.unshift({ t: von, w: davor.w });
      if (!sicht.length) sicht = [{ t: von, w: letzte.w }];
      sicht.push({ t: bis, w: sicht[sicht.length - 1].w });

      // Spielerwahl (bis zu 4 neben "Alle zusammen")
      var rang = Object.keys(letzte.w).sort(function (a, b) { return letzte.w[b] - letzte.w[a]; });
      ['alle'].concat(rang).forEach(function (u) {
        var aktiv = u in an, b = el('button', 'chip', u === 'alle' ? 'Alle zusammen' : name(u)); b.type = 'button';
        b.setAttribute('aria-pressed', aktiv ? 'true' : 'false');
        if (aktiv) { b.style.borderColor = FARBEN[an[u]]; var pkt = el('i', 'v-pkt'); pkt.style.background = FARBEN[an[u]]; b.insertBefore(pkt, b.firstChild); }
        b.addEventListener('click', function () {
          if (u in an) { if (Object.keys(an).length > 1) delete an[u]; }
          else { var frei = [0, 1, 2, 3, 4].filter(function (f) { return Object.keys(an).every(function (k) { return an[k] !== f; }); }); if (frei.length) an[u] = frei[0]; else MC.toast('Höchstens fünf Linien'); }
          zeichnen();
        });
        wahlS.appendChild(b);
      });

      var B = Math.max(280, Math.round(flaeche.clientWidth) || 600), H = 220, L = 8, R = 8, O = 22, U = 24;
      var linien = Object.keys(an).map(function (u) { return { u: u, f: FARBEN[an[u]], w: sicht.map(function (p) { return u === 'alle' ? summe(p.w) : p.w[u] || 0; }) }; });
      var max = 0, min = Infinity; linien.forEach(function (l) { l.w.forEach(function (v) { max = Math.max(max, v); min = Math.min(min, v); }); });
      // Bei "Gesamt" ab null, sonst der Ausschnitt, damit man den Zuwachs sieht
      if (!dauer) min = 0; if (max === min) { max += 1; min = Math.max(0, min - 1); }
      function x(t) { return L + (t - von) / Math.max(1, bis - von) * (B - L - R); }
      function y(v) { return H - U - (v - min) / (max - min) * (H - O - U); }
      var g = svg('svg', { viewBox: '0 0 ' + B + ' ' + H, role: 'img', 'aria-label': 'Verlauf' });
      [0, .5, 1].forEach(function (a) {
        var v = min + (max - min) * a; g.appendChild(svg('line', { x1: L, x2: B - R, y1: y(v), y2: y(v), class: 'v-gitter' }));
        var t = svg('text', { x: L, y: y(v) - 4, class: 'v-achse' }); t.textContent = fmt(Math.round(v)); g.appendChild(t);
      });
      [[von, 'start'], [(von + bis) / 2, 'middle'], [bis, 'end']].forEach(function (a) {
        var t = svg('text', { x: x(a[0]), y: H - 6, class: 'v-achse', 'text-anchor': a[1] }); t.textContent = datum(a[0], spanne !== '24h'); g.appendChild(t);
      });
      linien.forEach(function (l) {
        var d = l.w.map(function (v, i) { return (i ? 'L' : 'M') + x(sicht[i].t).toFixed(1) + ' ' + y(v).toFixed(1); }).join('');
        if (linien.length === 1) g.appendChild(svg('path', { d: d + 'L' + x(bis) + ' ' + (H - U) + 'L' + x(sicht[0].t) + ' ' + (H - U) + 'Z', fill: l.f, class: 'v-grund' }));
        g.appendChild(svg('path', { d: d, stroke: l.f, class: 'v-linie' }));
      });
      var lot = svg('line', { y1: O, y2: H - U, class: 'v-lot', visibility: 'hidden' }); g.appendChild(lot);
      function standText(i) { return linien.map(function (l) { return (l.u === 'alle' ? 'Alle' : name(l.u)) + ': ' + fmt(l.w[i]); }).join(' · '); }
      function zuwachs() { return linien.map(function (l) { return (l.u === 'alle' ? 'Alle' : name(l.u)) + ' +' + fmt(Math.max(0, l.w[l.w.length - 1] - l.w[0])); }).join(' · '); }
      var ruhe = 'Zuwachs im Zeitraum: ' + zuwachs(); info.textContent = ruhe;
      g.addEventListener('pointermove', function (e) {
        var r = g.getBoundingClientRect(), t = von + (((e.clientX - r.left) / r.width * B) - L) / (B - L - R) * (bis - von), i = 0;
        while (i < sicht.length - 1 && sicht[i + 1].t <= t) i++;
        lot.setAttribute('x1', x(sicht[i].t)); lot.setAttribute('x2', x(sicht[i].t)); lot.setAttribute('visibility', 'visible');
        info.textContent = datum(sicht[i].t) + ' · ' + standText(i);
      });
      g.addEventListener('pointerleave', function () { lot.setAttribute('visibility', 'hidden'); info.textContent = ruhe; });
      flaeche.textContent = ''; flaeche.appendChild(g);
    }
  }
  MC.verlauf = zeigen;
})();
