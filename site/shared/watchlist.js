// Watchlist: Checkliste fuer Film-/Serienreihen mit verwirrender Reihenfolge (Reiter "Watchlist" auf skeison.de/gruppen/).
// Daten der Reihen: shared/watchlist-daten/*.json (erzeugt von tools/watchlist-daten.mjs, Quellen in QUELLEN.md).
// Gespeichert wird nur, was jemand gesehen hat: angemeldet in public.watchlist_gesehen (supabase/watchlist.sql, nur
// eigener Zugriff), ohne Anmeldung in localStorage. Beim Anmelden werden lokale Haekchen ins Konto uebernommen.
//
//   var w = Watchlist.mount(el, {
//     planen: function (pre) {}   "Filmabend planen": pre = { title, note } (Seite oeffnet z. B. den Termin-Dialog des Kalenders)
//   });
//   w.reload(); w.open(reiheId); w.home(); w.destroy();
//
// Uebersicht (Dashboard) im grauen Stil der Hauptseite; die Detailansicht einer Reihe traegt das Theme der Reihe
// (Akzentfarben, Hintergrund), das Grundgeruest bleibt Skeison-schwarz. Alle Fenster sind Popups (Handy: Blatt von unten);
// Klick daneben schliesst nur, wenn Druecken UND Loslassen auf dem Hintergrund waren.
(function () {
  'use strict';
  var BASE = (function () { var s = document.currentScript; return s ? new URL('watchlist-daten/', s.src).href : '../shared/watchlist-daten/'; })();
  var LOCAL = 'skeison-watchlist-v1', PREFS = 'skeison-watchlist-ansicht', MARK = '@reihe', TABLE = 'watchlist_gesehen';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(sel, el) { return (el || document).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function toast(t) { if (window.FX && FX.toast) return FX.toast(t); var d = document.createElement('div'); d.className = 'wl-toast'; d.setAttribute('role', 'status'); d.textContent = t; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 2600); }
  function user() { return window.Api && Api.user ? Api.user : null; }
  function readJson(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function writeJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function hex(c) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#ffcb05'; }
  // dunkle Schrift auf hellen Farben, sonst weiss (Kuerzel im Kreis)
  function onColor(c) {
    c = hex(c); var r = parseInt(c.substr(1, 2), 16), g = parseInt(c.substr(3, 2), 16), b = parseInt(c.substr(5, 2), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#141410' : '#ffffff';
  }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : b); }
  function fmtDate(iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }); }
  function jahr(e) { return e.erscheinungsjahr || +String(e.erschienen).slice(0, 4); }

  // ---------------------------------------------------------------- Daten der Reihen
  var cache = {}, indexP = null;
  function loadIndex() {
    if (!indexP) indexP = fetch(BASE + 'index.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('index'); return r.json(); })
      .catch(function (e) { indexP = null; throw e; });
    return indexP;
  }
  function loadReihe(id) {
    if (!cache[id]) cache[id] = fetch(BASE + encodeURIComponent(id) + '.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('reihe'); return r.json(); })
      .then(function (r) { r.byId = {}; r.subs = {}; r.eintraege.forEach(function (e) { r.byId[e.id] = e; }); r.unterreihen.forEach(function (u) { r.subs[u.id] = u; }); return r; })
      .catch(function (e) { delete cache[id]; throw e; });
    return cache[id];
  }
  function titel(e) { return e.titel + (e.staffel ? ' · Staffel ' + e.staffel : ''); }
  function typName(e) { return e.typ === 'film' ? 'Film' : e.typ === 'special' ? 'Special' : 'Serie'; }
  function ordered(r, modus) {
    var key = modus === 'release' ? 'release_pos' : 'chrono_pos';
    return r.eintraege.slice().sort(function (a, b) {
      var x = a[key], y = b[key];
      if (x == null && y == null) return a.release_pos - b.release_pos;
      if (x == null) return 1; if (y == null) return -1;
      return x - y;
    });
  }
  // Abschnitt einer Zeile: chronologisch die Aera, nach Erscheinung die Phase bzw. das Jahrzehnt
  function section(e, modus) {
    if (modus === 'release') return e.erscheinung_gruppe || (Math.floor(jahr(e) / 10) * 10) + 'er';
    return e.chrono_pos == null ? 'Ohne feste Einordnung' : e.aera;
  }

  // ---------------------------------------------------------------- Speicher (Konto oder Browser)
  // rows: [{ reihe, eintrag_id, gesehen_am }]
  var store = {
    load: function () {
      if (!user()) return Promise.resolve(readJson(LOCAL, []));
      return Api.get(TABLE, 'select=reihe,eintrag_id,gesehen_am&order=gesehen_am.asc&limit=5000').then(function (rows) {
        var local = readJson(LOCAL, []);
        if (!local.length) return rows;
        // lokale Haekchen (ohne Anmeldung gesetzt) einmalig ins Konto uebernehmen
        var have = {}; rows.forEach(function (x) { have[x.reihe + '/' + x.eintrag_id] = 1; });
        var neu = local.filter(function (x) { return !have[x.reihe + '/' + x.eintrag_id]; }).map(function (x) { return { reihe: x.reihe, eintrag_id: x.eintrag_id, gesehen_am: x.gesehen_am }; });
        if (!neu.length) { localStorage.removeItem(LOCAL); return rows; }
        return Api.insert(TABLE, neu).then(function () {
          localStorage.removeItem(LOCAL); toast('Deine Häkchen aus diesem Browser sind jetzt in deinem Konto ✓');
          return rows.concat(neu);
        }, function () { return rows; });
      });
    },
    add: function (reihe, id, at) {
      var row = { reihe: reihe, eintrag_id: id, gesehen_am: at || new Date().toISOString() };
      if (!user()) { var l = readJson(LOCAL, []).filter(function (x) { return !(x.reihe === reihe && x.eintrag_id === id); }); l.push(row); writeJson(LOCAL, l); return Promise.resolve(row); }
      return Api.insert(TABLE, [row]).then(function () { return row; }, function (e) { if (e && (e.status === 409 || /23505|duplicate/.test(e.code || ''))) return row; throw e; });
    },
    remove: function (reihe, ids) {
      if (!user()) { writeJson(LOCAL, readJson(LOCAL, []).filter(function (x) { return !(x.reihe === reihe && (!ids || ids.indexOf(x.eintrag_id) >= 0)); })); return Promise.resolve(); }
      var f = 'reihe=eq.' + encodeURIComponent(reihe) + (ids ? '&eintrag_id=in.(' + ids.map(function (i) { return '"' + i + '"'; }).join(',') + ')' : '');
      return Api.remove(TABLE, f);
    }
  };

  // ---------------------------------------------------------------- Popups
  var openDlgs = [];
  function popup(html, opts) {
    opts = opts || {};
    var d = document.createElement('dialog');
    d.className = 'wl-dlg' + (opts.small ? ' small' : '') + (opts.cls ? ' ' + opts.cls : '');
    if (opts.style) d.setAttribute('style', opts.style);
    d.innerHTML = '<div class="wl-dlg-in">' + html + '</div>';
    document.body.appendChild(d);
    var downOn = false;
    d.addEventListener('pointerdown', function (e) { downOn = e.target === d; });
    d.addEventListener('click', function (e) {
      if (e.target.closest('[data-w-close]')) { e.preventDefault(); d.close(); return; }
      var bg = downOn && e.target === d; downOn = false;
      if (bg) d.close();
    });
    d.addEventListener('close', function () { openDlgs = openDlgs.filter(function (x) { return x !== d; }); d.remove(); if (opts.onClose) opts.onClose(); });
    d.showModal();
    openDlgs.push(d);
    return d;
  }
  function head(eyebrow, title) {
    return '<div class="wl-dh"><div>' + (eyebrow ? '<p class="wl-eyebrow">' + eyebrow + '</p>' : '') + '<h2>' + title + '</h2></div>' +
      '<button type="button" class="wl-x" data-w-close aria-label="Schließen">✕</button></div>';
  }

  // ---------------------------------------------------------------- Symbole (eigene Kreise mit Kuerzel, keine Logos)
  function themeStyle(t) {
    return '--a1:' + hex(t.akzent) + ';--a2:' + hex(t.akzent2) + ';--on-a1:' + onColor(t.akzent) + ';--hinter:' + (t.hinter || '#0a0a0b');
  }
  function reiheSym(r, cls) {
    var t = r.theme || {};
    return '<span class="wl-sym ' + (cls || '') + '" aria-hidden="true" style="--s1:' + hex(t.akzent) + ';--s2:' + hex(t.akzent2) + ';color:' + onColor(t.akzent) + '">' + esc(r.kuerzel || r.kurz.slice(0, 2)) + '</span>';
  }
  function subSym(r, u, cls) {
    return '<span class="wl-sym ' + (cls || '') + '" aria-hidden="true" style="--s1:' + hex(r.theme.akzent) + ';--s2:' + hex(u.farbe) + ';color:' + onColor(u.farbe) + '">' + esc(u.kuerzel) + '</span>';
  }
  function ring(p, c, size) {
    size = size || 56; var r = size / 2 - 5, u = 2 * Math.PI * r, off = u * (1 - p);
    return '<svg class="wl-ring" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="currentColor" stroke-opacity=".16" stroke-width="6"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + c + '" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + u.toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' +
      '<text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" fill="currentColor" font-size="' + Math.round(size / 4.2) + '" font-weight="800">' + Math.round(p * 100) + '%</text></svg>';
  }

  // ---------------------------------------------------------------- Baustein
  function mount(el, opts) {
    opts = opts || {};
    var st = { alive: true, index: null, rows: [], seen: {}, mine: [], view: 'home', reihe: null, prefs: readJson(PREFS, {}), seq: 0, err: null };
    el.classList.add('wl');

    function rebuild() {
      st.seen = {}; var mine = {};
      st.rows.forEach(function (x) {
        if (x.eintrag_id === MARK) { mine[x.reihe] = mine[x.reihe] || x.gesehen_am; return; }
        (st.seen[x.reihe] = st.seen[x.reihe] || {})[x.eintrag_id] = x.gesehen_am;
        if (!mine[x.reihe]) mine[x.reihe] = x.gesehen_am;   // wer etwas abhakt, hat die Reihe auch in "Meine Reihen"
      });
      st.mine = Object.keys(mine).filter(function (id) { return st.index && st.index.reihen.some(function (r) { return r.id === id; }); })
        .sort(function (a, b) { return String(mine[a]).localeCompare(String(mine[b])); });
    }
    function reload() {
      var my = ++st.seq;
      el.setAttribute('aria-busy', 'true');
      return Promise.all([loadIndex(), store.load()]).then(function (x) {
        if (my !== st.seq || !st.alive) return;
        st.index = x[0]; st.rows = x[1] || []; st.err = null; rebuild();
        return Promise.all(st.mine.map(function (id) { return ensure(id).catch(function () { return null; }); }));
      }).then(function () { if (my === st.seq && st.alive) render(); }, function (e) {
        if (my !== st.seq || !st.alive) return;
        st.err = e; el.removeAttribute('aria-busy');
        el.innerHTML = '<div class="wl-dash"><p class="wl-muted">Die Watchlist konnte nicht geladen werden. <button type="button" class="wl-linkbtn" data-w="retry">Nochmal versuchen</button></p></div>';
      });
    }
    // geladene Reihen synchron lesen (nach reload() alle aus "Meine Reihen" im Cache)
    var sync = {};
    function getR(id) { return sync[id] || null; }
    function ensure(id) { return loadReihe(id).then(function (r) { sync[id] = r; return r; }); }

    function stats(r) {
      var s = st.seen[r.id] || {}, all = r.eintraege, haupt = all.filter(function (e) { return !e.optional; });
      var done = all.filter(function (e) { return s[e.id]; });
      return { total: all.length, done: done.length, haupt: haupt.length, hauptDone: haupt.filter(function (e) { return s[e.id]; }).length,
        filme: done.filter(function (e) { return e.typ === 'film'; }).length, staffeln: done.filter(function (e) { return e.typ !== 'film'; }).length,
        min: done.reduce(function (n, e) { return n + (e.laufzeit_min || 0); }, 0) };
    }
    function modus(r) { var p = st.prefs[r.id] || {}; return p.modus || r.standard || 'chrono'; }
    function nextOf(r) {
      var s = st.seen[r.id] || {}, list = ordered(r, r.standard === 'release' ? 'release' : 'chrono');
      return list.filter(function (e) { return !s[e.id] && !e.optional && (r.standard === 'release' || e.chrono_pos != null); })[0] ||
        list.filter(function (e) { return !s[e.id]; })[0] || null;
    }

    // ------------------------------------------------ Uebersicht (Dashboard)
    function renderHome() {
      var rs = st.mine.map(getR).filter(Boolean);
      var tot = { done: 0, total: 0, filme: 0, staffeln: 0, min: 0, fertig: 0 };
      rs.forEach(function (r) { var s = stats(r); tot.done += s.done; tot.total += s.total; tot.filme += s.filme; tot.staffeln += s.staffeln; tot.min += s.min; if (s.haupt && s.hauptDone === s.haupt) tot.fertig++; });
      var last = [];
      rs.forEach(function (r) { var s = st.seen[r.id] || {}; Object.keys(s).forEach(function (id) { if (r.byId[id]) last.push({ r: r, e: r.byId[id], at: s[id] }); }); });
      last.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
      var std = Math.round(tot.min / 6) / 10;
      var h = '<div class="wl-dash">' +
        '<div class="wl-top"><div><p class="wl-eyebrow">Watchlist</p><h2>Meine Reihen</h2>' +
        '<p class="wl-muted wl-sub">Reihen in der richtigen Reihenfolge abhaken. ' + (user() ? 'Nur du siehst deine Häkchen.' : 'Ohne Anmeldung bleiben die Häkchen in diesem Browser.') + '</p></div>' +
        '<button type="button" class="wl-btn" data-w="add">+ Reihe hinzufügen</button></div>';
      if (!rs.length) {
        h += '<div class="wl-empty"><span class="wl-empty-ico" aria-hidden="true">🎬</span><div><b>Noch keine Reihe ausgewählt</b>' +
          '<p class="wl-muted">MCU, Star Wars, X-Men, Harry Potter oder Mittelerde: Wähle eine Reihe und sieh, in welcher Reihenfolge du schauen kannst.</p></div>' +
          '<button type="button" class="wl-btn" data-w="add">Reihe auswählen</button></div></div>';
        return h;
      }
      h += '<div class="wl-stats" aria-label="Statistik">' +
        tile(tot.done, 'Titel gesehen', 'von ' + tot.total) +
        tile(tot.filme, tot.filme === 1 ? 'Film' : 'Filme', 'Kinofilme') +
        tile(tot.staffeln, tot.staffeln === 1 ? 'Staffel/Special' : 'Staffeln/Specials', 'Serien') +
        tile(tot.min ? 'ca. ' + String(std).replace('.', ',') : '–', 'Stunden', 'nur Filme, belegte Laufzeit') +
        tile(tot.fertig, tot.fertig === 1 ? 'Reihe durch' : 'Reihen durch', 'ohne optionale Titel') + '</div>';
      h += '<div class="wl-grid">';
      h += '<section class="wl-card wl-reihen"><h3>Fortschritt je Reihe</h3><div class="wl-tiles">' + rs.map(function (r) {
        var s = stats(r), nx = nextOf(r);
        return '<button type="button" class="wl-tile" data-w="open" data-id="' + esc(r.id) + '" style="' + themeStyle(r.theme) + '">' +
          '<span class="wl-tile-head">' + reiheSym(r) + '<span><b>' + esc(r.titel) + '</b><small>' + s.done + ' / ' + s.total + ' gesehen</small></span></span>' +
          '<span class="wl-tile-ring">' + ring(s.total ? s.done / s.total : 0, hex(r.theme.akzent)) + '</span>' +
          '<span class="wl-tile-bars"><span class="wl-mini"><i style="width:' + (s.haupt ? Math.round(100 * s.hauptDone / s.haupt) : 0) + '%"></i></span><small>Hauptgeschichte ' + s.hauptDone + '/' + s.haupt + '</small></span>' +
          '<span class="wl-tile-next">' + (nx ? 'Als Nächstes: <b>' + esc(titel(nx)) + '</b>' : '<b>Alles gesehen 🎉</b>') + '</span></button>';
      }).join('') + '</div></section>';
      h += '<section class="wl-card wl-next"><h3>Als Nächstes</h3>' + (rs.map(function (r) {
        var nx = nextOf(r); if (!nx) return '';
        var u = r.subs[nx.unterreihe];
        return '<div class="wl-nrow" style="' + themeStyle(r.theme) + '">' + subSym(r, u) +
          '<button type="button" class="wl-ntitle" data-w="info" data-r="' + esc(r.id) + '" data-id="' + esc(nx.id) + '"><b>' + esc(titel(nx)) + '</b><small>' + esc(r.kurz) + ' · ' + typName(nx) + ' · ' + jahr(nx) + '</small></button>' +
          '<span class="wl-nact"><button type="button" class="wl-btn ghost small" data-w="tick" data-r="' + esc(r.id) + '" data-id="' + esc(nx.id) + '" aria-label="' + esc(titel(nx)) + ' als gesehen markieren">✓ Gesehen</button>' +
          '<button type="button" class="wl-btn small" data-w="plan" data-r="' + esc(r.id) + '" data-id="' + esc(nx.id) + '">🍿 Filmabend planen</button></span></div>';
      }).join('') || '<p class="wl-muted">Alles gesehen. Zeit für eine neue Reihe?</p>') + '</section>';
      h += '<section class="wl-card wl-last"><h3>Zuletzt gesehen</h3>' + (last.length ? '<ul class="wl-lastlist">' + last.slice(0, 6).map(function (x) {
        return '<li>' + subSym(x.r, x.r.subs[x.e.unterreihe], 'sm') + '<button type="button" class="wl-ntitle" data-w="info" data-r="' + esc(x.r.id) + '" data-id="' + esc(x.e.id) + '"><b>' + esc(titel(x.e)) + '</b><small>' + esc(x.r.kurz) + ' · ' + fmtDate(x.at) + '</small></button></li>';
      }).join('') + '</ul>' : '<p class="wl-muted">Noch nichts abgehakt.</p>') + '</section>';
      return h + '</div></div>';
    }
    function tile(v, label, sub) { return '<div class="wl-stat"><b>' + esc(v) + '</b><span>' + esc(label) + '</span><small>' + esc(sub) + '</small></div>'; }

    // ------------------------------------------------ Detail einer Reihe
    function renderDetail(r) {
      var p = st.prefs[r.id] || {}, m = modus(r), f = p.filter || 'alle', hide = !!p.hideOpt, s = st.seen[r.id] || {}, sx = stats(r);
      var list = ordered(r, m).filter(function (e) {
        if (f === 'filme' && e.typ !== 'film') return false;
        if (f === 'serien' && e.typ === 'film') return false;
        return !(hide && e.optional);
      });
      var shown = list.length, shownDone = list.filter(function (e) { return s[e.id]; }).length;
      var h = '<div class="wl-detail wl-muster-' + esc(r.theme.muster || 'keins') + '" style="' + themeStyle(r.theme) + '">' +
        '<div class="wl-dtop"><button type="button" class="wl-back" data-w="home">← Übersicht</button>' +
        '<div class="wl-dtitle">' + reiheSym(r, 'lg') + '<div><p class="wl-eyebrow">Watchlist · ' + plural(r.eintraege.length, 'Titel', 'Titel') + '</p><h2>' + esc(r.titel) + '</h2><p class="wl-muted">' + esc(r.beschreibung) + '</p></div></div></div>' +
        '<div class="wl-prog"><div class="wl-bar" role="progressbar" aria-label="Fortschritt" aria-valuemin="0" aria-valuemax="' + shown + '" aria-valuenow="' + shownDone + '"><i style="width:' + (shown ? (100 * shownDone / shown).toFixed(1) : 0) + '%"></i></div>' +
        '<b>' + shownDone + ' / ' + shown + '</b><span class="wl-muted small">' + (shown !== sx.total ? 'in dieser Auswahl · ' + sx.done + ' / ' + sx.total + ' insgesamt' : 'gesehen') + '</span></div>' +
        '<div class="wl-tools">' +
        '<div class="wl-seg" role="group" aria-label="Reihenfolge">' + [['chrono', 'Chronologisch'], ['release', 'Erscheinung']].map(function (x) {
          return '<button type="button" data-w="modus" data-v="' + x[0] + '" aria-pressed="' + (m === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
        '<div class="wl-seg" role="group" aria-label="Filter">' + [['alle', 'Alle'], ['filme', 'Filme'], ['serien', 'Serien']].map(function (x) {
          return '<button type="button" data-w="filter" data-v="' + x[0] + '" aria-pressed="' + (f === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
        '<label class="wl-switch"><input type="checkbox" data-w="hideopt"' + (hide ? ' checked' : '') + '><span>Optionale ausblenden</span></label>' +
        '<span class="wl-tools-end"><button type="button" class="wl-btn ghost small" data-w="legende" aria-expanded="' + !!p.legende + '">🎨 Legende</button>' +
        '<button type="button" class="wl-btn ghost small danger" data-w="reset">Zurücksetzen</button></span></div>' +
        (p.legende ? '<ul class="wl-legend" aria-label="Unterreihen">' + r.unterreihen.map(function (u) { return '<li>' + subSym(r, u, 'sm') + esc(u.name) + '</li>'; }).join('') + '</ul>' : '') +
        '<details class="wl-hint"' + (m === 'chrono' && r.standard === 'release' ? ' open' : '') + '><summary>Zur Reihenfolge</summary><p>' + esc(r.hinweis) + '</p><p class="small">Stand ' + fmtDate(r.stand) + ' · Quellen je Titel im Info-Fenster.</p></details>';
      if (!list.length) h += '<p class="wl-muted wl-pad">Keine Titel in dieser Auswahl.</p>';
      var cur = null, open = false;
      list.forEach(function (e) {
        var sec = section(e, m);
        if (sec !== cur) {
          if (open) h += '</ol></section>';
          var inSec = list.filter(function (x) { return section(x, m) === sec; });
          h += '<section class="wl-sec"><h3>' + esc(sec) + '<small>' + inSec.filter(function (x) { return s[x.id]; }).length + ' / ' + inSec.length + '</small></h3><ol class="wl-rows">';
          cur = sec; open = true;
        }
        h += row(r, e, s[e.id], m);
      });
      if (open) h += '</ol></section>';
      return h + '</div>';
    }
    function row(r, e, seen, m) {
      var u = r.subs[e.unterreihe] || { farbe: r.theme.akzent, kuerzel: '?', name: '' };
      var pos = m === 'release' ? e.release_pos : e.chrono_pos;
      var meta = [];
      if (e.spielt) meta.push('spielt ' + e.spielt);
      meta.push('erschienen ' + jahr(e));
      if (e.laufzeit_min) meta.push(e.laufzeit_min + ' Min.');
      return '<li class="wl-row' + (seen ? ' seen' : '') + (e.optional ? ' opt' : '') + '" style="--sub:' + hex(u.farbe) + '">' +
        '<button type="button" class="wl-check" data-w="tick" data-r="' + esc(r.id) + '" data-id="' + esc(e.id) + '" aria-pressed="' + !!seen + '" aria-label="' + esc(titel(e)) + (seen ? ' gesehen' : ' nicht gesehen') + '"><span aria-hidden="true">✓</span></button>' +
        subSym(r, u) +
        '<button type="button" class="wl-rtitle" data-w="info" data-r="' + esc(r.id) + '" data-id="' + esc(e.id) + '"><b>' + (pos ? '<span class="wl-pos">' + pos + '</span>' : '') + esc(e.titel) +
        (e.staffel ? ' <span class="wl-st">Staffel ' + e.staffel + '</span>' : '') + '</b><small>' + esc(meta.join(' · ')) + '</small></button>' +
        '<span class="wl-tags"><span class="wl-tag ' + e.typ + '">' + typName(e) + '</span>' + (e.optional ? '<span class="wl-tag opt">optional</span>' : '') + '</span></li>';
    }

    function render() {
      if (!st.alive) return;
      el.removeAttribute('aria-busy');
      var y = window.scrollY;
      if (st.view === 'reihe' && st.reihe && getR(st.reihe)) el.innerHTML = renderDetail(getR(st.reihe));
      else { st.view = 'home'; el.innerHTML = renderHome(); }
      if (st.keepScroll) window.scrollTo({ top: y }); st.keepScroll = false;
      if (opts.onView) try { opts.onView(st.view, st.reihe); } catch (e) {}
    }

    // ------------------------------------------------ Aktionen
    function setPref(id, k, v) { var p = st.prefs[id] = st.prefs[id] || {}; p[k] = v; writeJson(PREFS, st.prefs); }
    function open(id) {
      return ensure(id).then(function () { st.view = 'reihe'; st.reihe = id; render(); window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 70) }); }, function () { toast('Die Reihe konnte nicht geladen werden.'); });
    }
    function home() { st.view = 'home'; st.reihe = null; render(); }
    function addMark(id) {
      if (st.mine.indexOf(id) >= 0) return Promise.resolve();
      return store.add(id, MARK).then(function (row) { st.rows.push(row); rebuild(); });
    }
    function tick(rid, id, force) {
      var r = getR(rid); if (!r || !r.byId[id]) return Promise.resolve();
      var was = !!(st.seen[rid] && st.seen[rid][id]), want = force == null ? !was : force;
      if (was === want) return Promise.resolve();
      var before = st.rows.slice();
      if (want) st.rows.push({ reihe: rid, eintrag_id: id, gesehen_am: new Date().toISOString() });
      else st.rows = st.rows.filter(function (x) { return !(x.reihe === rid && x.eintrag_id === id); });
      rebuild(); st.keepScroll = true; render(); refreshInfo(rid, id);
      return (want ? store.add(rid, id) : store.remove(rid, [id])).then(function () {
        if (want && st.mine.indexOf(rid) < 0) return addMark(rid);
      }, function () { st.rows = before; rebuild(); st.keepScroll = true; render(); refreshInfo(rid, id); toast('Speichern hat nicht geklappt. Bitte nochmal.'); });
    }
    function plan(rid, id) {
      var r = getR(rid), e = r && r.byId[id]; if (!e) return;
      var pre = { title: 'Filmabend: ' + titel(e), note: 'Watchlist ' + r.titel + ': ' + titel(e) + (e.laufzeit_min ? ' (' + e.laufzeit_min + ' Min.)' : '') };
      if (opts.planen) opts.planen(pre); else toast('Filmabend planen geht im Kalender.');
    }
    function addDialog() {
      var avail = st.index.reihen.filter(function (r) { return st.mine.indexOf(r.id) < 0; });
      var d = popup(head('Watchlist', 'Reihe hinzufügen') + (avail.length ? '<div class="wl-pick">' + avail.map(function (r) {
        return '<button type="button" class="wl-pickbtn" data-add="' + esc(r.id) + '" style="' + themeStyle(r.theme) + '">' + reiheSym(r, 'lg') +
          '<span><b>' + esc(r.titel) + '</b><small>' + esc(r.beschreibung) + '</small><small class="wl-cnt">' + plural(r.anzahl, 'Titel', 'Titel') + '</small></span></button>';
      }).join('') + '</div>' : '<p class="wl-muted">Du hast schon alle verfügbaren Reihen. Weitere folgen.</p>'), { small: true });
      d.addEventListener('click', function (e) {
        var b = e.target.closest('[data-add]'); if (!b) return;
        var id = b.getAttribute('data-add'); b.disabled = true;
        Promise.all([ensure(id), addMark(id)]).then(function () { d.close(); open(id); }, function () { b.disabled = false; toast('Hinzufügen hat nicht geklappt.'); });
      });
    }
    var infoDlg = null;
    function infoHtml(r, e) {
      var u = r.subs[e.unterreihe], seen = st.seen[r.id] && st.seen[r.id][e.id];
      var dl = [['Typ', typName(e) + (e.staffel ? ', Staffel ' + e.staffel : '') + (e.optional ? ' · optional' : '')],
        e.original ? ['Originaltitel', e.original] : null,
        ['Erschienen', /^\d{4}$/.test(e.erschienen) ? e.erschienen : fmtDate(e.erschienen)],
        ['Spielt', e.spielt || 'nicht belegt'],
        e.laufzeit_min ? ['Laufzeit', e.laufzeit_min + ' Minuten'] : null,
        ['Position', (e.chrono_pos ? 'Nr. ' + e.chrono_pos + ' chronologisch' : 'chronologisch ohne feste Einordnung') + ' · Nr. ' + e.release_pos + ' nach Erscheinung']].filter(Boolean);
      return head(subSym(r, u, 'sm') + ' ' + esc(r.kurz) + ' · ' + esc(u.name), esc(titel(e))) +
        '<div class="wl-why"><h4>Warum hier?</h4><p>' + esc(e.grund) + '</p></div>' +
        '<dl class="wl-dl">' + dl.map(function (x) { return '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>'; }).join('') +
        '<dt>Quelle</dt><dd><a href="' + esc(e.quelle) + '" target="_blank" rel="noopener noreferrer">' + esc(e.quelle.replace(/^https:\/\/([^/]+)\/wiki\//, '$1: ').replace(/_/g, ' ')) + ' ↗</a></dd></dl>' +
        '<div class="wl-actions"><button type="button" class="wl-btn ghost' + (seen ? ' on' : '') + '" data-i="tick" aria-pressed="' + !!seen + '">' + (seen ? '✓ Gesehen' : 'Als gesehen markieren') + '</button>' +
        '<button type="button" class="wl-btn" data-i="plan">🍿 Filmabend planen</button></div>' +
        (seen ? '<p class="wl-muted small wl-seenat">Gesehen am ' + fmtDate(seen) + '</p>' : '');
    }
    function info(rid, id) {
      ensure(rid).then(function (r) {
        var e = r.byId[id]; if (!e) return;
        var d = popup(infoHtml(r, e), { small: true, cls: 'themed', style: themeStyle(r.theme), onClose: function () { infoDlg = null; } });
        infoDlg = { d: d, rid: rid, id: id };
        d.addEventListener('click', function (ev) {
          var b = ev.target.closest('[data-i]'); if (!b) return;
          if (b.getAttribute('data-i') === 'tick') tick(rid, id);
          else { d.close(); plan(rid, id); }
        });
      });
    }
    function refreshInfo(rid, id) {
      if (!infoDlg || infoDlg.rid !== rid || infoDlg.id !== id) return;
      var r = getR(rid); $('.wl-dlg-in', infoDlg.d).innerHTML = infoHtml(r, r.byId[id]);
    }
    function resetDialog(rid) {
      var r = getR(rid), sx = stats(r);
      var d = popup(head(esc(r.titel), 'Zurücksetzen?') +
        '<p>Alle ' + plural(sx.done, 'Häkchen', 'Häkchen') + ' in <b>' + esc(r.titel) + '</b> werden entfernt. Das lässt sich nicht rückgängig machen.</p>' +
        '<label class="wl-switch"><input type="checkbox" name="weg"><span>Reihe auch aus „Meine Reihen“ entfernen</span></label>' +
        '<div class="wl-actions"><button type="button" class="wl-btn ghost" data-w-close>Abbrechen</button><button type="button" class="wl-btn danger-fill" data-ok>Zurücksetzen</button></div>',
        { small: true, cls: 'themed', style: themeStyle(r.theme) });
      $('[data-ok]', d).addEventListener('click', function (ev) {
        var weg = $('[name=weg]', d).checked, b = ev.currentTarget; b.disabled = true;
        var ids = weg ? null : r.eintraege.map(function (e) { return e.id; });
        var hatteMark = st.rows.some(function (x) { return x.reihe === rid && x.eintrag_id === MARK; });
        store.remove(rid, ids).then(function () {
          // Merker behalten (bzw. setzen), damit die leere Reihe in "Meine Reihen" bleibt
          return weg || hatteMark ? null : store.add(rid, MARK).then(function (row) { st.rows.push(row); });
        }).then(function () {
          st.rows = st.rows.filter(function (x) { return x.reihe !== rid || (!weg && x.eintrag_id === MARK); });
          rebuild(); d.close(); toast(weg ? r.titel + ' entfernt' : r.titel + ' zurückgesetzt');
          if (weg) home(); else render();
        }, function () { b.disabled = false; toast('Zurücksetzen hat nicht geklappt.'); });
      });
    }

    function onClick(e) {
      var b = e.target.closest('[data-w]'); if (!b || !el.contains(b) || b.tagName === 'INPUT') return;
      var a = b.getAttribute('data-w'), r = st.reihe;
      if (a === 'retry') return reload();
      if (a === 'add') return addDialog();
      if (a === 'open') return open(b.getAttribute('data-id'));
      if (a === 'home') return home();
      if (a === 'tick') return tick(b.getAttribute('data-r'), b.getAttribute('data-id'));
      if (a === 'info') return info(b.getAttribute('data-r'), b.getAttribute('data-id'));
      if (a === 'plan') return plan(b.getAttribute('data-r'), b.getAttribute('data-id'));
      if (a === 'modus' || a === 'filter') { setPref(r, a, b.getAttribute('data-v')); st.keepScroll = true; return render(); }
      if (a === 'legende') { setPref(r, 'legende', !(st.prefs[r] || {}).legende); st.keepScroll = true; return render(); }
      if (a === 'reset') return resetDialog(r);
    }
    function onChange(e) {
      if (e.target.getAttribute('data-w') === 'hideopt') { setPref(st.reihe, 'hideOpt', e.target.checked); st.keepScroll = true; render(); }
    }
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    reload().then(function () { if (opts.reihe) open(opts.reihe); });

    return {
      reload: function () { return reload(); }, open: open, home: home,
      get view() { return st.view; }, get reihe() { return st.reihe; },
      destroy: function () { st.alive = false; el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); el.innerHTML = ''; el.classList.remove('wl'); }
    };
  }

  window.Watchlist = { mount: mount, closeAll: function () { openDlgs.slice().forEach(function (d) { d.close(); }); } };
})();
