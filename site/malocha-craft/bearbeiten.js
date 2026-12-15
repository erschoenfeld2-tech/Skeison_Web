// Malochcraft 4: "Seite bearbeiten" fuer freigeschaltete Admins (Termine, Regeln, Brett, Mods, Verlauf) und fuer
// Skeison-Admins zusaetzlich "Bearbeiter" (per Freundescode freischalten). Speichert ueber mc_seite_speichern
// (supabase/malochcraft_bearbeiten.sql). Bewusst einfach gehalten: grosse Felder, eine Zeile = ein Punkt, ein Speichern-Knopf.
(function () {
  'use strict';
  var MC = window.MC; if (!MC) return;
  var $ = function (id) { return document.getElementById(id); }, el = MC.el;
  var dlg = $('bearbeiten-pop'), box = $('ed-inhalt'), fehlerBox = $('ed-fehler');
  var entwurf = null, original = '', tab = 'termine', geladenHinweis = '';
  var TABS = [['termine', 'Termine'], ['regeln', 'Regeln'], ['brett', 'Brett'], ['mods', 'Mods'], ['handbuch', 'Handbuch'], ['verlauf', 'Verlauf'], ['bearbeiter', 'Bearbeiter']];
  var FEHLER = {
    keine_rechte: 'Du bist (nicht mehr) zum Bearbeiten freigeschaltet. Frag Eric.',
    veraltet: 'Jemand anderes hat in der Zwischenzeit gespeichert. Tippe auf „Neuesten Stand holen“ und mach deine Änderung danach noch einmal.',
    zu_gross: 'Das ist zu viel Text auf einmal. Bitte etwas kürzen.',
    not_admin: 'Das dürfen nur Skeison-Admins.',
    code_unbekannt: 'Kein Skeison-Konto mit diesem Code oder dieser E-Mail gefunden. Bitte noch einmal prüfen.',
    network: 'Keine Verbindung. Bitte später noch einmal versuchen.'
  };
  function kopie(x) { return JSON.parse(JSON.stringify(x || {})); }
  function heute() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function zeigeFehler(e) {
    var code = (e && (e.code || e.message)) || '';
    var t = FEHLER[code] || 'Das hat nicht geklappt (' + (code || 'unbekannter Fehler') + '). Bitte noch einmal versuchen.';
    fehlerBox.textContent = ''; fehlerBox.appendChild(document.createTextNode(t));
    if (code === 'veraltet') {
      var b = el('button', 'btn klein ghost', 'Neuesten Stand holen'); b.type = 'button';
      b.addEventListener('click', function () { MC.neuLaden().then(function () { oeffnen(true); }); });
      fehlerBox.appendChild(document.createTextNode(' ')); fehlerBox.appendChild(b);
    }
    fehlerBox.hidden = false;
  }
  function geaendert() { return entwurf && JSON.stringify(entwurf) !== original; }

  // ---------- Bausteine fuer Formulare ----------
  var uid = 0;
  function feld(label, input, hilfe) {
    var w = el('div', 'ed-feld'), id = 'ed-' + (++uid), l = el('label', '', label); l.htmlFor = id; input.id = id;
    w.appendChild(l); w.appendChild(input); if (hilfe) w.appendChild(el('p', 'muted klein', hilfe)); return w;
  }
  function eingabe(wert, beiAenderung, opts) {
    opts = opts || {};
    var i = el(opts.mehrzeilig ? 'textarea' : 'input'); if (!opts.mehrzeilig) i.type = opts.typ || 'text';
    i.value = wert == null ? '' : wert; if (opts.max) i.maxLength = opts.max; if (opts.zeilen) i.rows = opts.zeilen; if (opts.platzhalter) i.placeholder = opts.platzhalter;
    i.addEventListener('input', function () { beiAenderung(i.value); });
    return i;
  }
  function knopf(text, cls, fn, label) { var b = el('button', 'btn klein ' + (cls || 'ghost'), text); b.type = 'button'; if (label) b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; }
  function verschieben(liste, i, d) { var j = i + d; if (j < 0 || j >= liste.length) return; var x = liste[i]; liste[i] = liste[j]; liste[j] = x; zeichne(); }
  function zeilenKnoepfe(liste, i, was) {
    var r = el('div', 'ed-zeile-knoepfe');
    var hoch = knopf('↑', '', function () { verschieben(liste, i, -1); }, was + ' nach oben'); hoch.disabled = i === 0;
    var runter = knopf('↓', '', function () { verschieben(liste, i, 1); }, was + ' nach unten'); runter.disabled = i === liste.length - 1;
    r.appendChild(hoch); r.appendChild(runter);
    r.appendChild(knopf('Entfernen', 'ghost rot', function () { if (confirm(was + ' wirklich entfernen?')) { liste.splice(i, 1); zeichne(); } }));
    return r;
  }

  // ---------- Reiter ----------
  function terminForm(key, label) {
    var t = entwurf.termine[key] = entwurf.termine[key] || { status: 'geplant', datum: null, uhrzeit: '', notiz: '' };
    var k = el('fieldset', 'karte ed-karte'); k.appendChild(el('legend', '', label));
    var seg = el('div', 'segment ed-status'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', label + ': Zustand');
    [['geplant', 'Geplant'], ['verschoben', 'Verschoben'], ['offen', 'Offen']].forEach(function (s) {
      var b = el('button', '', s[1]); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', t.status === s[0] ? 'true' : 'false');
      b.addEventListener('click', function () { t.status = s[0]; zeichne(); }); seg.appendChild(b);
    });
    k.appendChild(seg);
    var reihe = el('div', 'ed-reihe');
    reihe.appendChild(feld('Datum', eingabe(t.datum || '', function (v) { t.datum = v || null; }, { typ: 'date' })));
    reihe.appendChild(feld('Uhrzeit (wenn bekannt)', eingabe(t.uhrzeit || '', function (v) { t.uhrzeit = v; }, { typ: 'time' })));
    k.appendChild(reihe);
    var leeren = knopf('Datum entfernen („Termin folgt“)', 'ghost', function () { t.datum = null; t.uhrzeit = ''; zeichne(); }); leeren.hidden = !t.datum; k.appendChild(leeren);
    k.appendChild(feld('Text darunter', eingabe(t.notiz || '', function (v) { t.notiz = v; }, { mehrzeilig: true, zeilen: 2, max: 300, platzhalter: 'z. B. Treffpunkt am Spawn' })));
    return k;
  }
  var REITER = {
    termine: function () {
      entwurf.termine = entwurf.termine || {};
      box.appendChild(el('p', 'muted', '„Offen“: Die Startseite zeigt „Der … ist offen!“. „Geplant“ mit Datum: Countdown. „Verschoben“: mit neuem Datum oder ohne („neuer Termin folgt“).'));
      box.appendChild(terminForm('nether', 'Nether')); box.appendChild(terminForm('end', 'End'));
    },
    regeln: function () {
      var liste = entwurf.regeln = entwurf.regeln || [];
      box.appendChild(el('p', 'muted', 'Jede Zeile im Textfeld wird ein Punkt. Die Nummern setzt die Seite selbst.'));
      liste.forEach(function (r, i) {
        var k = el('fieldset', 'karte ed-karte'); k.appendChild(el('legend', '', 'Regel ' + (i + 1)));
        k.appendChild(feld('Überschrift', eingabe(r.titel, function (v) { r.titel = v; }, { max: 80 })));
        k.appendChild(feld('Punkte (eine Zeile pro Punkt)', eingabe((r.punkte || []).join('\n'), function (v) { r.punkte = v.split('\n'); }, { mehrzeilig: true, zeilen: Math.max(3, (r.punkte || []).length + 1), max: 3000 })));
        k.appendChild(zeilenKnoepfe(liste, i, 'Regel')); box.appendChild(k);
      });
      box.appendChild(knopf('+ Regel', 'ghost', function () { liste.push({ titel: '', punkte: [] }); zeichne(); fokusLetzte(); }));
    },
    brett: function () {
      var liste = entwurf.hinweise = entwurf.hinweise || [];
      box.appendChild(el('p', 'muted', 'Angepinnte Hinweise stehen oben. Neue Hinweise bekommen das heutige Datum und deinen Namen.'));
      liste.forEach(function (h, i) {
        var k = el('fieldset', 'karte ed-karte'); k.appendChild(el('legend', '', 'Hinweis' + (h.datum ? ' vom ' + new Date(h.datum).toLocaleDateString('de-DE') : '')));
        k.appendChild(feld('Überschrift', eingabe(h.titel, function (v) { h.titel = v; }, { max: 100 })));
        k.appendChild(feld('Text', eingabe(h.text, function (v) { h.text = v; }, { mehrzeilig: true, zeilen: 3, max: 600 })));
        var pin = el('label', 'ed-check'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!h.angepinnt;
        cb.addEventListener('change', function () { h.angepinnt = cb.checked; }); pin.appendChild(cb); pin.appendChild(document.createTextNode(' Oben anpinnen'));
        k.appendChild(pin); k.appendChild(zeilenKnoepfe(liste, i, 'Hinweis')); box.appendChild(k);
      });
      box.appendChild(knopf('+ Hinweis', 'ghost', function () { liste.unshift({ titel: '', text: '', datum: heute(), von: MC.rechte.name || 'Admins', angepinnt: false }); zeichne(); fokusErste(); }));
    },
    mods: function () {
      var liste = entwurf.mods = entwurf.mods || [];
      liste.forEach(function (m, i) {
        var k = el('fieldset', 'karte ed-karte ed-mod'); k.appendChild(el('legend', '', 'Mod ' + (i + 1)));
        var reihe = el('div', 'ed-reihe');
        reihe.appendChild(feld('Name', eingabe(m.name, function (v) { m.name = v; }, { max: 60 })));
        reihe.appendChild(feld('Kurze Beschreibung', eingabe(m.text, function (v) { m.text = v; }, { max: 120 })));
        k.appendChild(reihe); k.appendChild(zeilenKnoepfe(liste, i, 'Mod')); box.appendChild(k);
      });
      box.appendChild(knopf('+ Mod', 'ghost', function () { liste.push({ name: '', text: '' }); zeichne(); fokusLetzte(); }));
      box.appendChild(feld('Hinweis unter der Liste', eingabe(entwurf.modsHinweis || '', function (v) { entwurf.modsHinweis = v; }, { max: 200 })));
    },
    handbuch: function () {
      var liste = entwurf.handbuch = entwurf.handbuch || [];
      box.appendChild(el('p', 'muted', 'Jedes Kapitel ist eine aufklappbare Karte. Jede Zeile im Text wird ein eigener Absatz.'));
      var ent = el('label', 'ed-check'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!entwurf.handbuchEntwurf;
      cb.addEventListener('change', function () { entwurf.handbuchEntwurf = cb.checked; }); ent.appendChild(cb); ent.appendChild(document.createTextNode(' Oben „Entwurf – wird noch ergänzt“ anzeigen'));
      box.appendChild(ent);
      liste.forEach(function (k, i) {
        var f = el('fieldset', 'karte ed-karte'); f.appendChild(el('legend', '', 'Kapitel ' + (i + 1)));
        f.appendChild(feld('Überschrift', eingabe(k.titel, function (v) { k.titel = v; }, { max: 80 })));
        f.appendChild(feld('Text', eingabe(k.text, function (v) { k.text = v; }, { mehrzeilig: true, zeilen: 5, max: 4000 })));
        f.appendChild(zeilenKnoepfe(liste, i, 'Kapitel')); box.appendChild(f);
      });
      box.appendChild(knopf('+ Kapitel', 'ghost', function () { liste.push({ titel: '', text: '' }); zeichne(); fokusLetzte(); }));
    },
    verlauf: function () {
      box.appendChild(el('p', 'muted', 'Frühere Fassungen der Seite. „Diese Fassung laden“ holt sie in die Felder; übernommen wird sie erst mit „Speichern“.'));
      var ul = el('ul', 'ed-liste'); ul.appendChild(el('li', 'muted', 'Wird geladen …')); box.appendChild(ul);
      SkKonto.api().then(function (A) { return A.rpc('mc_verlauf_liste', { p_seite: MC.seite }); }).then(function (rows) {
        ul.textContent = '';
        if (!rows || !rows.length) ul.appendChild(el('li', 'muted', 'Noch keine früheren Fassungen.'));
        (rows || []).forEach(function (r) {
          var li = el('li'); li.appendChild(el('span', '', new Date(r.zeit).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' Uhr' + (r.name ? ' · ' + r.name : '')));
          li.appendChild(knopf('Diese Fassung laden', 'ghost', function () {
            SkKonto.api().then(function (A) { return A.rpc('mc_verlauf_inhalt', { p_id: r.id }); }).then(function (x) {
              entwurf = kopie(x); geladenHinweis = 'Fassung vom ' + li.firstChild.textContent + ' geladen. Zum Übernehmen „Speichern“ tippen.'; tab = 'termine'; zeichne();
            }, zeigeFehler);
          }));
          ul.appendChild(li);
        });
      }, function (e) { ul.textContent = ''; zeigeFehler(e); });
    },
    bearbeiter: function () {
      box.appendChild(el('p', 'muted', 'Wer hier steht, darf Termine, Regeln, Brett, Mods und Handbuch ändern. Freischalten geht mit dem Freundescode (5 Zeichen, steht bei jedem im Skeison-Konto und unter „Für Admins“) oder mit der E-Mail-Adresse des Kontos.'));
      var form = el('form', 'ed-reihe ed-code'), code = eingabe('', function () {}, { max: 120, platzhalter: 'K7Q2M oder name@mail.de' });
      code.autocapitalize = 'none'; code.autocomplete = 'off'; code.spellcheck = false;
      form.appendChild(feld('Freundescode oder E-Mail', code)); var add = el('button', 'btn klein', 'Freischalten'); add.type = 'submit'; form.appendChild(add);
      box.appendChild(form);
      var ul = el('ul', 'ed-liste'); box.appendChild(ul);
      function liste() {
        ul.textContent = ''; ul.appendChild(el('li', 'muted', 'Wird geladen …'));
        SkKonto.api().then(function (A) { return A.rpc('mc_bearbeiter_liste', { p_seite: MC.seite }); }).then(function (rows) {
          ul.textContent = '';
          if (!rows || !rows.length) ul.appendChild(el('li', 'muted', 'Noch niemand freigeschaltet. Skeison-Admins dürfen immer.'));
          (rows || []).forEach(function (r) {
            var li = el('li'); li.appendChild(el('span', '', (r.avatar || '') + ' ' + r.name + ' · #' + r.code));
            li.appendChild(knopf('Entfernen', 'ghost rot', function () {
              if (!confirm(r.name + ' darf danach nicht mehr bearbeiten. Weiter?')) return;
              SkKonto.api().then(function (A) { return A.rpc('mc_bearbeiter_setzen', { p_seite: MC.seite, p_code: r.code, p_an: false }); }).then(function () { MC.toast(r.name + ' entfernt'); liste(); }, zeigeFehler);
            }));
            ul.appendChild(li);
          });
        }, function (e) { ul.textContent = ''; zeigeFehler(e); });
      }
      form.addEventListener('submit', function (e) {
        e.preventDefault(); fehlerBox.hidden = true;
        var c = code.value.trim(); if (c.indexOf('@') < 0) { c = c.replace(/[^a-z0-9]/gi, '').toUpperCase(); if (c.length !== 5) return zeigeFehler({ code: 'code_unbekannt' }); }
        SkKonto.api().then(function (A) { return A.rpc('mc_bearbeiter_setzen', { p_seite: MC.seite, p_code: c, p_an: true }); }).then(function (name) {
          MC.toast((name || 'Person') + ' ist freigeschaltet'); code.value = ''; liste();
        }, zeigeFehler);
      });
      liste();
    }
  };
  function fokusLetzte() { var f = box.querySelectorAll('fieldset'); var x = f[f.length - 1]; if (x) { x.scrollIntoView({ block: 'center' }); var i = x.querySelector('input,textarea'); if (i) i.focus(); } }
  function fokusErste() { var x = box.querySelector('fieldset'); if (x) { x.scrollIntoView({ block: 'center' }); var i = x.querySelector('input,textarea'); if (i) i.focus(); } }

  function zeichne() {
    var tabs = $('ed-tabs'); tabs.textContent = '';
    TABS.forEach(function (t) {
      if (t[0] === 'bearbeiter' && !MC.rechte.admin) return;
      var b = el('button', 'chip', t[1]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', tab === t[0] ? 'true' : 'false');
      b.addEventListener('click', function () { tab = t[0]; fehlerBox.hidden = true; zeichne(); }); tabs.appendChild(b);
    });
    box.textContent = '';
    if (geladenHinweis && tab !== 'verlauf' && tab !== 'bearbeiter') box.appendChild(el('p', 'ed-info', geladenHinweis));
    REITER[tab]();
    $('ed-speichern').hidden = tab === 'bearbeiter';
  }

  // Leere Eintraege weglassen, Leerzeichen abschneiden
  function aufraeumen(x) {
    var y = kopie(x);
    y.regeln = (y.regeln || []).map(function (r) { return { titel: String(r.titel || '').trim(), punkte: (r.punkte || []).map(function (p) { return String(p).trim(); }).filter(Boolean) }; })
      .filter(function (r) { return r.titel || r.punkte.length; });
    y.hinweise = (y.hinweise || []).map(function (h) { return { titel: String(h.titel || '').trim(), text: String(h.text || '').trim(), datum: h.datum || null, von: h.von || 'Admins', angepinnt: !!h.angepinnt }; })
      .filter(function (h) { return h.titel || h.text; });
    y.mods = (y.mods || []).map(function (m) { return { name: String(m.name || '').trim(), text: String(m.text || '').trim() }; }).filter(function (m) { return m.name; });
    y.modsHinweis = String(y.modsHinweis || '').trim();
    y.handbuch = (y.handbuch || []).map(function (k) { return { titel: String(k.titel || '').trim(), text: String(k.text || '').trim() }; }).filter(function (k) { return k.titel || k.text; });
    y.handbuchEntwurf = !!y.handbuchEntwurf;
    ['nether', 'end'].forEach(function (k) { var t = (y.termine || {})[k]; if (t) { t.notiz = String(t.notiz || '').trim(); t.uhrzeit = t.datum ? (t.uhrzeit || '') : ''; } });
    return y;
  }

  function oeffnen(neu, zuTab) {
    if (!MC.rechte.bearbeiten) return;
    fehlerBox.hidden = true; geladenHinweis = '';
    if (MC.quelle !== 'db') { MC.toast('Die Inhalte sind gerade nicht erreichbar. Bitte später noch einmal.'); MC.neuLaden().catch(function () {}); return; }
    if (neu || !entwurf || !geaendert()) { entwurf = kopie(MC.inhalt); original = JSON.stringify(entwurf); tab = neu === true ? tab : 'termine'; }
    if (zuTab) tab = zuTab;
    $('bearbeiten-stand').textContent = MC.stand ? 'Zuletzt gespeichert ' + MC.vor(MC.stand) : '';
    zeichne();
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); document.documentElement.classList.add('pop-open'); }
  }
  function schliessen() {
    if (geaendert() && !confirm('Deine Änderungen sind noch nicht gespeichert. Trotzdem schließen?')) return;
    entwurf = null; dlg.close();
  }
  $('bearbeiten-oeffnen').addEventListener('click', function () { oeffnen(); });
  // Stifte an den Bereichen: nur fuer Bearbeiter sichtbar, oeffnen direkt den passenden Reiter
  var stifte = Array.prototype.slice.call(document.querySelectorAll('.stift'));
  stifte.forEach(function (s) { s.addEventListener('click', function () { oeffnen(false, s.getAttribute('data-edit')); }); });
  function stifteZeigen() { stifte.forEach(function (s) { s.hidden = !MC.rechte.bearbeiten; }); }
  document.addEventListener('mc:rechte', stifteZeigen); stifteZeigen();
  dlg.addEventListener('close', function () { document.documentElement.classList.remove('pop-open'); });
  dlg.addEventListener('cancel', function (e) { if (geaendert()) { e.preventDefault(); schliessen(); } });
  // Klick neben das Fenster schliesst nur, wenn Druecken UND Loslassen auf dem Hintergrund waren
  var downOn = false;
  dlg.addEventListener('pointerdown', function (e) { downOn = e.target === dlg; });
  dlg.addEventListener('click', function (e) {
    var bg = downOn && e.target === dlg; downOn = false;
    var z = e.target.closest('[data-close]');
    if (bg || z) { if (z && z.tagName === 'A' && geaendert() && !confirm('Deine Änderungen sind noch nicht gespeichert. Trotzdem weg?')) { e.preventDefault(); return; } if (z && z.tagName === 'A') { entwurf = null; dlg.close(); return; } schliessen(); }
  });
  $('ed-speichern').addEventListener('click', function () {
    var knopfS = $('ed-speichern'), daten = aufraeumen(entwurf);
    if (!geaendert() && !geladenHinweis) { MC.toast('Nichts geändert'); return; }
    if (!confirm('Jetzt speichern? Die Änderungen sind danach sofort für alle sichtbar. (Im Verlauf lässt sich alles zurückholen.)')) return;
    fehlerBox.hidden = true; knopfS.disabled = true; knopfS.textContent = 'Speichert …';
    SkKonto.api().then(function (A) { return A.rpc('mc_seite_speichern', { p_seite: MC.seite, p_inhalt: daten, p_stand: MC.stand }); }).then(function (stand) {
      MC.stand = stand; MC.zeichne(daten); entwurf = null; dlg.close();
      MC.toast('Gespeichert – für alle sichtbar');
    }, zeigeFehler).then(function () { knopfS.disabled = false; knopfS.textContent = 'Speichern'; });
  });
  window.addEventListener('beforeunload', function (e) { if (dlg.open && geaendert()) { e.preventDefault(); e.returnValue = ''; } });
})();
