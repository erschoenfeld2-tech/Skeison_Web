// Hub: oeffentliche Profile aus public.hub_list (supabase/hub.sql), auch ohne Anmeldung.
// Ein Klick auf eine Karte oeffnet das Profil als Fenster (#pfDlg, am Handy als Blatt von unten); "Was wird gezeigt?" ebenso (#infoDlg).
// Fenster schliessen mit X, Esc, Klick daneben oder Zurueck (Handy/App: History-Eintrag beim Oeffnen).
// Dazu die "Das ist neu"-Tour: einmal je Browser (localStorage skeison-tour), mit ?tour=1 jederzeit wieder.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var CDN = 'https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/';
  var AV_BASE = 'https://pumdupjmmvimlxqvuymg.supabase.co/storage/v1/object/public/avatars/';
  var KIND = { valorant: 'Valorant', steam: 'Steam', minecraft: 'Minecraft', discord: 'Discord', epic: 'Epic', xbox: 'Xbox', playstation: 'PlayStation',
    nintendo: 'Nintendo', battlenet: 'Battle.net', ea: 'EA', ubisoft: 'Ubisoft', lol: 'LoL', twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok' };
  var list = [], filter = 'all';
  var NEW_DAYS = 30;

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
  function cover(gs, cls) {
    return '<div class="' + cls + (gs.length ? '' : ' none') + '" aria-hidden="true">' + gs.map(function (g) { return '<i style="background-image:url(' + CDN + g.appid + '/header.jpg)"></i>'; }).join('') + '</div>';
  }
  function card(p, n) {
    var pills = (p.kinds || []).map(function (k) { return KIND[k] || k; });
    if (hours(p)) pills.unshift(hours(p) + ' Std.');
    var go = p.me ? 'Dein Profil' : p.open ? 'Profil ansehen' : 'Kurz ansehen';
    return '<article class="hcard click' + (p.me ? ' me' : '') + '">' +
      '<button class="open" type="button" data-i="' + n + '" aria-label="' + esc(p.name) + ': Profil öffnen"></button>' +
      cover(games(p), 'cov') +
      '<div class="body">' + avatar(p) + '<h3>' + esc(p.name) + (p.me ? ' <small class="muted">(du)</small>' : '') + '</h3>' +
      '<p class="tagline">' + esc(p.tagline || '') + '</p>' + kinds(p) +
      (pills.length ? '<div class="meta">' + pills.map(function (x) { return '<span class="pill">' + esc(x) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="go"><b>' + go + '</b><span class="arr" aria-hidden="true">→</span></div></div></article>';
  }
  function shown() { return list.filter(function (p) { return filter !== 'new' || isNew(p); }); }
  function show() {
    var g = $('profile');
    g.removeAttribute('aria-busy');
    if (filter === '3d') {
      $('count').textContent = 'Kommt bald';
      g.innerHTML = '<article class="hcard soon">' + cover([], 'cov') + '<div class="body"><div class="av">🧊</div><h3>3D-Werkstätten</h3>' +
        '<p class="tagline">Bald: öffentliche Seiten mit eigenen Drucken und Modellen. Bis dahin findest du den 3D-Druck unter <a href="../3d/">3D-Druck</a>.</p>' +
        '<div class="kinds"><span class="kind k3">Kommt bald</span></div></div></article>';
      return;
    }
    var s = shown();
    $('count').textContent = s.length + (s.length === 1 ? ' Profil' : ' Profile');
    g.innerHTML = s.length ? s.map(function (p) { return card(p, list.indexOf(p)); }).join('')
      : '<div class="hub-empty"><b>' + (filter === 'new' ? 'Gerade niemand neu dabei' : 'Noch niemand im Hub') + '</b>Sei die erste Person: im Gaming-Editor unter „Öffentlich“ einschalten.</div>';
  }
  function stats() {
    var h = list.reduce(function (n, p) { return n + (Number(p.hours) || 0); }, 0);
    var s = [[list.length, list.length === 1 ? 'Profil' : 'Profile'], [list.filter(isNew).length, 'neu dabei']];
    if (h > 0) s.push([Math.round(h).toLocaleString('de-DE'), 'Std. gespielt']);
    $('stats').innerHTML = s.map(function (x) { return '<div class="hub-stat"><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('');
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
  [$('pfDlg'), $('infoDlg')].forEach(function (d) {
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
    var b = e.target.closest('[data-i]'); if (b) profile(list[+b.dataset.i]);
  });
  $('infoGo').addEventListener('click', function (e) { if (open($('infoDlg'))) e.preventDefault(); });
  $('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-f]'); if (!b) return;
    filter = b.dataset.f;
    Array.prototype.forEach.call(this.children, function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
    show();
  });
  if (Api.user) $('ctaGo').textContent = 'Zum Gaming-Editor';

  Api.rpcOpen('hub_list').then(function (r) { list = Array.isArray(r) ? r : []; stats(); show(); startTour(); })
    .catch(function () { $('profile').removeAttribute('aria-busy'); $('profile').innerHTML = '<div class="hub-empty"><b>Der Hub lädt gerade nicht.</b>Bitte später noch einmal versuchen.</div>'; startTour(); });

  // ---------------------------------------------------------------- "Das ist neu"-Tour
  var TOUR_KEY = 'skeison-tour', TOUR_ID = '2026-12-hub';
  var steps = [
    { center: true, h: 'Neu auf Skeison', p: 'Kurz gezeigt, was dazugekommen ist. Dauert 20 Sekunden, du kannst jederzeit überspringen.' },
    { el: 'navHub', h: 'Der Hub', p: 'Hier findest du ab jetzt die öffentlichen Profile der Community. 3D-Werkstätten kommen dazu.' },
    { el: 'profile', h: 'Profile entdecken', p: 'Jede Karte ist ein öffentliches Profil. Antippen öffnet es im Überblick. Spielernamen stehen hier nie.' },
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
    if (tgt && small && s.el === 'profile' && tgt.firstElementChild) tgt = tgt.firstElementChild;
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
