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
// Alles im Grau der Hauptseite; die Detailansicht einer Reihe traegt das Theme der Reihe nur als Akzentfarben und
// waagerechte Farbverlaeufe. Ansichten einer Reihe: Chronologisch, Erscheinung, Zeitstraenge (Gleisplan). Alle Fenster sind Popups (Handy: Blatt von unten);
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

  // ---------------------------------------------------------------- Symbole: eigene, freistehende Zeichnungen (keine Logos)
  // Raster 32x32. "G" steht fuer den Farbverlauf (Theme-Farbe der Reihe -> Farbe der Unterreihe); Striche nutzen ihn immer.
  // Motiv je Unterreihe/Reihe: Feld "motiv" in der JSON-Datei (tools/watchlist-daten.mjs).
  var MOTIVE = {
    comic: '<path fill="G" stroke="none" d="M16 2.5l2.6 6.4 6.6-2.3-2.7 6.3 6.6 3.3-6.9 1.6 1.3 7-6-3.6-3.7 6.3-1.6-7-7 .9 4.3-5.6-5.2-4.6 7 .1z"/>',
    verbund: '<circle cx="11" cy="12.5" r="7"/><circle cx="21" cy="12.5" r="7"/><circle cx="16" cy="21" r="7"/>',
    reaktor: '<circle cx="16" cy="16" r="12"/><circle cx="16" cy="16" r="4.6" fill="G"/><path d="M16 4.8v4.4M16 22.8v4.4M6.3 10.4l3.8 2.2M21.9 19.4l3.8 2.2M6.3 21.6l3.8-2.2M21.9 12.6l3.8-2.2"/>',
    schild: '<circle cx="16" cy="16" r="12.5"/><circle cx="16" cy="16" r="8.5"/><path fill="G" stroke="none" d="M16 10.6l1.6 3.4 3.7.4-2.8 2.5.8 3.7-3.3-1.9-3.3 1.9.8-3.7-2.8-2.5 3.7-.4z"/>',
    hammer: '<rect x="6" y="4.5" width="20" height="9.5" rx="2.2" fill="G" stroke="none"/><path d="M16 14v14" stroke-width="3.6"/><path d="M8.5 9.2h15" stroke="#000" stroke-opacity=".35" stroke-width="1.4"/>',
    faust: '<path fill="G" stroke="none" d="M8 12.5a3 3 0 0 1 6 0 3 3 0 0 1 5.5-.3 3 3 0 0 1 5.5 1.3V20a8 8 0 0 1-8 8h-2a7 7 0 0 1-7-7z"/><path d="M14 11v5M19.5 11.5v5" stroke="#000" stroke-opacity=".35" stroke-width="1.4"/>',
    kassette: '<rect x="3.5" y="7" width="25" height="18" rx="3"/><circle cx="11" cy="14.5" r="3"/><circle cx="21" cy="14.5" r="3"/><path d="M14 14.5h4M9 25l2-4.2h10l2 4.2"/>',
    netz: '<path d="M16 3v26M3 16h26M6.8 6.8l18.4 18.4M25.2 6.8L6.8 25.2" stroke-width="1.5"/><path d="M16 9l5 2 2 5-2 5-5 2-5-2-2-5 2-5zM16 4.5l8.1 3.4 3.4 8.1-3.4 8.1-8.1 3.4-8.1-3.4-3.4-8.1 3.4-8.1z" stroke-width="1.6"/>',
    ameise: '<ellipse cx="16" cy="9" rx="3.2" ry="3" fill="G" stroke="none"/><ellipse cx="16" cy="15.5" rx="2.6" ry="3" fill="G" stroke="none"/><ellipse cx="16" cy="23.5" rx="4" ry="5" fill="G" stroke="none"/><path d="M14 7l-3-4M18 7l3-4M13.5 15l-6-3M18.5 15l6-3M13.5 17l-6 4M18.5 17l6 4M12.8 21l-4 6M19.2 21l4 6" stroke-width="1.6"/>',
    mandala: '<circle cx="16" cy="16" r="12.5"/><rect x="8.5" y="8.5" width="15" height="15" stroke-width="1.6"/><rect x="8.5" y="8.5" width="15" height="15" transform="rotate(45 16 16)" stroke-width="1.6"/><circle cx="16" cy="16" r="3" fill="G" stroke="none"/>',
    kralle: '<path d="M7 26C11 18 15 10 22 4M12 28c4-8 8-15 15-21M5 20c3-6 6-11 11-15" stroke-width="2.8"/>',
    stern: '<path fill="G" stroke="none" d="M16 2.8l3.9 8.3 9 1.1-6.6 6.3 1.7 9-8-4.4-8 4.4 1.7-9-6.6-6.3 9-1.1z"/>',
    spirale: '<path d="M16 16.5c0-1.4 1.8-1.8 2.6-.7 1.3 1.8-.4 4.4-2.6 4.4-3.2 0-4.9-3.7-3.4-6.4 2-3.6 7.3-3.6 9.4-.3 2.6 4.1.2 9.8-4.4 10.9-5.4 1.3-10.4-3.1-10.4-8.4 0-7.5 8.6-12 15-8.6"/>',
    zweige: '<path d="M16 29V3M16 20c0-5-8-6-8-13M16 13c0-3 7-4 8-9"/><circle cx="8" cy="5.5" r="2.4" fill="G" stroke="none"/><circle cx="24" cy="3.8" r="2.4" fill="G" stroke="none"/><circle cx="16" cy="3" r="2.4" fill="G" stroke="none"/>',
    stadt: '<path fill="G" stroke="none" d="M3 28V15h5v-4h4v17zm10 0V6h6v22zm7 0V12h4V9h3v19z"/><path d="M15 10h2M15 14h2M15 18h2" stroke="#000" stroke-opacity=".4" stroke-width="1.4"/>',
    spot: '<circle cx="16" cy="16" r="12.5"/><circle cx="16" cy="9" r="2.6" fill="G" stroke="none"/><circle cx="16" cy="23" r="2.6" fill="G" stroke="none"/><circle cx="9" cy="16" r="2.6" fill="G" stroke="none"/><circle cx="23" cy="16" r="2.6" fill="G" stroke="none"/><circle cx="16" cy="16" r="1.4" fill="G" stroke="none"/>',
    schwert: '<path d="M10.5 21.5L27 5" stroke-width="3.4"/><path d="M7 18l7 7" stroke-width="2.4"/><path d="M4 28l5-5" stroke-width="4"/>',
    planet: '<circle cx="16" cy="16" r="7.5" fill="G" stroke="none"/><ellipse cx="16" cy="16" rx="14" ry="4.6" transform="rotate(-22 16 16)" stroke-width="1.8"/>',
    gefecht: '<path fill="G" stroke="none" d="M16 7l2 5.5 5.5-2-2.6 5 5.1 2.4-5.6 1 1.5 5.6-4.9-3.1-3 5-1-5.7-5.7.4 3.8-4.3-4.6-3.4 5.7-.3-.6-5.8z"/><path d="M3 4l6 6M29 4l-6 6" stroke-width="2.4"/>',
    station: '<circle cx="16" cy="16" r="12"/><path d="M4.4 17.5h23.2" stroke-width="1.6"/><circle cx="12" cy="11" r="3.4" fill="G" stroke="none"/>',
    raumschiff: '<path fill="G" stroke="none" d="M16 2.5l9.5 24-9.5-5-9.5 5z"/><path d="M16 9v9" stroke="#000" stroke-opacity=".35" stroke-width="1.6"/>',
    tempel: '<path d="M4 11L16 4l12 7z" fill="G" stroke-width="1.6"/><path d="M8 13.5v10M13 13.5v10M19 13.5v10M24 13.5v10" stroke-width="2.4"/><path d="M4 27h24" stroke-width="2.8"/>',
    dreieck: '<path d="M16 3.5l13 23.5H3z"/><path d="M16 12l6 11H10z" fill="G" stroke="none"/>',
    buch: '<path d="M16 8c-3-2.5-7.5-3-12-2v19c4.5-1 9-.5 12 2 3-2.5 7.5-3 12-2V6c-4.5-1-9-.5-12 2zM16 8v19"/>',
    x: '<path d="M6 5l20 22M26 5L6 27" stroke-width="4.4"/>',
    sanduhr: '<path d="M8 3.5h16M8 28.5h16" stroke-width="2.6"/><path d="M9.5 3.5c0 7 13 8 13 12.5S9.5 21.5 9.5 28.5M22.5 3.5c0 7-13 8-13 12.5s13 5.5 13 12.5"/><path fill="G" stroke="none" d="M12 27c1-3 7-3 8 0z"/>',
    krallen: '<path d="M9 28C8 20 7.5 12 9 3.5M16 28c-.6-8-.6-16 0-25M23 28c1-8 1.5-16 0-24.5" stroke-width="2.8"/>',
    schwerter: '<path d="M6 4l17 20M26 4L9 24" stroke-width="2.6"/><path d="M20 21l4 4.5M12 21l-4 4.5" stroke-width="2.2"/><path d="M23.5 25l3.5 3.5M8.5 25L5 28.5" stroke-width="3.6"/>',
    dna: '<path d="M10 3c0 7 12 6 12 13S10 22 10 29M22 3c0 7-12 6-12 13s12 6 12 13"/><path d="M11 7.5h10M13 12h6M13 20h6M11 24.5h10" stroke-width="1.6"/>',
    zauberstab: '<path d="M5 27L22 10" stroke-width="2.8"/><path d="M5 27l4-4" stroke-width="4"/><path fill="G" stroke="none" d="M25 2.5l1.1 2.9 2.9 1.1-2.9 1.1L25 10.5l-1.1-2.9L21 6.5l2.9-1.1zM15.5 4l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6zM27 15l.6 1.4 1.4.6-1.4.6L27 19l-.6-1.4-1.4-.6 1.4-.6z"/>',
    blitz: '<path fill="G" stroke="none" d="M19 2.5L7.5 18H15l-3 11.5L24.5 13H17z"/>',
    koffer: '<rect x="4" y="10" width="24" height="17" rx="3"/><path d="M12 10V6.5h8V10M4 17h24"/><rect x="14" y="15" width="4" height="4" rx="1" fill="G" stroke="none"/>',
    ring: '<ellipse cx="16" cy="17" rx="11" ry="8.5" stroke-width="4"/><path d="M9.5 11.5c2-1.3 4-1.8 6.5-1.8" stroke="#fff" stroke-opacity=".5" stroke-width="1.4"/>',
    amboss: '<path fill="G" stroke="none" d="M3 9h20c0 3 3 4.5 6 4.5-1.5 3-6 3.5-9 3.5l-1 3.5h-8L10 17C6 16 4 13 3 9zM9 24h14v4H9z"/>',
    banner: '<path d="M7 3v26" stroke-width="2.6"/><path fill="G" stroke="none" d="M8.5 5c5-2 9 2 15 0v12c-6 2-10-2-15 0z"/>',
    raute: '<path d="M16 3l12 13-12 13L4 16z"/><path d="M16 9.5l6 6.5-6 6.5-6-6.5z" fill="G" stroke="none"/>',
    krone: '<path fill="G" stroke="none" d="M3 23c4-3 8-4.5 13-4.5S25 20 29 23l-2 4c-3-2-7-3-11-3s-8 1-11 3z"/><path fill="G" stroke="none" d="M16 4.5l2.2 5.2 5.6.4-4.3 3.6 1.4 5.4L16 16.2l-4.9 2.9 1.4-5.4-4.3-3.6 5.6-.4z"/>',
    dreizack: '<path d="M16 29V8M8 5v5c0 4 3.5 6 8 6s8-2 8-6V5" stroke-width="2.4"/><path fill="G" stroke="none" d="M16 1.5l3 5.5h-6zM8 1.5l2.6 4.5H5.4zM24 1.5l2.6 4.5h-5.2z"/>',
    zielscheibe: '<circle cx="16" cy="16" r="11.5"/><circle cx="16" cy="16" r="6.5"/><circle cx="16" cy="16" r="2.6" fill="G" stroke="none"/><path d="M16 1.5v6M16 24.5v6M1.5 16h6M24.5 16h6" stroke-width="1.8"/>',
    umhang: '<path fill="G" stroke="none" d="M10 4h12l2 4c3 6 4 13 4 20-4-2-8-2-12 0-4-2-8-2-12 0 0-7 1-14 4-20z"/><path d="M12 9c0 4 2 6 4 6s4-2 4-6" stroke="#000" stroke-opacity=".35" stroke-width="1.6"/>',
    flicken: '<rect x="5" y="5" width="22" height="22" rx="4"/><path d="M5 16h22M16 5v22" stroke-width="1.4"/><path d="M9 13.5v5M12.5 13.5v5M19.5 13.5v5M23 13.5v5" stroke-width="1.6"/>',
    laterne: '<path d="M12 3h8M16 3v3"/><path d="M10 9h12l-1 15H11z" fill="G" stroke-width="1.8"/><path d="M9 27h14M11 9l-1-3h12l-1 3"/><circle cx="16" cy="16" r="3" fill="#fff" fill-opacity=".55" stroke="none"/>',
    zacken: '<path fill="G" stroke="none" d="M2 28c3-1 4-5 5-10l3 6 2-12 4 9 3-15 3 14 3-8 2 8 3-4c0 6 0 10 1 12z"/>',
    insel: '<path d="M3 25c4-2 8-3 13-3s9 1 13 3" stroke-width="2"/><path d="M6 28.5h20" stroke-width="1.6"/><path d="M15 22c0-5 .5-9 2-13" stroke-width="2.2"/><path fill="G" stroke="none" d="M17 9c-3-3-8-3-11-1 3 0 6 1 8 3-3 0-6 2-7 5 3-2 6-3 9-3zM17 9c2-4 7-5 10-3-3 0-5 1-7 3 3 0 6 1 7 4-3-1-6-2-9-1z"/>',
    radar: '<circle cx="16" cy="16" r="12.5"/><circle cx="16" cy="16" r="7.5" stroke-width="1.6"/><path fill="G" stroke="none" fill-opacity=".55" d="M16 16V3.5A12.5 12.5 0 0 1 24.8 7.2z"/><path d="M16 16l8.8-8.8" stroke-width="2.4"/><circle cx="21" cy="20.5" r="1.8" fill="G" stroke="none"/>',
    haus: '<path d="M4 15L16 4l12 11"/><path d="M7 13v15h18V13"/><path fill="G" stroke="none" d="M13.5 28v-7h5v7zM10 16h4v4h-4zM18 16h4v4h-4z"/>',
    puppe: '<circle cx="16" cy="9" r="5.5"/><path fill="G" stroke="none" d="M10 29l2.5-12.5h7L22 29z"/><path d="M10.5 6.5c1-3.5 10-3.5 11 0M11.5 18l-4 5M20.5 18l4 5"/>',
    kerze: '<path fill="G" stroke="none" d="M16 2.5c2.6 3 3.4 5.4 2.6 7.3-.5 1.3-1.5 2-2.6 2s-2.1-.7-2.6-2c-.8-1.9 0-4.3 2.6-7.3z"/><rect x="11.5" y="14" width="9" height="13" rx="1.5"/><path d="M8 28.5h16M16 12v2"/>',
    lenkrad: '<circle cx="16" cy="16" r="12.5" stroke-width="3"/><circle cx="16" cy="16" r="3.4" fill="G" stroke="none"/><path d="M4 14.5c4-1 8-1.5 12-1.5s8 .5 12 1.5M16 19.4v9.1" stroke-width="2.6"/>',
    drift: '<path d="M3 27c8 0 10-8 14-12s8-6 12-6" stroke-width="3"/><path d="M3 21c6 0 8-6 11-9s6-5 9-5" stroke-width="1.6" stroke-dasharray="2 3"/><circle cx="25" cy="23" r="4" fill="G" stroke="none"/>',
    zahnrad: '<path d="M14 3h4l.7 3.4 2.6 1.1 2.9-1.9 2.8 2.8-1.9 2.9 1.1 2.6L29.6 14v4l-3.4.7-1.1 2.6 1.9 2.9-2.8 2.8-2.9-1.9-2.6 1.1L18 29.6h-4l-.7-3.4-2.6-1.1-2.9 1.9-2.8-2.8 1.9-2.9-1.1-2.6L2.4 18v-4l3.4-.7 1.1-2.6-1.9-2.9 2.8-2.8 2.9 1.9 2.6-1.1z"/><circle cx="16" cy="16" r="4.5" fill="G" stroke="none"/>',
    wabe: '<path d="M10 4l6 3.5v7L10 18l-6-3.5v-7zM22 4l6 3.5v7L22 18l-6-3.5"/><path fill="G" stroke="none" d="M16 15l6 3.5v7L16 29l-6-3.5v-7z"/>',
    funke: '<path fill="G" stroke="none" d="M16 2l2.6 10.4L29 16l-10.4 2.6L16 30l-2.6-11.4L3 16l10.4-3.6z"/><path d="M25 4l1 2.6L28.5 7l-2.5 1-1 2.5-1-2.5L21.5 7l2.5-.4z" stroke-width="1.4"/>',
    mond: '<path fill="G" stroke="none" d="M20 3.5a12.5 12.5 0 1 0 8.6 19.9A10.5 10.5 0 0 1 20 3.5z"/><path d="M7 26c2-1.5 3-3.5 3-6M24 8l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" stroke-width="1.4"/>',
    lilie: '<path fill="G" stroke="none" d="M16 3c3.5 3.5 3.8 8.5 0 14-3.8-5.5-3.5-10.5 0-14z"/><path d="M15 17c-2-4-7.5-5-9.5-2s1 6 4.5 4.5M17 17c2-4 7.5-5 9.5-2s-1 6-4.5 4.5M10.5 19.5h11M16 19.5V29M12.5 29h7"/>',
    schule: '<path d="M4 13L16 5l12 8M6 13v14h20V13M3 27h26"/><path fill="G" stroke="none" d="M13 27v-7a3 3 0 0 1 6 0v7z"/><circle cx="16" cy="12.5" r="2"/>',
    fliege: '<path fill="G" stroke="none" d="M3 9.5l10 4.5v4L3 22.5zM29 9.5L19 14v4l10 4.5z"/><rect x="12.5" y="12.5" width="7" height="7" rx="2"/>',
    martini: '<path d="M4 6h24L16 18zM16 18v10M10 28.5h12"/><path fill="G" stroke="none" d="M8.5 9h15L16 16.5z"/><circle cx="21" cy="5" r="2.4" fill="G" stroke="none"/>',
    uhr: '<rect x="11" y="2.5" width="10" height="6" rx="1.5"/><rect x="11" y="23.5" width="10" height="6" rx="1.5"/><circle cx="16" cy="16" r="8.5" stroke-width="2.6"/><path d="M16 11v5l3.5 2.2" stroke="G"/><circle cx="16" cy="16" r="1.4" fill="G" stroke="none"/>',
    satellit: '<path d="M12 12l8 8M6.5 17.5l8-8M8.5 6.5l-4 4 3 3 4-4zM23.5 21.5l-4 4 3 3 4-4z"/><circle cx="16" cy="16" r="3" fill="G" stroke="none"/><path d="M22 4.5a6 6 0 0 1 5.5 5.5M21 8a3 3 0 0 1 3 3" stroke-width="1.6"/>',
    karte: '<rect x="6" y="3" width="17" height="24" rx="2.5" transform="rotate(-8 14 15)"/><path fill="G" stroke="none" d="M15.5 9.5c2.5 3 5.5 4.5 5.5 7a2.6 2.6 0 0 1-4.6 1.7l.8 3.3h-3.4l.8-3.3a2.6 2.6 0 0 1-4.6-1.7c0-2.5 3-4 5.5-7z"/>',
    treppe: '<path d="M3 28h6v-5h6v-5h6v-5h6V8h3" stroke-width="2.6"/><circle cx="12" cy="9" r="3" fill="G" stroke="none"/><path d="M12 12v6M9 15l3 2 3-3" stroke-width="1.8"/>',
    regen: '<path fill="G" stroke="none" d="M8 17a6 6 0 0 1 1.5-11.8A8 8 0 0 1 24.6 7 5 5 0 0 1 24 17z"/><path d="M9 21l-2 5M15 21l-2 5M21 21l-2 5M27 21l-2 5" stroke-width="2"/>',
    warp: '<path d="M3 12h11M5 17h13M3 22h9" stroke-width="1.6" stroke-dasharray="3 2"/><path fill="G" stroke="none" d="M14 14.5h9.5a3 3 0 0 1 0 6H14z"/><path d="M19 14.5l3-6h5M19 20.5l3 6h5"/>',
    maske: '<path d="M4 9c4-2 8-2.5 12-1 4-1.5 8-1 12 1 0 8-3 14-12 16C7 23 4 17 4 9z"/><path fill="G" stroke="none" d="M8 13c2-1.3 4-1.3 5.5.5-1.5 1.8-3.8 1.9-5.5-.5zM24 13c-2-1.3-4-1.3-5.5.5 1.5 1.8 3.8 1.9 5.5-.5z"/>',
    kompass: '<circle cx="16" cy="16" r="12.5"/><path fill="G" stroke="none" d="M16 6l3 10h-6z"/><path d="M13 16l3 10 3-10" stroke-width="1.6"/><circle cx="16" cy="16" r="1.6"/>',
    werkzeug: '<path d="M20.5 4.5a6 6 0 0 0-6.8 8.2L4.5 22a2.8 2.8 0 0 0 4 4l9.3-9.2a6 6 0 0 0 8.2-6.8l-3.8 3.8-3.5-.5-.5-3.5z"/><circle cx="7" cy="24.5" r="1.4" fill="G" stroke="none"/>',
    traube: '<path d="M16 3v4M16 5c2-2 5-2 7-1"/><g fill="G" stroke="none"><circle cx="12" cy="11" r="3.2"/><circle cx="19" cy="11" r="3.2"/><circle cx="15.5" cy="16.5" r="3.2"/><circle cx="9" cy="16.5" r="3.2"/><circle cx="22" cy="16.5" r="3.2"/><circle cx="12.5" cy="22" r="3.2"/><circle cx="19" cy="22" r="3.2"/><circle cx="16" cy="27" r="2.8"/></g>',
    fussabdruck: '<path fill="G" stroke="none" d="M16 15c3.5 0 6.5 4 6.5 8.5 0 3-2.5 4.5-6.5 4.5s-6.5-1.5-6.5-4.5C9.5 19 12.5 15 16 15z"/><path d="M9 14L4 5M16 12V3M23 14l5-9" stroke-width="3"/>',
    farn: '<path d="M16 29V4" stroke-width="2.4"/><path fill="G" stroke="none" d="M16 8c-3-2-6-2-8 0 3 1.5 5.5 1.5 8 0zM16 8c3-2 6-2 8 0-3 1.5-5.5 1.5-8 0zM16 14c-4-2.5-8-2.5-11 0 4 2 7.5 2 11 0zM16 14c4-2.5 8-2.5 11 0-4 2-7.5 2-11 0zM16 20c-4-2.5-8-2.5-11 0 4 2 7.5 2 11 0zM16 20c4-2.5 8-2.5 11 0-4 2-7.5 2-11 0z"/>',
    zelt: '<path d="M3 27L16 5l13 22z"/><path fill="G" stroke="none" d="M16 13l6.5 14h-13z"/><path d="M2 27h28M16 5l-2-3M16 5l2-3"/>',
    ei: '<path d="M16 3c-6 0-10 9-10 16a10 10 0 0 0 20 0C26 12 22 3 16 3z"/><path fill="G" stroke="none" d="M16 9l3.5 6H12.5zM12.5 15l3.5 6 3.5-6z"/>',
    erde: '<circle cx="16" cy="16" r="12.5"/><path fill="G" stroke="none" d="M9 8c3 1 4 3 3 5s-4 2-5 5c-.6 1.6 0 3.5 1.5 5A12.5 12.5 0 0 1 9 8zM19 4.5c1.5 2.5 4.5 3 5 6s-2 4-1 7 3.5 2 5 1A12.5 12.5 0 0 0 19 4.5zM14 22c2 0 4 1 4.5 3.5-.2 2-2 3-4 3l-1.5-1.5c.5-2-.5-3 1-5z"/>',
    tuer: '<circle cx="16" cy="16" r="12.5"/><circle cx="16" cy="16" r="8.5" stroke-width="1.4"/><path d="M16 3.5v25" stroke-width="1.4"/><circle cx="16" cy="16" r="2.4" fill="G" stroke="none"/>'
  };
  var symN = 0;
  function symGrad(s1, s2, motiv) {
    var id = 'wlg' + (++symN), g = 'url(#' + id + ')';
    return { defs: '<defs><linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="3" y1="3" x2="29" y2="29"><stop offset="0" stop-color="' + hex(s1) + '"/><stop offset="1" stop-color="' + hex(s2) + '"/></linearGradient></defs>',
      body: '<g fill="none" stroke="' + g + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + (MOTIVE[motiv] || MOTIVE.spot).replace(/"G"/g, '"' + g + '"') + '</g>' };
  }
  function sym(s1, s2, motiv, cls, attrs) {
    var x = symGrad(s1, s2, motiv);
    return '<svg class="wl-sym ' + (cls || '') + '" viewBox="0 0 32 32" aria-hidden="true" focusable="false"' + (attrs || '') + '>' + x.defs + x.body + '</svg>';
  }
  function themeStyle(t) {
    return '--a1:' + hex(t.akzent) + ';--a2:' + hex(t.akzent2) + ';--on-a1:' + onColor(t.akzent);
  }
  function reiheSym(r, cls) { var t = r.theme || {}; return sym(t.akzent, t.akzent2, r.motiv, cls); }
  function subSym(r, u, cls) { return sym(r.theme.akzent, u.farbe, u.motiv, cls); }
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
          '<p class="wl-muted">MCU, DC, Star Wars, X-Men, Harry Potter, Mittelerde, MonsterVerse, Conjuring, Fast & Furious, Transformers, Vampire Diaries, James Bond, Star Trek, Jurassic Park oder Alien & Predator: Wähle eine Reihe und sieh, in welcher Reihenfolge du schauen kannst.</p></div>' +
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
      if (m === 'straenge') list = ordered(r, r.standard === 'release' ? 'release' : 'chrono').filter(function (e) { return list.indexOf(e) >= 0; });
      var shown = list.length, shownDone = list.filter(function (e) { return s[e.id]; }).length;
      var h = '<div class="wl-detail wl-muster-' + esc(r.theme.muster || 'keins') + '" style="' + themeStyle(r.theme) + '">' +
        '<div class="wl-dtop"><button type="button" class="wl-back" data-w="home">← Übersicht</button>' +
        '<div class="wl-dtitle">' + reiheSym(r, 'lg') + '<div><p class="wl-eyebrow">Watchlist · ' + plural(r.eintraege.length, 'Titel', 'Titel') + '</p><h2>' + esc(r.titel) + '</h2><p class="wl-muted">' + esc(r.beschreibung) + '</p></div></div></div>' +
        '<div class="wl-prog"><div class="wl-bar" role="progressbar" aria-label="Fortschritt" aria-valuemin="0" aria-valuemax="' + shown + '" aria-valuenow="' + shownDone + '"><i style="width:' + (shown ? (100 * shownDone / shown).toFixed(1) : 0) + '%"></i></div>' +
        '<b>' + shownDone + ' / ' + shown + '</b><span class="wl-muted small">' + (shown !== sx.total ? 'in dieser Auswahl · ' + sx.done + ' / ' + sx.total + ' insgesamt' : 'gesehen') + '</span></div>' +
        '<div class="wl-tools">' +
        '<div class="wl-seg" role="group" aria-label="Reihenfolge">' + [['chrono', 'Chronologisch'], ['release', 'Erscheinung'], ['straenge', 'Zeitstränge']].map(function (x) {
          return '<button type="button" data-w="modus" data-v="' + x[0] + '" aria-pressed="' + (m === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
        '<div class="wl-seg" role="group" aria-label="Filter">' + [['alle', 'Alle'], ['filme', 'Filme'], ['serien', 'Serien']].map(function (x) {
          return '<button type="button" data-w="filter" data-v="' + x[0] + '" aria-pressed="' + (f === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
        '<label class="wl-switch"><input type="checkbox" data-w="hideopt"' + (hide ? ' checked' : '') + '><span>Optionale ausblenden</span></label>' +
        '<span class="wl-tools-end"><button type="button" class="wl-btn ghost small" data-w="legende" aria-expanded="' + !!p.legende + '">🎨 Legende</button>' +
        '<button type="button" class="wl-btn ghost small danger" data-w="reset">Zurücksetzen</button></span></div>' +
        (p.legende && m !== 'straenge' ? '<ul class="wl-legend" aria-label="Unterreihen">' + r.unterreihen.map(function (u) { return '<li>' + subSym(r, u, 'sm') + esc(u.name) + '</li>'; }).join('') + '</ul>' : '') +
        '<details class="wl-hint"' + (m === 'chrono' && r.standard === 'release' ? ' open' : '') + '><summary>Zur Reihenfolge</summary><p>' + esc(r.hinweis) + '</p><p class="small">Stand ' + fmtDate(r.stand) + ' · Quellen je Titel im Info-Fenster.</p></details>';
      if (!list.length) h += '<p class="wl-muted wl-pad">Keine Titel in dieser Auswahl.</p>';
      else if (m === 'straenge') return h + straenge(r, list, s) + '</div>';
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

    // ------------------------------------------------ Zeitstraenge: Gleisplan mit einer Spur je Unterreihe
    // Senkrecht die Reihenfolge (chronologisch bzw. bei X-Men nach Erscheinung), waagerecht die Straenge. Duenne Spur = gleicher
    // Strang; kraeftige Linien nur fuer belegte Abhaengigkeiten aus den Daten (voraussetzungen): durchgezogen = Fortsetzung,
    // gestrichelt = baut auf, gepunktet = schliesst zeitlich an. Kreis = Film, Quadrat = Serie/Special.
    var G_ROW = 38, G_LANE = 26, G_TOP = 40;
    var ART_TXT = { fortsetzung: 'Fortsetzung von', baut_auf: 'baut auf', anschluss: 'schließt an' };
    var ART_DASH = { fortsetzung: '', baut_auf: '6 4', anschluss: '1.5 4.5' };
    function straenge(r, list, s) {
      var LANE = el.clientWidth < 640 ? 18 : G_LANE;   // Handy: schmalere Spuren, damit mehr Titel sichtbar bleibt
      var std = r.standard === 'release' ? 'release' : 'chrono', items = [], cur = null;
      list.forEach(function (e) { var sec = section(e, std); if (sec !== cur) { items.push({ head: sec }); cur = sec; } items.push({ e: e }); });
      var lanes = [], laneOf = {};
      list.forEach(function (e) { if (!(e.unterreihe in laneOf)) { laneOf[e.unterreihe] = lanes.length; lanes.push(r.subs[e.unterreihe] || { id: e.unterreihe, name: '', farbe: r.theme.akzent }); } });
      var W = lanes.length * LANE + 14, H = G_TOP + items.length * G_ROW + 6, pos = {}, prev = {}, last = {};
      items.forEach(function (it, k) {
        if (!it.e) return;
        var l = laneOf[it.e.unterreihe];
        pos[it.e.id] = { x: 7 + LANE / 2 + l * LANE, y: G_TOP + k * G_ROW + G_ROW / 2, l: l, c: hex(lanes[l].farbe) };
        if (last[l]) prev[it.e.id] = last[l];
        last[l] = it.e.id;
      });
      var n = ++symN, svg = '<defs>', tracks = '', segs = '', edges = '', nodes = '', heads = '', rails = '';
      lanes.forEach(function (u, l) {
        var c = hex(u.farbe);
        svg += '<marker id="wlm' + n + '-' + l + '" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4L0 8z" fill="' + c + '"/></marker>';
        var g = symGrad(r.theme.akzent, u.farbe, u.motiv), x = 7 + LANE / 2 + l * LANE;
        var hs = Math.min(22, LANE - 1);
        heads += '<svg x="' + (x - hs / 2) + '" y="' + (17 - hs / 2) + '" width="' + hs + '" height="' + hs + '" viewBox="0 0 32 32" class="wl-ghead">' + g.defs + '<title>' + esc(u.name) + '</title>' + g.body + '</svg>';
        var ids = list.filter(function (e) { return laneOf[e.unterreihe] === l; }).map(function (e) { return pos[e.id]; });
        if (ids.length > 1) tracks += '<path d="M' + x + ' ' + ids[0].y + 'V' + ids[ids.length - 1].y + '" stroke="' + c + '" stroke-opacity=".28" stroke-width="2"/>';
      });
      svg += '</defs>';
      items.forEach(function (it, k) {
        var y = G_TOP + k * G_ROW + G_ROW / 2;
        if (it.head) { rails += '<path d="M0 ' + y + 'H' + W + '" style="stroke:var(--a1)" stroke-opacity=".35" stroke-width="1"/>'; return; }
        var e = it.e, p = pos[e.id];
        rails += '<path d="M' + (p.x + 10) + ' ' + y + 'H' + W + '" stroke="' + p.c + '" stroke-opacity=".22" stroke-dasharray="2 3"/>';
        (e.voraussetzungen || []).forEach(function (v) {
          var q = pos[v.id]; if (!q) return;
          var dash = ART_DASH[v.art] ? ' stroke-dasharray="' + ART_DASH[v.art] + '"' : '';
          if (q.l === p.l && prev[e.id] === v.id) {   // direkt aufeinander im selben Strang: Spur selbst hervorheben
            segs += '<path d="M' + p.x + ' ' + (q.y + 10) + 'V' + (p.y - 10) + '" stroke="' + p.c + '" stroke-width="2.6"' + dash + ' marker-end="url(#wlm' + n + '-' + p.l + ')"/>';
            return;
          }
          var dir = p.y > q.y ? 1 : -1, ey = p.y - dir * 11, d = Math.min(Math.max(Math.abs(ey - q.y) * 0.45, 18), 90) * dir;
          var bx = q.l === p.l ? LANE * 0.75 : 0;   // gleicher Strang mit Titeln dazwischen: Bogen zur Seite
          edges += '<path d="M' + (q.x + (bx ? 8 : 0)) + ' ' + q.y + 'C' + (q.x + bx) + ' ' + (q.y + d) + ' ' + (p.x + bx) + ' ' + (ey - d) + ' ' + p.x + ' ' + ey + '" stroke="' + p.c + '" stroke-width="2"' + dash +
            ' marker-end="url(#wlm' + n + '-' + p.l + ')"><title>' + esc(titel(e) + ': ' + ART_TXT[v.art] + ' ' + titel(r.byId[v.id])) + '</title></path>';
        });
        var seen = !!s[e.id], c = p.c, fill = seen ? c : '#161615', dash2 = e.optional ? ' stroke-dasharray="3 2.4"' : '';
        var shape = e.typ === 'film' ? '<circle cx="' + p.x + '" cy="' + p.y + '" r="8.5" fill="' + fill + '" stroke="' + c + '" stroke-width="2.4"' + dash2 + '/>'
          : '<rect x="' + (p.x - 8) + '" y="' + (p.y - 8) + '" width="16" height="16" rx="4" fill="' + fill + '" stroke="' + c + '" stroke-width="2.4"' + dash2 + '/>';
        nodes += '<g class="wl-node" data-w="info" data-r="' + esc(r.id) + '" data-id="' + esc(e.id) + '"><title>' + esc(titel(e)) + (seen ? ' (gesehen)' : '') + '</title>' + shape +
          (seen ? '<path d="M' + (p.x - 4) + ' ' + p.y + 'l2.8 2.8 5-5.6" fill="none" stroke="' + onColor(c) + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' : '') + '</g>';
      });
      var rows = items.map(function (it) {
        if (it.head) {
          var inSec = list.filter(function (x) { return section(x, std) === it.head; });
          return '<li class="wl-gh"><span>' + esc(it.head) + '</span><small>' + inSec.filter(function (x) { return s[x.id]; }).length + ' / ' + inSec.length + '</small></li>';
        }
        var e = it.e, u = r.subs[e.unterreihe] || {}, seen = !!s[e.id];
        return '<li class="wl-gr' + (seen ? ' seen' : '') + (e.optional ? ' opt' : '') + '" style="--sub:' + hex(u.farbe) + '">' +
          '<button type="button" class="wl-check sm" data-w="tick" data-r="' + esc(r.id) + '" data-id="' + esc(e.id) + '" aria-pressed="' + seen + '" aria-label="' + esc(titel(e)) + (seen ? ' gesehen' : ' nicht gesehen') + '"><span aria-hidden="true">✓</span></button>' +
          '<button type="button" class="wl-rtitle" data-w="info" data-r="' + esc(r.id) + '" data-id="' + esc(e.id) + '"><b>' + esc(e.titel) + (e.staffel ? ' <span class="wl-st">S' + e.staffel + '</span>' : '') + '</b>' +
          '<small>' + typName(e) + ' · ' + jahr(e) + (e.optional ? ' · optional' : '') + '</small></button></li>';
      }).join('');
      return '<div class="wl-gleis-wrap" tabindex="0" aria-label="Zeitstränge von ' + esc(r.titel) + '"><div class="wl-gleis" style="--gw:' + W + 'px;--grow:' + G_ROW + 'px;--gtop:' + G_TOP + 'px">' +
        '<svg class="wl-gsvg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" fill="none" stroke-linecap="round" aria-hidden="true">' + svg + rails + tracks + segs + edges + heads + nodes + '</svg>' +
        '<ol class="wl-glist">' + rows + '</ol></div></div>' +
        '<div class="wl-gkey"><span><svg width="34" height="10" aria-hidden="true"><path d="M2 5H32" stroke="currentColor" stroke-width="2.4"/></svg>Fortsetzung</span>' +
        '<span><svg width="34" height="10" aria-hidden="true"><path d="M2 5H32" stroke="currentColor" stroke-width="2.2" stroke-dasharray="6 4"/></svg>baut auf</span>' +
        '<span><svg width="34" height="10" aria-hidden="true"><path d="M2 5H32" stroke="currentColor" stroke-width="2.2" stroke-dasharray="1.5 4.5" stroke-linecap="round"/></svg>schließt zeitlich an</span>' +
        '<span><svg width="34" height="10" aria-hidden="true"><path d="M2 5H32" stroke="currentColor" stroke-opacity=".35" stroke-width="2"/></svg>gleicher Strang</span>' +
        '<span><svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="2"/></svg>Film</span>' +
        '<span><svg width="14" height="14" aria-hidden="true"><rect x="1.5" y="1.5" width="11" height="11" rx="3" stroke="currentColor" stroke-width="2"/></svg>Serie/Staffel</span></div>' +
        '<p class="wl-muted small wl-gnote">Linien zeigen nur Verbindungen, die die Quellen belegen. Was nur zeitlich danach spielt, steht einfach weiter unten.</p>' +
        '<ul class="wl-legend wl-glanes" aria-label="Stränge">' + lanes.map(function (u) { return '<li>' + subSym(r, u, 'sm') + esc(u.name) + '</li>'; }).join('') + '</ul>';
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
      // belegte Abhaengigkeiten (Ansicht Zeitstraenge): was davor kommt und was darauf aufbaut
      var vor = (e.voraussetzungen || []).filter(function (v) { return r.byId[v.id]; }).map(function (v) { return ART_TXT[v.art] + ' ' + titel(r.byId[v.id]); });
      var nach = r.eintraege.filter(function (x) { return (x.voraussetzungen || []).some(function (v) { return v.id === e.id; }); }).map(titel);
      var dl = [['Typ', typName(e) + (e.staffel ? ', Staffel ' + e.staffel : '') + (e.optional ? ' · optional' : '')],
        e.original ? ['Originaltitel', e.original] : null,
        ['Erschienen', /^\d{4}$/.test(e.erschienen) ? e.erschienen : fmtDate(e.erschienen)],
        ['Spielt', e.spielt || 'nicht belegt'],
        e.laufzeit_min ? ['Laufzeit', e.laufzeit_min + ' Minuten'] : null,
        vor.length ? ['Vorher', vor.join(' · ')] : null,
        nach.length ? ['Geht weiter', nach.join(' · ')] : null,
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
