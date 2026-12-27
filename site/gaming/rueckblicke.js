// Rueckblicke (Wrapped-Tracker): Jahresrueckblicke von Spotify, Discord, Twitch, YouTube, Steam, Konsolen und mehr
// sammeln und ueber die Jahre vergleichen. Daten aus Supabase (supabase/rb_rueckblicke.sql, rb_view liefert nur, was
// ich sehen darf), Auslesen von Screenshots ueber die Edge Function rb-auslesen (speichert nichts; erst "Uebernehmen"
// speichert ueber rb_speichern). Bilder bleiben im privaten Bucket rb-bilder und haengen in der Ausstellung
// (rueckblicke/index.html, ausstellung.js).
// Auf der Gaming-Seite: eigener Reiter "Rueckblicke" auf der Buehne (haengt sich an Gaming.extra, wie extra.js die
// eigenen Reiter), Popups fuer Hochladen, Bearbeiten und Freigabe. Popups schliessen mit ✕, Esc oder Klick daneben.
// Gemeinsame Bausteine fuer die Ausstellung und den Hub: window.Rueckblicke.
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var nf = new Intl.NumberFormat('de-DE');
  var FX = window.FX || {};
  function toast(t) { if (FX.toast) FX.toast(t); }
  // Dienste: [schluessel, Name, Kurzzeichen, Farbe, Listen (Arten) im Formular]
  var DIENSTE = [
    ['spotify', 'Spotify', 'SP', '#1ed760', ['kuenstler', 'song', 'genre']],
    ['discord', 'Discord', 'DC', '#7289ff', ['sidekick', 'server', 'spiel']],
    ['twitch', 'Twitch', 'TW', '#a970ff', ['kanal', 'spiel']],
    ['youtube', 'YouTube', 'YT', '#ff4e45', ['kanal', 'kuenstler', 'song']],
    ['steam', 'Steam', 'ST', '#66c0f4', ['spiel']],
    ['playstation', 'PlayStation', 'PS', '#3c8cff', ['spiel']],
    ['xbox', 'Xbox', 'XB', '#4cc24c', ['spiel']],
    ['nintendo', 'Nintendo', 'NI', '#ff5a5f', ['spiel']],
    ['sonstiges', 'Sonstiges', '··', '#c9c6bb', ['kuenstler', 'song', 'genre', 'kanal', 'spiel']]];
  var BY = {}; DIENSTE.forEach(function (d) { BY[d[0]] = { key: d[0], name: d[1], short: d[2], color: d[3], arten: d[4] }; });
  var ARTEN = { kuenstler: ['Top-Künstler', 'Künstler'], song: ['Top-Songs', 'Song – Künstler'], genre: ['Top-Genres', 'Genre'], sidekick: ['Discord-Sidekicks', 'Name'],
    kanal: ['Top-Kanäle', 'Kanal'], server: ['Top-Server', 'Server'], spiel: ['Top-Spiele', 'Spiel'] };
  var LIMIT = 10, MAX_BILDER = 6, BUCKET = 'rb-bilder';
  var ERR = { scan_limit: 'Du hast dieses Jahr schon alle 10 Scans genutzt. Von Hand eintragen geht weiterhin.', refusal: 'Diese Bilder konnten nicht ausgelesen werden. Trag den Rückblick bitte von Hand ein.',
    not_found: 'Ein Bild fehlt. Bitte nochmal hochladen.', too_big: 'Ein Bild ist zu groß.', bad_input: 'Bitte 1 bis 6 Bilder wählen.', rate_limited: 'Gerade zu viele Anfragen. Bitte in einer Minute nochmal.',
    upstream: 'Das Auslesen hat gerade nicht geklappt. Der Scan wurde nicht gezählt.', timeout: 'Das Auslesen hat zu lange gedauert. Der Scan wurde nicht gezählt.',
    offline: 'Das Auslesen ist gerade nicht verfügbar, weil der Skeison-Server aus ist. Der Scan wurde nicht gezählt. Von Hand eintragen geht.', exists: 'Für diesen Dienst und dieses Jahr gibt es schon einen Rückblick.',
    no_access: 'Diese Rückblicke sind nicht für dich freigegeben.', not_authenticated: 'Bitte neu anmelden.', unauthorized: 'Bitte neu anmelden.', network: 'Keine Verbindung. Bitte später nochmal.', too_many: 'Das sind zu viele Einträge.' };
  function errText(e) { var c = (e && (e.error || e.code || e.message)) || String(e || ''); var k = Object.keys(ERR).filter(function (x) { return String(c).indexOf(x) >= 0; })[0]; return k ? ERR[k] : 'Das hat nicht geklappt (' + c + ').'; }
  function hours(min) { return Math.round((Number(min) || 0) / 60); }
  function fmtH(min) { return nf.format(hours(min)) + ' Std.'; }
  // geschaetzte Zeiten (Steam nennt keine Stunden, supabase/1_rb_steam_stunden.sql) bekommen ein "≈"
  function fmtR(r) { return (r.minuten_geschaetzt ? '≈ ' : '') + fmtH(r.minuten); }
  function badge(d) { var b = BY[d] || BY.sonstiges; return '<span class="rb-badge" style="--c:' + b.color + '" aria-hidden="true">' + esc(b.short) + '</span>'; }
  function nameOf(r) { return r.dienst === 'sonstiges' && r.titel ? r.titel : (BY[r.dienst] || BY.sonstiges).name; }
  function jahrJetzt() { return Number(new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', year: 'numeric' }).format(new Date())); }

  // ---------------------------------------------------------------- Daten
  var cache = {};   // user_id -> { status: 'loading' | 'ok' | 'none', d, p }
  function load(user, force) {
    var c = cache[user];
    if (c && !force && c.p) return c.p;
    c = cache[user] = cache[user] || { status: 'loading' };
    c.p = Api.rpc('rb_view', { p_user: user }).then(function (d) { c.status = 'ok'; c.d = d; return d; }, function (e) { c.status = 'none'; c.err = e; c.d = null; return null; });
    return c.p;
  }
  // Was ein anderer sieht ("Ansehen als" auf dem eigenen Profil): Stufe friend/known/public
  function asSeen(d, tier) {
    if (!d || !tier) return d;
    var ok = d.sichtbarkeit === 'freunde' ? tier === 'friend' : d.sichtbarkeit === 'bekannte' ? tier === 'friend' || tier === 'known' : false;
    if (!ok) return null;
    var namen = d.sidekicks;
    return Object.assign({}, d, { mine: false, namen: namen, scans: null, rueckblicke: d.rueckblicke.map(function (r) {
      return Object.assign({}, r, { eintraege: r.eintraege.filter(function (e) { return namen || e.art !== 'sidekick'; }), bilder: r.bilder.filter(function (b) { return namen || !b.enthaelt_namen; }) });
    }) });
  }
  // Kennzahlen ueber eine Auswahl von Rueckblicken
  function stats(list) {
    var byYear = {}, estYear = {}, total = 0, est = 0;
    list.forEach(function (r) { if (r.minuten_geschaetzt) { est += r.minuten || 0; estYear[r.jahr] = true; } total += r.minuten || 0; byYear[r.jahr] = (byYear[r.jahr] || 0) + (r.minuten || 0); });
    var years = Object.keys(byYear).map(Number).sort(), last = years[years.length - 1], prev = years[years.length - 2];
    var change = null;
    if (last && prev === last - 1 && byYear[prev] > 0) change = Math.round((byYear[last] - byYear[prev]) / byYear[prev] * 100);
    return { total: total, est: est, estYear: estYear, years: years, byYear: byYear, last: last, prev: prev, change: change, count: list.length };
  }
  // "Treueste": wie oft ein Name in den Top 5 einer Art war (ueber die Jahre); Gleichstand: bester Platz
  function loyal(list, art) {
    var m = {};
    list.forEach(function (r) {
      r.eintraege.forEach(function (e) {
        if (e.art !== art || e.rang > 5) return;
        var k = e.name.toLowerCase(), x = m[k] = m[k] || { name: e.name, years: [], best: 99 };
        if (x.years.indexOf(r.jahr) < 0) x.years.push(r.jahr);
        x.best = Math.min(x.best, e.rang);
      });
    });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return (b.years.length - a.years.length) || (a.best - b.best) || a.name.localeCompare(b.name, 'de'); });
  }

  // Twitch-Kategorien, die keine Spiele sind
  var KEIN_SPIEL = /^(just chatting|irl|special events)$/i;
  // Jahresvergleich je Dienst: Stunden und alle Zahlen, die es unter gleichem Namen in mindestens zwei Jahren gibt
  function jahresvergleich(list) {
    var boxes = DIENSTE.map(function (x) {
      var rs = list.filter(function (r) { return r.dienst === x[0]; }).sort(function (a, b) { return b.jahr - a.jahr; });   // neuestes Jahr links (am Handy sichtbar)
      if (rs.length < 2) return '';
      var zeilen = [], nach = {};
      if (rs.filter(function (r) { return r.minuten != null; }).length > 1) zeilen.push({ l: 'Stunden', v: rs.map(function (r) { return r.minuten == null ? '–' : (r.minuten_geschaetzt ? '≈ ' : '') + nf.format(hours(r.minuten)); }) });
      rs.forEach(function (r, i) { (r.werte || []).forEach(function (w) {
        var k = String(w.l).trim().toLowerCase(); if (!k || !w.v) return;
        (nach[k] = nach[k] || { l: w.l, v: rs.map(function () { return '–'; }), n: 0 }).v[i] = w.v; nach[k].n++;
      }); });
      Object.keys(nach).forEach(function (k) { if (nach[k].n > 1) zeilen.push(nach[k]); });
      if (!zeilen.length) return '';
      return '<div class="rb-vgl"><h4 style="--c:' + x[3] + '"><i aria-hidden="true"></i>' + esc(x[1]) + '</h4><div class="rb-tab"><table><thead><tr><td></td>' +
        rs.map(function (r) { return '<th scope="col">' + r.jahr + '</th>'; }).join('') + '</tr></thead><tbody>' +
        zeilen.map(function (z) { return '<tr><th scope="row">' + esc(z.l) + '</th>' + z.v.map(function (v) { return '<td>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></div>';
    }).join('');
    return boxes ? '<section class="rb-card"><h3>Jahresvergleich je Dienst</h3><div class="rb-vgls">' + boxes + '</div></section>' : '';
  }

  // ---------------------------------------------------------------- Popups
  // Ein Fenster fuer alles (Hochladen, Bearbeiten, Freigabe, Grossansicht); Klick daneben, Esc oder ✕ schliesst.
  // beforeClose() darf false liefern (z. B. ungesicherter Vorschlag: erst nachfragen).
  var dlg = null, beforeClose = null, onClosed = null;
  function onBackdrop(e) { if (e.target !== dlg) return false; var r = dlg.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; }
  function ensureDlg() {
    if (dlg) return dlg;
    dlg = document.createElement('dialog'); dlg.className = 'rbdlg'; dlg.setAttribute('aria-labelledby', 'rbdlgTitle');
    document.body.appendChild(dlg);
    var downOn = false;
    dlg.addEventListener('pointerdown', function (e) { downOn = onBackdrop(e); });
    dlg.addEventListener('click', function (e) {
      if (e.target.closest('[data-rb-close]')) { closeDlg(); return; }
      var hit = downOn && onBackdrop(e); downOn = false; if (hit) closeDlg();
    });
    dlg.addEventListener('cancel', function (e) { if (e.target !== dlg) return; e.preventDefault(); closeDlg(); });
    return dlg;
  }
  function openDlg(title, eyebrow, cls) {
    ensureDlg(); beforeClose = null; onClosed = null;
    dlg.className = 'rbdlg' + (cls ? ' ' + cls : '');
    dlg.innerHTML = '<header class="rbdlg-top"><div><p class="rb-eyebrow">' + esc(eyebrow || 'Rückblicke') + '</p><h2 id="rbdlgTitle">' + esc(title) + '</h2></div>' +
      '<button type="button" class="rbdlg-x" data-rb-close aria-label="Schließen">✕</button></header><div class="rbdlg-body"></div><footer class="rbdlg-foot"></footer>';
    if (!dlg.open) dlg.showModal();
    return { body: dlg.querySelector('.rbdlg-body'), foot: dlg.querySelector('.rbdlg-foot') };
  }
  function closeDlg(force) {
    if (!dlg || !dlg.open) return;
    if (!force && beforeClose && beforeClose() === false) return;
    var c = onClosed; beforeClose = null; onClosed = null;
    dlg.close(); dlg.textContent = '';
    if (c) c();
  }

  // ---------------------------------------------------------------- Bilder: verkleinern, hochladen, Adressen
  function rand(n) { var s = '', a = 'abcdefghijklmnopqrstuvwxyz0123456789', r = new Uint8Array(n); crypto.getRandomValues(r); for (var i = 0; i < n; i++) s += a[r[i] % a.length]; return s; }
  function uuid() { return crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return (Math.random() * 16 | 0).toString(16); }); }
  // lange Seite hoechstens 2000 px, JPEG; Wrapped-Screenshots sind hochkant und gut lesbar
  function shrink(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var s = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(function (b) { if (b) res(b); else rej(new Error('bad_image')); }, 'image/jpeg', 0.88);
      };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error('bad_image')); };
      im.src = url;
    });
  }
  var urls = {};   // pfad -> signierte Adresse (eine Stunde)
  function signed(paths) {
    var want = paths.filter(function (p) { return !urls[p]; });
    if (!want.length) return Promise.resolve(urls);
    return Api.signedUrls(BUCKET, want, 3600).then(function (m) { Object.keys(m || {}).forEach(function (k) { urls[k] = m[k]; }); return urls; }, function () { return urls; });
  }

  // Vorschaubilder in den Popups: Querformat (auch quadratisch) nicht auf Hochformat zuschneiden. load steigt nicht auf,
  // deshalb in der Fangphase.
  document.addEventListener('load', function (e) {
    var img = e.target, t = img.closest && img.closest('.rb-thumb');
    if (t && img.naturalWidth >= img.naturalHeight) t.classList.add('quer');
  }, true);

  // ---------------------------------------------------------------- Formular (Vorschlag pruefen, von Hand, bearbeiten)
  // r: { id?, dienst, jahr, minuten, titel, werte, eintraege, bilder } - Felder mit sicher:false (aus dem Scan) sind gelb.
  // opt: { scan: { ordner, pfade, files }, onSaved, hinweis }
  function formular(r, opt) {
    opt = opt || {};
    var neu = !r.id, scan = opt.scan || null, me = Api.user && Api.user.id;
    var unsure = function (f) { return f && f.sicher === false ? ' rb-unsure' : ''; };
    var val = function (f) { return f && typeof f === 'object' && 'wert' in f ? f.wert : f; };
    var d0 = val(r.dienst) || 'spotify';
    var w = openDlg(neu ? (scan ? 'Vorschlag prüfen' : 'Rückblick eintragen') : 'Rückblick bearbeiten', scan ? 'Ausgelesen' : 'Rückblicke', 'rb-form-dlg');
    var hasUnsure = scan && (r.dienst.sicher === false || r.jahr.sicher === false || r.minuten.sicher === false || (r.werte || []).some(function (x) { return x.sicher === false; }) || (r.eintraege || []).some(function (x) { return x.sicher === false; }));
    var html = (opt.hinweis ? '<p class="rb-note">' + esc(opt.hinweis) + '</p>' : '') +
      (hasUnsure ? '<p class="rb-note rb-note-unsure"><i aria-hidden="true"></i>Gelb markierte Felder waren schwer zu lesen. Bitte kurz prüfen.</p>' : '') +
      '<form class="rb-form" novalidate>' +
      '<div class="rb-grid">' +
      '<label class="rb-field' + unsure(r.dienst) + '"><span>Dienst</span><select name="dienst">' + DIENSTE.map(function (d) { return '<option value="' + d[0] + '"' + (d[0] === d0 ? ' selected' : '') + '>' + esc(d[1]) + '</option>'; }).join('') + '</select></label>' +
      '<label class="rb-field rb-titel' + unsure(r.titel) + '"' + (d0 === 'sonstiges' ? '' : ' hidden') + '><span>Name des Dienstes</span><input name="titel" maxlength="60" value="' + esc(val(r.titel) || '') + '" placeholder="z. B. Apple Music"></label>' +
      '<label class="rb-field' + unsure(r.jahr) + '"><span>Jahr</span><input name="jahr" type="number" inputmode="numeric" min="2005" max="2100" value="' + esc(val(r.jahr) || jahrJetzt()) + '" required></label>' +
      '<label class="rb-field' + unsure(r.minuten) + '"><span>Minuten im Jahr' + (r.minuten_geschaetzt ? ' (geschätzt)' : '') + '</span><input name="minuten" type="number" inputmode="numeric" min="0" max="1000000" value="' + esc(val(r.minuten) == null ? '' : val(r.minuten)) + '" placeholder="z. B. 48210"><small class="rb-hint" data-std></small></label>' +
      '</div>' +
      '<p class="rb-small" data-schaetz' + (d0 === 'steam' ? '' : ' hidden') + '>Steam nennt keine Stunden. Bleibt das Feld leer, schätzen wir sie beim Speichern aus den Anteilen („48 %“) und den Spielzeiten deiner verknüpften Bibliothek.</p>' +
      '<fieldset class="rb-set"><legend>Weitere Zahlen <small>z. B. Nachrichten: 12.345</small></legend><div data-werte></div><button type="button" class="rb-link" data-add-wert>+ Zahl</button></fieldset>' +
      '<div data-listen></div>' +
      '<fieldset class="rb-set" data-bilder-set hidden><legend>Bilder <small>bleiben als Erinnerung in der Ausstellung</small></legend><div class="rb-thumbs" data-bilder></div>' +
      '<p class="rb-small">„Enthält Namen“: nur sichtbar, wenn du auch die Sidekicks freigibst.</p></fieldset>' +
      '<p class="rb-msg" role="alert" hidden></p></form>';
    w.body.innerHTML = html;
    var f = w.body.querySelector('form'), msg = f.querySelector('.rb-msg');
    var werte = (r.werte || []).map(function (x) { return { l: x.l, v: x.v, sicher: x.sicher }; });
    var lists = {}; Object.keys(ARTEN).forEach(function (a) { lists[a] = []; });
    (r.eintraege || []).slice().sort(function (a, b) { return a.rang - b.rang; }).forEach(function (e) { if (lists[e.art]) lists[e.art].push({ name: e.name, wert: e.wert || '', sicher: e.sicher }); });
    var bilder = (r.bilder || []).map(function (b) { return Object.assign({}, b); }), weg = [];
    if (scan) scan.pfade.forEach(function (p, i) { bilder.push({ pfad: p, neu: true, file: scan.files[i], enthaelt_namen: d0 === 'discord' }); });
    var dirty = !!scan;

    function readAll() {
      Array.prototype.forEach.call(f.querySelectorAll('[data-werte] .rb-row'), function (row, i) { werte[i].l = row.querySelector('[data-f="l"]').value.trim(); werte[i].v = row.querySelector('[data-f="v"]').value.trim(); });
      Array.prototype.forEach.call(f.querySelectorAll('[data-liste]'), function (box) {
        var a = box.getAttribute('data-liste');
        Array.prototype.forEach.call(box.querySelectorAll('.rb-row'), function (row, i) { lists[a][i].name = row.querySelector('[data-f="name"]').value.trim(); lists[a][i].wert = row.querySelector('[data-f="wert"]').value.trim(); });
      });
      Array.prototype.forEach.call(f.querySelectorAll('[data-bild]'), function (x) { var b = bilder[+x.getAttribute('data-bild')]; if (b) b.enthaelt_namen = x.querySelector('input').checked; });
    }
    function paintWerte() {
      f.querySelector('[data-werte]').innerHTML = werte.map(function (x, i) {
        return '<div class="rb-row' + unsure(x) + '"><input data-f="l" maxlength="40" placeholder="Bezeichnung" value="' + esc(x.l) + '" aria-label="Bezeichnung"><input data-f="v" maxlength="40" placeholder="Wert" value="' + esc(x.v) + '" aria-label="Wert">' +
          '<button type="button" class="rb-x" data-rm-wert="' + i + '" aria-label="Zahl entfernen">✕</button></div>'; }).join('');
    }
    function artenOf(dienst) { var a = (BY[dienst] || BY.sonstiges).arten.slice(); Object.keys(lists).forEach(function (k) { if (lists[k].length && a.indexOf(k) < 0) a.push(k); }); return a; }
    function paintListen() {
      var dienst = f.dienst.value;
      f.querySelector('[data-listen]').innerHTML = artenOf(dienst).map(function (a) {
        return '<fieldset class="rb-set" data-liste="' + a + '"><legend>' + esc(ARTEN[a][0]) + (a === 'sidekick' ? ' <small>Namen nur mit Sidekick-Freigabe sichtbar</small>' : '') + '</legend>' +
          '<ol class="rb-rows">' + lists[a].map(function (x, i) {
            return '<li class="rb-row' + unsure(x) + '"><span class="rb-rang">' + (i + 1) + '</span><input data-f="name" maxlength="120" placeholder="' + esc(ARTEN[a][1]) + '" value="' + esc(x.name) + '" aria-label="' + esc(ARTEN[a][1]) + ' Platz ' + (i + 1) + '">' +
              '<input data-f="wert" class="rb-wert" maxlength="40" placeholder="Wert (optional)" value="' + esc(x.wert) + '" aria-label="Wert Platz ' + (i + 1) + '">' +
              '<button type="button" class="rb-x" data-rm="' + a + ':' + i + '" aria-label="Eintrag entfernen">✕</button></li>'; }).join('') + '</ol>' +
          (lists[a].length < 10 ? '<button type="button" class="rb-link" data-add="' + a + '">+ Eintrag</button>' : '') + '</fieldset>';
      }).join('');
    }
    function paintBilder() {
      var set = f.querySelector('[data-bilder-set]'); set.hidden = !bilder.length;
      var box = f.querySelector('[data-bilder]');
      box.innerHTML = bilder.map(function (b, i) {
        return '<div class="rb-thumb" data-bild="' + i + '"><img alt="Bild ' + (i + 1) + '" data-src="' + esc(b.pfad) + '"><label class="rb-check"><input type="checkbox"' + (b.enthaelt_namen ? ' checked' : '') + '><span>Enthält Namen</span></label>' +
          (b.neu ? '' : '<button type="button" class="rb-x" data-rm-bild="' + i + '" aria-label="Bild löschen">✕</button>') + '</div>'; }).join('');
      Array.prototype.forEach.call(box.querySelectorAll('img'), function (im, i) {
        var b = bilder[i];
        if (b.file) { im.src = b.blobUrl || (b.blobUrl = URL.createObjectURL(b.file)); return; }
        signed([b.pfad]).then(function (u) { if (u[b.pfad]) im.src = u[b.pfad]; });
      });
    }
    function paintStd() { var m = Number(f.minuten.value); f.querySelector('[data-std]').textContent = f.minuten.value !== '' && isFinite(m) ? '= ' + nf.format(Math.round(m / 60)) + ' Stunden' : ''; }
    paintWerte(); paintListen(); paintBilder(); paintStd();

    f.addEventListener('input', function (e) { dirty = true; var u = e.target.closest('.rb-unsure'); if (u) u.classList.remove('rb-unsure'); if (e.target.name === 'minuten') paintStd(); });
    f.addEventListener('change', function (e) {
      dirty = true; var u = e.target.closest('.rb-unsure'); if (u) u.classList.remove('rb-unsure');
      if (e.target.name === 'dienst') { readAll(); f.querySelector('.rb-titel').hidden = e.target.value !== 'sonstiges'; f.querySelector('[data-schaetz]').hidden = e.target.value !== 'steam'; paintListen(); }
    });
    f.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      readAll();
      if (b.hasAttribute('data-add-wert')) { if (werte.length >= 24) return toast('Höchstens 24 Zahlen.'); werte.push({ l: '', v: '' }); paintWerte(); f.querySelector('[data-werte] .rb-row:last-child input').focus(); }
      else if (b.hasAttribute('data-rm-wert')) { werte.splice(+b.getAttribute('data-rm-wert'), 1); paintWerte(); }
      else if (b.hasAttribute('data-add')) { var a = b.getAttribute('data-add'); lists[a].push({ name: '', wert: '' }); paintListen(); var rows = f.querySelectorAll('[data-liste="' + a + '"] .rb-row'); rows[rows.length - 1].querySelector('input').focus(); }
      else if (b.hasAttribute('data-rm')) { var p = b.getAttribute('data-rm').split(':'); lists[p[0]].splice(+p[1], 1); paintListen(); }
      else if (b.hasAttribute('data-rm-bild')) { var i = +b.getAttribute('data-rm-bild'); if (!confirm('Dieses Bild endgültig löschen?')) return; weg.push(bilder[i]); bilder.splice(i, 1); paintBilder(); }
      dirty = true;
    });

    // Fuss: Loeschen (vorhandener Rueckblick), Verwerfen/Abbrechen, Uebernehmen/Speichern
    w.foot.innerHTML = (!neu ? '<button type="button" class="btn ghost small rb-danger" data-del>Löschen</button>' : '') + '<span class="rb-grow"></span>' +
      '<button type="button" class="btn ghost small" data-cancel>' + (scan ? 'Verwerfen' : 'Abbrechen') + '</button><button type="button" class="btn small" data-save>' + (scan ? 'Übernehmen' : 'Speichern') + '</button>';
    var saved = false;
    // Verworfener Scan: hochgeladene Bilder wieder loeschen (der Scan bleibt gezaehlt)
    function discard() { if (scan && !saved) Api.removeFiles(BUCKET, scan.pfade).catch(function () {}); bilder.forEach(function (b) { if (b.blobUrl) URL.revokeObjectURL(b.blobUrl); }); }
    beforeClose = function () { if (saved || !dirty) return true; return confirm(scan ? 'Vorschlag verwerfen? Die Bilder werden nicht gespeichert.' : 'Änderungen verwerfen?'); };
    onClosed = discard;
    w.foot.querySelector('[data-cancel]').addEventListener('click', function () { closeDlg(); });
    if (!neu) w.foot.querySelector('[data-del]').addEventListener('click', function () {
      if (!confirm('Diesen Rückblick mit allen Listen und Bildern endgültig löschen?')) return;
      var paths = (r.bilder || []).map(function (b) { return b.pfad; });
      Api.remove('rb_rueckblick', 'id=eq.' + r.id).then(function () { return paths.length ? Api.removeFiles(BUCKET, paths).catch(function () {}) : null; })
        .then(function () { saved = true; closeDlg(true); toast('Rückblick gelöscht'); if (opt.onSaved) opt.onSaved(); }, function (e) { say(errText(e)); });
    });
    function say(t) { msg.textContent = t; msg.hidden = !t; }
    w.foot.querySelector('[data-save]').addEventListener('click', function () {
      readAll(); say('');
      var jahr = parseInt(f.jahr.value, 10), min = f.minuten.value === '' ? null : Math.round(Number(f.minuten.value));
      if (!(jahr >= 2005 && jahr <= 2100)) { f.jahr.focus(); return say('Bitte ein Jahr zwischen 2005 und 2100 eintragen.'); }
      if (min != null && !(min >= 0 && min <= 1000000)) { f.minuten.focus(); return say('Die Minuten passen nicht (0 bis 1.000.000).'); }
      var dienst = f.dienst.value, eintraege = [];
      Object.keys(lists).forEach(function (a) { lists[a].filter(function (x) { return x.name; }).slice(0, 10).forEach(function (x, i) { eintraege.push({ art: a, rang: i + 1, name: x.name, wert: x.wert }); }); });
      var p = { id: r.id || null, dienst: dienst, jahr: jahr, minuten: min, titel: dienst === 'sonstiges' ? f.titel.value.trim() : '', quelle: scan ? 'scan' : 'manuell',
        werte: werte.filter(function (x) { return x.l; }).slice(0, 24).map(function (x) { return { l: x.l, v: x.v }; }), eintraege: eintraege };
      var btn = this; btn.disabled = true;
      Api.rpc('rb_speichern', { p: p }).then(function (id) {
        var jobs = [];
        // neue Bilder (Scan) anhaengen, Markierungen vorhandener Bilder aendern, geloeschte entfernen
        var neue = bilder.filter(function (b) { return b.neu; });
        if (neue.length) jobs.push(Api.insert('rb_bild', neue.map(function (b, i) { return { rueckblick_id: id, user_id: me, pfad: b.pfad, reihenfolge: (r.bilder || []).length + i, enthaelt_namen: !!b.enthaelt_namen }; })));
        bilder.filter(function (b) { return !b.neu && b.id; }).forEach(function (b) {
          var alt = (r.bilder || []).filter(function (x) { return x.id === b.id; })[0];
          if (alt && alt.enthaelt_namen !== b.enthaelt_namen) jobs.push(Api.update('rb_bild', 'id=eq.' + b.id, { enthaelt_namen: b.enthaelt_namen }));
        });
        if (weg.length) jobs.push(Api.remove('rb_bild', 'id=in.(' + weg.map(function (b) { return b.id; }).join(',') + ')').then(function () { return Api.removeFiles(BUCKET, weg.map(function (b) { return b.pfad; })); }));
        return Promise.all(jobs);
      }).then(function () {
        saved = true; closeDlg(true); toast(scan ? 'Rückblick übernommen' : 'Gespeichert'); if (opt.onSaved) opt.onSaved();
      }, function (e) { btn.disabled = false; say(errText(e)); });
    });
  }

  // ---------------------------------------------------------------- Hochladen (1 bis 6 Bilder -> Edge Function -> Vorschlag)
  function hochladen(d, onSaved) {
    var sc = d.scans || { genutzt: 0, limit: LIMIT, jahr: jahrJetzt() }, frei = Math.max(0, sc.limit - sc.genutzt);
    var w = openDlg('Wrapped hochladen', 'Rückblicke', 'rb-up-dlg');
    var files = [];
    w.body.innerHTML = '<p class="rb-lead">Lade die Zusammenfassung deines Jahresrückblicks hoch (Spotify Wrapped, Discord, Twitch, YouTube Recap …). Claude liest die Zahlen aus, du prüfst sie und übernimmst sie.</p>' +
      '<p class="rb-scans"><b>' + sc.genutzt + ' von ' + sc.limit + '</b> Scans in ' + (sc.jahr || jahrJetzt()) + ' genutzt <small>· ein Scan = ein Wrapped mit bis zu 6 Bildern</small></p>' +
      '<label class="rb-drop" tabindex="0"><input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden><span class="rb-drop-ic" aria-hidden="true">⇪</span>' +
      '<b>Bilder wählen oder hierher ziehen</b><small>1 bis 6 Screenshots, PNG oder JPG</small></label>' +
      '<div class="rb-thumbs rb-up-thumbs"></div><p class="rb-msg" role="alert" hidden></p>' +
      '<p class="rb-small">Die Bilder bleiben als Erinnerung bei deinem Rückblick (privat, Freigabe wie die Rückblicke).</p>';
    w.foot.innerHTML = '<button type="button" class="btn ghost small" data-hand>Lieber von Hand</button><span class="rb-grow"></span><button type="button" class="btn small" data-go disabled>Auslesen</button>';
    var input = w.body.querySelector('input'), drop = w.body.querySelector('.rb-drop'), thumbs = w.body.querySelector('.rb-up-thumbs'), msg = w.body.querySelector('.rb-msg'), go = w.foot.querySelector('[data-go]');
    function say(t) { msg.textContent = t || ''; msg.hidden = !t; }
    function paint() {
      thumbs.innerHTML = files.map(function (f, i) { return '<div class="rb-thumb"><img alt="Bild ' + (i + 1) + '" src="' + f.url + '"><button type="button" class="rb-x" data-rm="' + i + '" aria-label="Bild entfernen">✕</button></div>'; }).join('');
      go.disabled = !files.length || !frei;
      go.textContent = files.length ? 'Auslesen (' + files.length + (files.length === 1 ? ' Bild' : ' Bilder') + ')' : 'Auslesen';
      drop.hidden = files.length >= MAX_BILDER;
    }
    function add(list) {
      say('');
      Array.prototype.slice.call(list).forEach(function (f) {
        if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return say('Nur Bilder (PNG, JPG, WebP).');
        if (files.length >= MAX_BILDER) return say('Höchstens 6 Bilder je Scan.');
        files.push({ file: f, url: URL.createObjectURL(f) });
      });
      paint();
    }
    if (!frei) say(ERR.scan_limit);
    input.addEventListener('change', function () { add(input.files); input.value = ''; });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    ['dragover', 'dragenter'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('on'); }); });
    ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function () { drop.classList.remove('on'); }); });
    drop.addEventListener('drop', function (e) { e.preventDefault(); add(e.dataTransfer.files); });
    thumbs.addEventListener('click', function (e) { var b = e.target.closest('[data-rm]'); if (!b) return; var i = +b.getAttribute('data-rm'); URL.revokeObjectURL(files[i].url); files.splice(i, 1); paint(); });
    var running = false;
    beforeClose = function () { return !running; };
    onClosed = function () { files.forEach(function (f) { URL.revokeObjectURL(f.url); }); };
    w.foot.querySelector('[data-hand]').addEventListener('click', function () { closeDlg(true); formular({}, { onSaved: onSaved }); });
    go.addEventListener('click', async function () {
      if (!files.length || running) return;
      // Skons: Rueckblick-Bilder kosten 25 je Bild (shared/skons.js)
      if (!(await (window.SkKonto && SkKonto.skons ? SkKonto.skons().then(function (K) { return K.uploadFreigabe(BUCKET, files.length); }, function () { return true; }) : true))) return say('Nicht hochgeladen.');
      running = true; go.disabled = true; say('');
      var me = Api.user.id, ordner = uuid(), pfade = [], blobs = [];
      try {
        go.textContent = 'Bilder werden vorbereitet …';
        for (var i = 0; i < files.length; i++) blobs.push(await shrink(files[i].file));
        go.textContent = 'Hochladen …';
        for (var j = 0; j < blobs.length; j++) { var p = me + '/' + ordner + '/' + (j + 1) + '-' + rand(8) + '.jpg'; await Api.upload(BUCKET, p, blobs[j]); pfade.push(p); }
        go.textContent = 'Auftrag wird angelegt …';
        var res = await Api.fn('rb-auslesen', { pfade: pfade });
        if (!res || !res.ok) throw res || { error: 'upstream' };
        if (res.auftrag) res = await abwarten(res.auftrag, go);   // der Server-PC liest aus (Warteschlange)
        if (d.scans && res.scans) d.scans.genutzt = res.scans.genutzt;
        running = false;
        var v = res.vorschlag;
        if (!v.erkannt) { Api.removeFiles(BUCKET, pfade).catch(function () {}); pfade = []; say('Auf den Bildern war kein Jahresrückblick zu erkennen. Der Scan wurde gezählt.'); go.disabled = false; paint(); return; }
        closeDlg(true);
        formular({ dienst: v.dienst, jahr: v.jahr, minuten: v.minuten, titel: v.titel, werte: v.werte, eintraege: v.eintraege },
          { scan: { ordner: ordner, pfade: pfade, files: blobs }, onSaved: onSaved, hinweis: (res.test ? 'Testmodus: Beispieldaten. ' : '') + (v.hinweis || '') });
      } catch (e) {
        running = false; paint();
        if (pfade.length) Api.removeFiles(BUCKET, pfade).catch(function () {});
        var body = e && e.body ? e.body : e;   // Api wirft bei Fehlern { status, body/message }
        if (body && body.scans && d.scans) { d.scans.genutzt = body.scans.genutzt; }
        if (body && body.scans) {   // Zaehler im Popup nachziehen; bei vollem Limit bleibt Auslesen aus
          sc.genutzt = body.scans.genutzt; frei = Math.max(0, sc.limit - sc.genutzt);
          var zb = w.body.querySelector('.rb-scans b'); if (zb) zb.textContent = sc.genutzt + ' von ' + sc.limit;
          paint();
        }
        say(errText(body && body.error ? body : e));
      }
    });
    paint();
  }

  // Auf den Worker warten: alle 3 Sekunden rb_auftrag_status, hoechstens 16 Minuten (die Datenbank bricht nach 15 ab)
  async function abwarten(id, knopf) {
    var bis = Date.now() + 16 * 60000, fehlerInFolge = 0;
    while (Date.now() < bis) {
      await new Promise(function (r) { setTimeout(r, 3000); });
      var st;
      try { st = await Api.rpc('rb_auftrag_status', { p_id: id }); fehlerInFolge = 0; }
      catch (e) { if (++fehlerInFolge >= 5) throw { error: 'network' }; continue; }
      if (!st) continue;
      if (st.status === 'fertig' && st.vorschlag) return { ok: true, vorschlag: st.vorschlag, scans: st.scans };
      if (st.status === 'fehler') throw { error: st.fehler || 'upstream', scans: st.scans };
      knopf.textContent = st.status === 'laeuft' ? 'Claude liest aus …' : (st.platz > 1 ? 'Wartet, Platz ' + st.platz + ' …' : 'Wartet auf den Server …');
    }
    throw { error: 'timeout' };
  }

  // ---------------------------------------------------------------- Freigabe
  function freigabeHtml(d) {
    var v = d.sichtbarkeit || 'privat';
    return '<div class="rb-radios">' + [['privat', 'Privat', 'Nur du siehst deine Rückblicke.'], ['freunde', 'Freunde', 'Personen mit der Stufe Freund.'], ['bekannte', 'Freunde und Bekannte', 'Alle, mit denen du verbunden bist.']]
      .map(function (o) { return '<label class="rb-radio"><input type="radio" name="rbvis" value="' + o[0] + '"' + (v === o[0] ? ' checked' : '') + '><span><b>' + o[1] + '</b><small>' + o[2] + '</small></span></label>'; }).join('') + '</div>' +
      '<label class="rb-check rb-check-big"><input type="checkbox" name="rbside"' + (d.sidekicks ? ' checked' : '') + '><span><b>Discord-Sidekicks zeigen</b><small>Namen anderer Leute und Bilder, die als „enthält Namen“ markiert sind. Standard: aus.</small></span></label>' +
      '<p class="rb-small">Im Hub sehen nur die Freigegebenen eine Karte mit deinen Rückblicken. Die Ausstellung folgt derselben Freigabe.</p>';
  }
  function freigabe(d, onSaved) {
    var w = openDlg('Wer sieht deine Rückblicke?', 'Freigabe');
    w.body.innerHTML = freigabeHtml(d) + '<p class="rb-msg" role="alert" hidden></p>';
    w.foot.innerHTML = '<span class="rb-grow"></span><button type="button" class="btn ghost small" data-rb-close>Abbrechen</button><button type="button" class="btn small" data-save>Speichern</button>';
    w.foot.querySelector('[data-save]').addEventListener('click', function () {
      var vis = w.body.querySelector('input[name="rbvis"]:checked').value, side = w.body.querySelector('input[name="rbside"]').checked, btn = this;
      btn.disabled = true;
      Api.rpc('rb_freigabe', { p_sichtbarkeit: vis, p_sidekicks: side }).then(function () { d.sichtbarkeit = vis; d.sidekicks = side; closeDlg(true); toast('Freigabe gespeichert'); if (onSaved) onSaved(); },
        function (e) { btn.disabled = false; var m = w.body.querySelector('.rb-msg'); m.textContent = errText(e); m.hidden = false; });
    });
  }
  // Bereich in den Einstellungen des Gaming-Profils (editor.js, "Rueckblicke"): Freigabe direkt, speichert sich selbst
  function einstellungen(box) {
    box.innerHTML = '<section class="ecard"><h3>Freigabe</h3><div class="rb-settings"><p class="muted">Lädt …</p></div></section>' +
      '<section class="ecard"><h3>Rückblicke</h3><p class="muted">Hochladen, von Hand eintragen und bearbeiten geht im Reiter „Rückblicke“ auf der Bühne. Die Bilder hängen gerahmt in der Ausstellung.</p>' +
      '<div class="dlg-actions start"><a class="btn ghost small" href="./#rueckblicke" data-rb-tab>Zum Reiter</a><a class="btn ghost small" href="rueckblicke/">Ausstellung öffnen</a></div></section>';
    var me = Api.user.id, s = box.querySelector('.rb-settings');
    box.querySelector('[data-rb-tab]').addEventListener('click', function (e) { var x = document.querySelector('#gdlg [data-close]'); if (window.Gaming && x) { e.preventDefault(); x.click(); Gaming.show('rb'); document.getElementById('spiele') && document.getElementById('spiele').scrollIntoView({ block: 'start' }); } });
    load(me, true).then(function (d) {
      if (!d) { s.innerHTML = '<p class="msg err">' + esc(errText(cache[me].err)) + '</p>'; return; }
      s.innerHTML = freigabeHtml(d);
      s.addEventListener('change', function () {
        var vis = s.querySelector('input[name="rbvis"]:checked').value, side = s.querySelector('input[name="rbside"]').checked;
        Api.rpc('rb_freigabe', { p_sichtbarkeit: vis, p_sidekicks: side }).then(function () { d.sichtbarkeit = vis; d.sidekicks = side; toast('Freigabe gespeichert'); }, function (e) { toast(errText(e)); });
      });
    });
  }

  // ---------------------------------------------------------------- Ansicht (Reiter auf der Buehne)
  // box: Container; d: rb_view; st: { filter }; opt: { onChange }
  function paint(box, d, st, opt) {
    st = st || {}; opt = opt || {};
    var all = d.rueckblicke || [], f = st.filter || 'alle';
    var list = f === 'alle' ? all : all.filter(function (r) { return r.dienst === f; });
    var s = stats(list), mine = d.mine, html = '';
    var counts = {}; all.forEach(function (r) { counts[r.dienst] = (counts[r.dienst] || 0) + 1; });
    var bilder = 0; all.forEach(function (r) { bilder += r.bilder.length; });
    // Kopf: Scans, Knoepfe
    html += '<div class="rb-bar">';
    if (mine && d.scans) html += '<span class="rb-scans-chip" title="Ein Scan = ein Wrapped mit bis zu 6 Bildern"><b>' + d.scans.genutzt + ' von ' + d.scans.limit + '</b> Scans in ' + d.scans.jahr + '</span>';
    if (mine) html += '<span class="rb-vis-chip">' + ({ privat: '🔒 Privat', freunde: '👥 Freunde', bekannte: '👋 Freunde & Bekannte' }[d.sichtbarkeit] || '') + (d.sidekicks ? ' · Sidekicks sichtbar' : '') + '</span>';
    html += '<span class="rb-grow"></span>';
    if (bilder) html += '<a class="btn ghost small" href="' + (window.Gaming ? 'rueckblicke/' : '../rueckblicke/') + (mine ? '' : '?u=' + encodeURIComponent(d.owner.id)) + '">🖼 Ausstellung</a>';
    if (mine) html += '<button type="button" class="btn ghost small" data-rb="freigabe">Freigabe</button><button type="button" class="btn ghost small" data-rb="hand">+ Von Hand</button><button type="button" class="btn small" data-rb="upload">⇪ Wrapped hochladen</button>';
    html += '</div>';
    if (!all.length) {
      box.innerHTML = html + '<div class="rb-empty"><b>' + (mine ? 'Noch keine Rückblicke' : 'Hier gibt es noch keine Rückblicke') + '</b><p>' +
        (mine ? 'Spotify Wrapped, Discord, Twitch, YouTube Recap … Lade die Zusammenfassung hoch oder trag die Zahlen von Hand ein. Über die Jahre entsteht so deine eigene Statistik.' : '') + '</p></div>';
      return;
    }
    // Filter
    html += '<div class="rb-filter" role="group" aria-label="Dienst filtern"><button type="button" class="rb-chip' + (f === 'alle' ? ' on' : '') + '" data-f="alle" aria-pressed="' + (f === 'alle') + '">Alle <small>' + all.length + '</small></button>' +
      DIENSTE.map(function (x) { var n = counts[x[0]] || 0; return '<button type="button" class="rb-chip' + (f === x[0] ? ' on' : '') + '" data-f="' + x[0] + '" style="--c:' + x[3] + '"' + (n ? '' : ' disabled') + ' aria-pressed="' + (f === x[0]) + '"><i aria-hidden="true"></i>' + esc(x[1]) + (n ? ' <small>' + n + '</small>' : '') + '</button>'; }).join('') + '</div>';
    // Kennzahlen
    var ch = s.change == null ? '–' : (s.change > 0 ? '+' : '') + nf.format(s.change) + ' %';
    html += '<dl class="rb-kpis">' +
      '<div><dt>Stunden gesamt</dt><dd>' + nf.format(hours(s.total)) + '</dd><small>' + (s.est ? 'davon ≈ ' + nf.format(hours(s.est)) + ' geschätzt' : nf.format(s.total) + ' Minuten') + '</small></div>' +
      '<div><dt>Jahre</dt><dd>' + s.years.length + '</dd><small>' + (s.years.length ? s.years[0] + (s.years.length > 1 ? '–' + s.last : '') : '') + '</small></div>' +
      '<div><dt>Zum Vorjahr</dt><dd class="' + (s.change > 0 ? 'up' : s.change < 0 ? 'down' : '') + '">' + ch + '</dd><small>' + (s.change == null ? 'braucht zwei Jahre in Folge' : s.last + ' zu ' + s.prev + (s.estYear[s.last] || s.estYear[s.prev] ? ', mit Schätzung' : '')) + '</small></div>' +
      '<div><dt>Rückblicke</dt><dd>' + s.count + '</dd><small>' + (f === 'alle' ? Object.keys(counts).length + (Object.keys(counts).length === 1 ? ' Dienst' : ' Dienste') : (BY[f] || {}).name) + '</small></div></dl>';
    // Stunden pro Jahr, gestapelt nach Dienst
    var max = 0; s.years.forEach(function (y) { max = Math.max(max, s.byYear[y]); });
    if (s.years.length && max > 0) {
      var used = DIENSTE.filter(function (x) { return list.some(function (r) { return r.dienst === x[0] && r.minuten; }); });
      html += '<section class="rb-card"><h3>Stunden pro Jahr</h3><div class="rb-chart" style="--n:' + s.years.length + '">' + s.years.map(function (y) {
        var segs = DIENSTE.map(function (x) { var rs = list.filter(function (r) { return r.jahr === y && r.dienst === x[0]; }); return [x, rs.reduce(function (a, r) { return a + (r.minuten || 0); }, 0), rs.some(function (r) { return r.minuten_geschaetzt; })]; }).filter(function (z) { return z[1] > 0; });
        return '<div class="rb-col"><span class="rb-val">' + (s.estYear[y] ? '≈ ' : '') + nf.format(hours(s.byYear[y])) + '</span><div class="rb-stack" style="height:' + Math.max(2, Math.round(s.byYear[y] / max * 100)) + '%">' +
          segs.map(function (z) { return '<i' + (z[2] ? ' class="rb-est"' : '') + ' style="--c:' + z[0][3] + ';flex:' + z[1] + '" title="' + esc(z[0][1] + ' ' + y + ': ' + (z[2] ? '≈ ' : '') + fmtH(z[1]) + (z[2] ? ' (geschätzt)' : '')) + '"></i>'; }).join('') + '</div><b>' + y + '</b></div>';
      }).join('') + '</div>' +
        (used.length > 1 ? '<ul class="rb-legend">' + used.map(function (x) { return '<li style="--c:' + x[3] + '"><i aria-hidden="true"></i>' + esc(x[1]) + '</li>'; }).join('') + '</ul>' : '') + (s.est ? '<p class="rb-small">≈ / schraffiert: geschätzt, weil der Steam-Rückblick keine Stunden nennt.</p>' : '') + '</section>';
    }
    html += jahresvergleich(list);
    // Treueste Kuenstler / Songs / Genres
    var loyalArts = [['spiel', 'Treueste Spiele'], ['kanal', 'Treueste Kanäle'], ['kuenstler', 'Treueste Künstler'], ['song', 'Treueste Songs'], ['genre', 'Treueste Genres']].map(function (a) {
      return [a, loyal(list, a[0]).filter(function (e) { return a[0] !== 'spiel' || !KEIN_SPIEL.test(e.name); }).slice(0, 5)]; }).filter(function (x) { return x[1].length; });
    if (loyalArts.length) {
      html += '<section class="rb-card"><h3>Treueste Favoriten <small>wie oft in den Top 5 über die Jahre</small></h3><div class="rb-loyal">' + loyalArts.map(function (x) {
        return '<div><h4>' + esc(x[0][1]) + '</h4><ol>' + x[1].map(function (e) {
          return '<li><span class="rb-ln">' + esc(e.name) + '</span><span class="rb-times" title="' + esc(e.years.sort().join(', ')) + '">' + e.years.length + '×</span>' +
            '<span class="rb-dots" aria-hidden="true">' + s.years.map(function (y) { return '<i class="' + (e.years.indexOf(y) >= 0 ? 'on' : '') + '"></i>'; }).join('') + '</span></li>'; }).join('') + '</ol></div>';
      }).join('') + '</div></section>';
    }
    // Discord-Sidekicks ueber die Jahre
    var side = list.filter(function (r) { return r.dienst === 'discord' && r.eintraege.some(function (e) { return e.art === 'sidekick'; }); }).sort(function (a, b) { return b.jahr - a.jahr; });
    if (side.length) {
      html += '<section class="rb-card"><h3>Discord-Sidekicks über die Jahre</h3><div class="rb-years">' + side.map(function (r) {
        return '<div class="rb-yrow"><b>' + r.jahr + '</b><div class="rb-pills">' + r.eintraege.filter(function (e) { return e.art === 'sidekick'; }).map(function (e) { return '<span class="rb-pill side"><i>' + e.rang + '</i>' + esc(e.name) + '</span>'; }).join('') + '</div></div>'; }).join('') + '</div></section>';
    } else if (mine && !d.sidekicks && list.some(function (r) { return r.dienst === 'discord'; })) {
      html += '';
    }
    // Genres pro Jahr
    var gen = list.filter(function (r) { return r.eintraege.some(function (e) { return e.art === 'genre'; }); });
    var gy = {}; gen.forEach(function (r) { (gy[r.jahr] = gy[r.jahr] || []).push(r); });
    var gyears = Object.keys(gy).map(Number).sort(function (a, b) { return b - a; });
    if (gyears.length) {
      html += '<section class="rb-card"><h3>Genres pro Jahr</h3><div class="rb-years">' + gyears.map(function (y) {
        var names = []; gy[y].forEach(function (r) { r.eintraege.filter(function (e) { return e.art === 'genre'; }).forEach(function (e) { if (names.indexOf(e.name) < 0) names.push(e.name); }); });
        return '<div class="rb-yrow"><b>' + y + '</b><div class="rb-pills">' + names.slice(0, 8).map(function (n, i) { return '<span class="rb-pill' + (i < 3 ? ' top' : '') + '">' + esc(n) + '</span>'; }).join('') + '</div></div>'; }).join('') + '</div></section>';
    }
    // Alle Rueckblicke als Karten
    html += '<section class="rb-card rb-all"><h3>Alle Rückblicke</h3><div class="rb-cards">' + list.map(function (r) {
      var b = BY[r.dienst] || BY.sonstiges, top = r.eintraege.filter(function (e) { return e.art !== 'sidekick' || d.namen; }).slice().sort(function (a, c) { return a.rang - c.rang; });
      var firstArt = top.length ? top[0].art : null, tops = top.filter(function (e) { return e.art === firstArt; }).slice(0, 3);
      return '<article class="rb-c" style="--c:' + b.color + '"><header>' + badge(r.dienst) + '<div><b>' + esc(nameOf(r)) + '</b><small>' + r.jahr + '</small></div>' +
        (mine ? '<button type="button" class="rb-edit" data-edit="' + r.id + '" aria-label="' + esc(nameOf(r) + ' ' + r.jahr + ' bearbeiten') + '">✎</button>' : '') + '</header>' +
        '<p class="rb-h">' + (r.minuten != null ? (r.minuten_geschaetzt ? '≈ ' : '') + nf.format(hours(r.minuten)) + '<small> Std.' + (r.minuten_geschaetzt ? ' geschätzt' : '') + '</small>' : '<small>keine Zeit</small>') + '</p>' +
        (tops.length ? '<p class="rb-sub">' + esc(ARTEN[firstArt][0]) + '</p><ol class="rb-top">' + tops.map(function (e) { return '<li>' + esc(e.name) + '</li>'; }).join('') + '</ol>' : '') +
        ((r.werte || []).length ? '<p class="rb-werte">' + r.werte.slice(0, 3).map(function (x) { return '<span>' + esc(x.l) + ': <b>' + esc(x.v) + '</b></span>'; }).join('') + '</p>' : '') +
        '<footer>' + (r.bilder.length ? '🖼 ' + r.bilder.length + (r.bilder.length === 1 ? ' Bild' : ' Bilder') : '') + (r.quelle === 'scan' ? '<span>ausgelesen</span>' : '<span>von Hand</span>') + '</footer></article>';
    }).join('') + '</div></section>';
    box.innerHTML = html;
  }
  // Klicks im Reiter (einmal je Container)
  function wire(box, get, reload) {
    if (box._rbWired) return; box._rbWired = true;
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-rb], [data-f], [data-edit]'); if (!b) return;
      var x = get(); if (!x || !x.d) return;
      if (b.hasAttribute('data-f')) { x.st.filter = b.getAttribute('data-f'); paint(box, x.d, x.st); return; }
      var roh = x.roh || x.d;   // Bearbeiten und Hochladen nie mit der gefilterten Kopie (ausgeblendete Spiele, ohne.js)
      if (b.hasAttribute('data-edit')) { var r = roh.rueckblicke.filter(function (y) { return y.id === b.getAttribute('data-edit'); })[0]; if (r) formular(JSON.parse(JSON.stringify(r)), { onSaved: reload }); return; }
      var a = b.getAttribute('data-rb');
      if (a === 'upload') hochladen(roh, reload);
      else if (a === 'hand') formular({}, { onSaved: reload });
      else if (a === 'freigabe') freigabe(roh, function () { var y = get(); if (y && y.d) paint(box, y.d, y.st); });
    });
  }

  // ---------------------------------------------------------------- Einhaengen in die Gaming-Buehne
  var G = window.Gaming;
  if (G && document.querySelector('.stage .panels')) {
    var shownFor = null, st = { filter: 'alle' };
    function panel() {
      var p = document.getElementById('p-rb');
      if (p) return p;
      p = document.createElement('article');
      p.className = 'panel panel-wide panel-rb'; p.id = 'p-rb'; p.setAttribute('data-game', 'rb'); p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', 'tab-rb'); p.hidden = true;
      p.innerHTML = '<div class="info"><div class="info-head"><h2>Rückblicke</h2><span class="muted small">Wrapped &amp; Jahresrückblicke</span></div><div class="rb" id="rbBox"><div class="sk sk-block"></div></div></div>';
      var team = document.getElementById('p-team'), panels = document.querySelector('.stage .panels');
      panels.insertBefore(p, team && team.parentNode === panels ? team : null);
      wire(p.querySelector('#rbBox'), function () { var v = G.u.view(), id = v && v.owner && v.owner.id, c = id && cache[id]; if (!c || !c.d) return null; var roh = view(c.d, v); return { d: gefiltert(roh, v), roh: roh, st: st }; }, reloadMine);
      return p;
    }
    // Ansicht fuer das gerade gezeigte Profil ("Ansehen als": wie Freunde/Bekannte es sehen)
    function gefiltert(d, v) { return d && window.Ohne ? Ohne.rueckblicke(d, v && v.ohne ? v.ohne : d.ohne) : d; }
    function view(d, v) { return v && v.mine && v.badge && v.tier && v.tier !== 'owner' && v.tier !== 'me' ? asSeen(d, v.tier) : d; }
    function reloadMine() { var me = Api.user.id; load(me, true).then(function () { var v = G.u.view(); if (v && v.owner && v.owner.id === me) G.render(v); }); }
    var prevExtra = G.extra;
    G.extra = function (v) {
      if (prevExtra) prevExtra(v);
      var tabs = G.customTabs = (G.customTabs || []).filter(function (t) { return t.key !== 'rb'; });
      if (!v || v.demo || !window.Api || !Api.user || !v.owner || !v.owner.id) return;
      var id = v.owner.id, c = cache[id], p = panel();
      if (shownFor !== id) { shownFor = id; st.filter = 'alle'; }
      if (!c || !c.p) {
        load(id).then(function () { var now = G.u.view(); if (now && now.owner && now.owner.id === id && cache[id].status === 'ok') G.render(now); });
        return;
      }
      if (c.status !== 'ok' || !c.d) return;
      var d = gefiltert(view(c.d, v), v);
      if (!d || (!d.mine && !(d.rueckblicke || []).length)) return;   // andere: Reiter nur mit Freigabe und Inhalt
      var s = stats(d.rueckblicke);
      tabs.push({ key: 'rb', title: 'Rückblicke', sub: d.rueckblicke.length ? (s.est ? '≈ ' : '') + nf.format(hours(s.total)) + ' Std. · ' + s.years.length + (s.years.length === 1 ? ' Jahr' : ' Jahre') : 'Wrapped sammeln',
        color: '#ffcb05', word: 'RÜCKBLICKE', short: 'RB' });
      paint(p.querySelector('#rbBox'), d, st);
    };
  }

  window.Rueckblicke = { DIENSTE: DIENSTE, BY: BY, ARTEN: ARTEN, load: load, cache: cache, stats: stats, loyal: loyal, hours: hours, fmtH: fmtH, fmtR: fmtR, badge: badge, nameOf: nameOf,
    esc: esc, nf: nf, signed: signed, errText: errText, openDlg: openDlg, closeDlg: closeDlg, paint: paint, wire: wire, einstellungen: einstellungen, asSeen: asSeen };
})();
