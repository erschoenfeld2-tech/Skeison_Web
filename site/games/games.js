// Skeison Games: Kartenspiel-Tracker (Reiter "Runde"); Kalender, Statistik, Sammlung und Hub folgen in spaeteren Phasen.
// Ablauf: Treffen starten -> Spieler (Freunde/Bekannte oder Gaeste) -> Spiel waehlen -> ein Tipp auf eine Kachel = ein
// Rundensieg -> Treffen beenden mit Tagessieger-Podium. Datenbank: supabase/spiele.sql (Tabellen sp_*, RLS).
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
      invalid_grant: 'E-Mail oder Passwort stimmen nicht.', invalid_credentials: 'E-Mail oder Passwort stimmen nicht.', row_level: 'Dafür fehlen die Rechte.' };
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
        if (!meetingIn(st, r.id)) st.open.unshift({ id: r.id, created_by: st.me.id, place: r.place || '', current_game: null, started_at: r.started_at, ended_at: null, players: [], rounds: [] });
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
      case 'meeting': return Api.insert('sp_meetings', [{ id: r.id, place: r.place, started_at: r.started_at }]);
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
  dlg.addEventListener('close', function () {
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
  dlg.addEventListener('click', function (e) {
    if (e.target.closest('[data-close]')) { closeDlg(); return; }
    if (e.target === dlg) { var r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDlg(); }
    var b = e.target.closest('[data-submit]'); if (b) { e.preventDefault(); submit(); }
  });
  window.addEventListener('popstate', function () {
    if (selfBack) { selfBack = false; runAfter(); return; }
    if (dlgOpen) closeDlg();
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
    if (view !== 'runde') main.innerHTML = soon(view);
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
        (w.length ? w.map(function (x) { return esc(first(x.p.name)); }).join(' & ') + ' gewinnt' : 'Ohne Sieger') + '</b>' +
        '<small>' + day(m.started_at) + (m.place ? ' · ' + esc(m.place) : '') + ' · ' + m.rounds.length + ' Runden</small></span>' +
        '<span class="avs">' + m.players.slice(0, 5).map(function (p) { return av(p); }).join('') + '</span></button>';
    }).join('');
    return '<div class="view">' +
      '<section class="card hero start"><div><p class="eyebrow">Runde · Kartenspiel-Tracker</p><h1>Spieleabend starten</h1>' +
      '<p>Wer gewinnt heute? Leute dazuholen, Spiel wählen und nach jeder Runde auf das Gesicht des Gewinners tippen.</p>' +
      '<form id="startForm" novalidate><div class="field" style="margin:0"><label for="place">Ort (optional)</label>' +
      '<input class="inp" id="place" maxlength="60" placeholder="z. B. Bar, bei Ben" autocomplete="off"></div>' +
      '<button class="btn big" type="submit">Treffen starten</button></form></div>' +
      '<div class="deco" aria-hidden="true"><div><span>🃏</span><span>🏆</span></div></div></section>' +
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
      '<p style="margin:22px 0 0;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="btn ghost" type="button" data-again="' + m.id + '">Mit denselben Leuten neu starten</button>' +
      '<button class="btn" type="button" data-done>Fertig</button></p></section></div>';
  }

  var SOON = {
    kalender: ['📅', 'Kalender', 'Der Gruppen-Kalender aus der Wunschliste erscheint hier, mit denselben Daten.', ['Spieleabende planen und zusagen', 'Bei einem „Spieleabend“-Termin direkt das Treffen starten, Zusagen werden Spieler', 'Beendete Treffen mit Tagessieger im Kalender']],
    statistik: ['📊', 'Statistik', 'Auswertungen aus allen Treffen.', ['Jahressieger und Jahresrückblick', 'Direktvergleich: gegen wen du gewinnst', 'Lieblingsspiel, Serien und Abzeichen']],
    sammlung: ['🗂️', 'Sammlung', 'Deine Sammelkarten in einer Vitrine.', ['Scannen über die Kartennummer', '3D-Ansicht mit eigener Skeison-Rückseite', 'Sichtbar nur für dich oder deine Freunde']],
    hub: ['🌐', 'Hub', 'Die öffentlichen Gaming-Profile der Community, wie auf skeison.de/hub.', ['Profile als Popup', 'Kartenabende und Vitrine als neue Kacheln']]
  };
  function soon(v) {
    var s = SOON[v];
    return '<div class="view"><section class="card hero soon"><span class="em">' + s[0] + '</span><span class="tag">Kommt bald</span><h1>' + s[1] + '</h1><p>' + s[2] + '</p>' +
      '<ul>' + s[3].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      (v === 'hub' ? '<a class="btn ghost" href="../hub/">Hub im Browser öffnen</a>' : '') + '</section></div>';
  }

  // ---------------------------------------------------------------- Aktionen
  function startMeeting(place, people) {
    var id = uuid(), me = S.me;
    push({ k: 'meeting', row: { id: id, place: place, started_at: nowIso() } });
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
      var list = (rows || []).filter(function (p) { return p.status === 'accepted'; });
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
        all.map(function (p) { return chip(p, inMeeting(p.id), p.level === 'friend' ? 'Freund' : 'Bekannt'); }).join('') + '</div>' +
        (all.length ? '' : '<p class="hint" style="margin-top:10px">Noch keine Freunde oder Bekannten. Verbinden geht in der Wunschliste unter „Personen“, bis dahin als Gast.</p>') +
        '<h3>Gäste ohne Konto</h3>' + (guests.length ? '<div class="people" style="margin-bottom:12px">' + guests.map(function (g) { return chip({ name: g.guest_name }, g); }).join('') + '</div>' : '') +
        '<div class="inline"><input class="inp" id="guest" maxlength="30" placeholder="Name, z. B. Onkel Kurt" autocomplete="off"><button class="btn ghost" type="submit">Gast hinzufügen</button></div>' +
        '<p class="hint" style="margin:8px 0 0">Gäste sind Platzhalter mit Namen. Später lassen sie sich mit einem Konto verknüpfen.</p>';
    }
    function paint(b) { b.innerHTML = body(); }
    openDlg({
      eyebrow: m.place || 'Spieleabend', title: 'Wer spielt mit?', body: body(),
      foot: '<button class="btn" type="button" data-close>Fertig</button>',
      after: function () { var a = active(); if (a && !a.current_game && a.players.length) pickGame(); },
      init: function (b) {
        b.addEventListener('click', function (e) {
          var x = e.target.closest('[data-in],[data-out]'); if (!x || x.disabled) return;
          var a = active();
          if (x.dataset.out) push({ k: 'unplayer', id: x.dataset.out });
          else {
            var p = x.dataset.in === S.me.id ? S.me : all.filter(function (q) { return q.id === x.dataset.in; })[0];
            push({ k: 'player', row: { id: uuid(), meeting_id: a.id, user_id: p.id, sort: a.players.length }, show: { name: p.name, avatar: p.avatar, avatar_url: p.avatar_url, color: p.color } });
          }
          paint(b);
        });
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
  function endDialog() {
    var m = active(); if (!m) return;
    var w = dayWinners(m);
    openDlg({
      eyebrow: m.place || 'Spieleabend', title: 'Treffen beenden?',
      body: m.rounds.length
        ? '<p style="margin-top:0">' + m.rounds.length + ' Runden gespielt. ' + (w.length > 1 ? 'Gleichstand an der Spitze: ' : 'Vorn liegt ') +
          w.map(function (x) { return '<b>' + esc(x.p.name) + '</b>'; }).join(' und ') + ' mit ' + w[0].wins + ' Siegen.</p><p class="muted" style="margin:0">Danach sind die Runden fest und alle Mitspieler sehen das Ergebnis.</p>'
        : '<p style="margin-top:0">Es wurde noch keine Runde gespielt. Das Treffen wird verworfen.</p>',
      foot: '<button class="btn ghost" type="button" data-close>Weiterspielen</button><button class="btn" type="button" data-submit>' + (m.rounds.length ? 'Beenden und Tagessieger zeigen' : 'Verwerfen') + '</button>',
      submit: function () {
        if (m.rounds.length) { push({ k: 'patch', id: m.id, patch: { ended_at: nowIso() } }); podiumFor = m.id; }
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
        '<p class="muted" style="margin:0 0 6px">Speicherstand: ' + (Q.length ? Q.length + ' Änderungen warten aufs Senden' + (offline ? ' (offline)' : '') : 'alles gespeichert') + '.</p>' +
        '<p class="muted" style="margin:0">Tipps werden zuerst auf diesem Gerät gespeichert und gehen raus, sobald Netz da ist.</p>',
      foot: '<button class="btn danger left" type="button" data-logout>Abmelden</button>' + (Q.length ? '<button class="btn ghost" type="button" data-flush>Jetzt senden</button>' : '') + '<button class="btn" type="button" data-close>Schließen</button>',
      init: function () {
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
  main.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || b.disabled) return;
    var d = b.dataset;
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
  $('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-v]'); if (!b) return;
    view = b.dataset.v; render(); window.scrollTo(0, 0);
  });
  $('meBtn').addEventListener('click', function () { if (S) accountDialog(); });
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
  function renderGate() {
    $('tabs').hidden = true; $('meBtn').hidden = true; syncBadge(); keepAwake(false);
    main.innerHTML = '<form class="card hero gate" id="login" novalidate><p class="eyebrow">Skeison Games</p><h1>Wer gewinnt heute?</h1>' +
      '<p>Melde dich mit deinem Skeison-Konto an, demselben wie bei der Wunschliste.</p>' +
      '<div class="field"><label for="em">E-Mail</label><input class="inp" id="em" type="email" autocomplete="username" required></div>' +
      '<div class="field"><label for="pw">Passwort</label><input class="inp" id="pw" type="password" autocomplete="current-password" required></div>' +
      '<button class="btn" type="submit">Anmelden</button>' +
      '<p class="alt">Noch kein Konto? <a href="../wunschliste/?registrieren">Konto erstellen</a> · <a href="../wunschliste/?login">Passwort vergessen</a></p></form>';
    $('login').addEventListener('submit', async function (e) {
      e.preventDefault();
      var b = this.querySelector('button'), old = this.querySelector('.err'); if (old) old.remove();
      b.disabled = true;
      try { await Api.signIn($('em').value.trim(), $('pw').value); }
      catch (x) { b.insertAdjacentHTML('beforebegin', '<p class="err">' + errText(x) + '</p>'); }
      finally { b.disabled = false; }
    });
  }

  async function boot() {
    if (!Api.user) { S = null; Q = []; return renderGate(); }
    S = getLocal('cache', null); Q = getLocal('queue', []);
    if (S) render(); else main.innerHTML = '<p class="loading">Lädt …</p>';
    try { await load(); }
    catch (e) {
      if (!S) { main.innerHTML = '<div class="empty" style="margin-top:40px"><span class="em">📡</span><b>Laden hat nicht geklappt</b>' + errText(e) + '<p><button class="btn" type="button" data-reload>Neu laden</button></p></div>'; return; }
    }
    render(); flush();
  }
  Api.onAuthChange(boot);
  boot();
})();
