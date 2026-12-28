// Hub: oben Gaming | 3D. Gaming = oeffentliche Profile aus public.hub_list (supabase/hub.sql, 16_hub_werkstatt.sql),
// auch ohne Anmeldung, als breite Karten abwechselnd von links und rechts; 3D = werkstatt.js.
// Recap je Karte nur fuer Angemeldete mit Freigabe (rb_view). "Ganzes Profil" und "Was wird gezeigt?" sind Fenster
// (am Handy als Blatt von unten) und schliessen mit X, Esc, Klick daneben oder Zurueck.
// Dazu die "Das ist neu"-Tour: einmal je Browser (localStorage skeison-tour), mit ?tour=1 jederzeit wieder.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var CDN = 'https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/';
  var AV_BASE = 'https://pumdupjmmvimlxqvuymg.supabase.co/storage/v1/object/public/avatars/';
  var KIND = { valorant: 'Valorant', steam: 'Steam', minecraft: 'Minecraft', discord: 'Discord', epic: 'Epic', xbox: 'Xbox', playstation: 'PlayStation',
    nintendo: 'Nintendo', battlenet: 'Battle.net', ea: 'EA', ubisoft: 'Ubisoft', lol: 'LoL', twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok' };
  var list = [];
  var NEW_DAYS = 30;
  var ruhig = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function isNew(p) { return p.since && Date.now() - new Date(p.since).getTime() < NEW_DAYS * 864e5; }
  function color(c) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#ffcb05'; }
  function games(p) { return (p.games || []).filter(function (g) { return /^\d+$/.test(String(g.appid)); }); }
  function hours(p) { return p.hours > 0 ? Math.round(p.hours).toLocaleString('de-DE') : ''; }
  function avatar(p) {
    var pic = p.avatar_url && String(p.avatar_url).indexOf(AV_BASE) === 0;
    return '<div class="av" style="--c:' + color(p.color) + '">' + (pic ? '<img src="' + esc(p.avatar_url) + '" alt="" loading="lazy">' : esc(p.avatar || '🎮')) + '</div>';
  }
  function kinds(p) {
    return '<div class="kinds"><span class="kind">Gaming</span>' + (isNew(p) ? '<span class="kind k3">Neu dabei</span>' : '') + '</div>';
  }
  function kinds2(p) { return (p.kinds || []).map(function (k) { return KIND[k] || k; }); }
  function cover(gs, cls) {
    return '<div class="' + cls + (gs.length ? '' : ' none') + '" aria-hidden="true">' + gs.map(function (g) { return '<i style="background-image:url(' + CDN + g.appid + '/header.jpg)"></i>'; }).join('') + '</div>';
  }
  var prozent = function (n) { return Number(n).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %'; };

  // Eine Zeile: Karte ohne Name und Bild, daneben gross und ausgeblendet der Name mit ein paar Fakten.
  // Im Quelltext steht der Name zuerst (Screenreader, Handy).
  function row(p, n) {
    var gs = games(p), fakten = [];
    if (p.since) fakten.push(['Im Hub seit', new Date(p.since).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })]);
    if (p.oft && p.oft.name) fakten.push([p.oft.wie === 'gerade' ? 'Gerade oft gespielt' : 'Am meisten gespielt', p.oft.name]);
    if ((p.kinds || []).length) fakten.push(['Unterwegs auf', kinds2(p).join(', ')]);
    var erf = (p.erfolge || []).slice(0, 3);
    return '<article class="prow' + (n % 2 ? ' r' : '') + '" data-i="' + n + '">' +
      '<div class="side"><h2 class="gross">' + esc(p.name) + '</h2>' + (p.me ? '<p class="du">Das bist du</p>' : '') + '<div class="strich"></div>' +
      '<dl class="fakten">' + fakten.map(function (f) { return '<div><dt>' + esc(f[0]) + '</dt><dd>' + esc(f[1]) + '</dd></div>'; }).join('') + '</dl></div>' +
      '<div class="pc hcard"><div class="pc-top">' +
      (hours(p) ? '<div class="std"><b data-n="' + Math.round(p.hours) + '">' + hours(p) + '</b><span>Stunden gespielt</span></div>' : '<div class="std leer"><span>Spielzeit nicht öffentlich</span></div>') +
      '<button class="btn ghost" type="button" data-pf="' + n + '">Ganzes Profil<span class="sr"> von ' + esc(p.name) + '</span></button></div>' +
      (p.tagline ? '<p class="spruch">' + esc(p.tagline) + '</p>' : '') +
      (gs.length ? '<h3>Lieblingsspiele</h3><ul class="drei">' + gs.map(function (g) {
        return '<li class="spiel"><img src="' + CDN + g.appid + '/header.jpg" alt="" loading="lazy"><span>' + esc(g.name) + '</span></li>'; }).join('') + '</ul>' : '') +
      (erf.length ? '<h3>Seltenste Errungenschaften</h3><ul class="drei">' + erf.map(function (a) {
        var done = Number(a.done) || 0, total = Number(a.total) || 0;
        return '<li class="erf"><b>' + esc(a.n) + '</b><span>nur ' + esc(prozent(a.p)) + ' haben das</span><span>' + esc(a.spiel || '') + (total ? ' · ' + done + ' von ' + total : '') + '</span>' +
          (total && done < total ? '<i class="balken"><i style="width:' + Math.round(done / total * 100) + '%"></i></i>' : '') + '</li>'; }).join('') + '</ul>' : '') +
      '<div class="recap"></div></div></article>';
  }

  // Recap: je Jahr das meistgespielte Spiel aus den Rueckblicken (Rang 1), nur mit Freigabe
  function stunden(wert) {
    var m = /([\d.]+(?:,\d+)?)\s*(std|h\b|stunden|min)/i.exec(wert || '');
    if (!m) return 0;
    var n = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
    return /min/i.test(m[2]) ? n / 60 : n;
  }
  function recap(p, el) {
    if (!Api.user || !p.id) return;
    Api.rpc('rb_view', { p_user: p.id }).then(function (d) {
      if (d && window.Ohne) d = window.Ohne.rueckblicke(d, d.ohne);
      var jahre = {};
      ((d && d.rueckblicke) || []).forEach(function (r) {
        (r.eintraege || []).forEach(function (e) {
          if (e.art !== 'spiel' || e.rang !== 1) return;
          var h = stunden(e.wert);
          if (!jahre[r.jahr] || h > jahre[r.jahr].h) jahre[r.jahr] = { name: e.name, h: h };
        });
      });
      var ys = Object.keys(jahre).map(Number).sort().slice(-5);
      if (!ys.length || !el.isConnected) return;
      var max = Math.max.apply(null, ys.map(function (y) { return jahre[y].h; })) || 1;
      el.innerHTML = '<h3>Recap: meistgespielt je Jahr</h3><ol class="jahre">' + ys.map(function (y) {
        var j = jahre[y];
        return '<li><i style="--h:' + Math.max(6, Math.round(j.h / max * 84)) + 'px"></i><span class="jahr">' + y + '</span><b>' + esc(j.name) + '</b>' +
          (j.h ? '<span>' + Math.round(j.h).toLocaleString('de-DE') + ' Std.</span>' : '') + '</li>'; }).join('') + '</ol>';
    }, function () { /* nicht freigegeben: nichts zeigen */ });
  }

  // Spielbild nicht ladbar: Platz bleibt, der Name steht ohnehin darunter
  $('profile').addEventListener('error', function (e) { if (e.target.tagName === 'IMG') e.target.classList.add('fehlt'); }, true);

  function zaehle(el) {
    var n = +el.dataset.n, t0 = performance.now();
    (function s(t) {
      var k = Math.min(1, Math.max(0, (t - t0) / 1200));
      el.textContent = Math.round(n * (1 - Math.pow(1 - k, 3))).toLocaleString('de-DE');
      if (k < 1) requestAnimationFrame(s);
    })(t0);
  }
  var io = window.IntersectionObserver && new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      e.target.classList.add('in');
      var z = e.target.querySelector('[data-n]'); if (z && !ruhig) zaehle(z);
      recap(list[+e.target.dataset.i], e.target.querySelector('.recap'));
    });
  }, { threshold: .08 });

  function show() {
    var g = $('profile');
    g.removeAttribute('aria-busy');
    g.innerHTML = list.length ? list.map(row).join('')
      : '<div class="hub-empty"><b>Noch niemand im Hub</b>Sei die erste Person: im Gaming-Editor unter „Öffentlich“ einschalten.</div>';
    // Erst ab hier gibt es etwas zu verstecken: ohne Beobachter bleibt alles sichtbar
    if (io && !ruhig) g.classList.add('gleiten');
    Array.prototype.forEach.call(g.querySelectorAll('.prow'), function (r) {
      if (io) io.observe(r); else { r.classList.add('in'); recap(list[+r.dataset.i], r.querySelector('.recap')); }
    });
  }

  // ---------------------------------------------------------------- Fenster
  var openDlg = null;
  function open(d) {
    if (openDlg) openDlg.close();
    if (typeof d.showModal !== 'function') return false;   // sehr alte Browser: Link folgen
    d.showModal(); openDlg = d;
    try { history.pushState({ hubDlg: d.id }, ''); } catch (e) {}
    return true;
  }
  function closed(d) {
    if (openDlg !== d) return;
    openDlg = null;
    if (history.state && history.state.hubDlg) history.back();
  }
  [$('pfDlg'), $('infoDlg'), $('mDlg')].forEach(function (d) {
    d.addEventListener('close', function () { closed(d); });
    // Hintergrund schliesst nur, wenn Druecken UND Loslassen dort waren (sonst schliesst Text markieren und ausserhalb loslassen)
    function onBackdrop(e) { if (e.target !== d) return false; var r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; }
    var downOn = false;
    d.addEventListener('pointerdown', function (e) { downOn = onBackdrop(e); });
    d.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) { d.close(); return; }
      var bg = downOn && onBackdrop(e); downOn = false;
      if (bg) d.close();
    });
  });
  window.addEventListener('popstate', function () { if (openDlg) { var d = openDlg; openDlg = null; d.close(); } });

  function profile(p) {
    var gs = games(p), since = p.since ? new Date(p.since).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) : '';
    var facts = [];
    if (hours(p)) facts.push([hours(p), 'Std. gespielt']);
    if (since) facts.push([since, 'im Hub seit']);
    if ((p.kinds || []).length) facts.push([p.kinds.length, p.kinds.length === 1 ? 'Konto' : 'Konten']);
    $('pfName').textContent = p.name + (p.me ? ' (du)' : '');
    $('pfBody').innerHTML = (gs.length ? cover(gs, 'pf-cov') : '') +
      '<div class="pf-head">' + avatar(p) + '<div><b>' + esc(p.name) + '</b><p>' + esc(p.tagline || 'Ohne Spruch') + '</p></div></div>' + kinds(p) +
      (facts.length ? '<div class="pf-sec"><h3>Auf einen Blick</h3><div class="pf-facts">' + facts.map(function (f) { return '<div><b>' + esc(f[0]) + '</b><span>' + esc(f[1]) + '</span></div>'; }).join('') + '</div></div>' : '') +
      ((p.kinds || []).length ? '<div class="pf-sec"><h3>Ist unterwegs auf</h3><div class="meta">' + p.kinds.map(function (k) { return '<span class="pill">' + esc(KIND[k] || k) + '</span>'; }).join('') + '</div></div>' : '') +
      (gs.length ? '<div class="pf-sec"><h3>Lieblingsspiele</h3><ul class="pf-games">' + gs.map(function (g) {
        return '<li><img src="' + CDN + g.appid + '/header.jpg" alt="" loading="lazy"><span>' + esc(g.name) + '</span></li>'; }).join('') + '</ul></div>' : '');
    $('pfFoot').innerHTML = p.me ? '<button class="btn ghost" type="button" data-close>Schließen</button><a class="btn" href="../gaming/">Mein Profil bearbeiten</a>'
      : p.open ? '<button class="btn ghost" type="button" data-close>Schließen</button><a class="btn" href="../gaming/?u=' + encodeURIComponent(p.id) + '">Ganzes Profil ansehen</a>'
      : Api.user ? '<p class="hint">Das ganze Profil siehst du, sobald du selbst ein öffentliches Profil hast.</p><a class="btn" href="../gaming/">Zum Gaming-Editor</a>'
      : '<p class="hint">Das ganze Profil siehst du nach dem Anmelden.</p><a class="btn" href="../gaming/#anmelden">Anmelden</a>';
    open($('pfDlg'));
    if (window.HubRueckblicke) HubRueckblicke(p, $('pfBody'));   // Rueckblicke, nur mit Freigabe (hub-rueckblicke.js)
  }

  $('profile').addEventListener('click', function (e) {
    var b = e.target.closest('[data-pf]'); if (b) profile(list[+b.dataset.pf]);
  });
  $('infoGo').addEventListener('click', function (e) { if (open($('infoDlg'))) e.preventDefault(); });
  // ---------------------------------------------------------------- Umschalter Gaming | 3D (Adresse: #3d)
  var TITEL = { g: 'Wer spielt was?', d: 'Wer druckt hier was?' };
  function reiter(t, merken) {
    ['g', 'd'].forEach(function (k) {
      var on = k === t, b = $('tab-' + k);
      b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      $('teil-' + k).hidden = !on;
    });
    $('hubTitel').textContent = TITEL[t];
    if (merken) try { history.replaceState(history.state, '', t === 'd' ? '#3d' : location.pathname + location.search); } catch (e) {}
    if (t === 'd' && window.HubWerkstatt) HubWerkstatt();
  }
  $('tabs').addEventListener('click', function (e) { var b = e.target.closest('[data-t]'); if (b) reiter(b.dataset.t, true); });
  $('tabs').addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    var t = $('tab-g').getAttribute('aria-selected') === 'true' ? 'd' : 'g';
    e.preventDefault(); reiter(t, true); $('tab-' + t).focus();
  });
  window.addEventListener('hashchange', function () { reiter(location.hash === '#3d' ? 'd' : 'g'); });
  window.Hub = { $: $, esc: esc, avatar: avatar, open: open };
  // werkstatt.js laedt nach dieser Datei
  document.addEventListener('DOMContentLoaded', function () { reiter(location.hash === '#3d' ? 'd' : 'g'); });
  if (Api.user) $('ctaGo').textContent = 'Zum Gaming-Editor';

  Api.rpcOpen('hub_list').then(function (r) { list = Array.isArray(r) ? r : []; show(); startTour(); })
    .catch(function () { $('profile').removeAttribute('aria-busy'); $('profile').innerHTML = '<div class="hub-empty"><b>Der Hub lädt gerade nicht.</b>Bitte später noch einmal versuchen.</div>'; startTour(); });

  // ---------------------------------------------------------------- "Das ist neu"-Tour
  var TOUR_KEY = 'skeison-tour', TOUR_ID = '2026-12-hub2';
  var steps = [
    { center: true, h: 'Neu auf Skeison', p: 'Kurz gezeigt, was dazugekommen ist. Dauert 20 Sekunden, du kannst jederzeit überspringen.' },
    { el: 'navHub', h: 'Der Hub', p: 'Hier findest du die öffentlichen Profile der Community und ihre 3D-Werkstätten.' },
    { el: 'tabs', h: 'Gaming oder 3D', p: 'Oben umschalten. Bei 3D drehst du Modelle direkt auf der Karte.' },
    { el: 'cta', h: 'Selbst sichtbar werden', p: 'Nur wer „Im Hub zeigen“ einschaltet, erscheint hier. Ausschalten geht jederzeit im Gaming-Editor.' }
  ];
  var i = 0, dim, hl, box;
  function startTour() {
    var force = new URLSearchParams(location.search).get('tour'), seen = '';
    try { seen = localStorage.getItem(TOUR_KEY) || ''; } catch (e) { seen = TOUR_ID; }
    if (!force && seen === TOUR_ID) return;
    i = 1; tour();
  }
  function done() { i = 0; try { localStorage.setItem(TOUR_KEY, TOUR_ID); } catch (e) {} tour(); }
  function tour() {
    [dim, hl, box].forEach(function (n) { if (n) n.remove(); }); dim = hl = box = null;
    if (!i) return;
    var s = steps[i - 1];
    box = document.createElement('div'); box.className = 'tour' + (s.center ? ' center' : '');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Das ist neu');
    box.innerHTML = '<p class="eyebrow">Das ist neu · ' + i + ' / ' + steps.length + '</p><h2>' + esc(s.h) + '</h2><p>' + esc(s.p) + '</p><div class="row"><span class="dots">' +
      steps.map(function (_, j) { return '<i class="' + (j === i - 1 ? 'on' : '') + '"></i>'; }).join('') + '</span><span><button type="button" class="btn ghost" data-skip>Überspringen</button> <button type="button" class="btn" data-next>' +
      (i === steps.length ? 'Los geht’s' : 'Weiter') + '</button></span></div>';
    // Am Handy steht das Fenster immer unten; ausgeblendete Ziele (z. B. Menue) bekommen keinen Rahmen; am Handy nur die erste Karte
    var small = window.innerWidth <= 760, tgt = s.el && $(s.el);
    var r = tgt && tgt.getBoundingClientRect();
    if (s.center || !r || !r.width) { dim = document.createElement('div'); dim.className = 'tour-dim'; document.body.appendChild(dim); }
    else {
      if (r.top < 0 || r.bottom > window.innerHeight * (small ? .55 : .9)) { window.scrollTo(0, Math.max(0, r.top + window.scrollY - 90)); r = tgt.getBoundingClientRect(); }
      var y = window.scrollY, h = Math.min(r.height, 330);
      hl = document.createElement('div'); hl.className = 'tour-hl';
      Object.assign(hl.style, { left: r.left - 6 + 'px', top: r.top + y - 6 + 'px', width: r.width + 12 + 'px', height: h + 12 + 'px' });
      document.body.appendChild(hl);
      if (!small) {
        var top = Math.min(r.top + y + h + 18, y + window.innerHeight - 200), left = Math.max(12, Math.min(r.right - 340, window.innerWidth - 352));
        Object.assign(box.style, { left: left + 'px', top: top + 'px' });
      }
    }
    document.body.appendChild(box);
    box.querySelector('[data-next]').onclick = function () { if (i < steps.length) { i++; tour(); } else done(); };
    box.querySelector('[data-skip]').onclick = done;
    box.querySelector('[data-next]').focus({ preventScroll: true });
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && i) done(); });
})();
