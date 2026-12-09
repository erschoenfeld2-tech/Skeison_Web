// Personen (frueher "Meine Leute"): gemeinsamer Baustein fuer Freunde und Bekannte (Wunschliste, Gaming und spaeter weitere Seiten).
// Braucht window.Api (wunschliste/api.js) und die Datenbank-Funktionen aus supabase/freunde_bekannte_v2.sql.
// Stufen: Freund (beide wollen es) oder Bekannt. Freund werden geht nur mit Zustimmung beider, zurueckstufen darf jeder allein.
//
//   MeineLeute.open({ tab, href, onChange, look })   Fenster mit Reitern Freunde / Bekannte / Anfragen
//                                              look 'ged': Aufbau wie "Bearbeiten" im Gaming-Profil (Klassen aus gaming/editor.css)
//   MeineLeute.navButton(el, opts)             Knopf "Personen" mit Zaehler offener Anfragen in eine Navigation haengen
//   MeineLeute.load(force)                     alle Verbindungen (wl_my_people), kurz zwischengespeichert
//   MeineLeute.state(p) / badge(p) / actions(p) / run(act, p)   fuer eigene Ansichten (Profilseiten, Auswahllisten)
//   MeineLeute.request(id, level)              Anfrage an jemanden, dessen Profil man sehen darf (Gaming)
//
// href(p) liefert den Link zum Profil einer Person (Seite entscheidet), onChange() nach jeder Aenderung.
(function () {
  'use strict';
  var cache = null, cacheAt = 0, dlg = null, cur = {}, buttons = [];

  // Stile mitbringen, falls die Seite sie nicht selbst einbindet (gleicher Ordner und gleiche Versionsnummer wie dieses Skript)
  (function () {
    var me = document.currentScript;
    if (!me || document.querySelector('link[href*="meine-leute.css"]')) return;
    var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = me.src.replace(/meine-leute\.js/, 'meine-leute.css');
    document.head.appendChild(l);
  })();

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function load(force) {
    if (!window.Api || !Api.user) return Promise.resolve([]);
    if (!force && cache && Date.now() - cacheAt < 15000) return Promise.resolve(cache);
    return Api.rpc('wl_my_people').then(function (rows) { cache = rows || []; cacheAt = Date.now(); paintButtons(); return cache; });
  }

  // friend | known | known-out (ich habe Freundschaft angefragt) | known-in (wurde angefragt) | in | out (offene Anfrage)
  // Personen aus anderen Quellen tragen die Verbindung in p.link (Wunschliste loadFriends, Gaming gp_view)
  function norm(p) { return p && p.link ? Object.assign({}, p, p.link) : p; }
  function state(p) {
    p = norm(p);
    if (!p || !p.status || p.status === 'none') return 'none';
    if (p.status === 'pending') return p.out ? 'out' : 'in';
    if (p.level === 'friend') return 'friend';
    return p.upgrade === 'sent' ? 'known-out' : p.upgrade === 'received' ? 'known-in' : 'known';
  }
  // Verbindung aus gp_view.link oder wl_my_people in dieselbe Form bringen
  function fromLink(link) { return link ? { status: link.status, level: link.level, out: link.out, upgrade: link.upgrade } : { status: 'none' }; }

  var LABEL = { friend: 'Freund', known: 'Bekannt', 'known-out': 'Bekannt · Freundschaft angefragt', 'known-in': 'Bekannt · möchte befreundet sein',
    in: 'Anfrage an dich', out: 'Anfrage gesendet', none: '' };
  function badge(p) {
    p = norm(p);
    var s = state(p); if (s === 'none') return '';
    var cls = s === 'friend' ? 'f' : s === 'in' || s === 'known-in' ? 'n' : 'k';
    var t = LABEL[s];
    if (s === 'in' || s === 'out') t += p.level === 'known' ? ' (Bekannte)' : ' (Freundschaft)';
    return '<span class="ml-badge ml-' + cls + '">' + esc(t) + '</span>';
  }

  // [aktion, Beschriftung, Art] je Zustand; Art: main | ghost | danger
  function actions(p) {
    p = norm(p);
    switch (state(p)) {
      case 'friend': return [['downgrade', 'Auf Bekannte zurückstufen', 'ghost'], ['remove', 'Verbindung beenden', 'danger']];
      case 'known': return [['upgrade', 'Freundschaft anfragen', 'main'], ['remove', 'Verbindung beenden', 'danger']];
      case 'known-out': return [['withdraw-up', 'Anfrage zurückziehen', 'ghost'], ['remove', 'Verbindung beenden', 'danger']];
      case 'known-in': return [['accept-up', 'Freundschaft annehmen', 'main'], ['decline-up', 'Ablehnen', 'ghost']];
      case 'in': return [['accept', p.level === 'known' ? 'Als Bekannte annehmen' : 'Annehmen', 'main'], ['decline', 'Ablehnen', 'ghost']];
      case 'out': return [['withdraw', 'Zurückziehen', 'ghost']];
      default: return [];
    }
  }
  var CONFIRM = { remove: 'Wirklich beenden?', downgrade: 'Wirklich zurückstufen?' };

  // Aktion ausfuehren; liefert den Text fuer eine Meldung
  function run(act, p) {
    p = norm(p);
    var id = p.id, call;
    if (act === 'upgrade') call = Api.rpc('wl_request_upgrade', { p_other: id }).then(function (r) { return r === 'friends' ? 'Ihr seid jetzt Freunde 🎉' : 'Freundschaft angefragt'; });
    else if (act === 'accept-up') call = Api.rpc('wl_answer_upgrade', { p_other: id, p_accept: true }).then(function () { return 'Ihr seid jetzt Freunde 🎉'; });
    else if (act === 'decline-up') call = Api.rpc('wl_answer_upgrade', { p_other: id, p_accept: false }).then(function () { return 'Abgelehnt, ihr bleibt Bekannte'; });
    else if (act === 'downgrade') call = Api.rpc('wl_downgrade', { p_other: id }).then(function () { return p.name + ' ist jetzt Bekannt'; });
    else if (act === 'withdraw-up') call = Api.rpc('wl_downgrade', { p_other: id }).then(function () { return 'Anfrage zurückgezogen'; });
    else if (act === 'accept') call = Api.rpc('wl_accept_friend', { p_other: id }).then(function () { return p.level === 'known' ? 'Ihr seid jetzt Bekannte' : 'Ihr seid jetzt Freunde 🎉'; });
    else if (act === 'decline' || act === 'withdraw') call = Api.rpc('wl_remove_friend', { p_other: id }).then(function () { return act === 'decline' ? 'Anfrage abgelehnt' : 'Anfrage zurückgezogen'; });
    else if (act === 'remove') call = Api.rpc('wl_remove_friend', { p_other: id }).then(function () { return 'Verbindung beendet'; });
    else return Promise.reject(new Error('unbekannt'));
    return call.then(function (msg) { cache = null; return msg; });
  }

  // Anfrage an jemanden, dessen Profil ich sehen darf (z. B. oeffentliches Gaming-Profil); level friend | known
  function request(id, level) {
    return Api.rpc('wl_request', { p_user: id, p_level: level || 'friend' }).then(function (r) {
      cache = null;
      return { friends: 'Ihr seid jetzt Freunde 🎉', known: 'Ihr seid jetzt Bekannte', sent: 'Anfrage gesendet',
        upgrade_requested: 'Ihr seid Bekannte, Freundschaft angefragt', already_requested: 'Schon angefragt' }[r] || 'Erledigt';
    });
  }

  // ---------------------------------------------------------------- Darstellung
  function avatar(p) {
    var c = /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : '#ffcb05';
    if (p.avatar_url && /^https:\/\//.test(p.avatar_url)) return '<span class="ml-av" style="--c:' + c + '"><img src="' + esc(p.avatar_url) + '" alt="" loading="lazy"></span>';
    return '<span class="ml-av" style="--c:' + c + '" aria-hidden="true">' + esc(p.avatar || '🙂') + '</span>';
  }
  // skip: Aktionen, die die Seite selbst anbietet (z. B. ['remove'] mit eigener Rueckfrage)
  // ged: Knoepfe wie im Bearbeiten-Fenster (btn, btn ghost, link-btn danger-text)
  var GED_BTN = { main: 'btn small', ghost: 'btn small ghost', danger: 'link-btn danger-text' };
  function btns(p, skip, ged) {
    return actions(p).filter(function (a) { return !skip || skip.indexOf(a[0]) < 0; }).map(function (a) {
      return '<button type="button" class="' + (ged ? GED_BTN[a[2]] : 'ml-btn ml-' + a[2]) + '" data-ml-act="' + a[0] + '" data-ml-id="' + esc(p.id) + '"' +
        (CONFIRM[a[0]] ? ' data-ml-confirm="' + esc(CONFIRM[a[0]]) + '"' : '') + '>' + esc(a[1]) + '</button>';
    }).join('');
  }
  function row(p) {
    var href = cur.href ? cur.href(p) : '';
    var name = href ? '<a href="' + esc(href) + '">' + esc(p.name) + '</a>' : '<b>' + esc(p.name) + '</b>';
    return '<li class="ml-row" data-ml-row="' + esc(p.id) + '">' + avatar(p) + '<span class="ml-who">' + name + badge(p) + '</span><span class="ml-acts">' + btns(p, null, cur.look === 'ged') + '</span></li>';
  }
  function groups(list) {
    var g = { freunde: [], bekannte: [], anfragen: [] };
    list.forEach(function (p) {
      var s = state(p);
      if (s === 'friend') g.freunde.push(p);
      else if (s === 'known' || s === 'known-out') g.bekannte.push(p);
      else g.anfragen.push(p);   // in, out, known-in
    });
    g.anfragen.sort(function (a, b) { return (state(a) === 'out') - (state(b) === 'out'); });
    return g;
  }
  function incoming(list) { return list.filter(function (p) { var s = state(p); return s === 'in' || s === 'known-in'; }).length; }

  var EMPTY = {
    freunde: 'Noch keine Freunde. Freund wird man, wenn beide es wollen: per Code, Einladungslink oder mit „Freundschaft anfragen“ bei Bekannten.',
    bekannte: 'Keine Bekannten. Bekannte entstehen über geteilte Links (Liste oder Gaming-Profil) oder wenn ihr einen Freund zurückstuft.',
    anfragen: 'Keine offenen Anfragen.'
  };
  var HELP = {
    freunde: 'Freunde sehen alles, was ihr für „Freunde“ freigebt. Zurückstufen gilt für beide und geht ohne Rückfrage.',
    bekannte: 'Bekannte sehen nur, was ihr ihnen gezielt freigebt (z. B. per Link) und was ihr für „Bekannte“ freigebt. Größen und Persönliches sehen standardmäßig nur Freunde.',
    anfragen: 'Freundschaft und Bekanntschaft brauchen immer die Zustimmung beider.'
  };

  function paint(list) {
    var g = groups(list), tab = cur.tab || 'freunde', q = (cur.q || '').toLowerCase();
    var tabs = [['freunde', 'Freunde'], ['bekannte', 'Bekannte'], ['anfragen', 'Anfragen']];
    var shown = g[tab].filter(function (p) { return !q || String(p.name).toLowerCase().indexOf(q) >= 0; });
    var n = incoming(list);
    if (cur.look === 'ged') return paintGed(g, tab, shown, n, q);
    dlg.innerHTML = '<div class="ml-head"><div><p class="ml-eyebrow">Skeison</p><h2 id="mlTitle">Personen</h2></div>' +
      '<button type="button" class="ml-x" data-ml-close aria-label="Schließen">✕</button></div>' +
      '<div class="ml-tabs" role="tablist">' + tabs.map(function (t) {
        var c = g[t[0]].length, extra = t[0] === 'anfragen' && n ? '<b class="ml-dot">' + n + '</b>' : '<small>' + c + '</small>';
        return '<button type="button" role="tab" aria-selected="' + (t[0] === tab) + '" data-ml-tab="' + t[0] + '">' + t[1] + ' ' + extra + '</button>';
      }).join('') + '</div>' +
      '<div class="ml-body"><p class="ml-help">' + HELP[tab] + '</p>' +
      (tab !== 'anfragen' && g[tab].length > 6 ? '<input type="search" class="ml-q" placeholder="Name suchen" aria-label="Name suchen" value="' + esc(cur.q || '') + '">' : '') +
      (shown.length ? '<ul class="ml-list">' + shown.map(row).join('') + '</ul>' : '<p class="ml-empty">' + (q ? 'Niemand mit diesem Namen.' : EMPTY[tab]) + '</p>') +
      '<form class="ml-add" novalidate><label>Freund per Code hinzufügen<span><input name="handle" placeholder="Name#CODE" autocomplete="off" maxlength="40"><button type="submit" class="ml-btn ml-main">Anfrage senden</button></span></label><p class="ml-msg" role="status"></p></form>' +
      '</div>';
    var qi = dlg.querySelector('.ml-q');
    if (qi && cur.focusQ) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
  }

  // Gleicher Aufbau wie das Bearbeiten-Fenster im Gaming-Profil: Kopf mit "Schliessen", links die Reiter als Bereiche,
  // rechts Kopf des Bereichs und Karten. Daten-Attribute und Formular wie oben, damit alle Aktionen gleich bleiben.
  var GED_TABS = [['freunde', 'Freunde', '🤝', 'Deine Freunde'], ['bekannte', 'Bekannte', '👋', 'Deine Bekannten'], ['anfragen', 'Anfragen', '📨', 'Offene Anfragen']];
  function paintGed(g, tab, shown, n, q) {
    var t = GED_TABS.filter(function (x) { return x[0] === tab; })[0] || GED_TABS[0], num = GED_TABS.indexOf(t) + 1;
    dlg.innerHTML = '<header class="ged-top"><button type="button" class="ged-back" data-ml-close aria-label="Schließen">✕ <span>Schließen</span></button>' +
      '<div class="ged-title"><p class="ged-eyebrow">Gaming-Profil</p><h2 id="mlTitle">Personen</h2></div></header>' +
      '<div class="ged-main"><nav class="ged-nav" role="tablist" aria-label="Bereiche"><p class="ged-group" aria-hidden="true">Personen</p>' + GED_TABS.map(function (x, i) {
        var on = x[0] === tab, neu = x[0] === 'anfragen' && n;
        return '<button type="button" role="tab" aria-selected="' + on + '" data-ml-tab="' + x[0] + '"' + (on ? ' class="on"' : '') + '><span class="ti" aria-hidden="true">0' + (i + 1) + '</span>' +
          '<span class="tl">' + x[1] + '</span><i class="tc' + (neu ? ' ml-new' : '') + '">' + (neu ? n : g[x[0]].length) + '</i></button>'; }).join('') + '</nav>' +
      '<div class="ged-body"><header class="ed-head"><span class="ed-ic" aria-hidden="true">' + t[2] + '</span><div><p class="ed-step">0' + num + ' / Personen</p>' +
      '<h3>' + t[1] + '</h3><p class="muted">' + HELP[tab] + '</p></div></header><div class="ed-content">' +
      '<section class="ecard"><h3>' + t[3] + '</h3>' +
      (tab !== 'anfragen' && g[tab].length > 6 ? '<input type="search" class="ml-q" placeholder="Name suchen" aria-label="Name suchen" value="' + esc(cur.q || '') + '">' : '') +
      (shown.length ? '<ul class="ml-list">' + shown.map(row).join('') + '</ul>' : '<p class="ml-empty">' + (q ? 'Niemand mit diesem Namen.' : EMPTY[tab]) + '</p>') + '</section>' +
      '<form class="ecard" novalidate><h3>Freund per Code hinzufügen</h3><label>Name und Code<span class="ml-addrow"><input name="handle" placeholder="Name#CODE" autocomplete="off" maxlength="40">' +
      '<button type="submit" class="btn">Anfrage senden</button></span></label><p class="ml-msg" role="status"></p></form>' +
      '</div></div></div>';
    var qi = dlg.querySelector('.ml-q');
    if (qi && cur.focusQ) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
  }

  function toast(t) { if (window.FX && FX.toast) FX.toast(t); else if (cur.toast) cur.toast(t); }

  function refresh() { return load(true).then(function (l) { if (dlg && dlg.open) paint(l); return l; }); }

  function ensureDlg() {
    if (dlg) return;
    dlg = document.createElement('dialog'); dlg.className = 'ml-dlg'; dlg.setAttribute('aria-labelledby', 'mlTitle');
    document.body.appendChild(dlg);
    // Hintergrund schliesst nur, wenn Druecken UND Loslassen dort waren (sonst schliesst Text markieren und ausserhalb loslassen)
    var downOn = false;
    dlg.addEventListener('pointerdown', function (e) { downOn = e.target === dlg; });
    dlg.addEventListener('click', async function (e) {
      var bg = downOn && e.target === dlg; downOn = false;
      if (e.target === dlg && !bg) return;
      if (bg || e.target.closest('[data-ml-close]')) return dlg.close();
      var t = e.target.closest('[data-ml-tab]'); if (t) { cur.tab = t.getAttribute('data-ml-tab'); cur.q = ''; paint(cache || []); return; }
      var b = e.target.closest('[data-ml-act]'); if (!b) return;
      var ok = await act(b);
      if (ok) { await refresh(); if (cur.onChange) cur.onChange(); }
    });
    dlg.addEventListener('input', function (e) { if (e.target.classList.contains('ml-q')) { cur.q = e.target.value; cur.focusQ = true; paint(cache || []); cur.focusQ = false; } });
    dlg.addEventListener('submit', async function (e) {
      e.preventDefault();
      var f = e.target, m = f.querySelector('.ml-msg'), h = f.handle.value.trim();
      if (!/^.{2,24}#[A-Za-z0-9]{5}$/.test(h)) { m.textContent = 'Bitte im Format Name#CODE eingeben, z. B. Anna#4F7KD.'; m.className = 'ml-msg bad'; return; }
      try {
        var r = await Api.rpc('wl_add_friend', { p_handle: h });
        var txt = { requested: 'Anfrage gesendet. Sobald sie bestätigt ist, seid ihr Freunde.', accepted: 'Ihr seid jetzt Freunde 🎉',
          upgrade_requested: 'Ihr seid Bekannte, Freundschaft angefragt.', not_found: 'Niemanden mit diesem Namen und Code gefunden.',
          self: 'Das bist du selbst 😉', already_friends: 'Ihr seid schon Freunde.', already_requested: 'Schon angefragt.', invalid: 'Bitte im Format Name#CODE eingeben.' }[r] || 'Erledigt.';
        var good = r !== 'not_found' && r !== 'self' && r !== 'invalid';
        cache = null; await refresh();
        var m2 = dlg.querySelector('.ml-msg'); m2.textContent = txt; m2.className = 'ml-msg ' + (good ? 'ok' : 'bad');
        if (good && cur.onChange) cur.onChange();
      } catch (err) { m.textContent = errText(err); m.className = 'ml-msg bad'; }
    });
  }

  function errText(e) {
    var c = e && (e.code || e.message || '');
    if (/no_access/.test(c)) return 'Das ist gerade nicht möglich.';
    if (/too_many/.test(c)) return 'Zu viele offene Anfragen. Warte, bis einige beantwortet sind.';
    return 'Das hat nicht geklappt. Bitte später noch einmal.';
  }

  // Ein Knopf mit data-ml-act: Rueckfrage bei gefaehrlichen Aktionen (zweiter Klick), dann ausfuehren
  async function act(b, people) {
    var p = (people || cache || []).filter(function (x) { return x.id === b.getAttribute('data-ml-id'); })[0];
    if (!p) return false;
    var ask = b.getAttribute('data-ml-confirm');
    if (ask && !b.classList.contains('armed')) {
      b.classList.add('armed'); b.dataset.label = b.textContent; b.textContent = ask;
      setTimeout(function () { if (b.isConnected && b.classList.contains('armed')) { b.classList.remove('armed'); b.textContent = b.dataset.label; } }, 4000);
      return false;
    }
    b.disabled = true;
    try { toast(await run(b.getAttribute('data-ml-act'), p)); return true; }
    catch (err) { toast(errText(err)); b.disabled = false; return false; }
  }

  function open(opts) {
    if (!window.Api || !Api.user) return;
    cur = Object.assign({ tab: 'freunde' }, opts || {});
    ensureDlg();
    dlg.className = cur.look === 'ged' ? 'gdlg ged ml-ged' : 'ml-dlg';
    dlg.innerHTML = '<p class="ml-empty">Lädt …</p>';
    if (!dlg.open) dlg.showModal();
    load(true).then(function (l) {
      if (!opts || !opts.tab) cur.tab = incoming(l) ? 'anfragen' : 'freunde';
      paint(l);
    }).catch(function () { dlg.innerHTML = '<div class="ml-head"><h2 id="mlTitle">Personen</h2><button type="button" class="ml-x" data-ml-close aria-label="Schließen">✕</button></div><p class="ml-empty">Konnte gerade nicht geladen werden.</p>'; });
  }

  function paintButtons() {
    var n = cache ? incoming(cache) : 0;
    buttons.forEach(function (b) { var d = b.querySelector('.ml-dot'); d.textContent = n; d.hidden = !n; });
  }
  function navButton(where, opts) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'ml-nav';
    b.innerHTML = '<span aria-hidden="true">👥</span> Personen <b class="ml-dot" hidden></b>';
    b.addEventListener('click', function () { open(opts); });
    where.appendChild(b); buttons.push(b);
    load().catch(function () {});
    return b;
  }

  window.MeineLeute = { open: open, load: load, refresh: refresh, state: state, fromLink: fromLink, badge: badge, actions: actions, run: run, act: act,
    request: request, navButton: navButton, buttons: btns, avatar: avatar, esc: esc, invalidate: function () { cache = null; } };
})();
