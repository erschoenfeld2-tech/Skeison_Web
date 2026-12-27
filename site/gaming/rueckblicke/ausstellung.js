// Ausstellung der Rueckblicke (?u=<user_id>, ohne: die eigene): alle Wrapped-Bilder gerahmt wie Bilder an einer Wand,
// nach Jahr gruppiert, filterbar nach Dienst. Klick oeffnet die Grossansicht als Popup (Pfeiltasten blaettern).
// Gleiche Freigabe wie die Rueckblicke (rb_view): ohne Freigabe nichts; Bilder mit Namen nur mit Sidekick-Freigabe.
// Die Bilder liegen im privaten Bucket rb-bilder und kommen als signierte Adressen (eine Stunde gueltig).
(function () {
  'use strict';
  var R = window.Rueckblicke, esc = R.esc, $ = function (id) { return document.getElementById(id); };
  var wand = $('wand'), user = new URLSearchParams(location.search).get('u');
  var d = null, filter = 'alle', bilder = [], signedMap = {};
  function urlOf(p) { return signedMap[p] || ''; }
  function fail(title, text, link) {
    wand.removeAttribute('aria-busy');
    wand.innerHTML = '<div class="ax-empty"><b>' + esc(title) + '</b>' + esc(text || '') + (link ? '<p><a class="btn small" href="' + link[1] + '">' + esc(link[0]) + '</a></p>' : '') + '</div>';
  }
  if (!window.Api || !Api.user) return fail('Bitte anmelden', 'Die Ausstellung sehen nur angemeldete, freigegebene Personen.', ['Anmelden', '../#anmelden']);
  var me = Api.user.id, id = user && /^[0-9a-f-]{36}$/i.test(user) ? user.toLowerCase() : me;
  if (id !== me) $('axBack').href = '../?u=' + encodeURIComponent(id) + '#rueckblicke';
  R.load(id, true).then(function (x) {
    if (!x) return fail('Nicht freigegeben', 'Diese Rückblicke sind nicht für dich freigegeben.', ['Zum Gaming-Profil', '../']);
    d = window.Ohne ? window.Ohne.rueckblicke(x, x.ohne) : x;
    var o = d.owner || {};
    $('axHead').innerHTML = '<span class="rb-badge" style="--c:' + esc(/^#[0-9a-f]{6}$/i.test(o.color || '') ? o.color : '#ffcb05') + ';width:52px;height:52px;font-size:1.5rem;border-radius:14px" aria-hidden="true">' + esc(o.avatar || '🎮') + '</span>' +
      '<h1>' + (d.mine ? 'Deine Ausstellung' : 'Ausstellung von ' + esc(o.name || '')) + '</h1>';
    document.title = (d.mine ? 'Deine Ausstellung' : 'Ausstellung von ' + (o.name || '')) + ' · Skeison';
    $('axLead').textContent = d.mine ? 'Deine Jahresrückblicke, gerahmt. Wer sie sieht, regelt die Freigabe der Rückblicke' + (d.sichtbarkeit === 'privat' ? ' (gerade: nur du).' : '.')
      : 'Jahresrückblicke, gerahmt wie Bilder an einer Wand.';
    d.rueckblicke.forEach(function (r) { r.bilder.forEach(function (b) { bilder.push({ r: r, b: b }); }); });
    if (!bilder.length) return fail('Noch keine Bilder', d.mine ? 'Lade im Reiter „Rückblicke“ ein Wrapped hoch: die Screenshots hängen dann hier.' : 'Hier hängen noch keine Rückblicke.', d.mine ? ['Zum Reiter Rückblicke', '../#rueckblicke'] : null);
    R.signed(bilder.map(function (x) { return x.b.pfad; })).then(function (m) { signedMap = m || {}; paint(); });
  });

  function shown() { return bilder.filter(function (x) { return filter === 'alle' || x.r.dienst === filter; }); }
  function paint() {
    var counts = {}; bilder.forEach(function (x) { counts[x.r.dienst] = (counts[x.r.dienst] || 0) + 1; });
    var fb = $('axFilter');
    fb.hidden = Object.keys(counts).length < 2;
    fb.innerHTML = '<button type="button" class="rb-chip' + (filter === 'alle' ? ' on' : '') + '" data-f="alle" aria-pressed="' + (filter === 'alle') + '">Alle <small>' + bilder.length + '</small></button>' +
      R.DIENSTE.filter(function (x) { return counts[x[0]]; }).map(function (x) { return '<button type="button" class="rb-chip' + (filter === x[0] ? ' on' : '') + '" data-f="' + x[0] + '" style="--c:' + x[3] + '" aria-pressed="' + (filter === x[0]) + '"><i aria-hidden="true"></i>' + esc(x[1]) + ' <small>' + counts[x[0]] + '</small></button>'; }).join('');
    var list = shown(), years = {};
    list.forEach(function (x, i) { (years[x.r.jahr] = years[x.r.jahr] || []).push(i); });
    wand.removeAttribute('aria-busy');
    wand.innerHTML = Object.keys(years).map(Number).sort(function (a, b) { return b - a; }).map(function (y) {
      return '<section class="ax-year"><h2>' + y + '</h2><div class="ax-row">' + years[y].map(function (i) {
        var x = list[i], b = R.BY[x.r.dienst] || R.BY.sonstiges, n = x.r.bilder.indexOf(x.b) + 1;
        return '<button type="button" class="ax-frame' + (x.b.quer ? ' quer' : '') + '" data-i="' + i + '" style="--c:' + b.color + (x.b.quer ? ';--r:' + x.b.quer : '') + '" aria-label="' + esc(R.nameOf(x.r) + ' ' + y + ', Bild ' + n + ' groß ansehen') + '">' +
          '<span class="ax-pic"><span><img alt="" loading="lazy" src="' + esc(urlOf(x.b.pfad)) + '"></span></span>' +
          '<span class="ax-plate"><i aria-hidden="true"></i>' + esc(R.nameOf(x.r)) + (x.r.bilder.length > 1 ? ' · ' + n + '/' + x.r.bilder.length : '') + '</span></button>';
      }).join('') + '</div></section>';
    }).join('');
  }

  // Querformat (auch quadratisch) bekommt nach dem Laden einen breiten Rahmen und bleibt ganz sichtbar; gemerkt fuer das
  // naechste Zeichnen (Filter). load steigt nicht auf, deshalb in der Fangphase.
  wand.addEventListener('load', function (e) {
    var img = e.target, f = img.closest && img.closest('.ax-frame'); if (!f || img.naturalWidth < img.naturalHeight) return;
    var x = shown()[+f.getAttribute('data-i')]; var r = (img.naturalWidth / img.naturalHeight).toFixed(3); if (x) x.b.quer = r;
    f.classList.add('quer'); f.style.setProperty('--r', r);
  }, true);

  $('axFilter').addEventListener('click', function (e) { var b = e.target.closest('[data-f]'); if (!b) return; filter = b.getAttribute('data-f'); paint(); });
  wand.addEventListener('click', function (e) { var b = e.target.closest('[data-i]'); if (b) big(+b.getAttribute('data-i')); });

  // Grossansicht als Popup; Pfeile und Tasten blaettern durch die gezeigten Bilder
  var cur = 0;
  function big(i) {
    var list = shown(); cur = (i + list.length) % list.length;
    var x = list[cur], w = R.openDlg(R.nameOf(x.r) + ' ' + x.r.jahr, 'Ausstellung', 'ax-big');
    var n = x.r.bilder.indexOf(x.b) + 1;
    w.body.innerHTML = '<img class="ax-big-img" alt="' + esc(R.nameOf(x.r) + ' ' + x.r.jahr + ', Bild ' + n) + '" src="' + esc(urlOf(x.b.pfad)) + '">' +
      (x.r.minuten != null ? '<p class="rb-small">' + esc(R.fmtR(x.r)) + (x.r.bilder.length > 1 ? ' · Bild ' + n + ' von ' + x.r.bilder.length : '') + '</p>' : '');
    w.foot.innerHTML = list.length > 1 ? '<span class="rb-small">' + (cur + 1) + ' von ' + list.length + '</span><span class="rb-grow"></span><div class="ax-nav"><button type="button" class="btn ghost small" data-step="-1" aria-label="Vorheriges Bild">‹ Zurück</button><button type="button" class="btn ghost small" data-step="1" aria-label="Nächstes Bild">Weiter ›</button></div>' : '';
    w.foot.onclick = function (e) { var s = e.target.closest('[data-step]'); if (s) big(cur + Number(s.getAttribute('data-step'))); };
  }
  document.addEventListener('keydown', function (e) {
    var dlg = document.querySelector('.rbdlg.ax-big[open]'); if (!dlg) return;
    if (e.key === 'ArrowRight') big(cur + 1); else if (e.key === 'ArrowLeft') big(cur - 1);
  });
})();
