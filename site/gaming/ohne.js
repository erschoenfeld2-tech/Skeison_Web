// Ausgeblendete Spiele (z. B. Idle-Spiele): reine Filter ohne DOM. Gespeichert im eigenen Gaming-Profil unter
// gp_profiles.layout.ohne: [{ k: 's<appid>' | 'n<name>', n: Name, w: 'a' | 'z' | 'k' | 'zk' }]
//   a = ganz (nirgends zeigen, nicht mitzaehlen), z = nur Spielzeit (keine Zeit, nicht in Zeitlisten), k = nur Kosten
// Es wird nur die Anzeige gefiltert, die gespeicherten Daten bleiben. Genutzt von Gaming-Seite, Ausstellung und Hub.
(function () {
  'use strict';
  var nkey = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9äöüß]+/g, ''); };
  var key = function (appid, name) { return appid ? 's' + appid : 'n' + nkey(name); };
  // Bekannte Idle-/Klicker-Spiele: nur als Vorschlag im Auswahlfenster, nichts wird von selbst ausgeblendet
  var IDLE = /^(bongo ?cat|cookie clicker|banana|cats|egg|rusty'?s retirement|melvor idle|clicker heroes|idle champions.*|adventure capitalist|idle slayer|ngu idle|tap ninja|leaf blower revolution.*|desktop ?mate)$/i;

  // Nachschlagen ueber die appid, sonst ueber den Namen (Launcher-Spiele und Rueckblicke haben oft keine appid)
  function finder(list) {
    var byK = {}, byName = {};
    (Array.isArray(list) ? list : []).forEach(function (e) { if (e && e.k && e.w) { byK[e.k] = e.w; if (e.n) byName[nkey(e.n)] = e.w; } });
    var f = function (appid, name) { return (appid && byK['s' + appid]) || (name && byName[nkey(name)]) || ''; };
    f.leer = !Object.keys(byK).length;
    return f;
  }
  var ganz = function (w) { return w.indexOf('a') >= 0; };
  var ohneZeit = function (w) { return ganz(w) || w.indexOf('z') >= 0; };
  var ohneKosten = function (w) { return ganz(w) || w.indexOf('k') >= 0; };
  var sum = function (l, f) { return l.reduce(function (a, x) { return a + (+f(x) || 0); }, 0); };

  // Wert der Bibliothek ohne die Spiele, deren Kosten nicht zaehlen. value.all { appid: [regulaer, heute] } kommt von
  // gp-sync; bei aelteren Staenden fehlt es, dann lassen sich nur die teuersten Spiele (value.top) abziehen.
  function wert(value, lib, find, totalHours) {
    if (!value) return value;
    var raus = lib.filter(function (g) { return ohneKosten(find(g.appid, g.name)); });
    var top = value.top || [];
    if (!raus.length && !top.some(function (g) { return ohneKosten(find(g.a, g.name)); })) return value;
    var eur = value.eur || 0, eurNow = value.eurNow || 0, priced = value.priced || 0, count = value.count || 0, ungenau = false;
    if (value.all) {
      raus.forEach(function (g) { var p = value.all[g.appid]; count--; if (p) { eur -= p[0]; eurNow -= p[1]; priced--; } });
    } else {
      var weg = top.filter(function (g) { return ohneKosten(find(g.a, g.name)); });
      weg.forEach(function (g) { eur -= g.eur; eurNow -= g.eur; priced--; });
      count -= raus.length;
      ungenau = raus.length > weg.length;
    }
    var stunden = (totalHours || 0) - sum(lib.filter(function (g) { var w = find(g.appid, g.name); return ohneKosten(w) || ohneZeit(w); }), function (g) { return g.hours; });
    var o = Object.assign({}, value, { eur: Math.max(0, Math.round(eur)), eurNow: Math.max(0, Math.round(eurNow)), priced: Math.max(0, priced), count: Math.max(0, count),
      top: top.filter(function (g) { return !ohneKosten(find(g.a, g.name)); }).slice(0, 8), ungenau: ungenau });
    if (value.perHour != null) o.perHour = stunden >= 1 ? Math.round(o.eur / stunden * 100) / 100 : null;
    return o;
  }

  // Steam-Daten eines Kontos (gp_cache) gefiltert; das Original bleibt unveraendert
  function steam(s, find) {
    if (!s || find.leer) return s;
    var lib = s.library || [];
    var o = Object.assign({}, s);
    var zeitRaus = lib.filter(function (g) { return ohneZeit(find(g.appid, g.name)); });
    o.library = lib.filter(function (g) { return !ganz(find(g.appid, g.name)); }).map(function (g) { return ohneZeit(find(g.appid, g.name)) ? Object.assign({}, g, { hours: 0 }) : g; });
    var zeigen = function (g) { return !ohneZeit(find(g.appid, g.name)); };
    if (s.recent) o.recent = s.recent.filter(zeigen);
    if (s.top) o.top = zeitRaus.length ? o.library.filter(function (g) { return g.hours > 0; }).sort(function (a, b) { return b.hours - a.hours; }).slice(0, 6) : s.top.filter(zeigen);
    if (s.totalHours) o.totalHours = Math.max(0, Math.round(s.totalHours - sum(zeitRaus, function (g) { return g.hours; })));
    if (s.gameCount) o.gameCount = Math.max(0, s.gameCount - (lib.length - o.library.length));
    if (s.value) o.value = wert(s.value, lib, find, s.totalHours);
    return o;
  }

  // Eigene Reiter (gp_custom_games): Launcher-Spiele einzeln, einzelne Spiele ueber appid oder Name
  function custom(list, find) {
    return (list || []).map(function (g) {
      if (!g) return g;
      if (g.launcher || (g.games && g.games.length)) {
        var games = (g.games || []).filter(function (x) { return x && !ganz(find(x.a, x.n)); }).map(function (x) {
          if (!ohneZeit(find(x.a, x.n))) return x;
          var y = Object.assign({}, x); delete y.h; return y;
        });
        var mit = games.filter(function (x) { return x.h != null; });
        return Object.assign({}, g, { games: games, hours: mit.length ? Math.round(sum(mit, function (x) { return x.h; }) * 10) / 10 : null });
      }
      var w = find(g.appid, g.name);
      return ohneZeit(w) ? Object.assign({}, g, { hours: null, ohneGanz: ganz(w) }) : g;
    });
  }

  // Ansicht der Gaming-Buehne (profile.js draw) filtern. v.roh behaelt das Ungefilterte fuer das Auswahlfenster.
  function view(v, list) {
    var find = finder(list);
    v.ohne = Array.isArray(list) ? list : [];
    v.roh = { steam: (v.steamList || []).map(function (x) { return x.steam; }).filter(Boolean), custom: v.custom || [] };
    if (find.leer) return v;
    v.steamList = (v.steamList || []).map(function (x) { return Object.assign({}, x, { steam: steam(x.steam, find) }); });
    v.accounts = (v.accounts || []).map(function (a) { return /^steam(-[2-5])?$/.test(a.kind) && a.data ? Object.assign({}, a, { data: steam(a.data, find) }) : a; });
    var nicht = function (g) { return !ganz(find(g.appid, g.name)); };
    v.favs = (v.favs || []).filter(nicht);
    v.heroGames = (v.heroGames || []).filter(function (g) { return !ohneZeit(find(g.appid, g.name)); });
    var libHours = Object.assign({}, v.libHours);
    v.roh.steam.forEach(function (s) { (s.library || []).forEach(function (g) { if (ohneZeit(find(g.appid, g.name))) delete libHours[g.appid]; }); });
    (v.custom || []).forEach(function (g) { if (g && g.appid && ohneZeit(find(g.appid, g.name))) delete libHours[g.appid]; });
    v.libHours = libHours;
    v.custom = custom(v.custom, find);
    return v;
  }

  // "Zusammen spielen": eine Person aus gp_games
  function person(p, list) {
    var find = finder(list);
    if (find.leer) return p;
    var nicht = function (g) { return !ganz(find(g.appid, g.name)); };
    return Object.assign({}, p, {
      library: (p.library || []).filter(nicht).map(function (g) { return ohneZeit(find(g.appid, g.name)) ? Object.assign({}, g, { hours: 0 }) : g; }),
      favs: (p.favs || []).filter(nicht),
      custom: custom(p.custom, find)
    });
  }

  // Rueckblicke: Spiele aus den Listen nehmen und ihren Anteil ("48 %" oder "312 Std.") von den Stunden abziehen.
  // Hochgeladene Bilder bleiben unveraendert.
  var KONSOLEN = { steam: 1, playstation: 1, xbox: 1, nintendo: 1 };
  function zahl(s) { return parseFloat(String(s).replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); }
  function anteil(wertText, minuten) {
    var t = String(wertText || ''), m;
    if ((m = t.match(/^\D{0,3}([\d.,]+)\s*%/))) return minuten * Math.min(100, zahl(m[1]) || 0) / 100;
    if ((m = t.match(/([\d.,]+)\s*(std|stunden|h\b|hrs|hours)/i))) return (zahl(m[1]) || 0) * 60;
    if ((m = t.match(/([\d.,]+)\s*(min)/i))) return zahl(m[1]) || 0;
    return 0;
  }
  function rueckblicke(d, list) {
    var find = finder(list);
    if (!d || !d.rueckblicke || find.leer) return d;
    return Object.assign({}, d, { rueckblicke: d.rueckblicke.map(function (r) {
      var raus = (r.eintraege || []).filter(function (e) { return e.art === 'spiel' && ohneZeit(find(null, e.name)); });
      if (!raus.length) return r;
      var o = Object.assign({}, r, { eintraege: r.eintraege.filter(function (e) { return raus.indexOf(e) < 0; }) });
      if (r.minuten != null && KONSOLEN[r.dienst]) o.minuten = Math.max(0, Math.round(r.minuten - sum(raus, function (e) { return anteil(e.wert, r.minuten); })));
      return o;
    }) });
  }

  var O = { nkey: nkey, key: key, idle: function (name) { return IDLE.test(String(name || '').trim()); }, finder: finder, steam: steam, wert: wert, custom: custom, view: view, person: person, rueckblicke: rueckblicke, ganz: ganz };
  if (typeof module !== 'undefined' && module.exports) module.exports = O; else window.Ohne = O;
})();
