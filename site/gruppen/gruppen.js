// Seite skeison.de/gruppen/: Anmeldung (Skeison-Konto wie die Wunschliste) und der Gruppen-Kalender-Baustein.
// ?beitreten=<token> oeffnet nach der Anmeldung die Einladung in eine Gruppe, ?gruppe=<id> eine Gruppe, ?event=<id> ein Event.
// Reiter Kalender | Watchlist: ?ansicht=watchlist oeffnet die Watchlist (ohne Anmeldung nutzbar), &reihe=<id> eine Reihe darin.
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var out = $('#out'), box = $('#kalender'), bar = $('#bar'), wlBox = $('#watchlist'), k = null, w = null;
  var q = new URLSearchParams(location.search);

  function clean(key) { q.delete(key); history.replaceState(history.state, '', location.pathname + (q.toString() ? '?' + q : '')); }
  function dot() {
    if (!k) return;
    var n = k.unread, d = $('#barDot');
    d.hidden = !n; d.textContent = n > 9 ? '9+' : n;
  }

  // Die Seite bleibt immer im Grau der Hauptseite (Kalender und Watchlist einheitlich, Wunsch Eric 09.12.2026), auch mit
  // Konto-Design; Wunschliste und Games zeigen den Kalender weiter im Design des Kontos. Die Browserleiste nimmt den Seitengrund.
  if (window.Kalender && Kalender.ohneDesign) Kalender.ohneDesign(true);
  var metaColor = $('meta[name="theme-color"]');
  function pageTheme() {
    // Ausnahme: ein angelegtes Kapsel-Design (shared/skons-design.js) faerbt die ganze Seite
    if (!document.documentElement.hasAttribute('data-sks-wl')) document.body.removeAttribute('data-theme');
    var c = getComputedStyle(document.body).getPropertyValue('--bg').trim();
    if (metaColor) metaColor.setAttribute('content', /^#[0-9a-f]{3,8}$/i.test(c) ? c : '#0f0f0e');
  }
  document.addEventListener('kal:theme', pageTheme);
  document.addEventListener('wl:mode', pageTheme);

  // ------------------------------------------------ Reiter
  var tab = q.get('ansicht') === 'watchlist' ? 'watchlist' : 'kalender';
  function setUrl() {
    if (tab === 'watchlist') q.set('ansicht', 'watchlist'); else q.delete('ansicht');
    if (tab === 'watchlist' && w && w.reihe) q.set('reihe', w.reihe); else q.delete('reihe');
    history.replaceState(history.state, '', location.pathname + (q.toString() ? '?' + q : ''));
  }
  function planen(pre) {
    // Filmabend: Termin-Dialog des Kalenders vorbefuellt (Gruppe waehlbar); ohne Anmeldung erst anmelden
    if (k) return k.newEvent({ type: 'sonstiges', title: pre.title.slice(0, 80), note: pre.note });
    if (window.FX && FX.toast) FX.toast('Zum Planen bitte anmelden.');
    setTab('kalender');
  }
  function setTab(t) {
    tab = t;
    document.querySelectorAll('.grp-tabs [data-tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === tab)); });
    if (tab === 'watchlist' && !w) w = Watchlist.mount(wlBox, { planen: planen, reihe: q.get('reihe'), onView: setUrl });
    show(); setUrl(); pageTheme();
  }
  var merkeReiter = SkZurueck.reiter('grp', function (t) { setTab(t); });
  document.querySelector('.grp-tabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tab]'); if (!b || b.getAttribute('data-tab') === tab) return;
    merkeReiter(tab, b.getAttribute('data-tab'));
    setTab(b.getAttribute('data-tab'));
  });

  function show() {
    var inn = !!(window.Api && Api.user), wl = tab === 'watchlist';
    // Einladung (?beitreten=...) ueber das Registrieren hinweg mitnehmen
    var reg = $('#regLink'), ein = q.get('beitreten');
    if (reg && ein) reg.href = '../wunschliste/?registrieren&zurueck=' + encodeURIComponent('gruppen/?beitreten=' + ein);
    out.hidden = inn || wl; box.hidden = !inn || wl; bar.hidden = !inn || wl; wlBox.hidden = !wl;
    document.body.classList.toggle('grp-signed', inn && !wl);
    document.body.classList.toggle('grp-wl-on', wl);
    if (!inn) { if (k) { k.destroy(); k = null; } pageTheme(); return; }
    if (k) return k.reload();
    k = Kalender.mount(box, { gruppe: null, onChange: function () { setTimeout(dot, 50); } });
    var tok = q.get('beitreten'), g = q.get('gruppe'), ev = q.get('event');
    if (tok) { clean('beitreten'); Kalender.join(tok, function (gid) { k.setGroup(gid); }); }
    else if (g) { clean('gruppe'); k.setGroup(g); }
    if (ev) { clean('event'); k.openEvent(ev); }
    // Zaehler der Glocke nach dem ersten Laden
    setTimeout(dot, 1500);
  }

  $('#login').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, m = f.querySelector('.grp-msg'), b = f.querySelector('[type=submit]');
    m.textContent = ''; b.disabled = true;
    Api.signIn(f.email.value.trim(), f.password.value).then(function () { f.reset(); }, function (err) {
      m.textContent = /invalid|credentials/i.test(err.code || '') ? 'E-Mail oder Passwort stimmt nicht.' : 'Anmelden hat nicht geklappt. Bitte später noch einmal.';
    }).finally(function () { b.disabled = false; });
  });

  bar.addEventListener('click', function (e) {
    var b = e.target.closest('[data-b]'); if (!b || !k) return;
    var a = b.getAttribute('data-b');
    if (a === 'groups') k.openGroups();
    else if (a === 'mine') { k.setGroup(null); window.scrollTo({ top: 0 }); }
    else if (a === 'new') k.openNew();
    else if (a === 'bell') { k.openBell(); setTimeout(dot, 800); }
    else if (a === 'settings') k.openSettings();
  });

  Api.onAuthChange(function () { show(); if (w) w.reload(); });
  setTab(tab);
})();
