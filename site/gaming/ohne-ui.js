// Spiele ausblenden (nur im eigenen Profil): dezentes "⋮" im Kopf der Spiele-Reiter (Steam, Launcher, eigene Spiele,
// Statistik) mit Menue und Auswahlfenster. Filter und Speicherform: ohne.js. Laeuft nach extra.js (Gaming.extra).
(function () {
  'use strict';
  var G = window.Gaming, O = window.Ohne;
  if (!G || !O) return;
  var el = G.u.el, offen = null;

  function schliessen() { if (!offen) return; offen.menu.hidden = true; offen.btn.setAttribute('aria-expanded', 'false'); offen = null; }
  document.addEventListener('click', function (e) { if (offen && !e.target.closest('.ohne-menu-wrap')) schliessen(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && offen) { var b = offen.btn; schliessen(); b.focus(); } });

  function knopf(head, quelle, name) {
    var wrap = el('span', 'ohne-menu-wrap'), btn = el('button', 'ohne-dots', '⋮'), menu = el('div', 'ohne-menu');
    btn.type = 'button'; btn.setAttribute('aria-label', name + ': mehr'); btn.setAttribute('aria-haspopup', 'true'); btn.setAttribute('aria-expanded', 'false');
    var item = el('button', '', 'Spiel ausblenden'); item.type = 'button'; menu.appendChild(item); menu.hidden = true;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var war = offen && offen.menu === menu; schliessen();
      if (!war) { menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); offen = { menu: menu, btn: btn }; item.focus(); }
    });
    item.addEventListener('click', function () { schliessen(); fenster(quelle, name); });
    wrap.appendChild(btn); wrap.appendChild(menu); head.appendChild(wrap);
  }

  // Alle Spiele eines Reiters (quelle: 'steam', 'c-<id>' oder 'alle'), ungefiltert
  function spiele(v, quelle) {
    var map = {}, roh = v.roh || { steam: [], custom: [] };
    function add(appid, name, stunden, steam, bild) {
      if (!name) return;
      var k = O.key(appid, name), x = map[k] = map[k] || { k: k, appid: appid || null, n: name, h: 0, steam: false, bild: '' };
      x.h = Math.max(x.h, +stunden || 0); if (steam) x.steam = true; if (bild) x.bild = bild;
    }
    if (quelle === 'steam' || quelle === 'alle') roh.steam.forEach(function (s) {
      (s.library && s.library.length ? s.library : s.top || []).forEach(function (g) { add(g.appid, g.name, g.hours, true); });
    });
    roh.custom.forEach(function (g) {
      if (quelle !== 'alle' && quelle !== 'c-' + g.id) return;
      if (g.launcher || (g.games && g.games.length)) (g.games || []).forEach(function (x) { if (x) add(x.a, x.n, x.h, false, x.i); });
      else add(g.appid, g.name, g.hours, false, g.image);
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }

  var WAHL = [['a', 'Ganz'], ['z', 'Spielzeit'], ['k', 'Kosten']];
  function fenster(quelle, name) {
    var R = window.Rueckblicke, v = G.u.view();
    if (!R || !v || !v.mine) return;
    var liste = (v.ohne || []).map(function (e) { return Object.assign({}, e); }), find = O.finder(liste);
    var alle = spiele(v, quelle), q = '';
    var w = R.openDlg('Spiele ausblenden', quelle === 'alle' ? 'Alle Spiele' : name, 'ohne-dlg');
    var intro = el('p', 'rb-lead', '„Ganz“ nimmt das Spiel aus Listen und Zahlen. „Spielzeit“ und „Kosten“ lassen nur das jeweils weg. Gilt auch für Besucher; gelöscht wird nichts.');
    var such = el('input', 'ohne-q'); such.type = 'search'; such.placeholder = 'Spiel suchen'; such.setAttribute('aria-label', 'Spiel suchen');
    var out = el('div', 'ohne-out'), msg = el('p', 'rb-msg'); msg.hidden = true;
    w.body.appendChild(intro); w.body.appendChild(msg); w.body.appendChild(such); w.body.appendChild(out);
    such.addEventListener('input', function () { q = such.value.trim().toLowerCase(); malen(); });

    var eintrag = function (x) { return liste.filter(function (e) { return e.k === x.k || O.nkey(e.n) === O.nkey(x.n); })[0]; };
    function setzen(x, c) {
      var e = eintrag(x), alt = e ? e.w : '', neu;
      if (c === 'a') neu = O.ganz(alt) ? '' : 'a';
      else {
        var an = { z: alt.indexOf('z') >= 0, k: alt.indexOf('k') >= 0 }; an[c] = !an[c];
        neu = (an.z ? 'z' : '') + (an.k ? 'k' : '');
      }
      var vorher = liste.slice();
      liste = liste.filter(function (y) { return y !== e; });
      if (neu) liste.push({ k: x.k, n: x.n.slice(0, 80), w: neu });
      msg.hidden = true; malen();
      var f = out.querySelector('[data-k="' + x.k + '"] [data-w="' + c + '"]'); if (f) f.focus();
      window.GProfile.saveOhne(liste).catch(function (err) {
        liste = vorher; malen();
        msg.textContent = err && err.message === 'zu_viele' ? 'Mehr Spiele passen nicht in die Liste. Blende zuerst eines wieder ein.' : 'Das Speichern hat nicht geklappt. Bitte später nochmal.';
        msg.hidden = false;
      });
    }

    function zeile(x) {
      var e = eintrag(x), an = e ? e.w : '';
      var li = el('li', 'ohne-row' + (an ? ' on' : '')); li.setAttribute('data-k', x.k);
      var bild = x.bild && G.u.safe(x.bild) ? x.bild : x.appid ? G.u.header(x.appid) : '';
      if (bild) li.appendChild(G.u.img(bild, 'ohne-im', '')); else li.appendChild(el('span', 'ohne-im ohne-ph', x.n.slice(0, 2).toUpperCase()));
      var t = el('span', 'ohne-t'); t.appendChild(el('b', '', x.n));
      var info = [x.h ? G.u.fmtH(x.h) : '', O.idle(x.n) ? 'Idle-Spiel' : ''].filter(Boolean).join(' · ');
      if (info) t.appendChild(el('small', '', info));
      li.appendChild(t);
      var g = el('span', 'ohne-wahl'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', x.n + ' ausblenden');
      WAHL.forEach(function (c) {
        if (c[0] === 'k' && !x.steam) return;   // Preise gibt es nur fuer die Steam-Bibliothek
        var on = c[0] === 'a' ? O.ganz(an) : an.indexOf(c[0]) >= 0;
        var b = el('button', on ? 'on' : '', c[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(on)); b.setAttribute('data-w', c[0]);
        b.addEventListener('click', function () { setzen(x, c[0]); });
        g.appendChild(b);
      });
      li.appendChild(g);
      return li;
    }
    function block(titel, rows, mehr) {
      if (!rows.length) return;
      out.appendChild(el('h3', 'ohne-h', titel));
      var ul = el('ul', 'ohne-list'); rows.forEach(function (x) { ul.appendChild(zeile(x)); }); out.appendChild(ul);
      if (mehr) out.appendChild(el('p', 'rb-small', mehr));
    }
    function malen() {
      var oben = w.body.scrollTop;
      out.textContent = '';
      var passt = function (x) { return !q || x.n.toLowerCase().indexOf(q) >= 0; };
      // Ausgeblendet: aus der gespeicherten Liste, auch Spiele anderer Reiter
      var alleSpiele = spiele(v, 'alle');
      var aus = liste.map(function (e) {
        return alleSpiele.filter(function (x) { return x.k === e.k || O.nkey(x.n) === O.nkey(e.n); })[0] || { k: e.k, n: e.n, h: 0, appid: /^s\d+$/.test(e.k) ? +e.k.slice(1) : null, steam: /^s\d+$/.test(e.k) };
      }).filter(passt);
      var rest = alle.filter(function (x) { return !eintrag(x) && passt(x); }).sort(function (a, b) { return b.h - a.h || a.n.localeCompare(b.n, 'de'); });
      var idle = rest.filter(function (x) { return O.idle(x.n); });
      rest = rest.filter(function (x) { return !O.idle(x.n); });
      block('Ausgeblendet', aus);
      block('Vorschläge', idle);
      block('Deine Spiele', rest.slice(0, 40), rest.length > 40 ? rest.length - 40 + ' weitere: such nach dem Namen.' : '');
      if (!out.children.length) out.appendChild(el('p', 'rb-lead', q ? 'Kein Spiel passt zu „' + such.value.trim() + '“.' : 'Hier stehen noch keine Spiele.'));
      w.body.scrollTop = oben;
    }
    malen();
  }

  var vorher = G.extra;
  G.extra = function (v) {
    if (vorher) vorher(v);
    offen = null;
    Array.prototype.forEach.call(document.querySelectorAll('.stage .ohne-menu-wrap'), function (x) { x.remove(); });
    if (!v || v.demo || !v.mine || v.badge || !window.GProfile) return;   // nicht bei Besuchern und "Ansehen als"
    var ziel = [];
    var st = document.querySelector('#stPages') && document.querySelector('#stPages').closest('.info');
    if (st && (v.roh.steam || []).length) ziel.push([st, 'steam', 'Steam']);
    (v.roh.custom || []).forEach(function (g) { var p = document.getElementById('p-c-' + g.id); if (p) ziel.push([p.querySelector('.info'), 'c-' + g.id, g.name]); });
    var stats = document.getElementById('xstats');
    if (stats && spiele(v, 'alle').length) ziel.push([stats.closest('.info'), 'alle', 'Statistik']);
    ziel.forEach(function (z) { var head = z[0] && z[0].querySelector('.info-head'); if (head) knopf(head, z[1], z[2]); });
  };
})();
