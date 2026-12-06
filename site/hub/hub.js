// Hub: oeffentliche Profile aus public.hub_list (supabase/hub.sql), auch ohne Anmeldung.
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
  function avatar(p) {
    var pic = p.avatar_url && String(p.avatar_url).indexOf(AV_BASE) === 0;
    return '<div class="av" style="--c:' + color(p.color) + '">' + (pic ? '<img src="' + esc(p.avatar_url) + '" alt="" loading="lazy">' : esc(p.avatar || '🎮')) + '</div>';
  }
  function card(p) {
    var games = (p.games || []).filter(function (g) { return /^\d+$/.test(String(g.appid)); });
    var pills = (p.kinds || []).map(function (k) { return KIND[k] || k; });
    if (p.hours > 0) pills.unshift(Math.round(p.hours).toLocaleString('de-DE') + ' Std.');
    var go = p.me ? '<a href="../gaming/">Mein Profil bearbeiten →</a>'
      : p.open ? '<a href="../gaming/?u=' + encodeURIComponent(p.id) + '">Profil ansehen →</a>'
      : '<span>' + (Api.user ? 'Ganzes Profil mit eigenem öffentlichem Profil' : 'Ganzes Profil nach dem Anmelden') + '</span>';
    return '<article class="hcard' + (p.me ? ' me' : '') + '">' +
      '<div class="cov' + (games.length ? '' : ' none') + '">' + games.map(function (g) { return '<i style="background-image:url(' + CDN + g.appid + '/header.jpg)" title="' + esc(g.name) + '"></i>'; }).join('') + '</div>' +
      '<div class="body">' + avatar(p) + '<h3>' + esc(p.name) + (p.me ? ' <small class="muted">(du)</small>' : '') + '</h3>' +
      '<p class="tagline">' + esc(p.tagline || '') + '</p>' +
      '<div><span class="kind">Gaming</span>' + (isNew(p) ? '<span class="kind k3">Neu dabei</span>' : '') + '</div>' +
      (pills.length ? '<div class="meta">' + pills.map(function (x) { return '<span class="pill">' + esc(x) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="go">' + go + '</div></div></article>';
  }
  function show() {
    var g = $('profile');
    if (filter === '3d') {
      g.innerHTML = '<article class="hcard soon"><div class="cov none"></div><div class="body"><div class="av">🧊</div><h3>3D-Werkstätten</h3>' +
        '<p class="tagline">Bald: öffentliche Seiten mit eigenen Drucken und Modellen. Bis dahin findest du den 3D-Druck unter <a href="../3d/">3D-Druck</a>.</p>' +
        '<div><span class="kind k3">Kommt bald</span></div></div></article>';
      return;
    }
    var shown = list.filter(function (p) { return filter !== 'new' || isNew(p); });
    g.innerHTML = shown.length ? shown.map(card).join('')
      : '<div class="hub-empty"><b>' + (filter === 'new' ? 'Gerade niemand neu dabei' : 'Noch niemand im Hub') + '</b>Sei die erste Person: im Gaming-Editor unter „Öffentlich“ einschalten.</div>';
  }
  function stats() {
    var hours = list.reduce(function (n, p) { return n + (Number(p.hours) || 0); }, 0);
    var s = [[list.length, list.length === 1 ? 'Profil' : 'Profile'], [list.filter(isNew).length, 'neu dabei']];
    if (hours > 0) s.push([Math.round(hours).toLocaleString('de-DE'), 'Std. gespielt']);
    $('stats').innerHTML = s.map(function (x) { return '<div class="hub-stat"><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('');
  }

  $('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-f]'); if (!b) return;
    filter = b.dataset.f;
    Array.prototype.forEach.call(this.children, function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
    show();
  });
  if (Api.user) $('ctaGo').textContent = 'Zum Gaming-Editor';

  Api.rpcOpen('hub_list').then(function (r) { list = Array.isArray(r) ? r : []; stats(); show(); startTour(); })
    .catch(function () { $('profile').innerHTML = '<div class="hub-empty"><b>Der Hub lädt gerade nicht.</b>Bitte später noch einmal versuchen.</div>'; startTour(); });

  // ---------------------------------------------------------------- "Das ist neu"-Tour
  var TOUR_KEY = 'skeison-tour', TOUR_ID = '2026-12-hub';
  var steps = [
    { center: true, h: 'Neu auf Skeison', p: 'Kurz gezeigt, was dazugekommen ist. Dauert 20 Sekunden, du kannst jederzeit überspringen.' },
    { el: 'navHub', h: 'Der Hub', p: 'Hier findest du ab jetzt die öffentlichen Profile der Community. 3D-Werkstätten kommen dazu.' },
    { el: 'profile', h: 'Profile entdecken', p: 'Jede Karte ist ein öffentliches Profil. Spielernamen stehen hier nie, Werte bleiben verborgen.' },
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
