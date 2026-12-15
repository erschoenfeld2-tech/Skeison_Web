// Early Access und Feedback fuer alle Seiten: kleine gelbe Pill "Early Access" neben dem Logo,
// Fenster mit kurzer Erklaerung und ein Feedback-Fenster wie in der Wunschliste (./?seite=feedback).
// Gesendet wird ueber dieselbe Datenbank-Funktion wl_send_feedback (supabase/wunschliste_clone_prio_feedback.sql),
// nur angemeldet. page = Bereich + Pfad (hoechstens 80 Zeichen), device wie in wunschliste/app.js (hoechstens 300).
// Braucht shared/konto.js (window.SkKonto: Fenster, Api-Lader, Anmelden).
(function () {
  'use strict';
  if (window.SkFeedback || !window.SkKonto) return;
  var K = window.SkKonto, esc = K.esc;
  var KINDS = [['idee', '💡', 'Idee', 'Was fehlt dir? Was wäre praktisch?'], ['fehler', '🐞', 'Fehler', 'Was ist passiert, und wo? Was hattest du erwartet?'],
    ['lob', '❤️', 'Lob', 'Was gefällt dir besonders?'], ['sonstiges', '💬', 'Sonstiges', 'Alles andere, was du loswerden möchtest.']];
  var ERR = { rate_limited: 'Du hast heute schon viel Feedback geschickt. Danke! Morgen geht es weiter.', too_short: 'Bitte schreib mindestens ein paar Wörter.',
    not_authenticated: 'Bitte melde dich zuerst an.', no_profile: 'Zu deinem Konto fehlt das Profil. Öffne einmal die Wunschliste.' };


  // "Deine Feedbacks" im Fenster: eigene Zeilen aus wl_feedback (RLS: nur eigene), neueste zuerst.
  // erledigt/abgelehnt verschwinden 7 Tage nach erledigt_am (Spalte aus supabase/1_feedback_bearbeitet.sql;
  // fehlt sie noch, wird ohne sie gelesen, damit die Seite auch vor dem SQL laeuft).
  var STATUS = { neu: 'Neu', geplant: 'Geplant', erledigt: 'Bearbeitet', abgelehnt: 'Abgelehnt' }, TAG = 864e5;
  function kindOf(k) { return KINDS.filter(function (x) { return x[0] === k; })[0] || KINDS[3]; }
  function dm(t) { return new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }); }
  function mine(A) {
    var q = '&user_id=eq.' + K.user().id + '&order=created_at.desc&limit=30', c = 'select=id,kind,message,status,reply,created_at';
    return A.get('wl_feedback', c + ',erledigt_am' + q).catch(function () { return A.get('wl_feedback', c + q); });
  }
  function mineHtml(rows) {
    var now = Date.now();
    rows = (rows || []).filter(function (x) { return !x.erledigt_am || new Date(x.erledigt_am).getTime() + 7 * TAG > now; });
    if (!rows.length) return '<p class="skk-fbm-empty">Noch nichts gesendet. Jede Rückmeldung hilft, auch eine kurze. 💛</p>';
    return '<ul class="skk-fbm-list">' + rows.map(function (x) {
      var k = kindOf(x.kind), st = STATUS[x.status] ? x.status : 'neu', done = st === 'erledigt' || st === 'abgelehnt';
      return '<li class="skk-fbm-item"><div class="skk-fbm-top"><span class="skk-fbm-kind">' + k[1] + ' ' + k[2] + '</span>' +
        '<span class="skk-fbm-chip is-' + st + '">' + STATUS[st] + '</span><small>' + dm(x.created_at) + '</small></div>' +
        '<p class="skk-fbm-text">' + esc(x.message) + '</p>' +
        (x.reply ? '<p class="skk-fbm-reply"><b>Antwort von Skeison:</b> ' + esc(x.reply) + '</p>' : '') +
        (done && x.erledigt_am ? '<p class="skk-fbm-del">wird am ' + dm(new Date(x.erledigt_am).getTime() + 7 * TAG) + ' gelöscht</p>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  function page() { return (K.area + ' /' + K.path + location.search).slice(0, 80); }
  function device() {
    var mode = window.WLMode ? WLMode.current() + (WLMode.get() === 'auto' ? ' (auto)' : '') : '';
    var app = K.native ? 'App' : window.matchMedia && matchMedia('(display-mode: standalone)').matches ? 'Web-App' : 'Browser';
    return [navigator.userAgent.slice(0, 180), window.innerWidth + 'x' + window.innerHeight, app, mode].join(' | ').slice(0, 300);
  }
  function fbLink() { return K.areaKey === 'wunschliste' ? './?seite=feedback' : K.root + 'wunschliste/?seite=feedback'; }

  function earlyDialog() {
    K.dialog({ eyebrow: 'Skeison · ' + K.area, title: 'Early Access', cls: 'skk-ea',
      body: '<div class="skk-ea-hero"><span class="skk-pill">Early Access</span></div>' +
        '<p class="skk-lead">Skeison ist noch jung. Vieles ist neu, wird gerade gebaut und kann sich noch ändern. Ab und zu hakt auch mal etwas.</p>' +
        '<ul class="skk-ticks"><li>Deine Daten bleiben gespeichert, auch wenn sich das Aussehen ändert.</li>' +
        '<li>Fehler, Ideen und Lob helfen am meisten: Sie landen direkt bei Skeison und fließen in die nächsten Updates ein.</li></ul>' +
        '<div class="skk-foot"><button type="button" class="skk-btn" data-skk-close>Schließen</button><button type="button" class="skk-btn skk-primary" data-fb>💡 Feedback geben</button></div>',
      init: function (b) { b.onclick = function (e) { if (e.target.closest('[data-fb]')) open(); }; } });
  }

  function open(kind) {
    if (!K.user()) {
      return K.dialog({ eyebrow: 'Early Access', title: 'Feedback geben', cls: 'skk-fbdlg',
        body: '<p class="skk-lead">Zum Feedback bitte anmelden. So kann Skeison dir antworten, und du siehst später, was aus deinem Vorschlag geworden ist.</p>' +
          '<p class="skk-fine">Ohne Konto: schreib gern im <a href="https://discord.gg/tjVKFGMRw7" target="_blank" rel="noopener">Skeison-Discord</a>.</p>' +
          '<div class="skk-foot"><button type="button" class="skk-btn" data-skk-close>Später</button><button type="button" class="skk-btn skk-primary" data-in>Anmelden</button></div>',
        init: function (b) { b.onclick = function (e) { if (e.target.closest('[data-in]')) K.login(function () { open(kind); }); }; } });
    }
    var k0 = kind || 'idee';
    K.dialog({ eyebrow: 'Early Access · ' + K.area, title: 'Feedback geben', cls: 'skk-fbdlg',
      body: '<form class="skk-form" novalidate><fieldset class="skk-kinds"><legend>Worum geht es?</legend>' + KINDS.map(function (k) {
          return '<label><input type="radio" name="kind" value="' + k[0] + '"' + (k[0] === k0 ? ' checked' : '') + '><span>' + k[1] + ' ' + k[2] + '</span></label>';
        }).join('') + '</fieldset>' +
        '<label>Deine Nachricht<textarea name="message" rows="5" maxlength="2000" required autofocus placeholder="' + esc(KINDS.filter(function (k) { return k[0] === k0; })[0][3]) + '"></textarea></label>' +
        '<p class="skk-fine">Mitgeschickt werden dein Anzeigename, diese Seite (' + esc(K.area) + ') und dein Gerät/Browser, damit sich Fehler nachstellen lassen. Sonst nichts.</p>' +
        '<p class="skk-msg" role="status"></p>' +
        '<div class="skk-foot"><a class="skk-link" href="' + fbLink() + '">Mein Feedback ansehen</a><button type="submit" class="skk-btn skk-primary">Feedback senden</button></div></form>' +
        '<section class="skk-fbm" aria-labelledby="skkFbmH"><h3 class="skk-label" id="skkFbmH">Deine Feedbacks</h3><div class="skk-fbm-box" aria-live="polite"><p class="skk-fbm-empty">Lädt …</p></div></section>',
      init: function (b) {
        var box = b.querySelector('.skk-fbm-box');
        K.api().then(mine).then(function (r) { if (box.isConnected) box.innerHTML = mineHtml(r); },
          function () { if (box.isConnected) box.innerHTML = '<p class="skk-fbm-empty">Deine Feedbacks lassen sich gerade nicht laden.</p>'; });
        b.onchange = function (e) { if (e.target.name === 'kind') b.querySelector('textarea').placeholder = KINDS.filter(function (k) { return k[0] === e.target.value; })[0][3]; };
        b.onsubmit = function (e) {
          e.preventDefault();
          var f = e.target, m = f.querySelector('.skk-msg'), btn = f.querySelector('[type=submit]'), msg = f.message.value.trim(), kd = (f.querySelector('[name=kind]:checked') || {}).value || 'sonstiges';
          if (msg.length < 5) { m.className = 'skk-msg bad'; m.textContent = ERR.too_short; return; }
          btn.disabled = true; m.className = 'skk-msg'; m.textContent = 'Wird gesendet …';
          K.api().then(function (A) { return A.rpc('wl_send_feedback', { p_kind: kd, p_message: msg, p_page: page(), p_device: device() }); }).then(function () {
            K.dialog({ eyebrow: 'Early Access', title: 'Danke! 💛', cls: 'skk-fbdlg',
              body: '<p class="skk-lead">Dein Feedback ist bei Skeison angekommen. Wenn es eine Antwort gibt, siehst du sie bei deinem Feedback in der Wunschliste.</p>' +
                '<div class="skk-foot"><a class="skk-btn" href="' + fbLink() + '">Mein Feedback ansehen</a><button type="button" class="skk-btn skk-primary" data-skk-close>Fertig</button></div>' });
          }, function (err) {
            btn.disabled = false; m.className = 'skk-msg bad';
            var c = err && err.code || '';
            m.textContent = ERR[c] || Object.keys(ERR).filter(function (x) { return c.indexOf(x) >= 0; }).map(function (x) { return ERR[x]; })[0] ||
              (err && err.status === 0 ? 'Keine Verbindung. Bitte später noch einmal.' : 'Senden hat nicht geklappt. Bitte noch einmal.');
          });
        };
      } });
  }

  // Pill neben dem Logo: Navigation der Hauptseite (.nav .brand) oder Kopfzeile der Apps (header.top .brand)
  function mount() {
    var brand = document.querySelector('.nav-bar nav.nav .brand, header.top .brand');
    if (!brand || document.querySelector('.skk-ea-pill')) return;
    var p = document.createElement('button');
    p.type = 'button'; p.className = 'skk-pill skk-ea-pill'; p.title = 'Skeison ist im Early Access: Feedback hilft';
    p.innerHTML = '<span class="skk-ea-long">Early Access</span><span class="skk-ea-short" aria-hidden="true">EA</span>';
    p.setAttribute('aria-label', 'Early Access: Hinweis und Feedback');
    brand.parentNode.insertBefore(p, brand.nextSibling);
    p.addEventListener('click', earlyDialog);
  }
  window.SkFeedback = { open: open, early: earlyDialog };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
