// Malochcraft 4: "Alle Statistiken" (wie auf der Cobblemon-Seite): jeder Vanilla-Wert aller Spieler, deutsch benannt
// (data/namen-de.json aus der offiziellen Sprachdatei, tools/malocha/sprache.mjs), Suche, Kategorien, Rangliste je Wert,
// Ansicht je Spieler. Favoriten (Stern) stehen oben: gespeichert im Geraet (localStorage) und, wenn angemeldet, im Skeison-Konto
// (mc_favoriten, supabase/malochcraft_favoriten.sql). Ohne Datenbank laeuft alles nur im Geraet.
(function () {
  'use strict';
  var MC = window.MC; if (!MC) return;
  var el = MC.el, $ = function (id) { return document.getElementById(id); };
  var nf = new Intl.NumberFormat('de-DE'), nf1 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
  var KATS = [['minecraft:custom', 'Allgemein'], ['minecraft:mined', 'Abgebaut'], ['minecraft:crafted', 'Hergestellt'], ['minecraft:used', 'Benutzt'],
    ['minecraft:broken', 'Verbraucht'], ['minecraft:picked_up', 'Aufgehoben'], ['minecraft:dropped', 'Fallen gelassen'], ['minecraft:killed', 'Getötet'], ['minecraft:killed_by', 'Getötet von']];
  var KAT_NAME = {}; KATS.forEach(function (k) { KAT_NAME[k[0]] = k[1]; });
  var LS = 'mc4-favoriten';
  var NAMEN = null, namenLaden = null, INDEX = null, DATEN = null;
  var S = { zr: 'gesamt', kat: 'alle', q: '', spieler: '', sort: 'meiste', limit: 60 };
  var FAV = lesenLokal();

  // ---------- Favoriten ----------
  function lesenLokal() { try { var a = JSON.parse(localStorage.getItem(LS) || '[]'); return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : []; } catch (e) { return []; } }
  function speichernLokal() { try { localStorage.setItem(LS, JSON.stringify(FAV)); } catch (e) { /* privat: dann nur fuer diesen Besuch */ } }
  function angemeldet() { return !!(window.SkKonto && SkKonto.user && SkKonto.user()); }
  function kontoRpc(name, args) { return SkKonto.api().then(function (A) { return A.rpc(name, args); }); }
  // Nach dem Anmelden: Favoriten aus Konto und Geraet zusammenfuehren (nichts geht verloren)
  function kontoAbgleich() {
    if (!angemeldet()) return;
    kontoRpc('mc_favoriten_lesen', { p_seite: MC.seite }).then(function (r) {
      var konto = Array.isArray(r) ? r : [], neu = FAV.filter(function (k) { return konto.indexOf(k) < 0; });
      konto.forEach(function (k) { if (FAV.indexOf(k) < 0) FAV.push(k); });
      speichernLokal(); zeichne();
      neu.forEach(function (k) { kontoRpc('mc_favorit_setzen', { p_seite: MC.seite, p_stat: k, p_an: true }).catch(function () {}); });
    }).catch(function () { /* Tabelle fehlt oder offline: nur im Geraet */ });
  }
  document.addEventListener('sk:konto', kontoAbgleich);
  function umschalten(id) {
    var an = FAV.indexOf(id) < 0;
    if (an) FAV.unshift(id); else FAV.splice(FAV.indexOf(id), 1);
    speichernLokal();
    if (angemeldet()) kontoRpc('mc_favorit_setzen', { p_seite: MC.seite, p_stat: id, p_an: an }).catch(function () {});
    MC.toast(an ? 'Als Favorit oben angeheftet' : 'Favorit entfernt');
    zeichne();
  }

  // ---------- Namen und Formate ----------
  function kurz(k) { return String(k).replace(/^minecraft:/, ''); }
  function huebsch(k) { return kurz(k).replace(/[_/.]/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  function statName(kat, key) {
    if (kat === 'minecraft:killed_by' && key === 'minecraft:player') return 'andere Spieler';
    var n = NAMEN && (kat === 'minecraft:custom' ? NAMEN.custom[key] : NAMEN.dinge[key]);
    return n || huebsch(key);
  }
  function einheit(kat, key) {
    if (kat !== 'minecraft:custom') return '';
    var k = kurz(key);
    if (/_one_cm$/.test(k)) return 'cm';
    if (/^(play_time|total_world_time|sneak_time|time_since_death|time_since_rest)$/.test(k)) return 'zeit';
    if (/^damage_/.test(k)) return 'herz';
    return '';
  }
  function fmt(v, e) { return e === 'cm' ? MC.fKm(v) : e === 'zeit' ? MC.fZeit(v) : e === 'herz' ? nf1.format(v / 20) + ' ♥' : nf.format(v); }

  // ---------- Index: je Statistik alle Spieler mit Wert (je Zeitraum) ----------
  function baueIndex() {
    var map = {};
    DATEN.spieler.forEach(function (p) {
      var z = (p.zeitraeume[S.zr] || {}).stats || {};
      KATS.forEach(function (kk) {
        var t = z[kk[0]] || {};
        for (var key in t) {
          var v = t[key]; if (!v) continue;
          var id = kk[0] + '|' + key, x = map[id];
          if (!x) x = map[id] = { id: id, kat: kk[0], key: key, liste: [], summe: 0 };
          x.liste.push([p, v]); x.summe += v;
        }
      });
    });
    INDEX = Object.keys(map).map(function (id) {
      var x = map[id]; x.liste.sort(function (a, b) { return b[1] - a[1]; });
      x.name = statName(x.kat, x.key); x.e = einheit(x.kat, x.key);
      x.such = (x.name + ' ' + KAT_NAME[x.kat] + ' ' + kurz(x.key).replace(/_/g, ' ')).toLowerCase();
      return x;
    });
  }

  // ---------- Darstellung ----------
  function spielerVon(uuid) { return DATEN.spieler.filter(function (p) { return p.uuid === uuid; })[0] || null; }
  function zeilen() {
    var w = S.q.trim().toLowerCase().split(/\s+/).filter(Boolean), sp = S.spieler ? spielerVon(S.spieler) : null;
    var r = INDEX.filter(function (x) {
      if (S.kat !== 'alle' && S.kat !== 'fav' && x.kat !== S.kat) return false;
      if (S.kat === 'fav' && FAV.indexOf(x.id) < 0) return false;
      if (w.length && !w.every(function (t) { return x.such.indexOf(t) >= 0; })) return false;
      if (sp && !x.liste.some(function (e) { return e[0] === sp; })) return false;
      return true;
    });
    function wert(x) { if (!sp) return x.e === 'zeit' && /time_since/.test(x.key) ? x.liste[0][1] : x.summe; var e = x.liste.filter(function (y) { return y[0] === sp; })[0]; return e ? e[1] : 0; }
    r.forEach(function (x) { x.fav = FAV.indexOf(x.id); x.wert = wert(x); });
    r.sort(function (a, b) {
      var fa = a.fav >= 0, fb = b.fav >= 0;
      if (fa !== fb) return fa ? -1 : 1;
      if (fa && fb) return a.fav - b.fav;              // Favoriten in der Reihenfolge, in der sie markiert wurden (neueste oben)
      if (S.sort === 'az') return a.name.localeCompare(b.name, 'de');
      if (S.sort === 'kat') return KATS.findIndex(function (k) { return k[0] === a.kat; }) - KATS.findIndex(function (k) { return k[0] === b.kat; }) || a.name.localeCompare(b.name, 'de');
      // "Meiste zuerst": Zeit/Strecke auf eine gemeinsame Groessenordnung bringen, damit nicht nur cm-Werte oben stehen
      return vergleich(b) - vergleich(a) || a.name.localeCompare(b.name, 'de');
    });
    return r;
  }
  function vergleich(x) { return x.e === 'cm' ? x.wert / 100 : x.e === 'zeit' ? x.wert / 20 : x.e === 'herz' ? x.wert / 20 : x.wert; }

  function stern(x) {
    var an = FAV.indexOf(x.id) >= 0, b = el('button', 'stern' + (an ? ' an' : ''), an ? '★' : '☆'); b.type = 'button';
    b.setAttribute('aria-pressed', an ? 'true' : 'false'); b.setAttribute('aria-label', (an ? 'Favorit entfernen: ' : 'Als Favorit markieren: ') + x.name);
    b.title = an ? 'Favorit entfernen' : 'Als Favorit oben anheften';
    b.addEventListener('click', function (e) { e.stopPropagation(); umschalten(x.id); });
    return b;
  }

  function zeichne() {
    if (!INDEX || $('v-alle').hidden) return;
    var sp = S.spieler ? spielerVon(S.spieler) : null;
    // Kategorie-Chips mit Anzahl
    var kb = $('alle-kats'); kb.textContent = '';
    [['alle', 'Alle'], ['fav', '★ Favoriten']].concat(KATS).forEach(function (k) {
      var n = k[0] === 'alle' ? INDEX.length : k[0] === 'fav' ? INDEX.filter(function (x) { return FAV.indexOf(x.id) >= 0; }).length : INDEX.filter(function (x) { return x.kat === k[0]; }).length;
      if (!n && k[0] !== 'alle' && k[0] !== 'fav' && S.kat !== k[0]) return;
      var b = el('button', 'chip', k[1] + ' ' + nf.format(n)); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.kat === k[0] ? 'true' : 'false');
      b.addEventListener('click', function () { S.kat = k[0]; S.limit = 60; zeichne(); }); kb.appendChild(b);
    });
    // Spieler-Kopf
    var sk = $('alle-spielerkopf'); sk.textContent = ''; sk.hidden = !sp;
    if (sp) {
      sk.appendChild(MC.ava(sp)); var t = el('div'); t.appendChild(el('b', '', sp.name));
      t.appendChild(el('span', 'muted klein', 'Alle Werte von ' + sp.name + ' · Platz unter allen Spielern'));
      sk.appendChild(t); var zu = el('button', 'btn ghost klein', 'Alle Spieler'); zu.type = 'button';
      zu.addEventListener('click', function () { S.spieler = ''; $('alle-spieler').value = ''; S.limit = 60; zeichne(); }); sk.appendChild(zu);
    }
    var r = zeilen(), ul = $('alle-liste'); ul.textContent = '';
    $('alle-info').textContent = r.length ? nf.format(r.length) + (r.length === 1 ? ' Statistik' : ' Statistiken') + (sp ? '' : ' · Wert = Summe aller Spieler') + (FAV.length && S.kat !== 'fav' ? ' · Favoriten stehen oben' : '')
      : S.kat === 'fav' ? 'Noch keine Favoriten. Tippe bei einer Statistik auf ☆, dann steht sie hier und überall ganz oben.' : 'Keine passende Statistik gefunden.';
    r.slice(0, S.limit).forEach(function (x) {
      var li = el('li', x.fav >= 0 ? 'fav' : ''), b = el('button', 'alle-zeile'); b.type = 'button';
      var tx = el('span', 'alle-text'); tx.appendChild(el('b', '', x.name)); tx.appendChild(el('span', 'muted klein', KAT_NAME[x.kat] + ' · ' + x.liste.length + (x.liste.length === 1 ? ' Spieler' : ' Spieler')));
      b.appendChild(tx);
      var rechts = el('span', 'alle-wert');
      if (sp) {
        var platz = 1 + x.liste.filter(function (e) { return e[1] > x.wert; }).length;
        rechts.appendChild(el('b', '', fmt(x.wert, x.e))); rechts.appendChild(el('span', 'muted klein', platz + '. von ' + x.liste.length));
      } else {
        var top = x.liste[0], wer = el('span', 'alle-top'); wer.appendChild(MC.ava(top[0])); wer.appendChild(el('span', '', top[0].name + ' · ' + fmt(top[1], x.e)));
        rechts.appendChild(el('b', '', fmt(x.wert, x.e))); rechts.appendChild(wer);
      }
      b.appendChild(rechts);
      b.setAttribute('aria-label', x.name + ', ' + KAT_NAME[x.kat] + ': ' + fmt(x.wert, x.e) + ' – Rangliste öffnen');
      b.addEventListener('click', function () { rangPopup(x); });
      li.appendChild(stern(x)); li.appendChild(b); ul.appendChild(li);
    });
    var mehr = $('alle-mehr'); mehr.hidden = r.length <= S.limit; mehr.textContent = 'Mehr anzeigen (' + nf.format(r.length - S.limit) + ' weitere)';
  }

  // ---------- Rangliste einer Statistik (Popup) ----------
  var pop = $('alle-pop'), downOn = false;
  pop.addEventListener('pointerdown', function (e) { downOn = e.target === pop; });
  pop.addEventListener('click', function (e) { var bg = downOn && e.target === pop; downOn = false; if (bg || e.target.closest('[data-close]')) pop.close(); });
  pop.addEventListener('close', function () { document.documentElement.classList.remove('pop-open'); });
  function rangPopup(x) {
    var box = $('alle-pop-inhalt'); box.textContent = '';
    var kopf = el('div', 'alle-pop-kopf'), h = el('h2', '', x.name); h.id = 'alle-pop-titel';
    kopf.appendChild(h); kopf.appendChild(popStern(x, kopf)); box.appendChild(kopf);
    var zl = { gesamt: 'Gesamt', woche: 'Diese Woche', heute: 'Heute' }[S.zr];
    box.appendChild(el('p', 'muted klein', KAT_NAME[x.kat] + ' · ' + zl + ' · ' + x.liste.length + ' Spieler · zusammen ' + fmt(x.summe, x.e)));
    var ol = el('ol', 'rang'), max = x.liste[0][1];
    x.liste.forEach(function (e, i) {
      var li = el('li', S.spieler === e[0].uuid ? 'ich' : ''), b = el('button'); b.type = 'button';
      b.appendChild(el('span', 'platz', String(i + 1))); b.appendChild(MC.ava(e[0])); b.appendChild(el('span', 'name', e[0].name)); b.appendChild(el('span', 'wert', fmt(e[1], x.e)));
      var bar = el('i', 'balken'); bar.style.width = (e[1] / max * 100) + '%'; b.appendChild(bar);
      b.setAttribute('aria-label', (i + 1) + '. ' + e[0].name + ': ' + fmt(e[1], x.e) + ' – alle Werte von ' + e[0].name);
      b.addEventListener('click', function () { pop.close(); waehleSpieler(e[0].uuid); window.scrollTo(0, 0); });
      li.appendChild(b); ol.appendChild(li);
    });
    box.appendChild(ol);
    if (MC.verlauf) { var v = el('div'); box.appendChild(v); MC.verlauf(v, [kurz(x.kat) + '/' + kurz(x.key)], function (n) { return fmt(n, x.e); }); box.insertBefore(v, ol); }
    if (pop.showModal) pop.showModal(); else pop.setAttribute('open', '');
    document.documentElement.classList.add('pop-open');
    pop.querySelector('.pop-in').scrollTop = 0;
  }

  // Stern im Popup: nach dem Umschalten neu zeichnen
  function popStern(x, kopf) { var s = stern(x); s.addEventListener('click', function () { setTimeout(function () { kopf.replaceChild(popStern(x, kopf), s); }, 0); }); return s; }
  function waehleSpieler(uuid) { S.spieler = uuid || ''; $('alle-spieler').value = S.spieler; S.limit = 60; zeichne(); }

  // ---------- Start ----------
  function fuelleSpieler() {
    var sel = $('alle-spieler'); sel.textContent = '';
    var o = el('option', '', 'Alle Spieler'); o.value = ''; sel.appendChild(o);
    DATEN.spieler.slice().sort(function (a, b) { return a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'de'); }).forEach(function (p) {
      var x = el('option', '', p.name); x.value = p.uuid; sel.appendChild(x);
    });
    sel.value = S.spieler;
  }
  function start() {
    if (!DATEN || $('v-alle').hidden) return;
    if (MC.alleSpieler) { S.spieler = MC.alleSpieler; MC.alleSpieler = null; }
    if (!namenLaden) namenLaden = fetch('data/namen-de.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    namenLaden.then(function (n) {
      NAMEN = n || { dinge: {}, custom: {} };
      if (!INDEX) { fuelleSpieler(); baueIndex(); }
      $('alle-spieler').value = S.spieler;
      zeichne();
    });
  }
  document.addEventListener('mc:daten', function (e) { DATEN = e.detail; INDEX = null; start(); });
  window.addEventListener('hashchange', function () { setTimeout(start, 0); });
  if (MC.daten) { DATEN = MC.daten; start(); }

  var suchT;
  $('alle-suche').addEventListener('input', function () { clearTimeout(suchT); suchT = setTimeout(function () { S.q = $('alle-suche').value; S.limit = 60; zeichne(); }, 120); });
  $('alle-spieler').addEventListener('change', function () { waehleSpieler($('alle-spieler').value); });
  $('alle-sort').addEventListener('change', function () { S.sort = $('alle-sort').value; zeichne(); });
  $('alle-mehr').addEventListener('click', function () { S.limit += 120; zeichne(); });
  Array.prototype.forEach.call($('alle-zr').querySelectorAll('button'), function (b) {
    b.addEventListener('click', function () {
      S.zr = b.getAttribute('data-z');
      Array.prototype.forEach.call($('alle-zr').querySelectorAll('button'), function (x) { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); });
      baueIndex(); zeichne();
    });
  });
})();
