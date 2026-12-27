// Wohnzimmer-Ansicht des Haushalts (skeison.de/haushalt/ansicht/): neutrales Dashboard fuer ein Tablet, nur lesen.
// Ohne Anmeldung: Das Geraet wird im Haushalt gekoppelt (Haushalt > Ansichten > Wohnzimmer-Ansicht) und bekommt einen
// eigenen Schluessel (localStorage 'hh-view-token'). Daten kommen aus hh_dashboard (supabase/haushalt_dashboard.sql).
// Zahlen werden alle 5 Minuten leise neu geladen, die ganze Seite alle 5 Stunden. F5 oder von oben herunterziehen laedt neu.
// Ohne Netz bleiben die letzten Daten stehen. Nachts (22 bis 7 Uhr) wird stark gedimmt.
// Essen aus dem Essensplaner (heute, morgen) nur als Information: hh_dashboard_essen (supabase/haushalt_dashboard_essen.sql);
// fehlt die Funktion noch, bleibt der Block einfach weg.
// Demo ohne Datenbank: ?demo=1 (dazu &nacht=1, &offline=1 oder &entkoppelt=1 fuer die Zustaende).
(function () {
  'use strict';
  var URL_ = 'https://pumdupjmmvimlxqvuymg.supabase.co', KEY = 'sb_publishable_VcunJmqIHajV3s2gfUMWSQ_MlIpmkas';
  var TOKEN = 'hh-view-token', LAST = 'hh-view-last', STARTED = 'hh-view-started';
  var DATEN_MS = 5 * 60 * 1000, SEITE_MS = 5 * 60 * 60 * 1000;
  var WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var hhmm = function (d) { return new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  };

  var q = new URLSearchParams(location.search);
  var DEMO = q.has('demo');
  var D = null, standAt = 0, naechsteAt = 0, offlineSeit = 0, ladeT = null;

  // Koppel-Link ?k=... einmal lesen und sofort aus der Adresse (und dem Verlauf) entfernen
  if (q.get('k')) {
    if (/^[0-9a-f]{48}$/.test(q.get('k'))) { store.set(TOKEN, q.get('k')); store.set(LAST, null); }
    q.delete('k');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
  }

  // ---------------------------------------------------------------- Laden
  async function hole() {
    if (DEMO) {
      if (q.has('entkoppelt')) { var e0 = new Error('device_unknown'); e0.code = 'device_unknown'; throw e0; }
      if (q.has('offline') && D) { var e1 = new Error('network'); e1.code = 'network'; throw e1; }
      var dd = demo(); if (q.has('ohne-essen')) delete dd.meal; return dd;
    }
    var tok = store.get(TOKEN);
    if (!tok) { var e2 = new Error('no_token'); e2.code = 'no_token'; throw e2; }
    var r;
    try {
      r = await fetch(URL_ + '/rest/v1/rpc/hh_dashboard', { method: 'POST', cache: 'no-store',
        headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_token: tok }) });
    } catch (e) { var e3 = new Error('network'); e3.code = 'network'; throw e3; }
    var d = null; try { d = await r.json(); } catch (e) {}
    if (!r.ok) {
      var msg = (d && (d.message || d.error)) || '';
      var e4 = new Error(msg || 'failed'); e4.code = /device_unknown/.test(msg) ? 'device_unknown' : r.status >= 500 || !r.status ? 'network' : 'failed';
      throw e4;
    }
    // Essen dazu: Fehler (Funktion noch nicht eingespielt, kurz kein Netz) lassen den Block nur weg
    try {
      var re = await fetch(URL_ + '/rest/v1/rpc/hh_dashboard_essen', { method: 'POST', cache: 'no-store',
        headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_token: tok }) });
      if (re.ok) d.meal = await re.json();
    } catch (e) { /* ohne Essen weiter */ }
    return d;
  }

  async function laden() {
    clearTimeout(ladeT);
    try {
      D = await hole();
      standAt = Date.now(); offlineSeit = 0;
      if (!DEMO) store.set(LAST, JSON.stringify({ at: standAt, d: D }));
      zeichnen();
    } catch (e) {
      if (e.code === 'device_unknown' || e.code === 'no_token') {
        // Entkoppelt: nichts mehr zeigen, auch nicht die zwischengespeicherten Daten
        D = null; store.set(LAST, null);
        if (e.code === 'device_unknown') store.set(TOKEN, null);
        return nichtGekoppelt(e.code === 'device_unknown');
      }
      if (!offlineSeit) offlineSeit = Date.now();
      if (D) zeichnen(); else hinweis('📡', 'Keine Verbindung', 'Die Ansicht versucht es gleich noch einmal.');
    }
    naechsteAt = Date.now() + (offlineSeit ? 60 * 1000 : DATEN_MS);
    ladeT = setTimeout(laden, naechsteAt - Date.now());
    fusszeile();
  }

  // ---------------------------------------------------------------- Zeichnen
  function member(id) { return D && D.members.filter(function (m) { return m.id === id; })[0]; }
  function av(m) { return m ? '<span class="av" style="--c:' + esc(m.color || '#ffcb05') + '">' + esc(m.avatar || '🙂') + '</span>' : ''; }
  function faellig(t) {
    if (t.due_in >= 0) return 'heute';
    if (t.due_in === -1) return '<span class="ue">seit gestern fällig</span>';
    return '<span class="ue">seit ' + (-t.due_in) + ' Tagen überfällig</span>';
  }

  function zeichnen() {
    if (!D) return;
    $('hName').textContent = (D.household.emoji ? D.household.emoji + ' ' : '') + D.household.name;
    document.title = D.household.name + ' · Wohnzimmer-Ansicht';
    $('raster').innerHTML = '<section class="spalte">' + links() + '</section><section class="spalte">' + mitte() + '</section><section class="spalte">' + rechts() + '</section>';
    passen();
    maschinenTick();
    fusszeile();
  }

  // Essen heute (und morgen): nur Information, kein Haken, keine Punkte
  function essen() {
    var m = D.meal; if (!m || (!m.today && !m.tomorrow)) return '';
    var txt = function (e) { return e ? esc(e.name || e.label) + (e.name && e.label ? ' <small>' + esc(e.label) + '</small>' : '') : ''; };
    return '<div class="block essen-box"><div class="sec-h"><h2>Heute zu essen</h2><span>Essensplan</span></div>' +
      (m.today ? '<div class="essen"><span class="em">' + esc(m.today.name ? m.today.emoji : '🍴') + '</span><b>' + txt(m.today) + '</b></div>'
        : '<p class="mehr">Für heute ist nichts geplant.</p>') +
      (m.tomorrow ? '<p class="essen-morgen">Morgen: ' + esc(m.tomorrow.name ? m.tomorrow.emoji + ' ' : '') + txt(m.tomorrow) + '</p>' : '') + '</div>';
  }

  function links() {
    var x = D.done_today.length, y = x + D.open.length, anteil = y ? x / y : 1, u = 2 * Math.PI * 52;
    var max = Math.max.apply(null, D.week.map(function (w) { return w.done; }).concat([1]));
    return essen() + '<div class="block"><div class="sec-h"><h2>Heute</h2></div><div class="ring-box">' +
      '<div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="bg" cx="60" cy="60" r="52"/>' +
        '<circle class="fg" cx="60" cy="60" r="52" stroke-dasharray="' + u.toFixed(1) + '" stroke-dashoffset="' + (u * (1 - anteil)).toFixed(1) + '"/></svg>' +
        '<div class="mitte"><span class="zahl">' + x + '<small>/' + y + '</small></span><span class="wort">erledigt</span></div></div>' +
      '<p class="ring-text">' + (!y ? 'Heute steht nichts an.' : x === y ? 'Alles geschafft! 🎉' : (y - x) + ' noch offen') + '</p></div></div>' +
      '<div class="block wachsen"><div class="sec-h"><h2>Diese Woche</h2><span>erledigt</span></div><div class="woche">' + D.week.map(function (w, i) {
        var cls = w.day === D.today ? ' heute' : w.day > D.today ? ' spaeter' : '';
        return '<div class="tag' + cls + '"><span class="n">' + (w.day > D.today ? '' : w.done) + '</span>' +
          '<span class="saeule" style="height:' + (w.day > D.today ? 12 : Math.max(3, Math.round(78 * w.done / max))) + '%"></span><span class="wt">' + WT[i] + '</span></div>';
      }).join('') + '</div></div>';
  }

  function mitte() {
    var offen = D.open.slice().sort(function (a, b) { return (b.urgent - a.urgent) || (a.due_in - b.due_in) || (b.level - a.level) || a.title.localeCompare(b.title, 'de'); });
    return '<div class="block wachsen"><div class="sec-h"><h2>Noch offen</h2><span>' + offen.length + '</span></div><div class="liste" data-passen>' +
      (offen.length ? offen.map(function (t) {
        var m = t.who && member(t.who), ort = [t.place, t.rooms_total ? t.rooms_done + '/' + t.rooms_total + ' Räume' : ''].filter(Boolean).join(' · ');
        var wer = t.mode === 'frei' || !m ? '<span class="wer frei">' + (t.mode === 'frei' ? '🙋 wer Zeit hat' : 'niemand') + '</span>' : '<span class="wer">' + av(m) + esc(m.name) + '</span>';
        return '<div class="aufgabe' + (t.due_in < 0 ? ' ueber' : '') + (t.urgent ? ' dringend' : '') + '"><span class="em">' + hhSymbol(t.emoji) + '</span>' +
          '<span class="was"><b>' + esc(t.title) + '</b><small>' + faellig(t) + (ort ? ' · ' + esc(ort) : '') + '</small></span>' + wer + '</div>';
      }).join('') : '<div class="leer"><b>Alles erledigt</b>Für heute ist nichts mehr offen.</div>') + '</div></div>' +
      '<div class="block erledigt-box"><div class="sec-h"><h2>Zuletzt erledigt</h2><span>heute</span></div><div class="liste" data-passen>' +
      (D.done_today.length ? D.done_today.map(function (l) {
        var m = member(l.who);
        return '<div class="erledigt"><span class="em">' + hhSymbol(l.emoji) + '</span><s>' + esc(l.title) + '</s><span class="wann">' + hhmm(l.at) + (m ? ' · <b>' + esc(m.name) + '</b>' : '') + '</span></div>';
      }).join('') : '<p class="mehr">Heute noch nichts.</p>') + '</div></div>';
  }

  function rechts() {
    var ms = D.machines || [], leute = D.members.slice().sort(function (a, b) { return b.points - a.points; });
    var max = Math.max.apply(null, leute.map(function (m) { return m.points; }).concat([1]));
    var top = leute.length > 1 && leute[0].points > 0 && leute[0].points > leute[1].points && D.household.show_winner !== false ? leute[0].id : null;
    return '<div class="block"><div class="sec-h"><h2>Maschinen</h2><span>' + ms.filter(function (m) { return m.run; }).length + ' aktiv</span></div><div class="liste">' +
      (ms.length ? ms.map(function (m) {
        return '<div class="maschine" data-m="' + esc(m.id) + '"' + (m.run ? ' data-start="' + new Date(m.run.started_at).getTime() + '" data-ende="' + new Date(m.run.ends_at).getTime() + '"' : '') + '>' +
          '<div class="zeile"><span class="em">' + esc(m.emoji) + '</span><span class="was"><b>' + esc(m.name) + '</b><small data-st></small></span><span class="rest" data-rest></span></div>' +
          '<div class="balken" data-bk><i></i></div></div>';
      }).join('') : '<p class="mehr">Keine Maschinen eingerichtet.</p>') + '</div></div>' +
      '<div class="block wachsen"><div class="sec-h"><h2>Punkte · Woche</h2></div><div class="punkte">' + leute.map(function (m) {
        return '<div class="person" style="--c:' + esc(m.color || '#ffcb05') + '">' + av(m) + '<span class="name">' + esc(m.name) + (m.id === top ? ' 👑' : '') + '</span>' +
          '<span class="p">' + m.points + '</span><span class="bar"><i style="width:' + Math.round(100 * m.points / max) + '%"></i></span></div>';
      }).join('') + '</div></div>';
  }

  // Maschinen lokal weiterzaehlen (Restzeit, Balken, "fertig seit")
  function maschinenTick() {
    if (!D) return;
    document.querySelectorAll('.maschine[data-m]').forEach(function (el) {
      var m = (D.machines || []).filter(function (x) { return x.id === el.dataset.m; })[0]; if (!m) return;
      var st = el.querySelector('[data-st]'), rest = el.querySelector('[data-rest]'), bk = el.querySelector('[data-bk]');
      var ort = m.place ? ' · ' + m.place : '';
      if (!m.run) {
        el.className = 'maschine aus'; bk.hidden = true; rest.textContent = '';
        st.textContent = 'aus' + (m.last_end && new Date(m.last_end).toDateString() === new Date().toDateString() ? ' · zuletzt fertig ' + hhmm(m.last_end) : '') + ort;
        return;
      }
      var start = +el.dataset.start, ende = +el.dataset.ende, jetzt = Date.now(), wer = member(m.run.who);
      if (ende <= jetzt) {
        el.className = 'maschine fertig'; bk.hidden = true; rest.textContent = '✓';
        st.textContent = 'fertig seit ' + hhmm(ende) + ' · ausräumen!';
        return;
      }
      var min = Math.ceil((ende - jetzt) / 60000);
      el.className = 'maschine laeuft'; bk.hidden = false;
      rest.textContent = min >= 60 ? Math.floor(min / 60) + ':' + String(min % 60).padStart(2, '0') + ' h' : min + ' min';
      st.textContent = 'läuft bis ' + hhmm(ende) + (wer ? ' · ' + wer.name : '') + ort;
      bk.firstChild.style.width = Math.min(100, Math.max(2, 100 * (jetzt - start) / Math.max(1, ende - start))).toFixed(1) + '%';
    });
  }

  // Listen auf die Hoehe kuerzen: was nicht passt, wird zu "+ n weitere"
  function passen() {
    document.querySelectorAll('[data-passen]').forEach(function (l) {
      var alt = l.querySelector('.mehr.rest'); if (alt) alt.remove();
      var kids = Array.prototype.slice.call(l.children); kids.forEach(function (k) { k.hidden = false; });
      if (l.scrollHeight <= l.clientHeight + 1) return;
      var weg = 0, mehr = document.createElement('p'); mehr.className = 'mehr rest'; l.appendChild(mehr);
      for (var i = kids.length - 1; i >= 0 && l.scrollHeight > l.clientHeight + 1; i--) { kids[i].hidden = true; weg++; mehr.textContent = '+ ' + weg + ' weitere'; }
    });
  }
  window.addEventListener('resize', function () { clearTimeout(passen.t); passen.t = setTimeout(passen, 150); });

  function fusszeile() {
    var off = $('offline');
    off.hidden = !offlineSeit; off.textContent = offlineSeit ? 'keine Verbindung seit ' + hhmm(offlineSeit) : '';
    $('stand').textContent = !D ? '' : 'Stand ' + hhmm(standAt) + (naechsteAt ? ' · aktualisiert sich automatisch um ' + hhmm(naechsteAt) : '') + ' · F5 oder nach unten ziehen = neu laden';
    $('gekoppelt').textContent = D ? 'Gerät gekoppelt mit ' + D.household.name : '';
  }

  function hinweis(em, titel, text) {
    $('raster').innerHTML = '<div class="hinweis"><div class="em">' + em + '</div><h2>' + esc(titel) + '</h2>' + text + '</div>';
  }
  function nichtGekoppelt(war) {
    $('hName').textContent = 'Wohnzimmer-Ansicht';
    $('start').hidden = true; $('vollbildKlein').hidden = true;
    hinweis(war ? '🔌' : '📺', war ? 'Gerät nicht mehr gekoppelt' : 'Dieses Gerät ist noch nicht gekoppelt',
      '<p>' + (war ? 'Jemand aus dem Haushalt hat dieses Gerät entkoppelt. Die Ansicht zeigt deshalb nichts mehr an.' : 'Die Wohnzimmer-Ansicht zeigt Aufgaben, Maschinen und Punkte eines Haushalts, ohne Anmeldung und nur zum Lesen.') + '</p>' +
      '<p>Zum ' + (war ? 'erneuten ' : '') + 'Koppeln auf skeison.de/haushalt unter <b>Haushalt → Ansichten → Wohnzimmer-Ansicht</b> einen Link erzeugen und auf diesem Gerät öffnen.</p>');
    fusszeile();
  }

  // ---------------------------------------------------------------- Uhr und Nacht
  function uhr() {
    var n = new Date();
    $('uhr').textContent = hhmm(n);
    $('datum').textContent = n.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    var h = n.getHours();
    document.body.classList.toggle('ist-nacht', q.has('nacht') || h >= 22 || h < 7);
  }
  setInterval(function () {
    uhr();
    maschinenTick();
    // Datumswechsel: neu laden, damit "heute" stimmt
    if (D && D.today && dayStr(new Date()) !== D.today && !offlineSeit && !laden.busy) { laden.busy = true; laden().finally(function () { laden.busy = false; }); }
  }, 1000);
  function dayStr(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // Ganze Seite alle 5 Stunden neu (neuer Code nach einem Update); nur wenn die Seite selbst erreichbar ist
  setTimeout(function neu() {
    fetch(location.pathname, { method: 'HEAD', cache: 'no-store' }).then(function (r) { if (r.ok) { store.set(STARTED, '1'); location.reload(); } else throw 0; })
      .catch(function () { setTimeout(neu, 10 * 60 * 1000); });
  }, SEITE_MS);

  // ---------------------------------------------------------------- Vollbild und Display an
  var sperre = null;
  async function wachHalten() {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible' || sperre) return;
    try { sperre = await navigator.wakeLock.request('screen'); sperre.addEventListener('release', function () { sperre = null; }); } catch (e) { /* z. B. Energiesparmodus */ }
  }
  function istVollbild() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement) || matchMedia('(display-mode: fullscreen)').matches;
  }
  function vollbild() {
    var el = document.documentElement, f = el.requestFullscreen || el.webkitRequestFullscreen;
    if (f && !istVollbild()) { try { var p = f.call(el, { navigationUI: 'hide' }); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
    wachHalten();
    $('start').hidden = true; $('vollbildKlein').hidden = true;
    try { sessionStorage.setItem(STARTED, '1'); } catch (e) {}
  }
  $('startBtn').addEventListener('click', vollbild);
  $('vollbildKlein').addEventListener('click', vollbild);
  $('ohneBtn').addEventListener('click', function () { $('start').hidden = true; wachHalten(); try { sessionStorage.setItem(STARTED, '1'); } catch (e) {} });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { wachHalten(); if (D && Date.now() - standAt > 60 * 1000) laden(); }
  });
  function startAnzeigen() {
    var kann = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
    if (!kann || istVollbild() || q.has('ohne-start')) return;
    var schon = false; try { schon = sessionStorage.getItem(STARTED) || store.get(STARTED); } catch (e) {}
    store.set(STARTED, null);
    if (!schon) { $('start').hidden = false; return; }
    // Nach dem automatischen Neuladen: nur ein kleiner Knopf, der von selbst verschwindet
    $('vollbildKlein').hidden = false;
    setTimeout(function () { $('vollbildKlein').hidden = true; }, 30000);
  }

  // ---------------------------------------------------------------- Herunterziehen zum Neuladen (Touch)
  (function () {
    var y0 = null, dy = 0, zug = $('ziehen'), txt = $('ziehenText'), GRENZE = 90;
    function setze(px) { zug.style.transform = 'translate(-50%, ' + (px - 60) + 'px)'; }
    document.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1 || !$('start').hidden) return;
      y0 = e.touches[0].clientY; dy = 0; zug.classList.remove('zurueck', 'bereit');
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (y0 == null) return;
      dy = e.touches[0].clientY - y0;
      if (dy <= 0) { setze(-60); return; }
      e.preventDefault();
      var px = Math.min(140, dy * .55);
      setze(px);
      var bereit = px >= GRENZE * .55 + 20;
      zug.classList.toggle('bereit', bereit);
      txt.textContent = bereit ? 'Loslassen zum Aktualisieren' : 'Nach unten ziehen …';
    }, { passive: false });
    document.addEventListener('touchend', function () {
      if (y0 == null) return;
      var bereit = zug.classList.contains('bereit');
      y0 = null; zug.classList.add('zurueck');
      if (!bereit) { setze(-60); return; }
      txt.textContent = 'Aktualisiere …'; zug.classList.remove('bereit'); setze(70);
      laden().finally(function () { txt.textContent = offlineSeit ? 'Keine Verbindung' : 'Aktuell ✓'; setTimeout(function () { setze(-60); }, 900); });
    });
  })();

  // ---------------------------------------------------------------- Demo (ohne Datenbank)
  function demo() {
    var now = Date.now(), M = 60000, H = 60 * M;
    var heute = new Date(), iso = function (t) { return new Date(t).toISOString(); };
    var wk = new Date(heute); wk.setDate(heute.getDate() - (heute.getDay() + 6) % 7);
    var A = 'a0000000-0000-0000-0000-00000000000a', B = 'b0000000-0000-0000-0000-00000000000b', E = 'e0000000-0000-0000-0000-00000000000e';
    var heuteIdx = (heute.getDay() + 6) % 7, zahlen = [7, 5, 9, 6, 8, 4, 6];
    var vor = function (min) { return iso(now - min * M); };
    return {
      now: iso(now), today: dayStr(heute), week_start: dayStr(wk),
      household: { name: 'WG Sonnenweg', emoji: '🏡', show_winner: true }, device: 'Wohnzimmer',
      members: [
        { id: E, name: 'Eric', avatar: '🦊', color: '#ffcb05', points: 34, done: 15 },
        { id: A, name: 'Anna', avatar: '🌻', color: '#ff8a65', points: 41, done: 17 },
        { id: B, name: 'Ben', avatar: '🐻', color: '#64b5f6', points: 27, done: 12 }],
      open: [
        { id: '1', title: 'Bad putzen', emoji: '🛁', place: 'Bad', due_in: -3, level: 3, urgent: true, mode: 'rotation', who: B, rooms_total: 0, rooms_done: 0 },
        { id: '2', title: 'Müll rausbringen', emoji: '🗑️', place: 'Küche', due_in: -1, level: 2, urgent: false, mode: 'rotation', who: E, rooms_total: 0, rooms_done: 0 },
        { id: '3', title: 'Staubsaugen', emoji: '🧹', place: 'Erdgeschoss', due_in: 0, level: 2, urgent: false, mode: 'rotation', who: A, rooms_total: 5, rooms_done: 2 },
        { id: '4', title: 'Einkaufen', emoji: '🛒', place: 'Einkauf', due_in: 0, level: 2, urgent: false, mode: 'frei', who: null, rooms_total: 0, rooms_done: 0 },
        { id: '5', title: 'Pflanzen gießen', emoji: '🪴', place: 'Wohnzimmer', due_in: 0, level: 1, urgent: false, mode: 'fest', who: A, rooms_total: 0, rooms_done: 0 },
        { id: '6', title: 'Wäsche zusammenlegen', emoji: '🧺', place: 'Wäsche', due_in: 0, level: 1, urgent: false, mode: 'frei', who: null, rooms_total: 0, rooms_done: 0 }],
      done_today: [
        { title: 'Spülmaschine ausräumen', emoji: '🍽️', who: B, at: vor(25), points: 1 },
        { title: 'Katzenklo', emoji: '🐾', who: E, at: vor(95), points: 1 },
        { title: 'Küche wischen', emoji: '🧽', who: A, at: vor(170), points: 2 },
        { title: 'Frühstückstisch abräumen', emoji: '☕', who: A, at: vor(300), points: 1 }],
      week: WT.map(function (_, i) { var d = new Date(wk); d.setDate(wk.getDate() + i); return { day: dayStr(d), done: i < heuteIdx ? zahlen[i] : i === heuteIdx ? 4 : 0 }; }),
      machines: [
        { id: 'm1', name: 'Waschmaschine', emoji: '🧺', minutes: 120, place: 'Keller', run: { started_at: iso(now - 78 * M), ends_at: iso(now + 42 * M), who: A, status: 'running' }, last_end: null },
        { id: 'm2', name: 'Spülmaschine', emoji: '🍽️', minutes: 150, place: 'Küche', run: { started_at: iso(now - 150 * M - 38 * M), ends_at: iso(now - 38 * M), who: E, status: 'ready' }, last_end: null },
        { id: 'm3', name: 'Trockner', emoji: '🌀', minutes: 90, place: 'Keller', run: null, last_end: iso(now - 5 * H) }],
      meal: { today: { name: 'Spaghetti Bolognese', emoji: '🍝', label: '' }, tomorrow: { name: '', emoji: '🍽️', label: 'Essen gehen' } }
    };
  }

  // ---------------------------------------------------------------- Start
  uhr();
  if (!DEMO) {
    try { var c = JSON.parse(store.get(LAST)); if (c && c.d && store.get(TOKEN)) { D = c.d; standAt = c.at; zeichnen(); } } catch (e) {}
  }
  if (DEMO || store.get(TOKEN)) startAnzeigen();
  wachHalten();
  laden().then(function () {
    // Demo "offline": einmal erfolgreich laden, danach Verbindung weg (zeigt den Hinweis und die alten Daten)
    if (DEMO && q.has('offline')) { standAt = Date.now() - 14 * 60000; laden().then(function () { offlineSeit = Date.now() - 9 * 60000; fusszeile(); }); }
  });
})();
