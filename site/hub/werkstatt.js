// Hub, Reiter 3D: je Person eine Werkstatt (hub_werkstaetten), Modelle hinzufuegen, bearbeiten, melden.
// Daten und Rechte: supabase/16_hub_werkstatt.sql. Dateien liegen in privaten Buckets; was man laden darf, entscheidet
// die Datenbank, nicht diese Seite. Nutzt Fenster und Helfer aus hub.js (window.Hub).
(function () {
  'use strict';
  var H = window.Hub, $ = H.$, esc = H.esc;
  var box = $('werkstaetten'), liste = null, laden = null;
  var SEITEN = { 'printables.com': 'Printables', 'thingiverse.com': 'Thingiverse', 'makerworld.com': 'MakerWorld', 'cults3d.com': 'Cults3D' };
  var BILD_HOST = /^https:\/\/(media\.printables\.com|cdn\.thingiverse\.com|makerworld\.bblmw\.com|files\.cults3d\.com|images\.cults3d\.com|fbi\.cults3d\.com)\//;
  var vorschauCache = {};

  function seite(url) { var m = /^https:\/\/(?:www\.)?([^\/]+)\//.exec(url || ''); return m && SEITEN[m[1]] || ''; }
  function eigene() { return (liste || []).filter(function (p) { return p.me; })[0]; }
  function finde(id) {
    for (var i = 0; i < liste.length; i++) for (var j = 0; j < liste[i].modelle.length; j++)
      if (liste[i].modelle[j].id === id) return { p: liste[i], m: liste[i].modelle[j] };
    return null;
  }
  function knopf(act, text, extra) { return '<button class="btn ghost sm" type="button" data-act="' + act + '"' + (extra || '') + '>' + text + '</button>'; }

  function modellKarte(p, m) {
    var bild = m.vorschau
      ? '<canvas class="m3d" tabindex="0" role="img" aria-label="' + esc(m.titel) + ': 3D-Vorschau, mit Maus, Finger oder Pfeiltasten drehen" data-pfad="' + esc(m.vorschau) + '"></canvas><span class="m-hint">ziehen zum Drehen</span>'
      : m.bild_url && BILD_HOST.test(m.bild_url) ? '<img src="' + esc(m.bild_url) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
      : m.bild ? '<img data-pfad="' + esc(m.bild) + '" alt="">'
      : '<span class="m-leer" aria-hidden="true">🧊</span>';
    var admin = m.meldungen !== null && m.meldungen !== undefined;
    var k = [];
    if (m.url && seite(m.url)) k.push('<a class="btn ghost sm" href="' + esc(m.url) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(seite(m.url)) + ' ↗</a>');
    if (m.datei) k.push(knopf('laden', '↓ Datei (' + esc(String(m.typ || '').toUpperCase()) + ')'));
    else if (m.download && !Api.user) k.push('<a class="btn ghost sm" href="../gaming/#anmelden">Zum Herunterladen anmelden</a>');
    if (p.me) k.push(knopf('aendern', 'Bearbeiten'), knopf('loeschen', 'Löschen'));
    else if (Api.user) k.push(knopf('melden', 'Melden'));
    if (admin) k.push(knopf('aus', m.ausgeblendet ? 'Wieder zeigen' : 'Ausblenden'));
    return '<li class="mod' + (m.ausgeblendet ? ' aus' : '') + '" data-id="' + esc(m.id) + '"><div class="m-stage">' + bild + '</div>' +
      '<div class="m-body"><h3>' + esc(m.titel) + '</h3><p class="m-tags"><span class="kind' + (m.eigenes ? '' : ' k3') + '">' + (m.eigenes ? 'Eigenes Modell' : 'Fundstück') + '</span>' +
      (m.datei && p.me ? '<span class="kind k3">' + (m.download ? 'Download frei' : 'Download aus') + '</span>' : '') + '</p>' +
      (m.ausgeblendet ? '<p class="m-warn">Vom Admin ausgeblendet. Nur ' + (p.me ? 'du und die Admins sehen' : 'die Person und die Admins sehen') + ' diesen Eintrag.</p>' : '') +
      (admin && m.meldungen.length ? '<p class="m-warn">' + m.meldungen.length + (m.meldungen.length === 1 ? ' Meldung: ' : ' Meldungen: ') + esc(m.meldungen.filter(Boolean).join(' · ') || 'ohne Grund') + '</p>' : '') +
      '<div class="m-btns">' + k.join('') + '</div></div></li>';
  }
  function werkstatt(p) {
    var links = (p.links || []).filter(seite).map(function (l) {
      return '<a class="btn ghost sm" href="' + esc(l) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(seite(l)) + ' ↗</a>';
    }).join('');
    var n = p.modelle.length;
    return '<article class="werk hcard"><header class="w-kopf">' + H.avatar(p) + '<div class="w-name"><h2>' + esc(p.name) + (p.me ? ' <small>(du)</small>' : '') + '</h2>' +
      '<p>' + esc(p.spruch || (n + (n === 1 ? ' Modell' : ' Modelle'))) + '</p></div><div class="w-links">' + links +
      (p.me ? knopf('werkstatt', 'Werkstatt bearbeiten') : '') + '</div></header>' +
      (n ? '<ul class="mods">' + p.modelle.map(function (m) { return modellKarte(p, m); }).join('') + '</ul>' : '<p class="w-leer">Noch keine Modelle.</p>') + '</article>';
  }

  function zeichne() {
    if (window.Modell3D) Modell3D.leeren();
    box.removeAttribute('aria-busy');
    box.innerHTML = liste.length ? liste.map(werkstatt).join('')
      : '<div class="hub-empty"><b>Noch keine Werkstatt</b>Sei die erste Person und füge ein Modell hinzu.</div>';
    // Vorschauen erst holen, wenn die Karte in die Naehe kommt
    Array.prototype.forEach.call(box.querySelectorAll('[data-pfad]'), function (el) { if (nah) nah.observe(el); else holen(el); });
  }
  function holen(el) {
    var pfad = el.dataset.pfad;
    var v = vorschauCache[pfad] || (vorschauCache[pfad] = Api.download('hub-vorschau', pfad));
    v.then(function (blob) {
      if (!el.isConnected) return;
      if (el.tagName === 'IMG') { el.src = URL.createObjectURL(blob); return; }
      return blob.arrayBuffer().then(function (ab) {
        if (el.isConnected && !Modell3D.zeige(el, ab)) el.parentNode.innerHTML = '<span class="m-leer">3D geht in diesem Browser nicht</span>';
      });
    }).catch(function () { delete vorschauCache[pfad]; if (el.isConnected) el.parentNode.innerHTML = '<span class="m-leer">Vorschau nicht ladbar</span>'; });
  }
  var nah = window.IntersectionObserver && new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { nah.unobserve(e.target); holen(e.target); } });
  }, { rootMargin: '300px' });

  function hole() {
    laden = Api.rpcOpen('hub_werkstaetten').then(function (r) { liste = Array.isArray(r) ? r : []; zeichne(); })
      .catch(function () { laden = null; box.removeAttribute('aria-busy'); box.innerHTML = '<div class="hub-empty"><b>Die Werkstätten laden gerade nicht.</b>Bitte später noch einmal versuchen.</div>'; });
    return laden;
  }

  // ---------------------------------------------------------------- Fenster
  var dlg = $('mDlg'), body = $('mBody'), foot = $('mFoot'), ok = null;
  function fenster(titel, html, okText, onOk) {
    $('mTitel').textContent = titel;
    body.innerHTML = html + '<p class="f-fehler" id="fFehler" role="alert" hidden></p>';
    foot.innerHTML = '<button class="btn ghost" type="button" data-close>Abbrechen</button>' + (onOk ? '<button class="btn" type="button" id="fOk">' + okText + '</button>' : '');
    ok = onOk;
    if (onOk) $('fOk').addEventListener('click', function () {
      var b = this; b.disabled = true; meldung('');
      Promise.resolve().then(ok).then(function (weiter) { if (weiter === false) { b.disabled = false; return; } dlg.close(); return hole(); })
        .catch(function (e) { b.disabled = false; meldung(fehlertext(e)); });
    });
    H.open(dlg);
  }
  function meldung(t) { var f = $('fFehler'); if (f) { f.hidden = !t; f.textContent = t; } }
  function fehlertext(e) {
    var c = String((e && (e.code || e.message)) || '');
    if (/zu_viele_dateien|row-level|violates|Unauthorized/i.test(c)) return 'Das geht nicht: höchstens 10 Dateien je Person.';
    if (/zu_viele_modelle/.test(c)) return 'Höchstens 30 Modelle je Person.';
    if (/zu_gross|Payload too large|maximum allowed size/i.test(c)) return 'Die Datei ist zu groß (höchstens 20 MB).';
    if (/kaputt|leer/.test(c)) return 'Diese Datei konnte ich nicht lesen. Ist es wirklich eine STL- oder 3MF-Datei?';
    if (/network/.test(c)) return 'Keine Verbindung. Bitte noch einmal versuchen.';
    return 'Das hat nicht geklappt. Bitte noch einmal versuchen.';
  }
  var feld = function (label, id, attrs) { return '<label class="f-feld" for="' + id + '"><span>' + label + '</span><input id="' + id + '" ' + (attrs || '') + '></label>'; };
  var haken = function (label, id, an, aus) { return '<label class="f-haken"><input type="checkbox" id="' + id + '"' + (an ? ' checked' : '') + (aus ? ' disabled' : '') + '><span>' + label + '</span></label>'; };
  var LINK_HINWEIS = 'Nur Printables, Thingiverse, MakerWorld oder Cults3D (https://…).';
  function linkOk(u) { return /^https:\/\/(www\.)?(printables\.com|thingiverse\.com|makerworld\.com|cults3d\.com)\/[^\s"'<>\\]*$/.test(u) && u.length <= 300; }

  // Bild fuer die Karte verkleinern (laengste Seite 900 px, JPEG)
  function bildKlein(file) {
    return createImageBitmap(file).then(function (b) {
      var f = Math.min(1, 900 / Math.max(b.width, b.height)), c = document.createElement('canvas');
      c.width = Math.round(b.width * f); c.height = Math.round(b.height * f);
      var x = c.getContext('2d'); x.fillStyle = '#161615'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height);
      return new Promise(function (res) { c.toBlob(res, 'image/jpeg', 0.85); });
    });
  }

  function neu() {
    var linkBild = null, linkFuer = '';
    fenster('Modell hinzufügen',
      '<p class="hint">Sichtbar für alle, auch ohne Anmeldung, zusammen mit deinem Namen und Profilbild.</p>' +
      '<div class="f-zeile">' + feld('Link zum Modell', 'fUrl', 'type="url" inputmode="url" placeholder="https://www.printables.com/model/…" maxlength="300"') + knopf('pruefen', 'Link prüfen') + '</div>' +
      '<p class="hint" id="fLinkInfo">' + LINK_HINWEIS + '</p>' +
      feld('und/oder Datei (STL oder 3MF, höchstens 20 MB)', 'fDatei', 'type="file" accept=".stl,.3mf"') +
      '<p class="hint">Nur mit Datei dreht sich das Modell auf der Karte. Dafür wird eine vereinfachte Vorschau erzeugt, nicht die Datei selbst gezeigt.</p>' +
      feld('Titel', 'fTitel', 'type="text" maxlength="80"') +
      feld('Bild (nur ohne Datei nötig, wenn keins gefunden wird)', 'fBild', 'type="file" accept="image/*"') +
      haken('Das ist mein eigenes Modell', 'fEigen') +
      haken('Andere dürfen die Datei herunterladen (nur Angemeldete)', 'fDown', false, true),
      'Hinzufügen', async function () {
        var url = $('fUrl').value.trim(), titel = $('fTitel').value.trim(), datei = $('fDatei').files[0], bild = $('fBild').files[0];
        if (url && !linkOk(url)) { meldung(LINK_HINWEIS); return false; }
        if (!url && !datei) { meldung('Bitte einen Link eintragen oder eine Datei wählen.'); return false; }
        if (!titel) { meldung('Bitte einen Titel eintragen.'); return false; }
        var typ = datei && /\.(stl|3mf)$/i.exec(datei.name);
        if (datei && !typ) { meldung('Nur STL- oder 3MF-Dateien.'); return false; }
        if (datei && datei.size > 20 * 1024 * 1024) { meldung('Die Datei ist zu groß (höchstens 20 MB).'); return false; }
        var id = crypto.randomUUID ? crypto.randomUUID() : ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, function (c) { return (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16); });
        var ich = Api.user.id, row = { id: id, titel: titel, url: url || null, eigenes: $('fEigen').checked, download: !!datei && $('fDown').checked };
        if (url && linkFuer === url && linkBild && BILD_HOST.test(linkBild)) row.bild_url = linkBild;
        var hoch = [];
        try {
          if (datei) {
            typ = typ[1].toLowerCase();
            var vorschau = await Modell3D.ausDatei(await datei.arrayBuffer(), typ);
            row.datei = ich + '/' + id + '.' + typ;
            await Api.uploadNeu('hub-modelle', row.datei, datei, 'model/' + typ); hoch.push(['hub-modelle', row.datei]);
            row.vorschau = ich + '/' + id + '.hv';
            await Api.uploadNeu('hub-vorschau', row.vorschau, new Blob([vorschau]), 'application/octet-stream'); hoch.push(['hub-vorschau', row.vorschau]);
          }
          if (bild && !datei) {
            row.bild = ich + '/' + id + '.jpg'; delete row.bild_url;
            await Api.uploadNeu('hub-vorschau', row.bild, await bildKlein(bild), 'image/jpeg'); hoch.push(['hub-vorschau', row.bild]);
          }
          await Api.insert('hub_modell', row);
        } catch (e) {
          // nichts Halbes liegen lassen
          await Promise.all(hoch.map(function (h) { return Api.removeFiles(h[0], [h[1]]).catch(function () {}); }));
          throw e;
        }
      });
    $('fDatei').addEventListener('change', function () {
      var f = this.files[0];
      $('fDown').disabled = !f; if (!f) $('fDown').checked = false;
      if (f && !$('fTitel').value) $('fTitel').value = f.name.replace(/\.(stl|3mf)$/i, '').replace(/[_-]+/g, ' ').slice(0, 80);
    });
    body.querySelector('[data-act="pruefen"]').addEventListener('click', function () {
      var url = $('fUrl').value.trim(), b = this, info = $('fLinkInfo');
      if (!linkOk(url)) { info.textContent = LINK_HINWEIS; return; }
      b.disabled = true; info.textContent = 'Ich schaue nach …';
      Api.fn('hub-link-preview', { url: url }).then(function (r) {
        linkFuer = url; linkBild = r.bild;
        if (r.titel && !$('fTitel').value) $('fTitel').value = r.titel;
        info.textContent = r.manuell ? 'Diese Seite lässt sich nicht automatisch auslesen. Titel (und bei Bedarf ein Bild) bitte selbst eintragen.'
          : 'Gefunden: ' + r.titel + (r.bild ? ' (mit Vorschaubild)' : ' (ohne Bild)');
      }).catch(function () { info.textContent = 'Nachschauen ging nicht. Titel bitte selbst eintragen.'; })
        .finally(function () { b.disabled = false; });
    });
  }

  function aendern(m) {
    fenster('Modell bearbeiten',
      feld('Titel', 'fTitel', 'type="text" maxlength="80" value="' + esc(m.titel) + '"') +
      feld('Link zum Modell', 'fUrl', 'type="url" maxlength="300" value="' + esc(m.url || '') + '"') +
      haken('Das ist mein eigenes Modell', 'fEigen', m.eigenes) +
      haken('Andere dürfen die Datei herunterladen (nur Angemeldete)', 'fDown', m.download, !m.vorschau),
      'Speichern', async function () {
        var url = $('fUrl').value.trim(), titel = $('fTitel').value.trim();
        if (url && !linkOk(url)) { meldung(LINK_HINWEIS); return false; }
        if (!url && !m.vorschau) { meldung('Ohne Datei braucht der Eintrag einen Link.'); return false; }
        if (!titel) { meldung('Bitte einen Titel eintragen.'); return false; }
        var patch = { titel: titel, url: url || null, eigenes: $('fEigen').checked, download: !!m.vorschau && $('fDown').checked };
        if (url !== (m.url || '')) patch.bild_url = null;
        await Api.update('hub_modell', 'id=eq.' + m.id, patch);
      });
  }

  function loeschen(m) {
    fenster('Modell löschen', '<p>„' + esc(m.titel) + '“ mit Datei und Vorschau endgültig löschen?</p>', 'Endgültig löschen', async function () {
      // erst die Zeile: damit ist das Modell sofort unsichtbar, dann die Dateien
      await Api.remove('hub_modell', 'id=eq.' + m.id);
      var ich = Api.user.id, v = [m.vorschau, m.bild].filter(Boolean);
      if (m.vorschau) await Api.removeFiles('hub-modelle', [ich + '/' + m.id + '.' + m.typ]).catch(function () {});
      if (v.length) await Api.removeFiles('hub-vorschau', v).catch(function () {});
    });
  }

  function werkstattBearbeiten() {
    var p = eigene() || { spruch: '', links: [] }, links = (p.links || []).slice(0, 4);
    fenster('Deine Werkstatt',
      feld('Spruch', 'fSpruch', 'type="text" maxlength="160" value="' + esc(p.spruch) + '"') +
      [0, 1, 2, 3].map(function (i) { return feld('Link zu deinem Profil ' + (i + 1), 'fLink' + i, 'type="url" maxlength="300" placeholder="https://www.printables.com/@…" value="' + esc(links[i] || '') + '"'); }).join('') +
      '<p class="hint">' + LINK_HINWEIS + ' Sichtbar für alle.</p>',
      'Speichern', async function () {
        var l = [0, 1, 2, 3].map(function (i) { return $('fLink' + i).value.trim(); }).filter(Boolean);
        if (!l.every(linkOk)) { meldung(LINK_HINWEIS); return false; }
        await Api.upsert('hub_werkstatt', { owner: Api.user.id, spruch: $('fSpruch').value.trim(), links: l });
      });
  }

  function melden(m) {
    fenster('Modell melden', '<p>„' + esc(m.titel) + '“ den Admins melden.</p>' + feld('Grund (freiwillig)', 'fGrund', 'type="text" maxlength="300"'), 'Melden', async function () {
      await Api.rpc('hub_melden', { p_modell: m.id, p_grund: $('fGrund').value });
      fenster('Danke', '<p>Die Meldung ist bei den Admins.</p>');
      return false;
    });
  }

  function herunterladen(m, b) {
    b.disabled = true;
    Api.download('hub-modelle', m.datei).then(function (blob) {
      var a = document.createElement('a'), u = URL.createObjectURL(blob);
      a.href = u; a.download = (m.titel.replace(/[^\wäöüÄÖÜß .-]+/g, '').trim() || 'modell') + '.' + m.typ;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 10000);
    }).catch(function () { b.textContent = 'Nicht möglich'; }).finally(function () { b.disabled = false; });
  }

  box.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var act = b.dataset.act;
    if (act === 'werkstatt') return werkstattBearbeiten();
    var f = finde(b.closest('[data-id]').dataset.id); if (!f) return;
    if (act === 'laden') herunterladen(f.m, b);
    else if (act === 'aendern') aendern(f.m);
    else if (act === 'loeschen') loeschen(f.m);
    else if (act === 'melden') melden(f.m);
    else if (act === 'aus') { b.disabled = true; Api.rpc('hub_admin_ausblenden', { p_modell: f.m.id, p_aus: !f.m.ausgeblendet }).then(hole, function () { b.disabled = false; }); }
  });
  $('neuModell').addEventListener('click', neu);
  $('neuModell').hidden = !Api.user;
  $('anmeldenModell').hidden = !!Api.user;

  window.HubWerkstatt = function () { return laden || hole(); };
})();
