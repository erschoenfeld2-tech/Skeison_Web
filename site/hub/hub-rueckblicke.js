// Hub: Rueckblicke (Wrapped) im Profil-Fenster, nur fuer Angemeldete mit Freigabe (rb_view prueft Freunde/Bekannte;
// ohne Freigabe oder ohne Rueckblicke erscheint nichts). Kurz: Stunden, Jahre, staerkster Dienst, treuester Kuenstler,
// dazu die Wege zum Reiter "Rueckblicke" und zur Ausstellung. Daten und Freigabe: supabase/rb_rueckblicke.sql.
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NAMES = { spotify: 'Spotify', discord: 'Discord', twitch: 'Twitch', youtube: 'YouTube', steam: 'Steam', playstation: 'PlayStation', xbox: 'Xbox', nintendo: 'Nintendo', sonstiges: 'Sonstiges' };
  var nf = new Intl.NumberFormat('de-DE');
  window.HubRueckblicke = function (p, body) {
    if (!window.Api || !Api.user || !p || !p.id) return;
    Api.rpc('rb_view', { p_user: p.id }).then(function (d) {
      if (d && window.Ohne) d = window.Ohne.rueckblicke(d, d.ohne);
      var list = (d && d.rueckblicke) || [];
      if (!list.length || !body.isConnected) return;
      var min = 0, est = false, years = {}, by = {}, art = {};
      list.forEach(function (r) {
        if (r.minuten_geschaetzt) est = true; min += r.minuten || 0; years[r.jahr] = 1; by[r.dienst] = (by[r.dienst] || 0) + (r.minuten || 0);
        (r.eintraege || []).forEach(function (e) { if (e.art === 'kuenstler' && e.rang <= 5) art[e.name] = (art[e.name] || 0) + 1; });
      });
      var ys = Object.keys(years).map(Number).sort(), top = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; })[0];
      var fav = Object.keys(art).sort(function (a, b) { return art[b] - art[a]; })[0];
      var facts = [[(est ? '≈ ' : '') + nf.format(Math.round(min / 60)), 'Std. in Rückblicken'], [ys.length > 1 ? ys[0] + '–' + ys[ys.length - 1] : String(ys[0]), ys.length === 1 ? 'Jahr' : ys.length + ' Jahre'],
        [NAMES[top] || top, 'meiste Zeit']].concat(fav ? [[fav, art[fav] + '× in den Top 5']] : []);
      var bilder = list.reduce(function (n, r) { return n + (r.bilder || []).length; }, 0);
      var sec = document.createElement('div'); sec.className = 'pf-sec pf-rb';
      sec.innerHTML = '<h3>Rückblicke</h3><div class="pf-facts">' + facts.map(function (f) { return '<div><b>' + esc(f[0]) + '</b><span>' + esc(f[1]) + '</span></div>'; }).join('') + '</div>' +
        '<p class="pf-rb-links"><a href="../gaming/?u=' + encodeURIComponent(p.id) + '#rueckblicke">Alle Rückblicke →</a>' +
        (bilder ? ' · <a href="../gaming/rueckblicke/?u=' + encodeURIComponent(p.id) + '">Ausstellung (' + bilder + (bilder === 1 ? ' Bild' : ' Bilder') + ') →</a>' : '') + '</p>';
      body.appendChild(sec);
    }, function () { /* nicht freigegeben oder alte Datenbank: nichts zeigen */ });
  };
})();
