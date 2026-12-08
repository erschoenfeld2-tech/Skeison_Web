// Skeison Games, Reiter Kalender und Hub (von games.js aufgerufen, Helfer kommen ueber KalHub.init).
// Kalender: Baustein shared/kalender.js (Gruppen-Kalender, dieselben Daten wie in der Wunschliste). Bei Events der Art
// "zocken" gibt es "Treffen starten": Zusagen (grp_event_rsvps) werden Spieler, mit Konto, wenn man verbunden ist, sonst als Gast.
// Hub: oeffentliche Profile aus hub_list; Tipp oeffnet das Gaming-Profil als Fenster (gp_view liefert nur, was man sehen darf),
// dazu die Kacheln "Kartenabende" und "Vitrine" aus sp_profile_cards (nur fuer Verbundene bzw. gemeinsame Treffen,
// Vitrine nach deren Sichtbarkeit).
(function () {
  'use strict';
  var SG, kal = null, host = null;
  var hub = { list: null, err: null, loading: false, filter: 'alle' };
  var STEAM = 'https://cdn.cloudflare.steamstatic.com/steam/apps/';
  var KIND = { steam: 'Steam', valorant: 'Valorant', mc: 'Minecraft', spotify: 'Spotify', custom: 'Eigene Spiele' };
  var NEW_DAYS = 14;
  function esc(s) { return SG.esc(s); }

  // ---------------------------------------------------------------- Kalender
  function leave() { if (kal) { try { kal.destroy(); } catch (e) {} } kal = null; host = null; }
  function kalender(main) {
    // Schon eingehaengt: nicht neu zeichnen (games.js rendert oft, der Kalender haelt seinen eigenen Zustand)
    if (kal && host && main.contains(host)) return;
    leave();
    if (!window.Kalender) { main.innerHTML = '<div class="view"><div class="empty"><span class="em">📅</span><b>Kalender nicht geladen</b>Bitte die Seite neu laden.</div></div>'; return; }
    main.innerHTML = '<div class="view"><section class="kal-host"><div class="sec-h"><h2>Gruppen-Kalender</h2><span>dieselben Termine wie in der Wunschliste</span></div>' +
      '<div id="gkal"></div></section></div>';
    host = main.querySelector('#gkal');
    kal = Kalender.mount(host, { eventActions: actions, geschenkHinweise: false });
  }
  function actions(ev) {
    var out = [];
    if (ev.type === 'zocken' && ev.status !== 'abstimmung') out.push({ label: '🃏 Treffen starten', onClick: function () { fromEvent(ev); } });
    if (ev.ref_app === 'spiele' && ev.ref_id) out.push({ label: 'Ergebnis ansehen', onClick: function () { Kalender.closeAll(); SG.showMeeting(ev.ref_id); } });
    return out;
  }
  async function fromEvent(ev) {
    var rs, me = SG.me();
    try { rs = await Api.rpc('grp_event_rsvps', { p_event: ev.id }); } catch (e) { SG.toast(SG.errText(e).replace(/<[^>]+>/g, '')); return; }
    var conn = {}, list = [{ user_id: me.id, show: { name: me.name, avatar: me.avatar, avatar_url: me.avatar_url, color: me.color } }];
    (await SG.people()).forEach(function (p) { conn[p.id] = p; });
    var guests = 0;
    (rs || []).filter(function (r) { return r.answer === 'yes' && r.id !== me.id; }).forEach(function (r) {
      // Nur verbundene Personen duerfen als Konto in ein Treffen (RLS); alle anderen kommen als Gast mit Namen dazu
      if (conn[r.id]) list.push({ user_id: r.id, show: { name: r.name, avatar: r.avatar, avatar_url: r.avatar_url, color: r.color } });
      else { guests++; list.push({ guest_name: String(r.name || 'Gast').slice(0, 30), show: { name: String(r.name || 'Gast').slice(0, 30) } }); }
    });
    Kalender.closeAll();
    leave();
    SG.startFromEvent(ev, list);
    SG.toast((list.length === 1 ? 'Treffen gestartet' : list.length + ' Spieler aus den Zusagen') + (guests ? ' · ' + guests + ' als Gast (nicht verbunden)' : ''));
  }

  // Beim Beenden: Gruppe fuer den Kalender-Eintrag waehlen (oder die Gruppe des Events anzeigen)
  async function myGroups() {
    try { var g = (await Api.rpc('grp_my_groups')).filter(function (x) { return x.status === 'member'; }); SG.setLocal('groups', g); return g; }
    catch (e) { return SG.getLocal('groups', []); }
  }
  async function pickGroup(el, m) {
    if (!el) return;
    var groups = await myGroups();
    if (!el.isConnected) return;
    if (m.grp_group) {
      var g = groups.filter(function (x) { return x.id === m.grp_group; })[0];
      el.innerHTML = '<p class="kal-note">📅 Das Ergebnis kommt in den Kalender' + (g ? ' von <b>' + esc(g.emoji + ' ' + g.name) + '</b>' : ' der Gruppe') + '.</p>';
      return;
    }
    if (!groups.length) return;
    el.innerHTML = '<div class="field" style="margin:14px 0 0"><label for="kalGroup">Im Gruppen-Kalender eintragen</label><select class="inp" id="kalGroup">' +
      '<option value="">Nicht eintragen</option>' + groups.map(function (g) { return '<option value="' + esc(g.id) + '">' + esc(g.emoji + ' ' + g.name) + '</option>'; }).join('') +
      '</select></div><p class="hint" style="margin:6px 0 0">Alle in der Gruppe sehen dann „Spielrunde“ mit dem Tagessieger.</p>';
  }

  // ---------------------------------------------------------------- Hub
  function isNew(p) { return p.since && Date.now() - new Date(p.since).getTime() < NEW_DAYS * 864e5; }
  function load() {
    if (hub.loading) return;
    hub.loading = true; hub.err = null;
    Api.rpc('hub_list').then(function (r) { hub.list = Array.isArray(r) ? r : []; SG.setLocal('hub', hub.list); },
      function (e) { hub.err = e; if (!hub.list) hub.list = SG.getLocal('hub', null); })
      .then(function () { hub.loading = false; if (SG.view() === 'hub') SG.render(); });
  }
  function pills(p) {
    var x = (p.kinds || []).map(function (k) { return KIND[k] || k; });
    if (p.hours > 0) x.unshift(Math.round(p.hours).toLocaleString('de-DE') + ' Std.');
    return x;
  }
  function personCard(p) {
    var games = (p.games || []).filter(function (g) { return /^\d+$/.test(String(g.appid)); }).slice(0, 3);
    return '<button type="button" class="hub-p' + (p.me ? ' me' : '') + '" data-hub="' + esc(p.id) + '">' +
      '<span class="hub-cov' + (games.length ? '' : ' none') + '">' + games.map(function (g) { return '<i style="background-image:url(' + STEAM + g.appid + '/header.jpg)"></i>'; }).join('') + '</span>' +
      '<span class="hub-b">' + SG.av(p) + '<b>' + esc(p.name) + (p.me ? ' <small>(du)</small>' : '') + '</b>' +
      '<small class="hub-tag">' + esc(p.tagline || '') + '</small>' +
      '<span class="hub-pills">' + (isNew(p) ? '<span class="pill new">Neu dabei</span>' : '') + pills(p).map(function (x) { return '<span class="pill">' + esc(x) + '</span>'; }).join('') + '</span></span></button>';
  }
  function hubView() {
    if (!hub.list && !hub.loading) { hub.list = SG.getLocal('hub', null); load(); }
    else if (!hub.loading && !hub.tried) { hub.tried = true; load(); }
    var list = hub.list || [];
    var shown = list.filter(function (p) { return hub.filter !== 'neu' || isNew(p); });
    var hours = list.reduce(function (n, p) { return n + (Number(p.hours) || 0); }, 0);
    return '<div class="view">' +
      '<section class="card hero hub-hero"><div><p class="eyebrow">Hub · Skeison-Community</p><h1>Wer spielt mit?</h1>' +
      '<p>Alle, die ihr Gaming-Profil im Hub zeigen. Tipp auf eine Person öffnet ihr Profil, mit Kartenabenden und Vitrine, wenn ihr verbunden seid.</p></div>' +
      '<div class="facts"><div class="fact"><span>Profile</span><b>' + list.length + '</b></div><div class="fact"><span>Neu dabei</span><b>' + list.filter(isNew).length + '</b></div>' +
      '<div class="fact"><span>Stunden</span><b>' + Math.round(hours).toLocaleString('de-DE') + '</b></div></div></section>' +
      '<section><div class="sec-h"><h2>Profile</h2><span class="years hub-f"><button type="button" data-hubf="alle" class="' + (hub.filter === 'alle' ? 'on' : '') + '">Alle</button>' +
      '<button type="button" data-hubf="neu" class="' + (hub.filter === 'neu' ? 'on' : '') + '">Neu dabei</button></span></div>' +
      (hub.err && !list.length ? '<div class="empty"><span class="em">📡</span><b>Der Hub lädt gerade nicht</b>' + SG.errText(hub.err) + '</div>'
        : !hub.list ? '<p class="loading">Lädt …</p>'
        : shown.length ? '<div class="hub-grid">' + shown.map(personCard).join('') + '</div>'
        : '<div class="empty"><span class="em">🌐</span><b>Noch niemand' + (hub.filter === 'neu' ? ' neu' : '') + '</b>Im Gaming-Profil lässt sich „Im Hub zeigen“ einschalten.</div>') +
      '</section></div>';
  }

  // Profil-Fenster: Gaming (gp_view) + Kacheln (sp_profile_cards)
  var stopSpin = null;
  function closeSpin() { if (stopSpin) { try { stopSpin(); } catch (e) {} stopSpin = null; } }
  async function profile(id) {
    var p = (hub.list || []).filter(function (x) { return x.id === id; })[0]; if (!p) return;
    SG.openDlg({ eyebrow: 'Hub · Profil', title: p.name, body: '<p class="loading">Lädt …</p>', foot: '<button class="btn" type="button" data-close>Schließen</button>' });
    var res = await Promise.all([
      Api.rpc('gp_view', { p_owner: id, p_as: null }).catch(function () { return null; }),
      Api.rpc('sp_profile_cards', { p_user: id }).catch(function () { return null; })
    ]);
    var v = res[0], c = res[1] || {}, body = document.getElementById('dlgBody');
    if (!body || document.getElementById('dlgTitle').textContent !== p.name) return;
    var rel = v && v.mine ? 'Du' : v && v.tier === 'friend' ? 'Freund' : v && (v.tier === 'known' || v.relation === 'known') ? 'Bekannt' : 'Öffentliches Profil';
    var favs = (v && v.steam_favs && v.steam_favs.length ? v.steam_favs : p.games || []).filter(function (g) { return /^\d+$/.test(String(g.appid)); }).slice(0, 3);
    var h = '<div class="pd-head">' + SG.av(p).replace('class="av', 'class="av big') + '<div><b>' + esc(p.name) + '</b><small>' + esc(p.tagline || '') + '</small>' +
      '<p class="hub-rel"><span class="tag">' + esc(rel) + '</span>' + (isNew(p) ? ' <span class="tag">Neu dabei</span>' : '') + '</p></div></div>';
    h += '<h3>Gaming</h3>' + (favs.length ? '<div class="hub-favs">' + favs.map(function (g) {
      return '<figure><img src="' + STEAM + g.appid + '/header.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"><figcaption>' + esc(g.name || '') + '</figcaption></figure>';
    }).join('') + '</div>' : '') +
      (pills(p).length ? '<p class="hub-pills">' + pills(p).map(function (x) { return '<span class="pill">' + esc(x) + '</span>'; }).join('') + '</p>' : '') +
      '<p style="margin:10px 0 0"><a class="btn ghost small" href="../gaming/?u=' + encodeURIComponent(id) + '">Ganzes Gaming-Profil öffnen</a></p>';
    var g = c.games;
    if (g) {
      h += '<h3>Kartenabende ' + g.year + '</h3><div class="facts pd"><div class="fact"><span>Treffen</span><b>' + g.meetings + '</b></div>' +
        '<div class="fact"><span>Tagessiege</span><b>' + g.day_wins + '</b></div>' +
        '<div class="fact"><span>Lieblingsspiel</span><b>' + (g.favorite ? esc(g.favorite.emoji + ' ' + g.favorite.name) : '–') + '</b>' + (g.favorite ? '<small>' + g.favorite.rounds + ' Runden</small>' : '') + '</div></div>' +
        (g.badges && g.badges.length ? '<div class="badges small" style="margin-top:10px">' + g.badges.map(function (b) {
          return '<span class="badge k-year"><span class="be">' + esc(b.emoji) + '</span><span class="bt"><b>' + esc(b.game) + '-König' + '</b><small>' + b.wins + ' Rundensiege</small></span></span>';
        }).join('') + '</div>' : '') +
        '<p class="hint" style="margin:8px 0 0">Gezählt werden nur Treffen, die du auch sehen kannst.</p>';
    }
    var vit = c.vitrine || [];
    if (vit.length && window.Sammlung && Sammlung.showcase) {
      h += '<h3>Vitrine</h3><div class="sc-minis">' + await Sammlung.showcase(vit) + '</div><p class="hint" style="margin:8px 0 0">Ziehen zum Drehen, Tippen dreht die Karte um.</p>';
    }
    if (!g && !vit.length && !(v && v.mine)) h += '<p class="hint" style="margin-top:16px">Kartenabende und Vitrine siehst du, wenn ihr verbunden seid oder zusammen gespielt habt und die Person die Vitrine für dich freigibt.</p>';
    body.innerHTML = h;
    closeSpin();
    if (window.Sammlung && Sammlung.spinAll) stopSpin = Sammlung.spinAll(body);
  }
  function click(e) {
    var f = e.target.closest('[data-hubf]'); if (f) { hub.filter = f.dataset.hubf; SG.render(); return true; }
    var b = e.target.closest('[data-hub]'); if (b) { profile(b.dataset.hub); return true; }
    return false;
  }

  window.KalHub = {
    init: function (sg) { SG = sg; sg.onDlgClose(closeSpin); },
    kalender: kalender, leave: leave, pickGroup: pickGroup, hub: hubView, click: click,
    reset: function () { leave(); hub = { list: null, err: null, loading: false, filter: 'alle' }; }
  };
})();
