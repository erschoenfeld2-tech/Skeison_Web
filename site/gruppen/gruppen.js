// Seite skeison.de/gruppen/: Anmeldung (Skeison-Konto wie die Wunschliste) und der Gruppen-Kalender-Baustein.
// ?beitreten=<token> oeffnet nach der Anmeldung die Einladung in eine Gruppe, ?gruppe=<id> eine Gruppe, ?event=<id> ein Event.
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var out = $('#out'), box = $('#kalender'), bar = $('#bar'), k = null;
  var q = new URLSearchParams(location.search);

  function clean(key) { q.delete(key); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '')); }
  function dot() {
    if (!k) return;
    var n = k.unread, d = $('#barDot');
    d.hidden = !n; d.textContent = n > 9 ? '9+' : n;
  }

  // Angemeldet traegt die ganze Seite das Wunschlisten-Design des Kontos (der Kalender laedt es und meldet kal:theme);
  // die Browserleiste uebernimmt die Hintergrundfarbe wie in der Wunschliste
  var metaColor = $('meta[name="theme-color"]');
  function pageTheme() {
    var t = window.Api && Api.user && window.Kalender ? Kalender.theme : null;
    if (t) document.body.setAttribute('data-theme', t); else document.body.removeAttribute('data-theme');
    var c = getComputedStyle(document.body).getPropertyValue('--bg').trim();
    if (metaColor) metaColor.setAttribute('content', /^#[0-9a-f]{3,8}$/i.test(c) ? c : '#0a0a0b');
  }
  document.addEventListener('kal:theme', pageTheme);
  document.addEventListener('wl:mode', pageTheme);

  function show() {
    var inn = !!(window.Api && Api.user);
    out.hidden = inn; box.hidden = !inn; bar.hidden = !inn;
    document.body.classList.toggle('grp-signed', inn);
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

  Api.onAuthChange(show);
  show();
})();
