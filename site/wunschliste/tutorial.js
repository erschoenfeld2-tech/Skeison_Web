// Einsteiger-Tutorial der Wunschliste: kurze Folge von Fenstern (kein Vollbild) mit Weiter/Zurueck, Schritt-Punkten
// und "Ueberspringen". Wo es passt, wird das zugehoerige Element der Seite gelb umrahmt (Spotlight).
// Erscheint einmal nach dem ersten Anmelden (app.js entscheidet wann); "gesehen" steht pro Konto im localStorage.
//   WLTutorial.start({ uid, name, narrow, onClose })   Tutorial zeigen (auch erneut, z. B. aus dem Profil)
//   WLTutorial.seen(uid) / WLTutorial.markSeen(uid)    Merker lesen/setzen
//   WLTutorial.open                                     true, solange es offen ist
(function () {
  'use strict';
  var KEY = 'wl-tutorial-seen:';
  var root = null, cur = 0, steps = [], opts = {}, lastFocus = null, raf = 0, target = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function seen(uid) { try { return !!localStorage.getItem(KEY + uid); } catch (e) { return false; } }
  function markSeen(uid) { try { localStorage.setItem(KEY + uid, new Date().toISOString()); } catch (e) {} }
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Schritte. target: Liste von Selektoren, das erste sichtbare Element wird hervorgehoben (Handy: Menueleiste unten,
  // Computer: Navigation oben). Ohne target steht das Fenster in der Mitte.
  function makeSteps(o) {
    var n = o.narrow;
    return [
      { ico: '👋', title: 'Willkommen' + (o.name ? ', ' + esc(o.name) : '') + '!',
        text: 'Hier sammelst du deine Wünsche und siehst, was sich deine Freunde wünschen. In sieben kurzen Schritten zeigen wir dir das Wichtigste.' },
      { ico: '📝', title: 'Deine erste Liste', target: ['#tabPlus', '#meine [data-act="new-list"]'],
        text: 'Wünsche stehen immer in einer Liste, z. B. „Geburtstag“ oder „Weihnachten“. ' + (n ? 'Tippe unten auf <b>+</b>' : 'Klick auf <b>+ Neue Liste</b>') +
          ', gib einen Titel ein und wähle, wer sie sehen darf: <b>nur du</b>, <b>alle Freunde</b> oder <b>ausgewählte</b> Gruppen und Personen.' },
      { ico: '🎁', title: 'Wünsche hinzufügen',
        text: 'In deiner Liste fügst du Wünsche hinzu. Am einfachsten mit dem Link zum Produkt: Titel, Bild und Preis werden meist automatisch gelesen. Schreib kurz dazu, wofür du es brauchst.',
        extra: '<ul class="tut-prio"><li><i>●</i> Wäre nett</li><li><i>●●</i> Wünsche ich mir</li><li><i>●●●</i> Herzenswunsch</li></ul>' },
      { ico: '🏷️', title: 'Kategorien',
        text: 'Jeder Wunsch kann eine Kategorie bekommen. Oft wird sie schon passend vorgeschlagen. In der Liste kannst du danach filtern und sortieren.',
        extra: '<div class="tut-chips"><span>Technik</span><span>Bücher</span><span>Mode</span><span>Spiele</span><span>Erlebnis</span><span>…</span></div>' },
      { ico: '🤝', title: 'Freunde und Bekannte', target: ['#tabbar [data-tab="freunde"]', '.nav [data-nav="freunde"]'],
        text: 'Unter <b>Freunde</b> findest du deinen Freundescode (Name#CODE) und einen Einladungslink zum Weitergeben.',
        extra: '<ul class="tut-list"><li><span class="tut-b f">Freund</span><span>werdet ihr nur, wenn <b>beide</b> zustimmen.</span></li>' +
          '<li><span class="tut-b k">Bekannt</span><span>z. B. über einen geteilten Link. Sieht nur, was du gezielt freigibst.</span></li>' +
          '<li><span class="tut-b s">👕 Größen</span><span>sehen nur Freunde, außer du gibst sie im Profil für Bekannte frei.</span></li></ul>' },
      { ico: '🎀', title: 'Reservieren statt doppelt schenken', target: ['#tabbar [data-tab="geschenke"]', '.nav [data-nav="geschenke"]'],
        text: 'Listen, die Freunde für dich freigeben, erscheinen auf der Übersicht. Mit <b>Reservieren</b> sagst du „Das schenke ich“, und alle anderen sehen es sofort. Deine Reservierungen findest du unter <b>' + (n ? 'Besorgen' : 'Meine Geschenke') + '</b>.',
        extra: '<p class="tut-note">🙈 Auf deinen eigenen Listen siehst du nie, was reserviert wurde. Die Überraschung bleibt.</p>' },
      { ico: '👤', title: 'Dein Profil', target: ['#tabbar [data-tab="profil"]', '#meLink'],
        text: 'Im Profil wählst du Avatar, Farbe und Design und trägst Geburtstag und Größen ein. Dort kannst du dir dieses Tutorial jederzeit wieder ansehen.' }
    ];
  }

  function visible(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  }
  function findTarget(sel) {
    if (!sel) return null;
    for (var i = 0; i < sel.length; i++) { var el = document.querySelector(sel[i]); if (visible(el)) return el; }
    return null;
  }
  // Liegt das Element in einer festen Leiste (Navigation, Menueleiste unten)? Dann nicht scrollen
  function fixedParent(el) {
    for (var e = el; e && e !== document.body; e = e.parentElement) { var p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') return true; }
    return false;
  }

  function build() {
    root = document.createElement('div');
    root.className = 'tut';
    root.innerHTML = '<div class="tut-shade"></div><div class="tut-hole" aria-hidden="true"></div>' +
      '<section class="tut-card" role="dialog" aria-modal="true" aria-labelledby="tutTitle" aria-describedby="tutText" tabindex="-1">' +
      '<header class="tut-top"><p class="tut-step"></p><button type="button" class="tut-skip" data-tut="skip">Überspringen</button></header>' +
      '<div class="tut-body"><span class="tut-ico" aria-hidden="true"></span><h2 id="tutTitle"></h2><p id="tutText" class="tut-text"></p><div class="tut-extra"></div></div>' +
      '<footer class="tut-foot"><div class="tut-dots" role="group" aria-label="Schritte"></div><span class="tut-sp"></span>' +
      '<button type="button" class="tut-btn ghost" data-tut="back">Zurück</button><button type="button" class="tut-btn" data-tut="next">Weiter</button></footer></section>';
    document.body.appendChild(root);
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tut]'); if (!b) return;
      var a = b.getAttribute('data-tut');
      if (a === 'skip') close();
      else if (a === 'back') show(cur - 1);
      else if (a === 'next') { if (cur >= steps.length - 1) close(); else show(cur + 1); }
      else if (a === 'dot') show(+b.getAttribute('data-i'));
    });
  }

  function onKey(e) {
    if (!root) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    var inCard = e.target.closest && e.target.closest('.tut-card');
    if (e.key === 'ArrowRight' && !(inCard && e.target.matches('.tut-dots button'))) { e.preventDefault(); if (cur < steps.length - 1) show(cur + 1); return; }
    if (e.key === 'ArrowLeft' && !(inCard && e.target.matches('.tut-dots button'))) { e.preventDefault(); if (cur > 0) show(cur - 1); return; }
    // Fokus im Fenster halten
    if (e.key === 'Tab') {
      var f = Array.prototype.slice.call(root.querySelectorAll('.tut-card button:not([hidden])'));
      if (!f.length) return;
      var i = f.indexOf(document.activeElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
    }
  }

  function show(i) {
    if (i < 0 || i >= steps.length) return;
    cur = i;
    var s = steps[i], last = i === steps.length - 1, card = root.querySelector('.tut-card');
    root.querySelector('.tut-step').textContent = 'Schritt ' + (i + 1) + ' von ' + steps.length;
    root.querySelector('.tut-ico').textContent = s.ico;
    root.querySelector('#tutTitle').innerHTML = s.title;
    root.querySelector('#tutText').innerHTML = s.text;
    root.querySelector('.tut-extra').innerHTML = s.extra || '';
    root.querySelector('.tut-dots').innerHTML = steps.map(function (x, k) {
      return '<button type="button" data-tut="dot" data-i="' + k + '" class="' + (k === i ? 'on' : k < i ? 'done' : '') + '" aria-label="Schritt ' + (k + 1) + '"' + (k === i ? ' aria-current="step"' : '') + '></button>';
    }).join('');
    root.querySelector('[data-tut="back"]').hidden = i === 0;
    var next = root.querySelector('[data-tut="next"]');
    next.textContent = last ? 'Los geht’s' : 'Weiter';
    root.querySelector('.tut-skip').hidden = last;
    // Kurzes Einblenden pro Schritt
    card.classList.remove('in'); void card.offsetWidth; card.classList.add('in');

    target = findTarget(s.target);
    root.classList.toggle('has-target', !!target);
    if (target && !fixedParent(target)) {
      var r = target.getBoundingClientRect();
      if (r.top < 70 || r.bottom > window.innerHeight - 220) target.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
    }
    place();
    try { next.focus({ preventScroll: true }); } catch (e) { next.focus(); }
  }

  // Rahmen um das Ziel legen und das Fenster daneben setzen (unter oder ueber dem Ziel, je nachdem wo Platz ist)
  function place() {
    if (!root) return;
    var card = root.querySelector('.tut-card'), hole = root.querySelector('.tut-hole');
    var vw = document.documentElement.clientWidth, vh = window.innerHeight, m = 12, gap = 14;
    card.style.left = card.style.top = card.style.bottom = card.style.maxHeight = '';
    if (!target || !visible(target)) {
      root.classList.remove('has-target');
      return;
    }
    root.classList.add('has-target');
    var r = target.getBoundingClientRect(), pad = 6;
    hole.style.left = (r.left - pad) + 'px'; hole.style.top = (r.top - pad) + 'px';
    hole.style.width = (r.width + 2 * pad) + 'px'; hole.style.height = (r.height + 2 * pad) + 'px';
    var cw = card.offsetWidth, ch = card.offsetHeight;
    var left = Math.min(Math.max(m, r.left + r.width / 2 - cw / 2), vw - cw - m);
    // Platz unter und ueber dem Ziel; das Fenster haengt an der Kante zum Ziel (oben bzw. unten verankert),
    // damit es das Ziel nie ueberdeckt. Reicht der Platz nicht, scrollt das Fenster in sich.
    var below = vh - (r.bottom + pad + gap) - m, above = r.top - pad - gap - m;
    card.style.left = left + 'px';
    if (below >= ch || below >= above) { card.style.top = (r.bottom + pad + gap) + 'px'; card.style.maxHeight = Math.max(160, below) + 'px'; }
    else { card.style.top = 'auto'; card.style.bottom = (vh - r.top + pad + gap) + 'px'; card.style.maxHeight = Math.max(160, above) + 'px'; }
  }
  function schedule() { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; place(); }); }

  function close() {
    if (!root) return;
    markSeen(opts.uid);
    // Aufgabe "Tutorial ansehen": direkt melden, sonst beim naechsten Laden von skons.js
    try { if (window.SkSkons && SkSkons.besuch) SkSkons.besuch('tutorial'); else localStorage.setItem('sks-besuch-tutorial', '1'); } catch (e) {}
    window.removeEventListener('resize', schedule); window.removeEventListener('scroll', schedule, true);
    document.removeEventListener('keydown', onKey, true); window.removeEventListener('popstate', close);
    root.remove(); root = null; target = null;
    document.documentElement.classList.remove('tut-on');
    if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
    if (opts.onClose) opts.onClose();
  }

  function start(o) {
    if (root) return;
    opts = o || {};
    steps = makeSteps(opts);
    lastFocus = document.activeElement;
    build();
    document.documentElement.classList.add('tut-on');
    window.addEventListener('resize', schedule); window.addEventListener('scroll', schedule, true);
    document.addEventListener('keydown', onKey, true);
    // "Zurueck" (Taste, Wischgeste) beendet das Tutorial, statt es ueber einer anderen Seite stehen zu lassen
    window.addEventListener('popstate', close);
    show(0);
  }

  window.WLTutorial = { start: start, seen: seen, markSeen: markSeen, get open() { return !!root; } };
})();
