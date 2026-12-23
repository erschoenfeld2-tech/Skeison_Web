/* Zurueck-Taste fuer Fenster und Reiter, gemeinsam fuer alle Seiten.
   Fenster: Jeder <dialog>, der aufgeht, bekommt von selbst einen Verlaufseintrag; "Zurueck" (Handy, App, Browser) wirkt dann
   wie Escape und schliesst nur das oberste Fenster statt die Seite zu verlassen. Es muss nichts angemeldet werden.
   Fenster mit eigener Verlaufs-Logik (Wunschliste, Haushalt, Games, Hub) tragen data-verlauf="selbst".
   Reiter: SkZurueck.reiter(name, zeigen) liefert merken(wert); "Zurueck" fuehrt zum vorigen Reiter.
   Eingaben: SkZurueck.schutz(dialog) laesst Fenster mit geaenderten Eingaben beim ersten Escape/Zurueck offen. */
(function () {
  'use strict';
  if (window.SkZurueck) return;
  var offen = [], tiefe = 0, eigene = 0, timer = 0, weg = 0;
  function st() { return history.state || {}; }
  function mit(neu) { return Object.assign({}, history.state, neu); }
  // Nach Neuladen sind keine Fenster offen
  if (st().skz) try { history.replaceState(mit({ skz: 0 }), ''); } catch (e) {}

  // Verlauf an die offenen Fenster angleichen. Kurz verzoegert: Ein Fenster, das direkt durch ein anderes ersetzt
  // wird, behaelt so seinen Eintrag, und ein eigenes history.back() der Seite ist vorher durch.
  function planen() { clearTimeout(timer); timer = setTimeout(angleichen, 60); }
  function angleichen() {
    offen = offen.filter(function (d) { return d.open && d.isConnected; });
    try {
      while (tiefe < offen.length) { tiefe++; history.pushState(mit({ skz: tiefe }), ''); }
      if (tiefe > offen.length) {
        // Nur zuruecknehmen, wenn unser Eintrag oben liegt und niemand gerade die Seite wechselt
        var n = tiefe - offen.length, oben = st().skz === tiefe && Date.now() > weg;
        tiefe = offen.length;
        if (oben) { eigene++; history.go(-n); }
      }
    } catch (e) {}
  }
  new MutationObserver(function (rs) {
    rs.forEach(function (r) {
      var d = r.target;
      if (d.nodeName !== 'DIALOG' || d.dataset.verlauf === 'selbst') return;
      var i = offen.indexOf(d);
      if (d.open && i < 0) offen.push(d); else if (!d.open && i >= 0) offen.splice(i, 1);
      planen();
    });
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['open'], subtree: true });

  // capture: vor den popstate-Handlern der Seiten; was uns gehoert, sehen sie nicht
  window.addEventListener('popstate', function (e) {
    if (eigene) { eigene--; e.stopImmediatePropagation(); return; }
    if (!e.isTrusted) return;                    // von der App ausgeloest: nur Daten auffrischen
    var soll = (e.state || {}).skz || 0;
    if (soll > offen.length) { e.stopImmediatePropagation(); tiefe = offen.length; history.back(); return; }   // uebrig gebliebener Eintrag
    if (tiefe <= soll) return;
    e.stopImmediatePropagation();
    tiefe = soll;
    offen.slice(soll).reverse().forEach(function (d) {
      if (d.dispatchEvent(new Event('cancel', { cancelable: true })) && d.open) d.close();
    });
    planen();                                    // wollte ein Fenster offen bleiben, bekommt es seinen Eintrag wieder
  }, true);
  // Beim Seitenwechsel den Verlauf in Ruhe lassen, sonst bricht history.go() das Laden ab
  function geht() { weg = Date.now() + 3000; }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (a && !a.target && !/^#/.test(a.getAttribute('href')) && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.button) geht();
  }, true);
  window.addEventListener('beforeunload', geht);
  window.addEventListener('pageshow', function () { weg = 0; });

  // ---- Eingaben schuetzen
  function wackeln(d) {
    if (d.animate && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      d.animate([{ translate: '0' }, { translate: '-7px' }, { translate: '6px' }, { translate: '-3px' }, { translate: '0' }], { duration: 320 });
    }
  }
  function felder(d) { return !!d.querySelector('input:not([type=radio]):not([type=checkbox]):not([type=hidden]):not([type=search]), textarea'); }
  // Hinweis als Popover: liegt damit auch ueber einem offenen Fenster (normale Toasts laegen darunter)
  var hinweisEl = null, hinweisT = 0;
  function hinweis(d, t) {
    if (!hinweisEl) {
      hinweisEl = document.createElement('div'); hinweisEl.setAttribute('role', 'status');
      hinweisEl.style.cssText = 'position:fixed;inset:auto auto 24px 50%;translate:-50% 0;margin:0;max-width:calc(100vw - 32px);padding:11px 16px;border:1px solid #ffcb05;border-radius:8px;background:#1e1e1c;color:#ecebe6;font:600 .9rem/1.35 inherit;font-family:inherit;z-index:9999';
    }
    var pop = 'popover' in hinweisEl;
    if (pop) hinweisEl.setAttribute('popover', 'manual');
    (pop ? document.body : d).appendChild(hinweisEl);
    hinweisEl.textContent = t;
    if (pop) try { hinweisEl.showPopover(); } catch (e) {}
    clearTimeout(hinweisT); hinweisT = setTimeout(function () { hinweisEl.remove(); }, 3500);
  }
  // Liefert { fragen() }: true = darf zu, false = bleibt (einmal) offen
  function schutz(d) {
    var geaendert = false, bis = 0;
    d.addEventListener('input', function (e) { if (e.target.type !== 'search') geaendert = true; });
    d.addEventListener('close', function () { if (!d.open) { geaendert = false; bis = 0; if (hinweisEl) hinweisEl.remove(); } });
    function fragen() {
      if (!geaendert || !felder(d) || Date.now() < bis) return true;
      bis = Date.now() + 4000; wackeln(d);
      hinweis(d, 'Noch einmal zurück verwirft deine Eingaben');
      return false;
    }
    d.addEventListener('cancel', function (e) { if (e.target === d && !e.defaultPrevented && !fragen()) e.preventDefault(); });
    return { fragen: fragen, neu: function () { geaendert = false; bis = 0; } };
  }

  // ---- Reiter
  function reiter(name, zeigen) {
    var key = 'skr_' + name, start = null, jetzt = null;
    window.addEventListener('popstate', function (e) {
      if (!e.isTrusted) return;
      var v = (e.state || {})[key] || start;
      if (!v || v === jetzt) return;             // nur ein Fenster-Eintrag; der Reiter bleibt
      jetzt = v; zeigen(v);
    });
    // von: Reiter vor dem Wechsel, nach: neuer Reiter
    return function merken(von, nach) {
      if (von === nach) return;
      if (start === null) start = von;
      jetzt = nach;
      var s = {}; s[key] = nach;
      try { history.pushState(mit(s), ''); } catch (e) {}
    };
  }
  window.SkZurueck = { schutz: schutz, wackeln: wackeln, felder: felder, reiter: reiter };
})();
