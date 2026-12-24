// Skons: Punkte fuers ganze Skeison-Konto. Laedt shared/konto.js nach dem Anmelden (SkKonto.skons()).
// - Zaehler mit Serie in der Konto-Leiste (.sks-slot), Daily-Popup beim ersten Besuch des Tages (nur im Browser)
// - In den Handy-Apps (K.app) kein Popup: Tages-Skons werden beim Oeffnen und bei der Rueckkehr am naechsten Tag
//   selbst abgeholt (kurze Meldung), ein offener Bonus zeigt nur einen Punkt am Zaehler und steht im Reiter Heute
// - Fenster mit Reitern: Heute (Abholen), Aufgaben (Prolog + Monat), Shop (mit Event-Reiter), Kapsel (Auswahl aus pk_kapseln,
//   Chancen aus pk_kapsel_chancen wie der Server), Meins (Anlegen)
// - Aufgaben-Knopf in der Konto-Leiste, einmalige Boni (z. B. Weihnachtsstart) als eigenes Popup vor dem taeglichen
// - Profilkarte (data-sks-card="<uid>") und Aufgaben-Fortschritt (data-sks-quest="<uid>") fuer Profile
// - Bereichs-Designs: gilt auf der Seite ihres Bereichs vor dem Seiten-Design
// - Kosmetik an allen Elementen mit data-sks-name="<uid>" (Name) bzw. data-sks-av="<uid>" (Profilbild);
//   eigene aus pk_status, fremde ueber pk_kosmetik (nur fuer Personen, deren Profil man sieht)
// - Freigaben: uploadFreigabe(bucket, n) vor dem Hochladen (25 je Bild), nameFreigabe() vor dem Umbenennen
// Alles Rechnen, Wuerfeln und Buchen passiert auf dem Server (pk_*-Funktionen); hier wird nur angezeigt.
(function () {
  'use strict';
  if (window.SkSkons) return;
  var K = window.SkKonto;
  var esc = K.esc;
  var DESIGN_KEY = 'sks-design', DAILY_KEY = 'sks-daily-';
  var NAME_SLOTS = ['farbe', 'unterstrich', 'schrift', 'animation'];
  var SLOTS = [['farbe', 'Namensfarbe'], ['unterstrich', 'Unterstrich'], ['schrift', 'Namenszug'], ['animation', 'Animation'], ['sticker', 'Status-Sticker'],
    ['rahmen', 'Rahmen'], ['profil', 'Profilkarte'], ['design', 'Seiten-Design'], ['bereich', 'Bereichs-Designs']];
  var STUFE = { gewoehnlich: 'Gewöhnlich', selten: 'Selten', episch: 'Episch', legendaer: 'Legendär', niete: 'Niete', zurueck: 'Skons zurück' };
  var ART = { farbe: 'Namensfarbe', unterstrich: 'Unterstrich', schrift: 'Namenszug', animation: 'Animation', rahmen: 'Rahmen', sticker: 'Status-Sticker',
    emoji: 'Emoji', emoji_paket: 'Emoji-Paket', design: 'Seiten-Design', profil: 'Profilkarte', bereich: 'Bereichs-Design' };
  var BEREICH = { wunschliste: 'Wunschliste', gaming: 'Gaming', games: 'Games', haushalt: 'Haushalt', kalender: 'Kalender', hub: 'Hub' };
  var EVENT = { 'weihnachten-2026': 'Weihnachten', cobblemon: 'Cobblemon' };
  var DUP = { gewoehnlich: 20, selten: 40, episch: 100, legendaer: 250 };
  var KICON = { normal: '✦', selten: '◆', episch: '⬢', legendaer: '★' };
  var ERR = { zu_wenig: 'Dafür reichen deine Skons noch nicht.', schon_da: 'Hast du schon.', zu_schnell: 'Kurz durchatmen: höchstens 20 Käufe oder Ziehungen pro Minute.',
    konto_zu_neu: 'Kapseln gibt es ab dem 3. Tag nach der Anmeldung.', keine_gratis: 'Keine Gratis-Kapsel übrig.', nicht_im_shop: 'Gerade nicht im Shop.',
    network: 'Keine Verbindung. Bitte später nochmal.', nicht_im_besitz: 'Das gehört dir noch nicht.', keine_kapsel: 'Diese Kapsel gibt es gerade nicht.',
    nicht_fertig: 'Noch nicht ganz geschafft.', schon_getauscht: 'Diesen Monat hast du schon getauscht.', noch_nicht: 'Erst den Prolog abschließen.',
    kein_bonus: 'Den hast du schon abgeholt (oder er ist abgelaufen).', kein_ersatz: 'Gerade keine andere Aufgabe frei.', schon: 'Schon abgeholt.' };

  var S = { st: null, items: null, byId: {}, chancen: null, kapseln: null, kchancen: null, aq: null, bonus: null, offen: false, loading: null };
  var me = function () { var u = K.user(); return u ? u.id : null; };
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function fmt(n) { return Number(n || 0).toLocaleString('de-DE'); }
  function api() { return K.api(); }
  function rpc(fn, args) { return api().then(function (A) { return A.rpc(fn, args || {}); }); }
  function errText(e) { var c = e && (e.code || e.message) || ''; return ERR[c] || ERR[Object.keys(ERR).filter(function (k) { return c.indexOf(k) >= 0; })[0]] || 'Das hat nicht geklappt. Bitte nochmal.'; }
  // Funktion fehlt (SQL noch nicht eingespielt): dann wie bisher weiter, ohne Skons
  function fehlt(e) { return e && (e.status === 404 || /PGRST202|Could not find the function/i.test(e.code || e.message || '')); }
  function stored(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function store(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }

  // Bereich der aktuellen Seite (fuer Bereichs-Designs und Besuchs-Aufgaben)
  var HIER = (function (p) {
    return /\/wunschliste\//.test(p) ? 'wunschliste' : /\/gaming\//.test(p) ? 'gaming' : /\/games\//.test(p) ? 'games' : /\/haushalt\//.test(p) ? 'haushalt'
      : /\/gruppen\//.test(p) ? 'kalender' : /\/hub\//.test(p) ? 'hub' : null;
  })(location.pathname);
  // Seiten-Design sofort aus dem Zwischenspeicher (kein Aufblitzen), dann vom Server bestaetigt.
  // Ein Bereichs-Design fuer diese Seite hat Vorrang vor dem Seiten-Design.
  function setDesign(klasse) {
    window.SkDesign.set(klasse);
    store(DESIGN_KEY + (HIER ? '-' + HIER : ''), klasse || null);
  }
  function designAus(eq) {
    var b = HIER && eq && eq['bereich-' + HIER];
    return b && b.klasse ? b.klasse : eq && eq.design ? eq.design.klasse : null;
  }
  setDesign(stored(DESIGN_KEY + (HIER ? '-' + HIER : '')) || stored(DESIGN_KEY));

  // ---------------------------------------------------------------- Laden
  function load(force) {
    if (!me()) return Promise.resolve(null);
    if (S.loading && !force) return S.loading;
    S.loading = api().then(function (A) {
      // Neue Tabellen (5_pk_kapseln.sql) fehlen evtl. noch: dann wie bisher nur die normale Kapsel
      var leer = function () { return null; };
      return Promise.all([
        A.rpc('pk_status'),
        S.items ? S.items : A.get('pk_items', 'select=*&order=sort'),
        S.chancen ? S.chancen : A.get('pk_chancen', 'select=ergebnis,promille,sort&order=sort'),
        S.kapseln !== null ? S.kapseln : A.get('pk_kapseln', 'select=*&order=sort').catch(leer),
        S.kchancen !== null ? S.kchancen : A.get('pk_kapsel_chancen', 'select=kapsel,ergebnis,promille,sort&order=sort').catch(leer)
      ]);
    }).then(function (r) {
      S.st = r[0]; S.items = r[1] || []; S.chancen = r[2] || []; S.kapseln = r[3] || []; S.kchancen = r[4] || [];
      S.byId = {}; S.items.forEach(function (i) { S.byId[i.id] = i; });
      setDesign(designAus(S.st.equipped));
      paint(); deco();
      return S.st;
    }, function (e) { S.loading = null; if (fehlt(e)) S.off = true; return null; });
    return S.loading;
  }
  function heuteBerlin() { return S.st ? S.st.heute : ''; }
  function jetztIm(i) {
    var t = heuteBerlin();
    return i.aktiv && (!i.aktiv_von || t >= i.aktiv_von) && (!i.aktiv_bis || t <= i.aktiv_bis);
  }
  function owned(id) { return S.st && S.st.besitz && S.st.besitz.indexOf(id) >= 0; }
  function equippedId(slot) { var e = S.st && S.st.equipped && S.st.equipped[slot]; return e ? e.id : null; }

  // ---------------------------------------------------------------- Zaehler in der Konto-Leiste
  function paint() {
    punkt();
    var slot = $('.sks-slot');
    if (!slot) return;
    if (!S.st || !me()) { slot.innerHTML = ''; return; }
    var q = S.aq, qz = q ? aufgabenZahl(q) : null;
    slot.innerHTML = (q ? '<button type="button" class="sks-pill sks-qpill' + (q.offen ? ' neu' : '') + '" data-sks-open="aufgaben" aria-haspopup="dialog" title="Aufgaben' +
        (q.offen ? ' – etwas zum Abholen' : '') + '"><span aria-hidden="true">📜</span>' + (qz ? '<b>' + qz + '</b>' : '') + '</button>' : '') +
      '<button type="button" class="sks-pill' + (S.st.abgeholt && !S.bonus ? '' : ' neu') + '" aria-haspopup="dialog" title="Deine Skons' +
      (S.st.abgeholt ? '' : ' – heute noch abholen') + (S.bonus ? ' – ein Geschenk wartet' : '') + '"><span aria-hidden="true">✦</span><b>' + fmt(S.st.stand) + '</b><span class="sks-fire">🔥 ' + fmt(S.st.serie) + '</span>' +
      '<span class="skk-sr" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)"> Skons, Serie ' + S.st.serie + ' Tage</span></button>';
  }
  // Handy-App: Haushalt, Games und Wunschliste haben keinen Zaehler, deshalb der Punkt zusaetzlich am Profil-Symbol (skons.css)
  function wartet() { return !!(K.app && me() && S.st && (S.bonus || S.offen)); }
  function punkt() {
    var r = document.documentElement;
    r.toggleAttribute('data-sks-app', !!K.app);
    r.toggleAttribute('data-sks-wartet', wartet());
  }
  // "1/3" im Prolog (Pflicht), "2/4" im Monat
  function aufgabenZahl(q) {
    if (!q.prolog.fertig) { var p = q.prolog.schritte.filter(function (s) { return s.pflicht; }); return p.filter(function (s) { return s.abgeholt; }).length + '/' + p.length; }
    if (q.monat.frei) return q.monat.aufgaben.filter(function (a) { return a.abgeholt; }).length + '/' + q.monat.aufgaben.length;
    return '';
  }
  function ladeAufgaben() {
    if (!me() || S.off || S.aqOff) return Promise.resolve(null);
    return rpc('pk_aufgaben').then(function (q) { S.aq = q; paint(); deco(); return q; }, function (e) { if (fehlt(e)) S.aqOff = true; return null; });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.sks-pill, [data-sks-open]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    open(b.getAttribute('data-sks-open') || (S.st && (!S.st.abgeholt || S.bonus) ? 'heute' : 'shop'));
  }, true);

  // ---------------------------------------------------------------- Fenster (eigenes <dialog>, schliesst wie konto.js nur bei Druecken+Loslassen auf dem Hintergrund)
  function makeDlg(cls) {
    var d = document.createElement('dialog');
    d.className = 'skk-dlg ' + cls;
    d.innerHTML = '<div class="skk-card"><div class="skk-head"><div><p class="skk-eyebrow"></p><h2></h2></div>' +
      '<button type="button" class="skk-x" data-sks-close aria-label="Schließen"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
      '<div class="skk-body"></div></div>';
    document.body.appendChild(d);
    var downOn = false;
    function onBackdrop(e) {
      if (e.target !== d) return false;
      var r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    }
    d.addEventListener('pointerdown', function (e) { downOn = onBackdrop(e); });
    d.addEventListener('click', function (e) {
      var hit = downOn && onBackdrop(e); downOn = false;
      if (hit || e.target.closest('[data-sks-close]')) { e.preventDefault(); d.close(); }
    });
    d.addEventListener('close', function () { if (!$('dialog[open]')) document.documentElement.classList.remove('skk-lock'); if (d._onClose) { var f = d._onClose; d._onClose = null; f(); } });
    return d;
  }
  function show(d, eyebrow, title) {
    $('.skk-eyebrow', d).textContent = eyebrow || '';
    $('h2', d).textContent = title || '';
    if (!d.open) { try { d.showModal(); } catch (e) { d.setAttribute('open', ''); } }
    document.documentElement.classList.add('skk-lock');
    return $('.skk-body', d);
  }
  var hub = null, tab = 'heute', shopTab = 'namen';
  function open(which) {
    if (!me()) { K.login(); return; }
    if (!hub) hub = makeDlg('sks-dlg');
    tab = which || tab;
    var b = show(hub, '✦ Skons', 'Skons');
    b.innerHTML = '<p class="skk-lead">Lädt …</p>';
    Promise.all([load(true), ladeAufgaben()]).then(function (r) {
      if (!r[0]) { b.innerHTML = '<p class="sks-msg bad">Skons sind gerade nicht erreichbar.</p>'; return; }
      drawHub();
    });
  }
  function gratisSumme() {
    var n = S.st ? S.st.gratis_kapseln || 0 : 0, g = S.st && S.st.gutscheine || {};
    Object.keys(g).forEach(function (k) { n += g[k] || 0; });
    return n;
  }
  function drawHub() {
    var b = $('.skk-body', hub);
    $('.skk-eyebrow', hub).textContent = '✦ ' + fmt(S.st.stand) + ' Skons · 🔥 ' + fmt(S.st.serie) + ' ' + (S.st.serie === 1 ? 'Tag' : 'Tage');
    var tabs = [['heute', 'Heute']].concat(S.aqOff ? [] : [['aufgaben', 'Aufgaben']], [['shop', 'Shop'], ['kapsel', 'Kapsel'], ['meins', 'Meins']]);
    if (tab === 'aufgaben' && S.aqOff) tab = 'heute';
    var gratis = gratisSumme();
    b.innerHTML = '<div class="sks-tabs" role="tablist" aria-label="Skons">' + tabs.map(function (t) {
      return '<button type="button" class="sks-tab" role="tab" data-tab="' + t[0] + '" aria-selected="' + (t[0] === tab) + '">' + t[1] +
        (t[0] === 'heute' && (!S.st.abgeholt || S.bonus) ? ' •' : '') + (t[0] === 'aufgaben' && S.aq && S.aq.offen ? ' •' : '') +
        (t[0] === 'kapsel' && gratis ? ' (' + gratis + ' gratis)' : '') + '</button>';
    }).join('') + '</div><div class="sks-pane" role="tabpanel"></div>';
    $('h2', hub).textContent = { heute: 'Tägliche Skons', aufgaben: 'Aufgaben', shop: 'Shop', kapsel: 'Kapsel', meins: 'Meine Sachen' }[tab];
    b.onclick = function (e) {
      var t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; drawHub(); return; }
    };
    var p = $('.sks-pane', b);
    ({ heute: paneHeute, aufgaben: paneAufgaben, shop: paneShop, kapsel: paneKapsel, meins: paneMeins })[tab](p);
  }
  function refreshAfter(st) {
    if (st && typeof st.stand === 'number') S.st.stand = st.stand;
    return Promise.all([load(true), ladeAufgaben()]).then(function () { if (hub && hub.open) drawHub(); });
  }

  // ---------------------------------------------------------------- Heute
  function tageswert(n) { return 10 + Math.min(Math.max(n, 1) - 1, 10); }
  function paneHeute(p, ergebnis) {
    var st = S.st, serie = st.serie, heute = st.abgeholt ? serie : serie + 1;
    var start = heute - ((heute - 1) % 7);
    var days = [];
    for (var i = 0; i < 7; i++) {
      var n = start + i, cls = n < heute ? 'done' : n === heute ? (st.abgeholt ? 'done now' : 'now') : '';
      days.push('<div class="sks-day ' + cls + '">Tag<b>' + n + '</b>' + (n % 7 === 0 ? '+' + tageswert(n) + ' +30' : '+' + tageswert(n)) + '</div>');
    }
    var sp = st.special, wert = sp ? sp.skons : tageswert(heute);
    var parts = ergebnis ? ergebnis.teile.map(function (t) {
      var name = t.art === 'daily' ? 'Tageswert (Tag ' + ergebnis.serie + ')' : t.art === 'special' ? t.name : t.art === 'woche' ? 'Volle Woche' : t.art === '30-tage' ? '30 Tage in Folge' : '100 Tage in Folge';
      return '<li><span>' + esc(name) + (t.kapsel ? ' + Gratis-Kapsel' : '') + (t.item ? ' + Rahmen „Hundert“' : '') + '</span><b>+' + t.skons + ' ✦</b></li>';
    }).join('') : '';
    p.innerHTML = (S.bonus ? '<div class="sks-box sks-geschenk"><p class="skk-lead">🎁 ' + esc(S.bonus.name) + '</p><button type="button" class="skk-btn skk-primary" data-geschenk>Ansehen</button></div>' : '') +
      '<div class="sks-box" style="display:grid;gap:10px">' +
      (st.abgeholt
        ? '<p class="skk-lead">' + (ergebnis ? 'Abgeholt! ' + (ergebnis.schutz_genutzt ? 'Dein Serienschutz hat einen verpassten Tag aufgefangen.' : '') : 'Heute schon abgeholt. Morgen geht es weiter.') + '</p>' +
          (ergebnis ? '<div class="sks-big sks-pop">+' + fmt(ergebnis.summe) + ' ✦</div><ul class="sks-parts">' + parts + '</ul>'
            : '<div class="sks-big">✓</div><p class="sks-note">Morgen: +' + tageswert(serie + 1) + ' ✦' + ((serie + 1) % 7 === 0 ? ' und Wochen-Bonus +30' : '') + '</p>')
        : '<p class="skk-lead">' + (sp ? '🎉 Heute ist ' + esc(sp.name) + '!' : 'Tag ' + heute + (heute > 1 ? ' in Folge 🔥' : ' – los geht’s')) + '</p>' +
          '<div class="sks-big">+' + wert + ' ✦</div>' +
          '<p class="sks-note">' + (sp ? 'Special statt Tageswert' + (sp.gratis_kapsel ? ', dazu eine Gratis-Kapsel.' : '.') : '10 Grundwert + ' + Math.min(heute - 1, 10) + ' Serienbonus (höchstens +10).') +
          (heute % 7 === 0 ? ' Dazu Wochen-Bonus +30.' : '') + '</p>') +
      '<div class="sks-days" aria-label="Diese Woche">' + days.join('') + '</div>' +
      '<p class="sks-msg" data-m aria-live="polite"></p>' +
      '<div class="skk-foot" style="justify-content:flex-start">' + (st.abgeholt ? '' : '<button type="button" class="skk-btn skk-primary" data-claim autofocus>Abholen</button>') +
        '<button type="button" class="skk-btn" data-tab="shop">Zum Shop</button><button type="button" class="skk-btn" data-tab="kapsel">Kapsel</button></div></div>' +
      '<div class="sks-facts">' +
        '<div><small>Stand</small><b>' + fmt(st.stand) + ' ✦</b></div>' +
        '<div><small>Beste Serie</small><b>' + fmt(st.beste_serie) + ' Tage</b></div>' +
        '<div><small>Serienschutz</small><b>' + (st.schutz_frei ? '1 frei' : 'verbraucht') + '</b></div>' +
        '<div><small>Gratis-Kapseln</small><b>' + fmt(st.gratis_kapseln) + '</b></div></div>' +
      '<details class="sks-note"><summary>So gibt es Skons</summary><p>Jeden Tag 10 ✦, +1 je Tag in Folge (höchstens 20). Jede volle Woche +30, nach 30 Tagen +150 und eine Gratis-Kapsel, ' +
        'nach 100 Tagen +500 und den Rahmen „Hundert“. Ein Serienschutz pro Monat fängt einen verpassten Tag ab. ' +
        'Specials statt Tageswert: Neujahr +60 (+ Kapsel), Ostersonntag +60, Sommermitte 16.7. +50 (+ Kapsel), 24.–26.12. je +50 (+ Kapsel am 24.), ' +
        'dein Geburtstag +100 (+ Kapsel). Der Tag wechselt um Mitternacht (deutsche Zeit). Skons gibt es nicht für Geld und man kann sie nicht verschenken.</p></details>';
    var gb = $('[data-geschenk]', p);
    if (gb) gb.addEventListener('click', function () { var b = S.bonus; hub.close(); if (b) zeigeBonus(b); });
    var btn = $('[data-claim]', p);
    if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) {} btn.addEventListener('click', function () {
      btn.disabled = true;
      rpc('pk_abholen').then(function (r) {
        store(DAILY_KEY + me(), heuteBerlin());
        if (r && r.status === 'neu') { S.offen = false; S.st.abgeholt = true; S.st.stand = r.stand; S.st.serie = r.serie; S.st.gratis_kapseln = r.gratis_kapseln; paint(); paneHeute(p, r); $('.skk-eyebrow', hub).textContent = '✦ ' + fmt(r.stand) + ' Skons · 🔥 ' + fmt(r.serie) + ' ' + (r.serie === 1 ? 'Tag' : 'Tage'); }
        load(true).then(function () { $$('.sks-tab', hub).forEach(function (t) { if (t.dataset.tab === 'heute') t.textContent = 'Heute'; }); });
        ladeAufgaben();
      }, function (e) { btn.disabled = false; var m = $('[data-m]', p); m.className = 'sks-msg bad'; m.textContent = errText(e); });
    }); }
  }

  // ---------------------------------------------------------------- Vorschau eines Items
  function myName() { var pr = K.profile(); return pr && pr.name || 'Dein Name'; }
  function namePv(it) {
    var cls = it.klasse ? ' sks-' + esc(it.klasse) : '';
    return '<span class="sks-n' + cls + '">' + esc(myName()) + '</span>' + (it.art === 'sticker' ? '<i class="sks-sticker">' + esc(it.wert) + '</i>' : '');
  }
  function preview(it) {
    if (it.art === 'emoji' || it.art === 'emoji_paket') return '<div class="sks-pv emo">' + esc(it.wert) + '</div>';
    if (it.art === 'rahmen') return '<div class="sks-pv">' + K.avatar(K.profile() || { avatar: '🙂', color: '#ffcb05' }, 'lg').replace('class="skk-av', 'class="skk-av sks-' + esc(it.klasse)) + '</div>';
    if (it.art === 'design') return '<div class="sks-pv"><span class="sks-design-pv sks-' + esc(it.klasse) + '"><i></i></span></div>';
    if (it.art === 'bereich') return '<div class="sks-pv" style="display:grid;gap:4px"><span class="sks-design-pv sks-' + esc(it.klasse) + '"><i></i></span><small>' + esc(BEREICH[it.bereich] || '') + '</small></div>';
    if (it.art === 'profil') return '<div class="sks-pv" style="padding:4px"><span class="sks-profil-pv sks-' + esc(it.klasse) + '">' + esc(myName()) + '</span></div>';
    return '<div class="sks-pv">' + namePv(it) + '</div>';
  }
  function slotOf(it) { return it.art === 'bereich' ? 'bereich-' + it.bereich : it.art; }
  function evTag(it) { return it.event ? '<span class="sks-ev">' + esc(EVENT[it.event] || it.event) + '</span>' : ''; }

  // ---------------------------------------------------------------- Shop
  var SHOP_TABS = [['namen', 'Namen', ['farbe', 'unterstrich', 'schrift', 'animation', 'sticker']], ['rahmen', 'Rahmen', ['rahmen', 'profil']], ['emojis', 'Emojis', ['emoji', 'emoji_paket']],
    ['designs', 'Designs', ['design']], ['uploads', 'Uploads', []]];
  // Laufendes Event mit Shop-Sachen: eigener Reiter vorne (z. B. Weihnachten)
  function shopTabs() {
    var ev = null;
    S.items.forEach(function (i) { if (!ev && i.quelle === 'shop' && i.event && jetztIm(i)) ev = i.event; });
    return ev ? [['ev:' + ev, (ev.indexOf('weihnachten') === 0 ? '🎄 ' : '') + (EVENT[ev] || ev), null]].concat(SHOP_TABS) : SHOP_TABS;
  }
  function paneShop(p) {
    var TABS = shopTabs();
    if (shopTab === 'namen' && TABS[0][0].indexOf('ev:') === 0 && !S.shopGesehen) { shopTab = TABS[0][0]; S.shopGesehen = true; }
    var t = TABS.filter(function (x) { return x[0] === shopTab; })[0] || TABS[0];
    var head = '<div class="sks-sub" role="tablist" aria-label="Shop-Bereiche">' + TABS.map(function (x) {
      return '<button type="button" class="sks-tab" data-shop="' + x[0] + '" aria-selected="' + (x[0] === t[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>';
    var body;
    if (t[0] === 'uploads') {
      body = '<div class="sks-grid">' +
        '<div class="sks-card"><div class="sks-pv emo">🖼️</div><b>Bild hochladen</b><small>Profilbild und Rückblick-Bilder, ab dem ersten Bild. Bilder brauchen Speicherplatz.</small><span class="sks-price">25 ✦ je Bild</span></div>' +
        '<div class="sks-card"><div class="sks-pv">' + esc(myName()) + '</div><b>Namen ändern</b><small>Die erste Änderung ist gratis, danach kostet jede.</small><span class="sks-price">' +
          (S.st.name_frei ? 'Erste gratis' : '100 ✦') + '</span></div>' +
        '<div class="sks-card"><div class="sks-pv emo">🃏</div><b>Kartenscans</b><small>Scans in Skeison Games bleiben kostenlos.</small><span class="sks-price">frei</span></div></div>' +
        '<p class="sks-note">Bezahlt wird erst beim Hochladen oder Speichern. Du wirst vorher gefragt.</p>';
    } else if (t[0] === 'designs') {
      var ds = S.items.filter(function (i) { return i.art === 'design' && (i.quelle !== 'kapsel' || jetztIm(i)); });
      var bx = {}; S.items.forEach(function (i) { if (i.art === 'bereich' && (jetztIm(i) || owned(i.id))) (bx[i.klasse] = bx[i.klasse] || []).push(i); });
      body = '<p class="skk-lead">Seiten-Designs ändern die Akzente auf allen Skeison-Seiten (der Hintergrund bleibt grau). Es gibt sie nur als legendären Preis aus der Kapsel.</p>' +
        '<div class="sks-grid">' + ds.map(function (it) { return card(it, 'design'); }).join('') + '</div>' +
        (Object.keys(bx).length ? '<p class="skk-lead" style="margin-top:14px">Bereichs-Designs gelten nur für einen Bereich (z. B. nur die Wunschliste) und gehen dort vor dem Seiten-Design. ' +
          'Sammelbar in der Event-Kapsel (selten).</p><div class="sks-grid">' + Object.keys(bx).map(function (k) { return bx[k].map(function (it) { return card(it, 'design'); }).join(''); }).join('') + '</div>' : '') +
        '<div class="skk-foot" style="justify-content:flex-start"><button type="button" class="skk-btn skk-primary" data-tab="kapsel">Zur Kapsel</button></div>';
    } else if (t[0].indexOf('ev:') === 0) {
      var evl = S.items.filter(function (i) { return i.quelle === 'shop' && i.event === t[0].slice(3) && jetztIm(i); });
      var bis = evl.reduce(function (m, i) { return i.aktiv_bis && (!m || i.aktiv_bis < m) ? i.aktiv_bis : m; }, null);
      body = '<p class="skk-lead">Nur im Shop und nur ' + (bis ? 'bis ' + new Date(String(bis).slice(0, 10) + 'T12:00:00').toLocaleDateString('de-DE') : 'während des Events') +
        '. Was du kaufst, bleibt für immer. Weitere Sachen gibt es nur in der Event-Kapsel.</p>' +
        '<div class="sks-grid">' + evl.map(function (it) { return card(it, 'shop'); }).join('') + '</div>';
    } else {
      var list = S.items.filter(function (i) { return i.quelle === 'shop' && t[2].indexOf(i.art) >= 0 && jetztIm(i); });
      body = '<div class="sks-grid">' + list.map(function (it) { return card(it, 'shop'); }).join('') + '</div>';
    }
    p.innerHTML = head + '<p class="sks-msg" data-m aria-live="polite"></p>' + body;
    p.onclick = function (e) {
      var s = e.target.closest('[data-shop]'); if (s) { shopTab = s.dataset.shop; paneShop(p); return; }
      var buy = e.target.closest('[data-buy]');
      if (buy) {
        if (!buy.classList.contains('armed')) { $$('.armed', p).forEach(function (x) { x.classList.remove('armed'); x.textContent = x.dataset.label; }); buy.classList.add('armed'); buy.textContent = 'Sicher? ' + buy.dataset.preis + ' ✦'; return; }
        buy.disabled = true;
        rpc('pk_kaufen', { p_item: buy.dataset.buy }).then(function (r) {
          var it = S.byId[buy.dataset.buy];
          return refreshAfter(r).then(function () { K.toast((it ? it.name : 'Gekauft') + ' gehört jetzt dir ✓'); });
        }, function (err) { buy.disabled = false; var m = $('[data-m]', p); m.className = 'sks-msg bad'; m.textContent = errText(err); });
        return;
      }
      anlegenKlick(e, p);
    };
  }
  function card(it, mode) {
    var has = owned(it.id), slot = slotOf(it), on = equippedId(slot) === it.id, equipable = SLOTS.some(function (s) { return s[0] === it.art; });
    var act;
    if (has) act = equipable ? '<button type="button" class="skk-btn' + (on ? '' : ' skk-primary') + '" data-equip="' + esc(it.id) + '" data-slot="' + esc(slot) + '">' + (on ? 'Ablegen' : 'Anlegen') + '</button>'
      : '<small>Im Profil unter „Emoji“ wählbar</small>';
    else if (mode === 'shop') act = '<button type="button" class="skk-btn" data-buy="' + esc(it.id) + '" data-preis="' + it.preis + '" data-label="Kaufen · ' + it.preis + ' ✦"' +
      (S.st.stand < it.preis ? ' title="Noch ' + fmt(it.preis - S.st.stand) + ' ✦ fehlen"' : '') + '>Kaufen · ' + it.preis + ' ✦</button>';
    else act = '<small>' + (it.quelle === 'kapsel' ? 'Nur aus der Kapsel' : 'Belohnung') + '</small>';
    return '<div class="sks-card' + (has ? ' owned' : '') + (on ? ' on' : '') + '">' + preview(it) + '<b>' + esc(it.name) + evTag(it) + '</b>' +
      '<small>' + esc(ART[it.art] || '') + (it.stufe ? ' · <span class="sks-rar sks-r-' + it.stufe + '">' + STUFE[it.stufe] + '</span>' : '') + (has ? ' · im Besitz' : '') + '</small>' + act + '</div>';
  }
  function anlegenKlick(e, p) {
    var b = e.target.closest('[data-equip]'); if (!b) return;
    var on = equippedId(b.dataset.slot) === b.dataset.equip;
    b.disabled = true;
    rpc('pk_anlegen', { p_slot: b.dataset.slot, p_item: on ? null : b.dataset.equip }).then(function () {
      return refreshAfter().then(function () { K.toast(on ? 'Abgelegt' : 'Angelegt ✓'); });
    }, function (err) { b.disabled = false; var m = $('[data-m]', p); if (m) { m.className = 'sks-msg bad'; m.textContent = errText(err); } });
  }

  // Kapseln: aus pk_kapseln (5_pk_kapseln.sql); fehlt die Tabelle, gibt es nur die normale wie bisher
  var kapselWahl = 'normal';
  function kapselListe() {
    var t = heuteBerlin();
    var l = (S.kapseln || []).filter(function (k) { return k.aktiv && (!k.aktiv_von || t >= k.aktiv_von) && (!k.aktiv_bis || t <= k.aktiv_bis); });
    if (!l.length) return [{ id: 'normal', name: 'Kapsel', preis: 100, zehner: true, event: null, zurueck_min: 50, zurueck_max: 150, alt: true }];
    return l;
  }
  function kapselChancen(k) {
    if (k.alt) return S.chancen;
    return (S.kchancen || []).filter(function (c) { return c.kapsel === k.id; });
  }
  function gratisFuer(k) { return k.id === 'normal' ? S.st.gratis_kapseln || 0 : (S.st.gutscheine || {})[k.id] || 0; }
  function kKlasse(k) { return 'sks-k-' + (k.event ? 'event' : k.id); }
  function kIcon(k) { return k.event ? (k.event.indexOf('weihnachten') === 0 ? '🎄' : '✸') : KICON[k.id] || '✦'; }
  function paneKapsel(p) {
    var st = S.st, liste = kapselListe();
    var k = liste.filter(function (x) { return x.id === kapselWahl; })[0] || liste[0];
    kapselWahl = k.id;
    var pool = {};
    S.items.forEach(function (i) {
      if (i.quelle !== 'kapsel' || !jetztIm(i)) return;
      if (!k.alt && (i.event || null) !== (k.event || null)) return;
      (pool[i.stufe] = pool[i.stufe] || []).push(i);
    });
    var zr = fmt(k.zurueck_min) + '–' + fmt(k.zurueck_max) + ' ✦';
    var ch = kapselChancen(k), maxP = Math.max.apply(null, ch.map(function (c) { return c.promille; }).concat([1]));
    var odds = ch.map(function (c) {
      var pct = (c.promille / 10).toLocaleString('de-DE', { maximumFractionDigits: 1 });
      var inh = c.ergebnis === 'niete' ? 'nichts' : c.ergebnis === 'zurueck' ? zr : (pool[c.ergebnis] || []).length + ' Sachen';
      // Balken relativ zur groessten Chance dieser Kapsel (sonst laeuft z. B. 58 % ueber), 0 % ohne Balken
      var w = c.promille ? Math.max(c.promille / maxP * 96, 2) : 0;
      return '<div class="sks-odd sks-r-' + c.ergebnis + '"><span>' + STUFE[c.ergebnis] + '</span><i style="width:' + w.toFixed(1) + '%' + (c.promille ? '' : ';visibility:hidden') + '" title="' + inh + '"></i><span>' + (c.promille ? pct + ' %' : '–') + '</span></div>';
    }).join('');
    var ok = st.kapsel_ok, gr = gratisFuer(k);
    var wahl = liste.length > 1 ? '<div class="sks-caps" role="group" aria-label="Kapsel wählen">' + liste.map(function (x) {
      var g = gratisFuer(x);
      return '<button type="button" class="sks-capb ' + kKlasse(x) + '" data-kap="' + esc(x.id) + '" aria-pressed="' + (x.id === k.id) + '"><i aria-hidden="true">' + kIcon(x) + '</i>' +
        '<span style="color:var(--skk-text)">' + esc(x.name) + '</span><small>' + fmt(x.preis) + ' ✦</small>' + (g ? '<span class="sks-gs">' + g + ' gratis</span>' : '') + '</button>';
    }).join('') + '</div>' : '';
    var info = k.event ? '<p class="sks-box" style="padding:10px 14px">' + kIcon(k) + ' <b>' + esc(EVENT[k.event] || k.event) + '-Kapsel</b>: nur Sachen aus dem Event' +
        (k.aktiv_bis ? ', erhältlich bis ' + new Date(String(k.aktiv_bis).slice(0, 10) + 'T12:00:00').toLocaleDateString('de-DE') : '') + '.</p>' : '';
    p.innerHTML = wahl + info +
      '<div class="sks-two"><div style="display:grid;gap:10px">' +
        '<div class="sks-cap ' + kKlasse(k) + '" aria-hidden="true">' + kIcon(k) + '</div>' +
        '<div class="sks-cap-btns">' + (gr ? '<button type="button" class="skk-btn skk-primary" data-pull="1" data-gratis="1">Gratis öffnen (' + gr + ')</button>' : '') +
          '<button type="button" class="skk-btn' + (gr ? '' : ' skk-primary') + '" data-pull="1">1× · ' + fmt(k.preis) + ' ✦</button>' +
          (k.zehner ? '<button type="button" class="skk-btn" data-pull="10">10× · ' + fmt(k.preis * 9) + ' ✦</button>' : '') + '</div>' +
        (ok ? '' : '<p class="sks-note">Kapseln gibt es ab dem 3. Tag nach der Anmeldung (ab ' + new Date(st.kapsel_ab).toLocaleDateString('de-DE') + ').</p>') +
        (st.stand < k.preis && !gr ? '<p class="sks-note">Noch ' + fmt(k.preis - st.stand) + ' ✦ bis zu dieser Kapsel.</p>' : '') +
        '<p class="sks-msg" data-m aria-live="polite"></p></div>' +
      '<div><p class="skk-label" style="margin-bottom:8px!important">Wahrscheinlichkeiten je Öffnung</p><div class="sks-odds">' + odds + '</div>' +
        '<p class="sks-note" style="margin-top:8px">Reiner Zufall, gewürfelt auf dem Server. Jede Öffnung ist unabhängig. „Skons zurück“ bringt ' + zr + '. ' +
          (k.alt ? 'Doppelte bringen 30 ✦ zurück.' : 'Doppelte bringen je nach Stufe ' + DUP.gewoehnlich + ' / ' + DUP.selten + ' / ' + DUP.episch + ' / ' + DUP.legendaer + ' ✦ zurück.') +
          (k.zehner ? ' 10× gibt es zum Preis von 9.' : '') + '</p>' +
        '<details class="sks-note"><summary>Was drin ist</summary>' + ['gewoehnlich', 'selten', 'episch', 'legendaer'].map(function (s) {
          var l = pool[s] || [];
          return l.length ? '<p><span class="sks-rar sks-r-' + s + '">' + STUFE[s] + '</span>: ' + l.map(function (i) { return esc(i.name) + (owned(i.id) ? ' ✓' : ''); }).join(', ') + '</p>' : '';
        }).join('') + '</details></div></div>' +
      '<div class="sks-results" data-res aria-live="polite"></div>' +
      '<div><p class="skk-label">Deine letzten Öffnungen</p><ul class="sks-hist" data-hist><li>…</li></ul></div>';
    hist($('[data-hist]', p));
    p.onclick = function (e) {
      var kb = e.target.closest('[data-kap]'); if (kb) { kapselWahl = kb.dataset.kap; paneKapsel(p); return; }
      var b = e.target.closest('[data-pull]'); if (!b) { anlegenKlick(e, p); return; }
      var n = +b.dataset.pull, gratis = !!b.dataset.gratis, m = $('[data-m]', p), cap = $('.sks-cap', p);
      $$('[data-pull]', p).forEach(function (x) { x.disabled = true; });
      m.className = 'sks-msg'; m.textContent = '';
      // Grosse Oeffnung als eigenes Popup (ohne reduzierte Bewegung), sonst wie bisher
      var sh = ruhig() ? null : kapselShow(k);
      if (!sh) { cap.classList.remove('spin'); void cap.offsetWidth; cap.classList.add('spin'); }
      var wait = sh || ruhig() ? 0 : 1400, t0 = Date.now();
      var call = k.alt ? rpc('pk_ziehen', { p_anzahl: n, p_gratis: gratis }) : rpc('pk_kapsel_ziehen', { p_kapsel: k.id, p_anzahl: n, p_gratis: gratis });
      call.then(function (r) {
        (sh ? sh.zeigen(r) : Promise.resolve()).then(function () { setTimeout(function () {
          S.st.stand = r.stand; S.st.gratis_kapseln = r.gratis_kapseln; if (r.gutscheine) S.st.gutscheine = r.gutscheine;
          Promise.all([load(true), ladeAufgaben()]).then(function () {
            drawHub();
            var pane = $('.sks-pane', hub), res = $('[data-res]', pane);
            res.innerHTML = r.ziehungen.map(function (z, i) {
              var it = z.item;
              return '<div class="sks-res sks-pop" style="--d:' + (i * 0.06) + 's"><span class="sks-rar sks-r-' + z.ergebnis + '">' + STUFE[z.ergebnis] + '</span>' +
                (it ? '<b>' + esc(it.name) + '</b><small>' + esc(ART[it.art] || '') + (z.duplikat ? ' · doppelt, +' + z.skons + ' ✦' : ' · neu!') + '</small>'
                  : z.ergebnis === 'zurueck' ? '<b>+' + fmt(z.skons) + ' ✦</b>' : z.duplikat ? '<b>+' + z.skons + ' ✦</b>' : '<b>Leider nichts</b>') + '</div>';
            }).join('');
          });
        }, Math.max(0, wait - (Date.now() - t0))); });
      }, function (err) {
        if (sh) sh.weg();
        $$('[data-pull]', p).forEach(function (x) { x.disabled = false; }); cap.classList.remove('spin'); m.className = 'sks-msg bad'; m.textContent = errText(err);
      });
    };
  }

  // ---------------------------------------------------------------- Kapsel-Oeffnung (Animation)
  // Phase 1 "Aufladen": je hoeher die Kapsel, desto laenger, staerker und heller (Event-Kapsel: eigener Look).
  // Phase 2 "Aufbruch": richtet sich nach dem besten Ergebnis der Ziehung (Funken, Blitz, Strahlen, Beben).
  // Der Server hat laengst entschieden; die Animation zeigt nur, was kam. Ueberspringen geht jederzeit.
  var RANG = { niete: 0, zurueck: 1, gewoehnlich: 2, selten: 3, episch: 4, legendaer: 5 };
  var FARBE = { niete: '#9a9a94', zurueck: '#3ddc84', gewoehnlich: '#8fb4ff', selten: '#c58bff', episch: '#ff9f43', legendaer: '#ffcb05' };
  var LADEN = { normal: 1300, selten: 1700, episch: 2200, legendaer: 2900, event: 2300 };
  var FUNKEN = [0, 8, 14, 22, 34, 52];
  function ruhig() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function stufeVon(k) { return k.event ? 'event' : LADEN[k.id] ? k.id : 'normal'; }
  function zufall(a, b) { return a + Math.random() * (b - a); }
  function kapselShow(k) {
    var st = stufeVon(k), ev = k.event ? k.event.split('-')[0] : '';
    // eigenes Modal-Dialog, damit es ueber dem (ebenfalls modalen) Skons-Fenster liegt
    var el = document.createElement('dialog');
    el.className = 'sks-show sks-show-' + st + (ev ? ' sks-show-ev sks-ev-' + ev : '');
    el.innerHTML = '<div class="sks-show-card" role="dialog" aria-modal="true" aria-label="Kapsel wird geöffnet">' +
      '<div class="sks-stage"><div class="sks-rays"></div><div class="sks-ring"></div><div class="sks-ring r2"></div><div class="sks-fx"></div><div class="sks-blitz"></div>' +
        '<div class="sks-cap sks-cap-big ' + kKlasse(k) + '">' + kIcon(k) + '</div><p class="sks-show-t">' + esc(k.name) + '</p></div>' +
      '<div class="sks-show-res" aria-live="polite"></div>' +
      '<div class="sks-show-foot"><button type="button" class="skk-btn" data-skip>Überspringen</button></div></div>';
    document.body.appendChild(el);
    try { el.showModal(); } catch (e) { el.setAttribute('open', ''); }
    el.addEventListener('cancel', function (e) { e.preventDefault(); if (fertig) zu(); });
    var fx = $('.sks-fx', el), stage = $('.sks-stage', el), knopf = $('[data-skip]', el), offen = false, fertig = false;
    // Event-Kapsel: Schnee faellt schon beim Aufladen
    if (ev) for (var i = 0; i < 26; i++) fx.insertAdjacentHTML('beforeend', '<i class="sks-flocke" style="left:' + zufall(0, 100).toFixed(1) + '%;--d:' + zufall(0, 2.4).toFixed(2) + 's;--t:' + zufall(2.2, 4).toFixed(2) + 's;--s:' + zufall(.6, 1.2).toFixed(2) + '">' + (i % 5 ? '❄' : '✦') + '</i>');
    void el.offsetWidth; el.classList.add('an'); stage.classList.add('laden');
    var aufgeladen, ladeEnde = new Promise(function (ok) { aufgeladen = ok; setTimeout(ok, LADEN[st]); });
    function zu() { if (!el.parentNode) return; el.classList.remove('an'); el.classList.add('aus'); setTimeout(function () { try { el.close(); } catch (e) {} el.remove(); }, 220); }
    // Schliessen nur, wenn Mousedown und Mouseup auf dem Hintergrund waren (wie alle Popups)
    var unten = false;
    el.addEventListener('mousedown', function (e) { unten = e.target === el; });
    el.addEventListener('mouseup', function (e) { if (unten && e.target === el && fertig) zu(); unten = false; });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-anlegen]'); if (!b || b.disabled) return;
      b.disabled = true; b.textContent = 'Wird angelegt …';
      rpc('pk_anlegen', { p_slot: b.dataset.slot, p_item: b.dataset.anlegen }).then(function () { b.textContent = 'Angelegt ✓'; return load(true); },
        function () { b.disabled = false; b.textContent = 'Gleich anlegen'; });
    });
    knopf.onclick = function () { if (fertig) zu(); else { aufgeladen(); el.classList.add('schnell'); } };
    function funken(rang, farbe) {
      var n = FUNKEN[rang] + (ev ? 10 : 0), html = '';
      for (var i = 0; i < n; i++) {
        var zeichen = ev ? ['❄', '✦', '★', '•'][i % 4] : rang >= 5 ? (i % 3 ? '★' : '✦') : rang >= 3 ? (i % 2 ? '✦' : '•') : '•';
        var c = ev && i % 3 === 1 ? '#ff5f5f' : ev && i % 3 === 2 ? '#5fcf8a' : farbe;
        html += '<i class="sks-funke" style="--a:' + (360 / n * i + zufall(-8, 8)).toFixed(1) + 'deg;--r:' + zufall(70, 70 + rang * 22).toFixed(0) + 'px;--c:' + c +
          ';--d:' + zufall(0, .15).toFixed(2) + 's;--s:' + zufall(.7, 1.3 + rang * .12).toFixed(2) + '">' + zeichen + '</i>';
      }
      fx.insertAdjacentHTML('beforeend', html);
    }
    return {
      zeigen: function (r) {
        return ladeEnde.then(function () {
          if (offen || !el.parentNode) return; offen = true;
          var z = r.ziehungen || [], best = z.reduce(function (a, x) { return RANG[x.ergebnis] > RANG[a] ? x.ergebnis : a; }, 'niete'), rang = RANG[best];
          stage.style.setProperty('--best', FARBE[best]);
          stage.classList.remove('laden'); el.classList.add('auf', 'best-' + best);
          funken(rang, FARBE[best]);
          var res = $('.sks-show-res', el);
          var verz = rang >= 5 ? .55 : rang >= 4 ? .4 : .25;
          res.innerHTML = '<p class="sks-show-best sks-r-' + best + '" style="--v:' + verz + 's">' +
            (rang >= 5 ? 'LEGENDÄR!' : rang >= 4 ? 'Episch!' : rang >= 3 ? 'Selten!' : rang === 2 ? (z.length > 1 ? 'Geschafft!' : 'Neu dabei') : best === 'zurueck' ? 'Skons zurück' : 'Leider nichts') + '</p>' +
            '<div class="sks-show-grid' + (z.length > 1 ? ' viele' : '') + '">' + z.map(function (x, i) {
              var it = x.item && (S.byId[x.item.id] || x.item);
              return '<div class="sks-sr sks-sr-' + x.ergebnis + '" style="--v:' + (verz + .1 + i * (z.length > 1 ? .09 : 0)).toFixed(2) + 's">' +
                '<span class="sks-rar sks-r-' + x.ergebnis + '">' + STUFE[x.ergebnis] + '</span>' +
                (it ? preview(it) + '<b>' + esc(it.name) + '</b><small>' + esc(ART[it.art] || '') + (x.duplikat ? ' · doppelt, +' + x.skons + ' ✦' : ' · neu!') + '</small>' +
                    (!x.duplikat && SLOTS.some(function (s) { return s[0] === it.art; }) ? '<button type="button" class="skk-btn" data-anlegen="' + esc(it.id) + '" data-slot="' + esc(slotOf(it)) + '">Gleich anlegen</button>' : '')
                  : x.ergebnis === 'zurueck' || x.duplikat ? '<b>+' + fmt(x.skons) + ' ✦</b>' : '<b>Nichts</b>') + '</div>';
            }).join('') + '</div>';
          knopf.textContent = 'Weiter'; knopf.classList.add('skk-primary');
          setTimeout(function () { fertig = true; try { knopf.focus({ preventScroll: true }); } catch (e) {} }, 300);
        });
      },
      weg: zu
    };
  }
  function hist(ul) {
    api().then(function (A) { return A.get('pk_pulls', 'select=*&order=id.desc&limit=12'); }).then(function (rows) {
      if (!rows.length) { ul.innerHTML = '<li>Noch keine.</li>'; return; }
      var kn = {}; (S.kapseln || []).forEach(function (k) { kn[k.id] = k.name; });
      ul.innerHTML = rows.map(function (r) {
        var it = S.byId[r.item_id];
        return '<li>' + (r.kapsel && r.kapsel !== 'normal' && kn[r.kapsel] ? esc(kn[r.kapsel]) + ': ' : '') + '<span class="sks-rar sks-r-' + r.ergebnis + '">' + STUFE[r.ergebnis] + '</span> ' + (it ? esc(it.name) : '') + (r.skons ? ' +' + r.skons + ' ✦' : '') +
          (r.gratis ? ' · gratis' : '') + ' · ' + new Date(r.created_at).toLocaleDateString('de-DE') + '</li>';
      }).join('');
    }).catch(function () { ul.innerHTML = '<li>Gerade nicht ladbar.</li>'; });
  }

  // ---------------------------------------------------------------- Meins
  function paneMeins(p) {
    var mine = S.items.filter(function (i) { return owned(i.id); });
    var prof = K.profile() || { avatar: '🙂', color: '#ffcb05' };
    p.innerHTML = '<div class="sks-box" data-sks-card="' + esc(me()) + '" style="display:flex;gap:14px;align-items:center">' + K.avatar(Object.assign({}, prof, { id: me() }), 'lg') +
      '<div><b style="font-size:1.25rem" data-sks-name="' + esc(me()) + '">' + esc(myName()) + '</b><p class="sks-note">So sehen dich deine Freunde.</p>' +
      '<span class="sks-questline" data-sks-quest="' + esc(me()) + '"></span></div></div>' +
      '<p class="sks-msg" data-m aria-live="polite"></p>' +
      (mine.length ? SLOTS.concat([['emoji', 'Emojis']]).map(function (s) {
        var l = mine.filter(function (i) { return s[0] === 'emoji' ? i.art === 'emoji' || i.art === 'emoji_paket' : i.art === s[0]; });
        return l.length ? '<div><p class="skk-label">' + s[1] + '</p><div class="sks-grid">' + l.map(function (it) { return card(it, 'meins'); }).join('') + '</div></div>' : '';
      }).join('') : '<p class="skk-lead">Noch nichts gesammelt. Im Shop und in der Kapsel gibt es Farben, Rahmen, Emojis und Seiten-Designs.</p>' +
        '<div class="skk-foot" style="justify-content:flex-start"><button type="button" class="skk-btn skk-primary" data-tab="shop">Zum Shop</button></div>');
    p.onclick = function (e) { anlegenKlick(e, p); };
    deco();
  }

  // ---------------------------------------------------------------- Aufgaben (7_pk_aufgaben.sql): Prolog, dann 4 je Monat
  var MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  function monatName(m) { var t = String(m || '').split('-'); return t.length === 2 ? MONATE[+t[1] - 1] : ''; }
  // Wohin ein Schritt fuehrt (relativ zur Seiten-Wurzel)
  var WOHIN = { 'p-liste': 'wunschliste/', 'p-hub': 'gaming/', 'p-geburtstag': ['about'], 'p-freund': ['people'], 'p-tutorial': 'wunschliste/',
    'p-gaming-konto': 'gaming/', 'p-kalender': 'gruppen/', 'p-games': 'games/', 'p-haushalt': 'haushalt/', 'p-kosmetik': ['tab', 'shop'], 'p-feedback': null,
    'm-geschenk': 'wunschliste/', 'm-wuensche': 'wunschliste/', 'm-termin': 'gruppen/', 'm-abholen': ['tab', 'heute'], 'm-vorschlag': 'wunschliste/',
    'm-gekauft': 'wunschliste/', 'm-haushalt': 'haushalt/', 'm-spielrunde': 'games/', 'm-karten': 'games/', 'm-freund': ['people'], 'm-kapsel': ['tab', 'kapsel'],
    'm-anlass': 'wunschliste/' };
  function wurzel() { var s = document.querySelector('script[src*="shared/konto.js"]'); return s ? s.getAttribute('src').replace(/shared\/konto\.js.*$/, '') : '/'; }
  function qRow(a, monat) {
    var fertig = a.ist >= a.ziel, w = WOHIN[a.id];
    var hin = a.abgeholt || fertig || w === undefined || w === null ? '' : Array.isArray(w)
      ? ' <button type="button" data-geh="' + esc(w.join(':')) + '" style="font-size:.8rem">Hin ›</button>'
      : ' <a href="' + esc(wurzel() + w) + '" style="font-size:.8rem">Hin ›</a>';
    var act = a.abgeholt ? '<small>✓ abgeholt</small>' : fertig ? '<button type="button" class="skk-btn skk-primary" data-hol="' + esc(a.id) + '">Abholen</button>'
      : monat && S.aq.monat.tausch_frei ? '<button type="button" class="skk-btn" data-tausch="' + a.platz + '" title="Einmal im Monat: gegen eine andere Aufgabe tauschen">Tauschen</button>' : '';
    return '<div class="sks-q' + (fertig ? ' fertig' : '') + (a.abgeholt ? ' ab' : '') + '"><span aria-hidden="true">' + esc(a.icon) + '</span>' +
      '<div><b>' + esc(a.titel) + '</b>' + (a.getauscht ? ' <small style="display:inline">· getauscht</small>' : '') + '<small>' + esc(a.text) + hin + '</small>' +
      (a.ziel > 1 ? '<div class="sks-bar" aria-hidden="true"><i style="width:' + Math.min(100, a.ist / a.ziel * 100) + '%"></i></div><small>' + a.ist + ' / ' + a.ziel + '</small>' : '') + '</div>' +
      '<div class="sks-rw">+' + a.skons + ' ✦' + act + '</div></div>';
  }
  function paneAufgaben(p) {
    var q = S.aq;
    if (!q) { p.innerHTML = '<p class="sks-msg bad">Aufgaben sind gerade nicht erreichbar.</p>'; return; }
    var pr = q.prolog, mo = q.monat, pf = pr.schritte.filter(function (s) { return s.pflicht; }), opt = pr.schritte.filter(function (s) { return !s.pflicht; });
    var pfn = pf.filter(function (s) { return s.abgeholt; }).length;
    var prolog = '<div style="display:grid;gap:8px"><p class="skk-label">' + (pr.fertig ? '🧭 Prolog geschafft' : 'Prolog: Willkommen bei Skeison') + '</p>' +
      (pr.fertig ? '' : '<p class="sks-note">Hol die ' + pf.length + ' Pflichtschritte ab, dann schalten sich die Monatsaufgaben frei. Belohnung: Abzeichen „Entdecker“ 🧭 und eine Gratis-Kapsel.</p>' +
        '<div class="sks-bar"><i style="width:' + (pfn / pf.length * 100) + '%"></i></div><small class="sks-note">' + pfn + ' von ' + pf.length + ' Pflichtschritten</small>' +
        '<div class="sks-qlist">' + pf.map(function (a) { return qRow(a); }).join('') + '</div>') +
      (opt.some(function (a) { return !a.abgeholt; }) || !pr.fertig ? '<details' + (pr.fertig ? '' : ' open') + '><summary class="skk-label" style="cursor:pointer">Freiwillig: ' +
        opt.filter(function (a) { return a.abgeholt; }).length + ' von ' + opt.length + ' (jederzeit nachholbar)</summary><div class="sks-qlist" style="margin-top:8px">' +
        opt.map(function (a) { return qRow(a); }).join('') + '</div></details>' : '') + '</div>';
    var monat;
    if (mo.frei) {
      var n = mo.aufgaben.filter(function (a) { return a.abgeholt; }).length;
      monat = '<div style="display:grid;gap:8px"><p class="skk-label">Aufgaben im ' + monatName(mo.monat) + '</p>' +
        '<p class="sks-note">Noch ' + mo.tage_rest + ' ' + (mo.tage_rest === 1 ? 'Tag' : 'Tage') + '. Alle 4 geschafft: <b>Selten-Kapsel gratis</b>.' +
          (mo.tausch_frei ? ' Eine Aufgabe darfst du diesen Monat tauschen.' : '') + '</p>' +
        '<div class="sks-bar"><i style="width:' + (n / 4 * 100) + '%"></i></div><small class="sks-note">' + n + ' von 4' + (mo.komplett ? ' · 💜 Selten-Kapsel bekommen' : '') + '</small>' +
        '<div class="sks-qlist">' + mo.aufgaben.map(function (a) { return qRow(a, true); }).join('') + '</div></div>';
    } else {
      monat = '<div class="sks-box"><b>📜 Monatsaufgaben</b><p class="sks-note" style="margin:4px 0 0">' + (mo.monat < mo.start
        ? 'Ab 1. ' + monatName(mo.start) + ' gibt es jeden Monat 4 Aufgaben mit Skons und einer Gratis-Kapsel als Abschluss.' + (pr.fertig ? ' Du bist bereit!' : ' Bis dahin: Prolog abschließen.')
        : 'Schließ zuerst den Prolog ab, dann geht es los.') + '</p></div>';
    }
    p.innerHTML = '<p class="sks-msg" data-m aria-live="polite"></p>' + (pr.fertig ? monat + prolog : prolog + monat) +
      '<details class="sks-note"><summary>So funktioniert es</summary><p>Der Server prüft selbst, was du auf Skeison gemacht hast (Wünsche, Freunde, Termine, Abholen …). ' +
        'Nur Seitenbesuche meldet dein Browser. Jede Aufgabe gibt es einmal pro Zeitraum. Was du vor dem Start schon gemacht hast, zählt im Prolog mit.</p></details>';
    p.onclick = function (e) {
      var m = $('[data-m]', p), h = e.target.closest('[data-hol]'), t = e.target.closest('[data-tausch]'), g = e.target.closest('[data-geh]');
      if (g) { var w = g.dataset.geh.split(':'); if (w[0] === 'tab') { tab = w[1]; drawHub(); } else { hub.close(); if (w[0] === 'people' && K.people) K.people(); else if (K.sub) K.sub(w[0]); else K.open(); } return; }
      if (h) {
        h.disabled = true;
        rpc('pk_aufgabe_abholen', { p_aufgabe: h.dataset.hol }).then(function (r) {
          S.st.stand = r.stand;
          return Promise.all([load(true), ladeAufgaben()]).then(function () {
            drawHub();
            K.toast('+' + r.skons + ' ✦' + (r.bonus && r.bonus.art === 'prolog' ? ' · Prolog geschafft! 🧭 + Gratis-Kapsel' : r.bonus && r.bonus.art === 'monat' ? ' · Alle 4! Selten-Kapsel gratis' : ''));
          });
        }, function (err) { h.disabled = false; m.className = 'sks-msg bad'; m.textContent = errText(err); });
        return;
      }
      if (t) {
        if (!t.classList.contains('armed')) { t.classList.add('armed'); t.textContent = 'Sicher? Nur 1× im Monat'; return; }
        t.disabled = true;
        rpc('pk_aufgabe_tauschen', { p_platz: +t.dataset.tausch }).then(function () {
          return ladeAufgaben().then(function () { drawHub(); K.toast('Getauscht'); });
        }, function (err) { t.disabled = false; m.className = 'sks-msg bad'; m.textContent = errText(err); });
      }
    };
  }

  // Seitenbesuche fuer den Prolog melden (einmal je Konto und Ort, gemerkt im Browser)
  function besuch(ort) {
    if (!me() || S.aqOff) return;
    var k = 'sks-besucht-' + me() + '-' + ort;
    if (stored(k)) return;
    rpc('pk_besuch', { p_ort: ort }).then(function () { store(k, '1'); ladeAufgaben(); }, function () {});
  }

  // Einmalige Boni (z. B. Weihnachtsstart): eigenes Popup vor dem taeglichen
  var gift = null;
  function zeigeBonus(b) {
    if (!gift) gift = makeDlg('sks-ask');
    var body = show(gift, '🎁 Geschenk', b.name);
    body.innerHTML = '<div class="sks-gift"><div class="sks-gift-em" aria-hidden="true">🎄</div><p class="skk-lead" style="margin:0">' + esc(b.text) + '</p>' +
      '<div class="sks-facts" style="width:100%"><div><small>Skons</small><b>+' + fmt(b.skons) + ' ✦</b></div>' +
      (b.kapsel ? '<div><small>Gratis</small><b>' + b.kapsel_anzahl + '× ' + esc(b.kapsel_name || 'Kapsel') + '</b></div>' : '') + '</div>' +
      '<p class="sks-msg" data-m aria-live="polite"></p>' +
      '<button type="button" class="skk-btn skk-primary" data-bonus autofocus>Abholen</button>' +
      '<p class="sks-note" style="margin:0">Einmal pro Konto, bis ' + new Date(String(b.bis).slice(0, 10) + 'T12:00:00').toLocaleDateString('de-DE') + '.</p></div>';
    var btn = $('[data-bonus]', body);
    btn.addEventListener('click', function () {
      btn.disabled = true;
      rpc('pk_bonus_abholen', { p_bonus: b.id }).then(function (r) {
        S.bonus = null; S.st.stand = r.stand; paint();
        $('[data-m]', body).className = 'sks-msg ok';
        $('[data-m]', body).textContent = '✓ +' + fmt(r.skons) + ' ✦' + (r.kapsel ? ' und ' + r.kapsel_anzahl + ' Gratis-Kapsel' : '') + ' gutgeschrieben';
        btn.textContent = 'Zur Kapsel'; btn.disabled = false;
        btn.onclick = function () { gift.close(); if (r.kapsel) kapselWahl = r.kapsel; open('kapsel'); };
        load(true);
      }, function (err) { btn.disabled = false; var m = $('[data-m]', body); m.className = 'sks-msg bad'; m.textContent = errText(err); });
    }, { once: true });
  }
  function boni() {
    return rpc('pk_boni_offen').then(function (l) { return l && l.length ? l[0] : null; }, function () { return null; });
  }

  // ---------------------------------------------------------------- Kosmetik an Namen und Profilbildern
  var cache = {}, cacheAt = {}, decoT = 0;
  function eqOf(uid) { return uid === me() ? (S.st && S.st.equipped) || null : cache[uid] || null; }
  function apply(el, eq, isName) {
    var prev = (el.getAttribute('data-sks-done') || '').split(' ').filter(Boolean);
    prev.forEach(function (c) { el.classList.remove(c); });
    var add = [];
    if (eq) {
      if (isName) NAME_SLOTS.forEach(function (s) { if (eq[s] && eq[s].klasse) add.push('sks-' + eq[s].klasse); });
      else if (eq.rahmen && eq.rahmen.klasse) add.push('sks-' + eq.rahmen.klasse);
    }
    if (isName && add.length) add.unshift('sks-n');
    add.forEach(function (c) { if (/^sks-[a-z0-9-]+$/.test(c)) el.classList.add(c); });
    el.setAttribute('data-sks-done', add.join(' '));
    if (isName) {
      var st = el.querySelector(':scope > .sks-sticker'), w = eq && eq.sticker && eq.sticker.wert;
      if (w) { if (!st) { st = document.createElement('i'); st.className = 'sks-sticker'; st.setAttribute('aria-hidden', 'true'); el.appendChild(st); } st.textContent = w; }
      else if (st) st.remove();
    }
  }
  // Profilkarte (data-sks-card) und Aufgaben-Zeile (data-sks-quest) wie Name/Profilbild
  var SEL = '[data-sks-name],[data-sks-av],[data-sks-card],[data-sks-quest]';
  var qcache = {}, qcacheAt = {};
  function applyCard(el, eq) {
    var prev = el.getAttribute('data-sks-done') || '', k = eq && eq.profil && eq.profil.klasse ? 'sks-' + eq.profil.klasse : '';
    if (prev && prev !== k) el.classList.remove(prev);
    if (k && /^sks-[a-z0-9-]+$/.test(k)) el.classList.add(k);
    el.setAttribute('data-sks-done', k);
  }
  function questText(q) {
    if (!q) return '';
    return (q.monat_erledigt != null && q.prolog_fertig && q.monat >= '2027-01' ? '📜 ' + monatName(q.monat) + ': ' + q.monat_erledigt + '/4 Aufgaben' : '') +
      (q.prolog_fertig ? (q.monat >= '2027-01' ? ' · ' : '') + '🧭 Entdecker' : '📜 Prolog läuft');
  }
  function ownQuest() {
    var q = S.aq; if (!q) return null;
    return { prolog_fertig: q.prolog.fertig, monat: q.monat.monat, monat_erledigt: q.monat.frei ? q.monat.aufgaben.filter(function (a) { return a.abgeholt; }).length : null };
  }
  function deco() {
    clearTimeout(decoT);
    decoT = setTimeout(function () {
      if (!me() || S.off) return;
      var els = $$(SEL);
      if (!els.length) return;
      var need = {}, qneed = {};
      els.forEach(function (el) {
        var u = el.getAttribute('data-sks-name') || el.getAttribute('data-sks-av') || el.getAttribute('data-sks-card');
        if (u && u !== me() && (!cacheAt[u] || Date.now() - cacheAt[u] > 300000)) need[u] = 1;
        var qu = el.getAttribute('data-sks-quest');
        if (qu && qu !== me() && (!qcacheAt[qu] || Date.now() - qcacheAt[qu] > 300000)) qneed[qu] = 1;
      });
      var uuid = function (u) { return /^[0-9a-f-]{36}$/.test(u); };
      var ids = Object.keys(need).filter(uuid).slice(0, 200), qids = S.aqOff ? [] : Object.keys(qneed).filter(uuid).slice(0, 200);
      var pr = ids.length ? api().then(function (A) { return A.rpc('pk_kosmetik', { p_ids: ids }); }).then(function (rows) {
        ids.forEach(function (u) { cache[u] = {}; cacheAt[u] = Date.now(); });
        (rows || []).forEach(function (r) { cache[r.user_id][r.slot] = { id: r.item_id, klasse: r.klasse, wert: r.wert }; });
      }, function () { ids.forEach(function (u) { cacheAt[u] = Date.now(); }); }) : Promise.resolve();
      var qp = qids.length ? rpc('pk_aufgaben_profil', { p_ids: qids }).then(function (rows) {
        qids.forEach(function (u) { qcache[u] = null; qcacheAt[u] = Date.now(); });
        (rows || []).forEach(function (r) { qcache[r.user_id] = r; });
      }, function () { qids.forEach(function (u) { qcacheAt[u] = Date.now(); }); }) : Promise.resolve();
      Promise.all([pr, qp]).then(function () {
        obs && obs.disconnect();
        $$('[data-sks-name]').forEach(function (el) { apply(el, eqOf(el.getAttribute('data-sks-name')), true); });
        $$('[data-sks-av]').forEach(function (el) { apply(el, eqOf(el.getAttribute('data-sks-av')), false); });
        $$('[data-sks-card]').forEach(function (el) { applyCard(el, eqOf(el.getAttribute('data-sks-card'))); });
        $$('[data-sks-quest]').forEach(function (el) { var u = el.getAttribute('data-sks-quest'); el.textContent = questText(u === me() ? ownQuest() : qcache[u]); });
        obs && obs.observe(document.body, { childList: true, subtree: true });
      });
    }, 120);
  }
  var obs = window.MutationObserver ? new MutationObserver(function (list) {
    for (var i = 0; i < list.length; i++) for (var j = 0; j < list[i].addedNodes.length; j++) {
      var n = list[i].addedNodes[j];
      if (n.nodeType === 1 && (n.matches(SEL) || n.querySelector(SEL))) { deco(); return; }
    }
  }) : null;

  // ---------------------------------------------------------------- Rueckfrage (zweites Fenster ueber dem aktuellen)
  var ask = null;
  function frage(o) {
    if (!ask) ask = makeDlg('sks-ask');
    return new Promise(function (ok) {
      var done = false, fin = function (v) { if (done) return; done = true; ok(v); };
      var b = show(ask, '✦ ' + fmt(S.st ? S.st.stand : 0) + ' Skons', o.title);
      var reicht = !S.st || S.st.stand >= o.kosten;
      b.innerHTML = '<p class="skk-lead">' + o.text + '</p>' +
        (reicht ? '' : '<p class="sks-msg bad">Dafür reichen deine Skons noch nicht (' + fmt(S.st.stand) + ' von ' + fmt(o.kosten) + ' ✦). Hol dir täglich Skons ab.</p>') +
        '<p class="sks-msg" data-m aria-live="polite"></p><div class="skk-foot"><button type="button" class="skk-btn" data-sks-close>Abbrechen</button>' +
        (reicht ? '<button type="button" class="skk-btn skk-primary" data-yes autofocus>' + esc(o.yes) + '</button>' : '<button type="button" class="skk-btn skk-primary" data-more>Skons ansehen</button>') + '</div>';
      ask._onClose = function () { fin(false); };
      var y = $('[data-yes]', b);
      if (y) { try { y.focus(); } catch (e) {} y.addEventListener('click', function () {
        y.disabled = true;
        o.run().then(function (r) { ask._onClose = null; ask.close(); fin(r === undefined ? true : r); },
          function (err) { y.disabled = false; var m = $('[data-m]', b); m.className = 'sks-msg bad'; m.textContent = errText(err); });
      }); }
      var mo = $('[data-more]', b); if (mo) mo.addEventListener('click', function () { ask.close(); open('heute'); });
    });
  }
  // Vor dem Hochladen: true = weiter hochladen, false = abgebrochen
  function uploadFreigabe(bucket, anzahl) {
    anzahl = Math.max(1, Math.min(10, anzahl || 1));
    return load(true).then(function (st) {
      if (!st) return true;                  // Skons noch nicht eingespielt: wie bisher
      var k = anzahl * 25;
      return frage({ title: anzahl > 1 ? anzahl + ' Bilder hochladen' : 'Bild hochladen', kosten: k,
        text: 'Bilder brauchen Speicherplatz. Hochladen kostet <b>25 ✦ je Bild</b>' + (anzahl > 1 ? ', hier also <b>' + k + ' ✦</b>' : '') +
          '. Schon bezahlte, noch nicht benutzte Bilder werden zuerst verrechnet.',
        yes: 'Für ' + k + ' ✦ hochladen',
        run: function () { return rpc('pk_upload_freigeben', { p_bucket: bucket, p_anzahl: anzahl }).then(function (r) { S.st.stand = r.stand; paint(); return true; }); } });
    }, function () { return true; });
  }
  // Vor dem Umbenennen: erste Aenderung gratis, danach 100
  function nameFreigabe() {
    return load(true).then(function (st) {
      if (!st || st.name_offen) return true;
      var k = st.name_frei ? 0 : 100;
      return frage({ title: 'Namen ändern', kosten: k,
        text: k ? 'Eine Namensänderung kostet <b>100 ✦</b>.' : 'Deine <b>erste Namensänderung ist gratis</b>. Jede weitere kostet 100 ✦.',
        yes: k ? 'Für 100 ✦ ändern' : 'Gratis ändern',
        run: function () { return rpc('pk_name_freigeben').then(function (r) { S.st.stand = r.stand; S.st.name_frei = false; paint(); return true; }); } });
    }, function () { return true; });
  }
  // Gekaufte/gezogene Emojis fuer die Auswahl im Profil
  function emojis() {
    if (!S.st || !S.items) return [];
    var out = [];
    S.items.forEach(function (i) { if ((i.art === 'emoji' || i.art === 'emoji_paket') && owned(i.id)) String(i.wert || '').split(/\s+/).forEach(function (e) { if (e && out.indexOf(e) < 0) out.push(e); }); });
    return out;
  }

  // ---------------------------------------------------------------- Start: Zaehler zeigen, Daily-Popup einmal am Tag
  function start() {
    return load(true).then(function (st) {
      if (!st) return;
      var ansicht = /\/ansicht\//.test(location.pathname);
      ladeAufgaben().then(function () {
        if (ansicht) return;
        if (HIER && HIER !== 'wunschliste') besuch(HIER);
        if (HIER === 'wunschliste' && window.WLTutorial && WLTutorial.seen && WLTutorial.seen(me())) besuch('tutorial');
        if (stored('sks-besuch-tutorial')) { store('sks-besuch-tutorial', null); besuch('tutorial'); }
      });
      if (ansicht) return;
      if (K.app) return appAbholen();
      return boni().then(function (b) {
        if (b && !$('dialog[open]')) { setTimeout(function () { if (!$('dialog[open]')) zeigeBonus(b); }, 600); return; }
        if (st.abgeholt) return;
        if (stored(DAILY_KEY + me()) === st.heute) return;         // heute schon gezeigt
        if ($('dialog[open]')) return;
        store(DAILY_KEY + me(), st.heute);
        setTimeout(function () { if (!$('dialog[open]')) open('heute'); }, 600);
      });
    });
  }
  // Handy-App: Tages-Skons ohne Fenster gutschreiben. Doppelt abholen verhindert der Server ('schon').
  // Klappt es nicht (z. B. offline), bleibt der Punkt am Zaehler, und die naechste Rueckkehr versucht es erneut.
  var geprueft = '', holt = null;
  function berlinTag() { return me() + ' ' + new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }); }
  function appAbholen() {
    if (holt) return holt;
    var tag = berlinTag(), uid = me();
    boni().then(function (b) { if (me() === uid && S.st) { S.bonus = b; paint(); } });
    holt = (S.st.abgeholt ? Promise.resolve(null) : rpc('pk_abholen')).then(function (r) {
      if (me() !== uid) return;
      geprueft = tag; S.offen = false; paint();
      if (!r || r.status !== 'neu') return r && load(true);
      K.toast('+' + fmt(r.summe) + ' ✦ · 🔥 ' + fmt(r.serie) + ' ' + (r.serie === 1 ? 'Tag' : 'Tage') +
        (r.teile.some(function (t) { return t.kapsel; }) ? ' · 🎁 Gratis-Kapsel' : ''), 3200);
      return refreshAfter(r);
    }).catch(function () { if (me() === uid && S.st) { S.offen = true; paint(); } }).then(function () { holt = null; });
    return holt;
  }
  function zurueck() {
    if (!K.app || document.hidden || !me() || S.off || holt || geprueft === berlinTag() || /\/ansicht\//.test(location.pathname)) return;
    var uid = me();
    load(true).then(function (st) { if (st && me() === uid) appAbholen(); });
  }
  document.addEventListener('visibilitychange', zurueck);
  window.addEventListener('online', zurueck);

  document.addEventListener('sk:konto', function (e) {
    if (!e.detail) { S.st = null; S.aq = null; S.bonus = null; S.offen = false; geprueft = ''; cache = {}; cacheAt = {}; qcache = {}; qcacheAt = {}; setDesign(null); paint(); return; }
    paint(); deco();
  });
  if (obs) obs.observe(document.body, { childList: true, subtree: true });

  window.SkSkons = { start: start, open: open, load: load, paint: paint, deco: deco, uploadFreigabe: uploadFreigabe, nameFreigabe: nameFreigabe, emojis: emojis,
    wartet: function () { return !wartet() ? '' : S.bonus ? '🎁 Ein Geschenk wartet auf dich' : 'Heute noch abholen'; },
    besuch: besuch, aufgaben: ladeAufgaben, status: function () { return S.st; } };
})();
