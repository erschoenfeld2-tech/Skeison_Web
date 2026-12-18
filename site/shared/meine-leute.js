// Personen (frueher "Meine Leute"): gemeinsamer Baustein fuer Freunde und Bekannte (Wunschliste, Gaming und spaeter weitere Seiten).
// Braucht window.Api (wunschliste/api.js) und die Datenbank-Funktionen aus supabase/freunde_bekannte_v2.sql.
// Stufen: Freund (beide wollen es) oder Bekannt. Freund werden geht nur mit Zustimmung beider, zurueckstufen darf jeder allein.
//
//   MeineLeute.open({ tab, href, onChange, look })   Fenster mit Reitern Alle / Favoriten / Bekannte / Anfragen
//                                              look 'ged': Aufbau wie "Bearbeiten" im Gaming-Profil (Klassen aus gaming/editor.css)
//   MeineLeute.navButton(el, opts)             Knopf "Personen" mit Zaehler offener Anfragen in eine Navigation haengen
//   MeineLeute.load(force)                     alle Verbindungen (wl_my_people), kurz zwischengespeichert; p.fav = mein Stern
//   MeineLeute.favFirst(list)                  Favoriten nach vorn (fuer Auswahllisten), Reihenfolge sonst wie gehabt
//   MeineLeute.state(p) / badge(p) / actions(p) / run(act, p)   fuer eigene Ansichten (Profilseiten, Auswahllisten)
//   MeineLeute.request(id, level)              Anfrage an jemanden, dessen Profil man sehen darf (Gaming)
//
// href(p) liefert den Link zum Profil einer Person (Seite entscheidet), onChange() nach jeder Aenderung.
(function () {
  'use strict';
  var cache = null, cacheAt = 0, dlg = null, cur = {}, buttons = [];
  // Favoriten (supabase/favoriten.sql): solange die Datenbank sie nicht kennt, gibt es nirgends Sterne
  var favOk = false;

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
    return Promise.all([Api.rpc('wl_my_people'), Api.rpc('wl_my_favs').catch(function () { return null; })]).then(function (r) {
      var favs = r[1];
      favOk = Array.isArray(favs);
      cache = r[0] || []; cacheAt = Date.now();
      cache.forEach(function (p) { p.fav = favOk && favs.indexOf(p.id) >= 0; });
      paintButtons(); return cache;
    });
  }
  function favFirst(list) { return (list || []).slice().sort(function (a, b) { return (b.fav ? 1 : 0) - (a.fav ? 1 : 0); }); }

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
  // ---------------------------------------------------------------- Fenster
  // Zeile unter dem Namen: was gerade offen ist
  var SUB = { 'known-in': 'Möchte befreundet sein', 'known-out': 'Freundschaft angefragt', out: 'Anfrage gesendet' };
  function subline(p) {
    var s = state(p);
    if (s === 'in') return p.level === 'known' ? 'Möchte mit dir bekannt sein' : 'Möchte befreundet sein';
    if (s === 'out') return SUB.out + (p.level === 'known' ? ' (Bekannte)' : ' (Freundschaft)');
    return SUB[s] || '';
  }
  function connected(p) { return p.status === 'accepted'; }
  function byName(a, b) { return String(a.name).localeCompare(String(b.name), 'de'); }
  function nameLink(p, inner, cls) {
    var href = cur.href ? cur.href(p) : '';
    return href ? '<a class="' + cls + '" href="' + esc(href) + '">' + inner + '</a>' : '<span class="' + cls + '">' + inner + '</span>';
  }
  function starBtn(p) {
    return '<button type="button" class="ml-star' + (p.fav ? ' on' : '') + '" data-ml-fav="' + esc(p.id) + '" aria-pressed="' + !!p.fav + '" aria-label="' +
      esc(p.name + (p.fav ? ' aus den Favoriten nehmen' : ' als Favorit merken')) + '" title="' + (p.fav ? 'Favorit' : 'Als Favorit merken') + ' (nur für dich sichtbar)">' + (p.fav ? '★' : '☆') + '</button>';
  }
  // Menue je Zeile: alles ausser dem Annehmen (das ist der einzige grosse Knopf)
  function menu(p) {
    var acts = actions(p).filter(function (a) { return a[0] !== 'accept' && a[0] !== 'accept-up'; });
    if (state(p) === 'known-in') acts.push(['remove', 'Verbindung beenden', 'danger']);
    return '<div class="ml-menu">' + (favOk && connected(p) ? '<button type="button" class="ml-mi" data-ml-fav="' + esc(p.id) + '">' + (p.fav ? '★ Aus Favoriten nehmen' : '☆ Als Favorit merken') + '</button>' : '') +
      acts.map(function (a) {
        return '<button type="button" class="ml-mi' + (a[2] === 'danger' ? ' ml-danger' : '') + '" data-ml-act="' + a[0] + '" data-ml-id="' + esc(p.id) + '"' +
          (CONFIRM[a[0]] ? ' data-ml-confirm="' + esc(CONFIRM[a[0]]) + '"' : '') + '>' + esc(a[1]) + '</button>';
      }).join('') + '</div>';
  }
  function row(p) {
    var s = state(p), sub = subline(p), open = cur.menu === p.id;
    var main = actions(p).filter(function (a) { return a[0] === 'accept' || a[0] === 'accept-up'; })[0];
    var tag = /^known/.test(s) ? '<span class="ml-tag">Bekannt</span>' : '';
    return '<li class="ml-row" data-ml-row="' + esc(p.id) + '">' + avatar(p) +
      '<span class="ml-who"><span class="ml-line1">' + nameLink(p, esc(p.name), 'ml-name') + tag + '</span>' + (sub ? '<small class="ml-sub">' + esc(sub) + '</small>' : '') + '</span>' +
      '<span class="ml-acts">' + (main ? '<button type="button" class="ml-btn ml-main" data-ml-act="' + main[0] + '" data-ml-id="' + esc(p.id) + '">Annehmen</button>' : '') +
      (favOk && connected(p) ? starBtn(p) : '') +
      '<button type="button" class="ml-more" data-ml-more="' + esc(p.id) + '" aria-expanded="' + open + '" aria-label="' + esc('Mehr zu ' + p.name) + '">⋯</button></span>' +
      (open ? menu(p) : '') + '</li>';
  }
  function groups(list) {
    var g = { alle: [], favoriten: [], freunde: [], bekannte: [], anfragen: [] };
    list.slice().sort(byName).forEach(function (p) {
      var s = state(p);
      if (connected(p)) { g.alle.push(p); (s === 'friend' ? g.freunde : g.bekannte).push(p); if (p.fav) g.favoriten.push(p); }
      if (s === 'in' || s === 'out' || s === 'known-in') g.anfragen.push(p);
    });
    g.anfragen.sort(function (a, b) { return (state(a) === 'out') - (state(b) === 'out'); });
    return g;
  }
  function incoming(list) { return list.filter(function (p) { var s = state(p); return s === 'in' || s === 'known-in'; }).length; }

  var EMPTY = {
    alle: 'Noch niemand. Freund wird man, wenn beide es wollen: per Code, Einladungslink oder mit „Freundschaft anfragen“ bei Bekannten.',
    favoriten: 'Noch keine Favoriten. Tippe bei jemandem auf den Stern ☆, dann steht die Person überall vorn. Das siehst nur du.',
    bekannte: 'Keine Bekannten. Bekannte entstehen über geteilte Links (Liste oder Gaming-Profil) oder wenn ihr einen Freund zurückstuft.',
    anfragen: 'Keine offenen Anfragen.'
  };
  var HELP = {
    alle: 'Freunde sehen alles, was ihr für „Freunde“ freigebt. Bekannte nur, was ihr ihnen gezielt freigebt.',
    favoriten: 'Favoriten stehen in Auswahllisten vorn. Niemand erfährt, wen du markiert hast.',
    bekannte: 'Bekannte sehen nur, was ihr ihnen gezielt freigebt (z. B. per Link) und was ihr für „Bekannte“ freigebt. Größen und Persönliches sehen standardmäßig nur Freunde.',
    anfragen: 'Freundschaft und Bekanntschaft brauchen immer die Zustimmung beider.'
  };
  var TABS = [['alle', 'Alle', '👥', 'Deine Leute'], ['favoriten', '★ Favoriten', '★', 'Deine Favoriten'], ['bekannte', 'Bekannte', '👋', 'Deine Bekannten'], ['anfragen', 'Anfragen', '📨', 'Offene Anfragen']];
  function tabs() { return TABS.filter(function (t) { return favOk || t[0] !== 'favoriten'; }); }

  function rows(l) { return '<ul class="ml-list">' + l.map(row).join('') + '</ul>'; }
  function section(title, l) { return l.length ? '<h3 class="ml-sec">' + title + ' <small>' + l.length + '</small></h3>' + rows(l) : ''; }
  function favRow(l) {
    if (!l.length) return '';
    return '<div class="ml-favs"><h3 class="ml-sec">★ Favoriten <small>nur für dich sichtbar</small></h3><ul>' + l.map(function (p) {
      return '<li>' + nameLink(p, '<span class="ml-favav">' + avatar(p) + '<i aria-hidden="true">★</i></span><span class="ml-favname">' + esc(p.name) + '</span>', 'ml-fav') + '</li>';
    }).join('') + '</ul></div>';
  }
  // Inhalt eines Reiters: Suche, Favoriten-Reihe und Abschnitte
  function content(g, tab) {
    var q = (cur.q || '').trim().toLowerCase();
    var match = function (p) { return !q || String(p.name).toLowerCase().indexOf(q) >= 0; };
    var shown = g[tab].filter(match);
    var h = cur.flash ? '<p class="ml-msg bad" role="alert">' + esc(cur.flash) + '</p>' : '';
    if (tab !== 'anfragen' && (g[tab].length > 3 || q)) h += '<input type="search" class="ml-q" placeholder="Name suchen" aria-label="Name suchen" value="' + esc(cur.q || '') + '">';
    if (!shown.length) return h + '<p class="ml-empty">' + (q ? 'Niemand mit diesem Namen.' : EMPTY[tab]) + '</p>';
    if (tab !== 'alle') return h + rows(shown);
    return h + (q ? '' : favRow(g.favoriten)) + section('Freunde', g.freunde.filter(match)) + section('Bekannte', g.bekannte.filter(match));
  }

  function paint(list) {
    if (!favOk && cur.tab === 'favoriten') cur.tab = 'alle';
    var g = groups(list), tab = cur.tab, n = incoming(list);
    var top = dlg.scrollTop, inner = dlg.querySelector('.ged-body'), innerTop = inner ? inner.scrollTop : 0;
    if (cur.look === 'ged') paintGed(g, tab, n);
    else dlg.innerHTML = '<div class="ml-head"><div><p class="ml-eyebrow">Skeison</p><h2 id="mlTitle">Personen</h2></div>' +
      '<button type="button" class="ml-x" data-ml-close aria-label="Schließen">✕</button></div>' +
      '<div class="ml-tabs" role="tablist">' + tabs().map(function (t) {
        var extra = t[0] === 'anfragen' && n ? '<b class="ml-dot">' + n + '</b>' : '<small>' + g[t[0]].length + '</small>';
        return '<button type="button" role="tab" aria-selected="' + (t[0] === tab) + '" data-ml-tab="' + t[0] + '">' + t[1] + ' ' + extra + '</button>';
      }).join('') + '</div>' +
      '<div class="ml-body"><p class="ml-help">' + HELP[tab] + '</p>' + content(g, tab) +
      '<form class="ml-add" novalidate><label>Freund per Code hinzufügen<span><input name="handle" placeholder="Name#CODE" autocomplete="off" maxlength="40"><button type="submit" class="ml-btn ml-main">Anfrage senden</button></span></label><p class="ml-msg" role="status"></p></form>' +
      '</div>';
    dlg.scrollTop = top; inner = dlg.querySelector('.ged-body'); if (inner) inner.scrollTop = innerTop;
    var qi = dlg.querySelector('.ml-q');
    if (qi && cur.focusQ) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
  }

  // Gleicher Aufbau wie das Bearbeiten-Fenster im Gaming-Profil: Kopf mit "Schliessen", links die Reiter als Bereiche,
  // rechts Kopf des Bereichs und Karten. Daten-Attribute und Formular wie oben, damit alle Aktionen gleich bleiben.
  function paintGed(g, tab, n) {
    var list = tabs(), t = list.filter(function (x) { return x[0] === tab; })[0] || list[0], num = list.indexOf(t) + 1;
    dlg.innerHTML = '<header class="ged-top"><button type="button" class="ged-back" data-ml-close aria-label="Schließen">✕ <span>Schließen</span></button>' +
      '<div class="ged-title"><p class="ged-eyebrow">Gaming-Profil</p><h2 id="mlTitle">Personen</h2></div></header>' +
      '<div class="ged-main"><nav class="ged-nav" role="tablist" aria-label="Bereiche"><p class="ged-group" aria-hidden="true">Personen</p>' + list.map(function (x, i) {
        var on = x[0] === tab, neu = x[0] === 'anfragen' && n;
        return '<button type="button" role="tab" aria-selected="' + on + '" data-ml-tab="' + x[0] + '"' + (on ? ' class="on"' : '') + '><span class="ti" aria-hidden="true">0' + (i + 1) + '</span>' +
          '<span class="tl">' + x[1] + '</span><i class="tc' + (neu ? ' ml-new' : '') + '">' + (neu ? n : g[x[0]].length) + '</i></button>'; }).join('') + '</nav>' +
      '<div class="ged-body"><header class="ed-head"><span class="ed-ic" aria-hidden="true">' + t[2] + '</span><div><p class="ed-step">0' + num + ' / Personen</p>' +
      '<h3>' + t[1] + '</h3><p class="muted">' + HELP[tab] + '</p></div></header><div class="ed-content">' +
      '<section class="ecard"><h3>' + t[3] + '</h3>' + content(g, tab) + '</section>' +
      '<form class="ecard" novalidate><h3>Freund per Code hinzufügen</h3><label>Name und Code<span class="ml-addrow"><input name="handle" placeholder="Name#CODE" autocomplete="off" maxlength="40">' +
      '<button type="submit" class="btn">Anfrage senden</button></span></label><p class="ml-msg" role="status"></p></form>' +
      '</div></div></div>';
  }

  // Stern setzen oder entfernen: sofort zeigen, bei Fehler zuruecknehmen
  async function toggleFav(id) {
    var p = (cache || []).filter(function (x) { return x.id === id; })[0];
    if (!p || p.favBusy) return;
    var on = !p.fav, sel = '[data-ml-row="' + id + '"] ' + (cur.menu === id ? '.ml-more' : '.ml-star');
    var repaint = function () { paint(cache || []); var el = dlg.querySelector(sel); if (el) el.focus({ preventScroll: true }); };
    p.favBusy = true; p.fav = on; cur.menu = null; cur.flash = ''; repaint();
    try {
      await Api.rpc('wl_fav_set', { p_other: id, p_on: on });
      changed();
    } catch (e) {
      p.fav = !on;
      cur.flash = /too_many/.test(e && (e.code || e.message || '')) ? 'Mehr als 50 Favoriten gehen nicht. Nimm erst jemanden heraus.' : errText(e);
      repaint();
    }
    p.favBusy = false;
  }

  // Seite informieren; das Ereignis hoeren Ansichten, die das Fenster nicht selbst geoeffnet haben (Profil-Leiste)
  function changed() { if (cur.onChange) cur.onChange(); window.dispatchEvent(new CustomEvent('ml-change')); }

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
      var t = e.target.closest('[data-ml-tab]'); if (t) { cur.tab = t.getAttribute('data-ml-tab'); cur.q = ''; cur.menu = null; cur.flash = ''; dlg.scrollTop = 0; paint(cache || []); return; }
      var star = e.target.closest('[data-ml-fav]'); if (star) return toggleFav(star.getAttribute('data-ml-fav'));
      var more = e.target.closest('[data-ml-more]');
      if (more) {
        var id = more.getAttribute('data-ml-more'); cur.menu = cur.menu === id ? null : id; paint(cache || []);
        var again = dlg.querySelector('[data-ml-more="' + id + '"]'); if (again) again.focus({ preventScroll: true });
        return;
      }
      var b = e.target.closest('[data-ml-act]'); if (!b) return;
      var ok = await act(b);
      if (ok) { cur.menu = null; await refresh(); changed(); }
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
    cur = Object.assign({ tab: 'alle' }, opts || {});
    if (!cur.tab || cur.tab === 'freunde') cur.tab = 'alle';
    ensureDlg();
    dlg.className = cur.look === 'ged' ? 'gdlg ged ml-ged' : 'ml-dlg';
    dlg.innerHTML = '<p class="ml-empty">Lädt …</p>';
    if (!dlg.open) dlg.showModal();
    load(true).then(function (l) {
      if (!opts || !opts.tab) cur.tab = incoming(l) ? 'anfragen' : 'alle';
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
    request: request, navButton: navButton, buttons: btns, favFirst: favFirst, avatar: avatar, esc: esc, invalidate: function () { cache = null; } };
})();
