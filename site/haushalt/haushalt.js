// Haushaltsmanager: Tagesansicht ("Heute"), Aufgaben, Haushalt (Mitglieder, Gruppen, Einladen, Verlauf, Erinnerungen).
// Daten ueber die Funktionen aus supabase/haushalt.sql (hh_state laedt alles auf einmal, Aenderungen ueber hh_*).
// Gleiches Skeison-Konto wie die Wunschliste (wunschliste/api.js). In der Android-App (HaushaltNative) bekommt die App
// einen eigenen Geraete-Schluessel fuer Widget und Erinnerungen und wird nach jeder Aenderung benachrichtigt.
(function () {
  'use strict';
  var URL_ = 'https://pumdupjmmvimlxqvuymg.supabase.co', KEY = 'sb_publishable_VcunJmqIHajV3s2gfUMWSQ_MlIpmkas';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NATIVE = window.HaushaltNative || null;
  if (NATIVE) document.documentElement.classList.add('in-app');
  function native(o) { if (NATIVE) try { NATIVE.postMessage(JSON.stringify(o)); } catch (e) {} }

  var S = null, view = 'heute', filter = 'alle', showDone = false;
  var main = $('inhalt');
  var HOUSE_EMOJI = ['🏠', '🏡', '🏢', '🏘️', '🛖', '🏰', '⛺', '🚐'];
  var TASK_EMOJI = ['🧹', '🧽', '🍽️', '🗑️', '🛁', '🚽', '👕', '🧺', '🪴', '🛒', '🪟', '🛏️', '🧊', '🐾', '♻️', '🍳', '🧼', '🚗', '🌿', '📦', '🔧', '💡', '🐕', '📬'];
  var GROUP_EMOJI = ['👥', '🧒', '🧑‍🤝‍🧑', '👪', '🏠', '⬆️', '⬇️', '⭐'];
  var DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  var MACHINE_EMOJI = ['🍽️', '🧺', '🌀', '🧦', '🍞', '☕', '🤖', '🔥'];
  // Vorschlaege fuer neue Maschinen: Name, Symbol, Minuten (grobe Programmdauer, im Haushalt anpassbar)
  var MACHINES = [['Spülmaschine', '🍽️', 150], ['Waschmaschine', '🧺', 120], ['Trockner', '🌀', 90]];
  var EFF = ['', 'Wenig', 'Mittel', 'Hoch'];
  // Vorlagen: Titel, Emoji, Bereich, Einheit, Anzahl, Intensitaet, Zuteilung
  var TEMPLATES = [
    ['Spülmaschine ausräumen', '🍽️', 'Küche', 'tag', 1, 1, 'rotation'], ['Müll rausbringen', '🗑️', 'Küche', 'woche', 1, 1, 'rotation'],
    ['Staubsaugen', '🧹', 'Wohnung', 'woche', 1, 2, 'rotation'], ['Bad putzen', '🛁', 'Bad', 'woche', 1, 3, 'rotation'],
    ['Toilette putzen', '🚽', 'Bad', 'woche', 1, 2, 'rotation'], ['Wäsche waschen', '👕', 'Wäsche', 'tag', 3, 2, 'frei'],
    ['Wäsche zusammenlegen', '🧺', 'Wäsche', 'tag', 3, 1, 'frei'], ['Pflanzen gießen', '🪴', 'Wohnung', 'tag', 3, 1, 'fest'],
    ['Einkaufen', '🛒', 'Einkauf', 'woche', 1, 2, 'frei'], ['Küche wischen', '🧽', 'Küche', 'woche', 1, 2, 'rotation'],
    ['Bettwäsche wechseln', '🛏️', 'Schlafzimmer', 'woche', 2, 2, 'fest'], ['Kühlschrank ausmisten', '🧊', 'Küche', 'monat', 1, 2, 'rotation'],
    ['Fenster putzen', '🪟', 'Wohnung', 'monat', 3, 3, 'rotation'], ['Katzenklo', '🐾', 'Haustier', 'tag', 1, 1, 'rotation'],
    ['Altglas wegbringen', '♻️', 'Einkauf', 'monat', 1, 1, 'frei']];

  // ---------------------------------------------------------------- kleine Helfer
  function member(id) { return S && S.members.filter(function (m) { return m.id === id; })[0]; }
  function group(id) { return S && S.groups.filter(function (g) { return g.id === id; })[0]; }
  function house() { return S && S.households.filter(function (h) { return h.id === S.household; })[0]; }
  function av(m, cls) { return m ? '<span class="av' + (cls ? ' ' + cls : '') + '" style="--c:' + esc(m.color) + '" title="' + esc(m.name) + '">' + esc(m.avatar) + '</span>' : ''; }
  function first(name) { return String(name || '').split(' ')[0]; }
  function pool(t) {
    var g = t.group_id && group(t.group_id);
    return S.members.filter(function (m) { return !g || g.members.indexOf(m.id) >= 0; });
  }
  function mine(t) { return t.mode === 'frei' ? pool(t).some(function (m) { return m.id === S.me; }) : t.assignee === S.me; }
  function rhythm(t) {
    var n = t.freq_n;
    if (t.freq_unit === 'einmal') return 'Einmalig';
    if (t.freq_unit === 'tag') return n === 1 ? 'Täglich' : 'Alle ' + n + ' Tage';
    if (t.freq_unit === 'monat') return n === 1 ? 'Monatlich' : 'Alle ' + n + ' Monate';
    var d = DAYS.filter(function (_, i) { return t.weekdays & (1 << i); }).join(', ');
    return (n === 1 ? 'Wöchentlich' : 'Alle ' + n + ' Wochen') + (d ? ' · ' + d : '');
  }
  function dueText(d) {
    if (d < -1) return 'seit ' + (-d) + ' Tagen fällig';
    if (d === -1) return 'seit gestern fällig';
    if (d === 0) return 'heute';
    if (d === 1) return 'morgen';
    if (d < 7) return 'in ' + d + ' Tagen';
    var x = new Date(S.today + 'T12:00:00'); x.setDate(x.getDate() + d);
    return 'am ' + x.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  }
  function lvl(t) {
    var up = t.level > t.effort;
    return '<span class="lvl l' + t.level + (up ? ' up' : '') + (t.level === 3 && t.urgent ? ' max' : '') + (up ? ' show' : '') + '" title="Intensität ' + t.level +
      ' von 3' + (up ? ' (gestiegen, weil liegen geblieben)' : '') + '"><i></i><i></i><i></i></span>';
  }
  function who(t) {
    if (t.mode === 'frei') { var g = t.group_id && group(t.group_id); return '<span class="who">🙋 wer Zeit hat' + (g ? ' · ' + esc(g.name) : '') + '</span>'; }
    var m = member(t.assignee);
    if (t.mode === 'rotation') {
      var nx = member(t.next_after);
      return '<span class="who">🔁 ' + (m ? av(m) + ' ' + esc(first(m.name)) : 'niemand') + (nx && nx !== m ? ' → ' + esc(first(nx.name)) : '') + '</span>';
    }
    return m ? '<span class="who">' + av(m) + ' ' + esc(first(m.name)) + '</span>' : '<span class="who">niemand zugeteilt</span>';
  }
  function dayOf(ts) { var d = new Date(ts); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function rank(a, b) { return (b.urgent - a.urgent) || (a.due_in - b.due_in) || (b.level - a.level) || a.title.localeCompare(b.title, 'de'); }
  function errText(e) {
    var c = (e && (e.code || e.message)) || '';
    var map = { network: 'Keine Verbindung. Bitte gleich noch einmal versuchen.', invalid_code: 'Der Code stimmt nicht oder ist abgelaufen.', too_many: 'Das Limit ist erreicht.',
      full: 'Der Haushalt ist voll (20 Personen).', forbidden: 'Dafür fehlen die Rechte.', no_profile: 'Bitte zuerst einmal die Wunschliste öffnen, damit dein Profil angelegt wird.',
      invalid_grant: 'E-Mail oder Passwort stimmen nicht.', invalid_credentials: 'E-Mail oder Passwort stimmen nicht.', not_last: 'Nur der letzte Eintrag einer Aufgabe lässt sich zurücknehmen.' };
    for (var k in map) if (c.indexOf(k) >= 0) return map[k];
    return 'Das hat nicht geklappt (' + esc(c || 'Fehler') + ').';
  }

  // ---------------------------------------------------------------- Meldung unten
  var toastT;
  function toast(text, undo) {
    $('toastText').textContent = text;
    var b = $('toastBtn'); b.hidden = !undo; b.onclick = function () { $('toast').classList.remove('show'); undo(); };
    $('toast').classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { $('toast').classList.remove('show'); }, undo ? 6000 : 3200);
  }

  // ---------------------------------------------------------------- Fenster (eines fuer alles)
  var dlg = $('dlg'), dlgOpen = false, dlgSubmit = null;
  function openDlg(o) {
    $('dlgEyebrow').textContent = o.eyebrow || (house() ? house().name : 'Haushalt');
    $('dlgTitle').textContent = o.title;
    // Inhalt jedes Mal neu, damit keine Klick-Handler frueherer Fenster haengen bleiben
    var old = $('dlgBody'), nb = old.cloneNode(false);
    nb.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
    old.parentNode.replaceChild(nb, old);
    nb.innerHTML = o.body || '';
    $('dlgFoot').innerHTML = o.foot || '';
    $('dlgFoot').hidden = !o.foot;
    dlgSubmit = o.submit || null;
    if (!dlg.open) {
      dlg.showModal();
      if (!dlgOpen) { dlgOpen = true; try { history.pushState({ hhDlg: 1 }, ''); } catch (e) {} }
    }
    $('dlgBody').scrollTop = 0;
    if (o.init) o.init($('dlgBody'));
    var f = $('dlgBody').querySelector('[autofocus]'); if (f && !NATIVE && window.innerWidth > 700) f.focus();
  }
  function closeDlg() { if (dlg.open) dlg.close(); }
  dlg.addEventListener('close', function () {
    if (!dlgOpen) return;
    dlgOpen = false;
    if (history.state && history.state.hhDlg) history.back();
  });
  dlg.addEventListener('click', function (e) {
    if (e.target.closest('[data-close]')) { closeDlg(); return; }
    if (e.target === dlg) { var r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDlg(); }
    var b = e.target.closest('[data-submit]'); if (b) { e.preventDefault(); submit(); }
  });
  window.addEventListener('popstate', function () { if (dlgOpen) { dlgOpen = false; closeDlg(); } });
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

  // ---------------------------------------------------------------- Laden
  async function load(hid) {
    S = await Api.rpc('hh_state', { p_household: hid || (S && S.household) || null });
    try { if (S.household) localStorage.setItem('hh-last', S.household); } catch (e) {}
    render();
    ensureDevice();
    native({ t: 'changed', open: openToday().length });
  }
  async function act(fn, msg) {
    try { var r = await fn(); await load(); if (msg) toast(typeof msg === 'function' ? msg(r) : msg); return r; }
    catch (e) { toast(errText(e)); throw e; }
  }

  // In der App: eigener Schluessel fuer Widget und Erinnerungen (einmal je Konto und Geraet)
  async function ensureDevice() {
    if (!NATIVE || !S) return;
    // Die App weiss, ob sie schon einen gueltigen Schluessel fuer dieses Konto hat (nach Abmelden oder Entfernen nicht mehr)
    try { if (NATIVE.hasDevice && NATIVE.hasDevice(S.me)) return; } catch (e) { return; }
    if (ensureDevice.busy) return;
    ensureDevice.busy = true;
    try {
      var tok = await Api.rpc('hh_device_create', { p_name: 'Android-App' });
      native({ t: 'device', token: tok, url: URL_, key: KEY, user: S.me });
    } catch (e) { /* naechster Start versucht es erneut */ }
    ensureDevice.busy = false;
  }

  // ---------------------------------------------------------------- Kopf
  function header() {
    var h = house(), logged = !!(Api.user && S);
    $('tabs').hidden = !logged || !h; $('hhSwitch').hidden = !logged || !h; $('meBtn').hidden = !logged;
    if (!logged) return;
    $('meBtn').textContent = S.profile ? S.profile.avatar : '🙂';
    if (!h) return;
    $('hhEmoji').textContent = h.emoji; $('hhName').textContent = h.name;
    var n = openToday().length;
    $('badge').hidden = !n; $('badge').textContent = n;
    Array.prototype.forEach.call($('tabs').children, function (b) {
      var on = b.dataset.v === view; b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  function openToday() { return S && S.household ? S.tasks.filter(function (t) { return t.due_in <= 0 && mine(t); }) : []; }

  // ---------------------------------------------------------------- Ansichten
  function render() {
    header();
    if (!S.household) return renderWelcome();
    if (view === 'aufgaben') renderTasks(); else if (view === 'haushalt') renderHouse(); else renderToday();
  }

  function row(t, opts) {
    opts = opts || {};
    var late = t.due_in < 0, meta = [];
    if (opts.showDue !== false) meta.push('<span class="' + (late ? 'late' + (t.urgent ? ' bad' : '') : '') + '">' + esc(dueText(t.due_in)) + '</span>');
    meta.push('<span>' + esc(rhythm(t)) + '</span>');
    if (opts.who !== false) meta.push(who(t));
    if (t.area && opts.area !== false) meta.push('<span>' + esc(t.area) + '</span>');
    return '<div class="task' + (t.urgent ? ' urgent' : '') + '" data-t="' + t.id + '">' +
      '<button class="check" type="button" data-done="' + t.id + '" aria-label="' + esc(t.title) + ' erledigt">✓</button>' +
      '<div class="t-main" data-open="' + t.id + '"><div class="t-title"><span class="em" aria-hidden="true">' + esc(t.emoji) + '</span><span>' + esc(t.title) + '</span></div>' +
      '<div class="t-meta">' + meta.join('') + (t.urgent ? '<span class="tag bad">dringend</span>' : '') + '</div></div>' +
      '<div class="t-side">' + lvl(t) + '<button class="icon-btn more" type="button" data-open="' + t.id + '" aria-label="Mehr zu ' + esc(t.title) + '">⋯</button></div></div>';
  }
  function doneRow(l) {
    return '<div class="task done"><button class="check on" type="button" data-undo="' + l.id + '" aria-label="' + esc(l.title) + ' wieder offen">✓</button>' +
      '<div class="t-main"><div class="t-title"><span class="em" aria-hidden="true">' + esc(l.emoji || '✅') + '</span><span>' + esc(l.title || 'Aufgabe') + '</span></div>' +
      '<div class="t-meta"><span>+' + l.points + (l.points === 1 ? ' Punkt · ' : ' Punkte · ') + new Date(l.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + '</span></div></div><span></span></div>';
  }

  function renderToday() {
    var open = openToday().sort(rank);
    var doneToday = S.log.filter(function (l) { return l.kind === 'done' && l.user === S.me && dayOf(l.at) === S.today && l.title; });
    var soon = S.tasks.filter(function (t) { return t.due_in > 0 && t.due_in <= 7 && mine(t); }).sort(rank);
    var total = open.length + doneToday.length, pct = total ? doneToday.length / total : 1;
    var me = member(S.me) || {}, hour = new Date().getHours();
    var hi = hour < 11 ? 'Guten Morgen' : hour < 17 ? 'Hallo' : 'Guten Abend';
    var date = new Date(S.today + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    var C = 2 * Math.PI * 44;
    var others = S.members.filter(function (m) { return m.id !== S.me; }).map(function (m) {
      var t = S.tasks.filter(function (x) { return x.due_in <= 0 && x.mode !== 'frei' && x.assignee === m.id; });
      return '<div class="other">' + av(m, 'lg') + '<div class="nm">' + esc(m.name) + '<small>' +
        (t.length ? esc(t.map(function (x) { return x.emoji + ' ' + x.title; }).join(', ')) : 'heute nichts offen') + '</small></div>' +
        '<span class="tag' + (t.length ? ' gold' : '') + '">' + t.length + ' offen</span></div>';
    }).join('');
    main.innerHTML = '<div class="view">' +
      '<section class="card hello"><div><p class="eyebrow">' + esc(date) + '</p><h1>' + hi + ', ' + esc(first(me.name || (S.profile && S.profile.name))) + '</h1>' +
      '<p>' + (open.length ? (open.length === 1 ? 'Eine Sache steht heute an.' : open.length + ' Dinge stehen heute an.') + (open.some(function (t) { return t.urgent; }) ? ' Einiges davon ist schon länger liegen geblieben.' : '')
        : total ? 'Alles erledigt für heute. Stark!' : 'Heute steht nichts für dich an.') + '</p>' +
      '<div class="stats"><span class="stat"><b>' + (me.points || 0) + '</b> Punkte diese Woche</span><span class="stat"><b>' + (me.done || 0) + '</b> erledigt</span></div></div>' +
      '<div class="ring' + (total && !open.length ? ' full' : '') + '" role="img" aria-label="' + doneToday.length + ' von ' + total + ' erledigt"><svg viewBox="0 0 100 100"><circle class="bgc" cx="50" cy="50" r="44"/>' +
      '<circle class="fgc" cx="50" cy="50" r="44" stroke-dasharray="' + C + '" stroke-dashoffset="' + (C * (1 - pct)) + '"/></svg>' +
      '<div class="lbl"><b>' + doneToday.length + '/' + total + '</b><span>erledigt</span></div></div></section>' +
      '<div class="cols"><div>' +
        '<div class="sec-h"><h2>Deine Daily Doings</h2><span>' + open.length + ' offen</span></div>' +
        '<div class="tasks">' + (open.length ? open.map(function (t) { return row(t); }).join('')
          : '<div class="empty"><span class="em">✨</span><b>Nichts offen</b>' + (S.tasks.length ? 'Genieß den Tag.' : 'Leg unter „Aufgaben“ los, z. B. mit einer Vorlage.') + '</div>') + '</div>' +
        (doneToday.length ? '<div class="sec-h" style="margin-top:18px"><h2>Heute erledigt</h2><button class="fold" type="button" data-fold>' + (showDone ? 'Ausblenden' : 'Zeigen (' + doneToday.length + ')') + '</button></div>' +
          (showDone ? '<div class="tasks">' + doneToday.map(doneRow).join('') + '</div>' : '') : '') +
        (soon.length ? '<div class="sec-h" style="margin-top:18px"><h2>Demnächst</h2><span>7 Tage</span></div><div class="tasks">' + soon.slice(0, 8).map(function (t) { return row(t); }).join('') + '</div>' : '') +
      '</div><div>' +
        machinesBox() +
        (others ? '<div class="sec-h"><h2>Die anderen heute</h2></div><div class="others">' + others + '</div>' : '') +
        weekBox() +
      '</div></div></div>';
  }

  function weekBox() {
    var max = Math.max.apply(null, S.members.map(function (m) { return m.points; }).concat([1]));
    return '<div class="sec-h" style="margin-top:18px"><h2>Diese Woche</h2><span>Punkte</span></div><div class="rows">' +
      S.members.slice().sort(function (a, b) { return b.points - a.points; }).map(function (m) {
        return '<div class="row">' + av(m, 'lg') + '<div class="grow"><b>' + esc(m.name) + (m.id === S.me ? ' <span class="muted">(du)</span>' : '') + (isWinner(m.id) ? ' <span title="Haushaltssieger der Woche">👑</span>' : '') + '</b>' +
          '<div class="bar" style="margin-top:6px"><i style="width:' + Math.round(100 * m.points / max) + '%"></i></div></div><span class="pts">' + m.points + '</span></div>';
      }).join('') + '</div><p class="hint" style="margin:10px 0 0">Punkte = Intensität beim Erledigen. Wer Liegengebliebenes übernimmt, bekommt mehr.</p>';
  }

  function isWinner(id) { var w = S.stats && S.stats.winner && S.stats.winner.woche; return !!(w && w.users.indexOf(id) >= 0); }

  // ---------------------------------------------------------------- Maschinen
  function left(ms) {
    var min = Math.max(0, Math.ceil(ms / 60000));
    return min >= 60 ? Math.floor(min / 60) + ":" + String(min % 60).padStart(2, "0") + " h" : min + " min";
  }
  function machineCard(m) {
    var r = m.run, starter = r && member(r.user);
    if (!r) return "<button class=\"mach\" type=\"button\" data-mstart=\"" + m.id + "\"><span class=\"em\">" + esc(m.emoji) + "</span><span class=\"nm\">" + esc(m.name) +
      "<small>" + left(m.minutes * 60000) + " · antippen zum Starten</small></span><span class=\"go\">Start</span></button>";
    var end = new Date(r.ends_at).getTime(), start = new Date(r.started_at).getTime(), ready = r.status === "ready" || end <= Date.now();
    var pct = ready ? 100 : Math.min(100, Math.round(100 * (Date.now() - start) / Math.max(1, end - start)));
    return "<button class=\"mach " + (ready ? "ready" : "running") + "\" type=\"button\" data-mrun=\"" + m.id + "\" data-ends=\"" + end + "\" data-start=\"" + start + "\">" +
      "<span class=\"em\">" + esc(m.emoji) + "</span><span class=\"nm\">" + esc(m.name) + "<small data-left>" +
      (ready ? "Fertig! Ausräumen" : "noch " + left(end - Date.now()) + " · bis " + new Date(end).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })) +
      (starter && starter.id !== S.me ? " · " + esc(first(starter.name)) : "") + "</small><span class=\"bar\"><i style=\"width:" + pct + "%\"></i></span></span>" +
      "<span class=\"go\">" + (ready ? "🎉" : "⏱") + "</span></button>";
  }
  function machinesBox() {
    if (!S.machines || !S.machines.length) return "<div class=\"sec-h\"><h2>Maschinen</h2></div><button class=\"mach add\" type=\"button\" data-mnew>" +
      "<span class=\"em\">⏱</span><span class=\"nm\">Spül- oder Waschmaschine mit Timer<small>Starten, wenn sie läuft; die App meldet sich, wenn sie fertig ist.</small></span><span class=\"go\">+</span></button>";
    return "<div class=\"sec-h\"><h2>Maschinen</h2><span>" + S.machines.filter(function (m) { return m.run; }).length + " aktiv</span></div><div class=\"machs\">" +
      S.machines.map(machineCard).join("") + "</div><div style=\"height:18px\"></div>";
  }
  // Restzeit alle 20 Sekunden nachfuehren; ist eine Maschine fertig, neu laden
  setInterval(function () {
    var due = false;
    document.querySelectorAll(".mach.running[data-ends]").forEach(function (el) {
      var end = +el.dataset.ends, start = +el.dataset.start, l = el.querySelector("[data-left]"), b = el.querySelector(".bar i");
      if (end <= Date.now()) { due = true; return; }
      if (l) l.firstChild.textContent = "noch " + left(end - Date.now()) + " · bis " + new Date(end).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      if (b) b.style.width = Math.round(100 * (Date.now() - start) / Math.max(1, end - start)) + "%";
    });
    if (due && !dlgOpen) load().catch(function () {});
  }, 20000);

  function machineDialog(m) {
    var isNew = !m; m = m || { name: "", emoji: "🧺", minutes: 120 };
    var have = (S.machines || []).map(function (x) { return x.name; });
    openDlg({ eyebrow: "Maschine", title: isNew ? "Maschine hinzufügen" : m.name,
      body: (isNew ? "<div class=\"field\"><span class=\"lb\">Vorschläge</span><div class=\"chips\">" + MACHINES.filter(function (x) { return have.indexOf(x[0]) < 0; }).map(function (x, i) {
          return "<button class=\"chip\" type=\"button\" data-preset=\"" + MACHINES.indexOf(x) + "\">" + x[1] + " " + esc(x[0]) + "</button>"; }).join("") + "</div></div>" : "") +
        "<div class=\"field\"><label for=\"mN\">Name</label><input class=\"inp\" id=\"mN\" maxlength=\"30\" value=\"" + esc(m.name) + "\" placeholder=\"z. B. Waschmaschine\"></div>" +
        "<div class=\"field\"><span class=\"lb\">Symbol</span><div class=\"emojis\" data-emoji>" + MACHINE_EMOJI.map(function (e) { return "<button type=\"button\" class=\"" + (e === m.emoji ? "on" : "") + "\">" + e + "</button>"; }).join("") + "</div></div>" +
        "<div class=\"field\"><label for=\"mM\">Wie lange läuft sie? (Minuten)</label><div class=\"inline\"><input class=\"inp\" id=\"mM\" type=\"number\" min=\"5\" max=\"600\" step=\"5\" value=\"" + m.minutes + "\" style=\"max-width:120px\">" +
        "<span class=\"muted\" id=\"mMh\"></span></div><p class=\"hint\">Grob reicht: Eco-Programme dauern oft 2½ bis 3½ Stunden. Die Zeit gilt für den ganzen Haushalt.</p></div>",
      foot: (isNew ? "" : "<button class=\"btn danger left\" type=\"button\" data-del>Löschen</button>") + "<button class=\"btn ghost\" type=\"button\" data-close>Abbrechen</button><button class=\"btn\" type=\"button\" data-submit>Speichern</button>",
      init: function (b) {
        var hrs = function () { var v = +$("mM").value || 0; $("mMh").textContent = v >= 60 ? "= " + left(v * 60000) : ""; };
        hrs(); $("mM").addEventListener("input", hrs);
        b.addEventListener("click", function (e) {
          var em = e.target.closest("[data-emoji] button"); if (em) em.parentNode.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === em); });
          var p = e.target.closest("[data-preset]");
          if (p) { var x = MACHINES[+p.dataset.preset]; $("mN").value = x[0]; $("mM").value = x[2]; hrs();
            b.querySelectorAll("[data-emoji] button").forEach(function (y) { y.classList.toggle("on", y.textContent === x[1]); }); }
        });
        var del = $("dlgFoot").querySelector("[data-del]");
        if (del) del.onclick = function () { confirmDlg(m.name + " löschen?", "Die Zähler dieser Maschine gehen dabei verloren.", "Löschen", function () {
          return act(function () { return Api.rpc("hh_machine_delete", { p_id: m.id }); }, "Maschine gelöscht"); }); };
      },
      submit: async function (b) {
        var name = $("mN").value.trim(), min = Math.round(+$("mM").value);
        if (!name) throw userErr("Bitte einen Namen eingeben.");
        if (!(min >= 5 && min <= 600)) throw userErr("Bitte eine Dauer zwischen 5 und 600 Minuten eingeben.");
        await Api.rpc("hh_machine_save", { p_household: S.household, p_id: isNew ? null : m.id, p_name: name, p_emoji: (b.querySelector("[data-emoji] .on") || {}).textContent || "🧺", p_minutes: min });
        closeDlg(); await load(); toast(isNew ? name + " hinzugefügt. Antippen startet den Timer." : "Gespeichert");
      } });
  }
  async function machineStart(m) {
    await act(function () { return Api.rpc("hh_machine_start", { p_machine: m.id }); },
      m.emoji + " " + m.name + " läuft · fertig gegen " + new Date(Date.now() + m.minutes * 60000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }));
  }
  function runDialog(m) {
    var r = m.run, end = new Date(r.ends_at), ready = r.status === "ready" || end <= new Date(), st = member(r.user);
    openDlg({ eyebrow: "Maschine", title: m.emoji + " " + m.name,
      body: "<div class=\"rows\"><div class=\"row\"><span class=\"av lg\">" + (ready ? "🎉" : "⏱") + "</span><div class=\"grow\"><b>" + (ready ? "Fertig" : "Läuft noch " + left(end - new Date())) + "</b><small>" +
        "Gestartet " + new Date(r.started_at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + (st ? " von " + esc(first(st.name)) : "") +
        " · " + (ready ? "fertig seit " : "fertig um ") + end.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + "</small></div></div></div>" +
        (NATIVE && r.user === S.me && S.settings.machine_notify ? "<p class=\"hint\">Die App meldet sich, wenn die Zeit um ist.</p>" : ""),
      foot: "<button class=\"btn ghost left\" type=\"button\" data-cancel>" + (ready ? "Nicht zählen" : "Abbrechen") + "</button><button class=\"btn ghost\" type=\"button\" data-edit>Dauer ändern</button>" +
        "<button class=\"btn\" type=\"button\" data-submit>" + (ready ? "Ausgeräumt" : "Schon fertig") + "</button>",
      init: function () {
        var f = $("dlgFoot");
        f.querySelector("[data-cancel]").onclick = function () { closeDlg(); act(function () { return Api.rpc("hh_machine_finish", { p_run: r.id, p_cancel: true }); }, "Abgebrochen, zählt nicht"); };
        f.querySelector("[data-edit]").onclick = function () { machineDialog(m); };
      },
      submit: async function () { await Api.rpc("hh_machine_finish", { p_run: r.id, p_cancel: false }); closeDlg(); await load(); toast(m.emoji + " " + m.name + " ausgeräumt ✓"); } });
  }

  // ---------------------------------------------------------------- Statistik
  function statsBox() {
    var st = S.stats; if (!st) return "";
    var P = [["tag", "Heute"], ["woche", "Woche"], ["monat", "Monat"], ["jahr", "Jahr"]];
    var line = function (label, c, em) {
      return "<tr><th>" + (em ? "<span class=\"em\">" + esc(em) + "</span>" : "") + esc(label) + "</th>" + P.map(function (p) { return "<td>" + (c[p[0]] || 0) + "</td>"; }).join("") + "</tr>";
    };
    var w = st.winner, crown = function (x, label) {
      if (!x) return "";
      var names = x.users.map(function (id) { var m = member(id); return m ? first(m.name) : null; }).filter(Boolean);
      return "<div class=\"winner\"><span class=\"cr\">🏆</span><div><small>" + label + "</small><b>" + esc(names.join(" & ")) + "</b><span>" + x.points + (x.points === 1 ? " Punkt" : " Punkte") + (names.length > 1 ? " · Gleichstand" : "") + "</span></div></div>";
    };
    return "<div class=\"sec-h\" style=\"margin-top:22px\"><h2>Statistik</h2><span>erledigt</span></div>" +
      (w && (w.woche || w.monat) ? "<div class=\"winners\">" + crown(w.woche, "Haushaltssieger der Woche") + crown(w.monat, "Sieger im Monat") + "</div>" : "") +
      "<div class=\"card stat-t\"><table><thead><tr><th></th>" + P.map(function (p) { return "<th>" + p[1] + "</th>"; }).join("") + "</tr></thead><tbody>" +
      line("Aufgaben, alle", st.tasks.alle) + line("Aufgaben, du", st.tasks.ich) +
      st.machines.map(function (m) { return line(m.name, m.alle, m.emoji); }).join("") +
      "</tbody></table></div>" +
      (st.machines.length ? "<p class=\"hint\" style=\"margin:8px 0 0\">Maschinen zählen, wenn sie gestartet und nicht abgebrochen wurden.</p>" : "");
  }

  function renderTasks() {
    var areas = [];
    S.tasks.forEach(function (t) { var a = t.area || ''; if (areas.indexOf(a) < 0) areas.push(a); });
    areas.sort(function (a, b) { return !a - !b || a.localeCompare(b, 'de'); });
    var list = S.tasks.filter(function (t) { return filter === 'alle' || (filter === 'meine' ? mine(t) : (t.area || '') === filter.slice(2)); });
    var by = {};
    list.forEach(function (t) { (by[t.area || ''] = by[t.area || ''] || []).push(t); });
    main.innerHTML = '<div class="view"><div class="toolbar"><div class="chips" id="chips">' +
      [['alle', 'Alle'], ['meine', 'Meine']].concat(areas.filter(Boolean).map(function (a) { return ['a:' + a, a]; })).map(function (c) {
        return '<button class="chip' + (filter === c[0] ? ' on' : '') + '" type="button" data-f="' + esc(c[0]) + '">' + esc(c[1]) + '</button>';
      }).join('') + '</div><button class="btn ghost small" type="button" data-tpl>Vorlagen</button></div>' +
      (list.length ? areas.filter(function (a) { return by[a]; }).map(function (a) {
        return '<section class="area"><div class="sec-h"><h2>' + esc(a || 'Ohne Bereich') + '</h2><span>' + by[a].length + '</span></div><div class="tasks">' +
          by[a].sort(rank).map(function (t) { return row(t, { area: false }); }).join('') + '</div></section>';
      }).join('') : '<div class="empty"><span class="em">📋</span><b>' + (S.tasks.length ? 'Keine passenden Aufgaben' : 'Noch keine Aufgaben') + '</b>' +
        (S.tasks.length ? 'Anderen Filter wählen.' : 'Leg die erste an oder nimm eine Vorlage.') + '<p style="margin:14px 0 0"><button class="btn" type="button" data-tpl>Vorlagen ansehen</button></p></div>') +
      '</div><button class="btn fab" type="button" data-new>+ Neue Aufgabe</button>';
  }

  function renderHouse() {
    var h = house(), owner = h.role === 'owner';
    var names = function (ids) { return ids.map(function (id) { var m = member(id); return m ? first(m.name) : null; }).filter(Boolean).join(', ') || 'noch niemand'; };
    main.innerHTML = '<div class="view">' +
      '<section class="card hh-card"><span class="big" aria-hidden="true">' + esc(h.emoji) + '</span><div><p class="eyebrow">Haushalt</p><h1>' + esc(h.name) + '</h1>' +
        '<span class="muted">' + S.members.length + (S.members.length === 1 ? ' Person' : ' Personen') + ' · ' + S.tasks.length + ' Aufgaben</span></div>' +
        '<div class="acts"><button class="btn ghost" type="button" data-edit-house>Bearbeiten</button><button class="btn" type="button" data-invite>Jemanden einladen</button></div></section>' +
      '<div class="grid2"><div>' +
        '<div class="sec-h"><h2>Mitglieder</h2><span>' + S.members.length + '</span></div><div class="rows">' + S.members.map(function (m) {
          return '<div class="row' + (owner && m.id !== S.me ? ' click" data-member="' + m.id : '') + '">' + av(m, 'lg') + '<div class="grow"><b>' + esc(m.name) + (m.id === S.me ? ' <span class="muted">(du)</span>' : '') + '</b>' +
            '<small>' + (m.role === 'owner' ? 'Verwaltet den Haushalt' : 'Mitglied') + ' · ' + m.done + ' erledigt diese Woche</small></div><span class="pts">' + m.points + ' P</span></div>';
        }).join('') + '</div>' +
        '<div class="sec-h" style="margin-top:22px"><h2>Gruppen</h2><button class="fold" type="button" data-group="">+ Neue Gruppe</button></div><div class="rows">' +
        (S.groups.length ? S.groups.map(function (g) {
          return '<div class="row click" data-group="' + g.id + '"><span class="av lg">' + esc(g.emoji) + '</span><div class="grow"><b>' + esc(g.name) + '</b><small>' + esc(names(g.members)) + '</small></div><span class="muted">›</span></div>';
        }).join('') : '<p class="hint" style="margin:0">Teilt den Haushalt auf, z. B. „Kinder“ oder „WG oben“. Aufgaben lassen sich dann nur innerhalb einer Gruppe abwechseln.</p>') + '</div>' +
        weekBox() +
      '</div><div>' +
        '<div class="sec-h"><h2>Erinnerungen und App</h2></div><div class="rows">' +
          '<div class="row click" data-settings><span class="av lg">⏰</span><div class="grow"><b>Morgens um ' + esc(S.settings.remind_at) + '</b><small>' +
            (S.settings.evening ? 'Abends um 19 Uhr an Offenes erinnern' : 'Keine Erinnerung am Abend') + ' · in der Android-App</small></div><span class="muted">›</span></div>' +
          '<div class="row click" data-houses><span class="av lg">🏘️</span><div class="grow"><b>Meine Haushalte</b><small>' + S.households.length + ' · wechseln, neu anlegen, beitreten</small></div><span class="muted">›</span></div>' +
        '</div>' +
        '<div class="sec-h" style="margin-top:22px"><h2>Maschinen</h2><button class="fold" type="button" data-mnew>+ Maschine</button></div><div class="rows">' +
        (S.machines.length ? S.machines.map(function (m) {
          return '<div class="row click" data-medit="' + m.id + '"><span class="av lg">' + esc(m.emoji) + '</span><div class="grow"><b>' + esc(m.name) + '</b><small>' + left(m.minutes * 60000) + (m.run ? ' · läuft gerade' : '') + '</small></div><span class="muted">›</span></div>';
        }).join('') : '<p class="hint" style="margin:0">Spül- und Waschmaschine mit Timer: starten, wenn sie läuft, und sehen, wann sie fertig ist. Jeder Durchgang wird gezählt.</p>') + '</div>' +
        statsBox() +
        '<div class="sec-h" style="margin-top:22px"><h2>Verlauf</h2><span>zuletzt</span></div><div class="log">' +
        (S.log.length ? S.log.slice(0, 20).map(function (l) {
          var m = member(l.user), d = new Date(l.at);
          return '<div><time>' + d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + '</time>' +
            '<span>' + esc(m ? first(m.name) : 'Jemand') + ' ' + (l.kind === 'snooze' ? 'hat verschoben: ' : '') + esc((l.emoji || '') + ' ' + (l.title || 'gelöschte Aufgabe')) + '</span>' +
            (l.kind === 'done' ? '<span class="p">+' + l.points + '</span>' : '') + '</div>';
        }).join('') : '<p class="hint" style="margin:6px 0 0">Noch nichts erledigt.</p>') + '</div>' +
        '<p style="margin-top:22px"><button class="btn danger small" type="button" data-leave>Haushalt verlassen</button></p>' +
      '</div></div></div>';
  }

  function renderWelcome() {
    main.innerHTML = '<section class="card gate"><p class="eyebrow">Haushalt</p><h1>Willkommen' + (S.profile ? ', ' + esc(first(S.profile.name)) : '') + '</h1>' +
      '<p>Leg deinen Haushalt an und lade die anderen ein, oder tritt mit einem Code bei, den du bekommen hast.</p>' +
      '<p><button class="btn" type="button" data-new-house>Haushalt anlegen</button></p><p><button class="btn ghost" type="button" data-join>Mit Code beitreten</button></p>' +
      '<ul class="feat"><li>Aufgaben mit Rhythmus: täglich, wöchentlich an festen Tagen, monatlich</li><li>Abwechselnd verteilt, fest oder „wer Zeit hat“</li>' +
      '<li>Bleibt etwas liegen, steigt die Intensität von selbst</li><li>Spül- und Waschmaschine mit Timer, Zähler und Haushaltssieger</li><li>Tagesansicht, Widget und Erinnerungen in der Android-App</li></ul></section>';
  }

  function renderGate() {
    header();
    main.innerHTML = '<form class="card gate" id="login" novalidate><p class="eyebrow">Skeison · Haushalt</p><h1>Gemeinsam den Haushalt schaffen</h1>' +
      '<p>Melde dich mit deinem Skeison-Konto an, demselben wie bei der Wunschliste.</p>' +
      '<div class="field"><label for="em">E-Mail</label><input class="inp" id="em" type="email" autocomplete="username" required></div>' +
      '<div class="field"><label for="pw">Passwort</label><input class="inp" id="pw" type="password" autocomplete="current-password" required></div>' +
      '<button class="btn" type="submit">Anmelden</button>' +
      '<p class="alt">Noch kein Konto? <a href="../wunschliste/?registrieren">Konto erstellen</a> · <a href="../wunschliste/?login">Passwort vergessen</a></p>' +
      '<ul class="feat"><li>Daily Doings: was heute für dich ansteht</li><li>Aufgaben wechseln sich zwischen euch ab</li><li>Erinnerungen und Widget in der App</li></ul></form>';
    $('login').addEventListener('submit', async function (e) {
      e.preventDefault();
      var b = this.querySelector('button'), old = this.querySelector('.err'); if (old) old.remove();
      b.disabled = true;
      try { await Api.signIn($('em').value.trim(), $('pw').value); }
      catch (x) { b.insertAdjacentHTML('beforebegin', '<p class="err">' + errText(x) + '</p>'); }
      finally { b.disabled = false; }
    });
  }

  // ---------------------------------------------------------------- Fenster: Aufgabe
  function seg(name, items, val) {
    return '<div class="seg' + (name === 'effort' ? ' eff' : '') + '" data-seg="' + name + '">' + items.map(function (x) {
      return '<button type="button" data-val="' + esc(x[0]) + '" class="' + (String(val) === String(x[0]) ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>';
  }
  function segVal(body, name) { var b = body.querySelector('[data-seg="' + name + '"] .on'); return b ? b.dataset.val : null; }

  function taskDialog(t, tpl) {
    var isNew = !t;
    t = t || { title: '', emoji: '🧹', area: '', note: '', effort: 2, freq_unit: 'woche', freq_n: 1, weekdays: 0, mode: 'rotation', group_id: null, assignee: S.me };
    if (tpl) { t.title = tpl[0]; t.emoji = tpl[1]; t.area = tpl[2]; t.freq_unit = tpl[3]; t.freq_n = tpl[4]; t.effort = tpl[5]; t.mode = tpl[6]; }
    var areas = []; S.tasks.forEach(function (x) { if (x.area && areas.indexOf(x.area) < 0) areas.push(x.area); });
    ['Küche', 'Bad', 'Wohnung', 'Wäsche', 'Einkauf', 'Garten'].forEach(function (a) { if (areas.indexOf(a) < 0) areas.push(a); });
    var due = isNew ? S.today : t.next_due;
    openDlg({ eyebrow: isNew ? 'Neue Aufgabe' : 'Aufgabe bearbeiten', title: isNew ? (t.title || 'Neue Aufgabe') : t.title,
      body: '<div class="field"><label for="fT">Was ist zu tun?</label><input class="inp" id="fT" maxlength="60" value="' + esc(t.title) + '" placeholder="z. B. Bad putzen" autofocus></div>' +
        '<div class="field"><span class="lb">Symbol</span><div class="emojis" data-emoji>' + TASK_EMOJI.map(function (e) { return '<button type="button" class="' + (e === t.emoji ? 'on' : '') + '">' + e + '</button>'; }).join('') + '</div></div>' +
        '<div class="field"><label for="fA">Bereich</label><input class="inp" id="fA" maxlength="30" list="areas" value="' + esc(t.area) + '" placeholder="z. B. Küche"><datalist id="areas">' +
          areas.map(function (a) { return '<option value="' + esc(a) + '">'; }).join('') + '</datalist></div>' +
        '<div class="field"><span class="lb">Wie oft?</span>' + seg('unit', [['tag', 'Täglich'], ['woche', 'Wöchentlich'], ['monat', 'Monatlich'], ['einmal', 'Einmalig']], t.freq_unit) + '</div>' +
        '<div class="field" id="fNWrap"><label for="fN">Abstand</label><div class="inline">alle <input class="inp" id="fN" type="number" min="1" max="365" value="' + t.freq_n + '" style="width:90px"> <span id="fNUnit"></span></div></div>' +
        '<div class="field" id="fDaysWrap"><span class="lb">An festen Tagen (optional)</span><div class="days" data-days>' + DAYS.map(function (d, i) {
          return '<button type="button" data-i="' + i + '" class="' + (t.weekdays & (1 << i) ? 'on' : '') + '">' + d + '</button>'; }).join('') + '</div></div>' +
        '<p class="hint" id="fDaysHint">Ohne feste Tage zählt der Abstand ab dem Erledigen.</p>' +
        '<div class="field"><span class="lb">Intensität</span>' + seg('effort', [[1, 'Wenig<small>5 Minuten</small>'], [2, 'Mittel<small>bis 30 Minuten</small>'], [3, 'Hoch<small>länger</small>']], t.effort) + '</div>' +
        '<p class="hint">Bleibt die Aufgabe liegen, steigt die Intensität von selbst (höchstens bis „Hoch“).</p>' +
        '<div class="field"><span class="lb">Wer macht es?</span>' + seg('mode', [['rotation', '🔁 Abwechselnd'], ['fest', '👤 Immer gleich'], ['frei', '🙋 Wer Zeit hat']], t.mode) + '</div>' +
        '<div class="field" id="fGroupWrap"><span class="lb">Unter wem?</span><div class="people" data-group><button type="button" data-id="" class="' + (!t.group_id ? 'on' : '') + '">🏠 Alle im Haushalt</button>' +
          S.groups.map(function (g) { return '<button type="button" data-id="' + g.id + '" class="' + (t.group_id === g.id ? 'on' : '') + '">' + esc(g.emoji + ' ' + g.name) + '</button>'; }).join('') + '</div></div>' +
        '<div class="field" id="fWhoWrap"><span class="lb" id="fWhoLb">Wer?</span><div class="people" data-who>' + S.members.map(function (m) {
          return '<button type="button" data-id="' + m.id + '" class="' + (t.assignee === m.id ? 'on' : '') + '">' + av(m) + esc(first(m.name)) + '</button>'; }).join('') + '</div></div>' +
        '<p class="hint" id="fRotHint"></p>' +
        '<div class="field"><label for="fD">' + (isNew ? 'Erstes Mal fällig' : 'Nächstes Mal fällig') + '</label><input class="inp" id="fD" type="date" value="' + esc(due) + '"></div>' +
        '<div class="field"><label for="fNote">Notiz</label><textarea class="inp" id="fNote" maxlength="200" placeholder="z. B. Spiegel nicht vergessen">' + esc(t.note) + '</textarea></div>',
      foot: (isNew ? '' : '<button class="btn danger left" type="button" data-del>Löschen</button>') + '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>' + (isNew ? 'Anlegen' : 'Speichern') + '</button>',
      init: function (b) {
        function sync() {
          var unit = segVal(b, 'unit'), mode = segVal(b, 'mode');
          $('fNWrap').hidden = unit === 'einmal';
          $('fNUnit').textContent = { tag: 'Tage', woche: 'Wochen', monat: 'Monate' }[unit] || '';
          $('fDaysWrap').hidden = $('fDaysHint').hidden = unit !== 'woche';
          $('fGroupWrap').hidden = mode === 'fest' || !S.groups.length;
          $('fWhoWrap').hidden = mode === 'frei';
          $('fWhoLb').textContent = mode === 'rotation' ? 'Wer fängt an?' : 'Wer?';
          var gid = (b.querySelector('[data-group] .on') || {}).dataset; gid = gid ? gid.id : '';
          var g = gid && group(gid), circle = S.members.filter(function (m) { return !g || g.members.indexOf(m.id) >= 0; });
          b.querySelectorAll('[data-who] button').forEach(function (x) { x.hidden = mode === 'rotation' && !circle.some(function (m) { return m.id === x.dataset.id; }); });
          $('fRotHint').textContent = mode === 'rotation' ? 'Reihenfolge: ' + circle.map(function (m) { return first(m.name); }).join(' → ') + ' → … Nach jedem Erledigen ist die nächste Person dran.'
            : mode === 'frei' ? 'Erscheint bei allen ' + (g ? 'in „' + g.name + '“' : 'im Haushalt') + '. Wer es erledigt, bekommt die Punkte.' : '';
          $('fRotHint').hidden = !$('fRotHint').textContent;
        }
        b.addEventListener('click', function (e) {
          var s = e.target.closest('[data-seg] button'); if (s) { s.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === s); }); sync(); }
          var em = e.target.closest('[data-emoji] button'); if (em) em.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === em); });
          var d = e.target.closest('[data-days] button'); if (d) d.classList.toggle('on');
          var p = e.target.closest('[data-group] button, [data-who] button'); if (p) { p.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === p); }); sync(); }
        });
        $('fT').addEventListener('input', function () { $('dlgTitle').textContent = this.value || 'Neue Aufgabe'; });
        var del = $('dlgFoot').querySelector('[data-del]');
        if (del) del.onclick = function () { confirmDlg('Aufgabe löschen?', '„' + t.title + '“ und ihr Verlauf werden entfernt.', 'Löschen', function () {
          return act(function () { return Api.rpc('hh_task_delete', { p_id: t.id }); }, 'Aufgabe gelöscht'); }); };
        sync();
      },
      submit: async function (b) {
        var title = $('fT').value.trim(); if (!title) throw userErr('Bitte einen Namen eingeben.');
        var unit = segVal(b, 'unit'), mode = segVal(b, 'mode'), wd = 0;
        b.querySelectorAll('[data-days] .on').forEach(function (x) { wd |= 1 << +x.dataset.i; });
        var who = b.querySelector('[data-who] .on:not([hidden])'), grp = b.querySelector('[data-group] .on');
        if (mode === 'fest' && !who) throw userErr('Bitte auswählen, wer die Aufgabe macht.');
        var n = Math.max(1, Math.min(365, parseInt($('fN').value, 10) || 1));
        var p = { title: title, emoji: (b.querySelector('[data-emoji] .on') || {}).textContent || '🧹', area: $('fA').value.trim(), note: $('fNote').value.trim(),
          effort: +segVal(b, 'effort'), freq_unit: unit, freq_n: unit === 'einmal' ? 1 : n, weekdays: unit === 'woche' ? wd : 0, mode: mode,
          group_id: mode === 'fest' ? null : (grp && grp.dataset.id) || null, assignee: mode === 'frei' ? null : who ? who.dataset.id : null, due: $('fD').value || S.today };
        if (!isNew) p.id = t.id;
        await Api.rpc('hh_task_save', { p_household: S.household, p: p });
        closeDlg(); await load(); toast(isNew ? 'Aufgabe angelegt' : 'Gespeichert');
      } });
  }

  function templates() {
    var have = S.tasks.map(function (t) { return t.title; });
    openDlg({ eyebrow: 'Schneller Start', title: 'Vorlagen', body: '<p class="hint" style="margin-top:0">Antippen, anpassen, anlegen. Rhythmus und Intensität sind Vorschläge.</p><div class="tpl">' +
      TEMPLATES.map(function (x, i) { return '<button type="button" data-i="' + i + '"' + (have.indexOf(x[0]) >= 0 ? ' disabled style="opacity:.45"' : '') + '><span style="font-size:1.3rem">' + x[1] + '</span><span>' + esc(x[0]) +
        '<small>' + esc(rhythm({ freq_unit: x[3], freq_n: x[4], weekdays: 0 })) + ' · ' + EFF[x[5]] + '</small></span></button>'; }).join('') + '</div>',
      foot: '<button class="btn ghost" type="button" data-own>Eigene Aufgabe</button>',
      init: function (b) {
        b.addEventListener('click', function (e) { var x = e.target.closest('[data-i]'); if (x) taskDialog(null, TEMPLATES[+x.dataset.i]); });
        $('dlgFoot').querySelector('[data-own]').onclick = function () { taskDialog(null); };
      } });
  }

  function details(t) {
    var last = t.last_done_at ? new Date(t.last_done_at) : null, lb = member(t.last_done_by);
    openDlg({ eyebrow: t.area || 'Aufgabe', title: t.emoji + ' ' + t.title,
      body: '<div class="rows">' +
        '<div class="row"><span class="av lg">📅</span><div class="grow"><b>' + esc(dueText(t.due_in).replace(/^heute$/, 'Heute fällig').replace(/^morgen$/, 'Morgen fällig')) + '</b><small>' + esc(rhythm(t)) + '</small></div></div>' +
        '<div class="row"><span class="av lg">⚡</span><div class="grow"><b>Intensität: ' + EFF[t.level] + '</b><small>' + (t.level > t.effort ? 'Gestiegen von „' + EFF[t.effort] + '“, weil liegen geblieben' : 'Grundstufe') +
          '</small></div>' + lvl(t).replace('lvl ', 'lvl show ') + '</div>' +
        '<div class="row"><span class="av lg">' + (t.mode === 'rotation' ? '🔁' : t.mode === 'frei' ? '🙋' : '👤') + '</span><div class="grow"><b>' + who(t) + '</b><small>' +
          { rotation: 'Abwechselnd', fest: 'Immer dieselbe Person', frei: 'Wer Zeit hat' }[t.mode] + '</small></div></div>' +
        (last ? '<div class="row"><span class="av lg">✅</span><div class="grow"><b>Zuletzt ' + last.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' }) + '</b><small>von ' + esc(lb ? lb.name : 'jemandem') + '</small></div></div>' : '') +
        (t.note ? '<div class="row"><span class="av lg">📝</span><div class="grow">' + esc(t.note) + '</div></div>' : '') + '</div>' +
        '<div class="sec-h" style="margin-top:18px"><h2>Erledigt von …</h2></div><div class="people" data-by>' + S.members.map(function (m) {
          return '<button type="button" data-id="' + m.id + '">' + av(m) + esc(first(m.name)) + (m.id === S.me ? ' (ich)' : '') + '</button>'; }).join('') + '</div>',
      foot: '<button class="btn ghost left" type="button" data-edit>Bearbeiten</button>' + (t.freq_unit !== 'einmal' || t.due_in <= 0 ? '<button class="btn ghost" type="button" data-snooze>Morgen</button>' : '') +
        '<button class="btn" type="button" data-me>Erledigt</button>',
      init: function (b) {
        b.querySelector('[data-by]').addEventListener('click', function (e) { var x = e.target.closest('[data-id]'); if (x) { closeDlg(); done(t, x.dataset.id); } });
        var f = $('dlgFoot');
        f.querySelector('[data-edit]').onclick = function () { taskDialog(t); };
        f.querySelector('[data-me]').onclick = function () { closeDlg(); done(t); };
        var s = f.querySelector('[data-snooze]');
        if (s) s.onclick = function () { closeDlg(); act(function () { return Api.rpc('hh_snooze', { p_task: t.id, p_days: 1 }); }, 'Auf morgen verschoben'); };
      } });
  }

  async function done(t, by) {
    var el = main.querySelector('.task[data-t="' + t.id + '"]');
    if (el) { var c = el.querySelector('.check'); if (c) c.classList.add('on'); el.classList.add('leaving'); }
    try {
      var lid = await Api.rpc('hh_done', { p_task: t.id, p_user: by || null });
      await load();
      var m = by && by !== S.me ? member(by) : null;
      toast((m ? first(m.name) + ': ' : '') + t.title + ' erledigt · +' + t.level + (t.level === 1 ? ' Punkt' : ' Punkte'), function () {
        act(function () { return Api.rpc('hh_undo', { p_log: lid }); }, 'Zurückgenommen');
      });
    } catch (e) { if (el) el.classList.remove('leaving'); toast(errText(e)); }
  }

  function confirmDlg(title, text, label, fn) {
    openDlg({ eyebrow: 'Bitte bestätigen', title: title, body: '<p style="margin:0">' + esc(text) + '</p>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn danger" type="button" data-submit>' + esc(label) + '</button>',
      submit: async function () { await fn(); closeDlg(); } });
  }

  // ---------------------------------------------------------------- Fenster: Haushalt, Gruppen, Einladen, Einstellungen
  function houseDialog(h) {
    var isNew = !h; h = h || { name: '', emoji: '🏠' };
    openDlg({ eyebrow: isNew ? 'Neuer Haushalt' : 'Haushalt', title: isNew ? 'Haushalt anlegen' : 'Haushalt bearbeiten',
      body: '<div class="field"><label for="hN">Name</label><input class="inp" id="hN" maxlength="40" value="' + esc(h.name) + '" placeholder="z. B. Zuhause oder WG Sonnenweg" autofocus></div>' +
        '<div class="field"><span class="lb">Symbol</span><div class="emojis" data-emoji>' + HOUSE_EMOJI.map(function (e) { return '<button type="button" class="' + (e === h.emoji ? 'on' : '') + '">' + e + '</button>'; }).join('') + '</div></div>' +
        (!isNew && h.role === 'owner' ? '<div class="field"><span class="lb">Haushaltssieger</span>' + seg('win', [['1', '🏆 Zeigen'], ['0', 'Nicht zeigen']], S.show_winner === false ? '0' : '1') +
          '<p class="hint">Wer in der Woche und im Monat die meisten Punkte hat, bekommt eine Krone. Ausschalten, wenn es bei euch eher Druck macht als Spaß.</p></div>' : ''),
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>' + (isNew ? 'Anlegen' : 'Speichern') + '</button>',
      init: function (b) { b.addEventListener('click', function (e) { var em = e.target.closest('[data-emoji] button'); if (em) em.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === em); });
        var sg = e.target.closest('[data-seg] button'); if (sg) sg.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === sg); }); }); },
      submit: async function (b) {
        var name = $('hN').value.trim(); if (!name) throw userErr('Bitte einen Namen eingeben.');
        var win = segVal(b, 'win');
        if (win !== null && (win === '1') !== (S.show_winner !== false)) await Api.rpc('hh_household_winner', { p_household: h.id, p_show: win === '1' });
        var id = await Api.rpc('hh_household_save', { p_id: isNew ? null : h.id, p_name: name, p_emoji: (b.querySelector('[data-emoji] .on') || {}).textContent || '🏠' });
        closeDlg(); if (isNew) view = 'heute'; await load(id); toast(isNew ? 'Haushalt angelegt. Lade jetzt die anderen ein.' : 'Gespeichert');
      } });
  }

  function groupDialog(g) {
    var isNew = !g; g = g || { name: '', emoji: '👥', members: [] };
    openDlg({ eyebrow: 'Gruppe', title: isNew ? 'Neue Gruppe' : g.name,
      body: '<div class="field"><label for="gN">Name</label><input class="inp" id="gN" maxlength="30" value="' + esc(g.name) + '" placeholder="z. B. Kinder" autofocus></div>' +
        '<div class="field"><span class="lb">Symbol</span><div class="emojis" data-emoji>' + GROUP_EMOJI.map(function (e) { return '<button type="button" class="' + (e === g.emoji ? 'on' : '') + '">' + e + '</button>'; }).join('') + '</div></div>' +
        '<div class="field"><span class="lb">Wer gehört dazu?</span><div class="people">' + S.members.map(function (m) {
          return '<label><input type="checkbox" value="' + m.id + '"' + (g.members.indexOf(m.id) >= 0 ? ' checked' : '') + '>' + av(m) + esc(first(m.name)) + '</label>'; }).join('') + '</div></div>',
      foot: (isNew ? '' : '<button class="btn danger left" type="button" data-del>Löschen</button>') + '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>Speichern</button>',
      init: function (b) {
        b.addEventListener('click', function (e) { var em = e.target.closest('[data-emoji] button'); if (em) em.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === em); }); });
        var del = $('dlgFoot').querySelector('[data-del]');
        if (del) del.onclick = function () { confirmDlg('Gruppe löschen?', 'Aufgaben der Gruppe bleiben und gelten dann für alle im Haushalt.', 'Löschen', function () {
          return act(function () { return Api.rpc('hh_group_delete', { p_id: g.id }); }, 'Gruppe gelöscht'); }); };
      },
      submit: async function (b) {
        var name = $('gN').value.trim(); if (!name) throw userErr('Bitte einen Namen eingeben.');
        var ids = Array.prototype.map.call(b.querySelectorAll('input:checked'), function (x) { return x.value; });
        await Api.rpc('hh_group_save', { p_household: S.household, p_id: isNew ? null : g.id, p_name: name, p_emoji: (b.querySelector('[data-emoji] .on') || {}).textContent || '👥', p_members: ids });
        closeDlg(); await load(); toast('Gruppe gespeichert');
      } });
  }

  async function invite() {
    var code;
    try { code = await Api.rpc('hh_invite', { p_household: S.household }); } catch (e) { toast(errText(e)); return; }
    var link = 'https://skeison.de/haushalt/?code=' + code, h = house();
    var text = 'Komm in unseren Haushalt „' + h.name + '“ auf Skeison: ' + link + ' (Code ' + code + ')';
    openDlg({ eyebrow: h.emoji + ' ' + h.name, title: 'Jemanden einladen',
      body: '<p style="margin-top:0">Schick den Link oder nenne den Code. Wer ihn öffnet, meldet sich mit seinem Skeison-Konto an und ist dabei.</p>' +
        '<span class="code" aria-label="Code">' + esc(code) + '</span><div class="field"><label for="iL">Link</label><input class="inp" id="iL" readonly value="' + esc(link) + '"></div>' +
        '<p class="hint">Der Code gilt 14 Tage und für bis zu 10 Personen.</p>',
      foot: '<button class="btn ghost" type="button" data-copy>Kopieren</button><button class="btn" type="button" data-share>Teilen</button>',
      init: function () {
        var f = $('dlgFoot');
        f.querySelector('[data-copy]').onclick = function () {
          if (NATIVE) native({ t: 'copy', text: text }); else if (navigator.clipboard) navigator.clipboard.writeText(text);
          toast('Einladung kopiert');
        };
        f.querySelector('[data-share]').onclick = function () {
          if (NATIVE) native({ t: 'share', text: text });
          else if (navigator.share) navigator.share({ title: 'Haushalt ' + h.name, text: text }).catch(function () {});
          else { $('iL').select(); toast('Link markiert, zum Kopieren'); }
        };
      } });
  }

  function joinDialog(pre) {
    openDlg({ eyebrow: 'Beitreten', title: 'Mit Code beitreten',
      body: '<div class="field"><label for="jC">Code</label><input class="inp" id="jC" maxlength="8" value="' + esc(pre || '') + '" placeholder="8 Zeichen" autocapitalize="characters" autocomplete="off" style="font-family:var(--mono);letter-spacing:.2em;text-transform:uppercase" autofocus></div>' +
        '<div id="jPrev"></div>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>Beitreten</button>',
      init: function () {
        var t;
        async function prev() {
          var c = $('jC').value.trim(); $('jPrev').innerHTML = '';
          if (c.length !== 8) return;
          try {
            var p = await Api.rpc('hh_invite_preview', { p_code: c });
            $('jPrev').innerHTML = p ? '<div class="row"><span class="av lg">' + esc(p.emoji) + '</span><div class="grow"><b>' + esc(p.name) + '</b><small>' + p.members + ' Personen · eingeladen von ' + esc(p.by || 'jemandem') +
              (p.member ? ' · du bist schon dabei' : '') + '</small></div></div>' : '<p class="err">Der Code stimmt nicht oder ist abgelaufen.</p>';
          } catch (e) { /* beim Beitreten zeigt sich der Fehler */ }
        }
        $('jC').addEventListener('input', function () { clearTimeout(t); t = setTimeout(prev, 250); });
        prev();
      },
      submit: async function () {
        var id = await Api.rpc('hh_join', { p_code: $('jC').value.trim() });
        try { sessionStorage.removeItem('hh-code'); } catch (e) {}
        closeDlg(); view = 'heute'; await load(id); toast('Willkommen im Haushalt!');
      } });
  }

  function housesDialog() {
    openDlg({ eyebrow: 'Wechseln', title: 'Meine Haushalte',
      body: '<div class="menu-list">' + S.households.map(function (h) {
        return '<button type="button" data-h="' + h.id + '" class="' + (h.id === S.household ? 'on' : '') + '"><span class="em">' + esc(h.emoji) + '</span><span>' + esc(h.name) +
          '<small>' + h.members + (h.members === 1 ? ' Person' : ' Personen') + (h.open ? ' · ' + h.open + ' offen für dich' : '') + '</small></span>' +
          (h.id === S.settings.fav ? '<span class="end">★ Start</span>' : '') + '</button>'; }).join('') + '</div>' +
        '<p class="hint" style="margin-top:12px">★ Start: dieser Haushalt öffnet sich zuerst und erscheint im Widget.</p>',
      foot: '<button class="btn ghost left" type="button" data-fav>★ Als Start</button><button class="btn ghost" type="button" data-join>Beitreten</button><button class="btn" type="button" data-new-house>Neu</button>',
      init: function (b) {
        b.addEventListener('click', function (e) { var x = e.target.closest('[data-h]'); if (x) { closeDlg(); load(x.dataset.h); } });
        var fav = $('dlgFoot').querySelector('[data-fav]');
        fav.hidden = S.settings.fav === S.household;
        fav.onclick = function () { closeDlg(); act(function () { return Api.rpc('hh_settings_save', { p_fav: S.household, p_remind_at: S.settings.remind_at, p_evening: S.settings.evening }); }, 'Startet ab jetzt mit ' + house().name); };
      } });
  }

  function settingsDialog() {
    openDlg({ eyebrow: 'Erinnerungen', title: 'Erinnerungen und App',
      body: '<div class="field"><label for="sT">Morgens erinnern um</label><input class="inp" id="sT" type="time" value="' + esc(S.settings.remind_at) + '" style="max-width:160px"></div>' +
        '<div class="field"><span class="lb">Abends</span>' + seg('eve', [['1', 'Um 19 Uhr an Offenes erinnern'], ['0', 'Nicht erinnern']], S.settings.evening ? '1' : '0') + '</div>' +
        '<div class="field"><span class="lb">Maschinen</span>' + seg('mn', [['1', 'Melden, wenn fertig'], ['0', 'Nicht melden']], S.settings.machine_notify === false ? '0' : '1') +
        '<p class="hint">Gilt für Maschinen, die du startest.</p></div>' +
        (NATIVE ? '<div class="menu-list" style="margin-bottom:18px"><button type="button" data-widget><span class="em">🧩</span><span>Widget auf den Startbildschirm</span></button></div>'
          : '<p class="hint">Erinnerungen und das Widget gibt es in der Android-App. Im Browser zeigt die Seite, was heute ansteht.</p>') +
        '<div class="sec-h"><h2>Verbundene Handys</h2><span>' + S.devices.length + '</span></div><div class="rows">' +
        (S.devices.length ? S.devices.map(function (d) {
          return '<div class="row"><span class="av lg">📱</span><div class="grow"><b>' + esc(d.name) + '</b><small>seit ' + new Date(d.created_at).toLocaleDateString('de-DE') +
            (d.last_seen ? ' · zuletzt ' + new Date(d.last_seen).toLocaleDateString('de-DE') : '') + '</small></div><button class="btn ghost small" type="button" data-dev="' + esc(d.id) + '">Trennen</button></div>';
        }).join('') : '<p class="hint" style="margin:0">Noch kein Handy. Die Android-App verbindet sich beim ersten Öffnen von selbst.</p>') + '</div>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>Speichern</button>',
      init: function (b) {
        b.addEventListener('click', function (e) {
          var s = e.target.closest('[data-seg] button'); if (s) s.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === s); });
          if (e.target.closest('[data-widget]')) native({ t: 'widget' });
          var d = e.target.closest('[data-dev]');
          if (d) act(function () { return Api.rpc('hh_device_delete', { p_id: d.dataset.dev }); }, 'Handy getrennt').then(function () { settingsDialog(); });
        });
      },
      submit: async function (b) {
        await Api.rpc('hh_settings_save', { p_fav: S.settings.fav || S.household, p_remind_at: $('sT').value || '08:00', p_evening: segVal(b, 'eve') === '1' });
        await Api.rpc('hh_settings_machine', { p_notify: segVal(b, 'mn') !== '0' });
        closeDlg(); await load(); toast('Gespeichert');
      } });
  }

  function memberDialog(m) {
    openDlg({ eyebrow: 'Mitglied', title: m.name,
      body: '<div class="row">' + av(m, 'lg') + '<div class="grow"><b>' + esc(m.name) + '</b><small>' + (m.role === 'owner' ? 'Verwaltet den Haushalt' : 'Mitglied') + ' · ' + m.points + ' Punkte diese Woche</small></div></div>',
      foot: '<button class="btn danger left" type="button" data-rm>Entfernen</button><button class="btn ghost" type="button" data-role>' + (m.role === 'owner' ? 'Verwalten entziehen' : 'Darf verwalten') + '</button>',
      init: function () {
        var f = $('dlgFoot');
        f.querySelector('[data-role]').onclick = function () { closeDlg(); act(function () { return Api.rpc('hh_member_set', { p_household: S.household, p_user: m.id, p_role: m.role === 'owner' ? 'member' : 'owner' }); }, 'Gespeichert'); };
        f.querySelector('[data-rm]').onclick = function () { confirmDlg(m.name + ' entfernen?', 'Feste Aufgaben werden frei, Rotationen gehen an die nächste Person.', 'Entfernen', function () {
          return act(function () { return Api.rpc('hh_member_set', { p_household: S.household, p_user: m.id, p_role: null }); }, m.name + ' entfernt'); }); };
      } });
  }

  function meDialog() {
    var p = S.profile || {};
    openDlg({ eyebrow: 'Skeison-Konto', title: p.name || 'Konto',
      body: '<div class="row"><span class="av lg" style="--c:' + esc(p.color || '#ffcb05') + '">' + esc(p.avatar || '🙂') + '</span><div class="grow"><b>' + esc(p.name || '') + '</b><small>' + esc(Api.user ? Api.user.email : '') + '</small></div></div>' +
        '<div class="menu-list" style="margin-top:14px"><button type="button" data-settings><span class="em">⏰</span><span>Erinnerungen und App</span></button>' +
        '<button type="button" data-houses><span class="em">🏘️</span><span>Meine Haushalte</span></button></div>' +
        '<p class="hint web-only" style="margin-top:14px">Name und Bild änderst du in der <a href="../wunschliste/">Wunschliste</a>.</p>',
      foot: '<button class="btn ghost" type="button" data-logout>Abmelden</button>',
      init: function () { $('dlgFoot').querySelector('[data-logout]').onclick = function () { closeDlg(); native({ t: 'logout' }); Api.signOut(); }; } });
  }

  // ---------------------------------------------------------------- Klicks
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button, .t-main, .row.click'); if (!b || !S) return;
    var t = function (id) { return S.tasks.filter(function (x) { return x.id === id; })[0]; };
    var d = b.dataset;
    if (d.v) { view = d.v; filter = view === 'aufgaben' ? filter : 'alle'; render(); window.scrollTo(0, 0); return; }
    if (b.id === 'hhSwitch' || 'houses' in d) return housesDialog();
    if (b.id === 'meBtn') return meDialog();
    if (dlg.contains(b) && !('settings' in d) && !('houses' in d) && !('join' in d) && !('newHouse' in d)) return;   // Fenster regelt seine Knoepfe selbst
    if (d.done) return done(t(d.done));
    if (d.undo) return act(function () { return Api.rpc('hh_undo', { p_log: +d.undo }); }, 'Wieder offen');
    if (d.open) return details(t(d.open));
    if ('fold' in d && !('group' in d)) { showDone = !showDone; return render(); }
    if (d.f) { filter = d.f; return render(); }
    if ('new' in d) return taskDialog(null);
    if ('tpl' in d) return templates();
    if ('invite' in d) return invite();
    if ('editHouse' in d) return houseDialog(house());
    if ('newHouse' in d) return houseDialog(null);
    if ('join' in d) return joinDialog();
    if ('group' in d) return groupDialog(d.group ? group(d.group) : null);
    if ('settings' in d) return settingsDialog();
    if (d.member) return memberDialog(member(d.member));
    var mach = function (id) { return S.machines.filter(function (x) { return x.id === id; })[0]; };
    if ("mnew" in d) return machineDialog(null);
    if (d.medit) return machineDialog(mach(d.medit));
    if (d.mstart) return machineStart(mach(d.mstart));
    if (d.mrun) return runDialog(mach(d.mrun));
    if ('leave' in d) return confirmDlg('Haushalt verlassen?', 'Deine festen Aufgaben werden frei, Rotationen gehen ohne dich weiter.' + (S.members.length === 1 ? ' Du bist die letzte Person: der Haushalt wird gelöscht.' : ''),
      'Verlassen', function () { return Api.rpc('hh_household_leave', { p_id: S.household }).then(function () { S.household = null; return load(null); }); });
  });

  // ---------------------------------------------------------------- Start
  async function boot() {
    var code = new URLSearchParams(location.search).get('code');
    if (code) { try { sessionStorage.setItem('hh-code', code); } catch (e) {} history.replaceState(null, '', location.pathname); }
    try { code = sessionStorage.getItem('hh-code') || code; } catch (e) {}
    if (!Api.user) { S = null; return renderGate(); }
    main.innerHTML = '<p class="loading">Lädt …</p>';
    var last = null; try { last = localStorage.getItem('hh-last'); } catch (e) {}
    try { await load(last); }
    catch (e) { main.innerHTML = '<div class="empty" style="margin-top:40px"><span class="em">📡</span><b>Laden hat nicht geklappt</b>' + errText(e) + '<p><button class="btn" type="button" onclick="location.reload()">Neu laden</button></p></div>'; return; }
    if (code) joinDialog(code);
  }
  Api.onAuthChange(function () { if (!Api.user) { try { Object.keys(localStorage).forEach(function (k) { if (/^hh-/.test(k)) localStorage.removeItem(k); }); } catch (e) {} } boot(); });
  // App: nach Rueckkehr in den Vordergrund neu laden (vom Widget abgehakt)
  document.addEventListener('visibilitychange', function () { if (!document.hidden && S && Api.user && !dlgOpen) load().catch(function () {}); });
  window.HaushaltPage = { reload: function () { if (S && !dlgOpen) load().catch(function () {}); } };
  boot();
})();
