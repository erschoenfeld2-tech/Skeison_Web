// Gaming-Profil: eine "Buehne" mit Spielauswahl statt langem Scrollen. Pro Spiel eine Hauptfigur (Valorant: Lieblingsagent,
// Steam: Pionier, Minecraft: der eigene Skin in 3D) und die Zahlen in Unterseiten; dazu "Zusammen spielen" (gemeinsame
// Spiele mit Freunden) und rechts die Leiste mit allen verknuepften Konten.
// Diese Datei zeichnet nur. Die Daten kommen ueber Gaming.render(view): angemeldet aus dem Gaming-Profil (profile.js),
// ohne Anmeldung als Beispiel aus den Deploy-Dateien (Gaming.demo(): valorant.json, valorant-skins.json, steam.json).
(function () {
  'use strict';
  // Serverstart (deutsche Zeit); gleicher Wert wie in cobblemon/app.js
  var START = new Date('2026-10-30T15:00:00+01:00').getTime();
  // Live-Daten des Cobblemon Servers (Branch "data", wie auf der Server-Seite)
  var DATA_BASE = '../cobblemon/data/'; // Cobblemon-Daten: seit 06.12.2026 eingefrorene Kopie auf der Seite (vorher Branch data)
  var COBBLEMON_END = new Date('2026-12-06T16:22:00+01:00').getTime();
  var DISCORD_INVITE = 'tjVKFGMRw7';
  // Valorant-Figur: Agent von valorant-api.com; ohne eigene Wahl KAY/O (vorher eigene Datei gaming/img/valorant-figur.png)
  var KAYO = '601dbbe7-43ce-be57-2a40-4abd24953621';
  // Steam-Figur: der Void-Pionier als eigenes 3D-Modell (site/gaming/3d/void-pionier.glb, pionier3d.js, Standard) oder eine Figur
  // aus einem grossen Steam-Spiel. Dafuer zeigt die Seite das offizielle Cover-Artwork des Spiels direkt vom Steam-CDN
  // (library_600x900, wie die Spielbilder in den Listen); gespeichert als "app-<appid>" in gp_profiles.pioneer.
  // [appid, Name] der grossen Spiele zur Auswahl; dazu kommen die eigenen Lieblings- und meistgespielten Spiele.
  var HEROES = [[730, 'Counter-Strike 2'], [570, 'Dota 2'], [1245620, 'Elden Ring'], [1086940, "Baldur's Gate 3"], [1091500, 'Cyberpunk 2077'],
    [553850, 'Helldivers 2'], [1172470, 'Apex Legends'], [292030, 'The Witcher 3'], [1174180, 'Red Dead Redemption 2'], [526870, 'Satisfactory'],
    [271590, 'Grand Theft Auto V'], [1623730, 'Palworld']];
  var VOID = ['void', 'Void (3D-Modell)', '#5b85ff'];
  // Reiter der Buehne; eigene Reiter heissen "c-<id>" (extra.js). Reihenfolge und Auswahl setzt Gaming.setTabs.
  var GAMES = ['val', 'steam', 'mc', 'stats', 'team'];
  var WORDS = { val: 'VALORANT', fn: 'FORTNITE', steam: 'STEAM', mc: 'MINECRAFT', stats: 'STATISTIK', team: 'ZUSAMMEN' };
  var TITLES = { val: ['Valorant', 'Taktik-Shooter', 'pkVal'], fn: ['Fortnite', 'Battle Royale', 'pkFn'], steam: ['Steam', 'Spiele', 'pkSteam'], mc: ['Minecraft', 'Minecraft', 'pkMc'],
    stats: ['Statistik', 'Alle Spiele', 'pkStats'], team: ['Zusammen', 'Gemeinsame Spiele', 'pkTeam'] };
  var HASH = { valorant: 'val', fortnite: 'fn', genshin: 'gi', steam: 'steam', minecraft: 'mc', server: 'mc', statistik: 'stats', rueckblicke: 'rb', zusammen: 'team' };
  var tabColor = {};   // eigene Reiter: Farbe je Schluessel

  var $ = function (id) { return document.getElementById(id); };
  var FX = window.FX || { reduced: true };
  var nf = new Intl.NumberFormat('de-DE');
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function ext(a, href) { a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; }
  function safe(u) { return /^https:\/\//.test(u || '') ? u : ''; }
  function img(src, cls, alt) { var i = el('img', cls); i.src = src; i.alt = alt || ''; i.loading = 'lazy'; i.onerror = function () { i.hidden = true; }; return i; }
  function getJson(u, opt) { return fetch(u, opt).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  function when(iso) { return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' Uhr'; }
  function num(v, digits) { return Number(v).toLocaleString('de-DE', { minimumFractionDigits: digits || 0, maximumFractionDigits: digits || 0 }); }
  function calm() { return FX.reduced || FX.still; }
  // Avatar einer Person: eigenes Profilbild (wl_profiles.avatar_url, Bucket "avatars"), sonst das Emoji in der Profilfarbe
  var AV_BASE = 'https://pumdupjmmvimlxqvuymg.supabase.co/storage/v1/object/public/avatars/';
  function hasPic(p) { return !!(p && p.avatar_url && String(p.avatar_url).indexOf(AV_BASE) === 0); }
  // Symbole aus der Wunschliste koennen eine Farbe tragen ("☯|#f5f5f5", wie glyph() in wunschliste/app.js):
  // nur das Zeichen zeigen, in dieser Farbe. Vorher stand der ganze Text samt Farbcode im Kreis und ragte heraus.
  function glyph(a, v) {
    v = String(v || '🎮'); var i = v.indexOf('|');
    a.textContent = '';
    if (i > 0 && /^#[0-9a-fA-F]{6}$/.test(v.slice(i + 1))) { var g = el('i', 'g', v.slice(0, i)); g.style.color = v.slice(i + 1); g.style.fontStyle = 'normal'; a.appendChild(g); }
    else a.textContent = v;
  }
  function avatar(p, cls) {
    p = p || {};
    var a = el('span', 'av' + (cls ? ' ' + cls : '')); a.style.setProperty('--c', p.color || '#5b85ff');
    if (p.id) a.setAttribute('data-sks-av', p.id);   // Skons-Rahmen (shared/skons.js)
    if (hasPic(p)) {
      var i = el('img'); i.src = p.avatar_url; i.alt = ''; i.decoding = 'async';
      i.onerror = function () { a.classList.remove('pic'); glyph(a, p.avatar); };
      a.classList.add('pic'); a.appendChild(i);
    } else glyph(a, p.avatar);
    return a;
  }

  $('year').textContent = new Date().getFullYear();
  var view = { demo: true, mine: false };   // was gerade gezeigt wird (Gaming.render)

  // ---------- Einstieg: Gesicht des Minecraft-Skins (Kopf + Hut-Ebene), Name, Spruch ----------
  function drawFace(canvas, src) {
    if (!canvas || !canvas.getContext || !src) return;
    var fi = new Image();
    fi.onload = function () { var c = canvas.getContext('2d'); c.clearRect(0, 0, 8, 8); c.imageSmoothingEnabled = false; c.drawImage(fi, 8, 8, 8, 8, 0, 0, 8, 8); c.drawImage(fi, 40, 8, 8, 8, 0, 0, 8, 8); canvas.classList.add('ready'); };
    fi.src = src;
  }

  // ---------- Valorant-Figur: Agent laden; klappt kein Bild, bleibt das Symbol stehen ----------
  function setAgent(agent) {
    var image = $('figVal'), id = (agent && agent.id) || KAYO, list = (agent && agent.p ? [agent.p] : [])
      .concat(['https://media.valorant-api.com/agents/' + id + '/fullportrait.png', 'https://media.valorant-api.com/agents/' + id + '/fullportraitv2.png']);
    var i = 0;
    image.hidden = true; image.parentNode.classList.remove('has-img');
    image.onload = function () { image.hidden = false; image.parentNode.classList.add('has-img'); };
    image.onerror = function () { i++; if (i < list.length) image.src = list[i]; else image.hidden = true; };
    image.src = list[0];
    var name = (agent && agent.n) || 'KAY/O';
    image.alt = name + ', ' + (view.demo || view.mine ? 'mein' : 'Lieblings-') + 'Agent in Valorant';
    var fn = $('figValName'); fn.textContent = ''; fn.appendChild(el('b', '', name)); fn.appendChild(el('span', '', view.demo || view.mine ? 'Mein Agent' : 'Lieblingsagent'));
  }

  // ---------- Zahlen hochzaehlen (nur beim Einblenden einer Ansicht; bei "Bewegung reduzieren"/Pause sofort) ----------
  function countUp(scope) {
    Array.prototype.forEach.call(scope.querySelectorAll('[data-count]'), function (n) {
      var to = parseFloat(n.getAttribute('data-count')), dec = +(n.getAttribute('data-dec') || 0), suf = n.getAttribute('data-suf') || '';
      if (!isFinite(to)) return;
      if (calm() || document.hidden) { n.textContent = num(to, dec) + suf; return; }
      var t0 = performance.now(), dur = 900;
      (function step(t) {
        var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        n.textContent = num(to * e, dec) + suf;
        if (k < 1) requestAnimationFrame(step);
      })(t0);
    });
  }
  function counter(value, dec, suf) { var b = el('b', '', num(value, dec) + (suf || '')); b.setAttribute('data-count', value); if (dec) b.setAttribute('data-dec', dec); if (suf) b.setAttribute('data-suf', suf); return b; }
  function stat(label, value, sub, dec, suf) {
    var d = el('div'); d.appendChild(el('dt', '', label));
    var dd = el('dd'); dd.appendChild(typeof value === 'number' ? counter(value, dec, suf) : el('b', '', value));
    if (sub) dd.appendChild(el('small', '', sub)); d.appendChild(dd); return d;
  }

  // ---------- "Wert des Kontos": ausklappbares Fenster mit einer groben Schaetzung (Valorant-Skins, Steam-Bibliothek) ----------
  function eur(n) { return nf.format(Math.round(n)) + ' €'; }
  // rows: [[Text, Wert, Farbe?]], note: Erklaerung unter der Aufstellung
  function valueBox(total, sub, rows, note) {
    var d = el('details', 'worth'), sm = el('summary');
    sm.appendChild(el('span', 'w-label', 'Wert des Kontos'));
    sm.appendChild(counter(total, 0, ' €'));
    if (sub) sm.appendChild(el('small', '', sub));
    d.appendChild(sm);
    var ul = el('ul', 'w-rows');
    rows.forEach(function (r) {
      var li = el('li'); if (r[2]) li.style.setProperty('--c', r[2]);
      li.appendChild(el('span', '', r[0])); li.appendChild(el('b', '', r[1])); ul.appendChild(li);
    });
    d.appendChild(ul);
    d.appendChild(el('p', 'w-note', note));
    return d;
  }

  // ---------- Unterseiten einer Ansicht: kleine Reiter statt Scrollen ----------
  // pages: [{ id, title, node }]; baut die Reiter und zeigt die erste Seite
  function setPages(tabsId, pagesId, pages) {
    var tabs = $(tabsId), box = $(pagesId);
    tabs.textContent = ''; box.textContent = ''; box.removeAttribute('aria-busy');
    pages = pages.filter(function (p) { return p && p.node; });
    pages.forEach(function (p, i) {
      var b = el('button', i ? '' : 'on', p.title); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(!i)); b.setAttribute('data-page', p.id);
      if (p.count != null) b.appendChild(el('small', '', String(p.count)));
      tabs.appendChild(b);
      var pg = el('div', 'page' + (i ? '' : ' on')); pg.setAttribute('data-page', p.id); pg.setAttribute('role', 'tabpanel'); pg.hidden = !!i; pg.appendChild(p.node); box.appendChild(pg);
    });
    tabs.hidden = pages.length < 2;
    tabs.onclick = function (e) {
      var b = e.target.closest('button'); if (!b || b.classList.contains('on')) return;
      Array.prototype.forEach.call(tabs.children, function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
      Array.prototype.forEach.call(box.children, function (pg) { var on = pg.getAttribute('data-page') === b.getAttribute('data-page'); pg.hidden = !on; pg.classList.toggle('on', on); if (on) countUp(pg); });
    };
    if (box.closest('.panel').classList.contains('on')) countUp(box);
  }
  // link: [Text, URL] (oeffnet neu) oder [Text, Funktion] (Knopf, z. B. "Im Editor verknuepfen")
  function emptyPage(title, text, link) {
    var box = el('div', 'empty-state'); if (title) box.appendChild(el('h3', '', title)); box.appendChild(el('p', '', text));
    if (link && typeof link[1] === 'function') { var b = el('button', 'btn small', link[0]); b.type = 'button'; b.addEventListener('click', link[1]); box.appendChild(b); }
    else if (link && link[1]) box.appendChild(ext(el('a', 'btn ghost small', link[0]), link[1]));
    return box;
  }
  // tab: Bereich des Editors (z. B. 'g:fortnite/skins'), ohne Angabe der Anfang
  function editLink(text, tab) { return view.mine && !view.demo && Gaming.onEdit ? [text, function () { Gaming.onEdit(tab); }] : null; }
  // Kacheln einer Ansicht: im Editor abwaehlbar (layout.g.<spiel>.tiles); ohne Angabe alle
  function tileOn(game, key) { var t = view.tiles && view.tiles[game]; return !t || t.indexOf(key) >= 0; }

  // ---------- Buehne: Spiel wechseln (Reiter, Tasten 1-4 und Pfeile, Wischen, #valorant/#steam/#minecraft/#zusammen) ----------
  var stage = $('stage'), cur = 'val', busy = 0, onShow = {}, hashWant = null;
  var word = stage.querySelector('.stage-word');
  function setWord(g) { Array.prototype.forEach.call(word.children, function (s) { s.textContent = ((WORDS[g] || 'GAMING') + ' · ').repeat(6); }); }
  setWord(cur);
  function panel(g) { return $('p-' + g); }
  // Farbe der Buehne: feste Reiter ueber data-game im CSS, eigene Reiter ueber --g/--n
  function colorize(g, prop) { if (tabColor[g]) stage.style.setProperty(prop, tabColor[g]); else stage.style.removeProperty(prop); }
  function show(g, quiet) {
    if (g === cur || GAMES.indexOf(g) < 0 || !panel(g)) return;
    var dir = GAMES.indexOf(g) > GAMES.indexOf(cur) ? 1 : -1, from = cur; cur = g;
    var pick = stage.querySelector('.picker');
    Array.prototype.forEach.call(pick.querySelectorAll('button'), function (b) {
      var on = b.getAttribute('data-game') === g; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      // viele Reiter: den gewaehlten in der Leiste sichtbar machen (nur waagerecht, die Seite scrollt nicht mit)
      if (on && pick.scrollWidth > pick.clientWidth) {
        var l = b.offsetLeft, r = l + b.offsetWidth;   // .picker ist position: relative, offsetLeft zaehlt also ab der Leiste
        if (l < pick.scrollLeft || r > pick.scrollLeft + pick.clientWidth) pick.scrollTo({ left: Math.max(0, l - 24), behavior: quiet || calm() ? 'auto' : 'smooth' });
      }
    });
    var swap = function () {
      Array.prototype.forEach.call(stage.querySelectorAll('.panel'), function (p) { if (p.id !== 'p-' + g) { p.hidden = true; p.classList.remove('on'); } });
      stage.setAttribute('data-game', tabColor[g] ? 'custom' : g); colorize(g, '--g'); setWord(g);
      var p = panel(g); p.hidden = false; void p.offsetWidth; p.classList.add('on');
      countUp(p); if (onShow[g]) onShow[g](); else if (onShow.other) onShow.other(g);
    };
    clearTimeout(busy);
    if (quiet || calm() || !panel(from)) { stage.classList.remove('switching'); swap(); return; }
    // Wischer in der Farbe des neuen Spiels faehrt ueber die Buehne; in der Mitte wird der Inhalt getauscht
    stage.style.setProperty('--dir', dir); stage.setAttribute('data-next', tabColor[g] ? 'custom' : g); colorize(g, '--n');
    stage.classList.remove('switching'); void stage.offsetWidth; stage.classList.add('switching');
    busy = setTimeout(function () { swap(); busy = setTimeout(function () { stage.classList.remove('switching'); }, 520); }, 260);
  }
  function step(d) { show(GAMES[(GAMES.indexOf(cur) + d + GAMES.length) % GAMES.length]); }
  // Reiter setzen: list [{ key, title, sub, color? }] in dieser Reihenfolge. Feste Reiter behalten ihre Zeilen-ID (pkVal ...),
  // weil die Ansichten dort ihre Kurzinfo eintragen. Nicht genannte Ansichten werden ausgeblendet.
  function setTabs(list) {
    var pick = stage.querySelector('.picker'), keep = {};
    Array.prototype.forEach.call(stage.querySelectorAll('.picker small[id], #pkStore small[id]'), function (s) { keep[s.id] = s.textContent; });
    list = list.filter(function (t) { return t && panel(t.key); });
    if (!list.length) return;
    GAMES = list.map(function (t) { return t.key; });
    tabColor = {}; list.forEach(function (t) { if (t.color) tabColor[t.key] = t.color; if (t.word) WORDS[t.key] = t.word; });
    pick.textContent = '';
    // Eine Leiste: farbiges Kurzzeichen je Spiel, Name und Kurzinfo; bei vielen Reitern waagerecht scrollbar (Pfeile am Rand)
    list.forEach(function (t, i) {
      var b = el('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.id = 'tab-' + t.key; b.setAttribute('data-game', t.key); b.setAttribute('aria-controls', 'p-' + t.key);
      if (t.color) b.style.setProperty('--c', t.color);
      if (i < 9) b.title = t.title + ' (Taste ' + (i + 1) + ')';
      var ic = el('i', 'tb-ic', t.short || TAB_SHORT[t.key] || String(t.title || '?').replace(/[^A-Za-z0-9ÄÖÜäöü]/g, '').slice(0, 2).toUpperCase()); ic.setAttribute('aria-hidden', 'true');
      b.appendChild(ic);
      var s = el('span'); s.appendChild(el('b', '', t.title));
      var sm = el('small', '', t.sub || ''), fixed = TITLES[t.key]; if (fixed) { sm.id = fixed[2]; if (keep[fixed[2]]) sm.textContent = keep[fixed[2]]; }
      s.appendChild(sm); b.appendChild(s); pick.appendChild(b);
    });
    pick.style.setProperty('--n-tabs', list.length);
    pick.classList.remove('diag');
    pickerEdges();
    // Kurzinfo-Zeilen ausgeblendeter fester Reiter versteckt vorhalten: die Ansichten schreiben weiter hinein
    var store = $('pkStore') || stage.appendChild(Object.assign(el('div'), { id: 'pkStore', hidden: true }));
    store.textContent = '';
    Object.keys(TITLES).forEach(function (k) { var id = TITLES[k][2]; if (!$(id)) { var s = el('small', '', keep[id] || TITLES[k][1]); s.id = id; store.appendChild(s); } });
    Array.prototype.forEach.call(stage.querySelectorAll('.panel'), function (p) { if (GAMES.indexOf(p.getAttribute('data-game')) < 0) { p.hidden = true; p.classList.remove('on'); } });
    var want = GAMES.indexOf(cur) >= 0 ? cur : GAMES[0];
    if (hashWant && GAMES.indexOf(hashWant) >= 0) { want = hashWant; hashWant = null; }
    cur = null; show(want, true);
  }
  // Kurzzeichen der festen Reiter (eigene Reiter bringen ihres mit: Launcher-Kuerzel bzw. Anfangsbuchstaben)
  var TAB_SHORT = { val: 'VAL', fn: 'FN', steam: 'ST', mc: 'MC', stats: '∑', team: '⇄' };
  // Pfeile links/rechts, sobald die Reiter nicht alle in die Leiste passen; Rand blendet weich aus
  var pickWrap = (function () {
    var pick = stage.querySelector('.picker'), wrap = el('div', 'picker-wrap');
    pick.parentNode.insertBefore(wrap, pick); wrap.appendChild(pick);
    [['prev', '‹', 'Vorherige Reiter', -1], ['next', '›', 'Weitere Reiter', 1]].forEach(function (d) {
      var b = el('button', 'pk-arrow ' + d[0], d[1]); b.type = 'button'; b.setAttribute('aria-label', d[2]); b.tabIndex = -1;
      b.addEventListener('click', function () { pick.scrollBy({ left: d[3] * pick.clientWidth * 0.7, behavior: 'smooth' }); });
      wrap.appendChild(b);
    });
    pick.addEventListener('scroll', function () { pickerEdges(); }, { passive: true });
    window.addEventListener('resize', function () { pickerEdges(); });
    return wrap;
  })();
  function pickerEdges() {
    var pick = stage.querySelector('.picker'); if (!pick || !pickWrap) return;
    var max = pick.scrollWidth - pick.clientWidth;
    pickWrap.classList.toggle('can-l', pick.scrollLeft > 16);
    pickWrap.classList.toggle('can-r', pick.scrollLeft < max - 16);
  }
  stage.querySelector('.picker').addEventListener('click', function (e) { var b = e.target.closest('button[data-game]'); if (b) show(b.getAttribute('data-game')); });
  stage.querySelector('.picker').addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); e.stopPropagation(); step(e.key === 'ArrowRight' ? 1 : -1);
    stage.querySelector('.picker button[aria-selected="true"]').focus();
  });
  // Tasten 1-4 und Pfeile wirken, solange die Buehne im Bild ist und nicht gerade in ein Feld getippt wird
  var stageSeen = true;
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { stageSeen = es[0].isIntersecting; }, { threshold: 0.25 }).observe(stage);
  document.addEventListener('keydown', function (e) {
    if (!stageSeen || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.key >= '1' && e.key <= '9' && GAMES[+e.key - 1]) show(GAMES[+e.key - 1]);
    else if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1);
  });
  // Wischen (Handy): waagerecht ueber die Buehne, nicht auf der 3D-Figur (die dreht sich dort) und nicht in Scroll-Leisten
  (function () {
    var x0 = null, y0 = 0;
    stage.addEventListener('touchstart', function (e) { x0 = e.target.closest('canvas, .hscroll, .subtabs') || e.touches.length > 1 ? null : e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    stage.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) step(dx < 0 ? 1 : -1);
    }, { passive: true });
  })();
  // Sprungmarken: #valorant, #steam, #minecraft, #zusammen waehlen das Spiel und holen die Buehne ins Bild
  function fromHash(scroll) {
    var g = HASH[location.hash.slice(1)]; if (!g) return false;
    if (GAMES.indexOf(g) < 0) hashWant = g;   // Reiter kommt erst mit dem Profil (z. B. Fortnite): setTabs waehlt ihn dann
    show(g, true);
    if (scroll) stage.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    return true;
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]'); if (!a) return;
    var g = HASH[a.getAttribute('href').slice(1)]; if (!g) return;
    e.preventDefault(); e.stopPropagation();
    show(g); stage.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    history.replaceState(null, '', location.search + a.getAttribute('href'));
  }, true);
  window.addEventListener('hashchange', function () { fromHash(true); });
  // Die Figur folgt dem Mauszeiger ein kleines Stueck (nur mit echter Maus, nicht bei Pause/"Bewegung reduzieren")
  if (window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    var raf = 0;
    stage.addEventListener('pointermove', function (e) {
      if (calm() || raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0; var r = stage.getBoundingClientRect();
        stage.style.setProperty('--mx', ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
        stage.style.setProperty('--my', ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
      });
    });
    stage.addEventListener('pointerleave', function () { stage.style.setProperty('--mx', 0); stage.style.setProperty('--my', 0); });
  }

  // ---------- Valorant: Live-Daten (gp-sync bzw. valorant.json) und ausgewaehlte Skins ----------
  function valOverview(v) {
    var r = v.rank, s = v.stats, box = el('div', 'val-over');
    var head = el('div', 'val-who');
    if (v.card && safe(v.card.small)) head.appendChild(img(v.card.small, 'avatar'));
    var info = el('div', 'pinfo'), h = el('h3', '', v.name || 'Valorant'); if (v.tag) h.appendChild(el('span', 'val-tag', '#' + v.tag)); info.appendChild(h);
    info.appendChild(el('p', 'muted', [v.level != null ? 'Level ' + v.level : '', v.updated && !isNaN(new Date(v.updated)) ? 'Stand: ' + when(v.updated) : ''].filter(Boolean).join(' · ')));
    head.appendChild(info); box.appendChild(head);
    if (r) {
      var rank = el('div', 'val-rank');
      if (safe(r.icon)) rank.appendChild(img(r.icon, 'rank-ico', ''));
      var rt = el('div'); rt.appendChild(el('b', '', r.name));
      var rr = el('span', 'muted', r.tier > 2 ? r.rr + ' RR' : 'noch nicht eingestuft');
      if (r.tier > 2 && r.lastChange) rr.appendChild(el('i', r.lastChange > 0 ? 'up' : 'down', (r.lastChange > 0 ? ' +' : ' ') + r.lastChange + ' im letzten Spiel'));
      rt.appendChild(rr);
      // Fortschritt zum naechsten Rang (100 RR je Stufe)
      if (r.tier > 2 && r.tier < 27) { var bar = el('div', 'rr-bar'); var fill = el('i'); fill.style.setProperty('--w', Math.max(0, Math.min(100, r.rr)) + '%'); bar.appendChild(fill); bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', r.rr + ' von 100 Rangpunkten'); rt.appendChild(bar); }
      if (r.peak && r.peak.name) rt.appendChild(el('small', 'muted', 'Bestleistung: ' + r.peak.name + (r.peak.season ? ' (' + r.peak.season + ')' : '')));
      rank.appendChild(rt); box.appendChild(rank);
    }
    // Spielzeit: eigene Angabe (z. B. von tracker.gg) oder Schaetzung aus den bei HenrikDev gespeicherten Spielen
    // Die Schaetzung kennt nur die bei HenrikDev gespeicherten Spiele und ist deshalb ein Mindestwert
    var ph = v.playHours, timeTile = ph && tileOn('val', 'time') ? stat(ph.own ? 'Spielzeit' : 'Spielzeit (mind.)', Math.round(ph.hours), ph.own ? 'eigene Angabe' : '≈ aus ' + nf.format(ph.matches || 0) + ' gespeicherten Spielen', 0, ' Std') : null;
    if (timeTile && !s) { var pt = el('dl', 'stats'); pt.appendChild(timeTile); box.appendChild(pt); }
    if (s) {
      var dl = el('dl', 'stats');
      if (timeTile) dl.appendChild(timeTile);
      if (tileOn('val', 'kd')) dl.appendChild(stat('K/D', s.kd, s.kda ? 'KDA ' + num(s.kda, 2) : '', 2));
      if (tileOn('val', 'win')) dl.appendChild(stat('Siegquote', s.winrate, s.wins + ' von ' + s.matches, 0, ' %'));
      if (s.hs != null && tileOn('val', 'hs')) dl.appendChild(stat('Kopftreffer', s.hs, '', 0, ' %'));
      if (s.adr != null && tileOn('val', 'adr')) dl.appendChild(stat('Schaden / Runde', s.adr));
      if (dl.children.length) box.appendChild(dl);
      box.appendChild(el('p', 'muted val-note', 'Aus den letzten ' + s.matches + ' gewerteten Spielen.'));
    }
    if (!r && !s && !ph) box.appendChild(el('p', 'muted', 'Noch keine gewerteten Spiele in dieser Saison.'));
    // eigenes Profil ohne eigene Angabe: Weg zum Eintragen der genauen Spielzeit (z. B. "Total Playtime" von tracker.gg)
    if (view.mine && !view.demo && !(ph && ph.own) && Gaming.onEdit) {
      var hint = el('p', 'muted val-note val-time-hint', 'Riot gibt die Gesamtspielzeit nicht heraus. Die genaue Zahl (z. B. „Total Playtime“ von tracker.gg) kannst du beim Konto eintragen. ');
      var go = el('button', 'link-btn', 'Genaue Spielzeit eintragen'); go.type = 'button'; go.addEventListener('click', function () { Gaming.onEdit('g:valorant/konto', 'valorant'); });
      hint.appendChild(go); box.appendChild(hint);
    }
    return box;
  }
  function valAgents(v) {
    if (!v.agents || !v.agents.length) return null;
    var ag = el('div', 'agents');
    v.agents.forEach(function (a) {
      var d = el('div', 'agent'); if (safe(a.icon)) d.appendChild(img(a.icon, '', ''));
      var t = el('div', 't'); t.appendChild(el('b', '', a.name)); t.appendChild(el('span', '', a.games + (a.games === 1 ? ' Spiel' : ' Spiele') + ' · ' + a.winrate + ' % Siege · K/D ' + num(a.kd, 2)));
      var bar = el('div', 'rr-bar'), fill = el('i'); fill.style.setProperty('--w', Math.max(4, Math.min(100, a.winrate)) + '%'); bar.appendChild(fill); t.appendChild(bar);
      d.appendChild(t); ag.appendChild(d);
    });
    return ag;
  }
  function valMatches(v) {
    if (!v.recent || !v.recent.length) return null;
    var ul = el('ul', 'matches');
    v.recent.forEach(function (m) {
      var li = el('li', m.draw ? 'draw' : m.won ? 'win' : 'loss');
      li.appendChild(el('span', 'res', m.draw ? 'Remis' : m.won ? 'Sieg' : 'Niederlage'));
      if (safe(m.icon)) li.appendChild(img(m.icon, '', ''));
      var t = el('span', 't'); t.appendChild(el('b', '', m.map || 'Unbekannte Karte')); t.appendChild(el('small', '', m.agent)); li.appendChild(t);
      li.appendChild(el('span', 'score', m.score));
      li.appendChild(el('span', 'kda', m.k + ' / ' + m.d + ' / ' + m.a));
      ul.appendChild(li);
    });
    return ul;
  }
  // Skins: Format { skins: [{ name, weapon, tier, color, image }], value } (valcat.js bzw. valorant-skins.json)
  // Sortierung: nach Seltenheit (Ultra zuerst), nach Bundle, nach Waffe oder A-Z; jeweils mit Abschnitten.
  // Die Wahl merkt sich das Geraet (gp-skin-sort). Seltenheit aus rank (valcat.js), sonst aus dem Namen der Stufe.
  var SKIN_SORTS = [['tier', 'Seltenheit'], ['bundle', 'Bundle'], ['weapon', 'Waffe'], ['az', 'A–Z']];
  var WEAPON_ORDER = ['Vandal', 'Phantom', 'Operator', 'Sheriff', 'Ghost', 'Classic', 'Spectre', 'Stinger', 'Guardian', 'Bulldog', 'Marshal', 'Outlaw', 'Judge', 'Bucky', 'Odin', 'Ares', 'Frenzy', 'Shorty'];
  function skinRank(x) {
    if (typeof x.rank === 'number') return x.rank;
    var t = String(x.tier || '').toLowerCase();
    return /ultra/.test(t) ? 4 : /exklusiv|exclusive/.test(t) ? 3 : /premium/.test(t) ? 2 : /deluxe/.test(t) ? 1 : /select/.test(t) ? 0 : /battlepass|pass/.test(t) ? -1 : 0;
  }
  function skinSort() { try { var s = localStorage.getItem('gp-skin-sort'); return SKIN_SORTS.some(function (x) { return x[0] === s; }) ? s : 'tier'; } catch (e) { return 'tier'; } }
  function valSkins(sk) {
    var list = sk && Array.isArray(sk.skins) ? sk.skins.filter(function (x) { return x && x.name; }) : [];
    if (!list.length) return null;
    var wrap = el('div', 'skins-wrap'), weapons = [], curW = '', mode = skinSort();
    var grp = function (x) { return x.group || x.weapon; };   // Nahkampf: alle Messer, Aexte ... unter einem Filter
    var wIdx = function (x) { var i = WEAPON_ORDER.indexOf(grp(x)); return i < 0 ? 99 : i; };
    var byName = function (a, b) { return a.name.localeCompare(b.name, 'de'); };
    var byWeapon = function (a, b) { return (wIdx(a) - wIdx(b)) || String(grp(a)).localeCompare(String(grp(b)), 'de'); };
    list.forEach(function (x) { if (grp(x) && weapons.indexOf(grp(x)) < 0) weapons.push(grp(x)); });
    weapons.sort(function (a, b) { return byWeapon({ group: a }, { group: b }); });
    var hasBundles = list.some(function (x) { return x.bundle; });
    var tools = el('div', 'skin-tools'), bar = el('div', 'skin-filter hscroll'), grid = el('div', 'skin-groups');
    // Abschnitte je Sortierung: [{ key, title, sub, color, image, items }]
    function groups(items) {
      var out = [], at = {};
      var put = function (key, make, x) { if (!at[key]) { at[key] = make(); at[key].items = []; out.push(at[key]); } at[key].items.push(x); };
      if (mode === 'tier') {
        items.slice().sort(function (a, b) { return (skinRank(b) - skinRank(a)) || byWeapon(a, b) || byName(a, b); }).forEach(function (x) {
          var r = skinRank(x); put('t' + r, function () { return { title: x.tier || 'Ohne Stufe', color: x.color, rank: r }; }, x);
        });
      } else if (mode === 'bundle') {
        items.slice().sort(byWeapon).forEach(function (x) {
          var k = x.bundle ? 'b' + (x.bundleId || x.bundle) : 'zz';
          put(k, function () { return { title: x.bundle || 'Ohne Bundle', image: x.bundle ? x.bundleImg : '', pass: x.pass, none: !x.bundle }; }, x);
        });
        // groesste Bundles zuerst, Battlepaesse danach, "Ohne Bundle" am Ende
        out.forEach(function (g) { g.best = Math.max.apply(null, g.items.map(skinRank)); });
        out.sort(function (a, b) { return (a.none - b.none) || ((a.pass || 0) - (b.pass || 0)) || (b.items.length - a.items.length) || (b.best - a.best) || a.title.localeCompare(b.title, 'de'); });
      } else if (mode === 'weapon') {
        items.slice().sort(function (a, b) { return byWeapon(a, b) || (skinRank(b) - skinRank(a)) || byName(a, b); }).forEach(function (x) {
          put('w' + grp(x), function () { return { title: grp(x) || 'Sonstige' }; }, x);
        });
      } else {
        out.push({ title: '', items: items.slice().sort(byName) });
      }
      return out;
    }
    function card(x, i) {
      var c = el('figure', 'skin-card'); c.style.setProperty('--i', Math.min(i, 14));
      if (/^#[0-9a-f]{6}$/i.test(x.color || '')) c.style.setProperty('--tier', x.color);
      var im = el('div', 'im'); if (safe(x.image)) im.appendChild(img(x.image, '', '')); else im.appendChild(el('span', 'noimg', '🔫')); c.appendChild(im);
      var cap = el('figcaption'); cap.appendChild(el('b', '', x.name));
      cap.appendChild(el('span', '', [mode === 'weapon' ? '' : x.weapon, mode === 'tier' ? '' : x.tier, mode === 'bundle' || !x.bundle ? '' : x.bundle].filter(Boolean).join(' · ')));
      c.appendChild(cap);
      return c;
    }
    function paint() {
      grid.textContent = ''; var n = 0;
      groups(list.filter(function (x) { return !curW || grp(x) === curW; })).forEach(function (g) {
        var sec = el('section', 'skin-group');
        if (g.title) {
          var h = el('header', 'sg-head');
          if (g.image && safe(g.image)) { var bi = img(g.image, 'sg-img', ''); h.appendChild(bi); }
          else if (g.rank != null) { var dot = el('i', 'sg-dot'); if (/^#[0-9a-f]{6}$/i.test(g.color || '')) dot.style.setProperty('--tier', g.color); h.appendChild(dot); }
          h.appendChild(el('h4', '', g.title + (g.pass ? ' · Battlepass' : '')));
          h.appendChild(el('span', 'sg-count', g.items.length + (g.items.length === 1 ? ' Skin' : ' Skins')));
          sec.appendChild(h);
        }
        var gr = el('div', 'skins'); g.items.forEach(function (x) { gr.appendChild(card(x, n++)); }); sec.appendChild(gr);
        grid.appendChild(sec);
      });
    }
    // Sortieren (Segmente) und Waffen-Filter (Chips) in einer Zeile
    if (mode === 'bundle' && !hasBundles) mode = 'tier';
    var seg = el('div', 'seg skin-sort'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Skins sortieren');
    SKIN_SORTS.filter(function (s) { return s[0] !== 'bundle' || hasBundles; }).forEach(function (s) {
      var b = el('button', s[0] === mode ? 'on' : '', s[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(s[0] === mode));
      b.addEventListener('click', function () {
        mode = s[0]; try { localStorage.setItem('gp-skin-sort', mode); } catch (e) { /* nur jetzt */ }
        Array.prototype.forEach.call(seg.children, function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
        paint();
      });
      seg.appendChild(b);
    });
    tools.appendChild(el('span', 'skin-tools-l muted', 'Sortieren')); tools.appendChild(seg);
    wrap.appendChild(tools);
    if (weapons.length > 1) {
      [''].concat(weapons).forEach(function (w) {
        var b = el('button', 'chip' + (w ? '' : ' on'), w || 'Alle Waffen'); b.type = 'button'; b.setAttribute('aria-pressed', String(!w));
        b.addEventListener('click', function () { curW = w; Array.prototype.forEach.call(bar.children, function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); paint(); });
        bar.appendChild(b);
      });
      wrap.appendChild(bar);
    }
    paint(); wrap.appendChild(grid);
    return wrap;
  }
  function valWorth(sk) {
    var w = sk && sk.value; if (!w || !(w.vp > 0)) return null;
    var rows = (w.tiers || []).map(function (t) { return [t.count + ' × ' + t.tier, nf.format(t.vp) + ' VP', /^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color : '']; });
    if (w.unpriced) rows.push([w.unpriced + ' ohne Preisstufe', 'nicht gezählt']);
    return valueBox(w.eur, nf.format(w.vp) + ' VP in ' + w.priced + ' Skins' + (w.passes ? ' und ' + w.passes + (w.passes === 1 ? ' Battlepass' : ' Battlepässen') : ''), rows,
      'Grobe Schätzung: übliche Shop-Preise je Seltenheitsstufe, ein Battlepass mit seinem Preis (meist 1.000 VP), umgerechnet mit rund ' + String(w.eurPer100Vp).replace('.', ',') + ' € je 100 VP (etwa 100 € für 11.000 VP). Einzelne Bundles kosten mehr oder weniger; Agenten zählen nicht mit. Das ist kein Verkaufswert.');
  }
  // state: ok | none (kein Konto) | setup (Schluessel fehlt) | error | loading
  function renderValorant(v, state, sk) {
    var ok = state === 'ok' && v, skins = sk === 'loading' ? emptyPage('', 'Skins werden geladen …') : valSkins(sk), n = sk && sk.skins ? sk.skins.length : 0;
    var worth = sk && sk !== 'loading' && view.showValue !== false ? valWorth(sk) : null;   // Wert nur, wenn freigegeben
    var link = $('valLink'); link.hidden = true; if (ok && safe(v.url)) { link.href = v.url; link.hidden = false; }
    var empty = {
      none: ['Kein Valorant-Konto verknüpft', view.mine ? 'Verknüpfe deine Riot-ID, dann erscheinen Rang, K/D und die letzten Spiele.' : 'Hier ist noch kein Valorant-Konto hinterlegt.', editLink('Riot-ID verknüpfen', 'g:valorant/konto')],
      setup: ['Valorant-Statistik folgt', 'Die Live-Daten für Valorant sind noch nicht eingerichtet. Skins und Lieblingsagent funktionieren schon.'],
      error: ['Valorant-Daten sind gerade nicht verfügbar', v && v.message ? v.message : 'Bitte später noch einmal vorbeischauen.'],
      loading: ['', 'Valorant-Daten werden geladen …']
    }[ok ? 'x' : state] || ['', ''];
    var pages = ok ? [{ id: 'over', title: 'Überblick', node: valOverview(v) }, { id: 'agents', title: 'Agenten', node: valAgents(v) }, { id: 'matches', title: 'Letzte Spiele', node: valMatches(v) }]
      : [{ id: 'over', title: 'Überblick', node: emptyPage(empty[0], empty[1], empty[2]) }];
    if (worth) pages[0].node.appendChild(worth);
    if (!skins && view.mine && !view.demo) skins = emptyPage('Noch keine Skins ausgewählt', 'Wähle im Editor aus allen Skins und Bundles die aus, die du besitzt.', editLink('Skins auswählen', 'g:valorant/skins'));
    pages.push({ id: 'skins', title: 'Skins', node: skins, count: n || null });
    setPages('valTabs', 'valPages', pages);
    var r = ok && v.rank;
    $('pkVal').textContent = r ? r.name + (r.tier > 2 ? ' · ' + r.rr + ' RR' : '') : 'Taktik-Shooter';
  }

  // ---------- 3D-Figuren (skinview3d): Minecraft-Skin und der Pionier fuer Steam ----------
  // Beide Figuren sind Skins im Minecraft-Format und teilen sich diese Funktion: Animation per Knopf, Stillstand bei
  // "Bewegung reduzieren"/"Animationen pausieren", gerendert wird nur die Figur des gewaehlten Spiels.
  function figure3d(o) {
    var canvas = $(o.canvas), chips = $(o.chips);
    try {
      var v = new skinview3d.SkinViewer({ canvas: canvas, width: 300, height: 400 });
      v.fov = 40; v.zoom = 0.85; v.autoRotateSpeed = 0.6;
      v.controls.enablePan = false;
      // Ruhig bei "Bewegung reduzieren" oder "Animationen pausieren": keine Drehung, keine Bewegung,
      // bis jemand selbst eine Animation waehlt (dann laeuft sie, das ist gewollt)
      var chosen = false, enterT = 0;
      var applyStill = function () {
        var still = FX.reduced || FX.still;
        v.autoRotate = !still;
        if (v.animation) v.animation.paused = still && !chosen;
      };
      var setAnim = function (name) {
        v.animation = o.anims[name]();
        applyStill();
        if (o.onAnim) o.onAnim(name, chosen);
        Array.prototype.forEach.call(chips.querySelectorAll('.chip'), function (c) { var on = c.getAttribute('data-anim') === name; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); });
      };
      setAnim('idle');
      Array.prototype.forEach.call(chips.querySelectorAll('.chip'), function (c) { c.addEventListener('click', function () { chosen = true; clearTimeout(enterT); setAnim(c.getAttribute('data-anim')); }); });
      document.addEventListener('fx:still', function () { chosen = false; applyStill(); });
      // model: 'slim' (Alex) oder 'default' (Steve); ohne Angabe erkennt skinview3d es selbst
      var load = function (url, model) {
        return Promise.resolve(v.loadSkin(url, { model: model === 'slim' ? 'slim' : model === 'classic' ? 'default' : 'auto-detect' }))
          .then(function () { canvas.classList.add('ready'); }, function () { canvas.classList.add('ready'); });
      };
      if (o.skin) load(o.skin);
      // o.paused: Figur ist gerade ausgeblendet (z. B. Pionier-Design "Void"); o.onSync bekommt, ob dieses Spiel sichtbar ist
      var onScreen = true, bg = !!FX.idle, sync = function () {
        var shown = onScreen && !bg && cur === o.game;
        v.renderPaused = !shown || !!(o.paused && o.paused());
        if (o.onSync) o.onSync(shown);
      };
      if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { onScreen = es[0].isIntersecting; sync(); }).observe(stage);
      document.addEventListener('fx:idle', function (e) { bg = e.detail; sync(); }); sync();
      syncers.push(sync);
      // Beim Wechsel zu diesem Spiel zeigt die Figur kurz ihre Begruessung (o.enter), danach steht sie wieder
      onShow[o.game] = function () {
        syncers.forEach(function (f) { f(); }); clearTimeout(enterT);
        if (calm() || chosen || !o.enter) return;
        setAnim(o.enter); enterT = setTimeout(function () { if (!chosen) setAnim('idle'); }, 2600);
      };
      return { load: load, sync: sync };
    } catch (e) {
      chips.hidden = true;
      canvas.replaceWith(el('p', 'muted', '3D-Ansicht wird von diesem Browser nicht unterstützt.'));
      return null;
    }
  }
  var syncers = [], SV = window.skinview3d || {};
  onShow.val = onShow.team = onShow.stats = onShow.other = function () { syncers.forEach(function (f) { f(); }); };
  var BASE_ANIMS = {
    idle: function () { return new SV.IdleAnimation(); }, wave: function () { return new SV.WaveAnimation(); },
    walk: function () { return new SV.WalkingAnimation(); }, run: function () { return new SV.RunningAnimation(); }
  };
  var mcFig = figure3d({ canvas: 'skinCanvas', chips: 'skinAnims', skin: null, game: 'mc', anims: BASE_ANIMS, enter: 'wave' });

  // Steam-Figur: Void-Pionier (eigenes 3D-Modell, pionier3d.js mit three.js, erst geladen, wenn der Steam-Reiter zu sehen ist)
  // oder die Figur eines Steam-Spiels als Cover-Karte (offizielles Artwork vom Steam-CDN, folgt leicht dem Mauszeiger).
  // select(id): 'void' oder 'app-<appid>'; options(games): eigene Spiele [{ appid, name }] vorne in der Auswahl;
  // pioneer.onPick meldet eine Wahl per Klick (profile.js speichert sie im eigenen Profil). Klappt das 3D-Modell nicht
  // (kein WebGL, CDN nicht erreichbar), erscheint das Cover des ersten eigenen bzw. grossen Spiels.
  var pioneer = (function () {
    var box = $('pioneerSkins'), chips = $('pioneerAnims'), voidBox = $('voidBox'), card = $('heroCard'), im = $('heroImg');
    var api = { select: function () {}, options: function () {}, onPick: null };
    var current = null, voidFig = null, voidCanvas = null, voidFailed = false, voidOn = false, lastAnim = 'idle', chosen = false, enterT = 0;
    var onScreen = true, bg = !!FX.idle, own = [];
    var cover = function (id, kind) { return 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + id + '/' + (kind || 'library_600x900') + '.jpg'; };
    function sync() { var s = onScreen && !bg && cur === 'steam'; if (s && voidOn) loadVoid(); if (voidFig) voidFig.setActive(s && voidOn); }
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { onScreen = es[0].isIntersecting; sync(); }).observe(stage);
    document.addEventListener('fx:idle', function (e) { bg = e.detail; sync(); });
    document.addEventListener('fx:still', function () { chosen = false; if (voidFig) voidFig.setAnim(lastAnim, false); });
    syncers.push(sync);
    function setAnim(name, byUser) {
      lastAnim = name; chosen = !!byUser;
      if (voidFig) voidFig.setAnim(name, !!byUser);
      Array.prototype.forEach.call(chips.querySelectorAll('.chip'), function (c) { var on = c.getAttribute('data-anim') === name; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); });
    }
    Array.prototype.forEach.call(chips.querySelectorAll('.chip'), function (c) { c.addEventListener('click', function () { clearTimeout(enterT); setAnim(c.getAttribute('data-anim'), true); }); });
    // Beim Wechsel zum Steam-Reiter winkt der Void-Pionier kurz
    onShow.steam = function () {
      syncers.forEach(function (f) { f(); }); clearTimeout(enterT);
      if (!voidOn || calm() || chosen) return;
      setAnim('wave', false); enterT = setTimeout(function () { if (!chosen) setAnim('idle', false); }, 2600);
    };
    function loadVoid() {
      if (voidCanvas || voidFailed) return;
      voidCanvas = el('canvas'); voidCanvas.width = 300; voidCanvas.height = 400;
      voidCanvas.setAttribute('aria-label', '3D-Modell: Void-Pionier im schwarz-blauen Raumanzug (eigenes Design)');
      voidBox.appendChild(voidCanvas);
      import('./pionier3d.js')
        .then(function (m) { return m.mount(voidCanvas, { url: '3d/void-pionier.glb', calm: calm }); })
        .then(function (c) { voidFig = c; voidFig.setAnim(lastAnim, chosen); sync(); })
        .catch(function () { voidFailed = true; if (voidCanvas) voidCanvas.remove(); voidCanvas = null; if (voidOn) select(fallback()); });
    }
    function fallback() { var g = own[0] || HEROES[0]; return 'app-' + g[0]; }
    function heroName(appid) { var x = own.concat(HEROES).filter(function (g) { return String(g[0]) === String(appid); })[0]; return x ? x[1] : 'Steam-Spiel'; }
    function select(id) {
      if (id !== 'void' && !/^app-\d{1,9}$/.test(id || '')) id = 'void';   // auch alte Werte (Pixel-Pioniere) -> Void
      if (id === 'void' && voidFailed) id = fallback();
      current = id; voidOn = id === 'void';
      voidBox.hidden = !voidOn; card.hidden = voidOn; chips.hidden = !voidOn;
      var fn = $('figStName'); fn.textContent = '';
      if (voidOn) { fn.appendChild(el('b', '', 'Void')); fn.appendChild(el('span', '', 'Pionier · 3D-Modell')); }
      else {
        var appid = id.slice(4), name = heroName(appid);
        card.classList.remove('wide'); im.hidden = false; im.alt = name + ' (Cover-Artwork von Steam)';
        im.onerror = function () { if (!card.classList.contains('wide')) { card.classList.add('wide'); im.src = cover(appid, 'header'); } else im.hidden = true; };
        im.src = cover(appid);
        card.classList.remove('in'); void card.offsetWidth; card.classList.add('in');
        fn.appendChild(el('b', '', name)); fn.appendChild(el('span', '', 'Steam-Figur'));
      }
      paintPick(); sync();
    }
    function paintPick() {
      box.textContent = '';
      var seen = {}, list = [['void', VOID[1]]];
      if (current && current !== 'void') { list.push([current, heroName(current.slice(4)), current.slice(4)]); seen[current.slice(4)] = 1; }
      own.concat(HEROES).forEach(function (g) { if (!seen[g[0]] && list.length < 16) { seen[g[0]] = 1; list.push(['app-' + g[0], g[1], g[0]]); } });
      list.forEach(function (x) {
        var on = x[0] === current, b = el('button', 'swatch ' + (x[0] === 'void' ? 'swatch-void' : 'swatch-hero') + (on ? ' on' : ''));
        b.type = 'button'; b.title = x[1]; b.setAttribute('aria-label', 'Figur: ' + x[1]); b.setAttribute('aria-pressed', String(on)); b.setAttribute('data-id', x[0]);
        if (x[0] === 'void') b.style.setProperty('--c', VOID[2]);
        else { var i = el('img'); i.alt = ''; i.loading = 'lazy'; i.src = cover(x[2], 'capsule_231x87'); i.onerror = function () { i.hidden = true; }; b.appendChild(i); }
        b.addEventListener('click', function () { if (x[0] === current) return; select(x[0]); if (api.onPick) api.onPick(x[0]); });
        box.appendChild(b);
      });
    }
    api.select = select;
    api.options = function (games) {
      var seen = {}; own = [];
      (games || []).forEach(function (g) { if (g && g.appid && g.name && !seen[g.appid] && own.length < 6) { seen[g.appid] = 1; own.push([g.appid, g.name]); } });
      paintPick();
    };
    return api;
  })();

  // Minecraft: mehrere Skins mit Farbpunkten (kleines Gesicht je Skin); list: [{ id, name, src, model }]
  function setMcSkins(list, activeId) {
    var box = $('mcSkins'); box.textContent = '';
    list = (list || []).filter(function (s) { return s && s.src; });
    box.hidden = list.length < 2;
    var pick = list.filter(function (s) { return s.id === activeId; })[0] || list[0];
    if (mcFig && pick) mcFig.load(pick.src, pick.model);
    drawFace($('face'), pick ? pick.src : '');
    list.forEach(function (s) {
      var b = el('button', 'swatch swatch-face' + (s === pick ? ' on' : '')); b.type = 'button'; b.title = s.name; b.setAttribute('aria-label', 'Skin ' + s.name); b.setAttribute('aria-pressed', String(s === pick));
      var c = el('canvas'); c.width = 8; c.height = 8; b.appendChild(c); drawFace(c, s.src);
      b.addEventListener('click', function () {
        if (mcFig) mcFig.load(s.src, s.model);
        drawFace($('face'), s.src);
        Array.prototype.forEach.call(box.children, function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
        if (Gaming.onMcSkin) Gaming.onMcSkin(s.id);
      });
      box.appendChild(b);
    });
    var fn = $('figMcName'); fn.textContent = '';
    fn.appendChild(el('b', '', view.mcName || (view.demo ? 'Skeison' : view.owner ? view.owner.name : 'Minecraft')));
    fn.appendChild(el('span', '', pick && pick.name && pick.name !== view.mcName ? 'Skin: ' + pick.name : 'Minecraft-Name'));
  }

  // Minecraft-Konten: Umschalter setzt Namen und den Skin dieses Kontos (sonst bleibt der gewaehlte Skin)
  function paintMc(v) {
    var list = v.mcList || [], i = Math.max(0, Math.min(v.mcSel || 0, list.length - 1)), c = list[i];
    if (c && list.length > 1) { view.mcName = c.name; setMcSkins(v.mcSkins, (v.mcSel ? c.skin : '') || v.mcActive); }
    else setMcSkins(v.mcSkins, v.mcActive);
    accSwitch('mcAccs', list, i, function (n) { v.mcSel = n; paintMc(v); });
  }
  // ---------- Steam: Live-Daten (gp-sync bzw. steam.json) und selbst gewaehlte Lieblingsspiele ----------
  function fmtH(h) { return (Math.round(h * 10) / 10).toLocaleString('de-DE') + ' Std'; }
  var header = function (id) { return 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + id + '/header.jpg'; };
  function gameList(list, key) {
    if (!list || !list.length) return null;
    var g = el('div', 'games'), max = Math.max.apply(null, list.map(function (x) { return x[key] || 0; })) || 1;
    list.forEach(function (x, n) {
      var a = ext(el('a', 'game'), x.url || 'https://store.steampowered.com/app/' + x.appid), im = el('div', 'im'); a.style.setProperty('--i', n);
      var i = el('img'); i.src = x.image || header(x.appid); i.alt = ''; i.loading = 'lazy'; i.onerror = function () { i.style.visibility = 'hidden'; }; im.appendChild(i); a.appendChild(im);
      var d = el('div', 't'); d.appendChild(el('b', '', x.name));
      if (key) {
        d.appendChild(el('span', '', fmtH(x[key] || 0) + (key === 'recent' ? ' in 2 Wochen' : ' gesamt')));
        var bar = el('div', 'rr-bar'), fill = el('i'); fill.style.setProperty('--w', Math.max(4, Math.round((x[key] || 0) / max * 100)) + '%'); bar.appendChild(fill); d.appendChild(bar);
      } else if (x.hours) d.appendChild(el('span', '', fmtH(x.hours) + ' gespielt'));
      else d.appendChild(el('span', '', 'Lieblingsspiel'));
      a.appendChild(d); g.appendChild(a);
    });
    return g;
  }
  function steamOverview(s) {
    var box = el('div', 'steam-over'), head = el('div', 'val-who');
    if (s.avatar) { var av = el('img', 'avatar'); av.src = s.avatar; av.alt = ''; av.width = 64; av.height = 64; av.onerror = function () { av.hidden = true; }; head.appendChild(av); }
    var info = el('div', 'pinfo'); info.appendChild(el('h3', '', s.name || 'Steam'));
    info.appendChild(el('p', 'muted', s.updated && !isNaN(new Date(s.updated)) ? 'Stand: ' + when(s.updated) : 'Steam-Profil'));
    head.appendChild(info); box.appendChild(head);
    var dl = el('dl', 'stats');
    if (s.totalHours) dl.appendChild(stat('Spielzeit', Math.round(s.totalHours), 'rund ' + nf.format(Math.round(s.totalHours / 24)) + ' Tage', 0, ' Std'));
    if (s.gameCount) dl.appendChild(stat('Spiele', s.gameCount));
    if (s.level != null) dl.appendChild(stat('Level', s.level));
    var top = s.top && s.top[0];
    if (top) dl.appendChild(stat('Meistgespielt', top.name, fmtH(top.hours)));
    if (dl.children.length) box.appendChild(dl);
    if (s.private) box.appendChild(el('p', 'muted val-note', 'Die Spieldetails sind auf Steam nicht öffentlich, deshalb fehlen Spielzeiten.'));
    var w = s.value;
    if (w && w.eur > 0) {
      var rows = (w.top || []).slice(0, 8).map(function (g) { return [g.name, eur(g.eur)]; });
      if (w.priced > rows.length) rows.push(['… und ' + (w.priced - rows.length) + ' weitere Spiele', '']);
      if (w.eurNow && w.eurNow !== w.eur) rows.push(['Zu den Preisen von heute (Angebote)', eur(w.eurNow)]);
      if (w.ungenau) rows.push(['Ausgeblendete Spiele zählen ab dem nächsten Abgleich ganz heraus', '']);
      if (w.perHour != null) rows.push(['Pro gespielter Stunde', String(w.perHour.toFixed(2)).replace('.', ',') + ' €']);
      box.appendChild(valueBox(w.eur, w.priced + ' von ' + w.count + ' Spielen mit Preis', rows,
        'Summe der regulären Shop-Preise von heute (deutscher Steam-Shop). Kostenlose und nicht mehr verkaufte Spiele zählen nicht mit, DLCs und Gegenstände auch nicht. Bezahlt wurde im Angebot oft weniger; das ist kein Verkaufswert.'));
    }
    return box;
  }
  // favs: [{ appid, name }] (Reihenfolge wie gewaehlt); Spielzeit aus der Bibliothek, wenn bekannt
  function renderSteam(s, state, favs) {
    var link = $('stLink'); link.hidden = !(s && s.url); if (s && s.url) link.href = s.url;
    var hours = {}; ((s && s.library) || []).forEach(function (g) { hours[g.appid] = g.hours; });
    var favNode = favs && favs.length ? gameList(favs.map(function (f) { return { appid: f.appid, name: f.name, hours: hours[f.appid] }; }), '') : null;
    var recent = s ? gameList(s.recent, 'recent') : null, top = s ? gameList(s.top, 'hours') : null;
    var pages = [];
    if (s && (s.name || recent || top)) pages.push({ id: 'over', title: 'Überblick', node: steamOverview(s) });
    pages.push({ id: 'favs', title: 'Lieblingsspiele', node: favNode || (view.mine && !view.demo ? emptyPage('Noch keine Lieblingsspiele', 'Wähle deine Lieblingsspiele aus deiner Bibliothek oder aus dem Steam-Shop.', editLink('Lieblingsspiele wählen')) : null), count: favs && favs.length ? favs.length : null });
    pages.push({ id: 'recent', title: 'Zuletzt gespielt', node: recent }, { id: 'top', title: 'Meistgespielt', node: top });
    if (!pages.some(function (p) { return p.node; })) {
      var msg = { none: [view.mine ? 'Verknüpfe dein Steam-Profil, dann erscheinen Spielzeiten und deine meistgespielten Spiele.' : 'Hier ist noch kein Steam-Profil hinterlegt.', editLink('Steam verknüpfen')],
        error: ['Steam-Daten sind gerade nicht verfügbar.'], loading: ['Steam-Daten werden geladen …'], demo: ['Hier erscheinen die meistgespielten Spiele.'] }[state] || ['Noch keine Steam-Daten.'];
      pages = [{ id: 'over', title: 'Überblick', node: emptyPage('', msg[0], msg[1]) }];
    }
    setPages('stTabs', 'stPages', pages);
    $('pkSteam').textContent = s && s.totalHours ? nf.format(Math.round(s.totalHours)) + ' Std Spielzeit' : favs && favs[0] ? favs[0].name + (favs.length > 1 ? ' & mehr' : '') : 'Spiele';
    var now = s && s.recent && s.recent[0], p = $('nowPlaying');
    p.hidden = !now; p.textContent = '';
    if (now) { p.appendChild(el('span', 'ping')); p.appendChild(document.createTextNode((view.demo || view.mine ? 'Spiele' : 'Spielt') + ' gerade viel: ')); p.appendChild(el('b', '', now.name)); p.appendChild(document.createTextNode(' (' + fmtH(now.recent) + ' in 2 Wochen)')); }
  }

  // ---------- Minecraft: Server (Cobblemon im Beispiel, sonst der Lieblingsserver des Profils) ----------
  function srvLine(target, cls, text) {
    target.className = 'srv ' + cls; target.textContent = ''; target.appendChild(el('span', cls === 'up' ? 'ping pulse' : 'ping')); target.appendChild(document.createTextNode(text)); target.hidden = false;
  }
  // Status des Cobblemon Servers in beliebige Elemente schreiben (Buehne und Startkarte ohne Anmeldung)
  function cobblemon(line, stats, onShort) {
    if (Date.now() < START) { srvLine(line, 'soon', 'Start am ' + new Date(START).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' Uhr'); if (onShort) onShort('Startet bald'); return; }
    getJson(DATA_BASE + 'leaderboards.json').then(function (d) {
      srvLine(line, 'soon', 'Archiv · Stand 06.12.2026'); if (onShort) onShort('Cobblemon Server');
      if (!stats) return;
      var names = {}; (d.boards || []).forEach(function (b) { (b.total || []).forEach(function (e) { if (e && e.name) names[e.name.toLowerCase()] = 1; }); });
      var n = Object.keys(names).length; stats.textContent = '';
      stats.appendChild(stat('Lief', Math.max(1, Math.floor((COBBLEMON_END - START) / 86400000)), '', 0, ' Tage'));
      if (n) stats.appendChild(stat('Spieler', n, 'in den Ranglisten'));
      stats.hidden = false; countUp(stats);
    }).catch(function () { if (onShort) onShort('Cobblemon Server'); });
  }
  // srv: { kind: 'cobblemon' } oder { kind: 'fav', address, data, error }
  function renderServer(srv) {
    var box = $('server'); box.textContent = '';
    if (srv && srv.kind === 'cobblemon') {
      box.appendChild(el('span', 'tag', 'Mein Server')); box.appendChild(el('h3', '', 'Cobblemon Server'));
      box.appendChild(el('p', 'muted', 'Eigener Minecraft-Server mit Pokémon. Die Ranglisten und Wochensieger bleiben als Archiv mit dem Stand vom 06.12.2026.'));
      var line = el('p', 'srv'), dl = el('dl', 'stats'); line.hidden = true; dl.hidden = true; box.appendChild(line); box.appendChild(dl);
      var row = el('div', 'cta-row'), a = el('a', 'btn');
      a.href = '../cobblemon/'; a.textContent = 'Zur Server-Seite '; a.appendChild(el('span', 'arr', '→'));
      row.appendChild(a); box.appendChild(row);
      cobblemon(line, dl, function (t) { $('pkMc').textContent = t; });
      return;
    }
    if (!srv || !srv.address) {
      if (view.mine && !view.demo) box.appendChild(emptyPage('Lieblingsserver', 'Trag deinen Lieblingsserver ein; sobald er gefunden wird, erscheint hier eine Vorschau mit Status und Spielern.', editLink('Server eintragen')));
      $('pkMc').textContent = view.mcName || 'Minecraft';
      box.hidden = !box.children.length; return;
    }
    box.hidden = false;
    var d = srv.data, head = el('div', 'srv-head');
    if (d && d.icon && /^data:image\/png;base64,/.test(d.icon)) { var ic = el('img', 'srv-icon'); ic.src = d.icon; ic.alt = ''; ic.width = 48; ic.height = 48; head.appendChild(ic); }
    var t = el('div'); t.appendChild(el('span', 'tag', 'Lieblingsserver')); t.appendChild(el('h3', '', srv.address)); head.appendChild(t); box.appendChild(head);
    var ln = el('p', 'srv'); box.appendChild(ln);
    if (!d) { srvLine(ln, 'soon', srv.error === 'not_found' ? 'Server nicht gefunden' : 'Status wird geprüft …'); $('pkMc').textContent = srv.address; return; }
    if (d.online) srvLine(ln, 'up', 'Online · ' + d.players + '/' + d.max + ' Spieler'); else srvLine(ln, 'down', 'Gerade offline');
    if (d.motd) box.appendChild(el('p', 'srv-motd', d.motd));
    var info = [d.version ? 'Version ' + d.version : '', srv.fetched ? 'Stand: ' + when(srv.fetched) : ''].filter(Boolean).join(' · ');
    if (info) box.appendChild(el('p', 'muted', info));
    if (d.names && d.names.length) box.appendChild(el('p', 'muted', 'Gerade online: ' + d.names.join(', ')));
    $('pkMc').textContent = d.online ? d.players + ' / ' + d.max + ' online' : srv.address;
  }

  // ---------- Mehrere Konten eines Anbieters: Umschalter auf jeder Karte (Valorant, Fortnite, Steam, Minecraft); erstes Konto = Hauptkonto ----------
  // list: [{ label, ... }], sel: Index, onPick(i)
  function accSwitch(boxId, list, sel, onPick) {
    var box = $(boxId); box.textContent = ''; box.hidden = !list || list.length < 2;
    if (box.hidden) return;
    list.forEach(function (a, i) {
      var b = el('button', 'chip' + (i === sel ? ' on' : ''), (i === 0 ? '★ ' : '') + a.label); b.type = 'button'; b.setAttribute('aria-pressed', String(i === sel));
      if (i === 0) b.title = 'Hauptkonto';
      b.addEventListener('click', function () { if (i !== sel) onPick(i); });
      box.appendChild(b);
    });
  }
  // Playercard ueber dem Agenten: selbst gewaehlt (layout.g.val.card), sonst die im Spiel ausgeruestete des gezeigten Kontos
  function setValCard(v, acc) {
    var box = $('figValCard'); if (!box) return;
    var eq = acc && acc.card ? acc.card.id || (String(acc.card.wide || acc.card.small || '').match(/playercards\/([0-9a-f-]{36})\//i) || [])[1] : '';
    var id = v.valCard || eq || '', src = id && window.ValCat ? ValCat.cardImg(id, 'wide') : '';
    box.hidden = !src; box.title = v.valCard ? 'Ausgewählte Playercard' : 'Im Spiel ausgerüstete Playercard';
    var im = box.querySelector('img');
    if (!src) { im.removeAttribute('src'); return; }
    if (im.getAttribute('src') !== src) { im.onerror = function () { box.hidden = true; }; im.src = src; }
  }
  function paintVal(v) {
    var list = v.valList || [], i = Math.max(0, Math.min(v.valSel || 0, list.length - 1)), c = list[i];
    setValCard(v, c ? c.state === 'ok' && c.val : v.valState === 'ok' && v.val);
    if (c) renderValorant(c.val, c.state, v.valSkins); else renderValorant(v.val, v.valState, v.valSkins);
    accSwitch('valAccs', list, i, function (n) { v.valSel = n; paintVal(v); });
  }
  // ---------- Fortnite: Statistik (gp-sync ueber fortnite-api.com, inoffiziell) und ausgewaehlte Kosmetik ----------
  // f: { name, url, battlePass{level,progress}, lifetime{overall,solo,duo,squad}, season{...}|null, updated }
  // Modus und Zeitraum schaltet man auf der Buehne um; Start wie im Editor gewaehlt (layout.g.fn.mode/win)
  var FN_MODES = [['overall', 'Gesamt'], ['solo', 'Solo'], ['duo', 'Duo'], ['squad', 'Squad']];
  var fnPick = { mode: null, win: null };
  function fnOverview(f) {
    var box = el('div', 'val-over fn-over'), cfg = view.fnCfg || {};
    var mode = fnPick.mode || cfg.mode || 'overall', win = fnPick.win || cfg.win || 'lifetime';
    if (win === 'season' && !f.season) win = 'lifetime';
    var head = el('div', 'val-who'), info = el('div', 'pinfo');
    info.appendChild(el('h3', '', f.name || 'Fortnite'));
    info.appendChild(el('p', 'muted', [f.battlePass && f.battlePass.level != null && tileOn('fn', 'bp') ? 'Battle-Pass-Stufe ' + f.battlePass.level : '', f.updated && !isNaN(new Date(f.updated)) ? 'Stand: ' + when(f.updated) : ''].filter(Boolean).join(' · ')));
    head.appendChild(info); box.appendChild(head);
    // Umschalter: Zeitraum (nur mit Saison-Daten) und Modus (nur Modi mit Spielen)
    var tools = el('div', 'skin-tools fn-tools'), body = el('div', 'fn-body');
    var segOf = function (label, opts, val, set) {
      var seg = el('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
      opts.forEach(function (o) {
        var b = el('button', o[0] === val ? 'on' : '', o[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(o[0] === val));
        b.addEventListener('click', function () { set(o[0]); var pg = box.parentNode; var n = fnOverview(f); box.replaceWith(n); if (pg) countUp(n); });
        seg.appendChild(b);
      });
      return seg;
    };
    if (f.season) tools.appendChild(segOf('Zeitraum', [['season', 'Saison'], ['lifetime', 'Gesamt']], win, function (x) { fnPick.win = x; }));
    var src = f[win] || {}, modes = FN_MODES.filter(function (m) { return src[m[0]]; });
    if (!src[mode]) mode = modes.length ? modes[0][0] : 'overall';
    if (modes.length > 1) tools.appendChild(segOf('Modus', modes, mode, function (x) { fnPick.mode = x; }));
    if (tools.children.length) box.appendChild(tools);
    var s = src[mode];
    if (s) {
      var dl = el('dl', 'stats');
      if (tileOn('fn', 'wins')) dl.appendChild(stat('Siege', s.wins, s.matches ? 'in ' + nf.format(s.matches) + ' Matches' : ''));
      if (tileOn('fn', 'winrate')) dl.appendChild(stat('Siegquote', s.winRate, '', 1, ' %'));
      if (tileOn('fn', 'kd')) dl.appendChild(stat('K/D', s.kd, s.killsPerMatch ? num(s.killsPerMatch, 2) + ' Kills / Match' : '', 2));
      if (tileOn('fn', 'kills')) dl.appendChild(stat('Kills', s.kills));
      if (tileOn('fn', 'matches')) dl.appendChild(stat('Matches', s.matches));
      // Top 10 / Top 25 zaehlt Fortnite je Modus verschieden (Solo: Top 10/25, Duo: Top 5/12, Squad: Top 3/6)
      if (tileOn('fn', 'top')) {
        var tp = mode === 'duo' ? [['Top 5', s.top5], ['Top 12', s.top12]] : mode === 'squad' ? [['Top 3', s.top3], ['Top 6', s.top6]] : [['Top 10', s.top10], ['Top 25', s.top25]];
        if (tp[0][1] || tp[1][1]) dl.appendChild(stat(tp[0][0], tp[0][1] || 0, tp[1][0] + ': ' + nf.format(tp[1][1] || 0)));
      }
      if (tileOn('fn', 'time') && s.minutes) dl.appendChild(stat('Spielzeit', Math.round(s.minutes / 60), nf.format(Math.round(s.minutes / 60 / 24)) + ' Tage', 0, ' Std'));
      if (dl.children.length) body.appendChild(dl);
    } else body.appendChild(el('p', 'muted', win === 'season' ? 'In dieser Saison noch keine Matches.' : 'Noch keine Matches gefunden.'));
    if (f.battlePass && f.battlePass.level != null && tileOn('fn', 'bp')) {
      var bp = el('div', 'val-rank fn-bp'), bt = el('div');
      bt.appendChild(el('b', '', 'Stufe ' + f.battlePass.level)); bt.appendChild(el('span', 'muted', 'Battle Pass der aktuellen Saison'));
      var bar = el('div', 'rr-bar'), fill = el('i'); fill.style.setProperty('--w', Math.max(0, Math.min(100, f.battlePass.progress || 0)) + '%'); bar.appendChild(fill);
      bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', (f.battlePass.progress || 0) + ' Prozent bis zur nächsten Stufe'); bt.appendChild(bar);
      bp.appendChild(bt); body.appendChild(bp);
    }
    box.appendChild(body);
    box.appendChild(el('p', 'muted val-note', (win === 'season' ? 'Aktuelle Saison' : 'Alle Saisons') + ' · ' + (FN_MODES.filter(function (m) { return m[0] === mode; })[0] || [0, ''])[1] + '. Daten: Fortnite-API (fortnite-api.com, inoffiziell, nicht von Epic Games).'));
    return box;
  }
  // Wert der gewaehlten Kosmetik (fncat.js): grobe Schaetzung in V-Bucks und Euro
  function fnWorth(sk) {
    var w = sk && sk.value; if (!w || !(w.vb > 0)) return null;
    var rows = w.rows.map(function (r) { return [r.count + ' × ' + (r.count === 1 ? r.one : r.name), nf.format(r.vb) + ' V-Bucks']; });
    if (w.pass) rows.push([w.pass + ' aus dem Battle Pass', 'nicht gezählt']);
    if (w.packs) rows.push([w.packs + ' aus Paketen oder Crew', 'nicht gezählt']);
    if (w.free) rows.push([w.free + ' gratis (Events, Quests, Aktionen)', 'nicht gezählt']);
    return valueBox(w.eur, '≈ ' + nf.format(w.vb) + ' V-Bucks für ' + w.shop + (w.shop === 1 ? ' Shop-Gegenstand' : ' Shop-Gegenstände') + ' · grobe Schätzung', rows,
      'Grobe Schätzung: übliche Shop-Preise je Art und Seltenheit (z. B. Outfits 800 bis 2.000 V-Bucks), weil die Fortnite-API keine alten Preise liefert. Bundles waren oft günstiger, Battle-Pass-, Crew- und Gratis-Gegenstände zählen nicht mit. Umgerechnet mit rund ' +
      String(w.eurPer100Vb).replace('.', ',') + ' € je 100 V-Bucks (4.500 V-Bucks für 36,99 €). Das ist kein Verkaufswert; Fortnite-Konten lassen sich nicht verkaufen.');
  }
  var FN_ICON = { outfit: '🧍', pickaxe: '⛏️', backpack: '🎒', glider: '🪂', emote: '💃', wrap: '🎨' };
  // sk: FnCat.resolve(...) -> { groups:[{ kind, name, items:[{ name, rarity, color, set, image }] }], count }
  function fnSkins(sk) {
    if (!sk || !sk.groups || !sk.groups.length) return null;
    var wrap = el('div', 'skins-wrap'), bar = el('div', 'skin-filter hscroll'), grid = el('div', 'skin-groups'), curK = '';
    function paint() {
      grid.textContent = ''; var n = 0;
      sk.groups.filter(function (g) { return !curK || g.kind === curK; }).forEach(function (g) {
        var sec = el('section', 'skin-group'), h = el('header', 'sg-head');
        h.appendChild(el('h4', '', g.name)); h.appendChild(el('span', 'sg-count', String(g.items.length))); sec.appendChild(h);
        var gr = el('div', 'skins fn-skins');
        g.items.forEach(function (x) {
          var c = el('figure', 'skin-card fn-card'); c.style.setProperty('--i', Math.min(n++, 14));
          if (/^#[0-9a-f]{6}$/i.test(x.color || '')) c.style.setProperty('--tier', x.color);
          var im = el('div', 'im'); if (safe(x.image)) im.appendChild(img(x.image, '', '')); else im.appendChild(el('span', 'noimg', FN_ICON[g.kind] || '★')); c.appendChild(im);
          var cap = el('figcaption'); cap.appendChild(el('b', '', x.name)); cap.appendChild(el('span', '', [x.rarity, x.set, x.src === 'b' ? 'Battle Pass' : x.src === 'f' ? 'Gratis' : x.src === 'p' ? 'Paket' : ''].filter(Boolean).join(' · '))); c.appendChild(cap);
          gr.appendChild(c);
        });
        sec.appendChild(gr); grid.appendChild(sec);
      });
    }
    if (sk.groups.length > 1) {
      [['', 'Alles']].concat(sk.groups.map(function (g) { return [g.kind, g.name]; })).forEach(function (k) {
        var b = el('button', 'chip' + (k[0] ? '' : ' on'), k[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(!k[0]));
        b.addEventListener('click', function () { curK = k[0]; Array.prototype.forEach.call(bar.children, function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); paint(); });
        bar.appendChild(b);
      });
      wrap.appendChild(bar);
    }
    paint(); wrap.appendChild(grid);
    wrap.appendChild(el('p', 'muted val-note', 'Bilder und Namen: Fortnite-API (fortnite-api.com). Fortnite ist eine Marke von Epic Games.'));
    return wrap;
  }
  // state: ok | none | setup | private | error | loading
  function renderFortnite(f, state, sk) {
    var ok = state === 'ok' && f, skins = sk === 'loading' ? emptyPage('', 'Skins werden geladen …') : fnSkins(sk), n = sk && sk.count ? sk.count : 0;
    var link = $('fnLink'); link.hidden = true; if (f && safe(f.url)) { link.href = f.url; link.hidden = false; }
    var empty = {
      none: ['Kein Epic-Konto verknüpft', view.mine ? 'Verknüpfe deinen Epic-Anzeigenamen, dann erscheinen Siege, K/D und Spielzeit aus Fortnite.' : 'Hier ist noch kein Fortnite-Konto hinterlegt.', editLink('Epic-Konto verknüpfen', 'g:fortnite/konto')],
      setup: ['Fortnite-Statistik folgt', 'Die Live-Daten für Fortnite sind noch nicht eingerichtet. Skins funktionieren schon.'],
      'private': ['Statistik ist privat', view.mine ? 'Fortnite zeigt deine Statistik nur, wenn sie öffentlich ist: im Spiel Einstellungen (Zahnrad) → „Konto und Privatsphäre“ → „Auf der Karriere-Bestenliste anzeigen“ auf „An“ stellen. Danach im Editor „Jetzt aktualisieren“.' : 'Die Fortnite-Statistik dieses Kontos ist nicht öffentlich.', editLink('Konto & Stats öffnen', 'g:fortnite/konto')],
      error: ['Fortnite-Daten sind gerade nicht verfügbar', f && f.message ? f.message : 'Bitte später noch einmal vorbeischauen.'],
      loading: ['', 'Fortnite-Daten werden geladen …']
    }[ok ? 'x' : state] || ['', ''];
    var pages = [{ id: 'over', title: 'Überblick', node: ok ? fnOverview(f) : emptyPage(empty[0], empty[1], empty[2]) }];
    var worth = sk && sk !== 'loading' && view.showValue !== false ? fnWorth(sk) : null;   // Wert nur, wenn freigegeben
    if (worth) pages[0].node.appendChild(worth);
    if (!skins && view.mine && !view.demo) skins = emptyPage('Noch keine Skins ausgewählt', 'Wähle im Editor Outfits, Spitzhacken, Rücken-Accessoires, Hängegleiter, Emotes und Lackierungen aus, die du besitzt.', editLink('Skins auswählen', 'g:fortnite/skins'));
    pages.push({ id: 'skins', title: 'Skins', node: skins, count: n || null });
    setPages('fnTabs', 'fnPages', pages);
    var o = ok && (f.lifetime || {}).overall;
    $('pkFn').textContent = o ? nf.format(o.wins) + ' Siege · K/D ' + num(o.kd, 2) : n ? n + ' Skins' : 'Battle Royale';
    // Figur: der Anzeige-Skin (Editor, layout.g.fn.skin), sonst das erste gewaehlte Outfit (grosses Bild), sonst das Symbol
    var outfit = sk && sk.groups ? (sk.groups.filter(function (g) { return g.kind === 'outfit'; })[0] || {}).items : null, want = (view.fnCfg || {}).skin;
    var o1 = outfit && ((want && outfit.filter(function (x) { return x.id === want; })[0]) || outfit[0]);
    var fig = $('figFn'), box = fig.closest('.fig'), big = o1 && o1.id ? 'https://fortnite-api.com/images/cosmetics/br/' + String(o1.id).toLowerCase() + '/featured.png' : '';
    $('figFnName').querySelector('b').textContent = o1 ? o1.name : f && f.name ? f.name : 'Fortnite';
    $('figFnName').querySelector('span').textContent = o1 ? ['Outfit', o1.rarity].filter(Boolean).join(' · ') : 'Battle Royale';
    // Hintergrund der Figur: Verlauf in der Farbe der Seltenheit bzw. Reihe
    if (o1 && o1.color) box.style.setProperty('--fr', o1.color); else box.style.removeProperty('--fr');
    if (!big) { fig.hidden = true; box.classList.remove('has-img'); fig.removeAttribute('src'); fig.removeAttribute('data-want'); return; }
    if (fig.getAttribute('data-want') === big) return;
    fig.setAttribute('data-want', big);
    // nicht jedes Outfit hat ein "featured"-Bild: dann das grosse, zuletzt das kleine Symbolbild
    var tries = [big, big.replace(/featured\.png$/, 'icon.png'), safe(o1.image)].filter(Boolean);
    fig.onload = function () { fig.hidden = false; box.classList.add('has-img'); };
    fig.onerror = function () { var nx = tries[tries.indexOf(fig.getAttribute('src')) + 1]; if (nx) { fig.src = nx; return; } fig.hidden = true; box.classList.remove('has-img'); };
    fig.src = big;
  }
  function paintFn(v) {
    if (!$('p-fn')) return;
    var list = v.fnList || [], i = Math.max(0, Math.min(v.fnSel || 0, list.length - 1)), c = list[i];
    if (c) renderFortnite(c.fn, c.state, v.fnSkins); else renderFortnite(null, v.fnState || 'none', v.fnSkins);
    accSwitch('fnAccs', list, i, function (n) { v.fnSel = n; paintFn(v); });
  }
  function paintSteam(v) {
    var list = v.steamList || [], i = Math.max(0, Math.min(v.steamSel || 0, list.length - 1)), c = list[i];
    if (c) renderSteam(c.steam, c.state, v.favs); else renderSteam(v.steam, v.steamState, v.favs);
    accSwitch('stAccs', list, i, function (n) { v.steamSel = n; paintSteam(v); });
  }

  // ---------- Konten: nur in der Leiste rechts (unter 1100 px unter der Buehne) ----------
  // accounts: [{ kind, handle, extra, in_sidebar, data }]; in_sidebar false = im Editor ausgeblendet
  function accBadge(k) { var b = el('span', 'acc-badge', k.short); b.style.setProperty('--c', k.color); b.setAttribute('aria-hidden', 'true'); return b; }
  function accActions(a, k, link) {
    var row = el('span', 'acc-act');
    if (link) { var l = ext(el('a', 'acc-ic', '↗'), link); l.title = 'Öffnen'; l.setAttribute('aria-label', k.name + ' öffnen'); row.appendChild(l); }
    if (a.masked) { var m = el('span', 'acc-ic acc-lock', '🔒'); m.title = 'Im öffentlichen Profil gekürzt'; row.appendChild(m); return row; }
    var c = el('button', 'acc-ic', '⧉'); c.type = 'button'; c.title = 'Kopieren'; c.setAttribute('aria-label', k.name + ' kopieren');
    c.addEventListener('click', function () {
      (navigator.clipboard ? navigator.clipboard.writeText(a.handle) : Promise.reject()).then(function () { if (FX.toast) FX.toast(k.name + ' kopiert'); c.textContent = '✓'; setTimeout(function () { c.textContent = '⧉'; }, 1600); }, function () {});
    });
    row.appendChild(c);
    return row;
  }
  function renderAccounts(list) {
    var GA = window.GAccounts, barList = $('accBarList'), empty = $('accBarEmpty');
    barList.textContent = ''; empty.textContent = '';
    list = (list || []).filter(function (a) { return GA && GA.kindOf(a) && a.in_sidebar !== false; });
    // nach Anbieter (Reihenfolge wie im Editor) und Konto-Nummer: Zweitkonten stehen direkt unter ihrem Hauptkonto
    var pos = function (a) { return GA.KINDS.indexOf(GA.kindOf(a)); };   // Reihenfolge innerhalb einer Art: profile.js (Hauptkonto zuerst)
    list = list.map(function (a, i) { return [a, i]; }).sort(function (a, b) { return (pos(a[0]) - pos(b[0])) || (a[1] - b[1]); }).map(function (x) { return x[0]; });
    var nr = 0;
    list.forEach(function (a, i) {
      var k = GA.kindOf(a), link = GA.link(a, a.data), sum = GA.summary(a, a.data), lab = GA.label(a);
      if (/^\d\. Konto$/.test(lab)) lab = '';   // Nummer ergibt sich aus der Reihenfolge
      var sub = i > 0 && GA.base(list[i - 1].kind) === GA.base(a.kind);   // weiteres Konto desselben Anbieters: eingerueckt, ohne Namen
      nr = sub ? nr + 1 : 1;
      var li = el('li', 'acc-row' + (sub ? ' acc-sub' : '')); li.style.setProperty('--c', k.color); li.appendChild(accBadge(k));
      var t = el('span', 'acc-t'), nm = el('b', '', sub ? lab || nr + '. Konto' : k.name);
      // eigener Name bzw. Spiel (HoYoverse) des Hauptkontos in der zweiten Zeile, damit der Anbieter nicht abgeschnitten wird
      t.appendChild(nm); t.appendChild(el('span', '', lab && !sub ? a.handle + ' · ' + lab : a.handle));
      var more = sum && sum !== a.handle ? sum : GA.base(a.kind) === 'discord' && a.data && a.data.name ? a.data.name : '';
      if (more) t.appendChild(el('small', 'acc-sum', more));
      li.appendChild(t); li.appendChild(accActions(a, k, link));
      barList.appendChild(li);
    });
    if (!list.length) empty.appendChild(emptyPage('', view.mine ? 'Verknüpfe Steam, Valorant, Minecraft, Discord, Konsolen und Kanäle. Sie erscheinen hier.' : 'Hier sind noch keine Konten hinterlegt.', editLink('Konten verknüpfen')));
    empty.hidden = !!list.length;
    $('konten').hidden = !list.length && !view.mine;
  }

  // ---------- Zusammen spielen: welche Spiele habe ich mit freigegebenen Profilen gemeinsam? (gp_games, profile.js) ----------
  // Spiele je Person: Steam-Bibliothek und -Lieblingsspiele, dazu Spiele mit eigenem Konto (Valorant, LoL, Minecraft).
  // Plattformen (Steam, Konsolen, Launcher, Discord) zaehlen extra: dort findet man sich, auch ohne gleiches Spiel.
  // Filter: Personen an/aus (mindestens zwei), bei drei und mehr "alle haben es" oder "mindestens zwei", Suche nach Namen.
  var ACC_GAMES = { valorant: 'Valorant', lol: 'League of Legends', minecraft: 'Minecraft', hoyoverse: 'HoYoverse-Spiele', roblox: 'Roblox' };
  var PLATFORMS = ['steam', 'discord', 'epic', 'xbox', 'playstation', 'nintendo', 'battlenet', 'ea', 'ubisoft', 'gog', 'rockstar'];
  var TEAM_MAX = 48;
  var team = { people: null, focus: null, sel: null, mode: 'all', q: '', more: false };
  var nkey = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9äöüß]+/g, ''); };
  // Konten-Arten ohne Zweitkonto-Endung, jede nur einmal
  function baseKinds(kinds) { var out = []; (kinds || []).forEach(function (k) { var b = String(k).replace(/-[2-5]$/, ''); if (out.indexOf(b) < 0) out.push(b); }); return out; }
  function teamGames(p) {
    // ausgeblendete Spiele (ohne.js): p.ohne liefert gp_games, fuer mich auch ohne das aus dem eigenen Profil
    if (window.Ohne) p = Ohne.person(p, p.me && view && view.mine ? view.ohne : p.ohne);
    var map = {};
    (p.library || []).forEach(function (g) { if (g && g.appid && g.name) map['s' + g.appid] = { key: 's' + g.appid, appid: g.appid, name: g.name, hours: g.hours || 0 }; });
    (p.favs || []).forEach(function (g) { var k = 's' + g.appid; map[k] = Object.assign(map[k] || { key: k, appid: g.appid, name: g.name, hours: null }, { fav: true }); });
    baseKinds(p.kinds).forEach(function (k) { if (ACC_GAMES[k]) map['a' + k] = { key: 'a' + k, kind: k, name: ACC_GAMES[k] }; });
    // eigene Reiter: Steam-Spiele ueber die appid, Launcher-Spiele ueber den Namen
    (p.custom || []).forEach(function (g) {
      if (!g || !g.name) return;
      // Launcher-Reiter: jedes Spiel einzeln (mit Steam-appid ueber die appid, sonst ueber den Namen)
      if (g.launcher || (g.games && g.games.length)) {
        (g.games || []).forEach(function (x) {
          if (!x || !x.n) return;
          var lk = x.a ? 's' + x.a : 'n' + nkey(x.n);
          map[lk] = Object.assign(map[lk] || { key: lk, appid: x.a || null, name: x.n, hours: null }, { hours: (map[lk] && map[lk].hours) || (x.h != null ? +x.h : null) });
        });
        return;
      }
      var k = g.appid ? 's' + g.appid : 'n' + nkey(g.name);
      map[k] = Object.assign(map[k] || { key: k, appid: g.appid || null, name: g.name, hours: null }, { hours: (map[k] && map[k].hours) || (g.hours != null ? +g.hours : null) });
    });
    return map;
  }
  // Start-Auswahl: ich und das gerade gezeigte Profil; beim eigenen Profil ich und alle anderen
  function teamDefault() {
    var others = team.people.filter(function (p) { return !p.me; }), sel = {};
    team.people.forEach(function (p) { if (p.me) sel[p.id] = 1; });
    if (team.focus && others.some(function (p) { return p.id === team.focus; })) sel[team.focus] = 1;
    else others.forEach(function (p) { sel[p.id] = 1; });
    team.sel = sel; team.mode = Object.keys(sel).length > 2 ? 'some' : 'all'; team.more = false;
  }
  function who(p) { return p.me ? 'Du' : p.name; }
  function avs(owners) {
    var span = el('span', 'team-avs');
    owners.forEach(function (o) {
      var a = avatar(o.p);
      a.title = who(o.p) + (o.hours ? ' · ' + fmtH(o.hours) : '') + (o.fav ? ' · Lieblingsspiel' : '');
      span.appendChild(a);
    });
    return span;
  }
  function renderTeam() {
    var box = $('team'), pk = $('pkTeam'); box.textContent = '';
    if (team.people === false && !view.demo) { pk.textContent = 'Mit Freunden'; box.appendChild(emptyPage('', 'Gemeinsame Spiele konnten gerade nicht geladen werden. Bitte später nochmal.')); return; }
    if (view.demo || !team.people) {
      pk.textContent = 'Mit Freunden';
      box.appendChild(emptyPage('Gemeinsame Spiele finden', view.demo
        ? 'Melde dich an: Dann siehst du, welche Spiele du mit deinen Freunden gemeinsam hast, und filterst nach Personen.'
        : 'Gemeinsame Spiele werden geladen …', view.demo ? ['Anmelden', function () { $('anmelden').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' }); }] : null));
      return;
    }
    var people = team.people, others = people.filter(function (p) { return !p.me; });
    if (!others.length) {
      pk.textContent = 'Mit Freunden';
      box.appendChild(emptyPage('Noch niemand zum Vergleichen', 'Sobald Freunde ihr Gaming-Profil für dich freigeben, siehst du hier, welche Spiele ihr gemeinsam habt. Freunde fügst du in der Wunschliste hinzu.', ['Freunde in der Wunschliste', '../wunschliste/']));
      return;
    }
    if (!team.sel) teamDefault();
    var chosen = people.filter(function (p) { return team.sel[p.id]; }), n = chosen.length;

    // Filterleiste: Personen, Modus, Suche
    var bar = el('div', 'team-filter');
    var ppl = el('div', 'team-people hscroll'); ppl.setAttribute('role', 'group'); ppl.setAttribute('aria-label', 'Mit wem vergleichen?');
    people.forEach(function (p) {
      var on = !!team.sel[p.id], b = el('button', 'pchip' + (on ? ' on' : '')); b.type = 'button'; b.setAttribute('aria-pressed', String(on));
      b.appendChild(avatar(p)); b.appendChild(el('span', '', p.me ? 'Ich' : p.name));
      b.addEventListener('click', function () { if (team.sel[p.id]) delete team.sel[p.id]; else team.sel[p.id] = 1; team.more = false; renderTeam(); });
      ppl.appendChild(b);
    });
    bar.appendChild(ppl);
    var tools = el('div', 'team-tools');
    if (n > 2) {
      var seg = el('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Wer muss das Spiel haben?');
      [['all', 'Alle haben es'], ['some', 'Mindestens zwei']].forEach(function (m) {
        var b = el('button', team.mode === m[0] ? 'on' : '', m[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(team.mode === m[0]));
        b.addEventListener('click', function () { team.mode = m[0]; team.more = false; renderTeam(); });
        seg.appendChild(b);
      });
      tools.appendChild(seg);
    }
    var q = el('input', 'team-q'); q.type = 'search'; q.placeholder = 'Spiel suchen'; q.value = team.q; q.setAttribute('aria-label', 'Gemeinsame Spiele durchsuchen');
    tools.appendChild(q); bar.appendChild(tools); box.appendChild(bar);
    var out = el('div', 'team-out'); box.appendChild(out);
    q.addEventListener('input', function () { team.q = q.value; team.more = false; paint(); });

    function paint() {
      out.textContent = '';
      if (n < 2) { pk.textContent = 'Mit Freunden'; out.appendChild(emptyPage('', 'Wähle mindestens zwei Personen, dann erscheinen eure gemeinsamen Spiele.')); return; }
      var need = team.mode === 'all' || n === 2 ? n : 2, all = {}, plats = {};
      chosen.forEach(function (p) {
        var g = teamGames(p);
        Object.keys(g).forEach(function (k) { (all[k] = all[k] || { game: g[k], owners: [] }).owners.push({ p: p, hours: g[k].hours, fav: g[k].fav }); });
        baseKinds(p.kinds).forEach(function (k) { if (PLATFORMS.indexOf(k) >= 0) (plats[k] = plats[k] || []).push({ p: p }); });
      });
      var needle = team.q.trim().toLowerCase();
      var list = Object.keys(all).map(function (k) { return all[k]; }).filter(function (x) { return x.owners.length >= need && (!needle || x.game.name.toLowerCase().indexOf(needle) >= 0); });
      var sumH = function (x) { return x.owners.reduce(function (a, o) { return a + (o.hours || 0); }, 0); };
      var favs = function (x) { return x.owners.filter(function (o) { return o.fav; }).length; };
      list.sort(function (a, b) { return b.owners.length - a.owners.length || favs(b) - favs(a) || sumH(b) - sumH(a) || a.game.name.localeCompare(b.game.name, 'de'); });
      pk.textContent = list.length ? list.length + (list.length === 1 ? ' gemeinsames Spiel' : ' gemeinsame Spiele') : 'Mit Freunden';

      // Plattformen, auf denen sich die Gewaehlten finden
      var GA = window.GAccounts, pl = PLATFORMS.filter(function (k) { return plats[k] && plats[k].length >= need && GA && GA.BY[k]; });
      if (pl.length) {
        var pr = el('div', 'team-plats'); pr.appendChild(el('span', 'muted', 'Gemeinsam auf'));
        pl.forEach(function (k) {
          var d = GA.BY[k], c = el('span', 'team-plat'); c.style.setProperty('--c', d.color);
          c.appendChild(accBadge(d)); c.appendChild(el('b', '', d.name)); c.appendChild(avs(plats[k])); pr.appendChild(c);
        });
        out.appendChild(pr);
      }

      if (!list.length) {
        out.appendChild(emptyPage('', needle ? 'Kein gemeinsames Spiel passt zu „' + team.q.trim() + '“.' : need === n && n > 2 ? 'Kein Spiel haben alle Gewählten. Mit „Mindestens zwei“ oder weniger Personen findest du mehr.' : 'Noch kein gemeinsames Spiel gefunden.'));
      } else {
        var ul = el('ul', 'team-list');
        list.slice(0, team.more ? list.length : TEAM_MAX).forEach(function (x) {
          var g = x.game, li = el('li', 'team-row'), a = g.appid ? ext(el('a', 'team-game'), 'https://store.steampowered.com/app/' + g.appid) : el('div', 'team-game');
          if (g.appid) a.appendChild(img(header(g.appid), 'team-im', ''));
          else { var k = GA && GA.BY[g.kind], ph = el('span', 'team-im team-ph'); if (k) { ph.style.setProperty('--c', k.color); ph.textContent = k.short; } else ph.textContent = g.name.slice(0, 2).toUpperCase(); a.appendChild(ph); }
          var t = el('span', 'team-t'); t.appendChild(el('b', '', g.name));
          var line = x.owners.map(function (o) { return who(o.p) + (o.hours ? ' ' + fmtH(o.hours) : '') + (o.fav ? ' ★' : ''); }).join(' · ');
          t.appendChild(el('span', '', x.owners.length < n ? x.owners.length + ' von ' + n + ': ' + line : line));
          a.appendChild(t); li.appendChild(a); li.appendChild(avs(x.owners)); ul.appendChild(li);
        });
        out.appendChild(ul);
        if (!team.more && list.length > TEAM_MAX) {
          var mb = el('button', 'btn ghost small', 'Alle ' + list.length + ' zeigen'); mb.type = 'button';
          mb.addEventListener('click', function () { team.more = true; paint(); }); out.appendChild(mb);
        }
      }
      // Hinweis, wenn von jemandem die Steam-Bibliothek fehlt (nicht verknuepft, nicht oeffentlich oder noch nicht geladen)
      var noLib = chosen.filter(function (p) { return !(p.library || []).length; });
      if (noLib.length) out.appendChild(el('p', 'muted small team-note', 'Ohne Steam-Bibliothek: ' + noLib.map(who).join(', ') + '. Dort zählen nur Lieblingsspiele und Konten wie Valorant oder Minecraft' +
        (noLib.some(function (p) { return p.has_steam; }) ? ' (bei verknüpftem Steam: auf Steam die Spieldetails öffentlich stellen).' : '.')));
    }
    paint();
  }
  // people: Ergebnis von gp_games (undefined = unveraendert); focus: gerade gezeigtes Profil, wird beim Wechsel mit ausgewaehlt
  function setTeam(people, focus) {
    if (people !== undefined) team.people = people;
    if (focus !== undefined && focus !== team.focus) { team.focus = focus; team.sel = null; }
    if (team.sel && team.people) Object.keys(team.sel).forEach(function (id) { if (!team.people.some(function (p) { return p.id === id; })) delete team.sel[id]; });
    renderTeam();
  }

  // ---------- Discord-Abschnitt unter der Buehne (Server-Einladung des Profils, im Beispiel der eigene Server) ----------
  function renderDiscord(d, demo) {
    var sec = $('discord'), box = $('dcStats'), link = $('discordLink');
    box.textContent = ''; box.hidden = true;
    if (!demo && !(d && d.code)) { sec.hidden = true; return; }
    sec.hidden = false;
    $('dcText').textContent = demo
      ? 'Mit mir zocken, Fragen stellen, Neuigkeiten zum Server: alles läuft über meinen Discord. Hilfe zur Wunschliste gibt es dort ebenfalls.'
      : (view.mine ? 'Dein Discord-Server' : 'Discord-Server von ' + (view.owner ? view.owner.name : '')) + (d.name ? ': ' + d.name + '.' : '.');
    link.href = demo ? 'https://discord.gg/' + DISCORD_INVITE : 'https://discord.gg/' + d.code;
    var fill = function (x) {
      if (!x || !x.members) return;
      var on = el('span', 'on'), all = el('span', 'all'), onN = el('b'), allN = el('b');
      on.appendChild(el('i', 'ping pulse')); on.appendChild(onN); on.appendChild(document.createTextNode(' online'));
      all.appendChild(allN); all.appendChild(document.createTextNode(' Mitglieder'));
      box.appendChild(on); box.appendChild(all); box.hidden = false;
      onN.textContent = nf.format(x.online || 0); allN.textContent = nf.format(x.members);
    };
    if (demo) getJson('https://discord.com/api/v10/invites/' + DISCORD_INVITE + '?with_counts=true').then(function (x) { fill({ members: x.approximate_member_count, online: x.approximate_presence_count }); }).catch(function () {});
    else fill(d);
  }

  // ---------- Alles zeichnen ----------
  // v: { demo, mine, owner{name,avatar,color}, tagline, agent{ id, n, p }, val, valState, valSkins, steam, steamState, favs,
  //      pioneer, mcSkins[{id,name,src,model}], mcActive, mcName, server, accounts, discord }
  //      dazu (profile.js): valList/steamList [{ label, val|steam, state }] fuer Zweitkonten, heroGames fuer die Steam-Figur,
  //      showValue (Wert der Konten freigegeben), tabs [{ key, title, sub, color }], badge (Hinweis oben auf der Buehne),
  //      custom (eigene Reiter), statsPick, sections, tier (Statistik und eigene Reiter zeichnet extra.js),
  //      fnList [{ label, fn, state }], fnSkins (FnCat.resolve), fnCfg { mode, win }, tiles { val: [...], fn: [...] } (layout.g)
  function defaultTabs() { return ['val', 'steam', 'mc', 'stats', 'team'].map(function (k) { return { key: k, title: TITLES[k][0], sub: TITLES[k][1] }; }); }
  function render(v) {
    view = v;
    document.body.classList.toggle('is-demo', !!v.demo);
    $('meTag').textContent = v.demo ? 'Beispiel' : v.owner ? v.owner.name : 'Gaming';
    // Skons-Kosmetik am Namen und Profilbild des gezeigten Profils (shared/skons.js)
    if (!v.demo && v.owner && v.owner.id) { $('meTag').setAttribute('data-sks-name', v.owner.id); } else $('meTag').removeAttribute('data-sks-name');
    // Eigenes Profilbild im Kopf statt des Minecraft-Gesichts
    var face = $('face'), pic = $('facePic'), usePic = !v.demo && hasPic(v.owner);
    if (usePic && !pic) { pic = el('img', 'face me-face me-photo'); pic.id = 'facePic'; pic.alt = ''; face.parentNode.insertBefore(pic, face); }
    if (pic) { pic.hidden = !usePic; if (usePic && pic.getAttribute('src') !== v.owner.avatar_url) pic.src = v.owner.avatar_url; }
    face.hidden = usePic;
    [face, pic].forEach(function (x) { if (!x) return; if (!v.demo && v.owner && v.owner.id) x.setAttribute('data-sks-av', v.owner.id); else x.removeAttribute('data-sks-av'); });
    $('meLead').textContent = v.tagline || (v.demo ? 'So sieht ein Gaming-Profil aus: Taktik-Shooter, Fabrikbau und ein eigener Minecraft-Server.' : v.mine ? 'Dein Gaming-Profil. Wähl ein Spiel und schau, wie es gerade läuft.' : 'Wähl ein Spiel und schau, wie es gerade läuft.');
    var badge = $('viewBadge'); badge.hidden = !v.badge; badge.textContent = v.badge || '';
    setAgent(v.agent);
    paintVal(v);
    paintFn(v);
    paintSteam(v);
    pioneer.options(v.heroGames || []);
    pioneer.select(v.pioneer || VOID[0]);
    paintMc(v);
    renderServer(v.server);
    renderAccounts(v.accounts);
    renderTeam();
    renderDiscord(v.discord, v.demo);
    if (Gaming.extra) Gaming.extra(v);   // Statistik und eigene Reiter (extra.js); legt die Ansichten der eigenen Reiter an
    // v.tabs: Schluessel ('val', 'c-<id>' ...) oder fertige Eintraege; eigene Reiter liefert extra.js (Gaming.customTabs)
    var tl = v.tabs && v.tabs.length ? v.tabs.map(function (k) {
      if (typeof k !== 'string') return k;
      if (TITLES[k]) return { key: k, title: TITLES[k][0], sub: TITLES[k][1] };
      return (Gaming.customTabs || []).filter(function (t) { return t.key === k; })[0];
    }).filter(Boolean) : [];
    setTabs(tl.length ? tl : defaultTabs());
    var p = panel(cur); if (p) countUp(p);
  }

  // Beispiel ohne Anmeldung: Erics Daten aus dem Deploy (bisherige Ansicht), abgedunkelt mit "Beispiel"
  function demo() {
    var base = { demo: true, mine: false, owner: { name: 'Skeison' }, valState: 'loading', valSkins: 'loading', steamState: 'loading', favs: [], pioneer: VOID[0], custom: [],
      mcSkins: [{ id: 'skeison', name: 'Skeison', src: '../skin/skeison.png' }], mcName: 'Skeison', mcNames: ['Skeison'], server: { kind: 'cobblemon' },
      accounts: [{ kind: 'steam', handle: 'Skeison', extra: {}, data: null }, { kind: 'minecraft', handle: 'Skeison', extra: {} }, { kind: 'discord', handle: 'discord.gg/' + DISCORD_INVITE, extra: {} }] };
    render(base);
    Promise.all([
      getJson('../valorant.json', { cache: 'no-cache' }).catch(function () { return { error: true }; }),
      getJson('../valorant-skins.json', { cache: 'no-cache' }).catch(function () { return null; }),
      getJson('../steam.json', { cache: 'no-cache' }).catch(function () { return null; })
    ]).then(function (r) {
      var val = r[0], ok = val && !val.setup && val.riotId;
      base.val = ok ? val : null; base.valState = ok ? 'ok' : val && val.error ? 'error' : 'setup'; base.valSkins = r[1];
      base.steam = r[2]; base.steamState = r[2] ? 'ok' : 'demo';
      base.heroGames = r[2] && r[2].top ? r[2].top : [];
      if (r[2] && r[2].url) base.accounts[0] = { kind: 'steam', handle: r[2].steamId || 'Skeison', extra: {}, data: r[2] };
      if (ok) base.accounts.unshift({ kind: 'valorant', handle: val.riotId, extra: {}, data: val });
      if (view.demo) render(base);
    });
  }

  var Gaming = window.Gaming = { render: render, demo: demo, cobblemon: cobblemon, show: show, team: setTeam, setTabs: setTabs, onEdit: null, onMcSkin: null,
    pioneer: pioneer, extra: null, get current() { return cur; },
    // Bausteine fuer extra.js (Statistik, eigene Reiter, Ausstellung)
    u: { el: el, img: img, avatar: avatar, hasPic: hasPic, ext: ext, safe: safe, setPages: setPages, emptyPage: emptyPage, stat: stat, counter: counter, countUp: countUp, fmtH: fmtH,
      header: header, eur: eur, valueBox: valueBox, nf: nf, num: num, when: when, editLink: editLink, calm: calm, getJson: getJson, accBadge: accBadge,
      DATA_BASE: DATA_BASE, view: function () { return view; }, onShow: onShow } };
  fromHash(false);
})();
