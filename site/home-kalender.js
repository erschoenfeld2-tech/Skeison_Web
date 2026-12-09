// Hauptseite: Vorschau auf den eigenen Gruppen-Kalender im Abschnitt #gruppen.
// Nur wer schon einmal angemeldet war (wl-session, dieselbe Anmeldung wie Wunschliste und Gaming-Profil), sieht statt des
// Teasers "Deine Woche" (Kalender.mount mit kompakt: true aus shared/kalender.js). Umschalter Liste/Woche/Monat; die Wahl
// gilt im Konto auf allen Geraeten (grp_profile.home_view ueber grp_home_view/grp_set_home_view, supabase/kalender_vorschau.sql)
// und wird je Konto im Browser zwischengespeichert, damit die Vorschau sofort in der richtigen Ansicht startet.
// Ohne Anmeldung, bei abgelaufener Sitzung oder wenn etwas nicht laedt, bleibt der Teaser wie bisher.
(function () {
  'use strict';
  var box = document.getElementById('kalVorschau'), teaser = document.querySelector('#gruppen .teaser');
  if (!box) return;
  var sess = null;
  try { sess = JSON.parse(localStorage.getItem('wl-session')); } catch (e) { /* gesperrt */ }
  if (!sess || !sess.user || !sess.user.id) return;

  var VIEWS = ['liste', 'woche', 'monat'], STORE = 'kal-home-view', uid = sess.user.id;
  function cached() {
    try { var s = JSON.parse(localStorage.getItem(STORE) || 'null'); return s && s.u === uid && VIEWS.indexOf(s.v) >= 0 ? s.v : null; } catch (e) { return null; }
  }
  function remember(v) { try { localStorage.setItem(STORE, JSON.stringify({ u: uid, v: v })); } catch (e) {} }

  function load(src) {
    return new Promise(function (ok, fail) {
      var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s);
    });
  }
  // main.js laedt wunschliste/api.js fuer das Gaming-Bild schon; dann nicht doppelt laden
  function api() {
    if (window.Api) return Promise.resolve();
    var t = document.querySelector('script[src="wunschliste/api.js"]');
    if (!t) return load('wunschliste/api.js');
    return new Promise(function (ok, fail) { t.addEventListener('load', ok); t.addEventListener('error', fail); });
  }
  function show(on) { if (teaser) teaser.hidden = on; box.hidden = !on; }
  function back() { show(false); box.innerHTML = ''; }

  show(true);
  box.innerHTML = '<p class="kal-vorschau-laedt">Dein Kalender lädt …</p>';
  api().then(function () {
    if (!window.Api || !Api.user) throw new Error('abgemeldet');
    return window.Kalender ? null : load('shared/kalender.js');
  }).then(function () {
    var start = cached() || 'woche', touched = false;
    var k = Kalender.mount(box, {
      kompakt: true, ansicht: start, eyebrow: 'Dein Kalender', geschenkHinweise: false,
      fuss: '<div class="kal-foot"><a class="kal-btn ghost small" href="gruppen/">Ganzen Kalender öffnen <span aria-hidden="true">→</span></a></div>',
      onAnsicht: function (v) {
        if (VIEWS.indexOf(v) < 0) return;
        touched = true; remember(v);
        Api.rpc('grp_set_home_view', { p_view: v }).catch(function () { /* vor dem Einspielen der SQL-Datei: nur im Browser */ });
      }
    });
    // gespeicherte Wahl aus dem Konto (anderes Geraet); hat jemand inzwischen selbst umgeschaltet, gilt das
    Api.rpc('grp_home_view').then(function (v) {
      if (VIEWS.indexOf(v) < 0 || touched) return;
      remember(v);
      if (v !== start) k.setView(v);
    }, function () {});
  }).catch(back);
})();
