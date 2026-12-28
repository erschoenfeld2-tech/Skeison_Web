// Schlanker Supabase-Client fuer die Wunschliste: Anmeldung (Supabase Auth), Datenbank (REST/RPC) und Edge Functions.
// Der Schluessel unten ist der oeffentliche Publishable Key; was jemand sehen oder aendern darf, regelt die Datenbank (RLS).
(function () {
  'use strict';
  var URL_ = 'https://pumdupjmmvimlxqvuymg.supabase.co', KEY = 'sb_publishable_VcunJmqIHajV3s2gfUMWSQ_MlIpmkas';
  var STORE = 'wl-session', session = null, refreshing = null, onChange = function () {};

  function read() { try { return JSON.parse(localStorage.getItem(STORE)); } catch (e) { return null; } }
  function save(s) {
    session = s;
    try { if (s) localStorage.setItem(STORE, JSON.stringify(s)); else localStorage.removeItem(STORE); } catch (e) {}
  }
  function fail(code, status) { var e = new Error(code || 'failed'); e.code = code || 'failed'; e.status = status || 0; return e; }
  function errCode(d) { return (d && (d.error_code || d.message || d.msg || d.error_description || d.error)) || ''; }

  async function call(path, opts) {
    var r;
    try { r = await fetch(URL_ + path, opts); } catch (e) { throw fail('network'); }
    var txt = await r.text(), d = null;
    if (txt) { try { d = JSON.parse(txt); } catch (e) { d = txt; } }
    if (!r.ok) throw fail(errCode(d), r.status);
    return d;
  }
  function store(d) {
    save({ access: d.access_token, refresh: d.refresh_token, exp: Date.now() + (d.expires_in || 3600) * 1000, user: { id: d.user.id, email: d.user.email } });
  }
  function authPost(path, body) {
    return call('/auth/v1/' + path, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }

  // Sitzung mit dem Refresh-Token erneuern; ist sie bei Supabase beendet (z. B. nach einem Passwortwechsel), abmelden
  function renew() {
    if (!refreshing) {
      refreshing = authPost('token?grant_type=refresh_token', { refresh_token: session.refresh })
        .then(store, function (e) { if (e.status >= 400 && e.status < 500) { save(null); onChange(); } throw e; })
        .finally(function () { refreshing = null; });
    }
    return refreshing;
  }
  // Gueltigen Zugangsschluessel liefern; laeuft er bald ab, vorher erneuern
  async function token() {
    if (!session) throw fail('not_authenticated', 401);
    if (Date.now() > session.exp - 60000) await renew();
    return session.access;
  }

  async function rest(path, opts) {
    opts = opts || {};
    var t = await token(), method = opts.method || 'GET';
    var headers = { apikey: KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' };
    if (method !== 'GET') headers.Prefer = opts.prefer || 'return=representation';
    try {
      return await call('/rest/v1/' + path, { method: method, headers: headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    } catch (e) {
      if (e.status === 401) { save(null); onChange(); }
      throw e;
    }
  }

  var Api = window.Api = {
    get user() { return session && session.user; },
    onAuthChange: function (fn) { onChange = fn; },

    // quiet: nur die Sitzung erneuern, ohne die Seite neu aufzubauen (nach einem Passwortwechsel)
    signIn: async function (email, password, quiet) { store(await authPost('token?grant_type=password', { email: email, password: password })); if (!quiet) onChange(); },
    signUp: async function (data) {
      return call('/functions/v1/wl-signup', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    },
    // Passwort vergessen: Supabase Auth schickt einen Link per Mail (eigenes SMTP, Vorlage supabase/templates/recovery.html).
    // Der Link fuehrt zurueck auf back (muss in Auth -> URL Configuration erlaubt sein). Antwort ist immer gleich,
    // auch wenn es die Adresse nicht gibt.
    recover: function (email, back) { return authPost('recover?redirect_to=' + encodeURIComponent(back), { email: email }); },
    // Nach dem Klick auf den Link: Supabase haengt die Sitzung an die Adresse (#access_token=...&type=recovery).
    // Sitzung uebernehmen; liefert 'recovery', einen Fehlercode (z. B. otp_expired) oder '' (nichts zu tun).
    fromLink: async function (hash) {
      var h = new URLSearchParams(String(hash || '').replace(/^#/, ''));
      if (h.get('error_code') || h.get('error')) return h.get('error_code') || h.get('error');
      if (!h.get('access_token') || !h.get('refresh_token')) return '';
      var u = await call('/auth/v1/user', { headers: { apikey: KEY, Authorization: 'Bearer ' + h.get('access_token') } });
      store({ access_token: h.get('access_token'), refresh_token: h.get('refresh_token'), expires_in: +h.get('expires_in') || 3600, user: u });
      return h.get('type') || 'link';
    },
    // Eigenes Passwort aendern ueber Supabase Auth (nicht ueber die Edge Function): nur so verschickt Auth die
    // Hinweis-Mail "Passwort geaendert" (Vorlage supabase/templates/password_changed_notification.html)
    setPassword: async function (password) {
      var t = await token();
      return call('/auth/v1/user', { method: 'PUT', headers: { apikey: KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: password }) });
    },
    signOut: async function () {
      var t = session && session.access;
      save(null); onChange();
      if (t) fetch(URL_ + '/auth/v1/logout', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + t } }).catch(function () {});
    },

    get: function (table, query) { return rest(table + (query ? '?' + query : '')); },
    insert: function (table, rows) { return rest(table, { method: 'POST', body: rows }); },
    update: function (table, filter, patch) { return rest(table + '?' + filter, { method: 'PATCH', body: patch }); },
    upsert: function (table, rows) { return rest(table, { method: 'POST', body: rows, prefer: 'return=representation,resolution=merge-duplicates' }); },
    remove: function (table, filter) { return rest(table + '?' + filter, { method: 'DELETE', prefer: 'return=minimal' }); },
    rpc: function (fn, args) { return rest('rpc/' + fn, { method: 'POST', body: args || {} }); },
    // Ohne Anmeldung (nur Funktionen, die anon ausdruecklich erlaubt sind, z. B. hub_list); angemeldet mit Sitzung
    rpcOpen: function (fn, args) {
      if (session) return Api.rpc(fn, args);
      return call('/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) });
    },
    // Datei in Supabase Storage hochladen (z. B. Profilbilder im Bucket "avatars"); liefert die oeffentliche Adresse
    upload: async function (bucket, path, blob) {
      var t = await token();
      await call('/storage/v1/object/' + bucket + '/' + path, { method: 'POST', body: blob,
        headers: { apikey: KEY, Authorization: 'Bearer ' + t, 'Content-Type': blob.type || 'application/octet-stream', 'x-upsert': 'true' } });
      return URL_ + '/storage/v1/object/public/' + bucket + '/' + path;
    },
    // Neue Datei in einen Bucket ohne Ueberschreiben (Hub-Modelle)
    uploadNeu: async function (bucket, path, blob, type) {
      var t = await token();
      return call('/storage/v1/object/' + bucket + '/' + path, { method: 'POST', body: blob,
        headers: { apikey: KEY, Authorization: 'Bearer ' + t, 'Content-Type': type } });
    },
    // Datei aus einem privaten Bucket als Blob; ohne Anmeldung nur, was die Regeln anon erlauben
    download: async function (bucket, path) {
      var headers = { apikey: KEY };
      if (session) headers.Authorization = 'Bearer ' + await token();
      var r;
      try { r = await fetch(URL_ + '/storage/v1/object/authenticated/' + bucket + '/' + path, { headers: headers }); } catch (e) { throw fail('network'); }
      if (!r.ok) throw fail('not_found', r.status);
      return r.blob();
    },
    publicUrl: function (bucket, path) { return URL_ + '/storage/v1/object/public/' + bucket + '/' + path; },
    // Private Buckets (z. B. sc-photos): zeitlich begrenzte Adressen; liefert { pfad: adresse }, fehlende fehlen
    signedUrls: async function (bucket, paths, expiresIn) {
      if (!paths.length) return {};
      var t = await token();
      var r = await call('/storage/v1/object/sign/' + bucket, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: expiresIn || 3600, paths: paths }) });
      var out = {};
      (r || []).forEach(function (x) { if (x && x.signedURL && !x.error) out[x.path] = URL_ + '/storage/v1' + x.signedURL; });
      return out;
    },
    removeFiles: async function (bucket, paths) {
      var t = await token();
      return call('/storage/v1/object/' + bucket, { method: 'DELETE', headers: { apikey: KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }) });
    },
    // Funktionen, die auch ohne Anmeldung erlaubt sind (z. B. Vorschau einer geteilten Liste)
    pub: function (fn, args) {
      return call('/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) });
    },
    // Edge Functions pruefen die Sitzung bei Supabase Auth. Lehnen sie mit 401 ab, obwohl der Schluessel noch nicht
    // abgelaufen ist, wurde die Sitzung beendet: einmal erneuern und wiederholen, sonst abmelden (renew).
    fn: async function (name, body) {
      var send = async function () {
        var t = await token();
        return call('/functions/v1/' + name, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      };
      try { return await send(); } catch (e) {
        if (e.status !== 401 || !session) throw e;
        try { await renew(); } catch (r) { throw e; }
        return send();
      }
    }
  };

  session = read();
  // Anmeldung in anderen Tabs uebernehmen
  window.addEventListener('storage', function (e) { if (e.key === STORE) { session = read(); onChange(); } });
})();
