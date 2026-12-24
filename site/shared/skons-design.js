// Seiten- und Bereichs-Designs aus der Kapsel anwenden (geladen von konto.js vor skons.js, auch im Testaufbau nutzbar).
// SkDesign.set('design-wl-pixel') setzt html[data-sks-design]. Die Wunschlisten-Designs kommen im Original aus
// wunschliste/themes.css: dafuer bekommt <body> ausserhalb der Wunschliste dasselbe data-theme und die Deko-Ebene (.deco),
// Schriften, Formen und Farben fuer die Bausteine der anderen Seiten stehen in skons.css (Abschnitt Formen).
// In der Wunschliste bleibt das dort gewaehlte Design (auch das fremder Listen) bestehen, dort gibt es nur den Streifen oben;
// data-sks-voll steht fuer "ganze Seite faerben".
(function () {
  'use strict';
  if (window.SkDesign) return;
  var WL = ['polarlicht', 'geschenkpapier', 'pixel', 'kaufhaus', 'magazin', 'weihnacht', 'ostern', 'herbst', 'winter', 'gold', 'sommer', 'barbie'];
  var de = document.documentElement, src = (document.currentScript || {}).src || '';
  var ROOT = src.replace(/shared\/skons-design\.js.*$/, ''), INWL = /\/wunschliste\//.test(location.pathname), cur = null;
  // Malochcraft hat ein eigenes Gesicht (Logo, Kacheln, Karte) und bleibt vorerst ohne Seiten-Design
  var OHNE = /\/malocha-craft\//.test(location.pathname);
  // Das Kapsel-Polarlicht ist dasselbe Motiv wie das der Wunschliste
  function thema(k) {
    var m = /^design-(?:wl-)?([a-z]+)$/.exec(k || '');
    return m && WL.indexOf(m[1]) >= 0 && (m[1] === 'polarlicht' || k.indexOf('design-wl-') === 0) ? m[1] : null;
  }
  function css() {
    if (document.querySelector('link[href*="wunschliste/themes.css"]')) return;
    var l = document.createElement('link'), s = document.querySelector('link[href*="shared/skons.css"]');
    l.rel = 'stylesheet'; l.href = ROOT + 'wunschliste/themes.css';
    // vor skons.css, damit dessen Regeln zuletzt gelten
    document.head.insertBefore(l, s || null);
  }
  function koerper() {
    var b = document.body; if (!b || INWL) return;
    var t = thema(cur), d = document.querySelector('.deco[data-sks]');
    if (t) { b.setAttribute('data-theme', t); de.setAttribute('data-sks-wl', t); }
    else if (de.hasAttribute('data-sks-wl')) { b.removeAttribute('data-theme'); de.removeAttribute('data-sks-wl'); }
    if (cur && !d) {
      d = document.createElement('div'); d.className = 'deco'; d.setAttribute('data-sks', ''); d.setAttribute('aria-hidden', 'true');
      d.innerHTML = new Array(13).join('<i></i>'); b.insertBefore(d, b.firstChild);
    } else if (!cur && d) d.remove();
  }
  function set(k) {
    cur = !OHNE && k && /^(design|bx)-[a-z0-9-]+$/.test(k) ? k : null;
    if (cur) { de.setAttribute('data-sks-design', cur); if (!INWL) { css(); de.setAttribute('data-sks-voll', ''); } } else { de.removeAttribute('data-sks-design'); de.removeAttribute('data-sks-voll'); }
    if (document.body) koerper(); else document.addEventListener('DOMContentLoaded', koerper);
  }
  window.SkDesign = { set: set, get: function () { return cur; } };
})();
