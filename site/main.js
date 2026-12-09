(function () {
  'use strict';
  var GH_USER = 'erschoenfeld2-tech';

  // Hausmesse (deutsche Zeit). Nur ein Datum ('2026-11-24') gilt fuer den ganzen Tag; mit Uhrzeit z. B.
  // start: '2026-11-24T09:00:00+01:00', end: '2026-11-24T15:00:00+01:00'. Ohne Termin steht dort "Termin folgt".
  var HAUSMESSE = { start: '2026-11-24T09:00:00+01:00', end: '2026-11-24T15:00:00+01:00', stand: '23' };

  // Projekte mit eigener Beschreibung (Repo-Name wie auf GitHub, Gross-/Kleinschreibung egal).
  // Alle weiteren oeffentlichen Repos erscheinen automatisch danach.
  var PROJECTS = [
    // look: Kachel im eigenen Aussehen des Projekts (home.css, data-look): kl = Kurslot, rb = Raumbuchung, gm = Skeison/Gaming
    { repo: 'investment-helper', look: 'kl', title: 'Kurslot', sub: 'Investment-Helper', chart: 'AAPL',
      text: 'Aktie, ETF oder Kryptowährung eingeben und eine faktenbasierte Einordnung bekommen: echter Kursverlauf, Erwartung gegen Ist-Zahlen, Schwankungstreiber und wie lange frühere Erholungen gedauert haben. Keine Anlageberatung.',
      tags: ['Kursverlauf', 'Schock & Erholung', 'Bewertung', 'Supabase Edge Function'] },
    { repo: 'raumbuchungssytem', look: 'rb', title: 'Raumbuchungssystem', sub: 'Schulprojekt · Hausmesse Stand 23', more: 'https://hausmesse.wara.de/Stand23/index.html',
      text: 'Räume über einen interaktiven Grundriss buchen und per NFC-Karte am Kartenleser einchecken. Statische Web-App mit Supabase und Row-Level-Security.',
      tags: ['NFC-Check-in', 'Grundriss', 'Supabase', 'Python'] },
    { repo: 'skeison_web', look: 'gm', title: 'Skeison Web', sub: 'Diese Seite', live: false,
      text: 'Projektübersicht, Wunschliste, Gaming-Profil und Cobblemon Server mit Ranglisten, Whitelist-Bewerbung und Live-Status.',
      tags: ['Vanilla JS', 'GitHub Pages', 'Supabase'] }
  ];

  // Kurslot-Schnittstelle (oeffentlicher Schluessel, wie im Kurslot-Frontend); Antworten werden dort zwischengespeichert
  var KURSLOT_API = 'https://lkxfxsadfxrxpsxnsqnb.supabase.co/functions/v1/market', KURSLOT_KEY = 'sb_publishable_jy_QnFrhB3RNZIItB4_8SQ_4SE9ahtz';

  var $ = function (id) { return document.getElementById(id); };
  var FX = window.FX || { roll: function (e, v) { e.textContent = v; }, whenVisible: function (e, f) { f(); }, reduced: true };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function ext(a, href) { a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; }
  function store(key, val) { try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), v: val })); } catch (e) {} }
  function stored(key, maxAge) { try { var s = JSON.parse(sessionStorage.getItem(key) || 'null'); return s && Date.now() - s.t < maxAge ? s.v : null; } catch (e) { return null; } }
  function getJson(url, opts) { return fetch(url, opts).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }

  // Alte Links auf das Profil (fruehere Startseite) fuehren jetzt zum Gaming-Profil
  if (/^#(profil|discord|server)$/.test(location.hash)) { location.replace('gaming/' + location.hash); return; }
  $('year').textContent = new Date().getFullYear();
  // Skeison Games: App-Knopf (nur am Handy per CSS) gibt es nur fuer Android, auf iPhone/iPad ausblenden
  if (/iPhone|iPad|iPod/.test(navigator.userAgent || '')) [].forEach.call(document.querySelectorAll('.sg-apk'), function (e) { e.hidden = true; e.style.display = 'none'; });

  // Hausmesse: Termin, Countdown und "laeuft gerade"
  // Mitternacht in deutscher Zeit (Winter- oder Sommerzeit) fuer ein reines Datum
  function berlinMidnight(d) {
    var t = new Date(d + 'T00:00:00+01:00').getTime();
    return new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hourCycle: 'h23' }) === '01' ? t - 3600000 : t;
  }
  var allDay = /^\d{4}-\d{2}-\d{2}$/.test(HAUSMESSE.start);
  var fairStart = !HAUSMESSE.start ? NaN : allDay ? berlinMidnight(HAUSMESSE.start) : new Date(HAUSMESSE.start).getTime();
  var fairEnd = HAUSMESSE.end ? new Date(HAUSMESSE.end).getTime() : fairStart + (allDay ? 24 : 8) * 3600000;
  // Die grosse Hausmesse-Kachel kann fehlen (Hauptseite breit): dann nur die kleine Projektkachel
  if (!isNaN(fairStart) && $('fairWhen')) {
    var day = new Date(fairStart).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
    var hm = function (ms) { return new Date(ms).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }); };
    $('fairWhen').textContent = allDay ? day : day + ', ' + hm(fairStart) + (HAUSMESSE.end ? '–' + hm(fairEnd) : '') + ' Uhr';
    var fairTick = function () {
      var now = Date.now(), p = function (n) { return String(n).padStart(2, '0'); };
      var before = now < fairStart, during = !before && now < fairEnd;
      $('fairCd').hidden = !before; $('fairLive').hidden = before;
      $('fairLive').classList.toggle('over', !before && !during);
      $('fairLiveText').textContent = during ? 'Die Hausmesse läuft – besuch uns an Stand ' + HAUSMESSE.stand + '!' : 'Danke für euren Besuch an Stand ' + HAUSMESSE.stand + '!';
      if (!before) return;
      var s = Math.floor((fairStart - now) / 1000);
      FX.roll($('fd-d'), Math.floor(s / 86400)); FX.roll($('fd-h'), p(Math.floor(s % 86400 / 3600)));
      FX.roll($('fd-m'), p(Math.floor(s % 3600 / 60))); FX.roll($('fd-s'), p(s % 60));
    };
    fairTick(); setInterval(fairTick, 1000);
  }

  // Projekte: eigene Beschreibung + Live-Daten von GitHub (Sprache, letzte Aenderung, Live-Seite)
  var LANG = { JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', HTML: '#e34c26', CSS: '#663399', Java: '#b07219', 'C#': '#178600', 'C++': '#f34b7d', C: '#555555', Go: '#00ADD8', Rust: '#dea584', Shell: '#89e051', Batchfile: '#C1F12E', Lua: '#000080', Kotlin: '#A97BFF', PHP: '#4F5D95' };
  var rtf = window.Intl && Intl.RelativeTimeFormat ? new Intl.RelativeTimeFormat('de', { numeric: 'auto' }) : null;
  function ago(iso) {
    var d = new Date(iso), days = Math.round((d - Date.now()) / 86400000);
    if (!rtf || isNaN(d)) return d.toLocaleDateString('de-DE');
    if (days > -1) return rtf.format(Math.round((d - Date.now()) / 3600000), 'hour');
    if (days > -30) return rtf.format(days, 'day');
    if (days > -365) return rtf.format(Math.round(days / 30), 'month');
    return rtf.format(Math.round(days / 365), 'year');
  }
  function liveUrl(r) {
    if (r.homepage && /^https?:\/\//i.test(r.homepage)) return r.homepage;
    if (r.has_pages) return 'https://' + GH_USER + '.github.io/' + (r.name.toLowerCase() === GH_USER + '.github.io' ? '' : r.name + '/');
    return '';
  }
  function projectCard(p, r) {
    var card = el('article', 'project' + (p.chart ? ' wide' : '') + (p.look ? ' look' : '')), body = el('div', 'p-body');
    if (p.look) card.setAttribute('data-look', p.look);
    var code = r ? r.html_url : 'https://github.com/' + GH_USER + '/' + p.repo;
    var head = el('div', 'p-head'), h = el('h3');
    h.appendChild(ext(el('a', '', p.title || (r && r.name)), code)); head.appendChild(h);
    if (p.sub) head.appendChild(el('span', 'p-sub', p.sub));
    body.appendChild(head);
    body.appendChild(el('p', 'p-text', p.text || (r && r.description) || 'Keine Beschreibung.'));
    if (p.tags) { var tg = el('ul', 'p-tags'); p.tags.forEach(function (x) { tg.appendChild(el('li', '', x)); }); body.appendChild(tg); }
    if (r) {
      var m = el('div', 'meta');
      if (r.language) { var lg = el('span'), dot = el('i', 'lang-dot'); dot.style.setProperty('--c', LANG[r.language] || '#8b95b8'); lg.appendChild(dot); lg.appendChild(document.createTextNode(r.language)); m.appendChild(lg); }
      var upd = el('span', '', 'Aktualisiert ' + ago(r.pushed_at)); upd.title = new Date(r.pushed_at).toLocaleString('de-DE'); m.appendChild(upd);
      if (r.stargazers_count) m.appendChild(el('span', '', '★ ' + r.stargazers_count));
      body.appendChild(m);
    }
    var links = el('div', 'rlinks'), live = r ? liveUrl(r) : '';
    if (live && p.live !== false) { var l = ext(el('a', 'btn small', 'Live ansehen '), live); l.appendChild(el('span', 'arr', '↗')); links.appendChild(l); }
    if (p.more) { var ex = /^https?:/.test(p.more), mo = el('a', 'btn ghost small', 'Zur Hausmesse '); if (ex) ext(mo, p.more); else mo.href = p.more; mo.appendChild(el('span', 'arr', ex ? '↗' : '→')); links.appendChild(mo); }
    links.appendChild(ext(el('a', 'btn ghost small', 'Code'), code));
    body.appendChild(links); card.appendChild(body);
    if (p.chart) card.appendChild(chartBox(p.chart));
    return card;
  }
  function renderProjects(repos) {
    var box = $('projects'), rest = {};
    box.textContent = ''; box.removeAttribute('aria-busy');
    (repos || []).forEach(function (r) { rest[r.name.toLowerCase()] = r; });
    PROJECTS.forEach(function (p) { box.appendChild(projectCard(p, rest[p.repo])); delete rest[p.repo]; });
    (repos || []).forEach(function (r) { if (rest[r.name.toLowerCase()]) box.appendChild(projectCard({ repo: r.name }, r)); });
    // Live-Demo des Raumbuchungssystems auch in der Hausmesse-Karte verlinken
    var rb = (repos || []).filter(function (r) { return r.name.toLowerCase() === 'raumbuchungssytem'; })[0];
    if (rb && liveUrl(rb) && $('rbLink')) { var a = $('rbLink'); a.href = liveUrl(rb); a.firstChild.textContent = 'Live-Demo '; }
  }
  var cachedRepos = stored('repos3', 3600000);
  if (cachedRepos) renderProjects(cachedRepos);
  else getJson('https://api.github.com/users/' + GH_USER + '/repos?sort=pushed&per_page=30').then(function (all) {
    var list = all.filter(function (r) { return !r.fork && !r.archived; });
    store('repos3', list); renderProjects(list);
  }).catch(function () { renderProjects(null); });

  // Kurslot-Vorschau: Wochenschlusskurse der letzten 12 Monate als kleiner Chart, zeichnet sich beim Sichtbarwerden
  function chartBox(symbol) {
    var box = el('figure', 'chart'), cap = el('figcaption'), val = el('span', 'c-val');
    cap.appendChild(el('span', 'c-title', symbol + ' · 12 Monate')); cap.appendChild(val); box.appendChild(cap);
    var plot = el('div', 'c-plot'); plot.appendChild(el('div', 'sk sk-chart')); box.appendChild(plot);
    var note = el('p', 'c-note', 'Wochenschlusskurse aus Kurslot'); box.appendChild(note);
    function draw(pts) {
      pts = pts.slice(-53);
      if (pts.length < 8) throw new Error('zu wenig Daten');
      var W = 600, H = 180, pad = 8, min = Infinity, max = -Infinity;
      pts.forEach(function (q) { min = Math.min(min, q.c); max = Math.max(max, q.c); });
      var x = function (i) { return (pad + i * (W - 2 * pad) / (pts.length - 1)).toFixed(1); };
      var y = function (c) { return (pad + (max - c) * (H - 2 * pad) / (max - min || 1)).toFixed(1); };
      var d = pts.map(function (q, i) { return (i ? 'L' : 'M') + x(i) + ' ' + y(q.c); }).join('');
      var last = pts[pts.length - 1].c, ch = (last / pts[0].c - 1) * 100, up = ch >= 0;
      plot.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img"><defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">'
        + '<stop offset="0" stop-color="currentColor" stop-opacity=".25"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>'
        + '<path class="c-area" d="' + d + 'L' + x(pts.length - 1) + ' ' + H + 'L' + pad + ' ' + H + 'Z" fill="url(#cg)"/>'
        + '<path class="c-line" d="' + d + '" pathLength="1"/><circle class="c-dot" cx="' + x(pts.length - 1) + '" cy="' + y(last) + '" r="4"/></svg>';
      var pct = Math.abs(ch).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      plot.firstChild.setAttribute('aria-label', 'Kursverlauf ' + symbol + ' über 12 Monate: ' + (up ? 'plus ' : 'minus ') + pct + ' Prozent');
      box.classList.add(up ? 'up' : 'down');
      val.textContent = '';
      val.appendChild(el('b', '', last.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })));
      val.appendChild(el('span', 'c-ch', (up ? '+' : '−') + pct + ' %'));
      note.textContent = 'Wochenschlusskurse aus Kurslot · Stand ' + new Date(pts[pts.length - 1].t).toLocaleDateString('de-DE');
      FX.whenVisible(box, function () { box.classList.add('drawn'); });
    }
    function fail() { plot.textContent = ''; plot.appendChild(el('p', 'c-empty', 'Vorschau gerade nicht verfügbar.')); note.hidden = true; }
    var cached = stored('kurslot-' + symbol, 6 * 3600000);
    if (cached) { try { draw(cached); } catch (e) { fail(); } }
    else getJson(KURSLOT_API + '?op=series&symbol=' + encodeURIComponent(symbol), { headers: { apikey: KURSLOT_KEY, Authorization: 'Bearer ' + KURSLOT_KEY } })
      .then(function (res) { var pts = (res.data || []).slice(-53); draw(pts); store('kurslot-' + symbol, pts); })
      .catch(fail);
    return box;
  }

  // Bild im Gaming-Teaser: angemeldet das Gesicht des eigenen Minecraft-Skins (Kopf + Hut-Ebene), sonst ein Controller.
  // Frueher stand hier fuer alle der Skin von Skeison. Die Anmeldung ist dieselbe wie Wunschliste und Gaming-Profil
  // (wl-session); dann wird wunschliste/api.js nachgeladen, das die Sitzung bei Bedarf erneuert.
  var face = $('face');
  function controller() {
    if (!face || !face.parentNode) return;
    var s = document.createElement('span'); s.className = 'face face-ctrl ready'; s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h10a5 5 0 0 1 4.9 6l-.6 3a3 3 0 0 1-5.3 1.3L14.5 15h-5L8 17.3A3 3 0 0 1 2.7 16l-.6-3A5 5 0 0 1 7 7z"/><path d="M7 10v3M5.5 11.5h3"/><circle cx="16" cy="10.5" r=".6" fill="currentColor"/><circle cx="17.5" cy="12.5" r=".6" fill="currentColor"/></svg>';
    face.replaceWith(s); face = null;
  }
  function drawSkin(src) {
    var img = new Image();
    img.onload = function () { if (!face) return; var c = face.getContext('2d'); c.imageSmoothingEnabled = false; c.drawImage(img, 8, 8, 8, 8, 0, 0, 8, 8); c.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8); face.classList.add('ready'); };
    img.onerror = controller;
    img.src = src;
  }
  // Aktiver Skin wie im Gaming-Profil (profile.js): gewaehlter hochgeladener Skin, sonst der Skin des Minecraft-Kontos, sonst der erste
  function ownSkin(p) {
    var pr = p.profile || {}, c = p.cache || {}, up = p.mc_skins || [], acc = (p.accounts || []).filter(function (a) { return /^minecraft(-[2-5])?$/.test(a.kind); });
    var fromAcc = acc.map(function (a) { return c[a.kind] && c[a.kind].data && c[a.kind].data.skin; }).filter(Boolean);
    var pick = up.filter(function (s) { return s.id === pr.mc_active_skin; })[0];
    return (pick && pick.png) || fromAcc[0] || (up[0] && up[0].png) || '';
  }
  if (face && face.getContext) {
    var sess = null;
    try { sess = JSON.parse(localStorage.getItem('wl-session')); } catch (e) { /* gesperrt */ }
    if (!sess || !sess.user || !sess.user.id) controller();
    else {
      var sc = document.createElement('script'); sc.src = 'wunschliste/api.js';
      sc.onload = function () {
        if (!window.Api || !Api.user) return controller();
        Api.rpc('gp_view', { p_owner: Api.user.id, p_as: null }).then(function (p) { var s = p && ownSkin(p); if (s) drawSkin(s); else controller(); }, controller);
      };
      sc.onerror = controller;
      document.head.appendChild(sc);
    }
  }

  // ---- Minecraft-Server ----
  // Neuer Server: oben in die Liste mit main: true, den bisherigen Main-Server auf main: false setzen (er rutscht ins Archiv).
  // Felder: name, text, href (Seite), zeit (Zeitraum), version, adresse, status ('online' | 'bald' | 'archiv'), look ('cb' = Cobblemon-Design)
  // PLATZHALTER: Der aktuelle Main-Server ist noch nicht festgelegt; Name, Version und Adresse hier eintragen, sobald klar.
  var MC_SERVERS = [
    // TODO Eric: Main-Server-Daten eintragen (Name, Status online/bald, Version, Adresse, Kurzbeschreibung) und platzhalter entfernen.
    // Bis dahin die unauffaellige Variante: "Neuer Server", Version "folgt", Adresse leer.
    { main: true, platzhalter: true, name: 'Neuer Server', status: 'bald', version: 'folgt', adresse: '',
      text: 'Die nächste Welt ist in Vorbereitung. Name, Version und Adresse erscheinen hier, sobald es losgeht. Neuigkeiten gibt es vorher im Discord.',
      href: 'https://discord.gg/tjVKFGMRw7', linkText: 'Neuigkeiten im Discord' },
    { name: 'Cobblemon Server', look: 'cb', status: 'archiv', zeit: '30.10. – 06.12.2026', version: 'NeoForge 1.21.1',
      text: 'Pokémon-Modpack mit Ranglisten, Wochenwertung und Handbuch.', href: 'cobblemon/' }
  ];
  var MC_STATUS = { online: 'Online', bald: 'In Vorbereitung', archiv: 'Archiv' };
  // Logo der Cobblemon-Seite (Ball aus dem Hero von cobblemon/index.html)
  var CB_LOGO = '<svg viewBox="0 0 220 220" aria-hidden="true"><path d="M18 110a92 92 0 0 1 184 0z" fill="#ee1515"/><circle cx="110" cy="110" r="92" fill="none" stroke="currentColor" stroke-width="12"/><path d="M18 110h62M140 110h62" stroke="currentColor" stroke-width="12"/><circle cx="110" cy="110" r="27" fill="#0b0f1c" stroke="currentColor" stroke-width="12"/><circle cx="110" cy="110" r="10" fill="currentColor"/></svg>';
  var MC_BLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 2.5l8.5 4.75v9.5L12 21.5l-8.5-4.75v-9.5z"/><path d="M3.5 7.25L12 12l8.5-4.75M12 12v9.5"/></svg>';
  function mcLink(s, cls) {
    var a = el('a', cls); a.href = s.href;
    if (/^https?:/.test(s.href)) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  }
  function mcStatus(s) { var p = el('span', 'mc-st ' + s.status); p.appendChild(el('span', 'dot')); p.appendChild(document.createTextNode(MC_STATUS[s.status] || s.status)); return p; }
  function mcMain(s) {
    var box = el('article', 'mc-card' + (s.look ? ' look' : '')); if (s.look) box.setAttribute('data-look', s.look);
    var ic = el('div', 'mc-logo'); ic.innerHTML = s.look === 'cb' ? CB_LOGO : MC_BLOCK; box.appendChild(ic);
    var body = el('div', 'mc-body');
    var top = el('div', 'mc-top'); top.appendChild(el('span', 'mc-kicker', 'Main-Server')); top.appendChild(mcStatus(s)); body.appendChild(top);
    body.appendChild(el('h4', '', s.name));
    body.appendChild(el('p', 'muted', s.text));
    var facts = el('dl', 'mc-facts');
    [['Version', s.version || '–'], ['Adresse', s.adresse || 'folgt'], s.zeit ? ['Seit', s.zeit] : null].forEach(function (f) {
      if (!f) return; var d = el('div'); d.appendChild(el('dt', '', f[0])); var dd = el('dd', '', f[1]); d.appendChild(dd); facts.appendChild(d);
      if (f[0] === 'Adresse' && s.adresse && navigator.clipboard) {
        var cp = el('button', 'mc-copy', 'kopieren'); cp.type = 'button';
        cp.onclick = function () { navigator.clipboard.writeText(s.adresse).then(function () { cp.textContent = 'kopiert'; setTimeout(function () { cp.textContent = 'kopieren'; }, 1600); }); };
        dd.appendChild(cp);
      }
    });
    body.appendChild(facts);
    if (s.href) { var a = mcLink(s, 'btn'); a.innerHTML = '<span></span> <span class="arr">' + (/^https?:/.test(s.href) ? '↗' : '→') + '</span>'; a.firstChild.textContent = s.linkText || 'Zum Server'; var row = el('div', 'cta-row'); row.appendChild(a); body.appendChild(row); }
    box.appendChild(body);
    return box;
  }
  function mcArchiv(s) {
    var a = mcLink(s, 'mc-old' + (s.look ? ' look' : '')); if (s.look) a.setAttribute('data-look', s.look);
    var ic = el('span', 'mc-logo'); ic.innerHTML = s.look === 'cb' ? CB_LOGO : MC_BLOCK; a.appendChild(ic);
    var t = el('span', 'mc-old-text'); t.appendChild(el('b', '', s.name));
    t.appendChild(el('span', 'mc-meta', [s.zeit, s.version].filter(Boolean).join(' · ')));
    t.appendChild(el('span', 'muted', s.text)); a.appendChild(t);
    a.appendChild(el('span', 'mc-go', 'Archiv ansehen →'));
    return a;
  }
  (function () {
    var main = $('mcMain'), arch = $('mcArchiv'); if (!main || !arch) return;
    var cur = MC_SERVERS.filter(function (s) { return s.main; })[0], old = MC_SERVERS.filter(function (s) { return !s.main; });
    if (cur) main.appendChild(mcMain(cur)); else main.hidden = true;
    old.forEach(function (s) { arch.appendChild(mcArchiv(s)); });
    if (old.length < 3) { var ph = el('div', 'mc-old mc-next'); ph.appendChild(el('span', 'muted', 'Weitere Welten landen hier, sobald ein Server ins Archiv geht.')); arch.appendChild(ph); }
  })();

  // ---- Popups (Haushaltsmanager-Infos, Bildvorschau) ----
  function openPop(d) { if (!d) return; if (d.showModal) d.showModal(); else d.setAttribute('open', ''); document.documentElement.classList.add('pop-open'); }
  Array.prototype.forEach.call(document.querySelectorAll('dialog.pop'), function (d) {
    d.addEventListener('close', function () { document.documentElement.classList.remove('pop-open'); });
    // Klick neben das Fenster schliesst, aber nur wenn Druecken UND Loslassen dort waren (Text markieren bleibt offen)
    var downOn = false;
    d.addEventListener('pointerdown', function (e) { downOn = e.target === d; });
    d.addEventListener('click', function (e) { var bg = downOn && e.target === d; downOn = false; if (bg || e.target.closest('[data-close]')) d.close(); });
  });
  document.addEventListener('click', function (e) {
    var o = e.target.closest('[data-open]'); if (o) return openPop($(o.getAttribute('data-open')));
    var s = e.target.closest('[data-shot]'); if (!s) return;
    $('shotImg').src = s.getAttribute('data-shot'); $('shotImg').alt = s.querySelector('img') ? s.querySelector('img').alt : '';
    $('shotCap').textContent = s.getAttribute('data-cap') || ''; openPop($('shotDlg'));
  });
})();
