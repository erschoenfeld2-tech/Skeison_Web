// Skeison-Konto fuer alle Seiten: Profil-Symbol oben rechts, Konto-Fenster, Anmelden im Fenster, "Meine Apps"
// und die gelbe App-Leiste am Handy (Wunschliste, Haushalt, Games).
// Ein Konto fuer alles: dieselbe Sitzung wie die Wunschliste (localStorage "wl-session", wunschliste/api.js).
// Fehlt window.Api, wird wunschliste/api.js erst bei Bedarf nachgeladen (wie main.js beim Gaming-Teaser).
// Wichtig: Api.onAuthChange wird hier NICHT benutzt (es gibt nur einen Handler, der gehoert der Seite).
// Anmelden/Abmelden erkennt das Skript am Ereignis "storage" (andere Tabs) und an einem kurzen Blick auf Api.user.
// Nach jeder Aenderung loest es auf document das Ereignis "sk:konto" aus (detail: Profil oder null).
(function () {
  'use strict';
  if (window.SkKonto) return;
  var me = document.currentScript;
  var ROOT = me && me.src ? me.src.replace(/shared\/konto\.js(\?.*)?$/, '') : '/';
  var REL = ROOT.replace(location.origin, '');
  var SESSION = 'wl-session', CACHE = 'sk-konto-me';
  var GH = 'https://github.com/erschoenfeld2-tech/Skeison_Web/releases/download/';
  var UA = navigator.userAgent || '';
  var NATIVE = /Skeison(Wunschliste|Haushalt|Games)App\//.test(UA);
  var IOS = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var ANDROID = /Android/.test(UA);
  var STANDALONE = !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

  // Bereich der aktuellen Seite (erster Ordner unter der Wurzel)
  var PATH = location.pathname.indexOf(REL) === 0 ? location.pathname.slice(REL.length) : location.pathname.replace(/^\//, '');
  var AREA_KEY = (PATH.split('/')[0] || '').toLowerCase();
  var AREAS = { '': 'Hauptseite', 'index.html': 'Hauptseite', wunschliste: 'Wunschliste', haushalt: 'Haushalt', games: 'Skeison Games', gaming: 'Gaming',
    gruppen: 'Gruppen-Kalender', hub: 'Hub', '3d': '3D-Druck', cobblemon: 'Cobblemon', impressum: 'Impressum', datenschutz: 'Datenschutz' };
  var AREA = AREAS[AREA_KEY] || AREA_KEY;

  var APPS = [
    { key: 'wunschliste', name: 'Wunschliste', icon: 'wunschliste/icons/icon.svg', apk: GH + 'app-latest/Wunschliste.apk', file: 'Wunschliste.apk',
      sub: 'Listen, Freunde, Geschenke. Mit Benachrichtigungen.', web: 'wunschliste/', guide: 'wunschliste/app.html' },
    { key: 'haushalt', name: 'Haushalt', icon: 'haushalt/icon.svg', apk: GH + 'haushalt-latest/Haushalt.apk', file: 'Haushalt.apk',
      sub: 'Aufgaben und Maschinen. Mit Widget und Erinnerungen.', web: 'haushalt/' },
    { key: 'games', name: 'Skeison Games', icon: 'games/icon.svg', apk: GH + 'games-latest/SK-Games.apk', file: 'SK-Games.apk',
      sub: 'Spieleabend, Statistik und Sammlung.', web: 'games/' }
  ];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(s, r) { return (r || document).querySelector(s); }
  function store(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function stored(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }

  // ---------------------------------------------------------------- Api bei Bedarf laden (nie doppelt)
  var apiWait = null;
  function api() {
    if (window.Api) return Promise.resolve(window.Api);
    if (apiWait) return apiWait;
    apiWait = new Promise(function (ok, fail) {
      // Laedt die Seite api.js schon (z. B. main.js auf der Hauptseite), auf dieses Skript warten statt ein zweites
      var tag = Array.prototype.filter.call(document.scripts, function (s) { return /wunschliste\/api\.js(\?|$)/.test(s.src); })[0];
      if (!tag) { tag = document.createElement('script'); tag.src = ROOT + 'wunschliste/api.js'; document.head.appendChild(tag); }
      tag.addEventListener('load', function () { window.Api ? ok(window.Api) : fail(new Error('api')); });
      tag.addEventListener('error', function () { apiWait = null; fail(new Error('api')); });
    });
    return apiWait;
  }
  function sessionUser() {
    if (window.Api) return Api.user || null;
    var s = stored(SESSION); return s && s.user && s.user.id ? s.user : null;
  }

  // ---------------------------------------------------------------- Profil (wl_profiles), kurz zwischengespeichert
  var prof = null, uid = null;
  function loadProfile(force) {
    var u = sessionUser();
    if (!u) { prof = null; store(CACHE, null); return Promise.resolve(null); }
    var c = stored(CACHE);
    if (!force && c && c.id === u.id) prof = c;
    return api().then(function (A) {
      if (!A.user) return null;
      var q = 'id=eq.' + A.user.id + '&select=name,avatar,color,avatar_url';
      // Ohne Spalte avatar_url (aeltere Datenbank) noch einmal ohne sie
      return A.get('wl_profiles', q).catch(function () { return A.get('wl_profiles', q.replace(',avatar_url', '')); }).then(function (r) {
        var p = r && r[0]; if (!p) return prof;
        prof = { id: A.user.id, email: A.user.email, name: p.name, avatar: p.avatar, color: p.color, avatar_url: p.avatar_url || null };
        store(CACHE, prof); return prof;
      });
    }).catch(function () { return prof; });
  }
  function avatar(p, cls) {
    cls = 'skk-av' + (cls ? ' ' + cls : '');
    if (!p) return '<span class="' + cls + ' skk-av-anon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.8 4.2-5.6 7.5-5.6s6.3 1.8 7.5 5.6"/></svg></span>';
    var pic = p.avatar_url && /\/storage\/v1\/object\/public\/avatars\//.test(p.avatar_url);
    return '<span class="' + cls + '" style="--skk-c:' + esc(p.color || '#ffcb05') + '" aria-hidden="true">' +
      (pic ? '<img src="' + esc(p.avatar_url) + '" alt="" loading="lazy">' : esc(p.avatar || '🙂')) + '</span>';
  }

  // ---------------------------------------------------------------- Fenster (ein <dialog> fuer alles)
  var dlg = null, onClose = null;
  function ensureDlg() {
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.className = 'skk-dlg'; dlg.setAttribute('aria-labelledby', 'skkTitle');
    dlg.innerHTML = '<div class="skk-card"><div class="skk-head"><div><p class="skk-eyebrow" id="skkEyebrow"></p><h2 id="skkTitle"></h2></div>' +
      '<button type="button" class="skk-x" data-skk-close aria-label="Schließen"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
      '<div class="skk-body" id="skkBody"></div></div>';
    document.body.appendChild(dlg);
    // Schliesst nur, wenn Druecken UND Loslassen auf dem Hintergrund passieren (Text markieren schliesst nicht)
    var downOn = false;
    function onBackdrop(e) {
      if (e.target !== dlg) return false;
      var r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    }
    dlg.addEventListener('pointerdown', function (e) { downOn = onBackdrop(e); });
    dlg.addEventListener('click', function (e) {
      var hit = downOn && onBackdrop(e); downOn = false;
      if (hit || e.target.closest('[data-skk-close]')) return close();
      var a = e.target.closest('a[href]'); if (a && !a.target) close();   // Links fuehren weg: Fenster vorher zu
    });
    dlg.addEventListener('close', function () { document.documentElement.classList.remove('skk-lock'); var f = onClose; onClose = null; if (f) f(); });
    return dlg;
  }
  function open(o) {
    ensureDlg();
    $('#skkEyebrow', dlg).textContent = o.eyebrow || '';
    $('#skkTitle', dlg).textContent = o.title || '';
    var b = $('#skkBody', dlg); b.innerHTML = o.body || ''; b.onclick = null; b.onsubmit = null; b.onchange = null;
    dlg.className = 'skk-dlg' + (o.cls ? ' ' + o.cls : '');
    onClose = o.onClose || null;
    if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } }
    document.documentElement.classList.add('skk-lock');
    if (o.init) o.init(b);
    var first = b.querySelector('[autofocus]'); if (first) try { first.focus(); } catch (e) {}
    else try { $('.skk-x', dlg).focus({ preventScroll: true }); } catch (e) {}
    return b;
  }
  function close() { if (dlg && dlg.open) dlg.close(); else if (dlg) dlg.removeAttribute('open'); }

  var toastEl = null, toastT = 0;
  function toast(t) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'skk-toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = t; toastEl.classList.add('on'); clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.classList.remove('on'); }, 2600);
  }

  // ---------------------------------------------------------------- Konto-Fenster
  var logoutFn = null;   // Seiten mit eigener Abmeldung (Haushalt, Games: App-Bruecke, Warteschlange) haengen sich hier ein
  function profileHref() { return AREA_KEY === 'wunschliste' ? './?seite=profil' : ROOT + 'wunschliste/?seite=profil'; }
  function modeSeg() {
    if (!window.WLMode) return '';
    var cur = WLMode.get();
    return '<div class="skk-sec"><p class="skk-label">Darstellung</p><div class="skk-seg" role="radiogroup" aria-label="Darstellung">' +
      [['auto', 'Wie Gerät'], ['light', '☀️ Hell'], ['dark', '🌙 Dunkel']].map(function (o) {
        var on = cur === o[0];
        return '<button type="button" role="radio" aria-checked="' + on + '" data-mode="' + o[0] + '"' + (on ? ' class="on"' : '') + '>' + o[1] + '</button>';
      }).join('') + '</div></div>';
  }
  function row(ic, t, sub, attr) {
    return '<' + (attr.indexOf('href=') === 0 ? 'a ' : 'button type="button" ') + attr + ' class="skk-row"><span class="skk-ic" aria-hidden="true">' + ic + '</span>' +
      '<span class="skk-rt"><b>' + t + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</span><span class="skk-chev" aria-hidden="true">›</span>' +
      (attr.indexOf('href=') === 0 ? '</a>' : '</button>');
  }
  function accountDialog() {
    var u = sessionUser(); if (!u) return loginDialog();
    var p = prof || { name: '', avatar: '🙂', color: '#ffcb05' };
    var here = AREA_KEY;
    open({ eyebrow: 'Ein Konto für alles', title: 'Dein Skeison-Konto', cls: 'skk-acc',
      body: '<div class="skk-me">' + avatar(p, 'lg') + '<span><b id="skkMeName">' + esc(p.name || 'Dein Konto') + '</b><small>' + esc(u.email || '') + '</small></span></div>' +
        '<p class="skk-lead">Ein Konto für Wunschliste, Haushalt, Games, Gaming und Gruppen – du meldest dich nur einmal an.</p>' +
        '<nav class="skk-areas" aria-label="Deine Bereiche">' + [['wunschliste/', '🎁', 'Wunschliste'], ['haushalt/', '🏠', 'Haushalt'], ['games/', '🃏', 'Games'],
          ['gaming/', '🎮', 'Gaming'], ['gruppen/', '📅', 'Gruppen']].map(function (a) {
          var on = a[0] === here + '/';
          return '<a href="' + ROOT + a[0] + '"' + (on ? ' aria-current="page" class="on"' : '') + '><span aria-hidden="true">' + a[1] + '</span>' + a[2] + '</a>';
        }).join('') + '</nav>' +
        '<div class="skk-list">' +
          row('✎', 'Profil bearbeiten', 'Name, Bild, Farbe, Passwort', 'href="' + profileHref() + '"') +
          row('📱', 'Meine Apps', 'Wunschliste, Haushalt und Games fürs Handy', 'data-skk="apps"') +
          (window.SkFeedback ? row('💡', 'Feedback geben', 'Idee, Fehler oder Lob – landet direkt bei Skeison', 'data-skk="feedback"') : '') +
        '</div>' + modeSeg() +
        '<div class="skk-foot"><button type="button" class="skk-btn skk-danger" data-skk="logout">Abmelden</button><button type="button" class="skk-btn" data-skk-close>Schließen</button></div>',
      init: function (b) {
        b.onclick = function (e) {
          var m = e.target.closest('.skk-seg [data-mode]');
          if (m && window.WLMode) {
            WLMode.set(m.dataset.mode);
            Array.prototype.forEach.call(m.parentNode.children, function (x) { var on = x === m; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
            return;
          }
          var k = e.target.closest('[data-skk]'); if (!k) return;
          if (k.dataset.skk === 'apps') appsDialog();
          else if (k.dataset.skk === 'feedback' && window.SkFeedback) SkFeedback.open();
          else if (k.dataset.skk === 'logout') logout();
        };
      } });
    // Frisches Profil nachziehen (Name/Bild koennen sich in einem anderen Bereich geaendert haben)
    loadProfile(true).then(function (np) {
      if (!np || !dlg || !dlg.open || !$('#skkMeName', dlg)) return;
      $('#skkMeName', dlg).textContent = np.name || 'Dein Konto';
      var av = $('.skk-me .skk-av', dlg); if (av) av.outerHTML = avatar(np, 'lg');
    });
  }
  function logout() {
    close();
    if (logoutFn) { logoutFn(); setTimeout(check, 50); return; }
    api().then(function (A) { return A.signOut(); }).catch(function () { store(SESSION, null); })
      .then(function () { store(CACHE, null); prof = null; check(); toast('Abgemeldet'); });
  }

  // ---------------------------------------------------------------- Anmelden im Fenster
  var ERR = { invalid_grant: 'E-Mail oder Passwort stimmen nicht.', invalid_credentials: 'E-Mail oder Passwort stimmen nicht.',
    email_not_confirmed: 'Bitte bestätige zuerst deine E-Mail-Adresse (Link in der Mail).', over_request_rate_limit: 'Zu viele Versuche. Bitte warte kurz.' };
  function loginDialog(after) {
    open({ eyebrow: 'Ein Konto für alles', title: 'Anmelden', cls: 'skk-login',
      body: '<p class="skk-lead">Mit deinem Skeison-Konto: dasselbe für Wunschliste, Haushalt, Games, Gaming und Gruppen.</p>' +
        '<form class="skk-form" novalidate><label>E-Mail<input name="email" type="email" autocomplete="username" required autofocus></label>' +
        '<label>Passwort<input name="password" type="password" autocomplete="current-password" required></label>' +
        '<p class="skk-msg" role="status"></p><button class="skk-btn skk-primary skk-wide" type="submit">Anmelden</button></form>' +
        '<p class="skk-alt">Noch kein Konto? <a href="' + ROOT + 'wunschliste/?registrieren">Konto erstellen</a> · <a href="' + ROOT + 'wunschliste/?login">Passwort vergessen?</a></p>',
      init: function (b) {
        b.onsubmit = function (e) {
          e.preventDefault();
          var f = e.target, m = $('.skk-msg', f), btn = $('[type=submit]', f), email = f.email.value.trim(), pw = f.password.value;
          if (!email || !pw) { m.textContent = 'Bitte E-Mail und Passwort eingeben.'; return; }
          btn.disabled = true; m.textContent = 'Anmelden …'; m.classList.remove('bad');
          api().then(function (A) { return A.signIn(email, pw); }).then(function () {
            close(); check(); loadProfile(true).then(function (p) { render(); toast('Willkommen' + (p && p.name ? ', ' + p.name : '') + '!'); if (after) after(); });
          }, function (err) {
            btn.disabled = false; m.classList.add('bad');
            m.textContent = ERR[err && err.code] || (err && err.status === 0 ? 'Keine Verbindung. Bitte später noch einmal.' : 'Anmelden hat nicht geklappt. Bitte noch einmal.');
          });
        };
      } });
  }

  // ---------------------------------------------------------------- Meine Apps
  function appsDialog(first) {
    var list = APPS.slice(); first = first || AREA_KEY;
    list.sort(function (a, b) { return (b.key === first) - (a.key === first); });
    var how = IOS ? 'ios' : ANDROID ? 'android' : 'web';
    open({ eyebrow: 'Skeison fürs Handy', title: 'Meine Apps', cls: 'skk-apps',
      body: (how === 'ios'
        ? '<p class="skk-lead">Auf dem iPhone: Bereich in Safari öffnen, unten auf <b>Teilen</b> <span class="skk-share" aria-hidden="true">⬆︎</span> tippen, dann <b>Zum Home-Bildschirm</b>. Er startet dann wie eine App.</p>'
        : '<p class="skk-lead">' + (how === 'android' ? 'APK laden, öffnen und installieren.' : 'Für Android-Handys: APK auf dem Handy laden, öffnen und installieren.') +
          ' Beim ersten Mal fragt Android, ob der Browser Apps installieren darf: einmal erlauben. Neue Versionen meldet die App selbst.</p>') +
        '<ul class="skk-apps-list">' + list.map(function (a) {
          return '<li' + (a.key === first ? ' class="mine"' : '') + '><img src="' + ROOT + a.icon + '" alt="" width="44" height="44">' +
            '<span class="skk-rt"><b>' + esc(a.name) + (a.key === first ? ' <em>dieser Bereich</em>' : '') + '</b><small>' + esc(a.sub) + '</small></span>' +
            (how === 'ios' ? '<a class="skk-btn" href="' + ROOT + (a.guide || a.web) + '">Öffnen</a>'
              : '<a class="skk-btn skk-primary" href="' + a.apk + '" download="' + a.file + '" rel="noopener">⬇ APK</a>') + '</li>';
        }).join('') + '</ul>' +
        (how === 'web' ? '<p class="skk-fine">iPhone: Bereich in Safari öffnen → Teilen → „Zum Home-Bildschirm“. Ausführlich: <a href="' + ROOT + 'wunschliste/app.html">Wunschliste als App</a>.</p>' :
          how === 'ios' ? '<p class="skk-fine">Ausführliche Anleitung mit Bildern: <a href="' + ROOT + 'wunschliste/app.html">Wunschliste als App</a>.</p>' : '') +
        '<div class="skk-foot"><button type="button" class="skk-btn" data-skk-close>Schließen</button></div>' });
  }

  // ---------------------------------------------------------------- Profil-Symbol in der Kopfzeile
  var slot = null;
  function render() {
    var u = sessionUser();
    if (slot) {
      slot.innerHTML = u
        ? '<button type="button" class="skk-me-btn" aria-haspopup="dialog" title="Dein Skeison-Konto">' + avatar(prof || { avatar: '🙂', color: '#ffcb05' }) +
          '<span class="skk-me-n">' + esc(prof && prof.name || 'Konto') + '</span></button>'
        : '<button type="button" class="skk-in-btn" aria-haspopup="dialog" title="Ein Skeison-Konto für alles">' + avatar(null) + '<span class="skk-in-t">Anmelden</span></button>';
    }
    // Wunschliste: der Profil-Link oben bekommt das Konto-Fenster (die Profilseite bleibt dort verlinkt)
    try { document.dispatchEvent(new CustomEvent('sk:konto', { detail: u ? prof : null })); } catch (e) {}
  }
  function mount() {
    var nav = $('.nav-bar nav.nav');
    // Gaming: eigenes Profil-Menue oben rechts; dort steht ein Eintrag "Skeison-Konto" (siehe gaming/index.html)
    if (nav && !$('.me-nav', nav) && !$('#meLink')) {
      slot = document.createElement('div'); slot.className = 'skk-slot';
      nav.appendChild(slot); nav.classList.add('skk-has');
      slot.addEventListener('click', function (e) { if (e.target.closest('button')) sessionUser() ? accountDialog() : loginDialog(); });
    }
    var ml = $('#meLink');
    if (ml) ml.addEventListener('click', function (e) {
      if (!sessionUser() || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); e.stopPropagation(); accountDialog();
    });
    // Eintraege "Skeison-Konto" in fremden Menues (Gaming) und Knoepfe mit data-skk-open
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-skk-open]'); if (!b) return;
      e.preventDefault();
      var w = b.dataset.skkOpen;
      if (w === 'apps') appsDialog(); else if (w === 'login') loginDialog(); else sessionUser() ? accountDialog() : loginDialog();
    });
    render();
    appHint();
  }

  // ---------------------------------------------------------------- App-Leiste am Handy (Wunschliste, Haushalt, Games)
  var HINT_DAYS = 14;
  function appHint() {
    var app = APPS.filter(function (a) { return a.key === AREA_KEY; })[0];
    if (!app || NATIVE || STANDALONE || !(IOS || ANDROID) || window.innerWidth > 760) return;
    if (AREA_KEY === 'wunschliste' && !/\/wunschliste\/(index\.html)?$/.test(location.pathname)) return;   // nicht auf app.html/anleitung.html
    var key = 'sk-app-hint-' + app.key, t = +(stored(key) || 0);
    if (t && Date.now() - t < HINT_DAYS * 864e5) return;
    var bar = document.createElement('div'); bar.className = 'skk-appbar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'App-Hinweis');
    bar.innerHTML = '<button type="button" class="skk-appbar-go"><img src="' + ROOT + app.icon + '" alt="" width="30" height="30"><span><b>' + esc(app.name) + ' als App holen</b>' +
      '<small>' + (IOS ? 'Zum Home-Bildschirm, startet wie eine App' : 'Gratis, mit ' + (app.key === 'haushalt' ? 'Widget und Erinnerungen' : app.key === 'games' ? 'Kamera-Scan und ohne Adressleiste' : 'Benachrichtigungen')) + '</small></span>' +
      '<span class="skk-appbar-cta">Laden</span></button><button type="button" class="skk-appbar-x" aria-label="Hinweis ausblenden"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
    var after = $('.nav-bar') || $('header.top');
    if (after && after.parentNode) after.parentNode.insertBefore(bar, after.nextSibling); else document.body.insertBefore(bar, document.body.firstChild);
    bar.querySelector('.skk-appbar-go').addEventListener('click', function () { appsDialog(app.key); });
    bar.querySelector('.skk-appbar-x').addEventListener('click', function () { store(key, Date.now()); bar.remove(); });
  }

  // ---------------------------------------------------------------- An- und Abmelden erkennen
  function check() {
    var u = sessionUser(), id = u ? u.id : null;
    if (id === uid) return;
    uid = id;
    if (!id) { prof = null; store(CACHE, null); render(); return; }
    var c = stored(CACHE); prof = c && c.id === id ? c : null;
    render();
    loadProfile(!prof).then(render);
  }
  window.addEventListener('storage', function (e) { if (e.key === SESSION || e.key === null) setTimeout(check, 30); });
  setInterval(check, 1500);
  // Name oder Bild in Wunschliste/Gaming geaendert: frisch laden
  document.addEventListener('gp:me', function () { loadProfile(true).then(render); });

  window.SkKonto = {
    root: ROOT, area: AREA, areaKey: AREA_KEY, path: PATH, native: NATIVE,
    api: api, user: sessionUser, profile: function () { return prof; }, avatar: avatar, esc: esc,
    open: accountDialog, login: loginDialog, apps: appsDialog,
    dialog: open, close: close, toast: toast,
    setLogout: function (fn) { logoutFn = fn; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mount(); check(); }); else { mount(); check(); }
})();
