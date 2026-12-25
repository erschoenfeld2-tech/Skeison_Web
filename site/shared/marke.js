// Marke (Geissen-Symbol) in der Kopfzeile: fuehrt auf jeder Seite zur Hauptseite (steht so als href im HTML).
// Ausnahme: in den Handy-Apps und bei vom Startbildschirm geoeffneten Web-Apps zur Startseite der App.
// Seiten mit App tragen an der Marke data-app-start="./"; mit data-app-reiter="heute" wird nur der Reiter gewechselt,
// ohne neu zu laden (Haushalt, Games).
(function () {
  'use strict';
  var APP = /Skeison(Wunschliste|Haushalt|Games)App\//.test(navigator.userAgent || '') || !!window.WL_FORCE_APP ||
    !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  if (!APP) return;
  Array.prototype.forEach.call(document.querySelectorAll('a[data-app-start]'), function (a) {
    a.setAttribute('href', a.getAttribute('data-app-start'));
    a.title = 'Zum Start der App';
    if (a.hasAttribute('aria-label')) a.setAttribute('aria-label', 'Zum Start der App');
    var r = a.getAttribute('data-app-reiter');
    if (r) a.addEventListener('click', function (e) {
      var tabs = document.getElementById('tabs'), b = tabs && !tabs.hidden && tabs.querySelector('[data-v="' + r + '"]');
      if (!b || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); b.click(); window.scrollTo(0, 0);
    });
  });
})();
