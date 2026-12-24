// Skeison Games: Kartenspiel-Tracker (Reiter "Runde" und "Statistik"); Sammlung steht in sammlung.js/scan.js, Kalender und Hub in kalhub.js.
// Ablauf: Treffen starten -> Spieler (Freunde/Bekannte oder Gaeste) -> Spiel waehlen -> ein Tipp auf eine Kachel = ein
// Rundensieg -> Treffen beenden mit Tagessieger-Podium. Datenbank: supabase/spiele.sql und spiele_statistik.sql (Tabellen sp_*, RLS).
//
// Offline zuerst: Jede Aenderung ist ein Eintrag in der Warteschlange Q (localStorage sg-queue-<konto>), die Seite
// vergibt dafuer die IDs selbst. Angezeigt wird S (zuletzt vom Server bestaetigt, sg-cache-<konto>) plus Q. flush()
// schickt Q der Reihe nach ab; doppelt gesendete Zeilen (409) gelten als gespeichert. Ohne Netz bleibt Q liegen und
// geht beim naechsten "online", alle 20 s oder beim naechsten Oeffnen raus.
// In der Android-App (window.GamesNative) bleibt der Bildschirm waehrend eines Treffens an.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NATIVE = window.GamesNative || null;
  if (NATIVE) document.documentElement.classList.add('in-app');
  function native(o) { if (NATIVE) try { NATIVE.postMessage(JSON.stringify(o)); } catch (e) {} }
  // Hell/dunkel (assets/mode.js): Leistenfarbe im Browser und in der App mitziehen
  function modeChanged() {
    var light = window.WLMode && WLMode.current() === 'light';
    var meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = light ? '#ece6da' : '#060605';
    native({ t: 'mode', light: !!light });
  }
  document.addEventListener('wl:mode', modeChanged);
  modeChanged();

  var main = $('inhalt');
  var S = null, Q = [], view = 'runde', podiumFor = null, inflight = null, busy = false, offline = false, hitTile = null;
  var GAME_EMOJI = ['🃏', '🎲', '♦️', '♣️', '🀄', '🎯', '🧩', '🏆', '🍀', '🔥', '🐉', '⭐'];
  var GUEST_COLORS = ['#ff9f43', '#54a0ff', '#5f27cd', '#1dd1a1', '#ff6b6b', '#c8d6e5', '#feca57', '#48dbfb'];

  // ---------------------------------------------------------------- Helfer
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16); crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function nowIso() { return new Date().toISOString(); }
  function key(k) { return 'sg-' + k + '-' + Api.user.id; }
  function getLocal(k, d) { try { var v = JSON.parse(localStorage.getItem(key(k))); return v == null ? d : v; } catch (e) { return d; } }
  function setLocal(k, v) { try { if (v == null) localStorage.removeItem(key(k)); else localStorage.setItem(key(k), JSON.stringify(v)); } catch (e) {} }
  function save() { setLocal('cache', S); setLocal('queue', Q); }
  function first(n) { return String(n || '').split(' ')[0]; }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
  function color(p) { return /^#[0-9a-f]{6}$/i.test(p && p.color || '') ? p.color : p && p.guest_name ? GUEST_COLORS[hash(p.guest_name) % GUEST_COLORS.length] : '#ffcb05'; }
  function av(p, cls) {
    if (!p) return '';
    var pic = p.avatar_url && /\/storage\/v1\/object\/public\/avatars\//.test(p.avatar_url);
    var inner = pic ? '<img src="' + esc(p.avatar_url) + '" alt="" loading="lazy">'
      : p.guest_name ? esc(String(p.guest_name).trim().charAt(0).toUpperCase()) : esc(p.avatar || '🙂');
    return '<span class="av' + (p.guest_name ? ' guest' : '') + (cls ? ' ' + cls : '') + '" style="--c:' + color(p) + '" aria-hidden="true">' + inner + '</span>';
  }
  function time(ts) { return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }
  function day(ts) { return new Date(ts).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }); }
  function errText(e) {
    var c = (e && (e.code || e.message)) || '';
    var map = { network: 'Keine Verbindung. Bitte gleich noch einmal versuchen.', no_profile: 'Bitte zuerst einmal die Wunschliste öffnen, damit dein Profil angelegt wird.',
      invalid_grant: 'E-Mail oder Passwort stimmen nicht.', invalid_credentials: 'E-Mail oder Passwort stimmen nicht.', row_level: 'Dafür fehlen die Rechte.',
      not_connected: 'Nur verbundene Personen lassen sich zuordnen.', already_in: 'Die Person ist in diesem Treffen schon dabei.', forbidden: 'Dafür fehlen die Rechte.',
      invalid_code: 'Das Treffen ist schon vorbei oder der Code stimmt nicht.' };
    for (var k in map) if (c.indexOf(k) >= 0) return map[k];
    return 'Das hat nicht geklappt (' + esc(c || 'Fehler') + ').';
  }

  // ---------------------------------------------------------------- Zustand: S (Server) + Q (Warteschlange)
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function meetingIn(st, id) { return st.open.filter(function (m) { return m.id === id; })[0] || st.recent.filter(function (m) { return m.id === id; })[0]; }
  function applyOp(st, op) {
    var r = op.row || {}, m = meetingIn(st, r.meeting_id || op.id);
    switch (op.k) {
      case 'meeting':
        if (!meetingIn(st, r.id)) st.open.unshift({ id: r.id, created_by: st.me.id, place: r.place || '', current_game: null, started_at: r.started_at, ended_at: null, grp_group: r.grp_group || null, grp_event: r.grp_event || null, players: [], rounds: [] });
        break;
      case 'drop':
        st.open = st.open.filter(function (x) { return x.id !== op.id; }); st.recent = st.recent.filter(function (x) { return x.id !== op.id; });
        break;
      case 'player':
        if (m && !m.players.some(function (p) { return p.id === r.id; })) m.players.push(Object.assign({ id: r.id, user_id: r.user_id || null, guest_name: r.guest_name || null, sort: r.sort }, op.show || {}));
        break;
      case 'unplayer':
        st.open.concat(st.recent).forEach(function (x) {
          x.players = x.players.filter(function (p) { return p.id !== op.id; });
          x.rounds = x.rounds.filter(function (q) { return q.winner !== op.id; });
        });
        break;
      case 'game':
        if (!st.games.some(function (g) { return g.id === r.id; })) st.games.push({ id: r.id, name: r.name, emoji: r.emoji, builtin: false, mine: true });
        break;
      case 'round':
        if (m && !m.rounds.some(function (q) { return q.id === r.id; })) m.rounds.push({ id: r.id, game_id: r.game_id, winner: r.winner, created_at: r.created_at });
        break;
      case 'unround':
        st.open.concat(st.recent).forEach(function (x) { x.rounds = x.rounds.filter(function (q) { return q.id !== op.id; }); });
        break;
      case 'patch':
        if (!m) break;
        Object.assign(m, op.patch);
        if (op.patch.ended_at && st.open.indexOf(m) >= 0) { st.open.splice(st.open.indexOf(m), 1); st.recent.unshift(m); }
        break;
    }
  }
  function V() { var st = clone(S); Q.forEach(function (op) { applyOp(st, op); }); return st; }

  // Neue Aenderung: noch nicht gesendete Gegenstuecke heben sich auf (Runde + Rueckgaengig = nichts zu senden)
  function push(op) {
    var waiting = function (o) { return o !== inflight; };
    if (op.k === 'unround') {
      var i = Q.findIndex(function (o) { return o.k === 'round' && o.row.id === op.id && waiting(o); });
      if (i >= 0) { Q.splice(i, 1); op = null; }
    } else if (op.k === 'unplayer') {
      var j = Q.findIndex(function (o) { return o.k === 'player' && o.row.id === op.id && waiting(o); });
      if (j >= 0) { Q = Q.filter(function (o) { return !(waiting(o) && ((o.k === 'player' && o.row.id === op.id) || (o.k === 'round' && o.row.winner === op.id))); }); op = null; }
    } else if (op.k === 'drop') {
      var k = Q.findIndex(function (o) { return o.k === 'meeting' && o.row.id === op.id && waiting(o); });
      if (k >= 0) { Q = Q.filter(function (o) { return !waiting(o) || opMeeting(o) !== op.id; }); op = null; }
    }
    if (op) Q.push(op);
    save(); syncBadge(); flush();
  }

  // Zu welchem Treffen gehoert eine Aenderung? (Rueckgaengig-Eintraege tragen nur die Runde/den Spieler)
  function opMeeting(o) { return o.k === 'meeting' ? o.row.id : o.row ? o.row.meeting_id : o.k === 'patch' || o.k === 'drop' ? o.id : null; }

  function send(op) {
    var r = op.row;
    switch (op.k) {
      case 'meeting': return Api.insert('sp_meetings', [Object.assign({ id: r.id, place: r.place, started_at: r.started_at }, r.grp_event ? { grp_group: r.grp_group, grp_event: r.grp_event } : {})]);
      // Ergebnis in den Gruppen-Kalender (ein zweites Senden scheitert am eindeutigen Index: 409, gilt als gespeichert)
      case 'kal': return Api.rpc('grp_save_event', r.args);
      case 'drop': return Api.remove('sp_meetings', 'id=eq.' + op.id);
      case 'player': return Api.insert('sp_meeting_players', [r]);
      case 'unplayer': return Api.remove('sp_meeting_players', 'id=eq.' + op.id);
      case 'game': return Api.insert('sp_games', [{ id: r.id, name: r.name, emoji: r.emoji }]);
      case 'round': return Api.insert('sp_rounds', [r]);
      case 'unround': return Api.remove('sp_rounds', 'id=eq.' + op.id);
      case 'patch': return Api.update('sp_meetings', 'id=eq.' + op.id, op.patch);
    }
    return Promise.resolve();
  }
  async function flush() {
    if (busy || !Q.length || !Api.user) return;
    busy = true;
    var sent = false;
    try {
      while (Q.length) {
        var op = inflight = Q[0];
        try { await send(op); }
        catch (e) {
          if (e.status === 409) { /* schon gespeichert (doppelt gesendet) */ }
          else if (e.code === 'network' || !e.status || e.status >= 500 || e.status === 401) { offline = true; break; }
          else { console.warn('Skeison Games: Aenderung abgelehnt', op, e); toast('Eine Änderung wurde vom Server abgelehnt (' + (e.code || e.status) + ').'); }
        }
        offline = false;
        applyOp(S, op);
        if (Q[0] === op) Q.shift();
        sent = true;
        save();
      }
    } finally { inflight = null; busy = false; syncBadge(); }
    // Alles raus: einmal frisch laden (Runden anderer Handys am selben Tisch)
    if (sent && !Q.length && !dlgOpen) load().then(render, function () {});
  }
  window.addEventListener('online', function () { offline = false; flush(); });
  window.addEventListener('offline', function () { offline = true; syncBadge(); });
  setInterval(function () { if (Q.length) flush(); }, 20000);

  async function load() {
    try {
      var r = await Api.rpc('sp_state');
      S = r; offline = false; save();
    } catch (e) {
      if (e.code === 'network' && S) { offline = true; return; }
      throw e;
    } finally { syncBadge(); }
  }

  function syncBadge() {
    var b = $('sync'); if (!b) return;
    b.hidden = !Api.user;
    b.className = 'sync' + (Q.length ? (offline || navigator.onLine === false ? ' off' : ' wait') : offline ? ' off' : '');
    $('syncText').textContent = Q.length ? (offline || navigator.onLine === false ? 'offline · ' + Q.length + ' ausstehend' : 'sendet ' + Q.length + ' …')
      : offline ? 'offline' : 'gespeichert';
  }

  // ---------------------------------------------------------------- Meldung unten
  var toastT;
  function toast(text, undo) {
    $('toastText').textContent = text;
    var b = $('toastBtn'); b.hidden = !undo; b.onclick = function () { $('toast').classList.remove('show'); undo(); };
    $('toast').classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { $('toast').classList.remove('show'); }, undo ? 5000 : 3000);
  }

  // ---------------------------------------------------------------- Fenster (eines fuer alles)
  var dlg = $('dlg'), dlgOpen = false, dlgSubmit = null, dlgAfter = null, selfBack = false, pendingAfter = null;
  function openDlg(o) {
    $('dlgEyebrow').textContent = o.eyebrow || 'Skeison Games';
    $('dlgTitle').textContent = o.title;
    var old = $('dlgBody'), nb = old.cloneNode(false);
    nb.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
    old.parentNode.replaceChild(nb, old);
    nb.innerHTML = o.body || '';
    $('dlgFoot').innerHTML = o.foot || '';
    $('dlgFoot').hidden = !o.foot;
    $('dlgFoot').onclick = null;
    dlgSubmit = o.submit || null; dlgAfter = o.after || null;
    if (!dlg.open) {
      dlg.showModal();
      if (!dlgOpen) { dlgOpen = true; try { history.pushState({ sgDlg: 1 }, ''); } catch (e) {} }
    }
    if (o.init) o.init(nb);
    var f = nb.querySelector('[autofocus]'); if (f && !NATIVE && window.innerWidth > 760) f.focus();
  }
  function closeDlg() { if (dlg.open) dlg.close(); }
  var dlgClosers = [];
  dlg.addEventListener('close', function () {
    dlgClosers.forEach(function (f) { try { f(); } catch (e) {} });
    if (!dlgOpen) return;
    dlgOpen = false;
    var a = dlgAfter; dlgAfter = null;
    render();
    // Eigenen Verlaufseintrag entfernen; ein Folgefenster erst danach oeffnen, sonst schliesst das popstate es gleich wieder
    if (history.state && history.state.sgDlg) {
      selfBack = true; pendingAfter = a; history.back();
      setTimeout(runAfter, 400);
    } else if (a) a();
  });
  function runAfter() { var a = pendingAfter; pendingAfter = null; if (a) a(); }
  // Hintergrund schliesst nur, wenn Druecken UND Loslassen dort waren (sonst schliesst Text markieren und ausserhalb loslassen)
  function onBackdrop(e) { if (e.target !== dlg) return false; var r = dlg.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; }
  var schutz = SkZurueck.schutz(dlg);
  var downOnBackdrop = false;
  dlg.addEventListener('pointerdown', function (e) { downOnBackdrop = onBackdrop(e); });
  dlg.addEventListener('click', function (e) {
    if (e.target.closest('[data-close]')) { closeDlg(); return; }
    var bg = downOnBackdrop && onBackdrop(e); downOnBackdrop = false;
    if (bg) { if (SkZurueck.felder(dlg)) SkZurueck.wackeln(dlg); else closeDlg(); return; }   // mit Eingabefeldern offen bleiben
    var b = e.target.closest('[data-submit]'); if (b) { e.preventDefault(); submit(); }
  });
  window.addEventListener('popstate', function () {
    if (selfBack) { selfBack = false; runAfter(); return; }
    if (!dlgOpen) return;
    // Geaenderte Eingaben: beim ersten Zurueck offen bleiben, der Verlaufseintrag kommt wieder dazu
    if (!schutz.fragen()) { try { history.pushState({ sgDlg: 1 }, ''); } catch (e) {} return; }
    closeDlg();
  });
  async function submit() {
    if (!dlgSubmit) return;
    var btn = $('dlgFoot').querySelector('[data-submit]'), body = $('dlgBody');
    var old = body.querySelector('.err'); if (old) old.remove();
    if (btn) btn.disabled = true;
    try { await dlgSubmit(body); }
    catch (e) { body.insertAdjacentHTML('afterbegin', '<p class="err">' + (e.user ? esc(e.message) : errText(e)) + '</p>'); body.scrollTop = 0; }
    finally { if (btn) btn.disabled = false; }
  }
  function userErr(m) { var e = new Error(m); e.user = true; return e; }

  // ---------------------------------------------------------------- Auswertung
  function game(st, id) { return st.games.filter(function (g) { return g.id === id; })[0]; }
  function wins(m, pid, gid) { return m.rounds.filter(function (r) { return r.winner === pid && (!gid || r.game_id === gid); }).length; }
  // Rangliste: meiste Siege; bei Gleichstand gleicher Platz, wer zuerst gewonnen hat steht vorn
  function ranking(m) {
    var list = m.players.map(function (p) {
      var rs = m.rounds.filter(function (r) { return r.winner === p.id; });
      return { p: p, wins: rs.length, firstAt: rs.length ? rs[0].created_at : '9999' };
    }).sort(function (a, b) { return (b.wins - a.wins) || (a.firstAt < b.firstAt ? -1 : a.firstAt > b.firstAt ? 1 : 0); });
    list.forEach(function (x, i) { x.place = i && x.wins === list[i - 1].wins ? list[i - 1].place : i + 1; });
    return list;
  }
  // "Anna", "Anna & Eric", "Ben, Anna & Eric"
  function names(l) { return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' & ' + l[l.length - 1]; }
  function dayWinners(m) { var r = ranking(m); return r.length && r[0].wins ? r.filter(function (x) { return x.place === 1; }) : []; }

  // ---------------------------------------------------------------- Zeichnen
  function active() {
    var id = getLocal('active', null), st = V();
    return id ? st.open.filter(function (m) { return m.id === id; })[0] || null : null;
  }
  function setActive(id) { setLocal('active', id); }

  function render() {
    if (!Api.user || !S) return;
    Array.prototype.forEach.call($('tabs').children, function (b) {
      var on = b.dataset.v === view; b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('tabs').hidden = false;
    var me = S.me;
    $('meBtn').hidden = false; $('meBtn').innerHTML = av(me).replace('class="av', 'class="av me');
    syncBadge();
    var awake = false;
    if (view !== 'kalender' && window.KalHub) KalHub.leave();
    if (view === 'kalender' && window.KalHub) KalHub.kalender(main);
    else if (view === 'hub' && window.KalHub) main.innerHTML = KalHub.hub();
    else if (view === 'statistik') main.innerHTML = renderStats();
    else if (view === 'sammlung' && window.Sammlung) main.innerHTML = Sammlung.render();
    else if (podiumFor && meetingIn(V(), podiumFor)) main.innerHTML = renderPodium(meetingIn(V(), podiumFor));
    else { podiumFor = null; var m = active(); if (m) { main.innerHTML = renderMeeting(m); awake = true; } else main.innerHTML = renderStart(); }
    keepAwake(awake);
    if (hitTile) {
      var t = main.querySelector('[data-win="' + hitTile + '"]'); hitTile = null;
      if (t) { void t.offsetWidth; t.classList.add('hit'); setTimeout(function () { t.classList.remove('hit'); }, 850); }
    }
  }

  function renderStart() {
    var st = V();
    var open = st.open.map(function (m) {
      return '<button class="row" type="button" data-resume="' + m.id + '"><span class="cr">🃏</span><span class="grow"><b>' + esc(m.place || 'Spieleabend') + '</b>' +
        '<small>läuft seit ' + time(m.started_at) + ' · ' + m.rounds.length + ' Runden · ' + m.players.map(function (p) { return esc(first(p.name)); }).join(', ') + '</small></span>' +
        '<span class="go">Weiter →</span></button>';
    }).join('');
    var recent = st.recent.map(function (m) {
      var w = dayWinners(m);
      return '<button class="row" type="button" data-show="' + m.id + '"><span class="cr">' + (w.length ? '🏆' : '·') + '</span><span class="grow"><b>' +
        (w.length ? names(w.map(function (x) { return esc(first(x.p.name)); })) + (w.length > 1 ? ' gewinnen' : ' gewinnt') : 'Ohne Sieger') + '</b>' +
        '<small>' + day(m.started_at) + (m.place ? ' · ' + esc(m.place) : '') + ' · ' + m.rounds.length + ' Runden</small></span>' +
        '<span class="avs">' + m.players.slice(0, 5).map(function (p) { return av(p); }).join('') + '</span></button>';
    }).join('');
    return '<div class="view">' +
      '<section class="card hero start"><div><p class="eyebrow">Runde · Kartenspiel-Tracker</p><h1>Spieleabend starten</h1>' +
      '<p>Wer gewinnt heute? Leute dazuholen, Spiel wählen und nach jeder Runde auf das Gesicht des Gewinners tippen.</p>' +
      '<form id="startForm" novalidate><div class="field" style="margin:0"><label for="place">Ort (optional)</label>' +
      '<input class="inp" id="place" maxlength="60" placeholder="z. B. Bar, bei Ben" autocomplete="off"></div>' +
      '<button class="btn big" type="submit">Treffen starten</button></form></div>' +
      '<div class="start-bild" aria-hidden="true"><div><span>🃏</span><span>🏆</span></div></div></section>' +
      (open ? '<section><div class="sec-h"><h2>Läuft gerade</h2><span>' + st.open.length + '</span></div><div class="list">' + open + '</div></section>' : '') +
      '<section><div class="sec-h"><h2>Letzte Treffen</h2><span>' + st.recent.length + '</span></div>' +
      (recent ? '<div class="list">' + recent + '</div>' : '<div class="empty"><span class="em">🎴</span><b>Noch keine Treffen</b>Nach dem ersten Abend stehen hier die Tagessieger.</div>') +
      '</section></div>';
  }

  function renderMeeting(m) {
    var st = V(), g = game(st, m.current_game);
    var rk = ranking(m), top = rk.length && rk[0].wins ? rk[0].wins : 0;
    var players = m.players.slice().sort(function (a, b) { return a.sort - b.sort; });
    var tiles = players.map(function (p) {
      var w = wins(m, p.id), lead = top && w === top;
      return '<button class="tile' + (lead ? ' lead' : '') + '" type="button" data-win="' + p.id + '" aria-label="' + esc(p.name) + ' gewinnt die Runde">' +
        (lead ? '<span class="crown" aria-hidden="true">👑</span>' : '') + av(p) +
        '<span class="nm">' + esc(p.name) + '</span><span class="wins">' + w + '</span>' +
        '<span class="sub">' + (g ? esc(g.name) + ': ' + wins(m, p.id, g.id) : w === 1 ? 'Sieg' : 'Siege') + '</span><span class="plus" aria-hidden="true">+1</span></button>';
    }).join('');
    var last = m.rounds.slice(-8).reverse().map(function (r) {
      var p = m.players.filter(function (x) { return x.id === r.winner; })[0], gg = game(st, r.game_id);
      return p ? '<span class="chip" title="' + time(r.created_at) + '">' + av(p) + (gg ? esc(gg.emoji) : '') + '</span>' : '';
    }).join('');
    return '<div class="view">' +
      '<section class="meet-bar"><div class="info"><p class="eyebrow">Treffen läuft · seit ' + time(m.started_at) + '</p>' +
      '<h1>' + esc(m.place || 'Spieleabend') + '</h1><small>' + m.rounds.length + (m.rounds.length === 1 ? ' Runde' : ' Runden') + ' · ' + m.players.length + ' Spieler</small></div>' +
      '<button class="game-btn' + (g ? '' : ' none') + '" type="button" data-pick aria-haspopup="dialog"><span class="em">' + (g ? esc(g.emoji) : '🎴') + '</span>' +
      '<span>' + (g ? esc(g.name) : 'Spiel wählen') + '</span><span class="car">▾ wechseln</span></button>' +
      '<div class="acts"><button class="btn ghost small" type="button" data-players>＋ Spieler</button>' +
      '<button class="btn ghost small" type="button" data-undo' + (m.rounds.length ? '' : ' disabled') + '>↶ Rückgängig</button>' +
      '<button class="btn small" type="button" data-end>Beenden</button></div></section>' +
      '<section><div class="sec-h"><h2>Wer hat die Runde gewonnen?</h2><span>ein Tipp = ein Sieg</span></div>' +
      '<div class="tiles">' + tiles + '<button class="tile add" type="button" data-players><span class="av">＋</span><span class="nm">Spieler</span><span class="sub">dazuholen</span></button></div></section>' +
      (last ? '<section class="feed"><span>Letzte Runden:</span>' + last + '</section>' : '') +
      '</div>';
  }

  function renderPodium(m) {
    var st = V(), rk = ranking(m), w = dayWinners(m);
    var pod = [rk[1], rk[0], rk[2]].map(function (x, i) {
      if (!x) return '<div></div>';
      // Hoehe nach Platz, nicht nach Stelle: bei Gleichstand gleich hoch
      var cls = 'p' + (x.wins ? Math.min(x.place, 3) : 3), medal = x.wins ? ['🥇', '🥈', '🥉'][Math.min(x.place, 3) - 1] : '';
      return '<div class="pod ' + cls + '"><span class="medal">' + medal + '</span>' + av(x.p) + '<span class="nm">' + esc(x.p.guest_name || first(x.p.name)) + '</span>' +
        '<div class="block"><b>' + x.wins + '</b><span>' + (x.wins === 1 ? 'Sieg' : 'Siege') + '</span></div></div>';
    }).join('');
    var byGame = {};
    m.rounds.forEach(function (r) { (byGame[r.game_id] = byGame[r.game_id] || []).push(r); });
    var gameRows = Object.keys(byGame).map(function (gid) {
      var g = game(st, gid) || { name: 'Spiel', emoji: '🃏' }, rs = byGame[gid], cnt = {};
      rs.forEach(function (r) { cnt[r.winner] = (cnt[r.winner] || 0) + 1; });
      var best = Math.max.apply(null, Object.keys(cnt).map(function (k) { return cnt[k]; }));
      var who = m.players.filter(function (p) { return cnt[p.id] === best; });
      return '<tr><td>' + esc(g.emoji) + ' ' + esc(g.name) + '</td><td class="n">' + rs.length + '</td><td>' + who.map(function (p) { return '<span class="who">' + av(p) + esc(first(p.name)) + '</span>'; }).join(' ') + '</td></tr>';
    }).join('');
    return '<div class="view"><section class="card hero podium-wrap"><p class="eyebrow">' + day(m.started_at) + (m.place ? ' · ' + esc(m.place) : '') + ' · ' + m.rounds.length + ' Runden</p>' +
      '<h1>' + (w.length > 1 ? 'Gleichstand: ' + w.map(function (x) { return esc(first(x.p.name)); }).join(' & ') : w.length ? esc(w[0].p.name) + ' ist Tagessieger' : 'Keine Runden gespielt') + '</h1>' +
      '<p class="muted">' + (m.ended_at ? 'Beendet um ' + time(m.ended_at) : 'Zwischenstand') + '</p>' +
      '<div class="podium">' + pod + '</div><div class="podium-line"></div>' +
      (gameRows ? '<table class="res"><thead><tr><th>Spiel</th><th style="text-align:right">Runden</th><th>Meiste Siege</th></tr></thead><tbody>' + gameRows + '</tbody></table>' : '') +
      podiumGuests(m) +
      '<p style="margin:22px 0 0;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="btn ghost" type="button" data-again="' + m.id + '">Mit denselben Leuten neu starten</button>' +
      '<button class="btn" type="button" data-done>Fertig</button></p></section></div>';
  }

  function podiumGuests(m) {
    var saved = meetingIn(S, m.id); if (!saved || !m.ended_at) return '';
    var g = saved.players.filter(function (p) { return p.guest_name; });
    if (!g.length) return '';
    return '<p class="pod-guests"><span>Gäste mit Konto?</span>' + g.map(function (p) {
      return '<button type="button" class="btn ghost small" data-linkp="' + p.id + '" data-gname="' + esc(p.guest_name) + '">🔗 ' + esc(p.guest_name) + ' zuordnen</button>';
    }).join('') + '</p>';
  }

  // ---------------------------------------------------------------- Statistik (RPC sp_stats, supabase/spiele_statistik.sql)
  // Gerechnet wird in der Datenbank, nur ueber Treffen, die man sehen darf. Je Jahr zwischengespeichert (sg-stats-<jahr>),
  // offline zeigt der Reiter den letzten Stand. Runden in der Warteschlange fehlen, bis sie gesendet sind.
  var statYear = 'all', statBusy = {}, statTried = {}, statErr = null, histAll = false;
  function statKey(y) { return 'stats-' + y; }
  async function loadStats(y) {
    if (statBusy[y]) return;
    statBusy[y] = true; statTried[y] = Date.now();
    try {
      var r = await Api.rpc('sp_stats', { p_year: y === 'all' ? null : +y });
      r.at = nowIso(); setLocal(statKey(y), r); statErr = null;
    } catch (e) { statErr = e; }
    finally { statBusy[y] = false; }
    if (view === 'statistik' && statYear === y && !dlgOpen) render();
  }
  function dropStats() {
    statTried = {};
    try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('sg-stats-') === 0 && k.slice(-Api.user.id.length) === Api.user.id) localStorage.removeItem(k); }); } catch (e) {}
  }
  function pav(p, cls) { return av({ name: p.name, avatar: p.avatar, avatar_url: p.avatar_url, color: p.color, guest_name: p.guest ? p.name : null }, cls); }
  function dShort(d) { return d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : '–'; }
  function ago(d) {
    if (!d) return '';
    var n = Math.round((Date.now() - new Date(d + 'T12:00:00')) / 864e5);
    return n <= 0 ? 'heute' : n === 1 ? 'gestern' : n < 60 ? 'vor ' + n + ' Tagen' : n < 730 ? 'vor ' + Math.round(n / 30.4) + ' Monaten' : 'vor ' + Math.round(n / 365) + ' Jahren';
  }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : b); }

  function renderStats() {
    var y = statYear, d = getLocal(statKey(y), null);
    if (!statBusy[y] && (!statTried[y] || Date.now() - statTried[y] > 15000)) loadStats(y);
    if (!d) {
      return statErr && !statBusy[y] ? '<div class="empty" style="margin-top:20px"><span class="em">📡</span><b>Statistik nicht geladen</b>' + errText(statErr) +
        '<p><button class="btn" type="button" data-restats>Noch einmal</button></p></div>' : '<p class="loading">Rechnet …</p>';
    }
    var me = d.people.filter(function (p) { return p.me; })[0], others = d.people.filter(function (p) { return !p.me; });
    var years = ['all'].concat(d.years.map(String));
    var chips = '<div class="years" role="tablist" aria-label="Zeitraum">' + years.map(function (x) {
      return '<button type="button" role="tab" data-year="' + x + '" aria-selected="' + (x === String(y)) + '" class="' + (x === String(y) ? 'on' : '') + '">' + (x === 'all' ? 'Alle Jahre' : x) + '</button>';
    }).join('') + '</div>';
    var note = (offline || statErr) && d.at ? '<p class="stat-note">Offline: Stand vom ' + new Date(d.at).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '</p>'
      : Q.length ? '<p class="stat-note">' + plural(Q.length, 'Änderung wartet', 'Änderungen warten') + ' noch aufs Senden und ' + (Q.length === 1 ? 'fehlt' : 'fehlen') + ' hier.</p>' : '';
    if (!d.summary.meetings) {
      return '<div class="view">' + chips + note + '<div class="empty"><span class="em">📊</span><b>' + (y === 'all' ? 'Noch keine Treffen' : 'Keine Treffen ' + y) + '</b>' +
        'Nach dem ersten Spieleabend stehen hier Jahressieger, Direktvergleich, Serien und Abzeichen.</div></div>';
    }
    return '<div class="view stats">' + chips + note + statHero(d, y) + statBadges(d, y) + statRank(d) + statH2H(others) + statStreaks(d, me) +
      statPeople(others) + statHistory(d) + '</div>';
  }

  function statHero(d, y) {
    var s = d.summary, w = s.winner;
    var facts = [
      ['Treffen', s.meetings], ['Runden', s.rounds], ['Personen', s.players],
      ['Meistgespielt', s.top_game ? esc(s.top_game.emoji) + ' ' + esc(s.top_game.name) + '<small>' + plural(s.top_game.n, 'Runde', 'Runden') + '</small>' : '–'],
      ['Lieblingsort', s.top_place ? esc(s.top_place.place) + '<small>' + s.top_place.n + '×</small>' : '–']
    ].map(function (f) { return '<div class="fact"><span>' + f[0] + '</span><b>' + f[1] + '</b></div>'; }).join('');
    return '<section class="card hero stat-hero"><div class="sh-main"><p class="eyebrow">' + (y === 'all' ? 'Alle Spieleabende · seit ' + dShort(s.first) : 'Jahresrückblick ' + y + ' · ab 1. Januar') + '</p>' +
      (w ? '<div class="champ">' + pav(w, 'big') + '<div><h1>' + esc(w.name) + '</h1><p>' + (y === 'all' ? 'liegt insgesamt vorn' : 'ist Jahressieger ' + y) + ' · ' +
        plural(w.day_wins, 'Tagessieg', 'Tagessiege') + ' · ' + plural(w.round_wins, 'Rundensieg', 'Rundensiege') + '</p></div><span class="trophy" aria-hidden="true">🏆</span></div>'
        : '<h1>Noch kein Sieger</h1>') +
      '</div><div class="facts">' + facts + '</div></section>';
  }

  function statBadges(d, y) {
    var list = d.badges.filter(function (b) { return y === 'all' || b.year == null || b.year === +y; });
    if (!list.length) return '';
    var who = {}; d.people.forEach(function (p) { who[p.key] = p; });
    return '<section><div class="sec-h"><h2>Abzeichen</h2><span>' + list.length + '</span></div><div class="badges">' + list.map(function (b) {
      var p = who[b.key];
      return '<button type="button" class="badge k-' + esc(b.kind) + '"' + (p ? ' data-person="' + esc(b.key) + '"' : '') + '><span class="be">' + esc(b.emoji) + '</span><span class="bt"><b>' + esc(b.label) + '</b>' +
        '<small>' + (p ? esc(p.me ? 'Du' : p.name) : 'Ehemalige Person') + '</small></span>' + (p ? pav(p) : '') + '</button>';
    }).join('') + '</div></section>';
  }

  // Rangliste als Balken: Rundensiege, dazu Tagessiege und Quote
  function statRank(d) {
    var list = d.people.filter(function (p) { return p.rounds; });
    var max = Math.max.apply(null, list.map(function (p) { return p.wins; }).concat(1));
    return '<section><div class="sec-h"><h2>Rangliste</h2><span>Rundensiege</span></div><div class="bars">' + list.map(function (p, i) {
      return '<button type="button" class="bar' + (p.me ? ' me' : '') + '" data-person="' + esc(p.key) + '"><span class="pl">' + (i + 1) + '</span>' + pav(p) +
        '<span class="bn">' + esc(p.me ? p.name + ' (du)' : p.name) + '<small>' + (p.day_wins ? '🏆 ' + p.day_wins + ' · ' : '') + (p.rate == null ? '' : p.rate + ' %') + '</small></span>' +
        '<span class="track"><i style="width:' + Math.max(2, Math.round(100 * p.wins / max)) + '%"></i></span><b>' + p.wins + '</b></button>';
    }).join('') + '</div></section>';
  }

  // Direktvergleich: Runden, in denen ich und die Person beide mitspielten
  function statH2H(others) {
    var list = others.filter(function (p) { return p.h2h && p.h2h.rounds; }).sort(function (a, b) { return b.h2h.rounds - a.h2h.rounds; });
    if (!list.length) return '';
    return '<section><div class="sec-h"><h2>Direktvergleich</h2><span>du gegen …</span></div><div class="h2h">' + list.map(function (p) {
      var h = p.h2h, sum = h.mine + h.theirs, mine = sum ? Math.round(100 * h.mine / sum) : 50;
      var verdict = h.mine > h.theirs * 1.5 ? 'du dominierst' : h.theirs > h.mine * 1.5 ? first(p.name) + ' dominiert' : h.mine > h.theirs ? 'knapp vorn' : h.mine < h.theirs ? 'knapp hinten' : 'ausgeglichen';
      var cls = h.mine > h.theirs ? 'up' : h.mine < h.theirs ? 'down' : '';
      return '<button type="button" class="vs" data-person="' + esc(p.key) + '"><span class="vs-top">' + pav(p) + '<span class="vn">' + esc(p.name) + '<small>' + plural(h.rounds, 'gemeinsame Runde', 'gemeinsame Runden') + '</small></span>' +
        '<span class="verdict ' + cls + '">' + esc(verdict) + '</span></span>' +
        '<span class="split"><b>' + h.mine + '</b><span class="track two"><i style="width:' + mine + '%"></i></span><b>' + h.theirs + '</b></span></button>';
    }).join('') + '</div></section>';
  }

  function statStreaks(d, me) {
    var best = d.people.slice().sort(function (a, b) { return b.streak - a.streak; })[0];
    var dry = d.people.filter(function (p) { return p.rounds; }).sort(function (a, b) { return b.dry - a.dry; })[0];
    var cards = [];
    if (me) {
      cards.push(['🔥', 'Deine längste Serie', plural(me.streak, 'Sieg', 'Siege') + ' am Stück']);
      cards.push(me.dry ? ['🥶', 'Seit deinem letzten Sieg', 'schon ' + plural(me.dry, 'Runde', 'Runden') + ' kein Sieg'] : ['😎', 'Letzte Runde', 'hast du gewonnen']);
    }
    if (best && best.streak) cards.push(['⚡', 'Längste Serie der Runde', esc(best.me ? 'Du' : best.name) + ': ' + plural(best.streak, 'Sieg', 'Siege')]);
    if (dry && dry.dry && !dry.me) cards.push(['⏳', 'Längste Durststrecke', esc(dry.name) + ': ' + plural(dry.dry, 'Runde', 'Runden') + ' ohne Sieg']);
    return '<section><div class="sec-h"><h2>Serien</h2><span>über alle Runden</span></div><div class="streaks">' + cards.map(function (c) {
      return '<div class="streak"><span class="se">' + c[0] + '</span><span><small>' + c[1] + '</small><b>' + c[2] + '</b></span></div>';
    }).join('') + '</div></section>';
  }

  // Mit wem wie oft: Treffen zusammen, letzte Runde, laengste Pause, Lieblingsspiel
  function statPeople(others) {
    if (!others.length) return '';
    var list = others.slice().sort(function (a, b) { return b.meetings - a.meetings || (a.name < b.name ? -1 : 1); });
    var max = Math.max.apply(null, list.map(function (p) { return p.meetings; }));
    return '<section><div class="sec-h"><h2>Mitspieler</h2><span>' + list.length + ' Personen</span></div><div class="table-wrap"><table class="res mates"><thead><tr><th>Person</th><th>Treffen</th><th>Letzte Runde</th>' +
      '<th class="hide-s">Längste Pause</th><th class="hide-s">Lieblingsspiel</th></tr></thead><tbody>' + list.map(function (p) {
        return '<tr data-person="' + esc(p.key) + '" tabindex="0"><td><span class="who">' + pav(p) + '<span>' + esc(p.name) + (p.guest ? ' <small class="gtag">Gast</small>' : '') + '</span></span></td>' +
          '<td><span class="mini"><i style="width:' + Math.round(100 * p.meetings / max) + '%"></i></span><b class="n">' + p.meetings + '</b></td>' +
          '<td>' + dShort(p.last_day) + '<small class="sub">' + ago(p.last_day) + '</small></td>' +
          '<td class="hide-s">' + (p.longest_pause ? plural(p.longest_pause, 'Tag', 'Tage') : '–') + '</td>' +
          '<td class="hide-s">' + (p.fav_game ? esc(p.fav_game.emoji) + ' ' + esc(p.fav_game.name) : '–') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';
  }

  function statHistory(d) {
    if (!d.history.length) return '';
    var list = histAll ? d.history : d.history.slice(0, 8);
    return '<section><div class="sec-h"><h2>Tagessieger</h2><span>' + plural(d.history.length, 'Abend', 'Abende') + '</span></div><div class="list">' + list.map(function (h) {
      var w = h.winners;
      return '<div class="row hist"><span class="cr">' + (w.length ? '🏆' : '·') + '</span><span class="grow"><b>' +
        (w.length ? w.map(function (x) { return esc(first(x.name)); }).join(' & ') + (w.length > 1 ? ' (Gleichstand)' : '') : 'Ohne Sieger') + '</b>' +
        '<small>' + new Date(h.started_at).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + (h.place ? ' · ' + esc(h.place) : '') +
        ' · ' + plural(h.rounds, 'Runde', 'Runden') + ' · ' + h.players + ' Spieler</small></span><span class="avs">' + w.map(function (x) { return pav(x); }).join('') + '</span>' +
        (w.length ? '<span class="hw">' + w[0].wins + '</span>' : '') + '</div>';
    }).join('') + '</div>' + (d.history.length > list.length ? '<p style="margin:10px 0 0;text-align:center"><button class="btn ghost small" type="button" data-hist>Alle ' + d.history.length + ' zeigen</button></p>' : '') + '</section>';
  }

  // Fenster: eine Person im Detail
  function personDialog(k) {
    var d = getLocal(statKey(statYear), null); if (!d) return;
    var p = d.people.filter(function (x) { return x.key === k; })[0]; if (!p) return;
    var badges = d.badges.filter(function (b) { return b.key === k; });
    var cell = function (l, v) { return '<div class="fact"><span>' + l + '</span><b>' + v + '</b></div>'; };
    var h = p.h2h;
    openDlg({
      eyebrow: (statYear === 'all' ? 'Alle Jahre' : 'Jahr ' + statYear) + (p.guest ? ' · Gast ohne Konto' : ''), title: p.me ? p.name + ' (du)' : p.name,
      body: '<div class="pd-head">' + pav(p, 'big') + '<div><b>' + plural(p.meetings, 'Treffen', 'Treffen') + (p.me ? '' : ' mit dir') + '</b><small>Zuletzt ' + dShort(p.last_day) + ' (' + ago(p.last_day) + ')</small></div></div>' +
        '<div class="facts pd">' + cell('Siege', p.wins + '<small>von ' + p.rounds + '</small>') + cell('Quote', p.rate == null ? '–' : p.rate + ' %') + cell('Tagessiege', p.day_wins) +
        cell('Längste Serie', p.streak) + cell('Ohne Sieg seit', plural(p.dry, 'Runde', 'Runden')) + cell('Längste Pause', p.longest_pause ? plural(p.longest_pause, 'Tag', 'Tage') : '–') + '</div>' +
        '<h3>Spiele</h3><p style="margin:0">Lieblingsspiel: <b>' + (p.fav_game ? esc(p.fav_game.emoji + ' ' + p.fav_game.name) + '</b> (' + plural(p.fav_game.rounds, 'Runde', 'Runden') + ')' : '–</b>') +
        '<br>Gewinnt am meisten: <b>' + (p.best_game ? esc(p.best_game.emoji + ' ' + p.best_game.name) + '</b> (' + plural(p.best_game.wins, 'Sieg', 'Siege') + ')' : '–</b>') + '</p>' +
        (h && h.rounds ? '<h3>Direktvergleich</h3><div class="split big"><b>Du ' + h.mine + '</b><span class="track two"><i style="width:' + Math.round(100 * h.mine / Math.max(1, h.mine + h.theirs)) + '%"></i></span><b>' + h.theirs + ' ' + esc(first(p.name)) + '</b></div>' +
          '<p class="hint" style="margin:8px 0 0">' + plural(h.rounds, 'Runde', 'Runden') + ' in Treffen, in denen ihr beide dabei wart.</p>' : '') +
        (badges.length ? '<h3>Abzeichen</h3><div class="badges small">' + badges.map(function (b) { return '<span class="badge"><span class="be">' + esc(b.emoji) + '</span><span class="bt"><b>' + esc(b.label) + '</b></span></span>'; }).join('') + '</div>' : '') +
        (p.guest && p.player_id ? '<h3>Konto</h3><p class="muted" style="margin:0 0 10px">' + esc(p.name) + ' ist ein Gast-Platzhalter. Hat die Person inzwischen ein Konto, ordne sie zu: Siege und Treffen wandern mit.</p>' +
          '<button class="btn ghost" type="button" data-linkguest>🔗 Konto zuordnen</button>' : ''),
      foot: '<button class="btn" type="button" data-close>Schließen</button>',
      init: function (b) {
        var x = b.querySelector('[data-linkguest]');
        if (x) x.addEventListener('click', function () { linkDialog(p.player_id, p.name); });
      }
    });
  }

  // ---------------------------------------------------------------- Gast mit Konto verknuepfen (RPC sp_link_guest, nur online)
  async function linkDialog(playerId, guestName) {
    var all = await people(), me = S.me, pick = null, everywhere = true;
    var list = [{ id: me.id, name: me.name, avatar: me.avatar, avatar_url: me.avatar_url, color: me.color, you: true }].concat(all);
    openDlg({
      eyebrow: 'Gast · ' + guestName, title: 'Wer ist ' + guestName + '?',
      body: '<p class="muted" style="margin-top:0">Wähle das Konto. Runden und Siege von „' + esc(guestName) + '“ zählen danach für diese Person, auch in ihrer Statistik.</p>' +
        '<div class="people" id="linkPeople">' + list.map(function (p) {
          return '<button type="button" data-pick="' + p.id + '">' + av(p) + '<span>' + esc(p.name) + (p.you ? ' <small>du</small>' : '') + '</span></button>';
        }).join('') + '</div>' +
        (all.length ? '' : '<p class="hint" style="margin-top:10px">Nur verbundene Personen (Wunschliste → Personen) lassen sich zuordnen.</p>') +
        '<label class="check"><input type="checkbox" id="linkAll" checked> Auch in meinen anderen Treffen mit „' + esc(guestName) + '“</label>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit disabled id="linkGo">Zuordnen</button>',
      init: function (b) {
        b.addEventListener('click', function (e) {
          var x = e.target.closest('[data-pick]'); if (!x) return;
          pick = x.dataset.pick;
          Array.prototype.forEach.call(b.querySelectorAll('[data-pick]'), function (y) { y.classList.toggle('on', y === x); });
          $('linkGo').disabled = false;
        });
      },
      submit: async function (b) {
        if (!pick) throw userErr('Bitte eine Person wählen.');
        if (Q.length) { offline = false; await flush(); if (Q.length) throw userErr('Erst wenn alles gesendet ist (gerade offline?).'); }
        everywhere = b.querySelector('#linkAll').checked;
        var n = await Api.rpc('sp_link_guest', { p_player: playerId, p_user: pick, p_all: everywhere });
        var who = list.filter(function (p) { return p.id === pick; })[0];
        dropStats();
        await load().catch(function () {});
        closeDlg();
        toast('🔗 ' + guestName + ' ist jetzt ' + first(who.name) + (n > 1 ? ' (' + n + ' Treffen)' : ''));
      }
    });
  }

  // ---------------------------------------------------------------- QR-Code am Tisch (RPC sp_join)
  function joinUrl(m) { return location.origin + location.pathname + '?join=' + m.id + '.' + m.join_code; }
  function qrSvg(url) { var q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }
  async function joinFromLink() {
    var j = null;
    try { j = sessionStorage.getItem('sg-join'); } catch (e) {}
    if (!j) return false;
    try { sessionStorage.removeItem('sg-join'); } catch (e) {}
    var m = /^([0-9a-f-]{36})\.([0-9a-f]{8,32})$/i.exec(j);
    if (!m) { toast('Der QR-Code ist ungültig.'); return false; }
    try {
      await Api.rpc('sp_join', { p_meeting: m[1], p_code: m[2] });
      await load();
      setActive(m[1]); view = 'runde'; podiumFor = null;
      toast('🃏 Du bist dabei. Viel Glück!');
      return true;
    } catch (e) {
      toast(/invalid_code/.test(e.message || e.code || '') ? 'Das Treffen ist schon vorbei oder der Code stimmt nicht.' : 'Beitreten hat nicht geklappt. Bitte Netz prüfen.');
      return false;
    }
  }

  // ---------------------------------------------------------------- Aktionen
  function startMeeting(place, people, link) {
    var id = uuid(), me = S.me;
    push({ k: 'meeting', row: Object.assign({ id: id, place: (place || '').slice(0, 60), started_at: nowIso() }, link || {}) });
    var list = people || [{ user_id: me.id, show: { name: me.name, avatar: me.avatar, avatar_url: me.avatar_url, color: me.color } }];
    list.forEach(function (p, i) {
      push({ k: 'player', row: p.user_id ? { id: uuid(), meeting_id: id, user_id: p.user_id, sort: i } : { id: uuid(), meeting_id: id, guest_name: p.guest_name, sort: i }, show: p.show });
    });
    setActive(id); podiumFor = null; render();
    if (!people) playersDialog();
  }

  function tap(pid) {
    var m = active(); if (!m) return;
    if (!m.current_game) { pickGame(function () { tap(pid); }); return; }
    var p = m.players.filter(function (x) { return x.id === pid; })[0], g = game(V(), m.current_game), id = uuid();
    push({ k: 'round', row: { id: id, meeting_id: m.id, game_id: m.current_game, winner: pid, created_at: nowIso() } });
    hitTile = pid; render();
    if (navigator.vibrate) try { navigator.vibrate(25); } catch (e) {}
    toast('🏆 ' + first(p.name) + ' gewinnt' + (g ? ' · ' + g.name : ''), function () { push({ k: 'unround', id: id }); toast('Runde zurückgenommen'); render(); });
  }
  function undoLast() {
    var m = active(); if (!m || !m.rounds.length) return;
    var r = m.rounds.slice().sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; }).pop();
    var p = m.players.filter(function (x) { return x.id === r.winner; })[0];
    push({ k: 'unround', id: r.id }); render();
    toast('Runde zurückgenommen' + (p ? ' (' + first(p.name) + ')' : ''));
  }

  // ---------------------------------------------------------------- Fenster: Spieler
  async function people() {
    try {
      var rows = await MeineLeute.load(true);
      var list = MeineLeute.favFirst((rows || []).filter(function (p) { return p.status === 'accepted'; }));
      setLocal('people', list); return list;
    } catch (e) { return getLocal('people', []); }
  }
  async function playersDialog() {
    var m = active(); if (!m) return;
    var all = await people();
    function body() {
      m = active(); if (!m) return '';
      var me = S.me, inMeeting = function (uid) { return m.players.filter(function (p) { return p.user_id === uid; })[0]; };
      var chip = function (p, pl, small) {
        var has = pl && wins(m, pl.id) > 0;
        return '<button type="button" class="' + (pl ? 'on' : '') + '" ' + (has ? 'disabled title="Hat schon gewonnen und bleibt dabei"' : '') +
          (pl ? ' data-out="' + pl.id + '"' : ' data-in="' + p.id + '"') + '>' + av(pl || p) + '<span>' + esc(p.name) + (small ? ' <small>' + small + '</small>' : '') + '</span></button>';
      };
      var guests = m.players.filter(function (p) { return p.guest_name; });
      return '<h3>Mit Konto</h3><div class="people">' + chip({ id: me.id, name: me.name, avatar: me.avatar, avatar_url: me.avatar_url, color: me.color }, inMeeting(me.id), 'du') +
        all.map(function (p) { return chip(p, inMeeting(p.id), (p.fav ? '★ ' : '') + (p.level === 'friend' ? 'Freund' : 'Bekannt')); }).join('') + '</div>' +
        (all.length ? '' : '<p class="hint" style="margin-top:10px">Noch keine Freunde oder Bekannten. Verbinden geht in der Wunschliste unter „Personen“, bis dahin als Gast.</p>') +
        '<h3>Gäste ohne Konto</h3>' + (guests.length ? '<div class="people" style="margin-bottom:12px">' + guests.map(function (g) { return chip({ name: g.guest_name }, g); }).join('') + '</div>' : '') +
        '<div class="inline"><input class="inp" id="guest" maxlength="30" placeholder="Name, z. B. Onkel Kurt" autocomplete="off"><button class="btn ghost" type="submit">Gast hinzufügen</button></div>' +
        '<p class="hint" style="margin:8px 0 0">Gäste sind Platzhalter mit Namen. Hat jemand ein Konto, lässt sich der Gast später zuordnen.</p>' +
        guestLinks(m, guests) + qrBlock(m);
    }
    function paint(b) { b.innerHTML = body(); }
    openDlg({
      eyebrow: m.place || 'Spieleabend', title: 'Wer spielt mit?', body: body(),
      foot: '<button class="btn" type="button" data-close>Fertig</button>',
      after: function () { var a = active(); if (a && !a.current_game && a.players.length) pickGame(); },
      init: function (b) {
        b.addEventListener('click', function (e) {
          var l = e.target.closest('[data-linkp]'); if (l) { linkDialog(l.dataset.linkp, l.dataset.gname); return; }
          var x = e.target.closest('[data-in],[data-out]'); if (!x || x.disabled) return;
          var a = active();
          if (x.dataset.out) push({ k: 'unplayer', id: x.dataset.out });
          else {
            var p = x.dataset.in === S.me.id ? S.me : all.filter(function (q) { return q.id === x.dataset.in; })[0];
            push({ k: 'player', row: { id: uuid(), meeting_id: a.id, user_id: p.id, sort: a.players.length }, show: { name: p.name, avatar: p.avatar, avatar_url: p.avatar_url, color: p.color } });
          }
          paint(b);
        });
        // QR-Code nachreichen, sobald das Treffen gespeichert ist (statt "Fenster neu oeffnen"); nur den Block tauschen, Eingaben bleiben
        var tries = 0, wait = setInterval(function () {
          var q = b.querySelector('details.qr'), a = active();
          if (!b.isConnected || !q || !a || ++tries > 60) { clearInterval(wait); return; }
          if (q.querySelector('.qr-img')) { clearInterval(wait); return; }
          var saved = meetingIn(S, a.id);
          // gespeichert (Warteschlange leer), aber Code noch nicht geladen: Zustand einmal holen (load laeuft bei offenem Fenster sonst nicht)
          if ((!saved || !saved.join_code) && !Q.length && !busy && !(tries % 3)) { load().catch(function () {}); return; }
          if (saved && saved.join_code && window.qrcode) { var open = q.open; q.outerHTML = qrBlock(a); var n = b.querySelector('details.qr'); if (n) n.open = open; clearInterval(wait); }
        }, 1000);
      },
      submit: function (b) {
        var n = b.querySelector('#guest').value.trim(), a = active();
        if (!n) throw userErr('Bitte einen Namen eingeben.');
        if (a.players.some(function (p) { return String(p.name).toLowerCase() === n.toLowerCase(); })) throw userErr(n + ' ist schon dabei.');
        push({ k: 'player', row: { id: uuid(), meeting_id: a.id, guest_name: n, sort: a.players.length }, show: { name: n } });
        paint(b); var f = b.querySelector('#guest'); if (f) f.focus();
      }
    });
  }

  // Gaeste, die schon gespeichert sind, lassen sich einem Konto zuordnen (online)
  function guestLinks(m, guests) {
    var saved = meetingIn(S, m.id), ids = saved ? saved.players.map(function (p) { return p.id; }) : [];
    var list = guests.filter(function (g) { return ids.indexOf(g.id) >= 0; });
    if (!list.length) return '';
    return '<div class="glinks">' + list.map(function (g) {
      return '<button type="button" class="btn ghost small" data-linkp="' + g.id + '" data-gname="' + esc(g.guest_name) + '">🔗 ' + esc(g.guest_name) + ' hat ein Konto</button>';
    }).join('') + '</div>';
  }
  // QR-Code: wer ihn mit einem Skeison-Konto scannt, sitzt mit am Tisch (sp_join), auch ohne Verbindung zum Ersteller
  function qrBlock(m) {
    var saved = meetingIn(S, m.id), code = saved && saved.join_code;
    return '<details class="qr"' + (m.players.length < 2 ? ' open' : '') + '><summary>📱 Am Tisch per QR-Code beitreten</summary>' +
      (code && window.qrcode ? '<div class="qr-in"><div class="qr-img">' + qrSvg(joinUrl(saved)) + '</div><p>Mitspieler mit Skeison-Konto scannen den Code mit der Handykamera und sind sofort dabei, auch ohne Freundschaft. Gilt, solange das Treffen läuft.</p></div>'
        : '<p class="hint" style="margin:10px 0 0">Der Code erscheint, sobald das Treffen gespeichert ist (Netz nötig).</p>') + '</details>';
  }

  // ---------------------------------------------------------------- Fenster: Spiel waehlen
  function pickGame(then) {
    var m = active(); if (!m) return;
    var st = V(), emoji = GAME_EMOJI[0];
    var btn = function (g) {
      return '<button type="button" data-g="' + g.id + '" class="' + (g.id === m.current_game ? 'on' : '') + '"><span class="em">' + esc(g.emoji) + '</span><span>' + esc(g.name) +
        (g.builtin ? '' : '<small>' + (g.mine ? 'eigenes Spiel' : 'aus deinem Kreis') + '</small>') + '</span></button>';
    };
    var cat = st.games.filter(function (g) { return g.builtin; }), own = st.games.filter(function (g) { return !g.builtin; });
    var chosen = false;
    openDlg({
      eyebrow: m.place || 'Spieleabend', title: m.current_game ? 'Spiel wechseln' : 'Was wird gespielt?',
      body: '<div class="games">' + cat.map(btn).join('') + '</div>' + (own.length ? '<h3 style="margin-top:20px">Eigene Spiele</h3><div class="games">' + own.map(btn).join('') + '</div>' : '') +
        '<h3 style="margin-top:20px">Eigenes Spiel anlegen</h3><div class="emojis">' + GAME_EMOJI.map(function (e, i) { return '<button type="button" data-e="' + e + '" class="' + (i ? '' : 'on') + '">' + e + '</button>'; }).join('') + '</div>' +
        '<div class="inline"><input class="inp" id="gname" maxlength="40" placeholder="z. B. Kniffel" autocomplete="off"><button class="btn ghost" type="submit">Anlegen</button></div>' +
        '<p class="hint" style="margin:8px 0 0">Eigene Spiele siehst du und alle, mit denen du verbunden bist.</p>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button>',
      after: function () { if (chosen && then) then(); },
      init: function (b) {
        b.addEventListener('click', function (e) {
          var x = e.target.closest('[data-g]');
          if (x) { choose(x.dataset.g); return; }
          var em = e.target.closest('[data-e]');
          if (em) { emoji = em.dataset.e; Array.prototype.forEach.call(b.querySelectorAll('[data-e]'), function (y) { y.classList.toggle('on', y === em); }); }
        });
      },
      submit: function (b) {
        var n = b.querySelector('#gname').value.trim();
        if (!n) throw userErr('Bitte einen Namen eingeben.');
        var same = V().games.filter(function (g) { return g.name.toLowerCase() === n.toLowerCase(); })[0];
        if (same) return choose(same.id);
        var id = uuid();
        push({ k: 'game', row: { id: id, name: n, emoji: emoji } });
        choose(id);
      }
    });
    function choose(gid) {
      var a = active();
      if (a.current_game !== gid) {
        push({ k: 'patch', id: a.id, patch: { current_game: gid } });
        var g = game(V(), gid); if (g && a.current_game) toast('Jetzt: ' + g.emoji + ' ' + g.name);
      }
      chosen = true; closeDlg();
    }
  }

  // ---------------------------------------------------------------- Fenster: Beenden
  // Eintrag "Spielrunde" fuer den Gruppen-Kalender: Tagessieger im Titel, Runden je Spiel in der Notiz
  function kalArgs(m, gid, end) {
    var st = V(), w = dayWinners(m), byGame = {};
    m.rounds.forEach(function (r) { byGame[r.game_id] = (byGame[r.game_id] || 0) + 1; });
    var title = (w.length > 1 ? 'Gleichstand: ' + w.map(function (x) { return first(x.p.name); }).join(' & ') : w.length ? first(w[0].p.name) + ' ist Tagessieger' : 'Spieleabend');
    if (m.place && title.length + m.place.length < 76) title += ' · ' + m.place;
    var note = m.rounds.length + ' Runden: ' + Object.keys(byGame).map(function (g) { var x = game(st, g); return (x ? x.name : 'Spiel') + ' ' + byGame[g]; }).join(', ') +
      '. Mit ' + m.players.map(function (p) { return first(p.name); }).join(', ') + '.';
    return { p_id: null, p_group: gid, p_type: 'spielrunde', p_title: title.slice(0, 80), p_starts_at: m.started_at, p_ends_at: end,
      p_all_day: false, p_place: (m.place || '').slice(0, 200), p_link: '', p_note: note.slice(0, 1000), p_mentions: [], p_ref_app: 'spiele', p_ref_id: m.id };
  }

  function endDialog() {
    var m = active(); if (!m) return;
    var w = dayWinners(m);
    openDlg({
      eyebrow: m.place || 'Spieleabend', title: 'Treffen beenden?',
      body: m.rounds.length
        ? '<p style="margin-top:0">' + m.rounds.length + ' Runden gespielt. ' + (w.length > 1 ? 'Gleichstand an der Spitze: ' : 'Vorn liegt ') +
          w.map(function (x) { return '<b>' + esc(x.p.name) + '</b>'; }).join(' und ') + ' mit ' + w[0].wins + ' Siegen.</p><p class="muted" style="margin:0">Danach sind die Runden fest und alle Mitspieler sehen das Ergebnis.</p>' +
          '<div class="kal-pick" id="kalPick"></div>'
        : '<p style="margin-top:0">Es wurde noch keine Runde gespielt. Das Treffen wird verworfen.</p>',
      foot: '<button class="btn ghost" type="button" data-close>Weiterspielen</button><button class="btn" type="button" data-submit>' + (m.rounds.length ? 'Beenden und Tagessieger zeigen' : 'Verwerfen') + '</button>',
      init: function (b) { if (m.rounds.length && window.KalHub) KalHub.pickGroup(b.querySelector('#kalPick'), m); },
      submit: function (b) {
        if (m.rounds.length) {
          var end = nowIso(), sel = b.querySelector('#kalGroup'), gid = m.grp_group || (sel && sel.value) || null;
          push({ k: 'patch', id: m.id, patch: gid && !m.grp_group ? { ended_at: end, grp_group: gid } : { ended_at: end } });
          if (gid) push({ k: 'kal', row: { meeting_id: m.id, args: kalArgs(m, gid, end) } });
          podiumFor = m.id;
        }
        else push({ k: 'drop', id: m.id });
        // Rueckgaengig aus der letzten Meldung geht nach dem Ende nicht mehr
        clearTimeout(toastT); $('toast').classList.remove('show');
        setActive(null); closeDlg();
      }
    });
  }

  function accountDialog() {
    var me = S.me;
    openDlg({
      title: me.name, eyebrow: 'Dein Konto',
      body: '<div class="row" style="margin-bottom:14px">' + av(me) + '<span class="grow"><b>' + esc(me.name) + '</b><small>Skeison-Konto (wie bei der Wunschliste)</small></span></div>' +
        (window.SkKonto ? '<button type="button" class="btn ghost wide" data-konto style="margin-bottom:14px">🔑 Skeison-Konto: Profil, Apps, Feedback</button>' : '') +
        (window.WLMode ? '<h3>Darstellung</h3><div class="modes" role="radiogroup" aria-label="Darstellung">' +
          [['auto', 'Wie Gerät'], ['light', 'Hell'], ['dark', 'Dunkel']].map(function (o) {
            var on = WLMode.get() === o[0];
            return '<button type="button" role="radio" aria-checked="' + on + '" data-mode="' + o[0] + '"' + (on ? ' class="on"' : '') + '><i></i>' + o[1] + '</button>';
          }).join('') + '</div><h3>Speicherstand</h3>' : '') +
        '<p class="muted" style="margin:0 0 6px">Speicherstand: ' + (Q.length ? Q.length + ' Änderungen warten aufs Senden' + (offline ? ' (offline)' : '') : 'alles gespeichert') + '.</p>' +
        '<p class="muted" style="margin:0">Tipps werden zuerst auf diesem Gerät gespeichert und gehen raus, sobald Netz da ist.</p>',
      foot: '<button class="btn danger left" type="button" data-logout>Abmelden</button>' + (Q.length ? '<button class="btn ghost" type="button" data-flush>Jetzt senden</button>' : '') + '<button class="btn" type="button" data-close>Schließen</button>',
      init: function () {
        $('dlgBody').onclick = function (e) {
          // Gemeinsames Konto-Fenster (shared/konto.js); Abmelden dort wie hier (Warteschlange, App-Bruecke)
          if (e.target.closest('[data-konto]')) {
            closeDlg();
            SkKonto.setLogout(function () {
              if (Q.length && !confirm('Es warten noch ' + Q.length + ' Änderungen aufs Senden. Beim Abmelden gehen sie verloren. Trotzdem abmelden?')) return;
              native({ t: 'logout' }); Api.signOut();
            });
            SkKonto.open(); return;
          }
          var b = e.target.closest('.modes [data-mode]'); if (!b) return;
          WLMode.set(b.dataset.mode);
          Array.prototype.forEach.call(b.parentNode.children, function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
        };
        $('dlgFoot').onclick = function (e) {
          if (e.target.closest('[data-flush]')) { offline = false; flush(); closeDlg(); }
          if (e.target.closest('[data-logout]')) {
            if (Q.length && !confirm('Es warten noch ' + Q.length + ' Änderungen aufs Senden. Beim Abmelden gehen sie verloren. Trotzdem abmelden?')) return;
            closeDlg(); native({ t: 'logout' }); Api.signOut();
          }
        };
      }
    });
  }

  // ---------------------------------------------------------------- Klicks
  main.addEventListener('submit', function (e) {
    if (e.target.id !== 'startForm') return;
    e.preventDefault();
    startMeeting($('place').value.trim());
  });
  main.addEventListener('change', function (e) { if (view === 'sammlung' && window.Sammlung) Sammlung.change(e); });
  main.addEventListener('click', function (e) {
    if (view === 'sammlung' && window.Sammlung && Sammlung.click(e)) return;
    if (view === 'hub' && window.KalHub && KalHub.click(e)) return;
    var tr = e.target.closest('tr[data-person]'); if (tr) return personDialog(tr.dataset.person);
    var b = e.target.closest('button'); if (!b || b.disabled) return;
    var d = b.dataset;
    if (d.year) { statYear = d.year; histAll = false; return render(); }
    if (d.person) return personDialog(d.person);
    if ('hist' in d) { histAll = true; return render(); }
    if ('restats' in d) { statTried = {}; statErr = null; return render(); }
    if (d.linkp) return linkDialog(d.linkp, d.gname);
    if ('reload' in d) return location.reload();
    if (d.win) return tap(d.win);
    if ('pick' in d) return pickGame();
    if ('players' in d) return playersDialog();
    if ('undo' in d) return undoLast();
    if ('end' in d) return endDialog();
    if (d.resume) { setActive(d.resume); return render(); }
    if (d.show) { podiumFor = d.show; render(); window.scrollTo(0, 0); return; }
    if ('done' in d) { podiumFor = null; return render(); }
    if (d.again) {
      var m = meetingIn(V(), d.again);
      startMeeting(m.place, m.players.slice().sort(function (a, c) { return a.sort - c.sort; }).map(function (p) {
        return { user_id: p.user_id, guest_name: p.guest_name, show: { name: p.name, avatar: p.avatar, avatar_url: p.avatar_url, color: p.color } };
      }));
      return;
    }
  });
  main.addEventListener('keydown', function (e) {
    var tr = e.target.closest('tr[data-person]'); if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); personDialog(tr.dataset.person); }
  });
  $('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-v]'); if (!b) return;
    merkeReiter(view, b.dataset.v);
    view = b.dataset.v; render(); window.scrollTo(0, 0);
  });
  // Zurueck fuehrt zum vorigen Reiter statt aus Skeison Games heraus
  var merkeReiter = SkZurueck.reiter('sg', function (v) { view = v; if (S) render(); window.scrollTo(0, 0); });
  // Profil-Knopf: das gemeinsame Profil-Fenster (shared/konto.js); Speicherstand und Abmelden mit Warteschlange
  // haengen sich dort ein. Ohne konto.js bleibt das alte Fenster.
  $('meBtn').addEventListener('click', function () {
    if (!S) return;
    if (!window.SkKonto || !SkKonto.setArea) return accountDialog();
    SkKonto.setArea({ title: 'Games', rows: [
      { ic: Q.length ? '⏳' : '✓', t: 'Speicherstand', sub: Q.length ? Q.length + ' Änderungen warten aufs Senden' + (offline ? ' (offline)' : '') + ' · antippen zum Senden' : 'Alles gespeichert',
        run: function () { if (Q.length) { offline = false; flush(); } } }] });
    SkKonto.setLogout(function () {
      if (Q.length && !confirm('Es warten noch ' + Q.length + ' Änderungen aufs Senden. Beim Abmelden gehen sie verloren. Trotzdem abmelden?')) return;
      native({ t: 'logout' }); Api.signOut();
    });
    SkKonto.open();
  });
  $('sync').addEventListener('click', function () { offline = false; flush(); if (!Q.length) load().then(render, function () {}); });

  // Bildschirm waehrend eines Treffens anlassen (Web: Wake Lock, App: GamesNative)
  var lock = null, locking = false, wantAwake = false;
  function keepAwake(on) {
    if (on !== wantAwake) { wantAwake = on; native({ t: 'awake', on: on }); }
    if (!navigator.wakeLock) return;
    if (on && !lock && !locking && !document.hidden) {
      locking = true;
      navigator.wakeLock.request('screen').then(function (l) { lock = l; locking = false; l.addEventListener('release', function () { lock = null; }); }, function () { locking = false; });
    }
    if (!on && lock) { lock.release().catch(function () {}); lock = null; }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !Api.user) return;
    if (wantAwake) keepAwake(true);
    if (Q.length) flush(); else if (S && !dlgOpen) load().then(render, function () {});
  });

  // ---------------------------------------------------------------- Anmelden und Start
  function pendingJoin() { try { return !!sessionStorage.getItem('sg-join'); } catch (e) { return false; } }
  function renderGate() {
    $('tabs').hidden = true; $('meBtn').hidden = true; syncBadge(); keepAwake(false);
    main.innerHTML = '<form class="card hero gate" id="login" novalidate><p class="eyebrow">Skeison Games</p><h1>Wer gewinnt heute?</h1>' +
      '<p>' + (pendingJoin() ? 'Du wurdest an einen Spieltisch eingeladen. Melde dich an, dann bist du dabei.' : 'Melde dich mit deinem Skeison-Konto an, demselben wie bei der Wunschliste.') + '</p>' +
      '<div class="field"><label for="em">E-Mail</label><input class="inp" id="em" type="email" autocomplete="username" required></div>' +
      '<div class="field"><label for="pw">Passwort</label><input class="inp" id="pw" type="password" autocomplete="current-password" required></div>' +
      '<button class="btn" type="submit">Anmelden</button>' +
      '<p class="alt">Noch kein Konto? <a href="../wunschliste/?registrieren&zurueck=games/">Konto erstellen</a> · <a href="../wunschliste/?login">Passwort vergessen</a></p></form>';
    $('login').addEventListener('submit', async function (e) {
      e.preventDefault();
      var b = this.querySelector('button'), old = this.querySelector('.err'); if (old) old.remove();
      b.disabled = true;
      try { await Api.signIn($('em').value.trim(), $('pw').value); }
      catch (x) { b.insertAdjacentHTML('beforebegin', '<p class="err">' + errText(x) + '</p>'); }
      finally { b.disabled = false; }
    });
  }

  (function () {
    var j = new URLSearchParams(location.search).get('join');
    if (!j) return;
    try { sessionStorage.setItem('sg-join', j); } catch (e) {}
    try { history.replaceState(history.state, '', location.pathname + location.hash); } catch (e) {}
  })();
  async function boot() {
    if (!Api.user) { S = null; Q = []; return renderGate(); }
    S = getLocal('cache', null); Q = getLocal('queue', []);
    if (S) render(); else main.innerHTML = '<p class="loading">Lädt …</p>';
    try { await load(); }
    catch (e) {
      if (!S) { main.innerHTML = '<div class="empty" style="margin-top:40px"><span class="em">📡</span><b>Laden hat nicht geklappt</b>' + errText(e) + '<p><button class="btn" type="button" data-reload>Neu laden</button></p></div>'; return; }
    }
    if (await joinFromLink()) render();
    render(); flush();
  }
  // Helfer fuer den Reiter Sammlung (sammlung.js)
  if (window.Sammlung) Sammlung.init({
    esc: esc, av: av, toast: toast, openDlg: openDlg, closeDlg: closeDlg, userErr: userErr, errText: errText, getLocal: getLocal, setLocal: setLocal, uuid: uuid,
    people: people, render: render, me: function () { return S && S.me; }, view: function () { return view; }, dlgOpen: function () { return dlgOpen; },
    onDlgClose: function (f) { dlgClosers.push(f); }
  });
  // Helfer fuer die Reiter Kalender und Hub (kalhub.js)
  if (window.KalHub) KalHub.init({
    esc: esc, av: av, toast: toast, openDlg: openDlg, closeDlg: closeDlg, errText: errText, getLocal: getLocal, setLocal: setLocal, people: people,
    render: render, me: function () { return S && S.me; }, view: function () { return view; }, onDlgClose: function (f) { dlgClosers.push(f); },
    startFromEvent: function (ev, list) {
      view = 'runde';
      startMeeting(ev.place || ev.title, list, { grp_group: ev.group_id || (ev.group && ev.group.id) || null, grp_event: ev.id });
      window.scrollTo(0, 0);
    },
    showMeeting: function (id) {
      if (!meetingIn(V(), id)) { toast('Dieses Treffen steht nicht mehr unter den letzten Treffen.'); return; }
      view = 'runde'; podiumFor = id; render(); window.scrollTo(0, 0);
    }
  });
  // Offline-Start (sw.js: Netz zuerst, sonst die zuletzt geladene Fassung)
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(function () {});
  Api.onAuthChange(function () { if (window.Sammlung) Sammlung.reset(); if (window.KalHub) KalHub.reset(); boot(); });
  boot();
})();
