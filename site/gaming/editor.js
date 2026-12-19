// Einstellungen des eigenen Gaming-Profils (Dialog #gdlg): links Bereiche in Gruppen (Profil, Spiele, Konten), rechts der
// Bereich. Jedes verknuepfte Spiel hat einen eigenen Bereich mit Kopf (Logo, Name, Stand der Live-Daten) und Segmenten:
// Konto & Stats (Konto, Region, wer es sieht, Aktualisieren, Hinweise), Skins (Valorant-Katalog samt Lieblingsagent,
// Fortnite-Katalog, Minecraft-Skins und Server, Steam-Lieblingsspiele) und Anzeige (Reiter, Publikum, Kacheln).
// Gespeichert wird in Supabase (Api aus wunschliste/api.js), alles automatisch: Formulare kurz nach einer Aenderung
// (data-auto, siehe keepDraft), Auswahl-Listen ueber autosaver; der Stand steht oben im Kopf ("✓ Gespeichert").
// Konten mit Live-Daten werden ueber die Edge Function gp-sync geprueft ("check"), wenn Name oder Region neu sind.
// Nichts geht verloren: nicht gespeicherte Eingaben bleiben als Entwurf im Browser und kommen beim naechsten Oeffnen
// wieder. Ein Klick neben den Dialog schliesst ihn nicht, nur ✕ oder Escape.
(function () {
  'use strict';
  var dlg = document.getElementById('gdlg'), FX = window.FX || {};
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var $ = function (sel, root) { return (root || dlg).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || dlg).querySelectorAll(sel)); };
  var nf = new Intl.NumberFormat('de-DE');
  function toast(t) { if (FX.toast) FX.toast(t); }
  var ERR = {
    not_found: 'Nicht gefunden. Stimmt die Schreibweise?', bad_handle: 'Bitte im angegebenen Format eingeben.', rate_limited: 'Gerade zu viele Abfragen. Bitte in einer Minute nochmal.',
    timeout: 'Der Dienst antwortet gerade nicht. Bitte später nochmal.', network: 'Keine Verbindung. Bitte später nochmal.', upstream_denied: 'Der Dienst hat die Abfrage abgelehnt.',
    too_many: 'Das sind zu viele Einträge.', no_access: 'Keine Berechtigung.', not_authenticated: 'Bitte neu anmelden.', too_big: 'Die Datei ist zu groß.', bad_png: 'Das ist kein Minecraft-Skin (PNG, 64×64 oder 64×32 Pixel).',
    unauthorized: 'Deine Anmeldung ist abgelaufen. Bitte neu anmelden.', fn_private: 'Die Fortnite-Statistik ist nicht öffentlich.',
    not_configured: 'Die Live-Daten sind auf dem Server noch nicht eingerichtet.', bad_kind: 'Diese Art wird noch nicht unterstützt.'
  };
  function errText(e) { var c = (e && (e.code || e.message || e.error)) || String(e || ''); return ERR[c] || (/^upstream_/.test(c) ? 'Der Dienst hat gerade ein Problem. Bitte später nochmal.' : 'Das hat nicht geklappt (' + c + ').'); }
  async function busy(btn, fn) { var t = btn.innerHTML; btn.disabled = true; btn.innerHTML = '…'; try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = t; } }

  var st = null, meId = null;   // st: { p, me, changed, tab, onDone }; meId bleibt nach dem Schliessen fuer laufende Speicherungen
  // Aufbau der Navigation links (Gruppen mit gelben Ueberschriften):
  //   PROFIL   profil (Profil & Sichtbarkeit, mit oeffentlichem Profil und Kreisen), buehne (Buehne & Reihenfolge)
  //   SPIELE   je verknuepftem Spiel ein Bereich "g:<spiel>/<segment>" (Segmente: konto = Konto & Stats, skins, anzeige),
  //            dazu "+ Spiel / Konto verknuepfen" (oeffnet Alle Konten mit der Auswahl)
  //   KONTEN   konten (Alle Konten)
  // Alte Bereichs-Namen (Deep-Links, Gaming.onEdit) leitet canon() um.
  // Spiele mit eigenem Bereich: kinds = Konto-Arten, stage = Reiter der Buehne und Bereich fuer "Wer sieht das?",
  // skins = Name des Segments mit der eigenen Auswahl (fehlt: kein Segment), has(p) = auch ohne Konto zeigen (eigene Auswahl da)
  var GAMES = [
    { key: 'valorant', name: 'Valorant', kinds: ['valorant'], stage: 'val', skins: 'Skins', ic: '🎯',
      has: function (p) { return (p.val_items || []).length || (p.profile && p.profile.val_agent); }, count: function (p) { return (p.val_items || []).length; } },
    { key: 'fortnite', name: 'Fortnite', kinds: ['epic'], stage: 'fn', skins: 'Skins', ic: '🪂', short: 'FN', color: '#a35ff0',
      has: function (p) { return (p.fn_items || []).length; }, count: function (p) { return (p.fn_items || []).length; } },
    { key: 'minecraft', name: 'Minecraft', kinds: ['minecraft'], stage: 'mc', skins: 'Skins & Server', ic: '⛏️',
      has: function (p) { return (p.mc_skins || []).length || (p.profile && p.profile.mc_server); }, count: function (p) { return (p.mc_skins || []).length; } },
    { key: 'steam', name: 'Steam', kinds: ['steam'], stage: 'steam', skins: 'Lieblingsspiele', ic: '🎮',
      has: function (p) { return (p.steam_favs || []).length; }, count: function (p) { return (p.steam_favs || []).length; } },
    { key: 'lol', name: 'League of Legends', kinds: ['lol'], ic: '⚔️' },
    { key: 'hoyoverse', name: 'HoYoverse', kinds: ['hoyoverse'], ic: '✨' },
    { key: 'roblox', name: 'Roblox', kinds: ['roblox'], ic: '🧱' }];
  var SEGS = { konto: 'Konto & Stats', skins: 'Skins', anzeige: 'Anzeige' };
  function gameBy(key) { return GAMES.filter(function (g) { return g.key === key; })[0] || null; }
  function segsOf(g) { return ['konto'].concat(g.skins ? ['skins'] : []).concat(['anzeige']); }
  function accsOf(g, p) { var GA = window.GAccounts; return ((p || st.p).accounts || []).filter(function (a) { return g.kinds.indexOf(GA.base(a.kind)) >= 0; }); }
  function linked(g) { return accsOf(g).length > 0 || !!(g.has && g.has(st.p)); }
  // Kurzzeichen und Farbe eines Spiels (aus accounts.js, Fortnite eigen)
  function badgeOf(g) { var k = window.GAccounts.BY[g.kinds[0]] || {}; return '<span class="acc-badge" style="--c:' + esc(g.color || k.color || '#8395a7') + '">' + esc(g.short || k.short || g.name.slice(0, 2)) + '</span>'; }
  // Alte und neue Namen -> Bereich; Spiele mit Segment ("g:valorant/skins")
  function canon(tab) {
    tab = String(tab || '');
    tab = { oeffentlich: 'profil', account: 'profil', reiter: 'buehne', valorant: 'g:valorant/skins', minecraft: 'g:minecraft/skins', steam: 'g:steam/skins', fortnite: 'g:fortnite/skins' }[tab] || tab;
    var m = tab.match(/^g:([a-z]+)(?:\/([a-z]+))?$/);
    if (m) { var g = gameBy(m[1]); if (!g) return 'konten'; var s = segsOf(g); return 'g:' + g.key + '/' + (s.indexOf(m[2]) >= 0 ? m[2] : s[0]); }
    return ['profil', 'buehne', 'rb', 'konten', 'add'].indexOf(tab) >= 0 ? tab : 'profil';
  }
  // Eintraege der Navigation: [Bereich, Symbol (HTML), Name, Gruppe, Erklaerung, Zaehler]
  function navItems() {
    var out = [
      ['profil', '👤', 'Profil & Sichtbarkeit', 'Profil', 'Spruch, wer dein Gaming-Profil sehen darf, dein öffentliches Profil und Kreise.'],
      ['buehne', '🗂️', 'Bühne & Reihenfolge', 'Profil', 'Reihenfolge der Reiter, Statistik-Kacheln und eigene Reiter für Spiele und Launcher.', (st.p.custom || []).length],
      ['rb', '📼', 'Rückblicke', 'Profil', 'Wrapped und Jahresrückblicke: wer sie sieht und ob Discord-Sidekicks sichtbar sind.']];
    var cur = /^g:/.test(st.tab || '') ? st.tab.slice(2).split('/')[0] : '';
    GAMES.forEach(function (g) {
      if (!linked(g) && g.key !== cur) return;
      out.push(['g:' + g.key, badgeOf(g), g.name, 'Spiele', '', g.count ? g.count(st.p) : 0]);
    });
    out.push(['add', '＋', 'Spiel / Konto verknüpfen', 'Spiele', '']);
    out.push(['konten', '🔗', 'Alle Konten', 'Konten', 'Alle verknüpften Spiele, Launcher und Kanäle. Konten mit ✓ werden geprüft und liefern Live-Daten.', (st.p.accounts || []).length]);
    return out;
  }
  // "vor 5 Minuten" fuer den Stand der Live-Daten
  function ago(iso) {
    var t = Date.parse(iso || ''); if (!t) return '';
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    return m < 1 ? 'gerade eben' : m < 60 ? 'vor ' + m + ' Min.' : m < 1440 ? 'vor ' + Math.round(m / 60) + ' Std.' : 'vor ' + Math.round(m / 1440) + (Math.round(m / 1440) === 1 ? ' Tag' : ' Tagen');
  }

  // ---------------------------------------------------------------- Publikum ("Wer sieht das?") je Konto, Reiter und Bereich
  // Werte wie in der Datenbank (private.gp_aud): public, known, friends, circle:<id>, me. Kreise laedt circles() einmal je Editor.
  var AUD = [['public', 'Öffentlich', 'alle mit öffentlichem Profil, Bekannte und Freunde'], ['known', 'Bekannte und Freunde', ''], ['friends', 'Freunde', 'wer dein Freundes-Profil sehen darf'], ['me', 'Nur ich', 'ausgeblendet']];
  function circles() {
    if (!st) return Promise.resolve([]);
    if (!st.circlesP) st.circlesP = Api.get('gp_circles', 'select=id,name,emoji&order=created_at').then(function (c) { st.circles = c || []; return st.circles; }, function () { st.circles = []; return []; });
    return st.circlesP;
  }
  function audSel(name, value, label) {
    value = value || 'friends';
    var cs = (st && st.circles) || [], opts = AUD.slice(0, 3).map(function (a) { return [a[0], a[1]]; })
      .concat(cs.map(function (c) { return ['circle:' + c.id, 'Kreis: ' + c.emoji + ' ' + c.name]; })).concat([[AUD[3][0], AUD[3][1]]]);
    if (!opts.some(function (o) { return o[0] === value; })) opts.splice(3, 0, [value, /^circle:/.test(value) ? 'Kreis (gelöscht)' : value]);
    return '<select class="aud" name="' + esc(name) + '" aria-label="' + esc(label || 'Wer sieht das?') + '">' + opts.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (o[0] === value ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
  }

  // ---------------------------------------------------------------- Entwuerfe (je Konto im Browser)
  function dkey() { return 'gp-editor-' + meId; }
  function drafts() { try { return JSON.parse(localStorage.getItem(dkey())) || {}; } catch (e) { return {}; } }
  function setDraft(k, v) { var d = drafts(); if (v == null) delete d[k]; else d[k] = v; try { localStorage.setItem(dkey(), JSON.stringify(d)); } catch (e) { /* voll oder gesperrt */ } }
  function formValues(f) {
    var v = {};
    Array.prototype.forEach.call(f.elements, function (x) {
      if (!x.name || /^(file|submit|button)$/.test(x.type)) return;
      if (x.type === 'checkbox') { v[x.name] = v[x.name] || []; if (x.checked) v[x.name].push(x.value); }
      else if (x.type === 'radio') { if (x.checked) v[x.name] = x.value; }
      else v[x.name] = x.value;
    });
    return v;
  }
  function applyValues(f, v) {
    Array.prototype.forEach.call(f.elements, function (x) {
      if (!x.name || !(x.name in v) || /^(file|submit|button)$/.test(x.type)) return;
      if (x.type === 'checkbox') x.checked = [].concat(v[x.name]).indexOf(x.value) >= 0;
      else if (x.type === 'radio') x.checked = v[x.name] === x.value;
      else x.value = v[x.name];
    });
  }
  var same = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
  // Formular an einen Entwurf binden. Hinweis mit "Verwerfen", wenn ein Entwurf wiederhergestellt wurde.
  // Rueckgabe: saved() nach dem Speichern, more() wenn spaeter weitere Felder dazukommen (z. B. Freunde geladen).
  function keepDraft(f, key, rerender) {
    var start = formValues(f), d = drafts()[key], note = null;
    function showNote() {
      if (note) return;
      note = document.createElement('p'); note.className = 'draft-note';
      note.innerHTML = '<span>✎ Nicht gespeicherte Eingaben von vorhin sind wieder da.</span><button type="button" class="link-btn">Verwerfen</button>';
      note.querySelector('button').addEventListener('click', function () { setDraft(key, null); rerender(); });
      f.insertBefore(note, f.firstChild);
    }
    function apply() { d = drafts()[key]; if (!d) return; applyValues(f, d); if (!same(formValues(f), start)) showNote(); }
    apply();
    var keep = function () { var v = formValues(f); setDraft(key, same(v, start) ? null : v); };
    f.addEventListener('input', keep); f.addEventListener('change', keep);
    var rec = null;
    if (st) {
      rec = { f: f, key: key, dirty: function () { return !same(formValues(f), start); } };
      (st.forms = st.forms || []).push(rec);
    }
    // Auto-Speichern (Formulare mit data-auto): kurz nach einer Auswahl, bei Texten nach einer Tipp-Pause; beim Wechsel des
    // Bereichs und beim Schliessen sofort (flushAutos). Gespeichert wird ueber den Speichern-Weg des Formulars (submit).
    if (rec && f.hasAttribute('data-auto')) {
      var tm = 0;
      var fire = function () { clearTimeout(tm); tm = 0; if (st && st.autos) delete st.autos[key]; autoSubmit(rec); };
      var sched = function (ms) { clearTimeout(tm); tm = setTimeout(fire, ms); if (st) (st.autos = st.autos || {})[key] = fire; status('pending'); };
      f.addEventListener('change', function (e) { if (!e.target.closest('[data-noauto]')) sched(450); });
      f.addEventListener('input', function (e) { if (!e.target.closest('[data-noauto]') && /^(text|search|email|url|)$/.test(e.target.type || '') && e.target.tagName !== 'SELECT') sched(1400); });
      // gespeicherte Eingaben eines Entwurfs gleich nachholen
      if (note) sched(800);
    }
    return {
      saved: function () { start = formValues(f); setDraft(key, null); if (note) { note.remove(); note = null; } },
      more: function () { var v = formValues(f); Object.keys(v).forEach(function (k) { if (!(k in start)) start[k] = v[k]; }); apply(); }
    };
  }
  // Ein Formular still abschicken und den Stand oben im Kopf zeigen; Bestaetigungen im Formular selbst bleiben aus (auto-quiet)
  function autoSubmit(r) {
    if (!r.f.isConnected || !r.dirty()) return;
    r.f.classList.add('auto-quiet');
    Array.prototype.forEach.call(r.f.querySelectorAll('.msg.err'), function (m) { m.hidden = true; });
    status('saving'); r.f.requestSubmit();
    settle(r).then(function (ok) { status(ok ? 'saved' : 'error', ok ? '' : 'Nicht gespeichert – bitte den rot markierten Hinweis prüfen.'); });
  }
  // Wartende Auto-Speicherungen sofort ausloesen (vor dem Wechsel des Bereichs und beim Schliessen)
  function flushAutos() { if (!st || !st.autos) return; var a = st.autos; st.autos = {}; Object.keys(a).forEach(function (k) { a[k](); }); }
  // Wartet, bis ein abgeschicktes Formular fertig ist: gespeichert (nicht mehr geaendert) oder mit Fehlermeldung
  function settle(r) {
    return new Promise(function (res) {
      var t0 = Date.now();
      (function tick() {
        if (!r.dirty()) return res(true);
        var err = r.f.querySelector('.msg.err:not([hidden])'), busyBtn = r.f.querySelector('button[type="submit"][disabled]');
        if ((err && !busyBtn) || Date.now() - t0 > 30000) return res(false);
        setTimeout(tick, 150);
      })();
    });
  }

  // ---------------------------------------------------------------- Automatisch speichern
  // send(data) speichert auf dem Server. Bis das geklappt hat, liegt data als Entwurf im Browser (Schluessel key).
  var savers = {};
  function status(state, text) {
    var s = dlg.open && $('#gdlgStatus'); if (!s) return;
    s.className = 'gdlg-status ' + state;
    s.textContent = text || { saving: 'Speichert …', saved: '✓ Gespeichert', pending: 'Wird gleich gespeichert …', error: 'Nicht gespeichert, neuer Versuch gleich', idle: 'Änderungen speichern sich selbst' }[state] || '';
  }
  function autosaver(key, send, onSaved) {
    var t = 0, data = null, running = null, tries = 0;
    function flush() {
      clearTimeout(t);
      if (running) return running.then(function () { return data ? flush() : null; });
      if (!data) return Promise.resolve();
      var d = data; data = null; status('saving');
      running = send(d).then(function () {
        tries = 0;
        if (!data) setDraft(key, null);
        status(data ? 'pending' : 'saved'); onSaved(d);
      }, function (e) {
        if (!data) data = d;
        // bis zu 5 neue Versuche; danach bleibt die Auswahl als Entwurf und kommt beim naechsten Oeffnen wieder
        if (++tries <= 5) { status('error', 'Nicht gespeichert: ' + errText(e) + ' Neuer Versuch gleich.'); t = setTimeout(flush, 8000); }
        else { status('error', 'Nicht gespeichert: ' + errText(e) + ' Deine Auswahl bleibt erhalten.'); tries = 0; data = null; }
        if (!dlg.open) toast('Auswahl noch nicht gespeichert, sie bleibt als Entwurf erhalten.');
      }).then(function () { running = null; });
      return running;
    }
    return savers[key] = { set: function (d) { data = d; setDraft(key, d); status('pending'); clearTimeout(t); t = setTimeout(flush, 1000); }, flush: flush };
  }
  function flushAll() { return Promise.all(Object.keys(savers).map(function (k) { return savers[k].flush(); })); }

  // ---------------------------------------------------------------- Dialog
  // Aufraeumen sofort beim Schliessen (nicht erst im "close"-Ereignis: das kommt verzoegert und wuerde einen gleich
  // wieder geoeffneten Editor leeren). Wartende Auto-Speicherungen und automatische Speicherungen abschliessen, danach die
  // Seite neu zeichnen (onSaved setzt changed).
  function finish() {
    var pend = st ? Object.keys(st.autos || {}).length : 0;
    flushAutos();
    var s = st; st = null;
    dlg.textContent = ''; dlg.classList.remove('wide', 'nudge', 'ged', 'ged-gp'); dlg.onclick = null;
    // abgeschickte Formulare brauchen einen Moment (Pruefung des Kontos); danach neu zeichnen
    Promise.all([flushAll(), new Promise(function (r) { setTimeout(r, pend ? 2500 : 0); })]).then(function () { if (s && s.onDone && s.changed) s.onDone(); });
  }
  function close() { if (!dlg.open) return; finish(); dlg.close(); }
  // Nur Escape am Dialog selbst: Ein abgebrochener Dateidialog (<input type=file>) loest ebenfalls ein 'cancel' aus, das bis
  // hierher hochblubbert. Frueher leerte finish() dann den Editor, der modale Dialog blieb offen und sperrte die Seite.
  dlg.addEventListener('cancel', function (e) { if (e.target === dlg) finish(); });   // Escape
  dlg.addEventListener('close', function () { if (!dlg.open && dlg.childNodes.length) finish(); });
  // Klick neben den Dialog: nur kurz wackeln, nicht schliessen (der Klick muss dort auch begonnen haben)
  var downOut = false;
  function outside(e) { var r = dlg.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; }
  dlg.addEventListener('pointerdown', function (e) { downOut = e.target === dlg && outside(e); });
  dlg.addEventListener('click', function (e) {
    if (e.target.closest('[data-close]')) return close();
    var out = e.target === dlg && downOut && outside(e); downOut = false;
    if (out) { dlg.classList.remove('nudge'); void dlg.offsetWidth; dlg.classList.add('nudge'); }
  });

  async function ensureProfileOf(s) {
    if (s.p.profile) return;
    var rows = await Api.upsert('gp_profiles', [{ id: s.me }]);
    s.p.profile = rows && rows[0] || { id: s.me, visibility: 'friends', tagline: '', pioneer: 'void', mc_server: '' };
    s.changed = true;
  }
  function ensureProfile() { return ensureProfileOf(st); }
  // S: Zustand beim Aufruf (bleibt gueltig, auch wenn der Editor inzwischen geschlossen wurde)
  async function saveProfileOf(S, patch) {
    await ensureProfileOf(S);
    patch.id = S.me; patch.updated_at = new Date().toISOString();
    var rows = await Api.upsert('gp_profiles', [patch]);
    S.p.profile = Object.assign({}, S.p.profile, patch, rows && rows[0]);
    S.changed = true;
  }
  function saveProfile(patch) { return saveProfileOf(st, patch); }

  // Aufbau der Buehne (gp_profiles.layout) und Publikum der Bereiche (gp_profiles.audience): je eine Arbeitskopie fuer alle
  // Bereiche des Editors (Buehne & Reihenfolge, Anzeige der Spiele, Profil & Sichtbarkeit), gespeichert wird automatisch.
  // layout: { tabs, hidden, stats, g: { val: { tiles }, fn: { tiles, mode, win } } }
  function layout() {
    if (!st.lay) {
      var l = JSON.parse(JSON.stringify((st.p.profile && st.p.profile.layout) || {})), r = drafts().layout;
      l.tabs = l.tabs || []; l.hidden = l.hidden || []; if (!('stats' in l)) l.stats = null;
      st.lay = r && r.tabs ? r : l;
      if (r && r.tabs) setTimeout(saveLayout, 0);
    }
    st.lay.g = st.lay.g || {};
    return st.lay;
  }
  function saveLayout() {
    var S = st; if (!S || !S.lay) return;
    var sv = savers.layout && savers.layout.S === S ? savers.layout : Object.assign(autosaver('layout', function (d) {
      return ensureProfileOf(S).then(function () { return Api.upsert('gp_profiles', [{ id: S.me, layout: d, updated_at: new Date().toISOString() }]); });
    }, function (d) { if (S.p.profile) S.p.profile.layout = d; S.changed = true; }), { S: S });
    sv.set(JSON.parse(JSON.stringify(S.lay)));
  }
  function audience() { if (!st.aud) st.aud = Object.assign({}, (st.p.profile && st.p.profile.audience) || {}); return st.aud; }
  function saveAudience() {
    var S = st; if (!S || !S.aud) return;
    var sv = savers.aud && savers.aud.S === S ? savers.aud : Object.assign(autosaver('aud', function (d) { return saveProfileOf(S, { audience: d }); },
      function () { S.changed = true; }), { S: S });
    sv.set(Object.assign({}, S.aud));
  }

  function open(p, onDone, tab) {
    st = { p: JSON.parse(JSON.stringify(p)), me: Api.user.id, changed: false, tab: 'profil', onDone: onDone, autos: {}, segs: {} };
    meId = st.me;
    dlg.classList.add('ged', 'ged-gp');
    var o = st.p.owner || {};
    // Fenster im Stil der Hauptseite: oben Titel, Speicherstand und "Schliessen", links die Bereiche in Gruppen (gelbe
    // Ueberschriften; am Handy eine Auswahlliste oben), rechts der Bereich. Alles speichert sich selbst.
    var G = window.Gaming && window.Gaming.u, headAv = G ? G.avatar(o, 'gh-av').outerHTML.replace('<span ', '<span aria-hidden="true" ') : '<span class="gh-av av" aria-hidden="true">' + esc(o.avatar || '🎮') + '</span>';
    dlg.innerHTML = '<header class="ged-top"><button type="button" class="ged-back" data-close aria-label="Schließen">✕ <span>Schließen</span></button>' +
      '<div class="ged-title"><p class="ged-eyebrow">Gaming-Profil</p><h2 id="gdlgTitle">Einstellungen</h2></div>' +
      '<span class="gdlg-status idle" id="gdlgStatus" role="status" aria-live="polite"></span>' +
      '<div class="ged-who">' + headAv + '<span>' + esc(o.name || '') + '</span></div></header>' +
      '<div class="ged-main"><nav class="ged-nav" aria-label="Bereiche"></nav>' +
      '<div class="ged-pane"><label class="ged-nav-pick"><span>Bereich</span><select class="ged-nav-sel" aria-label="Bereich wählen"></select></label><div class="ged-body" id="gdlgBody"></div></div></div>';
    $('.ged-nav').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); });
    $('.ged-nav-sel').addEventListener('change', function (e) { show(e.target.value); });
    if (!dlg.open) dlg.showModal();
    status('idle');
    show(tab || 'profil');
  }

  // Navigation (links) und Auswahlliste (Handy) nach jedem Wechsel neu: Spiele erscheinen, sobald sie verknuepft sind
  function paintNav() {
    var items = navItems(), cur = st.tab, group = '', nav = $('.ged-nav'), sel = $('.ged-nav-sel');
    var isOn = function (id) { return id === cur || (/^g:/.test(id) && cur.indexOf(id + '/') === 0); };
    nav.innerHTML = items.map(function (t) {
      var g = t[3] !== group ? '<p class="ged-group" aria-hidden="true">' + esc(t[3]) + '</p>' : ''; group = t[3];
      return g + '<button type="button" data-tab="' + t[0] + '" class="' + (isOn(t[0]) ? 'on' : '') + (t[0] === 'add' ? ' nav-add' : '') + '"' + (isOn(t[0]) ? ' aria-current="page"' : '') + '>' +
        '<span class="ti" aria-hidden="true">' + (/^</.test(t[1]) ? t[1] : esc(t[1])) + '</span><span class="tl">' + esc(t[2]) + '</span>' + (t[5] ? '<i class="tc">' + t[5] + '</i>' : '') + '</button>';
    }).join('');
    group = '';
    var html = '';
    items.forEach(function (t) {
      if (t[3] !== group) { html += (group ? '</optgroup>' : '') + '<optgroup label="' + esc(t[3]) + '">'; group = t[3]; }
      html += '<option value="' + t[0] + '"' + (isOn(t[0]) ? ' selected' : '') + '>' + esc((t[0] === 'add' ? '+ ' : '') + t[2].replace(/^[+＋]\s*/, '') + (t[5] ? ' (' + t[5] + ')' : '')) + '</option>';
    });
    sel.innerHTML = html + '</optgroup>';
  }
  function show(tab, opt) {
    if (!st) return;
    if (tab === 'add') { tab = 'konten'; opt = { pick: true }; }
    if (/^g:[a-z]+$/.test(tab) && st.segs[tab]) tab += '/' + st.segs[tab];
    tab = canon(tab);
    flushAutos(); flushAll();
    st.tab = tab;
    var gm = tab.match(/^g:([a-z]+)\/([a-z]+)$/);
    if (gm) st.segs['g:' + gm[1]] = gm[2];
    paintNav();
    var body = $('#gdlgBody'); body.textContent = ''; body.scrollTop = 0;
    body.setAttribute('data-tab', tab);
    st.forms = [];   // Formulare des alten Bereichs sind weg; ihre Eingaben bleiben als Entwurf im Browser
    if (gm) return tabGame(body, gameBy(gm[1]), gm[2]);
    var t = navItems().filter(function (x) { return x[0] === tab; })[0];
    body.innerHTML = '<header class="ed-head"><span class="ed-ic" aria-hidden="true">' + t[1] + '</span><div><p class="ed-step">' + esc(t[3]) + '</p><h3>' + esc(t[2]) + '</h3><p class="muted">' + esc(t[4]) + '</p></div></header><div class="ed-content"></div>';
    var X = window.EditorExtra || {}, c = $('.ed-content', body);
    if (tab === 'profil') tabProfil(c);
    else if (tab === 'buehne') X.reiter(c);
    else if (tab === 'rb' && window.Rueckblicke) Rueckblicke.einstellungen(c);
    else tabKonten(c, opt && opt.pick);
  }

  // ---------------------------------------------------------------- Profil & Freigabe
  async function loadPeople() {
    var r = await Promise.all([
      Api.get('wl_friendships', 'status=eq.accepted&select=requester,addressee'),
      Api.get('wl_profiles', 'select=id,name,avatar,color,avatar_url&id=neq.' + st.me),
      Api.get('wl_groups', 'select=id,name,emoji,color&order=created_at'),
      Api.get('gp_share_people', 'select=person'),
      Api.get('gp_share_groups', 'select=group_id'),
      Api.rpc('wl_my_favs').catch(function () { return []; })
    ]);
    var ids = {}; r[0].forEach(function (f) { ids[f.requester === st.me ? f.addressee : f.requester] = 1; });
    // Favoriten zuerst, dann A-Z
    var fav = function (p) { return (r[5] || []).indexOf(p.id) >= 0; };
    return { friends: r[1].filter(function (p) { return ids[p.id]; }).map(function (p) { p.fav = fav(p); return p; })
        .sort(function (a, b) { return b.fav - a.fav || a.name.localeCompare(b.name, 'de'); }),
      groups: r[2], people: r[3].map(function (x) { return x.person; }), groupSel: r[4].map(function (x) { return x.group_id; }) };
  }
  function tabProfil(body) {
    var pr = st.p.profile || { visibility: 'friends', tagline: '' }, S = st;
    body.innerHTML = '<form class="gform" id="fProfil" data-auto>' +
      '<section class="ecard"><h3>Über dich</h3>' +
      '<label>Spruch unter deinem Namen<input name="tagline" maxlength="120" value="' + esc(pr.tagline) + '" placeholder="z. B. Ranked-Grinder, Fabrikplaner, Pokémon-Sammler"></label>' +
      '<p class="muted small">Den Lieblingsagenten wählst du jetzt bei <button type="button" class="link-btn" data-goto="g:valorant/skins">Valorant → Skins</button>.</p></section>' +
      '<section class="ecard"><fieldset class="vis"><legend>Wer darf dein Gaming-Profil sehen?</legend>' +
      [['private', 'Nur ich', 'Niemand außer dir.'], ['friends', 'Alle Freunde', 'Alle Freunde aus der Wunschliste mit der Stufe „Freund“ (nicht „Bekannt“).'], ['custom', 'Ausgewählte', 'Nur die Personen und Gruppen, die du unten auswählst, und wer über deinen Link kommt.']]
        .map(function (v) { return '<label class="radio"><input type="radio" name="visibility" value="' + v[0] + '"' + (pr.visibility === v[0] ? ' checked' : '') + '><span><b>' + v[1] + '</b><small>' + v[2] + '</small></span></label>'; }).join('') +
      '<div class="pick-who" hidden><p class="muted">Lädt Freunde und Gruppen …</p></div></fieldset>' +
      '<p class="muted small">Freunde und Gruppen verwaltest du in der <a href="../wunschliste/?seite=freunde">Wunschliste</a>; sie gelten hier genauso. Was Bekannte und alle mit öffentlichem Profil sehen, stellst du weiter unten ein.</p></section>' +
      '<p class="msg" hidden></p>' +
      '<div class="dlg-actions start"><button class="btn" type="submit">Speichern</button><button class="btn ghost" type="button" id="btnLink" title="Teilen-Link und QR-Code für dein Profil">🔗 Link & QR-Code</button></div></form>' +
      '<div class="ed-sub" data-oeff></div>';
    var f = $('#fProfil'), who = $('.pick-who', f), people = null;
    var draft = keepDraft(f, 'profil', function () { show('profil'); });
    function paintWho() { who.hidden = f.querySelector('input[name="visibility"]:checked').value !== 'custom'; }
    f.addEventListener('change', function (e) { if (e.target.name === 'visibility') paintWho(); });
    paintWho();
    loadPeople().then(function (d) {
      people = d;
      who.innerHTML = (d.groups.length ? '<p class="small"><b>Gruppen</b></p><div class="pick-list">' + d.groups.map(function (g) {
        return '<label class="pick"><input type="checkbox" name="groups" value="' + g.id + '"' + (d.groupSel.indexOf(g.id) >= 0 ? ' checked' : '') + '><span>' + esc(g.emoji) + ' ' + esc(g.name) + '</span></label>'; }).join('') + '</div>' : '') +
        '<p class="small"><b>Personen</b></p>' + (d.friends.length ? '<div class="pick-list">' + d.friends.map(function (p) {
          return '<label class="pick"><input type="checkbox" name="people" value="' + p.id + '"' + (d.people.indexOf(p.id) >= 0 ? ' checked' : '') + '><span>' + (window.Gaming ? window.Gaming.u.avatar(p).outerHTML : '') + ' ' + (p.fav ? '★ ' : '') + esc(p.name) + '</span></label>'; }).join('') + '</div>'
          : '<p class="muted">Noch keine Freunde. Füge sie in der Wunschliste hinzu oder teile deinen Link.</p>');
      draft.more(); paintWho();
    }).catch(function (e) { who.innerHTML = '<p class="msg err">' + esc(errText(e)) + '</p>'; });
    $('#btnLink', f).addEventListener('click', function () { share(); });
    $('[data-goto]', f).addEventListener('click', function (e) { show(e.currentTarget.dataset.goto); });
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var msg = $('.msg', f), btn = $('button[type="submit"]', f);
      try {
        await busy(btn, async function () {
          var vis = f.querySelector('input[name="visibility"]:checked').value;
          var groups = $$('input[name="groups"]:checked', f).map(function (x) { return x.value; });
          var ppl = people ? $$('input[name="people"]:checked', f).map(function (x) { return x.value; }) : null;
          await saveProfileOf(S, { tagline: f.tagline.value.trim().slice(0, 120) });
          await Api.rpc('gp_set_shares', { p_visibility: vis, p_groups: vis === 'custom' ? groups : [], p_people: vis === 'custom' ? ppl : null });
          S.p.profile.visibility = vis;
        });
        draft.saved();
        msg.className = 'msg ok'; msg.textContent = 'Gespeichert.'; msg.hidden = false;
      } catch (err) { msg.className = 'msg err'; msg.textContent = errText(err); msg.hidden = false; }
    });
    // Oeffentliches Profil, wer welchen Bereich sieht, Freunde & Bekannte, Kreise (editor-extra.js)
    if (window.EditorExtra && EditorExtra.oeffentlich) EditorExtra.oeffentlich($('[data-oeff]', body));
  }

  // ---------------------------------------------------------------- Konten
  // Je Anbieter bis zu 5 Konten (Zweitkonten heissen <art>-2 ... <art>-5), je Konto ein eigener Name ("Smurf"), wer es sieht
  // und ob es im oeffentlichen Profil ungekuerzt erscheint. Verknuepfte Anbieter stehen oben, weitere kommen ueber die Auswahl.
  // Gespeicherte Konten speichern Aenderungen selbst; ein neues Konto wird mit "Verknuepfen" geprueft und angelegt.
  function tabKonten(body, pickOpen) {
    var GA = window.GAccounts;
    // Anbieter-Auswahl: Kacheln in drei Gruppen mit Suche (statt eines langen Auswahlmenues)
    var GROUPS = [['Spiele', ['valorant', 'epic', 'lol', 'minecraft', 'hoyoverse', 'roblox']],
      ['Plattformen & Launcher', ['steam', 'battlenet', 'ea', 'ubisoft', 'gog', 'rockstar', 'xbox', 'playstation', 'nintendo']],
      ['Community & Kanäle', ['discord', 'twitch', 'youtube', 'kick', 'tiktok', 'instagram', 'x', 'reddit', 'snapchat', 'spotify']]];
    var listed = [].concat.apply([], GROUPS.map(function (g) { return g[1]; }));
    GA.KINDS.forEach(function (k) { if (listed.indexOf(k.key) < 0) GROUPS[2][1].push(k.key); });
    body.innerHTML = '<details class="ed-help"><summary>Wie funktioniert das?</summary><p>Konten mit ✓ werden beim Verknüpfen geprüft und liefern Live-Daten (Rang, Siege, Spielzeit, Mitglieder). Verknüpfte Spiele bekommen links unter „Spiele“ einen eigenen Bereich mit Konto, Skins und Anzeige. Bei Spielen wie Valorant kannst du die Spielzeit eintragen (z. B. „Total Playtime“ von tracker.gg), sie zählt in der Statistik mit. Je Anbieter gehen bis zu ' + GA.MAX_PER_KIND + ' Konten, z. B. ein Zweitkonto. Bei „Wer sieht das?“ legst du je Konto fest, ob es öffentlich, für Bekannte, Freunde, einen Kreis oder nur dich sichtbar ist. Im öffentlichen Profil werden Spielernamen gekürzt (empfohlen). Änderungen an verknüpften Konten speichern sich selbst.</p></details>' +
      '<div class="acc-add"><button type="button" class="btn small" data-addacc aria-expanded="false" aria-controls="accPick">+ Konto verknüpfen</button>' +
      '<div class="acc-pick" id="accPick" hidden><input type="search" class="acc-q" placeholder="Anbieter suchen, z. B. Epic oder Twitch" aria-label="Anbieter suchen"><div class="acc-pick-groups"></div></div></div>' +
      '<div class="acc-edit-list"></div>';
    var pick = $('.acc-pick', body), pq = $('.acc-q', body), addBtn = $('[data-addacc]', body), ed = null;
    function paintPick() {
      var q = pq.value.trim().toLowerCase();
      $('.acc-pick-groups', body).innerHTML = GROUPS.map(function (g) {
        var ks = g[1].map(function (key) { return GA.BY[key]; }).filter(function (k) { return k && (!q || k.name.toLowerCase().indexOf(q) >= 0 || k.key.indexOf(q) >= 0 || (k.game && k.game.toLowerCase().indexOf(q) >= 0)); });
        if (!ks.length) return '';
        return '<div class="acc-pick-g"><p class="gt-group">' + esc(g[0]) + '</p><div class="acc-tiles">' + ks.map(function (k) {
          var n = ed ? ed.mine(k.key).length : 0;
          return '<button type="button" class="acc-tile' + (n ? ' has' : '') + '" data-kind="' + k.key + '"' + (n >= GA.MAX_PER_KIND ? ' disabled' : '') + '><span class="acc-badge" style="--c:' + k.color + '">' + esc(k.short) + '</span>' +
            '<span class="at-t"><b>' + esc(k.game ? k.game + ' (' + k.name + ')' : k.name) + '</b><small>' + (n ? '✓ ' + n + ' verknüpft' : k.live ? 'mit Live-Daten' : 'Profil-Link') + '</small></span></button>'; }).join('') + '</div></div>';
      }).join('') || '<p class="muted">Kein Anbieter mit diesem Namen.</p>';
    }
    function setPick(open) { pick.hidden = !open; addBtn.setAttribute('aria-expanded', String(open)); addBtn.textContent = open ? 'Auswahl schließen' : '+ Konto verknüpfen'; if (open) { pq.value = ''; paintPick(); pq.focus(); } }
    addBtn.addEventListener('click', function () { setPick(pick.hidden); });
    pq.addEventListener('input', paintPick);
    pick.addEventListener('click', function (e) {
      var t = e.target.closest('.acc-tile'); if (!t || t.disabled) return;
      if (!ed.add(t.dataset.kind)) { toast('Höchstens ' + GA.MAX_PER_KIND + ' Konten je Anbieter.'); return; }
      setPick(false);
    });
    ed = accEditor($('.acc-edit-list', body), GA.KINDS.map(function (k) { return k.key; }), { onEmpty: function () { setPick(true); }, onChange: function () { paintNav(); if (!pick.hidden) paintPick(); } });
    if (pickOpen) setPick(true);
  }
  // Konten einer oder mehrerer Arten als Zeilen bearbeiten (Alle Konten und "Konto & Stats" der Spiele).
  // opt.game: Bereich eines Spiels (ohne Konto steht gleich eine leere Zeile da); opt.onChange nach Speichern/Entfernen
  function accEditor(box, keys, opt) {
    var GA = window.GAccounts, extra = {};
    // Anzeigename fuer "Wer sieht das?" in der zugeklappten Zeile
    function audName(v) {
      if (/^circle:/.test(v)) { var c = (st.circles || []).filter(function (x) { return 'circle:' + x.id === v; })[0]; return c ? c.emoji + ' ' + c.name : 'Kreis'; }
      var a = AUD.filter(function (x) { return x[0] === v; })[0]; return a ? a[1] : 'Freunde';
    }
    function mine(key) { return GA.order((st.p.accounts || []).filter(function (a) { return GA.base(a.kind) === key; }), layout()); }
    // Hauptkonto und Reihenfolge (layout.acc); das erste Konto ist das Hauptkonto und steht auf der Karte vorn
    function move(key, kind, to) {
      var l = mine(key).map(function (a) { return a.kind; }), i = l.indexOf(kind); if (i < 0) return;
      l.splice(i, 1); l.splice(Math.max(0, Math.min(l.length, to)), 0, kind);
      var lay = layout(); lay.acc = lay.acc || {}; lay.acc[key] = l; saveLayout(); paint(); changed();
    }
    function freeKind(key) { extra[key] = extra[key] || []; for (var i = 1; i <= GA.MAX_PER_KIND; i++) { var kk = i === 1 ? key : key + '-' + i; if (!(st.p.accounts || []).some(function (a) { return a.kind === kk; }) && extra[key].indexOf(kk) < 0) return kk; } return ''; }
    function add(key) {
      var kk = freeKind(key); if (!kk) return '';
      extra[key].push(kk); paint();
      var f = box.querySelector('form[data-kind="' + kk + '"] input[name="handle"]'); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); }
      return kk;
    }
    function changed() { if (opt.onChange) opt.onChange(); }
    function paint() {
      box.textContent = '';
      GA.KINDS.forEach(function (k, ki) {
        if (keys.indexOf(k.key) < 0) return;
        extra[k.key] = extra[k.key] || [];
        var have = mine(k.key), rows = have.map(function (a) { return { kind: a.kind, a: a }; }).concat(extra[k.key].map(function (kk) { return { kind: kk, a: null }; }));
        if (!rows.length) return;
        var sec = document.createElement('section'); sec.className = 'acc-group'; sec.style.setProperty('--c', k.color);
        sec.innerHTML = '<div class="acc-edit-head"><span class="acc-badge" style="--c:' + k.color + '">' + esc(k.short) + '</span><b>' + esc(k.game && !opt.game ? k.game + ' (' + k.name + ')' : k.name) + '</b>' + (k.live ? '<span class="live" title="wird geprüft, mit Live-Daten">✓</span>' : '') +
          (rows.length < GA.MAX_PER_KIND ? '<button type="button" class="link-btn" data-more>+ weiteres Konto</button>' : '') + '</div>' + (k.hint ? '<p class="muted small">' + esc(k.hint) + '</p>' : '');
        rows.forEach(function (r, i) {
          var row = accRow(k, ki, r.kind, r.a);
          // mehrere gespeicherte Konten: Hauptkonto markieren und Reihenfolge aendern (wie der Umschalter auf der Karte)
          if (r.a && have.length > 1) {
            var bar = document.createElement('div'); bar.className = 'acc-order';
            bar.innerHTML = (i === 0 ? '<span class="acc-main">★ Hauptkonto</span>' : '<span class="muted small">' + (i + 1) + '. Konto</span><button type="button" class="link-btn" data-main>Als Hauptkonto</button>') +
              '<span class="acc-arrows"><button type="button" class="icon-btn" data-up aria-label="Nach oben"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
              '<button type="button" class="icon-btn" data-down aria-label="Nach unten"' + (i >= have.length - 1 ? ' disabled' : '') + '>↓</button></span>';
            bar.addEventListener('click', function (e) {
              var b = e.target.closest('button'); if (!b || b.disabled) return;
              move(k.key, r.kind, b.hasAttribute('data-main') ? 0 : b.hasAttribute('data-up') ? i - 1 : i + 1);
            });
            row.insertBefore(bar, row.firstChild);
          }
          sec.appendChild(row);
        });
        var more = $('[data-more]', sec);
        if (more) more.addEventListener('click', function () { add(k.key); });
        box.appendChild(sec);
      });
      if (!box.children.length) {
        if (opt.game) { var kk = freeKind(keys[0]); if (kk) { extra[keys[0]].push(kk); return paint(); } }
        box.innerHTML = '<p class="muted">Noch keine Konten. Wähle oben einen Anbieter.</p>'; if (opt.onEmpty) opt.onEmpty();
      }
    }
    function accRow(k, ki, kind, a) {
      var row = document.createElement('form'), x = (a && a.extra) || {};
      row.className = 'acc-edit' + (a ? ' set' + (opt.game ? '' : ' collapsed') : ''); row.noValidate = true; row.setAttribute('data-kind', kind);
      if (a) row.setAttribute('data-auto', '');   // gespeicherte Konten speichern Aenderungen selbst
      // Unter "Alle Konten" erscheinen gespeicherte Konten zugeklappt als eine Zeile (Name, eigener Name, wer es sieht)
      var aud = a ? (a.in_sidebar === false ? 'me' : a.audience) : 'friends';
      row.innerHTML = (a && !opt.game ? '<button type="button" class="acc-sum" aria-expanded="false"><span class="as-h">' + esc(a.handle) + '</span>' + (x.label ? '<span class="as-l">' + esc(x.label) + '</span>' : '') +
          (x.hours != null && x.hours !== '' ? '<span class="as-l">' + esc(String(x.hours).replace('.', ',')) + ' Std</span>' : '') +
          '<span class="as-aud" data-aud="' + esc(aud) + '">' + esc(audName(aud)) + '</span><span class="as-chev" aria-hidden="true">Bearbeiten</span></button>' : '') +
        '<div class="acc-edit-row"><input name="handle" aria-label="' + esc(k.label) + '" placeholder="' + esc(k.placeholder) + '" value="' + esc(a ? a.handle : '') + '" autocomplete="off" spellcheck="false">' +
        (k.regions ? '<select name="region" aria-label="Region">' + k.regions.map(function (r) { return '<option value="' + r[0] + '"' + (x.region === r[0] ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select>' : '') +
        (k.games ? '<select name="game" aria-label="Spiel">' + k.games.map(function (g) { return '<option value="' + g[0] + '"' + (x.game === g[0] ? ' selected' : '') + '>' + g[1] + '</option>'; }).join('') + '</select>' : '') +
        '<input name="label" class="acc-label" maxlength="24" placeholder="' + (GA.slot(kind) > 1 ? 'z. B. Smurf, Zweitkonto' : 'Name (optional)') + '" aria-label="Eigener Name für dieses Konto" value="' + esc(x.label || '') + '">' +
        (k.hours ? '<input name="hours" class="acc-hours" inputmode="decimal" maxlength="9" placeholder="Spielzeit (Std)" aria-label="Spielzeit in Stunden (optional)" title="' +
          (k.key === 'valorant' ? 'Gesamtspielzeit, z. B. „Total Playtime“ von tracker.gg. Leer lassen: Schätzung aus den gespeicherten Spielen.' : 'Gesamtspielzeit in Stunden, zählt in der Statistik mit.') +
          '" value="' + esc(x.hours != null ? String(x.hours).replace('.', ',') : '') + '">' : '') + '</div>' +
        '<div class="acc-edit-row"><label class="aud-l"><span class="muted small">Wer sieht das?</span>' + audSel('audience', aud) + '</label>' +
        '<label class="pick small" title="Nicht empfohlen: vollständige Spielernamen lassen sich leicht weitergeben"><input type="checkbox" name="public_full"' + (a && a.public_full ? ' checked' : '') + '><span>Öffentlich ungekürzt zeigen</span></label>' +
        '<button class="btn small" type="submit">' + (a ? 'Speichern' : 'Verknüpfen') + '</button>' +
        '<button class="link-btn danger-text" type="button" data-act="del">' + (a ? 'Entfernen' : 'Verwerfen') + '</button></div><p class="msg" hidden></p>';
      var draft = keepDraft(row, 'acc:' + kind, function () { show(st.tab); });
      var sum = $('.acc-sum', row);
      if (sum) {
        if ($('.draft-note', row)) row.classList.remove('collapsed');   // nicht gespeicherte Eingaben: gleich offen zeigen
        var syncSum = function () { var open = !row.classList.contains('collapsed'); sum.setAttribute('aria-expanded', String(open)); $('.as-chev', sum).textContent = open ? 'Zuklappen' : 'Bearbeiten'; };
        sum.addEventListener('click', function () { row.classList.toggle('collapsed'); syncSum(); if (!row.classList.contains('collapsed')) row.handle.focus(); });
        syncSum();
      }
      row.addEventListener('submit', function (e) {
        e.preventDefault();
        saveAccount(k, row, kind, ki * 10 + GA.slot(kind), draft).then(function (ok) {
          if (!ok) return;
          extra[k.key] = (extra[k.key] || []).filter(function (z) { return z !== kind; });
          if (!a) { paint(); var m = box.querySelector('form[data-kind="' + kind + '"] .msg'), om = $('.msg', row); if (m && om && !om.hidden) { m.className = om.className; m.textContent = om.textContent; m.hidden = false; } }
          changed();
        });
      });
      $('[data-act="del"]', row).addEventListener('click', async function (e) {
        var del = e.currentTarget, S = st;
        if (!a) { extra[k.key] = extra[k.key].filter(function (z) { return z !== kind; }); setDraft('acc:' + kind, null); paint(); return; }
        if (!window.confirm(k.name + '-Konto „' + a.handle + '“ entfernen?')) return;
        try {
          await busy(del, function () { return Api.remove('gp_accounts', 'owner=eq.' + S.me + '&kind=eq.' + encodeURIComponent(kind)); });
          setDraft('acc:' + kind, null);
          S.p.accounts = S.p.accounts.filter(function (z) { return z.kind !== kind; }); S.changed = true;
          if (st === S) { st.forms = (st.forms || []).filter(function (r) { return r.f !== row; }); if (st.autos) delete st.autos['acc:' + kind]; paint(); changed(); }
          toast(k.name + ' entfernt');
        } catch (err) { var m = $('.msg', row); m.className = 'msg err'; m.textContent = errText(err); m.hidden = false; }
      });
      return row;
    }
    // Entwuerfe von Zeilen, die noch nicht gespeichert waren, wieder oeffnen
    Object.keys(drafts()).forEach(function (d) { var m = d.match(/^acc:([a-z]+)(-[2-5])?$/); if (m && GA.BY[m[1]] && keys.indexOf(m[1]) >= 0 && !(st.p.accounts || []).some(function (a) { return a.kind === m[1] + (m[2] || ''); })) { extra[m[1]] = extra[m[1]] || []; if (extra[m[1]].indexOf(m[1] + (m[2] || '')) < 0) extra[m[1]].push(m[1] + (m[2] || '')); } });
    paint();
    var S0 = st;
    circles().then(function (cs) { if (cs.length && st === S0 && box.isConnected) $$('select.aud', box).forEach(function (s) { var v = s.value, n = document.createElement('div'); n.innerHTML = audSel(s.name, v); s.replaceWith(n.firstChild); }); });
    return { mine: mine, add: add, paint: paint };
  }
  // Konto pruefen (Konten mit Live-Daten, nur wenn Name oder Region neu sind) und speichern. Rueckgabe: true = gespeichert
  async function saveAccount(k, row, kind, sort, draft) {
    var S = st, msg = $('.msg', row), btn = $('button[type="submit"]', row), raw = row.handle.value;
    var say = function (cls, t) { msg.className = 'msg ' + cls; msg.textContent = t; msg.hidden = false; };
    var handle = k.check(raw);
    if (!handle) { say('err', raw.trim() ? 'Bitte so eingeben: ' + k.placeholder : 'Bitte ' + k.label + ' eintragen.'); return false; }
    var extra = {};
    if (row.region) extra.region = row.region.value;
    if (row.game) extra.game = row.game.value;
    if (row.label.value.trim()) extra.label = row.label.value.trim().slice(0, 24);
    if (row.hours && row.hours.value.trim()) {
      // "1.234,5" und "629,5" wie im Deutschen, "629.5" als Dezimalzahl, "1.234" als Tausender
      var hv = row.hours.value.trim().replace(/\s|std\.?|hrs?|h$/gi, '');
      hv = /,/.test(hv) || /^\d{1,3}(\.\d{3})+$/.test(hv) ? hv.replace(/\./g, '').replace(',', '.') : hv;
      var h = +hv;
      if (!(h >= 0 && h < 1e6)) { say('err', 'Die Spielzeit bitte als Zahl in Stunden, z. B. 629.'); return false; }
      extra.hours = Math.round(h * 10) / 10;
    }
    var aud = row.audience.value, before = (S.p.accounts || []).filter(function (x) { return x.kind === kind; })[0];
    var same = before && before.handle === handle && String((before.extra || {}).region || '') === String(extra.region || '');
    try {
      await busy(btn, async function () {
        var checked = before ? before.checked_at || null : null;
        if (k.live && !same && (k.key !== 'discord' || k.invite(handle))) {
          var r = await Api.fn('gp-sync', { action: 'check', kind: kind, handle: handle, extra: extra });
          if (!r || !r.ok) throw { code: (r && r.error) || 'failed' };
          checked = r.unchecked ? null : new Date().toISOString();
          if (r.private) say('warn', 'Konto gespeichert, aber deine Fortnite-Statistik ist nicht öffentlich. ' + FN_PRIVATE);
          else if (r.data) {
            var d = r.data, found = d.riotId || d.name || d.code || handle;
            say('ok', 'Gefunden: ' + found + (d.rank ? ' · ' + d.rank.name : '') + (d.members ? ' · ' + d.members + ' Mitglieder' : ''));
          } else if (r.unchecked) say('ok', 'Gespeichert (ohne Prüfung, Live-Daten sind noch nicht eingerichtet).');
        }
        await ensureProfileOf(S);
        var rows = await Api.upsert('gp_accounts?on_conflict=owner,kind', [{ owner: S.me, kind: kind, handle: handle, extra: extra, in_sidebar: aud !== 'me', audience: aud === 'me' ? 'me' : aud,
          public_full: row.public_full.checked, sort: sort, checked_at: checked }]);
        var a = rows && rows[0];
        S.p.accounts = (S.p.accounts || []).filter(function (x) { return x.kind !== kind; }).concat(a ? [a] : []);
        S.changed = true;
      });
      row.handle.value = handle; row.classList.add('set'); draft.saved(); btn.textContent = 'Speichern';
      if (msg.hidden || !/^Gefunden|^Gespeichert|^Konto gespeichert/.test(msg.textContent)) say('ok', 'Gespeichert.');
      return true;
    } catch (err) { say('err', errText(err)); return false; }
  }

  // ---------------------------------------------------------------- Spiele: Kopf (Logo, Name, Stand) und Segmente
  var FN_PRIVATE = 'So schaltest du sie frei: In Fortnite Einstellungen (Zahnrad) → „Konto und Privatsphäre“ → „Auf der Karriere-Bestenliste anzeigen“ auf „An“ stellen (in älteren Versionen „Spielstatistiken öffentlich“). Danach hier „Jetzt aktualisieren“.';
  var LIVE_ERR = {
    fn_private: 'Deine Fortnite-Statistik ist nicht öffentlich. ' + FN_PRIVATE,
    not_found: 'Unter diesem Namen wurde nichts gefunden. Stimmt die Schreibweise (wie im Spiel angezeigt)?',
    not_configured: 'Die Live-Daten für dieses Spiel sind auf dem Server noch nicht eingerichtet. Konto, Skins und Anzeige funktionieren trotzdem.',
    rate_limited: 'Die Schnittstelle ist gerade ausgelastet. Bitte in ein paar Minuten nochmal.', timeout: 'Der Dienst hat nicht rechtzeitig geantwortet. Bitte später nochmal.',
    network: 'Der Dienst war nicht erreichbar. Bitte später nochmal.', upstream_denied: 'Der Dienst hat die Abfrage abgelehnt (Schlüssel prüfen).', bad_handle: 'Der Name hat nicht das erwartete Format.'
  };
  function tabGame(body, g, seg) {
    var GA = window.GAccounts, k = GA.BY[g.kinds[0]] || {};
    body.innerHTML = '<header class="ed-head gh-game"><span class="ed-ic gh-logo" aria-hidden="true">' + badgeOf(g) + '</span><div><p class="ed-step">Spiele</p><h3>' + esc(g.name) + '</h3><p class="muted gh-when"></p></div></header>' +
      '<div class="seg ged-segs" role="tablist" aria-label="' + esc(g.name) + '">' + segsOf(g).map(function (s) {
        return '<button type="button" role="tab" data-seg="' + s + '" aria-selected="' + (s === seg) + '"' + (s === seg ? ' class="on"' : '') + '>' + esc(s === 'skins' ? g.skins : SEGS[s]) + '</button>'; }).join('') + '</div>' +
      '<div class="ed-content"></div>';
    function when() {
      var accs = accsOf(g), c = st.p.cache || {}, last = '';
      accs.forEach(function (a) { var x = c[a.kind]; if (x && x.fetched_at && (!last || x.fetched_at > last)) last = x.fetched_at; });
      $('.gh-when', body).textContent = !accs.length ? 'Noch kein Konto verknüpft' : !k.live ? (k.game || k.name) + ': ohne Live-Daten (Link zum Profil)' : last ? 'Zuletzt geladen ' + ago(last) : 'Live-Daten noch nicht geladen';
    }
    when();
    $('.ged-segs', body).addEventListener('click', function (e) { var b = e.target.closest('[data-seg]'); if (b && b.dataset.seg !== seg) show('g:' + g.key + '/' + b.dataset.seg); });
    var c = $('.ed-content', body);
    if (seg === 'konto') return segKonto(c, g, when);
    if (seg === 'anzeige') return segAnzeige(c, g);
    ({ valorant: segValSkins, fortnite: tabFortnite, minecraft: tabMinecraft, steam: tabSteam })[g.key](c);
  }
  // Konto & Stats: Konten des Spiels (Name, Region, eigener Name, wer es sieht) und der Stand der Live-Daten mit Aktualisieren
  function segKonto(c, g, when) {
    var GA = window.GAccounts, k = GA.BY[g.kinds[0]] || {};
    c.innerHTML = '<div class="acc-edit-list"></div>' +
      (k.live ? '<section class="ecard live-card"><h3>Live-Daten</h3><div class="live-rows"></div>' +
        '<div class="dlg-actions start"><button type="button" class="btn ghost small" data-refresh>↻ Jetzt aktualisieren</button><span class="muted small">höchstens alle 5 Minuten</span></div>' +
        (g.key === 'fortnite' ? '<p class="muted small fn-credit">Daten: <a href="https://fortnite-api.com" target="_blank" rel="noopener">Fortnite-API</a> (inoffiziell, nicht mit Epic Games verbunden).</p>' : '') + '</section>' : '') +
      (g.stage ? '' : '<section class="ecard"><h3>Auf der Bühne</h3><p class="muted">' + esc(g.name) + ' hat keinen eigenen Live-Reiter. Unter „Bühne & Reihenfolge“ machst du es mit einem Klick zum Reiter, mit Spielzeit, eigenen Zahlen und Errungenschaften.</p><div class="dlg-actions start"><button type="button" class="btn ghost small" data-go="buehne">Bühne & Reihenfolge öffnen</button></div></section>');
    var go = $('[data-go]', c); if (go) go.addEventListener('click', function () { show('buehne'); });
    var rows = $('.live-rows', c);
    function paintLive() {
      if (!rows) return;
      var accs = accsOf(g), cache = st.p.cache || {};
      rows.innerHTML = accs.length ? accs.map(function (a) {
        var x = cache[a.kind] || {}, d = x.data, e = x.error, lab = GA.label(a);
        var line = e ? '<p class="msg ' + (e === 'fn_private' || e === 'not_configured' ? 'warn' : 'err') + '">' + esc(LIVE_ERR[e] || errText({ code: e })) + '</p>'
          : d ? '<span class="lr-sum">' + esc(GA.summary(a, d)) + '</span>' : '<span class="muted">Noch nicht geladen. Tipp auf „Jetzt aktualisieren“.</span>';
        return '<div class="live-row"><div class="lr-head"><b>' + esc(a.handle) + '</b>' + (lab ? '<span class="as-l">' + esc(lab) + '</span>' : '') +
          '<span class="muted small">' + esc(x.fetched_at ? 'Stand ' + ago(x.fetched_at) : '') + '</span></div>' + line + '</div>';
      }).join('') : '<p class="muted">Verknüpfe oben dein Konto, dann erscheinen hier Stand und Hinweise der Live-Daten.</p>';
    }
    accEditor($('.acc-edit-list', c), g.kinds, { game: g, onChange: function () { paintNav(); paintLive(); when(); } });
    paintLive();
    var rb = $('[data-refresh]', c);
    if (rb) rb.addEventListener('click', async function () {
      var S = st;
      if (!accsOf(g).length) { toast('Erst ein Konto verknüpfen.'); return; }
      try {
        flushAutos();
        var r = await busy(rb, function () { return Api.fn('gp-sync', { action: 'refresh', owner: S.me, force: true }); });
        if (r && r.error) throw { code: r.error };
        if (r && r.cache) { S.p.cache = r.cache; S.changed = true; }
        if (st !== S) return;
        paintLive(); when();
        toast((r && r.updated || []).length ? 'Live-Daten aktualisiert' : 'Schon aktuell (höchstens alle 5 Minuten neu)');
      } catch (err) { toast(errText(err)); }
    });
  }
  // Anzeige: Reiter auf der Buehne, wer den Bereich sieht, welche Kacheln (Valorant, Fortnite) und die Startansicht (Fortnite)
  var TILES = {
    val: [['time', 'Spielzeit'], ['kd', 'K/D'], ['win', 'Siegquote'], ['hs', 'Kopftreffer'], ['adr', 'Schaden / Runde']],
    fn: [['wins', 'Siege'], ['winrate', 'Siegquote'], ['kd', 'K/D'], ['kills', 'Kills'], ['matches', 'Matches'], ['top', 'Top 10 / Top 25'], ['time', 'Spielzeit'], ['bp', 'Battle-Pass-Stufe']]
  };
  var AUD_DESC = { val: 'Rang, Statistik, Skins und Lieblingsagent', fn: 'Siege, K/D, Spielzeit und deine Skins', steam: 'Spielzeiten, Bibliothek und Lieblingsspiele', mc: 'Skins und Lieblingsserver' };
  function segAnzeige(c, g) {
    if (!g.stage) {
      c.innerHTML = '<section class="ecard"><h3>Auf der Bühne</h3><p class="muted">' + esc(g.name) + ' hat keinen eigenen Live-Reiter. Unter „Bühne & Reihenfolge“ → „Deine Spiele als Reiter“ machst du es mit einem Klick zum Reiter; dort trägst du auch Spielzeit, eigene Zahlen und Errungenschaften ein. Wer das Konto sieht, stellst du unter „Konto & Stats“ ein.</p>' +
        '<div class="dlg-actions start"><button type="button" class="btn ghost small" data-go>Bühne & Reihenfolge öffnen</button></div></section>';
      $('[data-go]', c).addEventListener('click', function () { show('buehne'); });
      return;
    }
    var lay = layout(), aud = audience(), key = g.stage, cfg = lay.g[key] || {}, tiles = TILES[key];
    c.innerHTML = '<section class="ecard"><h3>Auf der Bühne</h3>' +
      '<label class="pick"><input type="checkbox" data-show' + (lay.hidden.indexOf(key) < 0 ? ' checked' : '') + '><span>Reiter „' + esc(g.name) + '“ auf der Bühne zeigen</span></label>' +
      '<label class="aud-row"><span><b>Wer sieht ' + esc(g.name) + '?</b><small class="muted">' + esc(AUD_DESC[key] || '') + '</small></span>' + audSel('aud', aud[key] || 'friends', 'Wer sieht ' + g.name + '?') + '</label>' +
      '<p class="muted small">Die Reihenfolge der Reiter änderst du unter <button type="button" class="link-btn" data-go>Bühne & Reihenfolge</button>.</p></section>' +
      (tiles ? '<section class="ecard"><h3>Kacheln</h3><p class="muted">Welche Zahlen ' + esc(g.name) + ' im Überblick zeigt (nur Kacheln mit Daten erscheinen).</p><div class="pick-list tile-pick">' +
        tiles.map(function (t) { return '<label class="pick"><input type="checkbox" value="' + t[0] + '"' + (!cfg.tiles || cfg.tiles.indexOf(t[0]) >= 0 ? ' checked' : '') + '><span>' + esc(t[1]) + '</span></label>'; }).join('') + '</div></section>' : '') +
      (key === 'fn' ? '<section class="ecard"><h3>Startansicht</h3><p class="muted">So öffnet sich Fortnite auf der Bühne; Besucher können umschalten.</p><div class="row2">' +
        '<label>Modus<select data-cfg="mode">' + [['overall', 'Gesamt'], ['solo', 'Solo'], ['duo', 'Duo'], ['squad', 'Squad']].map(function (o) { return '<option value="' + o[0] + '"' + ((cfg.mode || 'overall') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
        '<label>Zeitraum<select data-cfg="win">' + [['season', 'Aktuelle Saison'], ['lifetime', 'Gesamt (alle Saisons)']].map(function (o) { return '<option value="' + o[0] + '"' + ((cfg.win || 'lifetime') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div></section>' : '');
    $$('[data-go]', c).forEach(function (b) { b.addEventListener('click', function () { show('buehne'); }); });
    $('[data-show]', c).addEventListener('change', function (e) {
      lay.hidden = lay.hidden.filter(function (x) { return x !== key; }); if (!e.target.checked) lay.hidden.push(key);
      saveLayout();
    });
    function audChange(e) { if (!e.target.matches('select.aud')) return; aud[key] = e.target.value; saveAudience(); }
    c.addEventListener('change', audChange);
    var tp = $('.tile-pick', c);
    if (tp) tp.addEventListener('change', function () {
      var on = $$('input:checked', tp).map(function (x) { return x.value; });
      cfg.tiles = on.length === tiles.length ? undefined : on; lay.g[key] = cfg; saveLayout();
    });
    $$('[data-cfg]', c).forEach(function (s) { s.addEventListener('change', function () { cfg[s.dataset.cfg] = s.value; lay.g[key] = cfg; saveLayout(); }); });
    var S0 = st;
    circles().then(function (cs) { if (cs.length && st === S0 && c.isConnected) $$('select.aud', c).forEach(function (s) { var n = document.createElement('div'); n.innerHTML = audSel(s.name, s.value, s.getAttribute('aria-label')); s.replaceWith(n.firstChild); }); });
  }
  // Valorant-Skins: Lieblingsagent (Figur auf der Buehne) und die Auswahl aus Skins, Bundles und Battlepaessen
  function segValSkins(c) {
    var S = st, cur = (S.p.profile && S.p.profile.val_agent) || '';
    c.innerHTML = '<section class="ecard agent-card"><h3>Lieblingsagent</h3><p class="muted">Steht als Figur auf der Valorant-Bühne. Speichert sich selbst.</p>' +
      '<select class="agent-sel" aria-label="Lieblingsagent"><option value="">KAY/O (Standard)</option>' + (cur ? '<option value="' + esc(cur) + '" selected>…</option>' : '') + '</select></section>' +
      '<section class="ecard pc-card"><h3>Playercard</h3><p class="muted">Steht als Banner über deinem Agenten. Ohne eigene Wahl die Karte, die du im Spiel ausgerüstet hast.</p>' +
      '<div class="pc-now"></div><div class="pc-tools"><input type="search" class="pc-q" placeholder="Playercard suchen, z. B. Kuronami" aria-label="Playercard suchen"></div>' +
      '<div class="pc-grid" role="list"></div><p class="muted pc-more" hidden></p></section>' +
      '<section class="ecard val-card"><h3>Skins, Bundles und Battlepässe</h3><div class="val-pick"></div></section>';
    playercard($('.pc-card', c));
    var sel = $('.agent-sel', c);
    window.ValCat.load().then(function (cat) {
      sel.length = 1;
      cat.agents.forEach(function (a) { var o = document.createElement('option'); o.value = a.id; o.textContent = a.n; if (a.id === cur) o.selected = true; sel.appendChild(o); });
    }).catch(function () {});
    sel.addEventListener('change', function () {
      status('saving');
      saveProfileOf(S, { val_agent: sel.value || null }).then(function () { status('saved'); }, function (e) { status('error', 'Nicht gespeichert: ' + errText(e)); });
    });
    tabValorant($('.val-pick', c));
  }

  // Playercard waehlen (layout.g.val.card); ohne Wahl zeigt die Buehne die im Spiel ausgeruestete Karte (gp-sync, card.id)
  function playercard(box) {
    var S = st, VC = window.ValCat, list = [], q = '', limit = 48;
    var equipped = function () {
      var c = (S.p.cache || {}), id = '';
      (S.p.accounts || []).forEach(function (a) {
        var d = !id && /^valorant/.test(a.kind) && c[a.kind] && c[a.kind].data, cd = d && d.card;
        if (cd) id = cd.id || (String(cd.wide || cd.small || '').match(/playercards\/([0-9a-f-]{36})\//i) || [])[1] || '';
      });
      return id;
    };
    var chosen = function () { var v = layout().g.val; return v && v.card ? v.card : ''; };
    var name = function (id) { var x = list.filter(function (y) { return y.id === id; })[0]; return x ? x.n : ''; };
    function paintNow() {
      var cur = chosen(), eq = equipped(), id = cur || eq, now = $('.pc-now', box);
      now.innerHTML = id ? '<img class="pc-wide" alt="" src="' + esc(VC.cardImg(id, 'wide')) + '"><span><b>' + esc(name(id) || 'Playercard') + '</b><small class="muted">' + (cur ? 'Eigene Wahl' : 'Im Spiel ausgerüstet') + '</small>' +
        (cur ? '<button type="button" class="btn ghost small" data-reset>' + (eq ? 'Zurück zur ausgerüsteten' : 'Keine Playercard') + '</button>' : '') + '</span>'
        : '<span class="muted">Noch keine Playercard. Mit verknüpfter Riot-ID erscheint die ausgerüstete, oder wähle unten eine aus.</span>';
      var r = $('[data-reset]', now);
      if (r) r.addEventListener('click', function () { var lay = layout(); lay.g.val = lay.g.val || {}; delete lay.g.val.card; saveLayout(); paintNow(); paintGrid(); });
    }
    function paintGrid() {
      var g = $('.pc-grid', box), cur = chosen() || equipped(), nq = VC.norm(q);
      var hits = list.filter(function (x) { return !nq || VC.norm(x.n).indexOf(nq) >= 0; });
      g.innerHTML = hits.slice(0, limit).map(function (x) {
        return '<button type="button" role="listitem" class="pc-tile' + (x.id === cur ? ' on' : '') + '" data-id="' + x.id + '" aria-pressed="' + (x.id === cur) + '" title="' + esc(x.n) + '">' +
          '<img loading="lazy" alt="" src="' + esc(VC.cardImg(x.id, 'small')) + '"><span>' + esc(x.n) + '</span></button>';
      }).join('');
      var more = $('.pc-more', box); more.hidden = hits.length <= limit;
      more.innerHTML = hits.length > limit ? hits.length + ' Treffer, ' + limit + ' gezeigt. <button type="button" class="link-btn" data-more>Mehr zeigen</button>' : '';
      var m = $('[data-more]', more); if (m) m.addEventListener('click', function () { limit += 96; paintGrid(); });
    }
    $('.pc-grid', box).addEventListener('click', function (e) {
      var b = e.target.closest('[data-id]'); if (!b) return;
      var lay = layout(); lay.g.val = lay.g.val || {};
      if (b.dataset.id === equipped()) { if (!chosen()) return; delete lay.g.val.card; }   // ausgeruestete gewaehlt: keine eigene Wahl
      else lay.g.val.card = b.dataset.id;
      saveLayout(); paintNow(); paintGrid();
    });
    var t = 0; $('.pc-q', box).addEventListener('input', function (e) { clearTimeout(t); t = setTimeout(function () { q = e.target.value; limit = 48; paintGrid(); }, 200); });
    paintNow();
    $('.pc-grid', box).innerHTML = '<p class="muted">Playercards werden geladen …</p>';
    VC.cards().then(function (l) { list = l.slice().reverse(); paintNow(); paintGrid(); }, function () { $('.pc-grid', box).innerHTML = '<p class="msg err">Die Playercards von valorant-api.com sind gerade nicht erreichbar.</p>'; });
  }

  // ---------------------------------------------------------------- Fortnite: Skins (Outfits, Spitzhacken ... aus fncat.js)
  // Je Kategorie ein eigener Speicherweg (gp_set_fn_items), speichert sich selbst kurz nach der letzten Aenderung.
  function tabFortnite(body) {
    var FC = window.FnCat, S = st, sel = {}, kind = 'outfit', q = '', rar = '', onlySel = false, limit = 72, c = null;
    FC.KINDS.forEach(function (k) { sel[k[0]] = {}; });
    (S.p.fn_items || []).forEach(function (x) { if (sel[x.kind]) sel[x.kind][x.item] = 1; });
    // nicht gespeicherte Auswahl von vorhin (Entwurf je Kategorie) wieder aufnehmen
    var savers2 = {}, restored = [];
    FC.KINDS.forEach(function (k) {
      var key = 'fn:' + k[0], d = drafts()[key];
      savers2[k[0]] = autosaver(key, function (ids) {
        return ensureProfileOf(S).then(function () { return Api.rpc('gp_set_fn_items', { p_kind: k[0], p_items: ids }); });
      }, function (ids) { S.p.fn_items = (S.p.fn_items || []).filter(function (x) { return x.kind !== k[0]; }).concat(ids.map(function (id) { return { kind: k[0], item: id }; })); S.changed = true; if (st === S) paintNav(); });
      if (Array.isArray(d)) { sel[k[0]] = {}; d.forEach(function (id) { sel[k[0]][id] = 1; }); restored.push(k[1]); savers2[k[0]].set(d.slice()); }
    });
    body.innerHTML = '<p class="muted">Lade den Fortnite-Katalog …</p>';
    function start(cat) {
      c = cat;
      body.innerHTML = '<div class="vp-top">' +
        '<div class="seg vp-modes fn-kinds" role="tablist" aria-label="Kategorie">' + FC.KINDS.map(function (k) { return '<button type="button" data-kind="' + k[0] + '">' + esc(k[1]) + ' <i></i></button>'; }).join('') + '</div>' +
        '<div class="vp-filters"><input type="search" placeholder="Suchen, z. B. Peely oder Rex" aria-label="Suchen" value="' + esc(q) + '">' +
        '<select aria-label="Seltenheit" data-rar><option value="">Alle Seltenheiten</option>' + c.rarities.map(function (r) { return '<option value="' + r.key + '"' + (r.key === rar ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('') + '</select>' +
        '<label class="pick small"><input type="checkbox" data-only' + (onlySel ? ' checked' : '') + '><span>Nur gewählte</span></label></div>' +
        '<p class="vp-sum"></p></div>' +
        // Anzeige-Skin: welches der gewaehlten Outfits als Figur auf der Buehne steht (layout.g.fn.skin, ohne SQL)
        '<div class="fn-show"><h4>Anzeige-Skin</h4><p class="muted small">Steht als Figur auf der Fortnite-Bühne. Ohne eigene Wahl das zuerst gewählte Outfit.</p><div class="fn-show-row hscroll" role="list"></div></div>' +
        (restored.length ? '<p class="draft-note"><span>✎ Deine letzte Auswahl (' + esc(restored.join(', ')) + ') war noch nicht gespeichert. Sie ist wieder da und wird jetzt gespeichert.</span></p>' : '') +
        '<p class="muted small vp-hint"></p><div class="vpick-grid fn-grid"></div><div class="dlg-actions start"><button type="button" class="btn ghost" data-more hidden>Mehr anzeigen</button></div>' +
        '<p class="muted small fn-credit">Katalog: <a href="https://fortnite-api.com" target="_blank" rel="noopener">Fortnite-API</a> (inoffiziell). Namen und Bilder gehören Epic Games.</p>';
      restored = [];
      var grid = $('.vpick-grid', body), more = $('[data-more]', body);
      function list() {
        var n = FC.norm(q);
        return c.byKind[kind].filter(function (x) { return (!rar || x.r === rar) && (!n || x.q.indexOf(n) >= 0) && (!onlySel || sel[kind][x.id]); });
      }
      function summary() {
        var total = 0;
        $$('[data-kind]', body).forEach(function (b) { var n = Object.keys(sel[b.dataset.kind]).length; total += n; b.querySelector('i').textContent = n || ''; b.classList.toggle('on', b.dataset.kind === kind); b.setAttribute('aria-selected', String(b.dataset.kind === kind)); });
        var rows = []; FC.KINDS.forEach(function (k) { Object.keys(sel[k[0]]).forEach(function (id) { rows.push({ kind: k[0], item: id }); }); });
        var w = FC.resolve(c, rows).value;
        paintShow();
        $('.vp-sum', body).innerHTML = '<b>' + nf.format(total) + ' Teile</b> in deinem Profil' +
          (w.vb ? ' · Wert grob <b>' + nf.format(w.vb) + ' V-Bucks ≈ ' + nf.format(w.eur) + ' €</b> <span class="muted">(Schätzung nach Art und Seltenheit' + (w.pass ? ', ' + w.pass + ' aus dem Battle Pass nicht gezählt' : '') + ')</span>' : '');
      }
      function shown() { var f = layout().g.fn; return f && f.skin ? f.skin : ''; }
      function paintShow() {
        // Reihenfolge wie auf der Buehne (FnCat.resolve: Seltenheit, dann Name); ohne Wahl gilt dort das erste
        var res = FC.resolve(c, Object.keys(sel.outfit).map(function (id) { return { kind: 'outfit', item: id }; })).groups[0];
        var row = $('.fn-show-row', body), ids = res ? res.items.map(function (x) { return x.id; }) : [], cur = shown();
        if (cur && !sel.outfit[cur]) cur = '';               // abgewaehltes Outfit gilt nicht mehr
        var eff = cur || ids[0];
        row.innerHTML = ids.length ? ids.map(function (id) {
          var x = c.byId[id]; if (!x) return '';
          return '<button type="button" role="listitem" class="fn-show-t' + (id === eff ? ' on' : '') + '" data-show-id="' + esc(id) + '" aria-pressed="' + (id === eff) + '" title="' + esc(x.n) + '" style="--tier:' + esc(x.c) + '">' +
            (x.i ? '<img loading="lazy" alt="" src="' + esc(x.i) + '">' : '<span class="noimg">🧍</span>') + '<span>' + esc(x.n) + '</span>' + (id === eff ? '<small>' + (cur ? 'gewählt' : 'Standard') + '</small>' : '') + '</button>';
        }).join('') : '<p class="muted small">Wähle unten bei „Outfits“ aus, was du hast. Dann kannst du hier eins für die Bühne festlegen.</p>';
      }
      $('.fn-show-row', body).addEventListener('click', function (e) {
        var b = e.target.closest('[data-show-id]'); if (!b) return;
        var lay = layout(); lay.g.fn = lay.g.fn || {}; lay.g.fn.skin = b.dataset.showId; saveLayout(); paintShow();
      });
      function tile(x) {
        var b = document.createElement('button'), on = !!sel[kind][x.id];
        b.type = 'button'; b.dataset.id = x.id; b.className = 'vtile fntile' + (on ? ' on' : ''); b.style.setProperty('--tier', x.c);
        b.title = x.n + ' · ' + x.rn + (x.s ? ' · Set: ' + x.s : '');
        b.setAttribute('aria-pressed', String(on));
        b.innerHTML = '<span class="im">' + (x.i ? '<img loading="lazy" alt="" src="' + esc(x.i) + '">' : '<span class="noimg">🪂</span>') + '</span>' +
          '<span class="tx"><b>' + esc(x.n) + '</b><small>' + esc([x.rn, x.s, x.o === 'b' ? 'Battle Pass' : x.o === 'f' ? 'Gratis' : x.o === 'p' ? 'Paket' : ''].filter(Boolean).join(' · ')) + '</small></span>';
        var im = b.querySelector('img'); if (im) im.onerror = function () { im.replaceWith(Object.assign(document.createElement('span'), { className: 'noimg', textContent: '🪂' })); };
        return b;
      }
      function paint() {
        var all = list();
        grid.textContent = '';
        var frag = document.createDocumentFragment();
        all.slice(0, limit).forEach(function (x) { frag.appendChild(tile(x)); });
        grid.appendChild(frag);
        if (!all.length) grid.innerHTML = '<p class="muted">Nichts gefunden.</p>';
        more.hidden = all.length <= limit; more.textContent = 'Mehr anzeigen (' + nf.format(all.length - limit) + ' weitere)';
        $('.vp-hint', body).textContent = 'Tippe an, was du in deinem Spind hast. Neueste zuerst. ' + nf.format(all.length) + ' Treffer.';
        summary();
      }
      grid.addEventListener('click', function (e) {
        var b = e.target.closest('.fntile'); if (!b) return;
        var id = b.dataset.id, m = sel[kind];
        if (m[id]) delete m[id]; else m[id] = 1;
        b.replaceWith(tile(c.byId[id]));
        summary(); savers2[kind].set(Object.keys(m));
      });
      $('.fn-kinds', body).addEventListener('click', function (e) { var b = e.target.closest('[data-kind]'); if (!b || b.dataset.kind === kind) return; kind = b.dataset.kind; limit = 72; paint(); });
      var t = 0; $('input[type="search"]', body).addEventListener('input', function (e) { clearTimeout(t); t = setTimeout(function () { q = e.target.value; limit = 72; paint(); }, 150); });
      $('[data-rar]', body).addEventListener('change', function (e) { rar = e.target.value; limit = 72; paint(); });
      $('[data-only]', body).addEventListener('change', function (e) { onlySel = e.target.checked; limit = 72; paint(); });
      more.addEventListener('click', function () { limit += 96; paint(); });
      paint();
    }
    FC.load().then(start).catch(function () { body.innerHTML = '<p class="msg err">Der Fortnite-Katalog konnte nicht geladen werden. Bitte später nochmal. Deine Auswahl bleibt erhalten.</p>'; });
  }

  // ---------------------------------------------------------------- Valorant: Skins, Bundles, Battlepaesse
  // Auswahl speichert sich selbst (gp_set_val_items; Battlepaesse wie Bundles mit ihrer Vertrags-UUID).
  function valItems(sel) {
    return Object.keys(sel.skins).map(function (id) { return { kind: 'skin', item: id }; }).concat(Object.keys(sel.bundles).map(function (id) { return { kind: 'bundle', item: id }; }));
  }
  function tabValorant(body) {
    var VC = window.ValCat, sel = { skins: {}, bundles: {} }, restored = drafts().val;
    (st.p.val_items || []).forEach(function (x) { (x.kind === 'bundle' ? sel.bundles : sel.skins)[x.item] = 1; });
    if (restored && restored.skins && restored.bundles) sel = { skins: restored.skins, bundles: restored.bundles };
    var S = st;   // auch nach dem Schliessen noch dasselbe Objekt (close wartet auf die Speicherung)
    var saver = autosaver('val', function (d) {
      return ensureProfileOf(S).then(function () { return Api.rpc('gp_set_val_items', { p_skins: Object.keys(d.skins), p_bundles: Object.keys(d.bundles) }); });
    }, function (d) { S.p.val_items = valItems(d); S.changed = true; if (st === S) paintNav(); });
    var copy = function () { return { skins: Object.assign({}, sel.skins), bundles: Object.assign({}, sel.bundles) }; };
    if (restored) saver.set(copy());

    var mode = 'skins', q = '', weapon = '', onlySel = false, limit = 72, c = null, altTried = false;
    body.innerHTML = '<p class="muted">Lade den Katalog …</p>';
    function start(cat) {
      c = cat;
      body.innerHTML = '<div class="vp-top">' +
        '<div class="seg vp-modes" role="tablist" aria-label="Was auswählen?"><button type="button" data-mode="skins">Skins <i></i></button><button type="button" data-mode="bundles">Bundles <i></i></button><button type="button" data-mode="passes">Battlepässe <i></i></button></div>' +
        '<div class="vp-filters"><input type="search" placeholder="Suchen, z. B. Kuronami oder Vandal" aria-label="Suchen" value="' + esc(q) + '">' +
        '<select aria-label="Waffe"><option value="">Alle Waffen</option>' + c.weapons.map(function (w) { return '<option' + (w === weapon ? ' selected' : '') + '>' + esc(w) + '</option>'; }).join('') + '</select>' +
        '<label class="pick small"><input type="checkbox" data-only' + (onlySel ? ' checked' : '') + '><span>Nur ausgewählte</span></label>' +
        '<div class="seg seg-sm" role="group" aria-label="Sprache der Namen"><button type="button" data-lang="de">DE</button><button type="button" data-lang="en">EN</button></div></div>' +
        '<p class="vp-sum"></p></div>' +
        (restored ? '<p class="draft-note"><span>✎ Deine letzte Auswahl war noch nicht gespeichert. Sie ist wieder da und wird jetzt gespeichert.</span></p>' : '') +
        '<p class="muted small vp-hint"></p><div class="vpick-grid"></div><div class="dlg-actions start"><button type="button" class="btn ghost" data-more hidden>Mehr anzeigen</button></div>';
      restored = null;
      var grid = $('.vpick-grid', body), more = $('[data-more]', body), wsel = $('select', body);
      $$('[data-mode]', body).forEach(function (b) { b.classList.toggle('on', b.dataset.mode === mode); });
      $$('[data-lang]', body).forEach(function (b) { b.classList.toggle('on', b.dataset.lang === c.lang); });
      // Welche Skins sind schon ueber ein gewaehltes Bundle oder einen Battlepass dabei?
      function via() { var m = {}; Object.keys(sel.bundles).forEach(function (id) { var b = c.bundleById[id]; if (b) b.s.forEach(function (s) { if (!m[s]) m[s] = b.n; }); }); return m; }
      function list() {
        var n = VC.norm(q);
        if (mode === 'skins') return c.skins.filter(function (s) { return (!weapon || s.w === weapon) && (!n || s.k.indexOf(n) >= 0) && (!onlySel || sel.skins[s.id]); });
        return (mode === 'bundles' ? c.bundles : c.passes).filter(function (b) { return (!n || b.k.indexOf(n) >= 0) && (!onlySel || sel.bundles[b.id]); });
      }
      function weaponsOf(b) { var ws = []; VC.bundleSkins(c, b).forEach(function (s) { var w = s.wl || s.w; if (ws.indexOf(w) < 0) ws.push(w); }); return ws; }
      function summary() {
        var r = VC.resolve(c, valItems(sel)), nS = Object.keys(sel.skins).length, nB = 0, nP = 0;
        Object.keys(sel.bundles).forEach(function (id) { var b = c.bundleById[id]; if (b && b.pass) nP++; else if (b) nB++; });
        var tabs = $$('[data-mode] i', body); tabs[0].textContent = nS || ''; tabs[1].textContent = nB || ''; tabs[2].textContent = nP || '';
        $('.vp-sum', body).innerHTML = '<b>' + nf.format(r.skins.length) + ' Skins</b> in deinem Profil' + (nB || nP ? ' (' + [nB ? nB + (nB === 1 ? ' Bundle' : ' Bundles') : '', nP ? nP + (nP === 1 ? ' Battlepass' : ' Battlepässe') : ''].filter(Boolean).join(', ') + ' eingerechnet)' : '') +
          (r.value.vp ? ' · Wert grob <b>' + nf.format(r.value.vp) + ' VP ≈ ' + nf.format(r.value.eur) + ' €</b>' : '');
      }
      function tile(x) {
        var b = document.createElement('button'), on, sub, v = mode === 'skins' && !sel.skins[x.id] && via()[x.id];
        b.type = 'button'; b.dataset.id = x.id;
        if (mode === 'skins') {
          on = !!sel.skins[x.id]; sub = [x.wl || x.w, x.t].filter(Boolean).join(' · ');
          b.className = 'vtile' + (on ? ' on' : '') + (v ? ' via' : '');
          if (x.c) b.style.setProperty('--tier', x.c);
          b.title = x.full + (v ? ' (schon dabei über ' + v + ')' : '');
        } else {
          on = !!sel.bundles[x.id]; var ws = weaponsOf(x);
          sub = x.s.length + ' Skins: ' + ws.slice(0, 5).join(', ') + (ws.length > 5 ? ' …' : '') + (x.pass && x.at ? ' · ' + new Date(x.at).getFullYear() : '');
          b.className = 'vtile vbundle' + (on ? ' on' : '');
          b.title = x.n + ': ' + VC.bundleSkins(c, x).map(function (s) { return s.n + ' (' + (s.wl || s.w) + ')'; }).join(', ');
        }
        b.setAttribute('aria-pressed', String(on));
        b.innerHTML = '<span class="im">' + (x.i ? '<img loading="lazy" alt="" src="' + esc(x.i) + '">' : '<span class="noimg">🎯</span>') + '</span>' +
          '<span class="tx"><b>' + esc(x.n) + '</b><small>' + esc(sub) + '</small>' + (v ? '<small class="via-t">✓ über ' + esc(v) + '</small>' : '') + '</span>';
        return b;
      }
      function paint() {
        var all = list();
        grid.className = 'vpick-grid' + (mode === 'skins' ? '' : ' wide');
        wsel.hidden = mode !== 'skins';
        $('.vp-hint', body).textContent = { skins: 'Tippe die Skins an, die du besitzt. Skins aus gewählten Bundles und Battlepässen sind schon dabei (grünes Häkchen).',
          bundles: 'Ein Bundle nimmt genau die Skins mit, die in diesem Bundle verkauft wurden. Gleichnamige Bundles (z. B. Kuronami und Kuronami 2) sind getrennt; die Waffen zeigen, welches welches ist.',
          passes: 'Ein Battlepass nimmt alle Skins dieses Akts mit. Gewertet wird er mit seinem Preis (meist 1.000 VP).' }[mode] + ' ' + nf.format(all.length) + ' Treffer.';
        grid.textContent = '';
        var frag = document.createDocumentFragment();
        all.slice(0, limit).forEach(function (x) { frag.appendChild(tile(x)); });
        grid.appendChild(frag);
        if (!all.length) grid.innerHTML = '<p class="muted">Nichts gefunden.</p>';
        more.hidden = all.length <= limit; more.textContent = 'Mehr anzeigen (' + nf.format(all.length - limit) + ' weitere)';
        summary();
        // nichts gefunden: Namen der anderen Sprache dazuladen und nochmal suchen
        if (!all.length && q && !altTried) { altTried = true; VC.load(c.lang === 'de' ? 'en' : 'de').then(function (o) { VC.addAlt(c, o); paint(); }).catch(function () {}); }
      }
      grid.addEventListener('click', function (e) {
        var b = e.target.closest('.vtile'); if (!b) return;
        var id = b.dataset.id, map = mode === 'skins' ? sel.skins : sel.bundles;
        if (mode === 'skins' && !map[id] && b.classList.contains('via')) { toast('Schon dabei über „' + via()[id] + '“'); return; }
        if (map[id]) delete map[id]; else map[id] = 1;
        var nb = tile(mode === 'skins' ? c.byId[id] : c.bundleById[id]); b.replaceWith(nb);
        summary(); saver.set(copy());
      });
      $('.vp-modes', body).addEventListener('click', function (e) {
        var b = e.target.closest('[data-mode]'); if (!b || b.dataset.mode === mode) return; mode = b.dataset.mode; limit = 72;
        $$('[data-mode]', body).forEach(function (x) { x.classList.toggle('on', x === b); }); paint();
      });
      var t = 0; $('input[type="search"]', body).addEventListener('input', function (e) { clearTimeout(t); t = setTimeout(function () { q = e.target.value; limit = 72; paint(); }, 150); });
      wsel.addEventListener('change', function () { weapon = wsel.value; limit = 72; paint(); });
      $('[data-only]', body).addEventListener('change', function (e) { onlySel = e.target.checked; limit = 72; paint(); });
      more.addEventListener('click', function () { limit += 96; paint(); });
      $$('[data-lang]', body).forEach(function (b) {
        b.addEventListener('click', function () {
          if (b.dataset.lang === c.lang) return;
          VC.setLang(b.dataset.lang); weapon = ''; altTried = false; st.changed = true;
          body.querySelector('.vp-sum').textContent = 'Lade die Namen …';
          VC.load(b.dataset.lang).then(start).catch(function () { toast('Die Namen konnten nicht geladen werden.'); });
        });
      });
      paint();
    }
    VC.load().then(start).catch(function () { body.innerHTML = '<p class="msg err">Der Valorant-Katalog konnte nicht geladen werden. Bitte später nochmal. Deine Auswahl bleibt erhalten.</p>'; });
  }

  // ---------------------------------------------------------------- Minecraft: Skins hochladen, Lieblingsserver
  // PNG pruefen (64x64 oder 64x32) und klein halten (Metadaten fallen beim Neu-Kodieren weg)
  function readSkin(file) {
    return new Promise(function (ok, no) {
      if (!file || file.size > 300000) return no({ code: 'too_big' });
      var r = new FileReader();
      r.onerror = function () { no({ code: 'bad_png' }); };
      r.onload = function () {
        var im = new Image();
        im.onerror = function () { no({ code: 'bad_png' }); };
        im.onload = function () {
          if (im.width !== 64 || (im.height !== 64 && im.height !== 32)) return no({ code: 'bad_png' });
          var data = String(r.result);
          if (!/^data:image\/png;base64,/.test(data) || data.length > 24000) {
            var cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; cv.getContext('2d').drawImage(im, 0, 0);
            data = cv.toDataURL('image/png');
          }
          if (data.length > 24000) return no({ code: 'too_big' });
          // schmale Arme (Alex): bei 64x64 ist die Spalte 54 im rechten Arm durchsichtig
          var slim = false;
          if (im.height === 64) { var c2 = document.createElement('canvas'); c2.width = 64; c2.height = 64; var x = c2.getContext('2d'); x.drawImage(im, 0, 0); slim = x.getImageData(54, 20, 1, 1).data[3] === 0; }
          ok({ png: data, model: slim ? 'slim' : 'classic' });
        };
        im.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }
  function face(png) { return '<canvas class="face-mini" width="8" height="8" data-png="' + esc(png) + '"></canvas>'; }
  function drawFaces(root) {
    $$('canvas[data-png]', root).forEach(function (c) {
      var i = new Image(); i.onload = function () { var x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(i, 8, 8, 8, 8, 0, 0, 8, 8); x.drawImage(i, 40, 8, 8, 8, 0, 0, 8, 8); }; i.src = c.dataset.png;
    });
  }
  function tabMinecraft(body) {
    var pr = st.p.profile || {}, skins = st.p.mc_skins || [];
    body.innerHTML = '<section class="ecard"><h3>Skins</h3><p class="muted">Bis zu 12 Skins (PNG, 64×64). Den Skin deines verknüpften Minecraft-Kontos zeigen wir automatisch dazu.</p>' +
      '<ul class="mc-skin-list">' + skins.map(function (s) {
        return '<li data-id="' + s.id + '">' + face(s.png) + '<input value="' + esc(s.name) + '" maxlength="30" aria-label="Name des Skins"><select aria-label="Arme"><option value="classic"' + (s.model !== 'slim' ? ' selected' : '') + '>Breite Arme</option><option value="slim"' + (s.model === 'slim' ? ' selected' : '') + '>Schmale Arme</option></select>' +
          '<button type="button" class="link-btn" data-act="save">Speichern</button><button type="button" class="link-btn danger-text" data-act="del">Löschen</button></li>';
      }).join('') + '</ul>' +
      (skins.length < 12 ? '<label class="btn ghost small upload">Skin hochladen …<input type="file" accept="image/png" multiple hidden></label>' : '<p class="muted">Maximal 12 Skins.</p>') +
      '<p class="msg" data-m="skins" hidden></p></section>' +
      '<section class="ecard"><h3>Lieblingsserver</h3><form class="gform" id="fSrv" novalidate data-auto><label>Serveradresse<input name="addr" value="' + esc(pr.mc_server || '') + '" placeholder="play.beispiel.de" autocomplete="off" spellcheck="false"></label>' +
      '<div class="srv-preview" hidden></div><p class="msg" hidden></p>' +
      '<div class="dlg-actions start"><button type="button" class="btn ghost" data-act="check">Vorschau prüfen</button><button class="btn" type="submit">Speichern</button></div></form></section>';
    drawFaces(body);
    var mSk = $('[data-m="skins"]', body), say = function (m, cls, t) { m.className = 'msg ' + cls; m.textContent = t; m.hidden = false; };
    var up = $('.upload input', body);
    if (up) up.addEventListener('change', async function () {
      var files = Array.prototype.slice.call(up.files || []).slice(0, 12 - skins.length), n = 0;
      up.value = ''; if (!files.length) return;   // Dateidialog abgebrochen
      try {
        await ensureProfile();
        for (var i = 0; i < files.length; i++) {
          var s = await readSkin(files[i]);
          var rows = await Api.insert('gp_mc_skins', [{ owner: st.me, name: files[i].name.replace(/\.png$/i, '').slice(0, 30) || 'Skin', model: s.model, png: s.png }]);
          if (rows && rows[0]) { st.p.mc_skins = (st.p.mc_skins || []).concat(rows[0]); n++; }
        }
        st.changed = true; show('minecraft'); toast(n === 1 ? 'Skin hochgeladen' : n + ' Skins hochgeladen');
      } catch (err) { say(mSk, 'err', errText(err)); if (n) { st.changed = true; } }
    });
    // Name und Arme eines Skins speichern sich selbst (wie "Speichern" in der Zeile)
    $('.mc-skin-list', body).addEventListener('change', function (e) { var li = e.target.closest('li'); if (li) $('[data-act="save"]', li).click(); });
    $('.mc-skin-list', body).addEventListener('click', async function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return;
      var li = b.closest('li'), id = li.dataset.id;
      try {
        if (b.dataset.act === 'del') {
          await busy(b, function () { return Api.remove('gp_mc_skins', 'id=eq.' + id); });
          st.p.mc_skins = st.p.mc_skins.filter(function (s) { return s.id !== id; });
          if (pr.mc_active_skin === id) await saveProfile({ mc_active_skin: null });
          st.changed = true; show('minecraft');
        } else {
          var name = $('input', li).value.trim().slice(0, 30) || 'Skin', model = $('select', li).value;
          await busy(b, function () { return Api.update('gp_mc_skins', 'id=eq.' + id, { name: name, model: model }); });
          st.p.mc_skins.forEach(function (s) { if (s.id === id) { s.name = name; s.model = model; } });
          st.changed = true; say(mSk, 'ok', 'Gespeichert.');
        }
      } catch (err) { say(mSk, 'err', errText(err)); }
    });
    var f = $('#fSrv', body), pv = $('.srv-preview', f), mS = $('.msg', f);
    var draft = keepDraft(f, 'mcsrv', function () { show('minecraft'); });
    var norm = function (v) { return v.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); };
    async function check() {
      var a = norm(f.addr.value); if (!a) { pv.hidden = true; return null; }
      if (!/^[a-z0-9.-]{3,80}(:\d{2,5})?$/.test(a)) throw { code: 'bad_handle' };
      var r = await Api.fn('gp-sync', { action: 'check', kind: 'mcserver', handle: a });
      if (!r || !r.ok) throw { code: (r && r.error) || 'failed' };
      var d = r.data;
      pv.innerHTML = (d.icon ? '<img src="' + esc(d.icon) + '" alt="" width="48" height="48">' : '') + '<div><b>' + esc(d.address) + '</b><span class="srv ' + (d.online ? 'up' : 'down') + '"><span class="ping"></span>' +
        (d.online ? 'Online · ' + d.players + '/' + d.max + ' Spieler' : 'Gefunden, gerade offline') + '</span>' + (d.motd ? '<small>' + esc(d.motd) + '</small>' : '') + '</div>';
      pv.hidden = false; return a;
    }
    $('[data-act="check"]', f).addEventListener('click', async function (e) {
      try { await busy(e.target, check); mS.hidden = true; } catch (err) { pv.hidden = true; say(mS, 'err', err.code === 'not_found' ? 'Server nicht gefunden. Stimmt die Adresse?' : errText(err)); }
    });
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      try {
        await busy($('button[type="submit"]', f), async function () {
          var a = norm(f.addr.value);
          if (a) a = await check();
          await saveProfile({ mc_server: a || '' });
        });
        draft.saved();
        say(mS, 'ok', f.addr.value.trim() ? 'Gespeichert. Die Vorschau erscheint im Reiter Minecraft.' : 'Server entfernt.');
      } catch (err) { say(mS, 'err', err.code === 'not_found' ? 'Server nicht gefunden. Stimmt die Adresse?' : errText(err)); }
    });
  }

  // ---------------------------------------------------------------- Steam: Lieblingsspiele (speichern sich selbst)
  function tabSteam(body) {
    var restored = drafts().steam;
    var favs = (Array.isArray(restored) ? restored : (st.p.steam_favs || [])).map(function (f) { return { appid: f.appid, name: f.name }; });
    var lib = ((st.p.cache && st.p.cache.steam && st.p.cache.steam.data && st.p.cache.steam.data.library) || []);
    var img = function (id) { return 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + id + '/capsule_184x69.jpg'; };
    var S = st;
    var saver = autosaver('steam', function (d) { return ensureProfileOf(S).then(function () { return Api.rpc('gp_set_steam_favs', { p_items: d }); }); },
      function (d) { S.p.steam_favs = d.slice(); S.changed = true; });
    if (restored) saver.set(favs.slice());
    body.innerHTML = '<section class="ecard"><h3>Deine Lieblingsspiele <small class="muted">(' + favs.length + ' von 24)</small></h3>' +
      (restored ? '<p class="draft-note"><span>✎ Deine letzte Auswahl war noch nicht gespeichert. Sie ist wieder da und wird jetzt gespeichert.</span></p>' : '') +
      '<ol class="fav-list"></ol></section>' +
      '<section class="ecard"><h3>Hinzufügen</h3><p class="muted">' + (lib.length ? 'Aus deiner Bibliothek (' + lib.length + ' Spiele) oder' : 'Verknüpfe Steam, dann stehen deine Spiele hier zur Auswahl; sonst') + ' über die Suche im Steam-Shop. Alles speichert sich selbst.</p>' +
      '<div class="fav-add"><input type="search" placeholder="Spiel suchen" aria-label="Spiel suchen"><button type="button" class="btn ghost small" data-act="shop">Im Shop suchen</button></div>' +
      '<ul class="fav-results"></ul><p class="msg" hidden></p></section>';
    var ol = $('.fav-list', body), res = $('.fav-results', body), inp = $('input', body), msg = $('.msg', body), cnt = $('h3 small', body);
    function changed() { cnt.textContent = '(' + favs.length + ' von 24)'; saver.set(favs.slice()); }
    function paint() {
      ol.innerHTML = favs.map(function (f, i) {
        return '<li><img src="' + img(f.appid) + '" alt="" loading="lazy"><b>' + esc(f.name) + '</b><span class="fav-act"><button type="button" class="link-btn" data-up="' + i + '" aria-label="Nach oben"' + (i ? '' : ' disabled') + '>↑</button>' +
          '<button type="button" class="link-btn" data-down="' + i + '" aria-label="Nach unten"' + (i < favs.length - 1 ? '' : ' disabled') + '>↓</button><button type="button" class="link-btn danger-text" data-rm="' + i + '" aria-label="Entfernen">✕</button></span></li>';
      }).join('') || '<li class="muted">Noch keine Lieblingsspiele.</li>';
    }
    function results(items) {
      res.innerHTML = items.slice(0, 12).map(function (g) {
        var on = favs.some(function (f) { return f.appid === g.appid; });
        return '<li><img src="' + img(g.appid) + '" alt="" loading="lazy"><b>' + esc(g.name) + '</b>' + (g.hours ? '<small>' + Math.round(g.hours) + ' Std</small>' : '') +
          '<button type="button" class="btn small' + (on ? ' ghost' : '') + '" data-add="' + g.appid + '" data-name="' + esc(g.name) + '"' + (on ? ' disabled' : '') + '>' + (on ? 'Gewählt' : 'Hinzufügen') + '</button></li>';
      }).join('');
    }
    function fromLib() { var q = inp.value.trim().toLowerCase(); results(lib.filter(function (g) { return !q || g.name.toLowerCase().indexOf(q) >= 0; })); }
    ol.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.rm != null) favs.splice(+b.dataset.rm, 1);
      else if (b.dataset.up != null) { var i = +b.dataset.up; favs.splice(i - 1, 0, favs.splice(i, 1)[0]); }
      else if (b.dataset.down != null) { var j = +b.dataset.down; favs.splice(j + 1, 0, favs.splice(j, 1)[0]); }
      paint(); fromLib(); changed();
    });
    res.addEventListener('click', function (e) {
      var b = e.target.closest('[data-add]'); if (!b) return;
      if (favs.length >= 24) { msg.className = 'msg err'; msg.textContent = 'Maximal 24 Lieblingsspiele.'; msg.hidden = false; return; }
      favs.push({ appid: +b.dataset.add, name: b.dataset.name }); paint(); b.disabled = true; b.textContent = 'Gewählt'; b.classList.add('ghost'); changed();
    });
    var t = 0; inp.addEventListener('input', function () { clearTimeout(t); t = setTimeout(fromLib, 120); });
    $('[data-act="shop"]', body).addEventListener('click', async function (e) {
      if (inp.value.trim().length < 2) { inp.focus(); return; }
      try { var r = await busy(e.target, function () { return Api.fn('gp-sync', { action: 'steam-search', q: inp.value }); }); results((r && r.items) || []); if (!r.items || !r.items.length) res.innerHTML = '<li class="muted">Nichts gefunden.</li>'; }
      catch (err) { msg.className = 'msg err'; msg.textContent = errText(err); msg.hidden = false; }
    });
    paint(); fromLib();
  }

  // ---------------------------------------------------------------- Teilen per Link / QR-Code (wie bei Wunschlisten)
  function urlOf(t) { return location.origin + location.pathname + '?profil=' + t; }
  function qrSvg(url) { var q = window.qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }
  async function share() {
    var token = null, prevTab = st && st.tab, keep = st;
    if (keep) { flushAutos(); await flushAll(); }
    try { var rows = await Api.get('gp_share_links', 'select=token'); token = rows[0] && rows[0].token; } catch (e) { return toast(errText(e)); }
    function paint() {
      var url = token && urlOf(token);
      dlg.classList.remove('wide', 'ged', 'ged-gp');
      dlg.innerHTML = '<div class="gdlg-head"><h2 id="gdlgTitle">Gaming-Profil teilen</h2><button type="button" class="gdlg-x" data-close aria-label="Schließen">✕</button></div><div class="gdlg-body">' +
        '<p class="muted">Wer den Link öffnet, sieht <b>ohne Anmeldung nur eine Vorschau</b> (Name und welche Konten verknüpft sind). Nach der Anmeldung ist man bei dir <b>Bekannt</b> und sieht dein Gaming-Profil.</p>' +
        (url ? '<div class="share-box"><div class="share-qr" aria-label="QR-Code zum Scannen">' + qrSvg(url) + '</div><div class="share-side"><label>Dein Link<input readonly value="' + esc(url) + '"></label>' +
          '<div class="dlg-actions start"><button type="button" class="btn" data-act="copy">Link kopieren</button>' + (navigator.share ? '<button type="button" class="btn ghost" data-act="native">Teilen …</button>' : '') + '<button type="button" class="btn ghost" data-act="qr">QR speichern</button></div>' +
          '<div class="dlg-actions start"><button type="button" class="link-btn" data-act="reset">↻ Neuen Link erzeugen</button><button type="button" class="link-btn danger-text" data-act="off">Link deaktivieren</button></div></div></div>'
          : '<div class="dlg-actions start"><button type="button" class="btn" data-act="on">🔗 Link erstellen</button></div>') +
        '</div><div class="gdlg-foot">' + (keep ? '<button type="button" class="btn ghost" data-act="back">Zurück zum Editor</button>' : '') + '<button type="button" class="btn" data-close>Fertig</button></div>';
    }
    dlg.onclick = async function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return;
      try {
        var act = b.dataset.act;
        if (act === 'on' || act === 'reset') { token = await busy(b, function () { return Api.rpc('gp_share_enable', { p_reset: act === 'reset' }); }); if (keep) keep.changed = true; paint(); }
        else if (act === 'off') { await busy(b, function () { return Api.rpc('gp_share_disable'); }); token = null; paint(); toast('Link deaktiviert'); }
        else if (act === 'copy') { await navigator.clipboard.writeText(urlOf(token)); toast('Link kopiert'); }
        else if (act === 'native') navigator.share({ title: 'Mein Gaming-Profil', url: urlOf(token) }).catch(function () {});
        else if (act === 'qr') {
          var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString($('.share-qr svg'))], { type: 'image/svg+xml' }));
          a.download = 'gaming-profil-qr.svg'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
        } else if (act === 'back') { dlg.onclick = null; var ch = keep.changed; open(keep.p, keep.onDone, prevTab); st.changed = ch; }
      } catch (err) { toast(errText(err)); }
    };
    paint();
    if (!dlg.open) dlg.showModal();
  }

  window.Editor = { open: open, share: share, errText: errText,
    // fuer editor-extra.js (weitere Bereiche des Editors)
    _: { get st() { return st; }, $: $, $$: $$, esc: esc, toast: toast, busy: busy, errText: errText, keepDraft: keepDraft, drafts: drafts, setDraft: setDraft,
      autosaver: autosaver, saveProfile: saveProfile, saveProfileOf: saveProfileOf, ensureProfile: ensureProfile, ensureProfileOf: ensureProfileOf, show: show, audSel: audSel, circles: circles, AUD: AUD,
      layout: layout, saveLayout: saveLayout, audience: audience, saveAudience: saveAudience, status: status, paintNav: function () { if (st) paintNav(); } } };
})();
