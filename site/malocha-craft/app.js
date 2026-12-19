// Malochcraft 4: Bereiche per Anker, Status, Termine, Ranglisten, Spieler-Popup. Statistik/Status aus data/*.json (siehe data/README.md),
// Termine, Regeln, Brett und Mods aus der Datenbank (supabase/malochcraft_bearbeiten.sql), Ersatz data/brett.json. Bearbeiten: bearbeiten.js.
(function () {
  'use strict';
  // Name des Servers: nur hier aendern (Titel, Kopf, Hero und alle [data-name] uebernehmen ihn)
  var NAME = 'Malochcraft 4', SEITE = 'malochcraft-4';
  var ADRESSE = 'maloche-nummer-vier.g-portal.game';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function laden(datei) { return fetch('data/' + datei, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  var nf = new Intl.NumberFormat('de-DE'), nf1 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 }), nf2 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

  // ---------- Bereiche (Hash) ----------
  var views = Array.prototype.slice.call(document.querySelectorAll('.view'));
  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.nav a'));
  var nav = $('navLinks'), menuBtn = document.querySelector('.menu-btn');
  function zeige() {
    var h = decodeURIComponent(location.hash.slice(1)) || 'uebersicht';
    var view = views.filter(function (v) { return v.getAttribute('data-view') === h; })[0], ziel = null;
    if (!view) { ziel = document.getElementById(h); view = ziel && ziel.closest('.view'); if (!view) { view = views[0]; ziel = null; } }
    var name = view.getAttribute('data-view');
    views.forEach(function (v) { v.hidden = v !== view; });
    navLinks.forEach(function (a) {
      var an = a.getAttribute('data-ziel') ? a.getAttribute('data-ziel') === h : (a.getAttribute('data-view') === name && h !== 'brett');
      if (an) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    nav.classList.remove('offen'); menuBtn.setAttribute('aria-expanded', 'false');
    if (ziel) ziel.scrollIntoView(); else window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', zeige); zeige();
  menuBtn.addEventListener('click', function () { var o = nav.classList.toggle('offen'); menuBtn.setAttribute('aria-expanded', o ? 'true' : 'false'); });

  // ---------- Adresse kopieren ----------
  var toastT;
  function toast(t) { var e = $('toast'), host = document.querySelector('dialog[open]') || document.body; if (e.parentNode !== host) host.appendChild(e); e.textContent = t; e.classList.add('zeigen'); clearTimeout(toastT); toastT = setTimeout(function () { e.classList.remove('zeigen'); }, 1800); }
  function kopiere(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (ok, fail) {
      var t = el('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select();
      try { document.execCommand('copy') ? ok() : fail(); } catch (e) { fail(e); } document.body.removeChild(t);
    });
  }
  $('kopieren').addEventListener('click', function () {
    kopiere(ADRESSE).then(function () { toast('Adresse kopiert'); }, function () { toast('Kopieren ging nicht – bitte markieren'); });
  });

  // ---------- Zeit-Helfer ----------
  function uhr(d) { return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }
  function vor(iso) {
    var d = new Date(iso), min = Math.round((Date.now() - d) / 60000);
    if (min < 1) return 'gerade eben'; if (min < 60) return 'vor ' + min + ' Min.';
    var h = Math.round(min / 60); if (h < 24) return 'vor ' + h + ' Std.';
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ', ' + uhr(d);
  }

  // ---------- Status ----------
  laden('status.json').then(function (s) {
    var p = $('status'), t = p.querySelector('.status-text'), alt = Date.now() - new Date(s.geprueft) > 2 * 3600e3;
    t.textContent = '';
    if (s.online) {
      p.classList.add(alt ? 'alt' : 'on');
      var b = el('b', '', alt ? 'Zuletzt online' : 'Online'); t.appendChild(b);
      t.appendChild(document.createTextNode(' · ' + s.spieler.online + '/' + s.spieler.max + ' Spieler · Version ' + s.version));
      if (!alt && s.spieler.sample && s.spieler.sample.length) t.appendChild(document.createTextNode(' · dabei: ' + s.spieler.sample.join(', ')));
    } else {
      p.classList.add('off'); t.appendChild(el('b', '', 'Nicht erreichbar'));
    }
    t.appendChild(document.createTextNode(' · geprüft ' + vor(s.geprueft)));
    if (s.version) Array.prototype.forEach.call(document.querySelectorAll('[data-version]'), function (e) { e.textContent = s.version; });
  }).catch(function () { /* Fallback "Status unbekannt" bleibt stehen */ });

  // ---------- Inhalte der Admins (Termine, Regeln, Brett, Mods) ----------
  // Quelle: Datenbank (mc_seite_lesen, von den Admins ueber "Seite bearbeiten" gepflegt), Ersatz: data/brett.json
  var TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  var MC = window.MC = { seite: SEITE, inhalt: null, stand: null, quelle: null, toast: toast, el: el, vor: vor };
  var cdTimer = {};
  function zielZeit(t) { return t && t.datum ? new Date(t.datum + 'T' + (t.uhrzeit || '00:00') + ':00') : null; }
  function datumText(t) { var d = zielZeit(t); return d ? TAGE[d.getDay()] + ', ' + d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : ''; }
  function termin(key, label, t) {
    var card = $('termin-' + key), box = card.querySelector('.cd'), titel = card.querySelector('.t-titel'), notiz = card.querySelector('.t-notiz');
    clearInterval(cdTimer[key]); t = t || {};
    var offen = t.status === 'offen', versch = t.status === 'verschoben', ziel = zielZeit(t);
    card.classList.toggle('gruen', offen || !!ziel);
    card.querySelector('.kicker').textContent = offen ? label + ' · offen' : versch ? label + ' · verschoben' : ziel ? label + ' · Countdown' : label;
    titel.textContent = offen ? 'Der ' + label + ' ist offen!' : versch ? label + (ziel ? ' verschoben auf ' + datumText(t) : ' verschoben, neuer Termin folgt') : ziel ? label + (key === 'end' ? '-Event am ' : ' öffnet ') + datumText(t) : (key === 'end' ? 'End: gemeinsames Event' : 'Nether: Termin folgt');
    notiz.textContent = (!offen && ziel ? (t.uhrzeit ? 'Ab ' + t.uhrzeit + ' Uhr. ' : 'Uhrzeit folgt. ') : '') + (t.notiz || '');
    box.textContent = ''; box.className = 'cd';
    if (offen || !ziel) { box.hidden = true; return; }
    box.hidden = false;
    function tick() {
      var ms = ziel - Date.now(); box.textContent = '';
      if (ms <= 0) { box.className = 'cd offen'; box.textContent = 'Es geht los – sobald die Admins öffnen.'; clearInterval(cdTimer[key]); return; }
      var s = Math.floor(ms / 1000);
      [[Math.floor(s / 86400), 'Tage'], [Math.floor(s / 3600) % 24, 'Std'], [Math.floor(s / 60) % 60, 'Min'], [s % 60, 'Sek']].forEach(function (x) {
        var d = el('div'); d.appendChild(el('b', '', String(x[0]).padStart(2, '0'))); d.appendChild(el('span', '', x[1])); box.appendChild(d);
      });
    }
    tick(); cdTimer[key] = setInterval(tick, 1000);
  }
  // Text mit "mod-whitelist" verlinkt auf den Mod-Bereich (wie in Regel 3)
  function mitLinks(text) {
    var f = document.createDocumentFragment(), teile = String(text).split(/(mod-whitelist)/i);
    teile.forEach(function (t, i) { if (i % 2) { var a = el('a', '', t); a.href = '#mods'; f.appendChild(a); } else if (t) f.appendChild(document.createTextNode(t)); });
    return f;
  }
  function zeichneInhalt(x) {
    x = x || {};
    var tm = x.termine || {};
    MC.inhalt = x;
    termin('nether', 'Nether', tm.nether); termin('end', 'End', tm.end);
    // Brett
    var ul = $('brett-liste'); ul.textContent = '';
    (x.hinweise || []).slice().sort(function (a, c) { return (c.angepinnt ? 1 : 0) - (a.angepinnt ? 1 : 0) || String(c.datum || '').localeCompare(String(a.datum || '')); }).forEach(function (h) {
      var li = el('li', h.angepinnt ? 'pin' : ''), h3 = el('h3');
      if (h.angepinnt) { var pi = el('span', 'pin-ic', '📌'); pi.setAttribute('aria-label', 'angepinnt'); h3.appendChild(pi); }
      h3.appendChild(document.createTextNode(h.titel || '')); li.appendChild(h3); if (h.text) li.appendChild(el('p', 'muted', h.text));
      li.appendChild(el('small', '', (h.von || 'Admins') + (h.datum ? ' · ' + new Date(h.datum).toLocaleDateString('de-DE') : ''))); ul.appendChild(li);
    });
    if (!ul.children.length) ul.appendChild(el('li', 'muted', 'Gerade keine Hinweise.'));
    // Regeln
    if (x.regeln && x.regeln.length) {
      var ol = $('regeln-liste'); ol.textContent = '';
      x.regeln.forEach(function (r, i) {
        var li = el('li', 'karte'); li.appendChild(el('h2', '', (i + 1) + '. ' + (r.titel || '')));
        var u = el('ul'); (r.punkte || []).forEach(function (p) { var pl = el('li'); pl.appendChild(mitLinks(p)); u.appendChild(pl); });
        li.appendChild(u); ol.appendChild(li);
      });
    }
    // Mods
    if (x.mods && x.mods.length) {
      var ml = $('mods-liste'); ml.textContent = '';
      x.mods.forEach(function (m) { var li = el('li', 'karte'); li.appendChild(el('b', '', m.name || '')); if (m.text) li.appendChild(el('span', 'muted', m.text)); ml.appendChild(li); });
    }
    // Handbuch: jede Zeile ein Absatz
    if (x.handbuch && x.handbuch.length) {
      var hb = $('handbuch-liste'); hb.textContent = '';
      x.handbuch.forEach(function (k, i) {
        var d = el('details', 'karte'); if (!i) d.open = true; d.appendChild(el('summary', '', k.titel || ''));
        String(k.text || '').split('\n').filter(function (z) { return z.trim(); }).forEach(function (z) { var p = el('p'); p.appendChild(mitLinks(z)); d.appendChild(p); });
        hb.appendChild(d);
      });
    }
    if (x.handbuchEntwurf != null) $('handbuch-entwurf').hidden = !x.handbuchEntwurf;
    if (x.modsHinweis != null) { $('mods-hinweis').textContent = x.modsHinweis; $('mods-hinweis').hidden = !x.modsHinweis; }
  }
  MC.zeichne = zeichneInhalt;
  // Erst die Datei (schnell, auch ohne Netz zur Datenbank), dann die Datenbank
  var ausDb = false;
  laden('brett.json').then(function (b) { if (!ausDb) { MC.quelle = 'datei'; zeichneInhalt(b); } })
    .catch(function () { if (!ausDb) zeichneInhalt({ termine: { nether: { status: 'geplant', datum: '2026-12-16', notiz: 'Termin kann verlegt werden.' } } }); });
  MC.neuLaden = function () {
    if (!window.SkKonto) return Promise.reject(new Error('konto'));
    return SkKonto.api().then(function (A) { return A.pub('mc_seite_lesen', { p_seite: SEITE }); }).then(function (r) {
      if (!r || !r.inhalt) return null;
      ausDb = true; MC.quelle = 'db'; MC.stand = r.geaendert_am; zeichneInhalt(r.inhalt); return r;
    });
  };
  MC.neuLaden().catch(function () { /* Datenbank nicht erreichbar: Datei bleibt */ });

// ---------- Name ----------
  (function () {
    Array.prototype.forEach.call(document.querySelectorAll('[data-name]'), function (e) { e.textContent = NAME; });
    Array.prototype.forEach.call(document.querySelectorAll('[data-name-gross]'), function (e) {
      // Letztes Wort (die Nummer) als gelbes Abzeichen: "Malochcraft" + "4"
      var m = NAME.match(/^(.*\S)\s+(\S+)$/); e.textContent = '';
      if (m) { e.appendChild(document.createTextNode(m[1] + ' ')); e.appendChild(el('span', 'nummer', m[2])); } else e.textContent = NAME;
    });
    document.title = NAME + ' · Minecraft-Vanilla-Server';
    var og = document.querySelector('meta[property="og:title"]'); if (og) og.content = NAME;
  })();

  // ---------- Anmeldung und Rechte ----------
  var kk = $('konto-knopf');
  MC.rechte = { bearbeiten: false, admin: false };
  function rechtePruefen(profil) {
    var u = window.SkKonto && SkKonto.user();
    kk.textContent = u ? (profil && profil.name ? profil.name : 'Konto') : 'Anmelden';
    kk.setAttribute('data-skk-open', u ? 'konto' : 'login');
    kk.classList.toggle('an', !!u);
    zeigeCode();
    if (!u) { MC.rechte = { bearbeiten: false, admin: false }; $('bearbeiten-leiste').hidden = true; document.dispatchEvent(new CustomEvent('mc:rechte')); return; }
    SkKonto.api().then(function (A) { return A.rpc('mc_meine_rechte', { p_seite: SEITE }); }).then(function (r) {
      MC.rechte = r || { bearbeiten: false };
      $('bearbeiten-leiste').hidden = !MC.rechte.bearbeiten;
      document.dispatchEvent(new CustomEvent('mc:rechte'));
    }).catch(function () { $('bearbeiten-leiste').hidden = true; });
  }
  // Freundescode im Hilfe-Bereich (zum Freischalten an Eric schicken)
  function zeigeCode() {
    var box = $('mein-code'), u = window.SkKonto && SkKonto.user(), x = window.SkKonto && SkKonto.extra && SkKonto.extra();
    if (!u || !x || !x.code) { box.hidden = !u; if (u) { $('mein-code-wert').textContent = '…'; setTimeout(zeigeCode, 800); } return; }
    box.hidden = false; $('mein-code-wert').textContent = '#' + x.code;
    $('mein-code-text').textContent = MC.rechte.bearbeiten ? 'Du bist schon freigeschaltet. Oben in der grünen Leiste geht es zum Bearbeiten.'
      : 'Schick diesen Code an Eric (Skeison), dann schaltet er dich zum Bearbeiten frei.';
  }
  $('mein-code-kopieren').addEventListener('click', function () {
    var x = SkKonto.extra(); if (x && x.code) kopiere(x.code).then(function () { toast('Code kopiert'); });
  });
  document.addEventListener('sk:konto', function (e) { rechtePruefen(e.detail); });
  document.addEventListener('mc:rechte', zeigeCode);

  // ---------- Ticker ----------
  function zeigeTicker(t) {
    $('ticker-hinweis').textContent = (t.beispiel ? 'Beispiel. ' : '') + (t.hinweis || '');
    $('ticker-hinweis').hidden = !t.beispiel && !t.hinweis;
    var ul = $('ticker'), IC = { tod: '✝', advancement: '★', beitritt: '→' };
    (t.eintraege || []).slice(0, 8).forEach(function (e) {
      var li = el('li'), ic = el('span', 'ic ' + e.art, IC[e.art] || '•'); ic.setAttribute('aria-hidden', 'true');
      if (e.name) { var kk = ava(e.name); kk.appendChild(ic); li.appendChild(kk); } else li.appendChild(ic); li.appendChild(el('span', '', e.text)); var tm = el('time', '', vor(e.zeit)); tm.dateTime = e.zeit; li.appendChild(tm); ul.appendChild(li);
    });
  }

  // ---------- Statistik ----------
  var MOB = { zombie: 'Zombie', skeleton: 'Skelett', creeper: 'Creeper', spider: 'Spinne', enderman: 'Enderman', drowned: 'Ertrunkener', witch: 'Hexe', slime: 'Schleim', phantom: 'Phantom', cow: 'Kuh', pig: 'Schwein', sheep: 'Schaf', chicken: 'Huhn', cod: 'Kabeljau', husk: 'Wüstenzombie', stray: 'Eiswanderer', pillager: 'Plünderer', blaze: 'Lohe', ghast: 'Ghast', player: 'andere Spieler' };
  var BLOCK = { stone: 'Stein', deepslate: 'Tiefenschiefer', dirt: 'Erde', grass_block: 'Grasblock', oak_log: 'Eichenstamm', birch_log: 'Birkenstamm', spruce_log: 'Fichtenstamm', sand: 'Sand', gravel: 'Kies', andesite: 'Andesit', diorite: 'Diorit', granite: 'Granit', tuff: 'Tuffstein', coal_ore: 'Steinkohle', iron_ore: 'Eisenerz', deepslate_iron_ore: 'Tiefenschiefer-Eisenerz', copper_ore: 'Kupfererz', deepslate_diamond_ore: 'Tiefenschiefer-Diamanterz', diamond_ore: 'Diamanterz', deepslate_redstone_ore: 'Tiefenschiefer-Redstone-Erz', ancient_debris: 'Antiker Schrott' };
  var WERKZEUG = { netherite_pickaxe: 'Netheritspitzhacke', diamond_pickaxe: 'Diamantspitzhacke', iron_pickaxe: 'Eisenspitzhacke', stone_pickaxe: 'Steinspitzhacke', wooden_pickaxe: 'Holzspitzhacke', diamond_axe: 'Diamantaxt', iron_axe: 'Eisenaxt', stone_axe: 'Steinaxt', iron_shovel: 'Eisenschaufel', diamond_shovel: 'Diamantschaufel', diamond_sword: 'Diamantschwert', iron_sword: 'Eisenschwert', stone_sword: 'Steinschwert', iron_hoe: 'Eisenhacke', diamond_hoe: 'Diamanthacke', bow: 'Bogen', crossbow: 'Armbrust', trident: 'Dreizack', mace: 'Streitkolben' };
  var ADV_TITEL = { 'story/mine_stone': 'Steinzeit', 'story/upgrade_tools': 'Technologischer Fortschritt', 'story/smelt_iron': 'Metallurgie', 'story/obtain_armor': 'Zieh dich an', 'story/lava_bucket': 'Heiße Angelegenheit', 'story/iron_tools': 'Ist das nicht eine Eisenspitzhacke?', 'story/deflect_arrow': 'Heute nicht, danke', 'story/form_obsidian': 'Eiskübel-Herausforderung', 'story/mine_diamond': 'Diamanten!', 'story/enter_the_nether': 'Wir müssen tiefer gehen', 'story/shiny_gear': 'Bedecke mich mit Diamanten', 'story/enchant_item': 'Verzauberer', 'adventure/kill_a_mob': 'Monsterjäger', 'adventure/trade': 'Was für ein Geschäft!', 'adventure/sleep_in_bed': 'Süße Träume', 'adventure/shoot_arrow': 'Zielübung', 'adventure/adventuring_time': 'Abenteuerzeit', 'adventure/sniper_duel': 'Scharfschützenduell', 'husbandry/plant_seed': 'Ein kernige Angelegenheit', 'husbandry/breed_an_animal': 'Die Bienchen und die Blümchen', 'husbandry/tame_an_animal': 'Allerbeste Freunde', 'husbandry/fishy_business': 'Fischgeschäfte', 'husbandry/tactical_fishing': 'Taktisches Fischen', 'husbandry/root': 'Landwirtschaft' };
  var ADV_KAT = [['story', 'Minecraft'], ['adventure', 'Abenteuer'], ['husbandry', 'Landwirtschaft'], ['nether', 'Nether'], ['end', 'Das Ende']];
  var BEWEGUNG = [['walk', 'Zu Fuß'], ['sprint', 'Sprint'], ['boat', 'Boot'], ['horse', 'Pferd'], ['aviate', 'Elytra'], ['minecart', 'Minecart'], ['swim', 'Geschwommen']];
  var STRECKE_ALLE = ['walk', 'sprint', 'crouch', 'swim', 'boat', 'horse', 'aviate', 'minecart', 'climb', 'walk_on_water', 'walk_under_water', 'fly', 'pig', 'strider', 'happy_ghast'];

  function kurz(k) { return String(k).replace(/^minecraft:/, ''); }
  function teil(z, kat) { return (z && z.stats && z.stats['minecraft:' + kat]) || {}; }
  function c(z, k) { return teil(z, 'custom')['minecraft:' + k] || 0; }
  function summe(o) { var s = 0; for (var k in o) s += o[k]; return s; }
  function top(o, filter) { var best = null; for (var k in o) if ((!filter || filter(kurz(k))) && (!best || o[k] > best[1])) best = [kurz(k), o[k]]; return best; }
  function topN(o, n) { return Object.keys(o).map(function (k) { return [kurz(k), o[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, n); }
  function stunden(z) { return c(z, 'play_time') / 72000; }
  function strecke(z) { var s = 0; STRECKE_ALLE.forEach(function (k) { s += c(z, k + '_one_cm'); }); return s; }
  function abgebaut(z) { return summe(teil(z, 'mined')); }
  function platziert(z) { return (z && z.abgeleitet && z.abgeleitet.platziert) || 0; }
  function erz(z, ids) { var m = teil(z, 'mined'), s = 0; ids.forEach(function (i) { s += m['minecraft:' + i] || 0; }); return s; }
  function istWerkzeug(k) { return k in WERKZEUG; }

  function fZeit(t) { var min = Math.round(t / 1200), h = Math.floor(min / 60); return h ? h + ' h ' + String(min % 60).padStart(2, '0') + ' min' : (min % 60) + ' min'; }
  function fKm(cm) { var m = cm / 100; return m >= 1000 ? nf1.format(m / 1000) + ' km' : nf.format(Math.round(m)) + ' m'; }
  function fHerz(v) { return nf.format(Math.round(v / 20)) + ' ♥'; }
  function fZahl(v) { return nf.format(v); }

  var KATS = [
    { id: 'spielzeit', reihe: ['custom/play_time'], label: 'Spielzeit', wert: function (z) { return c(z, 'play_time'); }, fmt: fZeit },
    { id: 'abgebaut', reihe: ['mined/*'], label: 'Blöcke abgebaut', wert: abgebaut, fmt: fZahl },
    { id: 'platziert', reihe: ['abgeleitet/platziert'], label: 'Blöcke platziert', wert: platziert, fmt: fZahl, info: 'Gezählt über benutzte Block-Items (Vanilla zählt Platzieren nicht direkt).' },
    { id: 'tode', reihe: ['custom/deaths'], label: 'Tode', wert: function (z) { return c(z, 'deaths'); }, fmt: fZahl },
    { id: 'pvp', reihe: ['custom/player_kills'], label: 'Spieler-Kills', wert: function (z) { return c(z, 'player_kills'); }, fmt: fZahl, leer: 'Noch keine Spieler-Kills. PvP nur im Rahmen von Roleplay.' },
    { id: 'mobs', reihe: ['custom/mob_kills'], label: 'Mob-Kills', wert: function (z) { return c(z, 'mob_kills'); }, fmt: fZahl },
    { id: 'strecke', label: 'Strecke', unter: [{ id: 'gesamt', reihe: ['abgeleitet/strecke'], label: 'Gesamt', wert: strecke, fmt: fKm }].concat(BEWEGUNG.map(function (b) {
      return { id: b[0], reihe: ['custom/' + b[0] + '_one_cm'], label: b[1], wert: function (z) { return c(z, b[0] + '_one_cm'); }, fmt: fKm, leer: b[0] === 'aviate' ? 'Noch niemand mit Elytra unterwegs – die gibt es erst im End.' : null };
    })) },
    { id: 'spruenge', reihe: ['custom/jump'], label: 'Sprünge', wert: function (z) { return c(z, 'jump'); }, fmt: fZahl },
    { id: 'erze', label: 'Diamanten & Trümmer', unter: [
      { id: 'diamanten', reihe: ['mined/diamond_ore','mined/deepslate_diamond_ore'], label: 'Diamanten', wert: function (z) { return erz(z, ['diamond_ore', 'deepslate_diamond_ore']); }, fmt: fZahl, info: 'Abgebaute Diamanterze (normal und Tiefenschiefer).' },
      { id: 'truemmer', reihe: ['mined/ancient_debris'], label: 'Antike Trümmer', wert: function (z) { return erz(z, ['ancient_debris']); }, fmt: fZahl, leer: 'Noch keine Antiken Trümmer – der Nether öffnet erst am 16.12.' }] },
    { id: 'adv', reihe: ['abgeleitet/adv'], label: 'Advancements', wert: null, fmt: fZahl, info: 'Erzielte Fortschritte insgesamt (ohne Rezepte), unabhängig vom Zeitraum.' },
    { id: 'fischen', reihe: ['custom/fish_caught'], label: 'Fischen', wert: function (z) { return c(z, 'fish_caught'); }, fmt: fZahl },
    { id: 'handel', reihe: ['custom/traded_with_villager'], label: 'Handel', wert: function (z) { return c(z, 'traded_with_villager'); }, fmt: fZahl, info: 'Handel mit Dorfbewohnern.' },
    { id: 'schaden', label: 'Schaden', unter: [
      { id: 'aus', reihe: ['custom/damage_dealt'], label: 'Ausgeteilt', wert: function (z) { return c(z, 'damage_dealt'); }, fmt: fHerz, info: 'In Herzen.' },
      { id: 'ein', reihe: ['custom/damage_taken'], label: 'Eingesteckt', wert: function (z) { return c(z, 'damage_taken'); }, fmt: fHerz, info: 'In Herzen.' }] },
    { id: 'zucht', reihe: ['custom/animals_bred'], label: 'Tiere gezüchtet', wert: function (z) { return c(z, 'animals_bred'); }, fmt: fZahl }
  ];

  var DATEN = null, ZR = 'gesamt', KAT = KATS[0], UNTER = {}, AUFSTEIGEND = false;
  function zr(p, z) { return p.zeitraeume[z || ZR] || p.zeitraeume.gesamt; }
  function advAnzahl(p) { return summe((p.advancements && p.advancements.kategorien) || {}); }
  function advMax() { return summe(DATEN.advancementsMax || {}) || 125; }
  function aktiv(k) { return k.unter ? (k.unter.filter(function (u) { return u.id === UNTER[k.id]; })[0] || k.unter[0]) : k; }
  function wertVon(k, p, z) { return k.id === 'adv' ? advAnzahl(p) : k.wert(zr(p, z)); }

  var FARBEN = ['#8fd14f', '#b5d94a', '#6fc06a', '#d6c64a', '#7fcf9a', '#a8c95a', '#5fb87a', '#c9e07a'];
  // Spielerkopf: 8x8-Bild aus stats.json (vom Collector ueber die Mojang-API geholt), sonst Steve. Kein Fremddienst im Browser.
  var KOEPFE = {};
  function ava(p) {
    var name = typeof p === 'string' ? p : p.name, src = (typeof p === 'object' && p.kopf) || KOEPFE[String(name).toLowerCase()] || 'data/koepfe/steve.png';
    var a = el('span', 'ava'), img = el('img'); img.src = src; img.alt = ''; img.width = 8; img.height = 8; img.decoding = 'async';
    img.addEventListener('error', function () { if (img.src.indexOf('steve') < 0) img.src = 'data/koepfe/steve.png'; });
    a.appendChild(img); a.setAttribute('aria-hidden', 'true'); return a;
  }

  function rangliste(ol, k, spieler, opts) {
    opts = opts || {}; ol.textContent = '';
    var liste = spieler.map(function (p) { return { p: p, v: wertVon(k, p, opts.z) }; }).filter(function (x) { return x.v > 0; });
    liste.sort(function (a, b) { return opts.auf ? a.v - b.v : b.v - a.v; });
    if (opts.n) liste = liste.slice(0, opts.n);
    if (!liste.length) { var li = el('li'); li.appendChild(el('div', 'leer', k.leer || 'Noch keine Einträge in diesem Zeitraum.')); ol.appendChild(li); return; }
    var max = Math.max.apply(null, liste.map(function (x) { return x.v; }));
    liste.forEach(function (x, i) {
      var li = el('li'), b = el('button'); b.type = 'button';
      b.appendChild(el('span', 'platz', String(i + 1))); b.appendChild(ava(x.p)); b.appendChild(el('span', 'name', x.p.name)); b.appendChild(el('span', 'wert', k.fmt(x.v)));
      var bar = el('i', 'balken'); bar.style.width = (x.v / max * 100) + '%'; b.appendChild(bar);
      b.setAttribute('aria-label', (i + 1) + '. ' + x.p.name + ': ' + k.fmt(x.v) + ' – Details öffnen');
      b.addEventListener('click', function () { spielerPopup(x.p); }); li.appendChild(b); ol.appendChild(li);
    });
  }

  function chips(box, eintraege, aktivId, beiWahl) {
    box.textContent = '';
    eintraege.forEach(function (e) {
      var b = el('button', 'chip', e.label); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', e.id === aktivId ? 'true' : 'false');
      b.addEventListener('click', function () { beiWahl(e); }); box.appendChild(b);
    });
  }

  // Uebersicht: Gesamt-Kacheln + kleine Rangliste
  var MINI = ['spielzeit', 'abgebaut', 'tode', 'strecke', 'mobs'], MINI_AKTIV = 'spielzeit';
  function uebersicht() {
    var sp = DATEN.spieler, g = $('gesamt'); g.textContent = '';
    function sum(f) { return sp.reduce(function (a, p) { return a + f(p.zeitraeume.gesamt, p); }, 0); }
    [[nf.format(Math.round(sum(function (z) { return c(z, 'play_time'); }) / 72000)) + ' h', 'Spielzeit gesamt', 'custom/play_time', fZeit], [fZahl(sp.length), 'Spieler'], [fZahl(sum(abgebaut)), 'Blöcke abgebaut', 'mined/*', fZahl],
     [fZahl(sum(platziert)), 'Blöcke platziert', 'abgeleitet/platziert', fZahl], [fKm(sum(strecke)), 'Strecke', 'abgeleitet/strecke', fKm], [fZahl(sum(function (z) { return c(z, 'mob_kills'); })), 'Mobs besiegt', 'custom/mob_kills', fZahl],
     [fZahl(sum(function (z) { return c(z, 'deaths'); })), 'Tode', 'custom/deaths', fZahl], [fZahl(sum(function (z, p) { return advAnzahl(p); })), 'Advancements', 'abgeleitet/adv', fZahl]].forEach(function (x) {
      var d = el(x[2] ? 'button' : 'div', 'kachel'); d.appendChild(el('b', '', x[0])); d.appendChild(el('span', '', x[1]));
      if (x[2]) { d.type = 'button'; d.appendChild(el('i', '', 'Verlauf ansehen')); d.addEventListener('click', function () { verlaufPopup(x[1], [x[2]], x[3]); }); }
      g.appendChild(d);
    });
    function mini() {
      var ks = KATS.filter(function (k) { return MINI.indexOf(k.id) >= 0; });
      chips($('mini-tabs'), ks, MINI_AKTIV, function (k) { MINI_AKTIV = k.id; mini(); });
      rangliste($('mini-rang'), aktiv(ks.filter(function (k) { return k.id === MINI_AKTIV; })[0]), sp, { n: 5, z: 'gesamt' });
    }
    mini();
  }

  // Statistik-Seite
  function statistik() {
    chips($('kat-tabs'), KATS, KAT.id, function (k) { KAT = k; statistik(); });
    var ut = $('unter-tabs');
    if (KAT.unter) { ut.hidden = false; chips(ut, KAT.unter, aktiv(KAT).id, function (u) { UNTER[KAT.id] = u.id; statistik(); }); } else ut.hidden = true;
    var k = aktiv(KAT);
    $('kat-info').textContent = k.info || '';
    $('kat-info').hidden = !k.info;
    $('umdrehen').textContent = AUFSTEIGEND ? '↑ Niedrigste zuerst' : '↓ Höchste zuerst';
    $('umdrehen').setAttribute('aria-pressed', AUFSTEIGEND ? 'true' : 'false');
    rangliste($('rang'), k, DATEN.spieler, { auf: AUFSTEIGEND });
    if (MC.verlauf && !$('v-statistik').hidden) MC.verlauf($('rang-verlauf'), k.reihe, k.fmt);
    $('zeitraum-info').textContent = (DATEN.zeitraeume && DATEN.zeitraeume[ZR]) || '';
    verhaeltnisse(); rekorde(); tabelle();
  }
  window.addEventListener('hashchange', function () { if (DATEN && MC.verlauf && !$('v-statistik').hidden) { var k = aktiv(KAT); MC.verlauf($('rang-verlauf'), k.reihe, k.fmt); } });
  $('umdrehen').addEventListener('click', function () { AUFSTEIGEND = !AUFSTEIGEND; if (DATEN) statistik(); });
  Array.prototype.forEach.call($('zeitraum').querySelectorAll('button'), function (b) {
    b.addEventListener('click', function () {
      ZR = b.getAttribute('data-z');
      Array.prototype.forEach.call($('zeitraum').querySelectorAll('button'), function (x) { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); });
      if (DATEN) statistik();
    });
  });

  function verhaeltnisse() {
    var box = $('ratio'); box.textContent = '';
    var min = ZR === 'heute' ? 0.25 : 1;
    var basis = DATEN.spieler.filter(function (p) { return stunden(zr(p)) >= min; });
    [{ t: 'Tode pro Spielstunde', f: function (z) { return c(z, 'deaths') / stunden(z); }, fmt: nf2.format },
     { t: 'Blöcke pro Stunde', s: 'abgebaut + platziert', f: function (z) { return (abgebaut(z) + platziert(z)) / stunden(z); }, fmt: function (v) { return nf.format(Math.round(v)); } },
     { t: 'K/D gegen Mobs', s: 'Mob-Kills pro Tod', f: function (z) { return c(z, 'mob_kills') / Math.max(1, c(z, 'deaths')); }, fmt: nf1.format }].forEach(function (r) {
      var d = el('div', 'karte'); d.appendChild(el('h3', '', r.t)); if (r.s) d.appendChild(el('p', 'muted klein', r.s));
      var ol = el('ol'); d.appendChild(ol);
      var l = basis.map(function (p) { return [p, r.f(zr(p))]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 5);
      if (!l.length) ol.appendChild(el('li', 'muted', 'Noch niemand lange genug online.'));
      l.forEach(function (x) { var li = el('li'), b = el('button', 'mit-kopf'); b.appendChild(ava(x[0])); b.appendChild(el('span', '', x[0].name)); b.type = 'button'; b.addEventListener('click', function () { spielerPopup(x[0]); }); li.appendChild(b); li.appendChild(el('b', '', r.fmt(x[1]))); ol.appendChild(li); });
      box.appendChild(d);
    });
    if (min < 1) box.previousElementSibling.querySelector('span').textContent = 'ab 15 Minuten Spielzeit'; else box.previousElementSibling.querySelector('span').textContent = 'ab 1 Stunde Spielzeit';
  }

  function serverSumme(kat, filter) {
    var o = {}; DATEN.spieler.forEach(function (p) { var t = teil(zr(p), kat); for (var k in t) if (!filter || filter(kurz(k))) o[k] = (o[k] || 0) + t[k]; }); return o;
  }
  function wer(kat, key) {
    var best = null; DATEN.spieler.forEach(function (p) { var v = teil(zr(p), kat)['minecraft:' + key] || 0; if (v && (!best || v > best[1])) best = [p.name, v]; }); return best;
  }
  function rekorde() {
    var box = $('rekorde'); box.textContent = '';
    function karte(titel, gross, klein) { var d = el('div', 'karte rekord'); d.appendChild(el('h3', 'muted', titel)); d.appendChild(el('span', 'gross', gross)); if (klein) d.appendChild(el('p', 'muted klein', klein)); box.appendChild(d); }
    var w = top(serverSumme('used', istWerkzeug));
    if (w) { var ww = wer('used', w[0]); karte('Lieblingswerkzeug des Servers', WERKZEUG[w[0]] || w[0], nf.format(w[1]) + '× benutzt' + (ww ? ' · am meisten von ' + ww[0] : '')); }
    var t = top(serverSumme('killed_by'));
    if (t) { var tw = wer('killed_by', t[0]); karte('Häufigste Todesursache', MOB[t[0]] || t[0], nf.format(t[1]) + ' Tode' + (tw ? ' · ' + tw[0] + ' erwischte es ' + tw[1] + '×' : '')); }
    var m = top(serverSumme('killed'));
    if (m) { var mw = wer('killed', m[0]); karte('Meist getötete Mob-Art', MOB[m[0]] || m[0], nf.format(m[1]) + '× besiegt' + (mw ? ' · ' + mw[0] + ' allein ' + mw[1] + '×' : '')); }
    var bl = top(serverSumme('mined'));
    if (bl) karte('Meist abgebauter Block', BLOCK[bl[0]] || bl[0], nf.format(bl[1]) + ' Stück');
    function bester(f, fmt, titel, text) {
      var b = DATEN.spieler.map(function (p) { return [p, f(zr(p), p)]; }).sort(function (a, c2) { return c2[1] - a[1]; })[0];
      if (b && b[1] > 0) karte(titel, b[0].name, text(fmt(b[1])));
    }
    bester(function (z) { return c(z, 'boat_one_cm'); }, fKm, 'Kapitän', function (v) { return v + ' im Boot'; });
    bester(function (z) { return stunden(z) >= 0.25 ? c(z, 'jump') / stunden(z) : 0; }, function (v) { return nf.format(Math.round(v)); }, 'Flummi', function (v) { return v + ' Sprünge pro Stunde'; });
    if (ZR === 'gesamt') bester(function (z) { return c(z, 'time_since_death'); }, fZeit, 'Am längsten überlebt', function (v) { return v + ' seit dem letzten Tod'; });
  }

  var TAB_SORT = { i: 1, auf: false };
  function tabelle() {
    var t = $('tabelle'); t.textContent = '';
    var spalten = [
      { l: 'Spieler', w: function (p) { return p.name; }, f: String },
      { l: 'Spielzeit', w: function (p) { return c(zr(p), 'play_time'); }, f: fZeit },
      { l: 'Abgebaut', w: function (p) { return abgebaut(zr(p)); }, f: fZahl },
      { l: 'Platziert', w: function (p) { return platziert(zr(p)); }, f: fZahl },
      { l: 'Tode', w: function (p) { return c(zr(p), 'deaths'); }, f: fZahl },
      { l: 'Mob-Kills', w: function (p) { return c(zr(p), 'mob_kills'); }, f: fZahl },
      { l: 'Strecke', w: function (p) { return strecke(zr(p)); }, f: fKm },
      { l: 'Sprünge', w: function (p) { return c(zr(p), 'jump'); }, f: fZahl },
      { l: 'Advancements', w: advAnzahl, f: fZahl }
    ];
    var thead = el('thead'), tr = el('tr');
    spalten.forEach(function (s, i) {
      var th = el('th'), b = el('button', '', s.l + (TAB_SORT.i === i ? (TAB_SORT.auf ? ' ↑' : ' ↓') : '')); b.type = 'button'; th.scope = 'col';
      if (TAB_SORT.i === i) th.setAttribute('aria-sort', TAB_SORT.auf ? 'ascending' : 'descending');
      b.addEventListener('click', function () { if (TAB_SORT.i === i) TAB_SORT.auf = !TAB_SORT.auf; else { TAB_SORT.i = i; TAB_SORT.auf = i === 0; } tabelle(); });
      th.appendChild(b); tr.appendChild(th);
    });
    thead.appendChild(tr); t.appendChild(thead);
    var s = spalten[TAB_SORT.i], rows = DATEN.spieler.slice().sort(function (a, b) { var x = s.w(a), y = s.w(b); var r = typeof x === 'string' ? x.localeCompare(y, 'de') : x - y; return TAB_SORT.auf ? r : -r; });
    var tb = el('tbody');
    rows.forEach(function (p) {
      var r = el('tr');
      spalten.forEach(function (sp, i) {
        var td = el(i ? 'td' : 'th');
        if (!i) { td.scope = 'row'; var b = el('button', 'mit-kopf'); b.appendChild(ava(p)); b.appendChild(el('span', '', p.name)); b.type = 'button'; b.addEventListener('click', function () { spielerPopup(p); }); td.appendChild(b); } else td.textContent = sp.f(sp.w(p));
        r.appendChild(td);
      });
      tb.appendChild(r);
    });
    t.appendChild(tb);
  }

  MC.ava = ava; MC.fZeit = fZeit; MC.fKm = fKm; MC.fHerz = fHerz; MC.oeffneSpieler = function (p) { spielerPopup(p); };
  // ---------- Spieler-Popup ----------
  var dlg = $('spieler-pop');
  function oeffne(d) { if (d.showModal) d.showModal(); else d.setAttribute('open', ''); document.documentElement.classList.add('pop-open'); }
  dlg.addEventListener('close', function () { document.documentElement.classList.remove('pop-open'); });
  // Klick neben das Fenster schliesst nur, wenn Druecken UND Loslassen auf dem Hintergrund waren (wie auf der Hauptseite)
  var downOn = false;
  dlg.addEventListener('pointerdown', function (e) { downOn = e.target === dlg; });
  dlg.addEventListener('click', function (e) { var bg = downOn && e.target === dlg; downOn = false; if (bg || e.target.closest('[data-close]')) dlg.close(); });

  var vdlg = $('verlauf-pop'), vDown = false;
  vdlg.addEventListener('close', function () { document.documentElement.classList.remove('pop-open'); });
  vdlg.addEventListener('pointerdown', function (e) { vDown = e.target === vdlg; });
  vdlg.addEventListener('click', function (e) { var bg = vDown && e.target === vdlg; vDown = false; if (bg || e.target.closest('[data-close]')) vdlg.close(); });
  function verlaufPopup(titel, keys, fmt) { if (!MC.verlauf) return; $('verlauf-titel').textContent = titel; MC.verlauf($('verlauf-inhalt'), keys, fmt); oeffne(vdlg); }

  function werte(titel, paare, box) {
    box.appendChild(el('h3', '', titel));
    var dl = el('dl', 'werte');
    paare.forEach(function (x) { var d = el('div'); d.appendChild(el('dt', '', x[0])); d.appendChild(el('dd', '', x[1])); dl.appendChild(d); });
    box.appendChild(dl);
  }
  function spielerPopup(p) {
    var box = $('pop-inhalt'); box.textContent = '';
    var z = zr(p), kopf = el('div', 'pop-kopf'); kopf.appendChild(ava(p));
    var t = el('div'), h = el('h2', '', p.name); h.id = 'pop-name'; t.appendChild(h);
    var zl = { gesamt: 'Gesamt', woche: 'Diese Woche', heute: 'Heute' }[ZR];
    t.appendChild(el('p', 'muted klein', zl + ' · zuletzt online ' + vor(p.zuletztOnline) + (DATEN.beispiel ? ' · Beispieldaten' : ''))); kopf.appendChild(t); box.appendChild(kopf);
    var lw = top(teil(z, 'used'), istWerkzeug), kb = top(teil(z, 'killed_by'));
    werte('Allgemein', [['Spielzeit', fZeit(c(z, 'play_time'))], ['Tode', fZahl(c(z, 'deaths'))], ['Sprünge', fZahl(c(z, 'jump'))], ['Fische', fZahl(c(z, 'fish_caught'))],
      ['Handel', fZahl(c(z, 'traded_with_villager'))], ['Gezüchtet', fZahl(c(z, 'animals_bred'))], ['Geschlafen', fZahl(c(z, 'sleep_in_bed'))], ['Truhen geöffnet', fZahl(c(z, 'open_chest'))]], box);
    werte('Bauen und Abbauen', [['Abgebaut', fZahl(abgebaut(z))], ['Platziert', fZahl(platziert(z))], ['Diamanten', fZahl(erz(z, ['diamond_ore', 'deepslate_diamond_ore']))],
      ['Antike Trümmer', fZahl(erz(z, ['ancient_debris']))], ['Lieblingswerkzeug', lw ? WERKZEUG[lw[0]] || lw[0] : '–'], ['Blöcke/Stunde', stunden(z) ? nf.format(Math.round((abgebaut(z) + platziert(z)) / stunden(z))) : '–']], box);
    werte('Kampf', [['Mob-Kills', fZahl(c(z, 'mob_kills'))], ['Spieler-Kills', fZahl(c(z, 'player_kills'))], ['Schaden ausgeteilt', fHerz(c(z, 'damage_dealt'))],
      ['Schaden eingesteckt', fHerz(c(z, 'damage_taken'))], ['K/D Mobs', nf1.format(c(z, 'mob_kills') / Math.max(1, c(z, 'deaths')))], ['Meist erwischt von', kb ? MOB[kb[0]] || kb[0] : '–']], box);
    werte('Unterwegs', [['Gesamt', fKm(strecke(z))]].concat(BEWEGUNG.map(function (b) { return [b[1], fKm(c(z, b[0] + '_one_cm'))]; })), box);

    // Advancements
    box.appendChild(el('h3', '', 'Advancements'));
    var fp = el('div', 'fortschritt'), kat = (p.advancements && p.advancements.kategorien) || {}, mx = DATEN.advancementsMax || {};
    function zeile(label, n, m, cls) {
      var r = el('div', 'zeile' + (cls ? ' ' + cls : '')); r.appendChild(el('span', '', label));
      var bar = el('span', 'bar'), i = el('i'); i.style.width = (m ? Math.min(100, n / m * 100) : 0) + '%'; bar.appendChild(i); r.appendChild(bar);
      r.appendChild(el('span', 'zahl', n + '/' + m)); r.setAttribute('aria-label', label + ': ' + n + ' von ' + m); fp.appendChild(r);
    }
    zeile('Gesamt', advAnzahl(p), advMax(), 'summe');
    ADV_KAT.forEach(function (k) { zeile(k[1], kat[k[0]] || 0, mx[k[0]] || 0, (k[0] === 'nether' || k[0] === 'end') && !(kat[k[0]]) ? 'gesperrt' : ''); });
    box.appendChild(fp);
    var neu = (p.advancements && p.advancements.neueste) || [];
    if (neu.length) {
      box.appendChild(el('p', 'muted klein', 'Zuletzt erzielt:'));
      var ul = el('ul', 'liste-klein');
      neu.forEach(function (a) { var id = kurz(a.id); ul.appendChild(el('li', '', (ADV_TITEL[id] || id) + ' · ' + vor(a.zeit))); });
      box.appendChild(ul);
    }
    // Top-Listen
    var tb = topN(teil(z, 'mined'), 5), tm = topN(teil(z, 'killed'), 5);
    if (tb.length) werte('Meist abgebaut', tb.map(function (x) { return [BLOCK[x[0]] || x[0], fZahl(x[1])]; }), box);
    if (tm.length) werte('Meist besiegt', tm.map(function (x) { return [MOB[x[0]] || x[0], fZahl(x[1])]; }), box);
    var alle = el('a', 'btn ghost klein pop-alle', 'Alle Werte von ' + p.name + ' ansehen →'); alle.href = '#alle'; alle.addEventListener('click', function () { MC.alleSpieler = p.uuid; dlg.close(); });
    box.appendChild(alle);
    oeffne(dlg);
    var zu = dlg.querySelector('.pop-zu'); if (zu) zu.focus();
    dlg.querySelector('.pop-in').scrollTop = 0;
  }

  // Statistik: erst die Datenbank (mc_stats_lesen, vom Collector befuellt, supabase/malochcraft_stats.sql), sonst data/*.json
  function statsLaden() {
    var ausDatei = function () { return Promise.all([laden('stats.json'), laden('ticker.json').catch(function () { return null; })]).then(function (x) { return { daten: x[0], ticker: x[1] }; }); };
    if (!window.SkKonto) return ausDatei();
    return SkKonto.api().then(function (A) { return A.pub('mc_stats_lesen', { p_seite: SEITE }); })
      .then(function (r) { return r && r.daten ? r : ausDatei(); }, ausDatei);
  }
  statsLaden().then(function (q) {
    var d = q.daten;
    DATEN = d; MC.daten = d;
    (d.spieler || []).forEach(function (p) { if (p.kopf) KOEPFE[String(p.name).toLowerCase()] = p.kopf; });
    if (q.ticker) zeigeTicker(q.ticker); else $('ticker-hinweis').textContent = 'Noch keine Daten.';
    if (d.beispiel) Array.prototype.forEach.call(document.querySelectorAll('[data-beispiel]'), function (e) { e.hidden = false; });
    Array.prototype.forEach.call(document.querySelectorAll('[data-stand]'), function (e) { e.textContent = 'Stand: ' + new Date(d.stand).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' Uhr'; });
    uebersicht(); statistik();
    document.dispatchEvent(new CustomEvent('mc:daten', { detail: d }));
  }).catch(function () {
    ['gesamt', 'mini-rang', 'rang'].forEach(function (id) { $(id).innerHTML = '<div class="leer muted">Statistik gerade nicht verfügbar.</div>'; });
  });
})();
