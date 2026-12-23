// Unterfenster von "Dein Profil" (shared/konto.js): Profil bearbeiten, Ueber mich, Passwort & Sicherheit, Sichtbarkeit
// und fuer Admins das Admin-Panel. Wird von SkKonto.sub(name) erst beim ersten Oeffnen geladen.
// Alles laeuft im selben Fenster wie "Dein Profil" (ein <dialog>, schwarz mit gelben Linien); "Zurueck" fuehrt dorthin.
// Gespeichert wird ueber dieselben Datenbank-Funktionen wie bisher in der Wunschliste (wl_save_profile, wl-account ...).
// Nach jeder Aenderung am Profil: Ereignis "gp:me" (Kopfzeilen, Gaming) und "sk:profil" (Seiten laden ihr Profil neu).
(function () {
  'use strict';
  if (window.SkProfil) return;
  var K = window.SkKonto, esc = K.esc;

  var COLORS = ['#ffcb05', '#ff6b6b', '#ff9f43', '#2ecc71', '#1abc9c', '#5b85ff', '#a55eea', '#ff5fa2', '#8395a7', '#e1b12c'];
  // Designs wie in der Wunschliste (wunschliste/app.js, THEMES); sie faerben Wunschliste und Gruppen-Kalender
  var THEMES = [['polarlicht', 'Polarlicht', 'Nachthimmel mit Nordlicht'], ['geschenkpapier', 'Geschenkpapier', 'Packpapier und Schleife'],
    ['pixel', 'Pixel-Inventar', 'Retro-Pixel wie im Spiel'], ['kaufhaus', 'Concept Store', 'Klar und edel'], ['magazin', 'Magazin', 'Große Typo'],
    ['weihnacht', 'Weihnachten', 'Tannengrün, Rot und Gold'], ['ostern', 'Ostern', 'Zarte Pastellfarben'], ['herbst', 'Herbst', 'Warme Laubfarben'],
    ['winter', 'Verschneiter Winter', 'Eisblau mit Schnee'], ['gold', 'Schwarz & Gold', 'Schwarz mit Gold'], ['sommer', 'Sommer', 'Sonne und Himmelblau'],
    ['barbie', 'Barbie-Pink', 'Knallig pink']];
  var EMOJIS = ('🎁 🦊 🐻 🐼 🦄 🐙 🌻 🍀 🌈 🔥 ⚡ 🎮 🎧 📚 🎨 ⚽ 🚲 ✈️ 🍕 ☕ 👾 🧸 🐸 😀 😎 🤩 😇 🥳 🤓 🥰 😺 🤠 👻 🤖 👽 🧙 🦸 ' +
    '🐨 🐯 🦁 🐷 🐵 🐰 🐱 🐶 🦉 🦋 🐢 🐬 🦈 🐧 🦔 🐝 ❤️ 💖 ⭐ ✨ 🌙 ☀️ 🪐 🔮 🌸 🌵 🍁 🍄 🌊 ⛰️ 🍩 🍓 🍉 🥑 🎸 🎹 🎬 🎯 🎲 ♟️ 📷 🏕️').split(' ');
  var SIZE_LABELS = ['Kleidergröße', 'Shirt', 'Pullover', 'Hose', 'Jeans', 'Jacke', 'Schuhe', 'Socken', 'Handschuhe', 'Mütze', 'Ring', 'Körpergröße'];
  var ERR = { name: 'Der Name braucht 2 bis 24 Zeichen, ohne #.', network: 'Keine Verbindung. Bitte später nochmal.',
    not_admin: 'Dafür brauchst du Admin-Rechte.', self: 'Dein eigenes Konto kannst du hier nicht löschen.',
    is_admin: 'Admin-Konten können hier nicht gelöscht oder zurückgesetzt werden.', weak_password: 'Das Passwort ist zu schwach.',
    same_password: 'Das ist schon dein aktuelles Passwort.', too_many: 'Mehr als 12 Größen sind nicht möglich.' };
  function errText(e) {
    var c = String(e && (e.code || e.message) || '');
    for (var k in ERR) if (c.indexOf(k) >= 0) return ERR[k];
    return 'Das hat nicht geklappt. Bitte später noch einmal.';
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function say(m, text, ok) { m.textContent = text; m.className = 'skk-msg ' + (ok === true ? 'ok' : ok === false ? 'bad' : ''); }
  async function busy(b, fn) { b.disabled = true; try { return await fn(); } finally { b.disabled = false; } }
  function changed(p) {
    try { document.dispatchEvent(new CustomEvent('gp:me', { detail: p })); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent('sk:profil', { detail: p })); } catch (e) {}
  }
  function back() { return '<button type="button" class="skk-back" data-back>‹ Dein Profil</button>'; }
  function dlg(title, body, init, cls) {
    return K.dialog({ eyebrow: 'Dein Profil', title: title, cls: 'skk-sub' + (cls ? ' ' + cls : ''), body: back() + body, init: function (b) {
      b.addEventListener('click', function (e) { if (e.target.closest('[data-back]')) K.open(); });
      if (init) init(b);
    } });
  }
  function loading(title) { dlg(title, '<p class="skk-lead">Lädt …</p>'); }

  // ---------------------------------------------------------------- Eigenes Profil vollstaendig laden
  // wl_save_profile speichert alles in einem Aufruf (Profil, Persoenliches, Groessen); deshalb immer alles mitschicken.
  async function full() {
    var A = Api, id = A.user.id;
    var r = await Promise.all([
      A.get('wl_profiles', 'id=eq.' + id + '&select=id,name,avatar,color,theme,discoverable,avatar_url')
        .catch(function () { return A.get('wl_profiles', 'id=eq.' + id + '&select=id,name,avatar,color,theme,discoverable'); }),
      A.get('wl_profile_private', 'id=eq.' + id).catch(function () { return []; }),
      A.get('wl_profile_sizes', 'profile=eq.' + id + '&order=sort.asc,created_at.asc').catch(function () { return []; })]);
    var p = r[0][0]; if (!p) throw new Error('no_profile');
    var pr = r[1][0] || {};
    return Object.assign({}, p, { bio: pr.bio || '', birthday: pr.birthday || null, likes: pr.likes || '', dislikes: pr.dislikes || '',
      sizesForKnown: !!pr.sizes_for_known, sizes: (r[2] || []).map(function (s) { return { label: s.label, value: s.value }; }) });
  }
  function save(p) {
    return Api.rpc('wl_save_profile', { p_name: p.name, p_avatar: p.avatar, p_color: p.color, p_theme: p.theme, p_bio: p.bio, p_birthday: p.birthday || null,
      p_likes: p.likes, p_dislikes: p.dislikes, p_sizes: p.sizes, p_discoverable: p.discoverable !== false });
  }
  function done(p, m, text) {
    say(m, text || 'Gespeichert ✓', true); K.toast('Profil gespeichert');
    K.refresh(); changed(p);
  }

  // ---------------------------------------------------------------- Profil bearbeiten: Name, Bild, Farbe, Design
  async function profil() {
    loading('Profil bearbeiten');
    var p; try { p = await full(); } catch (e) { return dlg('Profil bearbeiten', '<p class="skk-msg bad">' + esc(errText(e)) + '</p>'); }
    var glyph = String(p.avatar || '🙂').split('|')[0];
    dlg('Profil bearbeiten',
      '<form class="skk-form" novalidate>' +
      '<label>Anzeigename<input name="name" required minlength="2" maxlength="24" value="' + esc(p.name) + '"></label>' +
      '<fieldset><legend>Profilbild</legend><div class="skk-pic"><span class="skk-pic-prev"></span>' +
        '<span class="skk-btn skk-file">Bild wählen<input type="file" accept="image/png,image/jpeg,image/webp,image/gif"></span>' +
        '<button type="button" class="skk-btn" data-rmpic' + (p.avatar_url ? '' : ' hidden') + '>Bild entfernen</button></div>' +
        '<p class="skk-fine">Ohne Bild erscheint dein Emoji in deiner Farbe.</p><p class="skk-msg" data-picmsg></p></fieldset>' +
      '<fieldset><legend>Emoji</legend><input type="hidden" name="avatar" value="' + esc(p.avatar) + '"><div class="skk-emojis">' +
        (function () { var all = EMOJIS.concat((window.SkSkons ? SkSkons.emojis() : []).filter(function (x) { return EMOJIS.indexOf(x) < 0; })); return (all.indexOf(glyph) < 0 ? [glyph] : []).concat(all); })().map(function (e) { return '<button type="button" data-emo="' + esc(e) + '"' + (e === glyph ? ' class="on"' : '') + '>' + esc(e) + '</button>'; }).join('') + '</div></fieldset>' +
      '<fieldset><legend>Farbe</legend><div class="skk-colors">' + COLORS.concat(COLORS.indexOf(p.color) < 0 && p.color ? [p.color] : []).map(function (c) {
        return '<label><input type="radio" name="color" value="' + c + '"' + (c === p.color ? ' checked' : '') + ' aria-label="Farbe ' + c + '"><span style="--c:' + c + '"></span></label>'; }).join('') + '</div></fieldset>' +
      '<fieldset><legend>Design <small>für Wunschliste und Kalender</small></legend><div class="skk-themes">' + THEMES.map(function (t) {
        return '<label><input type="radio" name="theme" value="' + t[0] + '"' + (t[0] === p.theme ? ' checked' : '') + '><span>' + esc(t[1]) + '<small>' + esc(t[2]) + '</small></span></label>'; }).join('') + '</div></fieldset>' +
      '<p class="skk-msg" data-m></p><div class="skk-foot"><button type="submit" class="skk-btn skk-primary">Speichern</button></div></form>',
      function (b) {
        var f = $('form', b), m = $('[data-m]', b), pm = $('[data-picmsg]', b);
        function paintPic() { $('.skk-pic-prev', b).innerHTML = K.avatar(Object.assign({}, p, { avatar: f.avatar.value, color: (f.querySelector('[name=color]:checked') || {}).value || p.color }), 'lg'); $('[data-rmpic]', b).hidden = !p.avatar_url; }
        paintPic();
        b.addEventListener('click', function (e) {
          var em = e.target.closest('[data-emo]'); if (!em) return;
          f.avatar.value = em.dataset.emo; $$('[data-emo]', b).forEach(function (x) { x.classList.toggle('on', x === em); }); paintPic();
        });
        f.addEventListener('change', function (e) { if (e.target.name === 'color') paintPic(); });
        f.addEventListener('submit', async function (e) {
          e.preventDefault();
          var name = f.name.value.trim();
          if (name.length < 2 || name.length > 24 || name.indexOf('#') >= 0) return say(m, ERR.name, false);
          // Skons: Namensaenderung freigeben (erste gratis, danach 100)
          if (name !== p.name && !(await skonsFrei(function (S) { return S.nameFreigabe(); }))) return say(m, 'Name nicht geändert.', false);
          var np = Object.assign({}, p, { name: name, avatar: f.avatar.value || '🙂', color: (f.querySelector('[name=color]:checked') || {}).value || p.color,
            theme: (f.querySelector('[name=theme]:checked') || {}).value || p.theme });
          try { await busy($('[type=submit]', f), function () { return save(np); }); p = np; done(p, m); } catch (err) { say(m, errText(err), false); }
        });
        // Profilbild: quadratisch aus der Mitte, 256 px, Bucket "avatars" im eigenen Ordner (wie bisher im Gaming-Editor)
        var inp = $('input[type=file]', b);
        inp.addEventListener('cancel', function (e) { e.stopPropagation(); });
        inp.addEventListener('change', async function () {
          var file = inp.files && inp.files[0]; inp.value = ''; if (!file) return;
          if (/heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) return say(pm, 'HEIC-Fotos kann der Browser nicht lesen. Bitte ein JPG oder PNG wählen.', false);
          if (file.size > 15 * 1024 * 1024) return say(pm, 'Das Bild ist zu groß (höchstens 15 MB).', false);
          // Skons: Bild-Upload kostet 25
          if (!(await skonsFrei(function (S) { return S.uploadFreigabe('avatars', 1); }))) return say(pm, 'Nicht hochgeladen.', false);
          try {
            say(pm, 'Wird hochgeladen …');
            var blob = await limit(shrink(file), 20000), old = p.avatar_url;
            var url = await limit(Api.upload('avatars', p.id + '/avatar-' + Date.now() + (blob.type === 'image/webp' ? '.webp' : '.jpg'), blob), 30000);
            await Api.update('wl_profiles', 'id=eq.' + p.id + '&select=id', { avatar_url: url });
            p.avatar_url = url; paintPic(); say(pm, 'Profilbild gespeichert ✓', true);
            if (oldPath(old)) Api.removeFiles('avatars', [oldPath(old)]).catch(function () {});
            K.refresh(); changed(p);
          } catch (err) { say(pm, err && err.message === 'slow' ? 'Das Hochladen dauert zu lange. Bitte nochmal versuchen.' : err && err.message === 'bad_image' ? 'Das Bild ließ sich nicht lesen.' : errText(err), false); }
        });
        $('[data-rmpic]', b).addEventListener('click', async function (e) {
          var old = p.avatar_url;
          try {
            await busy(e.currentTarget, function () { return Api.update('wl_profiles', 'id=eq.' + p.id + '&select=id', { avatar_url: null }); });
            p.avatar_url = null; paintPic(); say(pm, 'Bild entfernt. Jetzt erscheint wieder dein Emoji.', true);
            if (oldPath(old)) Api.removeFiles('avatars', [oldPath(old)]).catch(function () {});
            K.refresh(); changed(p);
          } catch (err) { say(pm, errText(err), false); }
        });
      });
  }
  // Skons-Freigabe (shared/skons.js); fehlt Skons, geht es wie bisher weiter
  function skonsFrei(fn) { return window.SkKonto && SkKonto.skons ? SkKonto.skons().then(fn, function () { return true; }) : Promise.resolve(true); }
  function oldPath(u) { var i = String(u || '').indexOf('/avatars/'); return i >= 0 ? u.slice(i + 9) : ''; }
  function limit(pr, ms) { return Promise.race([pr, new Promise(function (ok, no) { setTimeout(function () { no(new Error('slow')); }, ms); })]); }
  function shrink(file) {
    return new Promise(function (ok, fail) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var s = Math.min(im.naturalWidth, im.naturalHeight), c = document.createElement('canvas'); c.width = c.height = 256;
        c.getContext('2d').drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, 0, 0, 256, 256);
        URL.revokeObjectURL(url);
        c.toBlob(function (bl) { if (bl && bl.type === 'image/webp') return ok(bl); c.toBlob(function (j) { j ? ok(j) : fail(new Error('bad_image')); }, 'image/jpeg', 0.88); }, 'image/webp', 0.86);
      };
      im.onerror = function () { URL.revokeObjectURL(url); fail(new Error('bad_image')); };
      im.src = url;
    });
  }

  // ---------------------------------------------------------------- Ueber mich: Geburtstag, Beschreibung, Mag ich, Groessen
  function sizeRow(s) {
    return '<div class="skk-size"><input class="sz-l" list="skkSizeLabels" maxlength="24" placeholder="z. B. Schuhe" value="' + esc(s.label) + '" aria-label="Bezeichnung">' +
      '<input class="sz-v" maxlength="40" placeholder="z. B. 43" value="' + esc(s.value) + '" aria-label="Größe"><button type="button" data-rmsize aria-label="Zeile entfernen">✕</button></div>';
  }
  async function about() {
    loading('Über mich');
    var p; try { p = await full(); } catch (e) { return dlg('Über mich', '<p class="skk-msg bad">' + esc(errText(e)) + '</p>'); }
    dlg('Über mich',
      '<form class="skk-form" novalidate><p class="skk-lead">Sehen nur deine Freunde, nicht Bekannte. Deinen Geburtstag sehen auch Mitglieder deiner Kalender-Gruppen.</p>' +
      '<div class="skk-row2"><label>Geburtstag<input name="birthday" type="date" value="' + esc(p.birthday || '') + '"></label>' +
      '<label>Über mich<input name="bio" maxlength="160" value="' + esc(p.bio) + '" placeholder="z. B. Kaffee, Bücher, Bergtouren"></label></div>' +
      '<div class="skk-row2"><label>💚 Mag ich<input name="likes" maxlength="200" value="' + esc(p.likes) + '" placeholder="Lieblingsfarbe, Hobbys …"></label>' +
      '<label>🚫 Lieber nicht<input name="dislikes" maxlength="200" value="' + esc(p.dislikes) + '" placeholder="z. B. Deko, Süßes"></label></div>' +
      '<fieldset><legend>👕 Größen <small>für Geschenke</small></legend><div class="skk-sizes">' + p.sizes.map(sizeRow).join('') + '</div>' +
      '<datalist id="skkSizeLabels">' + SIZE_LABELS.map(function (s) { return '<option value="' + esc(s) + '">'; }).join('') + '</datalist>' +
      '<button type="button" class="skk-btn skk-small" data-addsize>+ Größe hinzufügen</button>' +
      '<label class="skk-opt"><input type="checkbox" name="known"' + (p.sizesForKnown ? ' checked' : '') + '><span>Größen auch Bekannten zeigen<small>Standard: aus. Dann sehen nur Freunde deine Größen.</small></span></label></fieldset>' +
      '<p class="skk-msg" data-m></p><div class="skk-foot"><button type="submit" class="skk-btn skk-primary">Speichern</button></div></form>',
      function (b) {
        var f = $('form', b), m = $('[data-m]', b);
        b.addEventListener('click', function (e) {
          if (e.target.closest('[data-addsize]')) {
            if ($$('.skk-size', b).length >= 12) return say(m, ERR.too_many, false);
            $('.skk-sizes', b).insertAdjacentHTML('beforeend', sizeRow({ label: '', value: '' })); $$('.sz-l', b).pop().focus();
          }
          var rm = e.target.closest('[data-rmsize]'); if (rm) rm.parentNode.remove();
        });
        f.addEventListener('submit', async function (e) {
          e.preventDefault();
          var sizes = $$('.skk-size', b).map(function (r) { return { label: $('.sz-l', r).value.trim(), value: $('.sz-v', r).value.trim() }; }).filter(function (s) { return s.label && s.value; });
          var np = Object.assign({}, p, { birthday: f.birthday.value || null, bio: f.bio.value.trim(), likes: f.likes.value.trim(), dislikes: f.dislikes.value.trim(), sizes: sizes });
          try {
            await busy($('[type=submit]', f), async function () {
              await save(np);
              if (f.known.checked !== p.sizesForKnown) await Api.rpc('wl_set_sizes_for_known', { p_on: f.known.checked });
            });
            np.sizesForKnown = f.known.checked; p = np; done(p, m);
          } catch (err) { say(m, errText(err), false); }
        });
      });
  }

  // ---------------------------------------------------------------- Passwort & Sicherheit
  function security() {
    dlg('Passwort & Sicherheit',
      '<div class="skk-me"><span class="skk-ic" aria-hidden="true">✉</span><span><b>E-Mail</b><small>' + esc(Api.user.email || '') + '</small></span></div>' +
      '<form class="skk-form" novalidate><fieldset><legend>Passwort ändern</legend>' +
      '<label>Neues Passwort <small class="skk-fine">mindestens 8 Zeichen</small><input name="pw" type="password" autocomplete="new-password" minlength="8" maxlength="72"></label>' +
      '<label>Wiederholen<input name="pw2" type="password" autocomplete="new-password" minlength="8" maxlength="72"></label></fieldset>' +
      '<p class="skk-msg" data-m></p><div class="skk-foot"><button type="submit" class="skk-btn skk-primary">Passwort speichern</button></div></form>' +
      '<p class="skk-fine">Du bekommst danach eine Hinweis-Mail. Passwort vergessen? Melde dich ab und nutze „Passwort vergessen?“ beim Anmelden.</p>',
      function (b) {
        var f = $('form', b), m = $('[data-m]', b);
        f.addEventListener('submit', async function (e) {
          e.preventDefault();
          var pw = f.pw.value;
          if (pw.length < 8) return say(m, 'Das Passwort braucht mindestens 8 Zeichen.', false);
          if (pw !== f.pw2.value) return say(m, 'Die Passwörter stimmen nicht überein.', false);
          try {
            // Ueber Supabase Auth (schickt die Hinweis-Mail); danach still neu anmelden, weil Auth alle Sitzungen beendet
            var r = await busy($('[type=submit]', f), function () { return Api.setPassword(pw); });
            if (r && r.error) throw Object.assign(new Error(r.error), { code: r.error });
            try { await Api.signIn(Api.user.email, pw, true); } catch (x) { /* api.js meldet ab, sobald die Sitzung gebraucht wird */ }
            f.reset(); say(m, 'Passwort geändert ✓', true);
          } catch (err) { say(m, errText(err), false); }
        });
      });
  }

  // ---------------------------------------------------------------- Sichtbarkeit bei Freunden von Freunden
  async function visible() {
    loading('Sichtbarkeit');
    var p; try { p = await full(); } catch (e) { return dlg('Sichtbarkeit', '<p class="skk-msg bad">' + esc(errText(e)) + '</p>'); }
    dlg('Sichtbarkeit',
      '<form class="skk-form" novalidate><label class="skk-opt"><input type="checkbox" name="disc"' + (p.discoverable !== false ? ' checked' : '') + '>' +
      '<span>In Profilen meiner Freunde als Freund sichtbar<small>Eingeschaltet stehst du bei deinen Freunden unter „Freunde von …“, und deren Freunde können dir eine Anfrage schicken. ' +
      'Ausgeschaltet findet dich nur, wer deinen Namen mit Code oder deinen Einladungslink hat. Bestehende Freundschaften ändern sich nicht.</small></span></label>' +
      '<p class="skk-fine">Wer welche Listen sieht, stellst du je Liste in der Wunschliste ein; wer dein Gaming-Profil sieht, im Gaming-Editor.</p>' +
      '<p class="skk-msg" data-m></p><div class="skk-foot"><button type="submit" class="skk-btn skk-primary">Speichern</button></div></form>',
      function (b) {
        var f = $('form', b), m = $('[data-m]', b);
        f.addEventListener('submit', async function (e) {
          e.preventDefault();
          var np = Object.assign({}, p, { discoverable: f.disc.checked });
          try { await busy($('[type=submit]', f), function () { return save(np); }); p = np; done(p, m); } catch (err) { say(m, errText(err), false); }
        });
      });
  }

  // ---------------------------------------------------------------- Admin-Panel (nur Admins; die Datenbank prueft das selbst)
  var FB_STATUS = { neu: ['📬', 'Neu'], geplant: ['🛠', 'Geplant'], erledigt: ['✅', 'Bearbeitet'], abgelehnt: ['🚫', 'Abgelehnt'] };
  // erledigt/abgelehnt: erledigt_am (supabase/1_feedback_bearbeitet.sql) + 7 Tage, dann loescht der naechtliche Job den Eintrag
  function fbDelHint(x) {
    if (!((x.status === 'erledigt' || x.status === 'abgelehnt') && x.erledigt_am)) return '';
    var t = new Date(x.erledigt_am).getTime() + 7 * 864e5;
    return '<small class="skk-fine skk-fb-delhint">' + (t <= Date.now() ? 'wird beim nächsten Aufräumen gelöscht' : 'wird am ' + new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' gelöscht') + '</small>';
  }
  var FB_KIND = { idee: '💡 Idee', fehler: '🐞 Fehler', lob: '❤️ Lob', sonstiges: '💬 Sonstiges' };
  function when(t) { return t ? new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : 'nie'; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  async function admin(opt) {
    loading('Admin-Panel');
    var users, fb, druck;   // druck: 3D-Freigaben (supabase/12_p3d_freigabe.sql), null solange die Funktion fehlt
    try {
      var r = await Promise.all([Api.rpc('wl_admin_users'), Api.get('wl_feedback', 'order=created_at.desc&limit=200').catch(function () { return []; }),
        Api.rpc('p3d_freigaben_liste').catch(function () { return null; })]);
      users = r[0] || []; fb = r[1] || []; druck = Array.isArray(r[2]) ? r[2] : null;
    } catch (e) { return dlg('Admin-Panel', '<p class="skk-msg bad">' + esc(errText(e)) + '</p>'); }
    var tab = { feedback: 1, druck: druck }[opt.tab] ? opt.tab : 'konten', q = '';
    var DRUCK_ST = { offen: 'wartet', frei: 'freigegeben', abgelehnt: 'nicht freigegeben' };
    function drow(x) {
      return '<li data-druck="' + esc(x.user_id) + '">' + K.avatar(x) + '<span class="skk-rt"><b>' + esc(x.name) + (x.code ? '#' + esc(x.code) : '') +
        '<span class="skk-tag' + (x.status === 'offen' ? ' warn' : '') + '">' + DRUCK_ST[x.status] + '</span></b>' +
        '<small>' + (x.nachricht ? '„' + esc(x.nachricht) + '“' : 'ohne Nachricht') + ' · ' + when(x.angefragt_am) + (+x.auftraege ? ' · ' + plural(+x.auftraege, 'Auftrag', 'Aufträge') : '') + '</small></span>' +
        '<span class="skk-act">' + (x.status === 'frei' ? '' : '<button type="button" class="skk-btn skk-small skk-primary" data-frei="1">Freigeben</button>') +
        (x.status === 'abgelehnt' ? '' : '<button type="button" class="skk-btn skk-small" data-frei="0">' + (x.status === 'frei' ? 'Entziehen' : 'Ablehnen') + '</button>') + '</span></li>';
    }
    function druckHtml() {
      var drin = {}; druck.forEach(function (x) { drin[x.user_id] = 1; });
      var rest = users.filter(function (u) { return !drin[u.id] && !u.is_admin; });
      return '<p class="skk-fine">Nur freigegebene Konten können beim 3D-Druck etwas anfragen. Admins dürfen immer.</p>' +
        (druck.length ? '<ul class="skk-users">' + druck.map(drow).join('') + '</ul>' : '<p class="skk-lead">Noch keine Anfragen.</p>') +
        (rest.length ? '<div class="skk-fb"><div class="skk-fb-edit skk-druck"><select id="skkDruckWer" aria-label="Konto ohne Anfrage freigeben"><option value="">Konto direkt freigeben …</option>' +
          rest.map(function (u) { return '<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>'; }).join('') + '</select>' +
          '<button type="button" class="skk-btn skk-small" data-frei="neu">Freigeben</button></div></div>' : '');
    }
    var fbOpen = function () { return fb.filter(function (x) { return x.status === 'neu'; }).length; };
    function sum(k) { return users.reduce(function (s, u) { return s + Number(u[k] || 0); }, 0); }
    function urow(u) {
      return '<li data-uid="' + esc(u.id) + '">' + K.avatar(u) + '<span class="skk-rt"><b>' + esc(u.name) + (u.code ? '#' + esc(u.code) : '') +
        (u.is_admin ? '<span class="skk-tag">ADMIN</span>' : '') + (u.must_change_password ? '<span class="skk-tag warn">muss Passwort ändern</span>' : '') + '</b>' +
        '<small>' + esc(u.email) + '</small><small>Seit ' + when(u.created_at) + ' · zuletzt ' + when(u.last_sign_in_at) + ' · ' +
        [plural(+u.lists, 'Liste', 'Listen'), plural(+u.friends, 'Freund', 'Freunde')].join(' · ') + '</small></span>' +
        '<span class="skk-act">' + (u.is_admin ? '<small class="skk-fine">geschützt</small>' : '<button type="button" class="skk-btn skk-small" data-reset>🔑 Reset</button>' +
        '<button type="button" class="skk-btn skk-small" data-del>Löschen</button>') + '</span></li>';
    }
    function fbrow(x) {
      var st = FB_STATUS[x.status] || FB_STATUS.neu;
      return '<li data-fid="' + esc(x.id) + '"><div class="skk-fb" style="width:100%"><small class="skk-fine">' + esc(FB_KIND[x.kind] || x.kind) + ' · ' + st[0] + ' ' + st[1] + ' · ' +
        esc(x.user_name || 'gelöschtes Konto') + ' · ' + when(x.created_at) + (x.page ? ' · Seite: ' + esc(x.page) : '') + '</small>' +
        '<p>' + esc(x.message) + '</p><div class="skk-fb-edit"><select name="status" aria-label="Status">' + Object.keys(FB_STATUS).map(function (s) {
          return '<option value="' + s + '"' + (x.status === s ? ' selected' : '') + '>' + FB_STATUS[s][0] + ' ' + FB_STATUS[s][1] + '</option>'; }).join('') + '</select>' +
        '<input name="reply" maxlength="1000" value="' + esc(x.reply) + '" placeholder="Antwort (sieht nur die Person)" aria-label="Antwort">' +
        '<button type="button" class="skk-btn skk-small" data-fbsave>Speichern</button><button type="button" class="skk-btn skk-small" data-fbdel aria-label="Löschen">🗑</button></div>' +
        '<div class="skk-fb-quick"><button type="button" class="skk-btn skk-small skk-fb-done" data-fbset="erledigt"' + (x.status === 'erledigt' ? ' disabled' : '') + '>✓ Bearbeitet</button>' +
        '<button type="button" class="skk-btn skk-small" data-fbset="geplant"' + (x.status === 'geplant' ? ' disabled' : '') + '>🛠 Geplant</button>' +
        '<button type="button" class="skk-btn skk-small" data-fbset="abgelehnt"' + (x.status === 'abgelehnt' ? ' disabled' : '') + '>🚫 Ablehnen</button></div>' + fbDelHint(x) + '</div></li>';
    }
    function paint() {
      var dn = (druck || []).filter(function (x) { return x.status === 'offen'; }).length;
      var n = fbOpen(), list = users.filter(function (u) { return !q || (u.name + '#' + u.code + ' ' + u.email).toLowerCase().indexOf(q) >= 0; });
      var b = dlg('Admin-Panel',
        '<div class="skk-tabs" role="tablist"><button type="button" data-tab="konten"' + (tab === 'konten' ? ' class="on"' : '') + '>Konten ' + users.length + '</button>' +
        '<button type="button" data-tab="feedback"' + (tab === 'feedback' ? ' class="on"' : '') + '>Feedback' + (n ? '<em>' + n + ' neu</em>' : '') + '</button>' +
        (druck ? '<button type="button" data-tab="druck"' + (tab === 'druck' ? ' class="on"' : '') + '>3D-Druck' + (dn ? '<em>' + dn + ' neu</em>' : '') + '</button>' : '') + '</div>' +
        (tab === 'konten'
          ? '<div class="skk-stats">' + [[users.length, 'Konten'], [sum('lists'), 'Listen'], [sum('items'), 'Wünsche'], [sum('reservations'), 'Reserviert']].map(function (t) {
              return '<div><b>' + t[0] + '</b><span>' + t[1] + '</span></div>'; }).join('') + '</div>' +
            '<input type="search" class="skk-search" placeholder="Name, Code oder E-Mail …" aria-label="Konten suchen" value="' + esc(q) + '">' +
            '<ul class="skk-users">' + (list.length ? list.map(urow).join('') : '<li class="skk-fine">Keine Treffer.</li>') + '</ul>'
          : tab === 'druck' ? druckHtml()
          : (fb.length ? '<ul class="skk-users">' + fb.map(fbrow).join('') + '</ul>' : '<p class="skk-lead">Noch kein Feedback eingegangen.</p>')) +
        '<p class="skk-fine"><a href="../wunschliste/?seite=termine">📅 Aktions- und Erinnerungstermine pflegen</a></p>' +
        '<p class="skk-fine">Passwort-Reset: Die Person bekommt ein Einmal-Passwort und legt beim nächsten Anmelden ein eigenes fest.</p>',
        function (bd) {
          var s = $('.skk-search', bd);
          if (s) { s.addEventListener('input', function () { q = s.value.trim().toLowerCase(); var pos = s.selectionStart; paint(); var ns = $('.skk-search'); if (ns) { ns.focus(); try { ns.setSelectionRange(pos, pos); } catch (e) {} } }); }
          bd.addEventListener('click', async function (e) {
            var t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; return paint(); }
            var fr = e.target.closest('[data-frei]');
            if (fr) {   // 3D-Druck freigeben oder ablehnen
              var dli = fr.closest('[data-druck]'), wer = dli ? dli.dataset.druck : $('#skkDruckWer', bd).value, ja = fr.dataset.frei !== '0';
              if (!wer) return;
              try {
                await busy(fr, function () { return Api.rpc('p3d_freigabe_setzen', { p_user: wer, p_frei: ja }); });
                druck = await Api.rpc('p3d_freigaben_liste'); K.toast(ja ? 'Freigegeben' : 'Nicht freigegeben'); paint();
              } catch (err) { K.toast(errText(err)); }
              return;
            }
            var fi = e.target.closest('[data-fid]'), x = fi && fb.filter(function (y) { return y.id === fi.dataset.fid; })[0];
            var qb = x && e.target.closest('[data-fbset]');
            if (qb) {   // Schnellknoepfe Bearbeitet/Geplant/Ablehnen (Antwort aus dem Feld wird mitgeschickt)
              var qs = qb.dataset.fbset, qr = $('[name=reply]', fi).value.trim() || null;
              try {
                await busy(qb, function () { return Api.rpc('wl_feedback_update', { p_id: x.id, p_status: qs, p_reply: qr }); });
                x.status = qs; x.reply = qr || ''; x.erledigt_am = (qs === 'erledigt' || qs === 'abgelehnt') ? (x.erledigt_am || new Date().toISOString()) : null;
                K.toast(FB_STATUS[qs][1]); paint();
              } catch (err) { K.toast(errText(err)); }
              return;
            }
            if (x && e.target.closest('[data-fbsave]')) {
              var st = $('[name=status]', fi).value, rp = $('[name=reply]', fi).value.trim();
              try { await busy(e.target.closest('button'), function () { return Api.rpc('wl_feedback_update', { p_id: x.id, p_status: st, p_reply: rp }); }); x.status = st; x.reply = rp; K.toast('Gespeichert'); paint(); }
              catch (err) { K.toast(errText(err)); }
              return;
            }
            if (x && e.target.closest('[data-fbdel]')) {
              var db = e.target.closest('button'); if (!arm(db, 'Wirklich?')) return;
              try { await Api.remove('wl_feedback', 'id=eq.' + x.id); fb = fb.filter(function (y) { return y !== x; }); K.toast('Gelöscht'); paint(); } catch (err) { K.toast(errText(err)); }
              return;
            }
            var li = e.target.closest('[data-uid]'), u = li && users.filter(function (y) { return y.id === li.dataset.uid; })[0];
            if (!u) return;
            if (e.target.closest('[data-reset]')) return reset(u);
            if (e.target.closest('[data-del]')) {
              var b2 = e.target.closest('button'); if (!arm(b2, 'Endgültig löschen?')) return;
              try {
                var r = await busy(b2, function () { return Api.fn('wl-account', { action: 'admin-delete', user_id: u.id }); });
                if (r && r.error) throw Object.assign(new Error(r.error), { code: r.error });
                users = users.filter(function (y) { return y !== u; }); K.toast('Konto gelöscht'); paint();
              } catch (err) { K.toast(errText(err)); }
            }
          });
        }, 'skk-wide-dlg');
      return b;
    }
    // Gefaehrliche Knoepfe: erster Klick fragt nach (Text wechselt), zweiter Klick innerhalb von 4 Sekunden fuehrt aus
    function arm(b, ask) {
      if (b.classList.contains('armed')) return true;
      b.classList.add('armed'); b.dataset.label = b.textContent; b.textContent = ask;
      setTimeout(function () { if (b.isConnected && b.classList.contains('armed')) { b.classList.remove('armed'); b.textContent = b.dataset.label; } }, 4000);
      return false;
    }
    function reset(u) {
      K.dialog({ eyebrow: 'Admin-Panel', title: 'Passwort zurücksetzen', cls: 'skk-sub',
        body: '<button type="button" class="skk-back" data-back>‹ Admin-Panel</button><form class="skk-form" novalidate>' +
          '<p class="skk-lead">Für <b>' + esc(u.name) + '#' + esc(u.code || '') + '</b> (' + esc(u.email) + '). Beim nächsten Anmelden muss ein eigenes Passwort festgelegt werden.</p>' +
          '<label class="skk-opt"><input type="radio" name="mode" value="random" checked><span>🎲 Einmal-Passwort erzeugen<small>Zufällig; du siehst es gleich und gibst es weiter.</small></span></label>' +
          '<label class="skk-opt"><input type="radio" name="mode" value="own"><span>✍️ Standardpasswort vergeben<small>Ein Passwort deiner Wahl.</small></span></label>' +
          '<label data-own hidden>Standardpasswort<input name="password" minlength="8" maxlength="72" autocomplete="off"></label>' +
          '<p class="skk-msg" data-m></p><div class="skk-foot"><button type="submit" class="skk-btn skk-primary">Zurücksetzen</button></div></form>',
        init: function (b) {
          var f = $('form', b), m = $('[data-m]', b);
          b.addEventListener('click', function (e) { if (e.target.closest('[data-back]')) paint(); });
          f.addEventListener('change', function () { $('[data-own]', f).hidden = f.mode.value !== 'own'; });
          f.addEventListener('submit', async function (e) {
            e.preventDefault();
            var body = { action: 'admin-reset', user_id: u.id };
            if (f.mode.value === 'own') { if (f.password.value.length < 8) return say(m, 'Mindestens 8 Zeichen.', false); body.password = f.password.value; }
            try {
              var r = await busy($('[type=submit]', f), function () { return Api.fn('wl-account', body); });
              if (r && r.error) throw Object.assign(new Error(r.error), { code: r.error });
              u.must_change_password = true;
              K.dialog({ eyebrow: 'Admin-Panel', title: 'Passwort zurückgesetzt', cls: 'skk-sub',
                body: '<p>Gib dieses Passwort an <b>' + esc(u.name) + '</b> weiter, am besten per Discord-Direktnachricht:</p>' +
                  '<button type="button" class="skk-pw" data-copy>' + esc(r.password) + '</button><p class="skk-fine">Antippen kopiert es.</p>' +
                  '<div class="skk-foot"><button type="button" class="skk-btn skk-primary" data-back>Zurück zum Admin-Panel</button></div>',
                init: function (b3) {
                  b3.addEventListener('click', function (e3) {
                    if (e3.target.closest('[data-copy]')) { try { navigator.clipboard.writeText(r.password); K.toast('Passwort kopiert'); } catch (x) {} }
                    if (e3.target.closest('[data-back]')) paint();
                  });
                } });
            } catch (err) { say(m, errText(err), false); }
          });
        } });
    }
    paint();
  }

  var VIEWS = { profil: profil, about: about, security: security, visible: visible, admin: admin };
  window.SkProfil = { open: function (name, opt) { return (VIEWS[name] || profil)(opt || {}); } };
})();
