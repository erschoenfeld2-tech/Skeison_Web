// Skeison Games: Offline-Start. Netz zuerst, bei fehlendem Netz die zuletzt geladene Fassung aus dem Zwischenspeicher.
// Gespeichert werden nur eigene Dateien der Seite (gleicher Ursprung), keine Datenbank-Anfragen und nicht die Texterkennung
// (vendor/, mehrere MB; ohne Netz gibt es ohnehin keinen Kartenabgleich). Neue Fassungen kommen beim naechsten Laden mit Netz.
var CACHE = 'sk-games-7';
var SHELL = ['./', 'index.html', 'games.css', 'karten.css', 'games.js', 'sammlung.js', 'scan.js', 'kalhub.js', 'icon.svg', 'manifest.webmanifest',
  '../assets/mode.js', '../assets/skeison-logo.png', '../shared/marke.js', '../wunschliste/api.js', '../wunschliste/qrcode.js', '../shared/meine-leute.js', '../shared/kalender.js', '../shared/kalender.css', '../shared/kalender-woche.css',
  '../wunschliste/themes.css', '../shared/konto.js', '../shared/konto.css', '../shared/feedback.js', '../shared/zurueck.js'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).catch(function () {}).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('sk-games-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (/^\/(rest|auth|storage|functions|realtime)\//.test(u.pathname) || /\/vendor\//.test(u.pathname) || /\.apk$/.test(u.pathname)) return;
  e.respondWith(fetch(r).then(function (res) {
    if (res.ok && res.type === 'basic') { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(r, copy); }); }
    return res;
  }, function () {
    // ohne Netz: gleiche Adresse, sonst bei Seitenaufrufen (?join=...) die Startseite
    return caches.match(r, { ignoreSearch: r.mode === 'navigate' }).then(function (hit) {
      // live haengt an CSS/JS die Versionsnummer (?v=...), im Zwischenspeicher liegt die Fassung ohne
      return hit || (r.mode === 'navigate' ? null : caches.match(r, { ignoreSearch: true }));
    }).then(function (hit) { return hit || (r.mode === 'navigate' ? caches.match('index.html') : Response.error()); });
  }));
});
