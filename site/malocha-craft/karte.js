// Malochcraft 4: Reiter "Karte" (vorgerenderte BlueMap-3D-Karte). Nur angemeldet: der Ordner kommt aus mc_karte_pfad.
(function () {
  'use strict';
  var MC = window.MC; if (!MC) return;
  var $ = function (id) { return document.getElementById(id); };
  var view = $('v-karte'), rahmen = $('karte-rahmen'), hinweis = $('karte-hinweis'), geladen = false;
  function angemeldet() { return !!(window.SkKonto && SkKonto.user && SkKonto.user()); }
  function sag(text, login) { hinweis.hidden = !text; $('karte-text').textContent = text || ''; $('karte-login').hidden = !login; }
  function aus() { geladen = false; rahmen.hidden = true; rahmen.textContent = ''; $('karte-gross').hidden = true; }
  function pruefen() {
    var an = angemeldet();
    Array.prototype.forEach.call(document.querySelectorAll('[data-nur-konto]'), function (e) { e.hidden = !an; });
    if (!an) { aus(); sag('Die Karte sehen nur Leute mit Skeison-Konto.', true); return; }
    if (view.hidden || geladen) return;
    geladen = true; sag('Karte wird geladen …');
    SkKonto.api().then(function (A) { return A.rpc('mc_karte_pfad', { p_seite: MC.seite }); }).then(function (pfad) {
      if (!angemeldet()) return;
      if (!/^\/[a-z0-9-]{8,80}\/$/.test(pfad || '')) { geladen = false; sag('Die Karte wird gerade hochgeladen. Schau bald wieder vorbei.'); return; }
      // Pfad kann schon eingetragen sein, bevor die Kacheln hochgeladen sind
      return fetch(pfad + 'settings.json', { cache: 'no-store' }).then(function (r) {
        if (!r.ok) { geladen = false; sag('Die Karte wird gerade hochgeladen. Schau bald wieder vorbei.'); return; }
        if (!angemeldet()) return;
        zeige(pfad);
      });
    }).catch(function () { geladen = false; sag('Die Karte ist gerade nicht erreichbar.'); });
  }
  function zeige(pfad) {
      var f = document.createElement('iframe'); f.src = pfad + 'index.html#overworld:0:70:0:600:0:0.9:0:0:perspective'; f.title = '3D-Weltkarte'; f.allowFullscreen = true;
      rahmen.textContent = ''; rahmen.appendChild(f); rahmen.hidden = false; sag('');
      var g = $('karte-gross'); g.href = pfad + 'index.html'; g.hidden = false;
  }
  document.addEventListener('sk:konto', pruefen);
  window.addEventListener('hashchange', function () { setTimeout(pruefen, 0); });
  pruefen();
})();
