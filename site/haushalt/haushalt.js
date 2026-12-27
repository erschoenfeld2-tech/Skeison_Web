// Haushaltsmanager: Tagesansicht ("Heute"), Aufgaben, Haushalt (Etagenplan, Mitglieder, Gruppen, Einladen, Verlauf, Erinnerungen).
// Daten ueber die Funktionen aus supabase/haushalt.sql (hh_state laedt alles auf einmal, Aenderungen ueber hh_*).
// Gleiches Skeison-Konto wie die Wunschliste (wunschliste/api.js). In der Android-App (HaushaltNative) bekommt die App
// einen eigenen Geraete-Schluessel fuer Widget und Erinnerungen und wird nach jeder Aenderung benachrichtigt.
(function () {
  'use strict';
  var URL_ = 'https://pumdupjmmvimlxqvuymg.supabase.co', KEY = 'sb_publishable_VcunJmqIHajV3s2gfUMWSQ_MlIpmkas';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NATIVE = window.HaushaltNative || null;
  if (NATIVE) document.documentElement.classList.add('in-app');
  function native(o) { if (NATIVE) try { NATIVE.postMessage(JSON.stringify(o)); } catch (e) {} }

  var S = null, view = 'heute', filter = 'alle', showDone = false;
  var openSect = {}, dauerArea = '';
  var main = $('inhalt');
  var HOUSE_EMOJI = ['🏠', '🏡', '🏢', '🏘️', '🛖', '🏰', '⛺', '🚐'];
  var TASK_EMOJI = ['🧹', '🧽', '🍽️', '🗑️', '🛁', '🚽', '👕', '🧺', '🪴', '🛒', '🪟', '🛏️', '🧊', '🐾', '♻️', '🍳', '🧼', '🚗', '🌿', '📦', '🔧', '💡', '🐕', '📬'];
  var GROUP_EMOJI = ['👥', '🧒', '🧑‍🤝‍🧑', '👪', '🏠', '⬆️', '⬇️', '⭐'];
  var DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  var MACHINE_EMOJI = ['🍽️', '🧺', '🌀', '🧦', '🍞', '☕', '🤖', '🔥'];
  // Vorschlaege fuer neue Maschinen: Name, Symbol, Minuten (grobe Programmdauer, im Haushalt anpassbar)
  var MACHINES = [['Spülmaschine', '🍽️', 150], ['Waschmaschine', '🧺', 120], ['Trockner', '🌀', 90]];
  var EFF = ['', 'Wenig', 'Mittel', 'Hoch'];
  // Vorlagen: Titel, Emoji, Bereich, Einheit, Anzahl, Intensitaet, Zuteilung
  var TEMPLATES = [
    ['Spülmaschine ausräumen', '🍽️', 'Küche', 'tag', 1, 1, 'rotation'], ['Müll rausbringen', '🗑️', 'Küche', 'woche', 1, 1, 'rotation'],
    ['Staubsaugen', '🧹', 'Wohnung', 'woche', 1, 2, 'rotation'], ['Bad putzen', '🛁', 'Bad', 'woche', 1, 3, 'rotation'],
    ['Toilette putzen', '🚽', 'Bad', 'woche', 1, 2, 'rotation'], ['Wäsche waschen', '👕', 'Wäsche', 'tag', 3, 2, 'frei'],
    ['Wäsche zusammenlegen', '🧺', 'Wäsche', 'tag', 3, 1, 'frei'], ['Pflanzen gießen', '🪴', 'Wohnung', 'tag', 3, 1, 'fest'],
    ['Einkaufen', '🛒', 'Einkauf', 'woche', 1, 2, 'frei'], ['Küche wischen', '🧽', 'Küche', 'woche', 1, 2, 'rotation'],
    ['Bettwäsche wechseln', '🛏️', 'Schlafzimmer', 'woche', 2, 2, 'fest'], ['Kühlschrank ausmisten', '🧊', 'Küche', 'monat', 1, 2, 'rotation'],
    ['Fenster putzen', '🪟', 'Wohnung', 'monat', 3, 3, 'rotation'], ['Katzenklo', '🐾', 'Haustier', 'tag', 1, 1, 'rotation'],
    ['Altglas wegbringen', '♻️', 'Einkauf', 'monat', 1, 1, 'frei']];

  // ---------------------------------------------------------------- kleine Helfer
  function member(id) { return S && S.members.filter(function (m) { return m.id === id; })[0]; }
  function group(id) { return S && S.groups.filter(function (g) { return g.id === id; })[0]; }
  function house() { return S && S.households.filter(function (h) { return h.id === S.household; })[0]; }
  function av(m, cls) { return m ? '<span class="av' + (cls ? ' ' + cls : '') + '" style="--c:' + esc(m.color) + '" title="' + esc(m.name) + '">' + esc(m.avatar) + '</span>' : ''; }
  function first(name) { return String(name || '').split(' ')[0]; }
  function pool(t) {
    var g = t.group_id && group(t.group_id);
    return S.members.filter(function (m) { return !g || g.members.indexOf(m.id) >= 0; });
  }
  function mine(t) { return t.mode === 'frei' ? pool(t).some(function (m) { return m.id === S.me; }) : t.assignee === S.me; }
  function dayList(mask) { return DAYS.filter(function (_, i) { return mask & (1 << i); }).join(' '); }
  function machineOf(t) { return t.machine_id ? (S.machines || []).filter(function (m) { return m.id === t.machine_id; })[0] : null; }
  // Plan je Person in Kurzform: "Mo Mi Fr Anna · Di Do Ben · Sa So abwechselnd"
  function planText(t) {
    return (t.slots || []).map(function (s) { var m = s.user && member(s.user); return dayList(s.weekdays) + ' ' + (s.user ? (m ? first(m.name) : 'niemand') : 'abwechselnd'); }).join(' · ');
  }
  function rotEveryText(t) {
    if (!t.rot_every || t.rot_every === 'done') return 'nach jedem Erledigen';
    var n = t.rot_n || 1;
    return t.rot_every === 'wochen' ? (n === 1 ? 'jede Woche' : 'alle ' + n + ' Wochen') : (n === 1 ? 'jeden Tag' : 'alle ' + n + ' Tage');
  }
  function rhythm(t) {
    var n = t.freq_n;
    if (t.machine_kind === 'unload') return 'Wenn die Maschine fertig ist';
    if (t.mode === 'plan') return 'Nach Plan';
    if (t.freq_unit === 'dauer') return 'Dauernd';
    if (t.freq_unit === 'einmal') return 'Einmalig';
    if (t.freq_unit === 'tag') return n === 1 ? 'Täglich' : 'Alle ' + n + ' Tage';
    if (t.freq_unit === 'monat') return n === 1 ? 'Monatlich' : 'Alle ' + n + ' Monate';
    var d = DAYS.filter(function (_, i) { return t.weekdays & (1 << i); }).join(', ');
    return (n === 1 ? 'Wöchentlich' : 'Alle ' + n + ' Wochen') + (d ? ' · ' + d : '');
  }
  function dueText(d) {
    if (d < -1) return 'seit ' + (-d) + ' Tagen fällig';
    if (d === -1) return 'seit gestern fällig';
    if (d === 0) return 'heute';
    if (d === 1) return 'morgen';
    if (d < 7) return 'in ' + d + ' Tagen';
    var x = new Date(S.today + 'T12:00:00'); x.setDate(x.getDate() + d);
    return 'am ' + x.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  }
  function lvl(t) {
    var up = t.level > t.effort;
    return '<span class="lvl l' + t.level + (up ? ' up' : '') + (t.level === 3 && t.urgent ? ' max' : '') + (up ? ' show' : '') + '" title="Intensität ' + t.level +
      ' von 3' + (up ? ' (gestiegen, weil liegen geblieben)' : '') + '"><i></i><i></i><i></i></span>';
  }
  function who(t) {
    if (t.mode === 'frei') { var g = t.group_id && group(t.group_id); return '<span class="who">🙋 wer Zeit hat' + (g ? ' · ' + esc(g.name) : '') + '</span>'; }
    var m = member(t.assignee);
    if (t.mode === 'rotation' || t.mode === 'plan') {
      var nx = member(t.next_after);
      return '<span class="who">' + (t.mode === 'plan' ? '📅 ' : '🔁 ') + (m ? av(m) + ' ' + esc(first(m.name)) : 'niemand') + (nx && nx !== m ? ' → ' + esc(first(nx.name)) : '') + '</span>';
    }
    return m ? '<span class="who">' + av(m) + ' ' + esc(first(m.name)) + '</span>' : '<span class="who">niemand zugeteilt</span>';
  }
  function dayOf(ts) { var d = new Date(ts); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function rank(a, b) { return (b.urgent - a.urgent) || (a.due_in - b.due_in) || (b.level - a.level) || a.title.localeCompare(b.title, 'de'); }
  function errText(e) {
    var c = (e && (e.code || e.message)) || '';
    var map = { network: 'Keine Verbindung. Bitte gleich noch einmal versuchen.', invalid_code: 'Der Code stimmt nicht oder ist abgelaufen.', too_many: 'Das Limit ist erreicht.',
      full: 'Der Haushalt ist voll (20 Personen).', forbidden: 'Dafür fehlen die Rechte.', no_profile: 'Bitte zuerst einmal die Wunschliste öffnen, damit dein Profil angelegt wird.',
      invalid_grant: 'E-Mail oder Passwort stimmen nicht.', invalid_credentials: 'E-Mail oder Passwort stimmen nicht.', not_last: 'Nur der letzte Eintrag einer Aufgabe lässt sich zurücknehmen.', bad_room: 'Diesen Raum gibt es nicht mehr. Bitte neu laden.', bad_floor: 'Diese Etage gibt es nicht mehr. Bitte neu laden.',
      too_many_devices: 'Es sind schon 10 Geräte gekoppelt. Bitte zuerst eines entkoppeln.', bad_name: 'Bitte einen Namen eintragen.', bad_ingredients: 'Eine Zutat ist zu lang (Name bis 40, Menge bis 20 Zeichen).',
      bad_meal: 'Dieses Gericht gibt es nicht mehr. Bitte neu laden.', bad_steps: 'Höchstens 20 Schritte mit je bis zu 80 Zeichen.', bad_day: 'Vergangene Tage lassen sich nicht mehr ändern.' };
    for (var k in map) if (c.indexOf(k) >= 0) return map[k];
    return 'Das hat nicht geklappt (' + esc(c || 'Fehler') + ').';
  }

  // ---------------------------------------------------------------- Meldung unten
  var toastT;
  function toast(text, undo) {
    // Ein offenes Fenster liegt in der obersten Ebene; die Meldung muss dann darin stecken, sonst bleibt sie verdeckt
    var host = document.querySelector('dialog.dlg-ask[open]') || document.querySelector('#dlg[open]') || document.body;
    if ($('toast').parentNode !== host) host.appendChild($('toast'));
    $('toastText').textContent = text;
    var b = $('toastBtn'); b.hidden = !undo; b.onclick = function () { $('toast').classList.remove('show'); undo(); };
    $('toast').classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { $('toast').classList.remove('show'); }, undo ? 6000 : 3200);
  }

  // ---------------------------------------------------------------- Fenster (eines fuer alles)
  var dlg = $('dlg'), dlgOpen = false, dlgSubmit = null;
  function openDlg(o) {
    $('dlgEyebrow').textContent = o.eyebrow || (house() ? house().name : 'Haushalt');
    $('dlgTitle').textContent = o.title;
    // Inhalt jedes Mal neu, damit keine Klick-Handler frueherer Fenster haengen bleiben
    var old = $('dlgBody'), nb = old.cloneNode(false);
    nb.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
    old.parentNode.replaceChild(nb, old);
    nb.innerHTML = o.body || '';
    $('dlgFoot').innerHTML = o.foot || '';
    $('dlgFoot').hidden = !o.foot;
    dlgSubmit = o.submit || null;
    if (!dlg.open) {
      dlg.showModal();
      if (!dlgOpen) { dlgOpen = true; try { history.pushState({ hhDlg: 1 }, ''); } catch (e) {} }
    }
    $('dlgBody').scrollTop = 0;
    if (o.init) o.init($('dlgBody'));
    var f = $('dlgBody').querySelector('[autofocus]'); if (f && !NATIVE && window.innerWidth > 700) f.focus();
  }
  function closeDlg() { if (dlg.open) dlg.close(); }
  dlg.addEventListener('close', function () {
    if (!dlgOpen) return;
    dlgOpen = false;
    if (history.state && history.state.hhDlg) history.back();
  });
  // Schliessen per Klick auf den Hintergrund nur, wenn Druecken UND Loslassen dort waren.
  // Sonst schliesst Text markieren (oder im Grundriss malen) und ausserhalb loslassen das Fenster,
  // weil der click dann auf dem dialog selbst landet. Gleiches Muster wie Wunschliste/Valorant.
  function onBackdrop(d, e) {
    if (e.target !== d) return false;
    var r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  }
  function closeOnBackdrop(d, close) {
    var downOn = false;
    d.addEventListener('pointerdown', function (e) { downOn = onBackdrop(d, e); });
    d.addEventListener('click', function (e) { var hit = downOn && onBackdrop(d, e); downOn = false; if (hit) close(); });
  }
  // Fenster mit Eingabefeldern bleiben beim Klick daneben offen (wackeln kurz), wie in der Wunschliste
  closeOnBackdrop(dlg, function () { if (SkZurueck.felder(dlg)) SkZurueck.wackeln(dlg); else closeDlg(); });
  var schutz = SkZurueck.schutz(dlg);
  // Kleine Rueckfrage UEBER dem offenen Fenster (z. B. im Grundriss-Editor): ask({title, body, buttons: [[wert, text, 'ghost']],
  // cancel}) liefert den Wert des gedrueckten Knopfs; Hintergrund oder Esc liefern cancel.
  var dlg2 = document.createElement('dialog');
  dlg2.dataset.verlauf = 'selbst';
  dlg2.className = 'dlg dlg-ask'; dlg2.setAttribute('aria-labelledby', 'askTitle');
  dlg2.innerHTML = '<div class="dlg-top"><div class="t"><p class="eyebrow">Etagenplan</p><h2 id="askTitle"></h2></div></div><div class="dlg-body" id="askBody"></div><div class="dlg-foot" id="askFoot"></div>';
  document.body.appendChild(dlg2);
  var askDone = null;
  function ask(o) {
    return new Promise(function (res) {
      $('askTitle').textContent = o.title; $('askBody').innerHTML = o.body || '';
      if (o.init) o.init($('askBody'));
      $('askFoot').innerHTML = o.buttons.map(function (b, i) { return '<button class="btn' + (b[2] ? ' ' + b[2] : '') + (i === 0 && o.buttons.length > 1 ? ' left' : '') + '" type="button" data-ask="' + esc(b[0]) + '">' + esc(b[1]) + '</button>'; }).join('');
      askDone = function (v) { askDone = null; if (dlg2.open) dlg2.close(); res(v == null ? o.cancel : v); };
      dlg2.showModal();
    });
  }
  dlg2.addEventListener('click', function (e) { var b = e.target.closest('[data-ask]'); if (b && askDone) askDone(b.dataset.ask); });
  // close kommt verzoegert: war die Rueckfrage schon wieder offen, gehoert es zur vorigen
  dlg2.addEventListener('close', function () { if (askDone && !dlg2.open) askDone(null); });
  closeOnBackdrop(dlg2, function () { if (askDone) askDone(null); });
  dlg.addEventListener('click', function (e) {
    if (e.target.closest('[data-close]')) { closeDlg(); return; }
    var b = e.target.closest('[data-submit]'); if (b) { e.preventDefault(); submit(); }
  });
  window.addEventListener('popstate', function () { 
    if (askDone) askDone(null);
    if (!dlgOpen) return;
    // Geaenderte Eingaben: beim ersten Zurueck offen bleiben, der Verlaufseintrag kommt wieder dazu
    if (!schutz.fragen()) { try { history.pushState({ hhDlg: 1 }, ''); } catch (e) {} return; }
    dlgOpen = false; closeDlg();
  });
  async function submit() {
    if (!dlgSubmit) return;
    var btn = $('dlgFoot').querySelector('[data-submit]'), body = $('dlgBody');
    var old = body.querySelector('.err'); if (old) old.remove();
    if (btn) btn.disabled = true;
    try { await dlgSubmit(body); }
    catch (e) { body.insertAdjacentHTML('afterbegin', '<p class="err">' + (e.user ? esc(e.message) : errText(e)) + '</p>'); body.scrollTop = 0; }
    finally { if (btn) btn.disabled = false; }
  }
  function userErr(m) { var e = new Error(m); e.user = true; return e; }

  // ---------------------------------------------------------------- Laden
  async function load(hid) {
    S = await Api.rpc('hh_state', { p_household: hid || (S && S.household) || null });
    try { if (S.household) localStorage.setItem('hh-last', S.household); } catch (e) {}
    render();
    ensureDevice();
    native({ t: 'changed', open: openToday().length });
  }
  async function act(fn, msg) {
    try { var r = await fn(); await load(); if (msg) toast(typeof msg === 'function' ? msg(r) : msg); return r; }
    catch (e) { toast(errText(e)); throw e; }
  }

  // In der App: eigener Schluessel fuer Widget und Erinnerungen (einmal je Konto und Geraet)
  async function ensureDevice() {
    if (!NATIVE || !S) return;
    // Die App weiss, ob sie schon einen gueltigen Schluessel fuer dieses Konto hat (nach Abmelden oder Entfernen nicht mehr)
    try { if (NATIVE.hasDevice && NATIVE.hasDevice(S.me)) return; } catch (e) { return; }
    if (ensureDevice.busy) return;
    ensureDevice.busy = true;
    try {
      var tok = await Api.rpc('hh_device_create', { p_name: 'Android-App' });
      native({ t: 'device', token: tok, url: URL_, key: KEY, user: S.me });
    } catch (e) { /* naechster Start versucht es erneut */ }
    ensureDevice.busy = false;
  }

  // ---------------------------------------------------------------- Kopf
  function header() {
    var h = house(), logged = !!(Api.user && S);
    $('tabs').hidden = !logged || !h; $('hhSwitch').hidden = !logged || !h; $('meBtn').hidden = !logged;
    if (!logged) return;
    $('meBtn').textContent = S.profile ? S.profile.avatar : '🙂';
    if (!h) return;
    $('hhEmoji').textContent = h.emoji; $('hhName').textContent = h.name;
    var n = openToday().length;
    $('badge').hidden = !n; $('badge').textContent = n;
    Array.prototype.forEach.call($('tabs').children, function (b) {
      var on = b.dataset.v === view; b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  // Dauernde Aufgaben (supabase/haushalt_dauer.sql) sind nie "offen": sie stehen in eigener Liste und zaehlen nicht im Ring/Abzeichen
  function isDauer(t) { return t.freq_unit === 'dauer'; }
  function openToday() { return S && S.household ? S.tasks.filter(function (t) { return t.due_in <= 0 && (isDauer(t) ? dutyMine(t) : mine(t)); }) : []; }
  function dauerToday() { return S && S.household ? S.tasks.filter(function (t) { return isDauer(t) && t.due_in <= 0 && mine(t); }) : []; }
  // Pflichtperson (supabase/haushalt_pflicht.sql): die eingeteilte Person muss mindestens einmal selbst ran
  function dutyMine(t) { return isDauer(t) && !!t.duty && t.duty_open && t.duty_who === S.me; }
  function dutySpan(t) { return t.duty_days === 7 ? 'diese Woche' : t.duty_days === 2 ? '(alle 2 Tage)' : 'heute'; }
  function dutyText(t) {
    if (!t.duty) return 'ohne Pflicht';
    var name = function (id) { var m = member(id); return id === S.me ? 'du' : m ? first(m.name) : 'niemand'; };
    return 'Pflicht: ' + name(t.duty_who) + (t.duty_open ? '' : ' ✓') + (t.duty_next && t.duty_next !== t.duty_who ? ' · dann ' + name(t.duty_next) : '');
  }
  function dutyDoneToday() {
    var seen = {};
    return S.log.filter(function (l) {
      var t = S.tasks.filter(function (x) { return x.id === l.task; })[0];
      if (!t || !isDauer(t) || !t.duty || t.duty_who !== S.me || t.duty_open || seen[l.task]) return false;
      if (l.kind !== 'done' || l.user !== S.me || dayOf(l.at) !== S.today) return false;
      return (seen[l.task] = true);
    });
  }
  function hm(ts) { return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }
  // "heute 2x · zuletzt 14:10 Anna"
  function dauerInfo(t) {
    var n = t.today_n || 0, by = member(t.today_by);
    return n ? 'heute ' + n + '× · zuletzt ' + hm(t.today_last) + (by ? ' ' + first(by.name) : '') : 'heute noch nicht';
  }
  // Knopf einer dauernden Aufgabe: Haken zaehlt einen Durchgang. Gehoert sie zu einer Maschine, startet er die Maschine.
  function dauerBtn(t, cls) {
    var m = t.machine_kind === 'start' ? machineOf(t) : null, run = m && m.run;
    if (run) return '<span class="' + cls + ' run" aria-label="' + esc(m.name) + ' läuft">⏱ ' + hm(run.ends_at) + '</span>';
    return m ? '<button class="' + cls + '" type="button" data-mstart="' + m.id + '" aria-label="' + esc(m.name) + ' starten">▶</button>'
      : '<button class="' + cls + '" type="button" data-done="' + t.id + '" aria-label="' + esc(t.title) + ': einmal erledigt">＋</button>';
  }
  function dauerCount(t) { var n = t.today_n || 0; return '<span class="tally' + (n ? ' on' : '') + '">' + n + '×</span>'; }
  // Reiter "Dauer": Pflichtperson und wer heute schon dran war
  function dauerRow(t) {
    var log = (t.today_log || []).map(function (l) { var m = member(l.user); return (m ? first(m.name) + ' ' : '') + hm(l.at); }).join(' · ');
    var pts = '+' + t.level + ' ' + (t.level === 1 ? 'Punkt' : 'Punkte');
    return '<div class="drow' + (dutyMine(t) ? ' hot' : '') + '" data-t="' + t.id + '"><div class="t-main" data-open="' + t.id + '">' +
      '<div class="t-title"><span class="em" aria-hidden="true">' + hhSymbol(t.emoji) + '</span><span>' + esc(t.title) + '</span></div>' +
      '<div class="t-meta"><span>' + esc(dutyText(t)) + '</span><span>' + pts + '</span></div>' +
      '<div class="t-meta log">' + esc(log || dauerInfo(t)) + '</div>' + stepsBtn(t) + '</div>' + dauerCount(t) + dauerBtn(t, 'plus') + stepsOpen(t) + '</div>';
  }
  // Heute, "Du bist dran": offene Pflicht
  function dutyRow(t) {
    var m = t.machine_kind === 'start' ? machineOf(t) : null;
    var btn = m && m.run ? '<span class="check plus run">⏱</span>' : m ? '<button class="check" type="button" data-mstart="' + m.id + '" aria-label="' + esc(m.name) + ' starten">▶</button>'
      : '<button class="check" type="button" data-done="' + t.id + '" aria-label="' + esc(t.title) + ' erledigt">✓</button>';
    return '<div class="task duty" data-t="' + t.id + '">' + btn + '<div class="t-main" data-open="' + t.id + '">' +
      '<div class="t-title"><span class="em" aria-hidden="true">' + hhSymbol(t.emoji) + '</span><span>' + esc(t.title) + '</span></div>' +
      '<div class="t-meta"><span class="mineduty">Deine Pflicht ' + dutySpan(t) + '</span><span>+' + t.level + ' ' + (t.level === 1 ? 'Punkt' : 'Punkte') + '</span></div>' + stepsBtn(t) + '</div>' +
      '<div class="t-side"><button class="icon-btn more" type="button" data-open="' + t.id + '" aria-label="Mehr zu ' + esc(t.title) + '">⋯</button></div>' + stepsOpen(t) + '</div>';
  }
  // Heute, "Immer moeglich": kompakte Kachel
  function dauerTile(t) {
    var by = member(t.today_by), sub = t.duty && t.duty_open ? dutyText(t).split(' · ')[0] : t.today_n ? (by ? first(by.name) + ' · ' : '') + hm(t.today_last) : 'noch nicht';
    return '<div class="tile" data-t="' + t.id + '"><button class="tile-main" type="button" data-open="' + t.id + '">' +
      '<span class="tile-top"><span class="em" aria-hidden="true">' + hhSymbol(t.emoji) + '</span>' + dauerCount(t) + '</span>' +
      '<b>' + esc(t.title) + '</b><small>' + esc(sub) + '</small></button>' + dauerBtn(t, 'tile-go') + '</div>';
  }
  function dauerSort(a, b) { return (a.today_n || 0) - (b.today_n || 0) || a.title.localeCompare(b.title, 'de'); }
  function renderDauer() {
    var all = S.tasks.filter(isDauer).sort(dauerSort);
    var areas = all.map(function (t) { return t.area; }).filter(function (a, i, l) { return a && l.indexOf(a) === i; }).sort();
    if (areas.indexOf(dauerArea) < 0) dauerArea = '';
    var list = all.filter(function (t) { return !dauerArea || t.area === dauerArea; });
    main.innerHTML = '<div class="view"><div><div class="sec-h"><h2>Daueraufgaben</h2><span>heute</span></div>' +
      (areas.length > 1 ? '<div class="chips dchips">' + [''].concat(areas).map(function (a) {
        return '<button type="button" class="chip' + (a === dauerArea ? ' on' : '') + '" data-darea="' + esc(a) + '">' + esc(a || 'Alle') + '</button>'; }).join('') + '</div>' : '') +
      '<div class="tasks">' + (list.length ? list.map(dauerRow).join('')
        : '<div class="empty"><span class="em">🔁</span><b>Noch keine Daueraufgabe</b>Zum Beispiel „Spülmaschine ausräumen“: Alle können sie jederzeit abhaken, eine Person muss mindestens einmal ran.</div>') +
      '</div></div></div><button class="btn fab" type="button" data-newdauer>+ Daueraufgabe</button>';
  }

  // ---------------------------------------------------------------- Ansichten
  function render() {
    header();
    if (!S.household) return renderWelcome();
    if (view === 'essen' && window.HHEssen) return window.HHEssen.render(main);
    if (view === 'dauer') renderDauer(); else if (view === 'aufgaben') renderTasks(); else if (view === 'haushalt') renderHouse(); else renderToday();
  }

  // Teilschritte (supabase/14_haushalt_teilschritte.sql): nur ein Leitfaden, ohne Punkte und Abschluss.
  // Ohne die SQL-Datei fehlt t.steps, dann bleibt alles wie vorher.
  var openSteps = {}, stepBusy = 0;
  function taskById(id) { return S.tasks.filter(function (x) { return x.id === id; })[0]; }
  function stepsDone(t) { return t.steps.filter(function (x) { return x.done; }).length; }
  function stepsBtn(t) {
    if (!t.steps || !t.steps.length) return '';
    var n = stepsDone(t);
    return '<button type="button" class="ts-btn" data-steps="' + t.id + '" aria-expanded="' + !!openSteps[t.id] + '"><i aria-hidden="true"><b style="width:' + Math.round(100 * n / t.steps.length) + '%"></b></i>' +
      n + '/' + t.steps.length + ' Schritte <span aria-hidden="true">' + (openSteps[t.id] ? '▴' : '▾') + '</span></button>';
  }
  function stepsList(t) {
    return '<div class="ts-list">' + t.steps.map(function (x) {
      return '<button type="button" class="ts-step' + (x.done ? ' on' : '') + '" data-step="' + x.id + '" data-stask="' + t.id + '" aria-pressed="' + !!x.done + '"><span class="box" aria-hidden="true">✓</span><span>' + esc(x.title) + '</span></button>';
    }).join('') + '<div class="ts-foot"><span>Ohne Einfluss auf Punkte</span><button type="button" data-stepedit="' + t.id + '">✎ Schritte bearbeiten</button></div></div>';
  }
  function stepsOpen(t) { return t.steps && t.steps.length && openSteps[t.id] ? stepsList(t) : ''; }
  // Haekchen sofort zeigen, erst nach dem letzten offenen Speichern neu laden (schnelles Antippen)
  function toggleStep(tid, sid, paint) {
    var t = taskById(tid), x = t && t.steps.filter(function (y) { return y.id === sid; })[0];
    if (!x) return;
    x.done = !x.done; stepBusy++; paint();
    Api.rpc('hh_step_set', { p_step: sid, p_done: x.done }).catch(function (e) { toast(errText(e)); })
      .then(function () { if (!--stepBusy) return load(); }).catch(function (e) { toast(errText(e)); });
  }
  function focusIn(box, attr, id) { var e = box.querySelector('[' + attr + '="' + id + '"]'); if (e) e.focus({ preventScroll: true }); }
  function stepsDialog(t) {
    var item = function (x) {
      return '<li data-id="' + (x.id || '') + '"><button type="button" class="grip" aria-label="Verschieben: ziehen oder Pfeiltasten">⠿</button>' +
        '<textarea class="inp" rows="1" maxlength="80" aria-label="Schritt" placeholder="z. B. Stuhl im Schlafzimmer">' + esc(x.title || '') + '</textarea>' +
        '<button type="button" class="icon-btn" data-rm aria-label="Schritt entfernen">✕</button></li>';
    };
    var grow = function (a) { a.style.height = 'auto'; a.style.height = a.scrollHeight + 2 + 'px'; };
    openDlg({ eyebrow: t.title, title: 'Schritte',
      body: '<ol class="order ts-edit">' + (t.steps.length ? t.steps : [{}]).map(item).join('') + '</ol>' +
        '<button type="button" class="btn ghost small ts-add">+ Schritt</button>' +
        '<p class="hint">Nur ein Leitfaden: keine Punkte, kein Abschluss. Die Häkchen sind wieder leer, sobald die Aufgabe erledigt ist.</p>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>Speichern</button>',
      init: function (b) {
        var ol = b.querySelector('.ts-edit'), add = b.querySelector('.ts-add'), drag = null;
        var sync = function () { add.disabled = ol.children.length >= 20; };
        var neu = function (after) {
          if (ol.children.length >= 20) return;
          var h = document.createElement('ol'); h.innerHTML = item({}); var li = h.firstChild;
          ol.insertBefore(li, after ? after.nextSibling : null); li.querySelector('textarea').focus(); grow(li.querySelector('textarea')); sync();
        };
        ol.querySelectorAll('textarea').forEach(grow); sync();
        add.onclick = function () { neu(); };
        b.addEventListener('click', function (e) { var x = e.target.closest('[data-rm]'); if (x) { x.closest('li').remove(); sync(); } });
        ol.addEventListener('input', function (e) { grow(e.target); });
        ol.addEventListener('keydown', function (e) {
          var li = e.target.closest('li'); if (!li) return;
          if (e.target.matches('textarea') && e.key === 'Enter') { e.preventDefault(); neu(li); return; }
          if (e.target.matches('.grip') && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault();
            var o = e.key === 'ArrowUp' ? li.previousElementSibling : li.nextElementSibling;
            if (o) { ol.insertBefore(li, e.key === 'ArrowUp' ? o : o.nextSibling); e.target.focus(); }
          }
        });
        ol.addEventListener('pointerdown', function (e) {
          var g = e.target.closest('.grip'); if (!g) return;
          e.preventDefault(); drag = g.closest('li'); drag.classList.add('drag'); ol.setPointerCapture(e.pointerId);
        });
        ol.addEventListener('pointermove', function (e) {
          if (!drag) return;
          var over = Array.prototype.filter.call(ol.children, function (li) { var r = li.getBoundingClientRect(); return li !== drag && e.clientY > r.top && e.clientY < r.bottom; })[0];
          if (!over) return;
          var r = over.getBoundingClientRect();
          ol.insertBefore(drag, e.clientY < r.top + r.height / 2 ? over : over.nextSibling);
        });
        var drop = function () { if (drag) { drag.classList.remove('drag'); drag = null; } };
        ol.addEventListener('pointerup', drop); ol.addEventListener('pointercancel', drop);
      },
      submit: async function (b) {
        var list = Array.prototype.map.call(b.querySelectorAll('.ts-edit li'), function (li) {
          return { id: li.dataset.id || null, title: li.querySelector('textarea').value.replace(/\s+/g, ' ').trim() };
        }).filter(function (x) { return x.title; });
        await Api.rpc('hh_steps_save', { p_task: t.id, p_steps: list });
        openSteps[t.id] = list.length > 0;
        closeDlg(); await load(); toast('Schritte gespeichert');
      } });
  }

  function row(t, opts) {
    opts = opts || {};
    var late = t.due_in < 0 && !isDauer(t), meta = [];
    if (isDauer(t)) meta.push('<span class="cnt' + (t.today_n ? ' on' : '') + '">' + esc(dauerInfo(t)) + '</span>');
    else if (opts.showDue !== false) meta.push('<span class="' + (late ? 'late' + (t.urgent ? ' bad' : '') : '') + '">' + esc(dueText(t.due_in)) + '</span>');
    var me_ = t.machine_kind === 'unload' && t.machine_ends_at && new Date(t.machine_ends_at);
    if (me_ && me_ > new Date()) meta.push('<span class="late">⏱ läuft noch bis ' + me_.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + '</span>');
    else meta.push('<span>' + esc(rhythm(t)) + '</span>');
    if (opts.who !== false) meta.push(who(t));
    if (t.area && opts.area !== false) meta.push('<span>' + esc(t.area) + '</span>');
    var pl = placeName(t); if (pl && pl !== t.area) meta.push('<span>📍 ' + esc(pl) + '</span>');
    if (t.split && t.rooms && t.rooms.length) {
      var nd = (t.rooms_done || []).length;
      meta.push('<span class="rp" title="' + nd + ' von ' + t.rooms.length + ' Räumen"><span class="bar"><i style="width:' + Math.round(100 * nd / t.rooms.length) + '%"></i></span>' + nd + '/' + t.rooms.length + ' Räume</span>');
    }
    return '<div class="task' + (t.urgent ? ' urgent' : '') + '" data-t="' + t.id + '">' +
      '<button class="check' + (t.split && t.rooms && t.rooms.length ? ' part' : '') + '" type="button" data-done="' + t.id + '" aria-label="' + esc(t.title) + (t.split && t.rooms && t.rooms.length ? ' Raum für Raum abhaken' : ' erledigt') + '">' + (t.split && t.rooms && t.rooms.length ? '▦' : '✓') + '</button>' +
      '<div class="t-main" data-open="' + t.id + '"><div class="t-title"><span class="em" aria-hidden="true">' + hhSymbol(t.emoji) + '</span><span>' + esc(t.title) + '</span></div>' +
      '<div class="t-meta">' + meta.join('') + (t.urgent ? '<span class="tag bad">dringend</span>' : '') + '</div>' + stepsBtn(t) + '</div>' +
      '<div class="t-side">' + lvl(t) + '<button class="icon-btn more" type="button" data-open="' + t.id + '" aria-label="Mehr zu ' + esc(t.title) + '">⋯</button></div>' + stepsOpen(t) + '</div>';
  }
  function doneRow(l) {
    return '<div class="task done"><button class="check on" type="button" data-undo="' + l.id + '" aria-label="' + esc(l.title) + ' wieder offen">✓</button>' +
      '<div class="t-main"><div class="t-title"><span class="em" aria-hidden="true">' + hhSymbol(l.emoji || '✅') + '</span><span>' + esc(l.title || 'Aufgabe') + '</span></div>' +
      '<div class="t-meta"><span>+' + l.points + (l.points === 1 ? ' Punkt · ' : ' Punkte · ') + new Date(l.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + '</span></div></div><span></span></div>';
  }

  // Eingeklappte Abschnitte auf "Heute": am Handy zu, am Rechner offen; die Wahl bleibt beim Neuzeichnen erhalten
  function sect(key, title, info, body) {
    var on = key in openSect ? openSect[key] : window.matchMedia('(min-width: 861px)').matches;
    return '<details class="sect" data-sect="' + key + '"' + (on ? ' open' : '') + '><summary><h2>' + title + '</h2><span>' + info + '</span></summary>' + body + '</details>';
  }
  function renderToday() {
    var open = openToday().sort(rank);
    var dauerIds = {}; S.tasks.forEach(function (t) { if (isDauer(t)) dauerIds[t.id] = 1; });
    var doneToday = S.log.filter(function (l) { return l.kind === 'done' && l.user === S.me && dayOf(l.at) === S.today && l.title && !dauerIds[l.task]; }).concat(dutyDoneToday());
    var soon = S.tasks.filter(function (t) { return t.due_in > 0 && t.due_in <= 7 && mine(t) && !isDauer(t); }).sort(rank);
    var dauer = dauerToday().filter(function (t) { return !dutyMine(t); }).sort(dauerSort);
    var total = open.length + doneToday.length, pct = total ? doneToday.length / total : 1;
    var me = member(S.me) || {}, hour = new Date().getHours();
    var hi = hour < 11 ? 'Guten Morgen' : hour < 17 ? 'Hallo' : 'Guten Abend';
    var date = new Date(S.today + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    var C = 2 * Math.PI * 44;
    var others = S.members.filter(function (m) { return m.id !== S.me; }).map(function (m) {
      var t = S.tasks.filter(function (x) { return x.due_in <= 0 && (isDauer(x) ? x.duty_open && x.duty_who === m.id : x.mode !== 'frei' && x.assignee === m.id); });
      return '<div class="other">' + av(m, 'lg') + '<div class="nm">' + esc(m.name) + '<small>' +
        (t.length ? esc(t.map(function (x) { return x.emoji + ' ' + x.title; }).join(', ')) : 'heute nichts offen') + '</small></div>' +
        '<span class="tag' + (t.length ? ' gold' : '') + '">' + t.length + ' offen</span></div>';
    }).join('');
    main.innerHTML = '<div class="view">' +
      '<section class="card hello"><div><p class="eyebrow">' + esc(date) + '</p><h1>' + hi + ', ' + esc(first(me.name || (S.profile && S.profile.name))) + '</h1>' +
      '<p class="long">' + (open.length ? (open.length === 1 ? 'Eine Sache steht heute an.' : open.length + ' Dinge stehen heute an.') + (open.some(function (t) { return t.urgent; }) ? ' Einiges davon ist schon länger liegen geblieben.' : '')
        : total ? 'Alles erledigt für heute. Stark!' : 'Heute steht nichts für dich an.') + '</p>' +
      '<p class="short">' + (open.length ? open.length + ' offen' : 'Nichts offen') + ' · ' + (me.points || 0) + ' Punkte diese Woche</p>' +
      '<div class="stats"><span class="stat"><b>' + (me.points || 0) + '</b> Punkte diese Woche</span><span class="stat"><b>' + (me.done || 0) + '</b> erledigt</span></div></div>' +
      '<div class="ring' + (total && !open.length ? ' full' : '') + '" role="img" aria-label="' + doneToday.length + ' von ' + total + ' erledigt"><svg viewBox="0 0 100 100"><circle class="bgc" cx="50" cy="50" r="44"/>' +
      '<circle class="fgc" cx="50" cy="50" r="44" stroke-dasharray="' + C + '" stroke-dashoffset="' + (C * (1 - pct)) + '"/></svg>' +
      '<div class="lbl"><b>' + doneToday.length + '/' + total + '</b><span>erledigt</span></div></div></section>' +
      '<div class="cols"><div>' +
        '<div class="sec-h"><h2>Du bist dran</h2><span>' + open.length + ' offen</span></div>' +
        '<div class="tasks">' + (open.length ? open.map(function (t) { return isDauer(t) ? dutyRow(t) : row(t); }).join('')
          : '<div class="empty slim"><b>✨ Nichts offen</b>' + (S.tasks.length ? '' : 'Leg unter „Aufgaben“ los, z. B. mit einer Vorlage.') + '</div>') + '</div>' +
        (dauer.length ? '<div class="sec-h gap"><h2>Immer möglich</h2><span>so oft wie nötig</span></div><div class="tiles">' + dauer.map(dauerTile).join('') + '</div>' : '') +
        '<div class="gap">' + machinesBox() + '</div>' +
        (doneToday.length ? '<div class="sec-h gap"><h2>Heute erledigt</h2><button class="fold" type="button" data-fold>' + (showDone ? 'Ausblenden' : 'Zeigen (' + doneToday.length + ')') + '</button></div>' +
          (showDone ? '<div class="tasks">' + doneToday.map(doneRow).join('') + '</div>' : '') : '') +
        (soon.length ? sect('soon', 'Demnächst', soon.length + ' in 7 Tagen', '<div class="tasks">' + soon.slice(0, 8).map(function (t) { return row(t); }).join('') + '</div>') : '') +
      '</div><div>' +
        sect('others', S.members.length > 1 ? 'Die anderen · Woche' : 'Diese Woche', 'Punkte', (others ? '<div class="others">' + others + '</div>' : '') + weekBox()) +
      '</div></div></div>';
  }

  function weekBox() {
    var max = Math.max.apply(null, S.members.map(function (m) { return m.points; }).concat([1]));
    return '<div class="rows week">' +
      S.members.slice().sort(function (a, b) { return b.points - a.points; }).map(function (m) {
        return '<div class="row">' + av(m, 'lg') + '<div class="grow"><b>' + esc(m.name) + (m.id === S.me ? ' <span class="muted">(du)</span>' : '') + (isWinner(m.id) ? ' <span title="Haushaltssieger der Woche">👑</span>' : '') + '</b>' +
          '<div class="bar" style="margin-top:6px"><i style="width:' + Math.round(100 * m.points / max) + '%"></i></div></div><span class="pts">' + m.points + '</span></div>';
      }).join('') + '</div><p class="hint" style="margin:10px 0 0">Punkte = Intensität beim Erledigen. Wer Liegengebliebenes übernimmt, bekommt mehr.</p>';
  }

  function isWinner(id) { var w = S.stats && S.stats.winner && S.stats.winner.woche; return !!(w && w.users.indexOf(id) >= 0); }

  // ---------------------------------------------------------------- Maschinen
  function left(ms) {
    var min = Math.max(0, Math.ceil(ms / 60000));
    return min >= 60 ? Math.floor(min / 60) + ":" + String(min % 60).padStart(2, "0") + " h" : min + " min";
  }
  function machineCard(m) {
    var r = m.run, starter = r && member(r.user), where = m.room_id && roomById(m.room_id) ? ' · ' + esc(roomById(m.room_id).name) : '';
    if (!r) return "<button class=\"mach\" type=\"button\" data-mstart=\"" + m.id + "\"><span class=\"em\">" + esc(m.emoji) + "</span><span class=\"nm\">" + esc(m.name) +
      "<small>" + left(m.minutes * 60000) + where + " · antippen zum Starten</small></span><span class=\"go\">Start</span></button>";
    var end = new Date(r.ends_at).getTime(), start = new Date(r.started_at).getTime(), ready = r.status === "ready" || end <= Date.now();
    var pct = ready ? 100 : Math.min(100, Math.round(100 * (Date.now() - start) / Math.max(1, end - start)));
    return "<button class=\"mach " + (ready ? "ready" : "running") + "\" type=\"button\" data-mrun=\"" + m.id + "\" data-ends=\"" + end + "\" data-start=\"" + start + "\">" +
      "<span class=\"em\">" + esc(m.emoji) + "</span><span class=\"nm\">" + esc(m.name) + "<small data-left>" +
      (ready ? "Fertig! Ausräumen" : "noch " + left(end - Date.now()) + " · bis " + new Date(end).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })) +
      (starter && starter.id !== S.me ? " · " + esc(first(starter.name)) : "") + where + "</small><span class=\"bar\"><i style=\"width:" + pct + "%\"></i></span></span>" +
      "<span class=\"go\">" + (ready ? "🎉" : "⏱") + "</span></button>";
  }
  function machinesBox() {
    if (!S.machines || !S.machines.length) return "<div class=\"sec-h\"><h2>Maschinen</h2></div><button class=\"mach add\" type=\"button\" data-mnew>" +
      "<span class=\"em\">⏱</span><span class=\"nm\">Spül- oder Waschmaschine mit Timer<small>Starten, wenn sie läuft; die App meldet sich, wenn sie fertig ist.</small></span><span class=\"go\">+</span></button>";
    return "<div class=\"sec-h\"><h2>Maschinen</h2><span>" + S.machines.filter(function (m) { return m.run; }).length + " aktiv</span></div><div class=\"machs\">" +
      S.machines.map(machineCard).join("") + "</div><div style=\"height:18px\"></div>";
  }
  // Restzeit alle 20 Sekunden nachfuehren; ist eine Maschine fertig, neu laden
  setInterval(function () {
    var due = false;
    document.querySelectorAll(".mach.running[data-ends]").forEach(function (el) {
      var end = +el.dataset.ends, start = +el.dataset.start, l = el.querySelector("[data-left]"), b = el.querySelector(".bar i");
      if (end <= Date.now()) { due = true; return; }
      if (l) l.firstChild.textContent = "noch " + left(end - Date.now()) + " · bis " + new Date(end).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      if (b) b.style.width = Math.round(100 * (Date.now() - start) / Math.max(1, end - start)) + "%";
    });
    if (due && !dlgOpen) load().catch(function () {});
  }, 20000);

  function machineDialog(m) {
    var isNew = !m; m = m || { name: "", emoji: "🧺", minutes: 120 };
    var have = (S.machines || []).map(function (x) { return x.name; });
    openDlg({ eyebrow: "Maschine", title: isNew ? "Maschine hinzufügen" : m.name,
      body: (isNew ? "<div class=\"field\"><span class=\"lb\">Vorschläge</span><div class=\"chips\">" + MACHINES.filter(function (x) { return have.indexOf(x[0]) < 0; }).map(function (x, i) {
          return "<button class=\"chip\" type=\"button\" data-preset=\"" + MACHINES.indexOf(x) + "\">" + x[1] + " " + esc(x[0]) + "</button>"; }).join("") + "</div></div>" : "") +
        "<div class=\"field\"><label for=\"mN\">Name</label><input class=\"inp\" id=\"mN\" maxlength=\"30\" value=\"" + esc(m.name) + "\" placeholder=\"z. B. Waschmaschine\"></div>" +
        "<div class=\"field\"><span class=\"lb\">Symbol</span><div class=\"emojis\" data-emoji>" + MACHINE_EMOJI.map(function (e) { return "<button type=\"button\" class=\"" + (e === m.emoji ? "on" : "") + "\">" + e + "</button>"; }).join("") + "</div></div>" +
        "<div class=\"field\"><label for=\"mM\">Wie lange läuft sie? (Minuten)</label><div class=\"inline\"><input class=\"inp\" id=\"mM\" type=\"number\" min=\"5\" max=\"600\" step=\"5\" value=\"" + m.minutes + "\" style=\"max-width:120px\">" +
        "<span class=\"muted\" id=\"mMh\"></span></div><p class=\"hint\">Grob reicht: Eco-Programme dauern oft 2½ bis 3½ Stunden. Die Zeit gilt für den ganzen Haushalt.</p></div>" +
        ((S.floors || []).length ? "<div class=\"field\"><label for=\"mR\">Wo steht sie?</label><select class=\"inp\" id=\"mR\"><option value=\"\">Kein bestimmter Ort</option>" +
          S.floors.slice().reverse().map(function (f) { return "<optgroup label=\"" + esc(f.name) + "\">" + f.rooms.map(function (r) {
            return "<option value=\"" + r.id + "\"" + (m.room_id === r.id ? " selected" : "") + ">" + esc(r.emoji + " " + r.name) + "</option>"; }).join("") + "</optgroup>"; }).join("") + "</select></div>" : "") +
        machineTasksHtml(m),
      foot: (isNew ? "" : "<button class=\"btn danger left\" type=\"button\" data-del>Löschen</button>") + "<button class=\"btn ghost\" type=\"button\" data-close>Abbrechen</button><button class=\"btn\" type=\"button\" data-submit>Speichern</button>",
      init: function (b) {
        var hrs = function () { var v = +$("mM").value || 0; $("mMh").textContent = v >= 60 ? "= " + left(v * 60000) : ""; };
        hrs(); $("mM").addEventListener("input", hrs);
        b.addEventListener("click", function (e) {
          var em = e.target.closest("[data-emoji] button"); if (em) em.parentNode.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === em); });
          var p = e.target.closest("[data-preset]");
          if (p) { var x = MACHINES[+p.dataset.preset]; $("mN").value = x[0]; $("mM").value = x[2]; hrs();
            b.querySelectorAll("[data-emoji] button").forEach(function (y) { y.classList.toggle("on", y.textContent === x[1]); }); }
        });
        var del = $("dlgFoot").querySelector("[data-del]");
        if (del) del.onclick = function () { confirmDlg(m.name + " löschen?", "Die Zähler dieser Maschine gehen dabei verloren.", "Löschen", function () {
          return act(function () { return Api.rpc("hh_machine_delete", { p_id: m.id }); }, "Maschine gelöscht"); }); };
      },
      submit: async function (b) {
        var name = $("mN").value.trim(), min = Math.round(+$("mM").value);
        if (!name) throw userErr("Bitte einen Namen eingeben.");
        if (!(min >= 5 && min <= 600)) throw userErr("Bitte eine Dauer zwischen 5 und 600 Minuten eingeben.");
        var mid = await Api.rpc("hh_machine_save", { p_household: S.household, p_id: isNew ? null : m.id, p_name: name, p_emoji: (b.querySelector("[data-emoji] .on") || {}).textContent || "🧺", p_minutes: min, p_room: $("mR") ? $("mR").value || null : m.room_id || null });
        // 0 = dauernd (mehrmals taeglich, supabase/haushalt_dauer.sql)
        var st = $("mStart").checked ? ($("mDauer").checked ? 0 : Math.max(1, Math.min(60, parseInt($("mStartN").value, 10) || 1))) : null, ul = $("mUnload").checked;
        if (st !== null || ul || m.start_task || m.unload_task) await Api.rpc("hh_machine_tasks", { p_machine: mid || m.id, p_start_days: st, p_unload: ul });
        closeDlg(); await load(); toast(isNew ? name + " hinzugefügt. Antippen startet den Timer." : "Gespeichert");
      } });
  }
  // Aufgaben zur Maschine: anstellen im Rhythmus, ausraeumen wenn fertig
  function machineTasksHtml(m) {
    var st = m.start_task, ul = m.unload_task;
    return '<div class="field"><span class="lb">Als Aufgabe</span>' +
      '<label class="check-l"><input type="checkbox" id="mStart"' + (st ? ' checked' : '') + '> Anstellen, alle <input class="inp" id="mStartN" type="number" min="1" max="60" value="' +
        (st ? st.freq_n : 3) + '" style="width:72px" aria-label="Alle wie viele Tage"> Tage</label>' +
      '<label class="check-l sub"><input type="checkbox" id="mDauer"' + (st && st.freq_unit === 'dauer' ? ' checked' : '') + '> Dauernd: mehrmals am Tag, alle dürfen starten</label>' +
      '<label class="check-l"><input type="checkbox" id="mUnload"' + (ul ? ' checked' : '') + '> Ausräumen, sobald sie fertig ist</label>' +
      '<p class="hint">Starten hakt „Anstellen“ ab und macht „Ausräumen“ fällig. Wer es macht (abwechselnd, fest oder nach Plan), stellst du danach in der Aufgabe ein.</p></div>';
  }
  async function machineStart(m) {
    await act(function () { return Api.rpc("hh_machine_start", { p_machine: m.id }); },
      m.emoji + " " + m.name + " läuft · fertig gegen " + new Date(Date.now() + m.minutes * 60000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }));
  }
  function runDialog(m) {
    var r = m.run, end = new Date(r.ends_at), ready = r.status === "ready" || end <= new Date(), st = member(r.user);
    openDlg({ eyebrow: "Maschine", title: m.emoji + " " + m.name,
      body: "<div class=\"rows\"><div class=\"row\"><span class=\"av lg\">" + (ready ? "🎉" : "⏱") + "</span><div class=\"grow\"><b>" + (ready ? "Fertig" : "Läuft noch " + left(end - new Date())) + "</b><small>" +
        "Gestartet " + new Date(r.started_at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + (st ? " von " + esc(first(st.name)) : "") +
        " · " + (ready ? "fertig seit " : "fertig um ") + end.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + "</small></div></div></div>" +
        (NATIVE && r.user === S.me && S.settings.machine_notify ? "<p class=\"hint\">Die App meldet sich, wenn die Zeit um ist.</p>" : ""),
      foot: "<button class=\"btn ghost left\" type=\"button\" data-cancel>" + (ready ? "Nicht zählen" : "Abbrechen") + "</button><button class=\"btn ghost\" type=\"button\" data-edit>Dauer ändern</button>" +
        "<button class=\"btn\" type=\"button\" data-submit>" + (ready ? "Ausgeräumt" : "Schon fertig") + "</button>",
      init: function () {
        var f = $("dlgFoot");
        f.querySelector("[data-cancel]").onclick = function () { closeDlg(); act(function () { return Api.rpc("hh_machine_finish", { p_run: r.id, p_cancel: true }); }, "Abgebrochen, zählt nicht"); };
        f.querySelector("[data-edit]").onclick = function () { machineDialog(m); };
      },
      submit: async function () { await Api.rpc("hh_machine_finish", { p_run: r.id, p_cancel: false }); closeDlg(); await load(); toast(m.emoji + " " + m.name + " ausgeräumt ✓"); } });
  }

  // ---------------------------------------------------------------- Statistik
  function statsBox() {
    var st = S.stats; if (!st) return "";
    var P = [["tag", "Heute"], ["woche", "Woche"], ["monat", "Monat"], ["jahr", "Jahr"]];
    var line = function (label, c, em) {
      return "<tr><th>" + (em ? "<span class=\"em\">" + esc(em) + "</span>" : "") + esc(label) + "</th>" + P.map(function (p) { return "<td>" + (c[p[0]] || 0) + "</td>"; }).join("") + "</tr>";
    };
    var w = st.winner, crown = function (x, label) {
      if (!x) return "";
      var names = x.users.map(function (id) { var m = member(id); return m ? first(m.name) : null; }).filter(Boolean);
      return "<div class=\"winner\"><span class=\"cr\">🏆</span><div><small>" + label + "</small><b>" + esc(names.join(" & ")) + "</b><span>" + x.points + (x.points === 1 ? " Punkt" : " Punkte") + (names.length > 1 ? " · Gleichstand" : "") + "</span></div></div>";
    };
    return "<div class=\"sec-h\" style=\"margin-top:22px\"><h2>Statistik</h2><span>erledigt</span></div>" +
      (w && (w.woche || w.monat) ? "<div class=\"winners\">" + crown(w.woche, "Haushaltssieger der Woche") + crown(w.monat, "Sieger im Monat") + "</div>" : "") +
      "<div class=\"card stat-t\"><table><thead><tr><th></th>" + P.map(function (p) { return "<th>" + p[1] + "</th>"; }).join("") + "</tr></thead><tbody>" +
      line("Aufgaben, alle", st.tasks.alle) + line("Aufgaben, du", st.tasks.ich) +
      st.machines.map(function (m) { return line(m.name, m.alle, m.emoji); }).join("") +
      "</tbody></table></div>" +
      (st.machines.length ? "<p class=\"hint\" style=\"margin:8px 0 0\">Maschinen zählen, wenn sie gestartet und nicht abgebrochen wurden.</p>" : "");
  }

  function renderTasks() {
    var areas = [];
    S.tasks.forEach(function (t) { var a = t.area || ''; if (areas.indexOf(a) < 0) areas.push(a); });
    areas.sort(function (a, b) { return !a - !b || a.localeCompare(b, 'de'); });
    var list = S.tasks.filter(function (t) { return filter === 'alle' || (filter === 'meine' ? mine(t) : (t.area || '') === filter.slice(2)); });
    var by = {};
    list.forEach(function (t) { (by[t.area || ''] = by[t.area || ''] || []).push(t); });
    main.innerHTML = '<div class="view"><div class="toolbar"><div class="chips" id="chips">' +
      [['alle', 'Alle'], ['meine', 'Meine']].concat(areas.filter(Boolean).map(function (a) { return ['a:' + a, a]; })).map(function (c) {
        return '<button class="chip' + (filter === c[0] ? ' on' : '') + '" type="button" data-f="' + esc(c[0]) + '">' + esc(c[1]) + '</button>';
      }).join('') + '</div><button class="btn ghost small" type="button" data-tpl>Vorlagen</button></div>' +
      (list.length ? areas.filter(function (a) { return by[a]; }).map(function (a) {
        return '<section class="area"><div class="sec-h"><h2>' + esc(a || 'Ohne Bereich') + '</h2><span>' + by[a].length + '</span></div><div class="tasks">' +
          by[a].sort(rank).map(function (t) { return row(t, { area: false }); }).join('') + '</div></section>';
      }).join('') : '<div class="empty"><span class="em">📋</span><b>' + (S.tasks.length ? 'Keine passenden Aufgaben' : 'Noch keine Aufgaben') + '</b>' +
        (S.tasks.length ? 'Anderen Filter wählen.' : 'Leg die erste an oder nimm eine Vorlage.') + '<p style="margin:14px 0 0"><button class="btn" type="button" data-tpl>Vorlagen ansehen</button></p></div>') +
      waitingBox() +
      '</div><button class="btn fab" type="button" data-new>+ Neue Aufgabe</button>';
  }
  // Ausraeum-Aufgaben, die auf ihre Maschine warten (werden beim Starten faellig)
  function waitingBox() {
    var w = (S.waiting || []).filter(function (t) { return filter === 'alle' || (filter === 'meine' ? mine(t) || t.mode === 'plan' : (t.area || '') === filter.slice(2)); });
    if (!w.length) return '';
    return '<section class="area"><div class="sec-h"><h2>Wartet auf die Maschine</h2><span>' + w.length + '</span></div><div class="tasks">' + w.map(function (t) {
      var m = machineOf(t);
      return '<div class="task waiting" data-t="' + t.id + '"><span class="check wait" aria-hidden="true">⏸</span>' +
        '<div class="t-main" data-wedit="' + t.id + '"><div class="t-title"><span class="em" aria-hidden="true">' + hhSymbol(t.emoji) + '</span><span>' + esc(t.title) + '</span></div>' +
        '<div class="t-meta"><span>fällig, sobald ' + esc(m ? m.name : 'die Maschine') + ' läuft</span>' + who(t) + '</div></div>' +
        '<div class="t-side"><button class="icon-btn more" type="button" data-wedit="' + t.id + '" aria-label="' + esc(t.title) + ' bearbeiten">⋯</button></div></div>';
    }).join('') + '</div></section>';
  }

  function renderHouse() {
    var h = house(), owner = h.role === 'owner';
    var names = function (ids) { return ids.map(function (id) { var m = member(id); return m ? first(m.name) : null; }).filter(Boolean).join(', ') || 'noch niemand'; };
    main.innerHTML = '<div class="view">' +
      '<section class="card hh-card"><span class="big" aria-hidden="true">' + esc(h.emoji) + '</span><div><p class="eyebrow">Haushalt</p><h1>' + esc(h.name) + '</h1>' +
        '<span class="muted">' + S.members.length + (S.members.length === 1 ? ' Person' : ' Personen') + ' · ' + S.tasks.length + ' Aufgaben</span></div>' +
        '<div class="acts"><button class="btn ghost" type="button" data-edit-house>Bearbeiten</button><button class="btn" type="button" data-invite>Jemanden einladen</button></div></section>' +
      calBox() +
      planBox() +
      '<div class="grid2"><div>' +
        '<div class="sec-h"><h2>Mitglieder</h2><span>' + S.members.length + '</span></div><div class="rows">' + S.members.map(function (m) {
          return '<div class="row' + (owner && m.id !== S.me ? ' click" data-member="' + m.id : '') + '">' + av(m, 'lg') + '<div class="grow"><b>' + esc(m.name) + (m.id === S.me ? ' <span class="muted">(du)</span>' : '') + '</b>' +
            '<small>' + (m.role === 'owner' ? 'Verwaltet den Haushalt' : 'Mitglied') + ' · ' + m.done + ' erledigt diese Woche</small></div><span class="pts">' + m.points + ' P</span></div>';
        }).join('') + '</div>' +
        '<div class="sec-h" style="margin-top:22px"><h2>Gruppen</h2><button class="fold" type="button" data-group="">+ Neue Gruppe</button></div><div class="rows">' +
        (S.groups.length ? S.groups.map(function (g) {
          return '<div class="row click" data-group="' + g.id + '"><span class="av lg">' + esc(g.emoji) + '</span><div class="grow"><b>' + esc(g.name) + '</b><small>' + esc(names(g.members)) + '</small></div><span class="muted">›</span></div>';
        }).join('') : '<p class="hint" style="margin:0">Teilt den Haushalt auf, z. B. „Kinder“ oder „WG oben“. Aufgaben lassen sich dann nur innerhalb einer Gruppe abwechseln.</p>') + '</div>' +
        weekBox() +
      '</div><div>' +
        '<div class="sec-h"><h2>Erinnerungen und App</h2></div><div class="rows">' +
          '<div class="row click" data-settings><span class="av lg">⏰</span><div class="grow"><b>Morgens um ' + esc(S.settings.remind_at) + '</b><small>' +
            (S.settings.evening ? 'Abends um 19 Uhr an Offenes erinnern' : 'Keine Erinnerung am Abend') + ' · in der Android-App</small></div><span class="muted">›</span></div>' +
          '<div class="row click" data-houses><span class="av lg">🏘️</span><div class="grow"><b>Meine Haushalte</b><small>' + S.households.length + ' · wechseln, neu anlegen, beitreten</small></div><span class="muted">›</span></div>' +
        '</div>' +
        '<div class="sec-h" style="margin-top:22px"><h2>Ansichten</h2></div><div class="rows">' +
          '<div class="row click" data-views><span class="av lg">📺</span><div class="grow"><b>Wohnzimmer-Ansicht</b><small>Tablet an der Wand: Offenes, Maschinen und Punkte groß, nur lesen</small></div><span class="muted">›</span></div>' +
        '</div>' +
        '<div class="sec-h" style="margin-top:22px"><h2>Maschinen</h2><button class="fold" type="button" data-mnew>+ Maschine</button></div><div class="rows">' +
        (S.machines.length ? S.machines.map(function (m) {
          return '<div class="row click" data-medit="' + m.id + '"><span class="av lg">' + esc(m.emoji) + '</span><div class="grow"><b>' + esc(m.name) + '</b><small>' + left(m.minutes * 60000) + (m.run ? ' · läuft gerade' : '') + '</small></div><span class="muted">›</span></div>';
        }).join('') : '<p class="hint" style="margin:0">Spül- und Waschmaschine mit Timer: starten, wenn sie läuft, und sehen, wann sie fertig ist. Jeder Durchgang wird gezählt.</p>') + '</div>' +
        statsBox() +
        '<div class="sec-h" style="margin-top:22px"><h2>Verlauf</h2><span>zuletzt</span></div><div class="log">' +
        (S.log.length ? S.log.slice(0, 20).map(function (l) {
          var m = member(l.user), d = new Date(l.at);
          return '<div><time>' + d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + '</time>' +
            '<span>' + esc(m ? first(m.name) : 'Jemand') + ' ' + (l.kind === 'snooze' ? 'hat verschoben: ' : '') + esc((l.emoji || '') + ' ' + (l.title || 'gelöschte Aufgabe')) + '</span>' +
            (l.kind === 'done' ? '<span class="p">+' + l.points + '</span>' : '') + '</div>';
        }).join('') : '<p class="hint" style="margin:6px 0 0">Noch nichts erledigt.</p>') + '</div>' +
        '<p style="margin-top:22px"><button class="btn danger small" type="button" data-leave>Haushalt verlassen</button></p>' +
      '</div></div></div>';
  }

  // Gemeinsamer Kalender: Vorschlag (Gruppe anlegen), Einladung annehmen oder Link zur Gruppe
  function calBox() {
    var c = S.calendar, h = house(); if (!c) return '';
    if (c.group && c.status === 'member') return '<a class="row link cal-row" href="../gruppen/?gruppe=' + esc(c.group) + '"><span class="av lg">📅</span><div class="grow"><b>Gemeinsamer Kalender</b>' +
      '<small>' + esc(c.group_name || h.name) + ' · kommende Aufgaben und eure Geburtstage</small></div><span class="muted">›</span></a>';
    if (c.hint_off) return '<p class="hint cal-off"><button class="fold" type="button" data-cal-show>📅 Gemeinsamen Kalender wieder vorschlagen</button></p>';
    if (!c.group && c.members < 2) return '';
    var inv = c.group && c.status === 'invited';
    return '<section class="card hh-card cal-card"><span class="big" aria-hidden="true">📅</span><div><p class="eyebrow">' + (inv ? 'Einladung' : 'Vorschlag') + '</p><h2>Gemeinsamer Kalender</h2>' +
      '<p class="muted">' + (c.group ? 'Für „' + esc(h.name) + '“ gibt es eine Gruppe im Gruppen-Kalender' + (inv ? ' und du bist eingeladen' : '') + '. ' : 'Eine Gruppe im Gruppen-Kalender für alle aus „' + esc(h.name) + '“. ') +
      'Darin stehen die kommenden Aufgaben mit der Person, die dran ist, und eure Geburtstage.' + (c.group ? '' : ' Die anderen werden eingeladen und entscheiden selbst.') + '</p></div>' +
      '<div class="acts"><button class="btn ghost" type="button" data-cal-no>Nein danke</button><button class="btn" type="button" data-cal-make>' +
      (inv ? 'Annehmen' : c.group ? 'Beitreten' : 'Gruppe anlegen') + '</button></div></section>';
  }
  async function calJoin(btn) {
    var had = S.calendar && S.calendar.group;
    btn.disabled = true;
    try { await act(function () { return Api.rpc('hh_calendar_group', { p_household: S.household }); },
      had ? 'Du bist jetzt in der Kalender-Gruppe' : 'Kalender-Gruppe angelegt · die anderen sind eingeladen'); }
    finally { btn.disabled = false; }
  }

  function renderWelcome() {
    main.innerHTML = '<section class="card gate"><p class="eyebrow">Haushalt</p><h1>Willkommen' + (S.profile ? ', ' + esc(first(S.profile.name)) : '') + '</h1>' +
      '<p>Leg deinen Haushalt an und lade die anderen ein, oder tritt mit einem Code bei, den du bekommen hast.</p>' +
      '<p><button class="btn" type="button" data-new-house>Haushalt anlegen</button></p><p><button class="btn ghost" type="button" data-join>Mit Code beitreten</button></p>' +
      '<ul class="feat"><li>Aufgaben mit Rhythmus: täglich, wöchentlich an festen Tagen, monatlich</li><li>Abwechselnd verteilt, fest oder „wer Zeit hat“</li>' +
      '<li>Bleibt etwas liegen, steigt die Intensität von selbst</li><li>Spül- und Waschmaschine mit Timer, Zähler und Haushaltssieger</li><li>Etagenplan: Räume zusammenschieben, Etagen raumweise abhaken</li><li>Tagesansicht, Widget und Erinnerungen in der Android-App</li></ul></section>';
  }

  function renderGate() {
    header();
    main.innerHTML = '<form class="card gate" id="login" novalidate><p class="eyebrow">Skeison · Haushalt</p><h1>Gemeinsam den Haushalt schaffen</h1>' +
      '<p>Melde dich mit deinem Skeison-Konto an, demselben wie bei der Wunschliste.</p>' +
      '<div class="field"><label for="em">E-Mail</label><input class="inp" id="em" type="email" autocomplete="username" required></div>' +
      '<div class="field"><label for="pw">Passwort</label><input class="inp" id="pw" type="password" autocomplete="current-password" required></div>' +
      '<button class="btn" type="submit">Anmelden</button>' +
      '<p class="alt">Noch kein Konto? <a href="../wunschliste/?registrieren&zurueck=haushalt/">Konto erstellen</a> · <a href="../wunschliste/?login">Passwort vergessen</a></p>' +
      '<ul class="feat"><li>Daily Doings: was heute für dich ansteht</li><li>Aufgaben wechseln sich zwischen euch ab</li><li>Erinnerungen und Widget in der App</li></ul></form>';
    $('login').addEventListener('submit', async function (e) {
      e.preventDefault();
      var b = this.querySelector('button'), old = this.querySelector('.err'); if (old) old.remove();
      b.disabled = true;
      try { await Api.signIn($('em').value.trim(), $('pw').value); }
      catch (x) { b.insertAdjacentHTML('beforebegin', '<p class="err">' + errText(x) + '</p>'); }
      finally { b.disabled = false; }
    });
  }

  // ---------------------------------------------------------------- Fenster: Aufgabe
  function seg(name, items, val) {
    return '<div class="seg' + (name === 'effort' ? ' eff' : '') + '" data-seg="' + name + '">' + items.map(function (x) {
      return '<button type="button" data-val="' + esc(x[0]) + '" class="' + (String(val) === String(x[0]) ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>';
  }
  function segVal(body, name) { var b = body.querySelector('[data-seg="' + name + '"] .on'); return b ? b.dataset.val : null; }

  // Kreis einer Aufgabe in der eigenen Reihenfolge (rot_order zuerst, dann nach Beitritt), wie private.hh_pool
  function orderedCircle(gid, order) {
    var g = gid && group(gid), c = S.members.filter(function (m) { return !g || g.members.indexOf(m.id) >= 0; });
    order = order || [];
    return c.map(function (m, i) { return { m: m, k: order.indexOf(m.id) >= 0 ? order.indexOf(m.id) : 1000 + i }; })
      .sort(function (a, b) { return a.k - b.k; }).map(function (x) { return x.m; });
  }
  function slotRow(s) {
    return '<div class="slot" data-slot><div class="days" data-sdays>' + DAYS.map(function (d, i) {
        return '<button type="button" data-i="' + i + '" class="' + (s.weekdays & (1 << i) ? 'on' : '') + '">' + d + '</button>'; }).join('') + '</div>' +
      '<div class="slot-who"><select class="inp" data-suser aria-label="Wer an diesen Tagen?"><option value="">🔁 Abwechselnd (wöchentlich)</option>' +
      S.members.map(function (m) { return '<option value="' + m.id + '"' + (s.user === m.id ? ' selected' : '') + '>' + esc(m.avatar + ' ' + m.name) + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="icon-btn" data-srm aria-label="Diese Tage entfernen">✕</button></div></div>';
  }

  function taskDialog(t, tpl, pre, asDauer) {
    var isNew = !t;
    t = t || { title: '', emoji: '🧹', area: '', note: '', effort: 2, freq_unit: 'woche', freq_n: 1, weekdays: 0, mode: 'rotation', group_id: null, assignee: S.me,
      floor_id: null, room_id: null, split: false, rot_order: [], rot_every: 'done', rot_n: 1, slots: [] };
    if (pre) Object.keys(pre).forEach(function (k) { t[k] = pre[k]; });
    var fl = S.floors || [], place = t.room_id ? 'r:' + t.room_id : t.floor_id ? 'f:' + t.floor_id : t.split ? 'all' : '';
    if (tpl) { t.title = tpl[0]; t.emoji = tpl[1]; t.area = tpl[2]; t.freq_unit = tpl[3]; t.freq_n = tpl[4]; t.effort = tpl[5]; t.mode = tpl[6]; }
    var areas = []; S.tasks.forEach(function (x) { if (x.area && areas.indexOf(x.area) < 0) areas.push(x.area); });
    ['Küche', 'Bad', 'Wohnung', 'Wäsche', 'Einkauf', 'Garten'].forEach(function (a) { if (areas.indexOf(a) < 0) areas.push(a); });
    var due = isNew ? S.today : t.next_due;
    var mach = machineOf(t), unload = t.machine_kind === 'unload' && mach;
    var slots = t.slots && t.slots.length ? t.slots : [{ weekdays: 1 | 4 | 16, user: S.me }, { weekdays: 2 | 8, user: null }];
    // "Wer faengt an?" gilt ab dem Termin im Fenster: Rotation = wer jetzt dran ist; Plan = wer in dieser Woche abwechselnd dran ist
    var rotStarter = t.assignee;
    if (t.mode === 'plan' && t.rot_first && t.rot_start) {
      var c0 = orderedCircle(t.group_id, t.rot_order), i0 = c0.map(function (m) { return m.id; }).indexOf(t.rot_first);
      var wk = function (d) { var x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x; };
      var k = Math.round((wk(due) - wk(t.rot_start)) / 864e5 / 7);
      if (c0.length) rotStarter = c0[(((Math.max(0, i0) + k) % c0.length) + c0.length) % c0.length].id;
    }
    // Aus der Rotation herausgenommen (Feedback 11.12., supabase/haushalt_rotation_auswahl.sql): wer im Kreis ist, aber
    // nicht in "pool" (der Kreis ohne die Herausgenommenen). Ohne das SQL ist pool vollstaendig, also niemand.
    var skip = !isNew && t.mode === 'rotation' && t.pool ? orderedCircle(t.group_id, t.rot_order).map(function (m) { return m.id; })
      .filter(function (id) { return t.pool.indexOf(id) < 0; }) : [];
    var skip0 = skip.join(',');
    if (asDauer) { t.freq_unit = 'dauer'; t.mode = 'frei'; t.effort = 1; }
    var duty0 = t.duty ? t.duty : t.id && t.freq_unit === 'dauer' ? 'none' : 'rotation';
    openDlg({ eyebrow: isNew ? 'Neue Aufgabe' : 'Aufgabe bearbeiten', title: isNew ? (t.title || 'Neue Aufgabe') : t.title,
      body: (mach ? '<div class="row mach-link"><span class="av lg">' + esc(mach.emoji) + '</span><div class="grow"><b>Gehört zur Maschine „' + esc(mach.name) + '“</b><small>' +
          (unload ? 'Wird fällig, sobald die Maschine gestartet wurde, am Tag, an dem sie fertig ist. Abhaken beendet den Timer.' : 'Wird automatisch abgehakt, wenn jemand die Maschine startet.') + '</small></div></div>' : '') +
        '<div class="field"><label for="fT">Was ist zu tun?</label><input class="inp" id="fT" maxlength="60" value="' + esc(t.title) + '" placeholder="z. B. Bad putzen" autofocus></div>' +
        '<div class="field"><span class="lb">Symbol</span><div class="emojis" data-emoji>' + TASK_EMOJI.map(function (e) { return '<button type="button" data-e="' + e + '" class="' + (e === t.emoji ? 'on' : '') + '">' + hhSymbol(e) + '</button>'; }).join('') + '</div></div>' +
        '<div class="field"><label for="fA">Bereich</label><input class="inp" id="fA" maxlength="30" list="areas" value="' + esc(t.area) + '" placeholder="z. B. Küche"><datalist id="areas">' +
          areas.map(function (a) { return '<option value="' + esc(a) + '">'; }).join('') + '</datalist></div>' +
        (fl.length ? '<div class="field"><label for="fP">Ort im Etagenplan</label><select class="inp" id="fP"><option value="">Kein bestimmter Ort</option>' +
          '<option value="all"' + (place === 'all' ? ' selected' : '') + '>🏠 Ganzes Haus (alle Räume)</option>' + fl.slice().reverse().map(function (f) {
            return '<optgroup label="' + esc(f.emoji + ' ' + f.name) + '"><option value="f:' + f.id + '"' + (place === 'f:' + f.id ? ' selected' : '') + '>Ganze Etage: ' + esc(f.name) + '</option>' +
              f.rooms.map(function (r) { return '<option value="r:' + r.id + '"' + (place === 'r:' + r.id ? ' selected' : '') + '>' + esc(r.emoji + ' ' + r.name) + '</option>'; }).join('') + '</optgroup>';
          }).join('') + '</select>' +
          '<label class="check-l" id="fSplitL"><input type="checkbox" id="fSplit"' + (t.split || place === '' ? ' checked' : '') + '> Raum für Raum abhaken (Pause zwischendurch möglich)</label></div>' : '') +
        '<div id="fFreq"' + (unload ? ' hidden' : '') + '><div class="field"><span class="lb">Wie oft?</span>' + seg('unit', [['tag', 'Täglich'], ['woche', 'Wöchentlich'], ['monat', 'Monatlich'], ['einmal', 'Einmalig']].concat(mach ? [] : [['dauer', 'Dauernd']]), t.freq_unit) + '</div>' +
        '<p class="hint" id="fDauerHint" hidden>Alle können sie jederzeit abhaken, so oft es nötig ist. Jeder Durchgang gibt Punkte.</p>' +
        '<div class="field" id="fDutyWrap" hidden><span class="lb">Wer muss mindestens einmal?</span>' + seg('duty', [['rotation', '🔁 Reihum'], ['fest', '👤 Feste Person'], ['none', 'Niemand']], duty0) + '</div>' +
        '<div class="field" id="fDutyDaysWrap" hidden><span class="lb">Wie oft ist das Pflicht?</span>' + seg('dutydays', [[1, 'täglich'], [2, 'alle 2 Tage'], [7, 'wöchentlich']], t.duty_days || 1) + '</div>' +
        '<div class="field" id="fDutyWhoWrap" hidden><span class="lb">Wer hat die Pflicht?</span><div class="people" data-duser>' + S.members.map(function (m) {
          return '<button type="button" data-id="' + m.id + '" class="' + (t.duty_user === m.id ? 'on' : '') + '">' + av(m) + esc(first(m.name)) + '</button>'; }).join('') + '</div></div>' +
        '<div class="field" id="fNWrap"><label for="fN">Abstand</label><div class="inline">alle <input class="inp" id="fN" type="number" min="1" max="365" value="' + t.freq_n + '" style="width:90px"> <span id="fNUnit"></span></div></div>' +
        '<div class="field" id="fDaysWrap"><span class="lb">An festen Tagen (optional)</span><div class="days" data-days>' + DAYS.map(function (d, i) {
          return '<button type="button" data-i="' + i + '" class="' + (t.weekdays & (1 << i) ? 'on' : '') + '">' + d + '</button>'; }).join('') + '</div></div>' +
        '<p class="hint" id="fDaysHint">Ohne feste Tage zählt der Abstand ab dem Erledigen.</p></div>' +
        '<div class="field"><span class="lb">Intensität</span>' + seg('effort', [[1, 'Wenig<small>5 Minuten</small>'], [2, 'Mittel<small>bis 30 Minuten</small>'], [3, 'Hoch<small>länger</small>']], t.effort) + '</div>' +
        '<p class="hint">Bleibt die Aufgabe liegen, steigt die Intensität von selbst (höchstens bis „Hoch“).</p>' +
        '<div class="field" id="fModeWrap"><span class="lb">Wer macht es?</span>' + seg('mode', [['rotation', '🔁 Abwechselnd'], ['fest', '👤 Immer gleich'], ['frei', '🙋 Wer Zeit hat']]
          .concat(unload ? [] : [['plan', '📅 Nach Plan']]), t.mode) + '</div>' +
        '<div class="field" id="fGroupWrap"><span class="lb">Unter wem?</span><div class="people" data-group><button type="button" data-id="" class="' + (!t.group_id ? 'on' : '') + '">🏠 Alle im Haushalt</button>' +
          S.groups.map(function (g) { return '<button type="button" data-id="' + g.id + '" class="' + (t.group_id === g.id ? 'on' : '') + '">' + esc(g.emoji + ' ' + g.name) + '</button>'; }).join('') + '</div></div>' +
        // Plan: Tage und Personen
        '<div class="field" id="fPlanWrap"><span class="lb">Wer an welchen Tagen?</span><div class="slots" data-slots>' + slots.map(slotRow).join('') + '</div>' +
          '<button type="button" class="btn ghost small" data-sadd>+ Weitere Tage</button>' +
          '<p class="hint">Jeder Tag gehört zu einer Zeile. „Abwechselnd“ wechselt jede Woche; beide Tage eines Wochenendes macht dieselbe Person.</p></div>' +
        // Rotation: Reihenfolge und Wechsel
        '<div class="field" id="fOrderWrap"><span class="lb">Reihenfolge</span><ol class="order" data-order></ol>' +
          '<ul class="order order-out" data-order-out hidden></ul>' +
          '<p class="hint" style="margin:6px 0 0">Ziehen (⠿) oder mit ↑ ↓ verschieben. Mit ✕ macht jemand bei dieser Aufgabe nicht mit.</p></div>' +
        '<div class="field" id="fEveryWrap"><span class="lb">Wann ist die nächste Person dran?</span>' +
          seg('every', [['done', 'Nach jedem Erledigen'], ['tage', 'Nach Tagen'], ['wochen', 'Nach Wochen']], t.rot_every || 'done') +
          '<div class="inline" id="fRotNWrap" style="margin-top:8px">Wechsel alle <input class="inp" id="fRotN" type="number" min="1" max="52" value="' + (t.rot_n || 1) + '" style="width:80px"> <span id="fRotNUnit"></span></div></div>' +
        '<div class="field" id="fWhoWrap"><span class="lb" id="fWhoLb">Wer?</span><div class="people" data-who>' + S.members.map(function (m) {
          return '<button type="button" data-id="' + m.id + '" class="' + ((t.mode === 'rotation' || t.mode === 'plan' ? rotStarter : t.assignee) === m.id ? 'on' : '') + '">' + av(m) + esc(first(m.name)) + '</button>'; }).join('') + '</div></div>' +
        '<p class="hint" id="fRotHint"></p>' +
        '<div class="field" id="fDWrap"' + (unload ? ' hidden' : '') + '><label for="fD">' + (isNew ? 'Erstes Mal fällig' : 'Nächstes Mal fällig') + '</label><input class="inp" id="fD" type="date" value="' + esc(due) + '"></div>' +
        '<div class="field"><label for="fNote">Notiz</label><textarea class="inp" id="fNote" maxlength="200" placeholder="z. B. Spiegel nicht vergessen">' + esc(t.note) + '</textarea></div>',
      foot: (isNew ? '' : '<button class="btn danger left" type="button" data-del>Löschen</button>') + '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>' + (isNew ? 'Anlegen' : 'Speichern') + '</button>',
      init: function (b) {
        var order = (t.rot_order || []).slice();
        function active() { return orderedCircle(gid(), order).filter(function (m) { return skip.indexOf(m.id) < 0; }); }
        function gid() { var x = (b.querySelector('[data-group] .on') || {}).dataset; return x ? x.id : ''; }
        function curOrder() { return Array.prototype.map.call(b.querySelectorAll('[data-order] li'), function (li) { return li.dataset.id; }); }
        function paintOrder() {
          var list = active(), out = orderedCircle(gid(), order).filter(function (m) { return skip.indexOf(m.id) >= 0; });
          b.querySelector('[data-order]').innerHTML = list.map(function (m, i) {
            return '<li data-id="' + m.id + '"><span class="grip" aria-hidden="true">⠿</span><span class="nr">' + (i + 1) + '</span>' + av(m) + '<span class="nm">' + esc(m.name) + '</span>' +
              '<button type="button" class="icon-btn" data-up aria-label="' + esc(first(m.name)) + ' nach oben"' + (i ? '' : ' disabled') + '>↑</button>' +
              '<button type="button" class="icon-btn" data-dn aria-label="' + esc(first(m.name)) + ' nach unten"' + (i < list.length - 1 ? '' : ' disabled') + '>↓</button>' +
              '<button type="button" class="icon-btn" data-skip title="Aus dieser Rotation nehmen" aria-label="' + esc(first(m.name)) + ' aus dieser Rotation nehmen"' + (list.length > 1 ? '' : ' disabled') + '>✕</button></li>';
          }).join('');
          b.querySelector('[data-order-out]').innerHTML = out.map(function (m) {
            return '<li data-id="' + m.id + '">' + av(m) + '<span class="nm">' + esc(m.name) + '<small>macht hier nicht mit</small></span>' +
              '<button type="button" class="btn ghost small" data-unskip aria-label="' + esc(first(m.name)) + ' wieder in die Rotation nehmen">↺ Wieder rein</button></li>';
          }).join('');
          b.querySelector('[data-order-out]').hidden = !out.length;
        }
        function sync() {
          var unit = segVal(b, 'unit'), every = segVal(b, 'every');
          // dauernd: immer "wer Zeit hat", ohne Abstand, Tage und Termin
          if (unit === 'dauer' && segVal(b, 'mode') !== 'frei') b.querySelectorAll('[data-seg="mode"] button').forEach(function (x) { x.classList.toggle('on', x.dataset.val === 'frei'); });
          var mode = segVal(b, 'mode');
          var dv = segVal(b, 'duty'), dauernd = unit === 'dauer' && !unload;
          $('fDutyWrap').hidden = !dauernd; $('fDutyDaysWrap').hidden = !dauernd || dv === 'none'; $('fDutyWhoWrap').hidden = !dauernd || dv !== 'fest';
          $('fModeWrap').hidden = unit === 'dauer'; $('fDauerHint').hidden = unit !== 'dauer'; $('fDWrap').hidden = unload || unit === 'dauer';
          var plan = mode === 'plan', rot = mode === 'rotation';
          if (!unload) $('fFreq').hidden = plan;
          $('fNWrap').hidden = unit === 'einmal' || unit === 'dauer';
          $('fNUnit').textContent = { tag: 'Tage', woche: 'Wochen', monat: 'Monate' }[unit] || '';
          $('fDaysWrap').hidden = $('fDaysHint').hidden = unit !== 'woche';
          $('fGroupWrap').hidden = mode === 'fest' || !S.groups.length;
          $('fPlanWrap').hidden = !plan;
          $('fOrderWrap').hidden = !rot || orderedCircle(gid(), order).length < 2;
          $('fEveryWrap').hidden = !rot || unload;
          $('fRotNWrap').hidden = every === 'done';
          $('fRotNUnit').textContent = every === 'wochen' ? 'Wochen (immer montags)' : 'Tage';
          var anyRot = plan && Array.prototype.some.call(b.querySelectorAll('[data-suser]'), function (s) { return !s.value; });
          $('fWhoWrap').hidden = mode === 'frei' || (plan && !anyRot);
          $('fWhoLb').textContent = rot ? 'Wer fängt an?' : plan ? 'Wer fängt beim Abwechseln an?' : 'Wer?';
          var circle = rot ? active() : orderedCircle(gid(), order);
          b.querySelectorAll('[data-who] button').forEach(function (x) { x.hidden = (rot || plan) && !circle.some(function (m) { return m.id === x.dataset.id; }); });
          var names = circle.map(function (m) { return first(m.name); }).join(' → ');
          $('fRotHint').textContent = rot ? (every === 'done' ? 'Nach jedem Erledigen ist die nächste Person dran: ' + names + ' → …'
              : 'Wechsel ' + rotEveryText({ rot_every: every, rot_n: +$('fRotN').value || 1 }) + ', egal wer erledigt: ' + names + ' → …')
            : mode === 'frei' ? 'Erscheint bei allen ' + (gid() ? 'in „' + group(gid()).name + '“' : 'im Haushalt') + '. Wer es erledigt, bekommt die Punkte.' : '';
          $('fRotHint').hidden = !$('fRotHint').textContent;
          if ($('fP')) $('fSplitL').hidden = !/^(f:|all)/.test($('fP').value);
        }
        paintOrder();
        if ($('fP')) $('fP').addEventListener('change', function () {
          var v = this.value, r = v.indexOf('r:') === 0 && roomById(v.slice(2)), g = v.indexOf('f:') === 0 && floorById(v.slice(2));
          var auto = $('fA').dataset.auto === '1' || !$('fA').value.trim();
          if (auto && (r || g)) { $('fA').value = (r || g).name; $('fA').dataset.auto = '1'; }
          sync();
        });
        b.addEventListener('change', function (e) { if (e.target.matches('[data-suser]')) sync(); });
        $('fRotN').addEventListener('input', sync);
        b.addEventListener('click', function (e) {
          var s = e.target.closest('[data-seg] button'); if (s) { s.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === s); }); sync(); }
          var em = e.target.closest('[data-emoji] button'); if (em) em.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === em); });
          var d = e.target.closest('[data-days] button'); if (d) d.classList.toggle('on');
          // Plan: ein Tag gehoert nur zu einer Zeile
          var sd = e.target.closest('[data-sdays] button');
          if (sd) { var on = !sd.classList.contains('on'), i = sd.dataset.i;
            if (on) b.querySelectorAll('[data-sdays] button[data-i="' + i + '"]').forEach(function (x) { x.classList.remove('on'); });
            sd.classList.toggle('on', on); }
          if (e.target.closest('[data-sadd]')) {
            var used = 0; b.querySelectorAll('[data-sdays] .on').forEach(function (x) { used |= 1 << +x.dataset.i; });
            b.querySelector('[data-slots]').insertAdjacentHTML('beforeend', slotRow({ weekdays: 127 & ~used, user: null })); sync();
          }
          var rm = e.target.closest('[data-srm]'); if (rm && b.querySelectorAll('[data-slot]').length > 1) { rm.closest('[data-slot]').remove(); sync(); }
          var sk = e.target.closest('[data-skip],[data-unskip]');
          if (sk) { var sid = sk.closest('li').dataset.id;
            if ('skip' in sk.dataset) { if (active().length > 1) skip.push(sid); } else skip = skip.filter(function (x) { return x !== sid; });
            var cur = b.querySelector('[data-who] .on');
            if ('skip' in sk.dataset && cur && cur.dataset.id === sid) { cur.classList.remove('on'); var nx = b.querySelector('[data-who] button[data-id="' + active()[0].id + '"]'); if (nx) nx.classList.add('on'); }
            paintOrder(); sync(); }
          var up = e.target.closest('[data-up],[data-dn]');
          if (up) { var li = up.closest('li'), ids = curOrder(), k = ids.indexOf(li.dataset.id), j = k + ('up' in up.dataset ? -1 : 1);
            if (j >= 0 && j < ids.length) { ids.splice(j, 0, ids.splice(k, 1)[0]); order = ids; paintOrder(); sync();
              var f = b.querySelector('[data-order] li[data-id="' + li.dataset.id + '"] [' + ('up' in up.dataset ? 'data-up' : 'data-dn') + ']'); if (f && !f.disabled) f.focus(); } }
          var p = e.target.closest('[data-group] button, [data-who] button, [data-duser] button');
          if (p) { p.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === p); }); if (p.closest('[data-group]')) paintOrder(); sync(); }
        });
        // Reihenfolge per Ziehen am Griff (Maus und Finger)
        var ol = b.querySelector('[data-order]'), drag = null;
        ol.addEventListener('pointerdown', function (e) {
          var g = e.target.closest('.grip'); if (!g) return;
          e.preventDefault(); drag = g.closest('li'); drag.classList.add('drag'); ol.setPointerCapture(e.pointerId);
        });
        ol.addEventListener('pointermove', function (e) {
          if (!drag) return;
          var over = Array.prototype.filter.call(ol.children, function (li) { var r = li.getBoundingClientRect(); return li !== drag && e.clientY > r.top && e.clientY < r.bottom; })[0];
          if (!over) return;
          var r = over.getBoundingClientRect();
          ol.insertBefore(drag, e.clientY < r.top + r.height / 2 ? over : over.nextSibling);
        });
        function drop() { if (!drag) return; drag.classList.remove('drag'); drag = null; order = curOrder(); paintOrder(); sync(); }
        ol.addEventListener('pointerup', drop); ol.addEventListener('pointercancel', drop);
        $('fT').addEventListener('input', function () { $('dlgTitle').textContent = this.value || 'Neue Aufgabe'; });
        var del = $('dlgFoot').querySelector('[data-del]');
        if (del) del.onclick = function () { confirmDlg('Aufgabe löschen?', '„' + t.title + '“ und ihr Verlauf werden entfernt.', 'Löschen', function () {
          return act(function () { return Api.rpc('hh_task_delete', { p_id: t.id }); }, 'Aufgabe gelöscht'); }); };
        sync();
      },
      submit: async function (b) {
        var title = $('fT').value.trim(); if (!title) throw userErr('Bitte einen Namen eingeben.');
        var unit = segVal(b, 'unit'), mode = segVal(b, 'mode'), every = segVal(b, 'every'), wd = 0;
        b.querySelectorAll('[data-days] .on').forEach(function (x) { wd |= 1 << +x.dataset.i; });
        var who = b.querySelector('[data-who] .on:not([hidden])'), grp = b.querySelector('[data-group] .on');
        if (mode === 'fest' && !who) throw userErr('Bitte auswählen, wer die Aufgabe macht.');
        var n = Math.max(1, Math.min(365, parseInt($('fN').value, 10) || 1));
        var dueV = $('fD').value || S.today;
        var p = { title: title, emoji: ((b.querySelector('[data-emoji] .on') || {}).dataset || {}).e || '🧹', area: $('fA').value.trim(), note: $('fNote').value.trim(),
          effort: +segVal(b, 'effort'), freq_unit: unit, freq_n: unit === 'einmal' || unit === 'dauer' ? 1 : n, weekdays: unit === 'woche' ? wd : 0, mode: mode,
          group_id: mode === 'fest' ? null : (grp && grp.dataset.id) || null, assignee: mode === 'frei' ? null : who ? who.dataset.id : null, due: dueV };
        if (unit === 'dauer' && !unload) { p.mode = 'frei'; p.assignee = null; if (isNew || !isDauer(t)) p.due = S.today; }
        if (unload) { delete p.freq_unit; delete p.freq_n; delete p.weekdays; delete p.due; }
        if (mode === 'rotation') {
          p.rot_order = Array.prototype.map.call(b.querySelectorAll('[data-order] li, [data-order-out] li'), function (li) { return li.dataset.id; });
          p.rot_every = unload ? 'done' : every;
          p.rot_n = Math.max(1, Math.min(52, parseInt($('fRotN').value, 10) || 1));
          if (p.rot_every !== 'done') { p.rot_first = p.assignee; p.rot_start = dueV; }
        }
        if (mode === 'plan') {
          p.slots = []; var seen = 0;
          b.querySelectorAll('[data-slot]').forEach(function (row) {
            var m = 0; row.querySelectorAll('[data-sdays] .on').forEach(function (x) { m |= 1 << +x.dataset.i; });
            if (m) { p.slots.push({ weekdays: m, user: row.querySelector('[data-suser]').value || null }); seen |= m; }
          });
          if (!p.slots.length) throw userErr('Bitte mindestens einen Tag auswählen.');
          p.rot_first = p.assignee; p.rot_start = dueV;
        }
        if ($('fP')) {
          var pv = $('fP').value;
          p.room_id = pv.indexOf('r:') === 0 ? pv.slice(2) : null;
          p.floor_id = pv.indexOf('f:') === 0 ? pv.slice(2) : null;
          p.split = /^(f:|all)/.test(pv) && $('fSplit').checked;
        }
        if (!isNew) p.id = t.id;
        var duty = null, du = b.querySelector('[data-duser] .on');
        if (unit === 'dauer' && !unload) {
          var dv = segVal(b, 'duty');
          if (dv === 'fest' && !du) throw userErr('Bitte auswählen, wer die Pflicht hat.');
          duty = { p_duty: dv === 'none' ? '' : dv, p_days: +segVal(b, 'dutydays'), p_user: dv === 'fest' ? du.dataset.id : null };
        }
        var tid = await Api.rpc('hh_task_save', { p_household: S.household, p: p });
        // Pflicht nur senden, wenn sie sich geaendert hat (Funktion gibt es erst mit haushalt_pflicht.sql)
        if (duty && (duty.p_duty !== (t.duty || '') || (duty.p_duty && (duty.p_days !== t.duty_days || duty.p_user !== (t.duty_user || null))))) {
          try { await Api.rpc('hh_task_duty', Object.assign({ p_task: tid || t.id }, duty)); }
          catch (e) { toast('Gespeichert. Die Pflichtperson geht erst nach dem nächsten Update.'); closeDlg(); await load(); return; }
        }
        // Auswahl nur senden, wenn sie sich geaendert hat (Funktion gibt es erst mit haushalt_rotation_auswahl.sql)
        var skipNow = mode === 'rotation' ? skip.filter(function (id) { return orderedCircle(p.group_id, []).some(function (m) { return m.id === id; }); }) : [];
        if (skipNow.join(',') !== skip0 && (skipNow.length || skip0)) {
          try { await Api.rpc('hh_task_rot_skip', { p_task: tid || t.id, p_skip: skipNow }); }
          catch (e) { toast('Gespeichert. Herausnehmen aus der Rotation geht erst nach dem nächsten Update.'); closeDlg(); await load(); return; }
        }
        closeDlg(); await load(); toast(isNew ? 'Aufgabe angelegt' : 'Gespeichert');
      } });
  }

  function templates() {
    var have = S.tasks.map(function (t) { return t.title; });
    openDlg({ eyebrow: 'Schneller Start', title: 'Vorlagen', body: '<p class="hint" style="margin-top:0">Antippen, anpassen, anlegen. Rhythmus und Intensität sind Vorschläge.</p><div class="tpl">' +
      TEMPLATES.map(function (x, i) { return '<button type="button" data-i="' + i + '"' + (have.indexOf(x[0]) >= 0 ? ' disabled style="opacity:.45"' : '') + '><span style="font-size:1.3rem">' + hhSymbol(x[1]) + '</span><span>' + esc(x[0]) +
        '<small>' + esc(rhythm({ freq_unit: x[3], freq_n: x[4], weekdays: 0 })) + ' · ' + EFF[x[5]] + '</small></span></button>'; }).join('') + '</div>',
      foot: '<button class="btn ghost" type="button" data-own>Eigene Aufgabe</button>',
      init: function (b) {
        b.addEventListener('click', function (e) { var x = e.target.closest('[data-i]'); if (x) taskDialog(null, TEMPLATES[+x.dataset.i]); });
        $('dlgFoot').querySelector('[data-own]').onclick = function () { taskDialog(null); };
      } });
  }

  function details(t) {
    var last = t.last_done_at ? new Date(t.last_done_at) : null, lb = member(t.last_done_by);
    openDlg({ eyebrow: placeName(t) || t.area || 'Aufgabe', title: t.emoji + ' ' + t.title,
      body: '<div class="rows">' +
        '<div class="row"><span class="av lg">📅</span><div class="grow"><b>' + esc(dueText(t.due_in).replace(/^heute$/, 'Heute fällig').replace(/^morgen$/, 'Morgen fällig')) + '</b><small>' + esc(rhythm(t)) + '</small></div></div>' +
        '<div class="row"><span class="av lg">⚡</span><div class="grow"><b>Intensität: ' + EFF[t.level] + '</b><small>' + (t.level > t.effort ? 'Gestiegen von „' + EFF[t.effort] + '“, weil liegen geblieben' : 'Grundstufe') +
          '</small></div>' + lvl(t).replace('lvl ', 'lvl show ') + '</div>' +
        '<div class="row"><span class="av lg">' + (t.mode === 'rotation' ? '🔁' : t.mode === 'frei' ? '🙋' : t.mode === 'plan' ? '📅' : '👤') + '</span><div class="grow"><b>' + who(t) + '</b><small>' +
          (t.mode === 'rotation' ? 'Abwechselnd, Wechsel ' + rotEveryText(t) : t.mode === 'plan' ? 'Nach Plan: ' + esc(planText(t))
            : { fest: 'Immer dieselbe Person', frei: 'Wer Zeit hat' }[t.mode] || '') + '</small></div></div>' +
        (isDauer(t) && t.duty ? '<div class="row"><span class="av lg">📌</span><div class="grow"><b>' + esc(dutyText(t)) + '</b><small>Mindestens einmal ' + (t.duty_days === 7 ? 'pro Woche' : t.duty_days === 2 ? 'in 2 Tagen' : 'am Tag') + '</small></div></div>' : '') +
        (machineOf(t) ? '<div class="row"><span class="av lg">' + esc(machineOf(t).emoji) + '</span><div class="grow"><b>' + esc(machineOf(t).name) + '</b><small>' +
          (t.machine_kind === 'unload' ? 'Abhaken heißt: ausgeräumt, der Timer endet' : 'Wird abgehakt, wenn jemand die Maschine startet') + '</small></div></div>' : '') +
        (last ? '<div class="row"><span class="av lg">✅</span><div class="grow"><b>Zuletzt ' + last.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' }) + '</b><small>von ' + esc(lb ? lb.name : 'jemandem') + '</small></div></div>' : '') +
        (t.note ? '<div class="row"><span class="av lg">📝</span><div class="grow">' + esc(t.note) + '</div></div>' : '') + '</div>' +
        (!t.steps ? '' : t.steps.length ? '<div class="sec-h" style="margin-top:18px"><h2>Schritte</h2></div><div data-tsbox>' + stepsList(t) + '</div>'
          : '<button type="button" class="btn ghost small ts-new" data-stepedit="' + t.id + '">+ Schritte anlegen</button>') +
        '<div class="sec-h" style="margin-top:18px"><h2>Erledigt von …</h2></div><div class="people" data-by>' + S.members.map(function (m) {
          return '<button type="button" data-id="' + m.id + '">' + av(m) + esc(first(m.name)) + (m.id === S.me ? ' (ich)' : '') + '</button>'; }).join('') + '</div>',
      foot: '<button class="btn ghost left" type="button" data-edit>Bearbeiten</button>' + (t.freq_unit !== 'einmal' || t.due_in <= 0 ? '<button class="btn ghost" type="button" data-snooze>Morgen</button>' : '') +
        (t.split && t.rooms && t.rooms.length ? '<button class="btn ghost" type="button" data-rooms>Raum für Raum</button>' : '') +
        '<button class="btn" type="button" data-me>Erledigt</button>',
      init: function (b) {
        b.addEventListener('click', function (e) {
          // nicht weiterreichen: der Knopf wird gleich ersetzt, der Klick-Handler am document hielte ihn fuer einen der Liste
          if (e.target.closest('[data-step], [data-stepedit]')) e.stopPropagation();
          var x = e.target.closest('[data-step]');
          if (x) return toggleStep(x.dataset.stask, x.dataset.step, function () {
            var box = b.querySelector('[data-tsbox]'); box.innerHTML = stepsList(taskById(t.id)); focusIn(box, 'data-step', x.dataset.step); render();
          });
          if (e.target.closest('[data-stepedit]')) stepsDialog(taskById(t.id));
        });
        b.querySelector('[data-by]').addEventListener('click', function (e) { var x = e.target.closest('[data-id]'); if (x) { closeDlg(); done(t, x.dataset.id); } });
        var f = $('dlgFoot');
        f.querySelector('[data-edit]').onclick = function () { taskDialog(t); };
        f.querySelector('[data-me]').onclick = function () { closeDlg(); done(t); };
        var rr = f.querySelector('[data-rooms]'); if (rr) rr.onclick = function () { roomsDialog(t); };
        var s = f.querySelector('[data-snooze]');
        if (s) s.onclick = function () { closeDlg(); act(function () { return Api.rpc('hh_snooze', { p_task: t.id, p_days: 1 }); }, 'Auf morgen verschoben'); };
      } });
  }

  async function done(t, by) {
    var el = main.querySelector('[data-t="' + t.id + '"]');
    if (el && isDauer(t)) { el.classList.add('bump'); el = null; }      // bleibt stehen, nur kurz aufleuchten
    if (el) { var c = el.querySelector('.check'); if (c) c.classList.add('on'); el.classList.add('leaving'); }
    try {
      var lid = await Api.rpc('hh_done', { p_task: t.id, p_user: by || null });
      await load();
      var m = by && by !== S.me ? member(by) : null;
      var pts = t.level;
      toast((m ? first(m.name) + ': ' : '') + t.title + (isDauer(t) ? ' · ' + ((t.today_n || 0) + 1) + '× heute' : ' erledigt') + ' · +' + pts + (pts === 1 ? ' Punkt' : ' Punkte'), function () {
        act(function () { return Api.rpc('hh_undo', { p_log: lid }); }, 'Zurückgenommen');
      });
    } catch (e) { if (el) el.classList.remove('leaving'); toast(errText(e)); }
  }

  function confirmDlg(title, text, label, fn) {
    openDlg({ eyebrow: 'Bitte bestätigen', title: title, body: '<p style="margin:0">' + esc(text) + '</p>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn danger" type="button" data-submit>' + esc(label) + '</button>',
      submit: async function () { await fn(); closeDlg(); } });
  }

  // ---------------------------------------------------------------- Fenster: Haushalt, Gruppen, Einladen, Einstellungen
  function houseDialog(h) {
    var isNew = !h; h = h || { name: '', emoji: '🏠' };
    openDlg({ eyebrow: isNew ? 'Neuer Haushalt' : 'Haushalt', title: isNew ? 'Haushalt anlegen' : 'Haushalt bearbeiten',
      body: '<div class="field"><label for="hN">Name</label><input class="inp" id="hN" maxlength="40" value="' + esc(h.name) + '" placeholder="z. B. Zuhause oder WG Sonnenweg" autofocus></div>' +
        '<div class="field"><span class="lb">Symbol</span><div class="emojis" data-emoji>' + HOUSE_EMOJI.map(function (e) { return '<button type="button" class="' + (e === h.emoji ? 'on' : '') + '">' + e + '</button>'; }).join('') + '</div></div>' +
        (!isNew && h.role === 'owner' ? '<div class="field"><span class="lb">Haushaltssieger</span>' + seg('win', [['1', '🏆 Zeigen'], ['0', 'Nicht zeigen']], S.show_winner === false ? '0' : '1') +
          '<p class="hint">Wer in der Woche und im Monat die meisten Punkte hat, bekommt eine Krone. Ausschalten, wenn es bei euch eher Druck macht als Spaß.</p></div>' : ''),
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>' + (isNew ? 'Anlegen' : 'Speichern') + '</button>',
      init: function (b) { b.addEventListener('click', function (e) { var em = e.target.closest('[data-emoji] button'); if (em) em.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === em); });
        var sg = e.target.closest('[data-seg] button'); if (sg) sg.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === sg); }); }); },
      submit: async function (b) {
        var name = $('hN').value.trim(); if (!name) throw userErr('Bitte einen Namen eingeben.');
        var win = segVal(b, 'win');
        if (win !== null && (win === '1') !== (S.show_winner !== false)) await Api.rpc('hh_household_winner', { p_household: h.id, p_show: win === '1' });
        var id = await Api.rpc('hh_household_save', { p_id: isNew ? null : h.id, p_name: name, p_emoji: (b.querySelector('[data-emoji] .on') || {}).textContent || '🏠' });
        closeDlg(); if (isNew) view = 'heute'; await load(id); toast(isNew ? 'Haushalt angelegt. Lade jetzt die anderen ein.' : 'Gespeichert');
      } });
  }

  function groupDialog(g) {
    var isNew = !g; g = g || { name: '', emoji: '👥', members: [] };
    openDlg({ eyebrow: 'Gruppe', title: isNew ? 'Neue Gruppe' : g.name,
      body: '<div class="field"><label for="gN">Name</label><input class="inp" id="gN" maxlength="30" value="' + esc(g.name) + '" placeholder="z. B. Kinder" autofocus></div>' +
        '<div class="field"><span class="lb">Symbol</span><div class="emojis" data-emoji>' + GROUP_EMOJI.map(function (e) { return '<button type="button" class="' + (e === g.emoji ? 'on' : '') + '">' + e + '</button>'; }).join('') + '</div></div>' +
        '<div class="field"><span class="lb">Wer gehört dazu?</span><div class="people">' + S.members.map(function (m) {
          return '<label><input type="checkbox" value="' + m.id + '"' + (g.members.indexOf(m.id) >= 0 ? ' checked' : '') + '>' + av(m) + esc(first(m.name)) + '</label>'; }).join('') + '</div></div>',
      foot: (isNew ? '' : '<button class="btn danger left" type="button" data-del>Löschen</button>') + '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>Speichern</button>',
      init: function (b) {
        b.addEventListener('click', function (e) { var em = e.target.closest('[data-emoji] button'); if (em) em.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === em); }); });
        var del = $('dlgFoot').querySelector('[data-del]');
        if (del) del.onclick = function () { confirmDlg('Gruppe löschen?', 'Aufgaben der Gruppe bleiben und gelten dann für alle im Haushalt.', 'Löschen', function () {
          return act(function () { return Api.rpc('hh_group_delete', { p_id: g.id }); }, 'Gruppe gelöscht'); }); };
      },
      submit: async function (b) {
        var name = $('gN').value.trim(); if (!name) throw userErr('Bitte einen Namen eingeben.');
        var ids = Array.prototype.map.call(b.querySelectorAll('input:checked'), function (x) { return x.value; });
        await Api.rpc('hh_group_save', { p_household: S.household, p_id: isNew ? null : g.id, p_name: name, p_emoji: (b.querySelector('[data-emoji] .on') || {}).textContent || '👥', p_members: ids });
        closeDlg(); await load(); toast('Gruppe gespeichert');
      } });
  }

  async function invite() {
    var code;
    try { code = await Api.rpc('hh_invite', { p_household: S.household }); } catch (e) { toast(errText(e)); return; }
    var link = 'https://skeison.de/haushalt/?code=' + code, h = house();
    var text = 'Komm in unseren Haushalt „' + h.name + '“ auf Skeison: ' + link + ' (Code ' + code + ')';
    openDlg({ eyebrow: h.emoji + ' ' + h.name, title: 'Jemanden einladen',
      body: '<p style="margin-top:0">Schick den Link oder nenne den Code. Wer ihn öffnet, meldet sich mit seinem Skeison-Konto an und ist dabei.</p>' +
        '<span class="code" aria-label="Code">' + esc(code) + '</span><div class="field"><label for="iL">Link</label><input class="inp" id="iL" readonly value="' + esc(link) + '"></div>' +
        '<p class="hint">Der Code gilt 14 Tage und für bis zu 10 Personen.</p>',
      foot: '<button class="btn ghost" type="button" data-copy>Kopieren</button><button class="btn" type="button" data-share>Teilen</button>',
      init: function () {
        var f = $('dlgFoot');
        f.querySelector('[data-copy]').onclick = function () {
          if (NATIVE) native({ t: 'copy', text: text }); else if (navigator.clipboard) navigator.clipboard.writeText(text);
          toast('Einladung kopiert');
        };
        f.querySelector('[data-share]').onclick = function () {
          if (NATIVE) native({ t: 'share', text: text });
          else if (navigator.share) navigator.share({ title: 'Haushalt ' + h.name, text: text }).catch(function () {});
          else { $('iL').select(); toast('Link markiert, zum Kopieren'); }
        };
      } });
  }

  function joinDialog(pre) {
    openDlg({ eyebrow: 'Beitreten', title: 'Mit Code beitreten',
      body: '<div class="field"><label for="jC">Code</label><input class="inp" id="jC" maxlength="8" value="' + esc(pre || '') + '" placeholder="8 Zeichen" autocapitalize="characters" autocomplete="off" style="font-family:var(--mono);letter-spacing:.2em;text-transform:uppercase" autofocus></div>' +
        '<div id="jPrev"></div>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>Beitreten</button>',
      init: function () {
        var t;
        async function prev() {
          var c = $('jC').value.trim(); $('jPrev').innerHTML = '';
          if (c.length !== 8) return;
          try {
            var p = await Api.rpc('hh_invite_preview', { p_code: c });
            $('jPrev').innerHTML = p ? '<div class="row"><span class="av lg">' + esc(p.emoji) + '</span><div class="grow"><b>' + esc(p.name) + '</b><small>' + p.members + ' Personen · eingeladen von ' + esc(p.by || 'jemandem') +
              (p.member ? ' · du bist schon dabei' : '') + '</small></div></div>' : '<p class="err">Der Code stimmt nicht oder ist abgelaufen.</p>';
          } catch (e) { /* beim Beitreten zeigt sich der Fehler */ }
        }
        $('jC').addEventListener('input', function () { clearTimeout(t); t = setTimeout(prev, 250); });
        prev();
      },
      submit: async function () {
        var id = await Api.rpc('hh_join', { p_code: $('jC').value.trim() });
        try { sessionStorage.removeItem('hh-code'); } catch (e) {}
        closeDlg(); view = 'heute'; await load(id); toast('Willkommen im Haushalt!');
      } });
  }

  function housesDialog() {
    openDlg({ eyebrow: 'Wechseln', title: 'Meine Haushalte',
      body: '<div class="menu-list">' + S.households.map(function (h) {
        return '<button type="button" data-h="' + h.id + '" class="' + (h.id === S.household ? 'on' : '') + '"><span class="em">' + esc(h.emoji) + '</span><span>' + esc(h.name) +
          '<small>' + h.members + (h.members === 1 ? ' Person' : ' Personen') + (h.open ? ' · ' + h.open + ' offen für dich' : '') + '</small></span>' +
          (h.id === S.settings.fav ? '<span class="end">★ Start</span>' : '') + '</button>'; }).join('') + '</div>' +
        '<p class="hint" style="margin-top:12px">★ Start: dieser Haushalt öffnet sich zuerst und erscheint im Widget.</p>',
      foot: '<button class="btn ghost left" type="button" data-fav>★ Als Start</button><button class="btn ghost" type="button" data-join>Beitreten</button><button class="btn" type="button" data-new-house>Neu</button>',
      init: function (b) {
        b.addEventListener('click', function (e) { var x = e.target.closest('[data-h]'); if (x) { closeDlg(); load(x.dataset.h); } });
        var fav = $('dlgFoot').querySelector('[data-fav]');
        fav.hidden = S.settings.fav === S.household;
        fav.onclick = function () { closeDlg(); act(function () { return Api.rpc('hh_settings_save', { p_fav: S.household, p_remind_at: S.settings.remind_at, p_evening: S.settings.evening }); }, 'Startet ab jetzt mit ' + house().name); };
      } });
  }

  function settingsDialog() {
    openDlg({ eyebrow: 'Erinnerungen', title: 'Erinnerungen und App',
      body: '<div class="field"><label for="sT">Morgens erinnern um</label><input class="inp" id="sT" type="time" value="' + esc(S.settings.remind_at) + '" style="max-width:160px"></div>' +
        '<div class="field"><span class="lb">Abends</span>' + seg('eve', [['1', 'Um 19 Uhr an Offenes erinnern'], ['0', 'Nicht erinnern']], S.settings.evening ? '1' : '0') + '</div>' +
        '<div class="field"><span class="lb">Maschinen</span>' + seg('mn', [['1', 'Melden, wenn fertig'], ['0', 'Nicht melden']], S.settings.machine_notify === false ? '0' : '1') +
        '<p class="hint">Gilt für Maschinen, die du startest.</p></div>' +
        (NATIVE ? '<div class="menu-list" style="margin-bottom:18px"><button type="button" data-widget><span class="em">🧩</span><span>Widget auf den Startbildschirm</span></button></div>'
          : '<p class="hint">Erinnerungen und das Widget gibt es in der Android-App. Im Browser zeigt die Seite, was heute ansteht.</p>') +
        '<div class="sec-h"><h2>Verbundene Handys</h2><span>' + S.devices.length + '</span></div><div class="rows">' +
        (S.devices.length ? S.devices.map(function (d) {
          return '<div class="row"><span class="av lg">📱</span><div class="grow"><b>' + esc(d.name) + '</b><small>seit ' + new Date(d.created_at).toLocaleDateString('de-DE') +
            (d.last_seen ? ' · zuletzt ' + new Date(d.last_seen).toLocaleDateString('de-DE') : '') + '</small></div><button class="btn ghost small" type="button" data-dev="' + esc(d.id) + '">Trennen</button></div>';
        }).join('') : '<p class="hint" style="margin:0">Noch kein Handy. Die Android-App verbindet sich beim ersten Öffnen von selbst.</p>') + '</div>',
      foot: '<button class="btn ghost" type="button" data-close>Abbrechen</button><button class="btn" type="button" data-submit>Speichern</button>',
      init: function (b) {
        b.addEventListener('click', function (e) {
          var s = e.target.closest('[data-seg] button'); if (s) s.parentNode.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === s); });
          if (e.target.closest('[data-widget]')) native({ t: 'widget' });
          var d = e.target.closest('[data-dev]');
          if (d) act(function () { return Api.rpc('hh_device_delete', { p_id: d.dataset.dev }); }, 'Handy getrennt').then(function () { settingsDialog(); });
        });
      },
      submit: async function (b) {
        await Api.rpc('hh_settings_save', { p_fav: S.settings.fav || S.household, p_remind_at: $('sT').value || '08:00', p_evening: segVal(b, 'eve') === '1' });
        await Api.rpc('hh_settings_machine', { p_notify: segVal(b, 'mn') !== '0' });
        closeDlg(); await load(); toast('Gespeichert');
      } });
  }

  // ---------------------------------------------------------------- Ansichten: Wohnzimmer-Ansicht koppeln (haushalt_dashboard.sql)
  // Ein Tablet bekommt einen eigenen Schluessel (nur lesen, ohne Anmeldung). Der Link mit Schluessel wird nur hier und nur
  // einmal angezeigt; gilt 24 Stunden bis zum ersten Oeffnen. Jedes Mitglied sieht die Geraete und kann sie entkoppeln.
  var VIEW_TOKEN = 'hh-view-token';
  function seit(ts) {
    var min = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
    if (min < 2) return 'gerade eben';
    if (min < 60) return 'vor ' + min + ' Min.';
    if (min < 24 * 60) return 'vor ' + Math.round(min / 60) + ' Std.';
    return 'am ' + new Date(ts).toLocaleDateString('de-DE');
  }
  function viewUrl(tok) {
    var base = /^https?:$/.test(location.protocol) && !NATIVE ? new URL('ansicht/', location.href).href : 'https://skeison.de/haushalt/ansicht/';
    return tok ? base + '?k=' + tok : base;
  }
  async function viewsDialog(link) {
    var list = [], err = '';
    try { list = await Api.rpc('hh_view_devices', { p_household: S.household }) || []; } catch (e) { err = errText(e); }
    var here = null; try { here = localStorage.getItem(VIEW_TOKEN); } catch (e) {}
    openDlg({ eyebrow: '📺 Ansichten', title: 'Wohnzimmer-Ansicht',
      body: '<p style="margin-top:0">Ein Tablet zeigt groß, was heute offen ist, welche Maschine läuft und die Punkte der Woche. ' +
          'Ohne Anmeldung und nur zum Lesen: abhaken geht dort nicht, E-Mails, Geburtstage und Termine erscheinen nie.</p>' +
        (err ? '<p class="err">' + err + '</p>' : '') +
        '<div class="field"><label for="vN">Name des Geräts</label><input class="inp" id="vN" maxlength="40" value="Wohnzimmer" autocomplete="off"></div>' +
        '<div class="menu-list">' +
          (NATIVE ? '' : '<button type="button" data-vhere><span class="em">📺</span><span>Dieses Gerät koppeln<small>Öffnet die Ansicht direkt hier, z. B. auf dem Tablet selbst' + (here ? ' · hier schon gekoppelt' : '') + '</small></span></button>') +
          '<button type="button" data-vlink><span class="em">🔗</span><span>Link für anderes Gerät<small>Link und QR-Code, gilt 24 Stunden bis zum ersten Öffnen</small></span></button>' +
        '</div>' +
        (link ? '<div class="vlink">' + (window.qrcode ? '<div class="qr">' + viewQr(link) + '</div>' : '') +
          '<div class="grow"><p class="hint" style="margin-top:0"><b>Nur jetzt sichtbar.</b> Auf dem Tablet öffnen oder mit der Kamera scannen. Wer den Link hat, sieht die Ansicht, bis das Gerät entkoppelt ist.</p>' +
          '<input class="inp" id="vL" readonly value="' + esc(link) + '"><p style="margin:8px 0 0"><button class="btn ghost small" type="button" data-vcopy>Link kopieren</button></p></div></div>' : '') +
        '<div class="sec-h" style="margin-top:20px"><h2>Gekoppelte Geräte</h2><span>' + list.length + '</span></div><div class="rows">' +
        (list.length ? list.map(function (d) {
          return '<div class="row"><span class="av lg">' + (d.waiting ? '⏳' : '📺') + '</span><div class="grow"><b>' + esc(d.name) + '</b><small>' +
            (d.waiting ? 'Link noch nicht geöffnet · gilt bis ' + new Date(d.expires_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : 'zuletzt gesehen ' + seit(d.last_seen)) +
            (d.by ? ' · von ' + esc(d.by) : '') + '</small></div><button class="btn ghost small" type="button" data-vrevoke="' + esc(d.id) + '">' + (d.waiting ? 'Link löschen' : 'Entkoppeln') + '</button></div>';
        }).join('') : '<p class="hint" style="margin:0">Noch kein Gerät gekoppelt.</p>') + '</div>',
      foot: '<a class="btn ghost left" href="' + esc(viewUrl('')) + '?demo=1" target="_blank" rel="noopener">Beispiel ansehen</a><button class="btn" type="button" data-close>Fertig</button>',
      init: function (b) {
        var name = function () { return ($('vN').value || '').trim() || 'Wohnzimmer'; };
        b.addEventListener('click', async function (e) {
          var x = e.target.closest('button'); if (!x) return;
          if ('vcopy' in x.dataset) {
            if (navigator.clipboard) navigator.clipboard.writeText(link).then(function () { toast('Link kopiert'); }, function () { $('vL').select(); });
            else $('vL').select();
            return;
          }
          if ('vhere' in x.dataset || 'vlink' in x.dataset) {
            x.disabled = true;
            try {
              var tok = await Api.rpc('hh_view_device_create', { p_household: S.household, p_name: name() });
              if ('vhere' in x.dataset) {
                // Schluessel direkt ablegen, damit er nie in der Adresse oder im Verlauf steht
                try { localStorage.setItem(VIEW_TOKEN, tok); localStorage.removeItem('hh-view-last'); } catch (er) {}
                location.href = viewUrl('');
                return;
              }
              viewsDialog(viewUrl(tok));
            } catch (er) { x.disabled = false; toast(errText(er)); }
            return;
          }
          var r = x.dataset.vrevoke;
          if (r) {
            // Zweimal tippen: erst fragen, dann entkoppeln
            if (!x.classList.contains('danger')) { x.classList.add('danger'); x.textContent = 'Wirklich?'; return; }
            x.disabled = true;
            try { await Api.rpc('hh_view_device_revoke', { p_id: r }); toast('Gerät entkoppelt'); viewsDialog(); }
            catch (er) { x.disabled = false; toast(errText(er)); }
          }
        });
      } });
    if (link) { var l = $('vL'); if (l) l.addEventListener('focus', function () { l.select(); }); }
  }
  function viewQr(url) { var q = window.qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); }

  function memberDialog(m) {
    openDlg({ eyebrow: 'Mitglied', title: m.name,
      body: '<div class="row">' + av(m, 'lg') + '<div class="grow"><b>' + esc(m.name) + '</b><small>' + (m.role === 'owner' ? 'Verwaltet den Haushalt' : 'Mitglied') + ' · ' + m.points + ' Punkte diese Woche</small></div></div>',
      foot: '<button class="btn danger left" type="button" data-rm>Entfernen</button><button class="btn ghost" type="button" data-role>' + (m.role === 'owner' ? 'Verwalten entziehen' : 'Darf verwalten') + '</button>',
      init: function () {
        var f = $('dlgFoot');
        f.querySelector('[data-role]').onclick = function () { closeDlg(); act(function () { return Api.rpc('hh_member_set', { p_household: S.household, p_user: m.id, p_role: m.role === 'owner' ? 'member' : 'owner' }); }, 'Gespeichert'); };
        f.querySelector('[data-rm]').onclick = function () { confirmDlg(m.name + ' entfernen?', 'Feste Aufgaben werden frei, Rotationen gehen an die nächste Person.', 'Entfernen', function () {
          return act(function () { return Api.rpc('hh_member_set', { p_household: S.household, p_user: m.id, p_role: null }); }, m.name + ' entfernt'); }); };
      } });
  }

  // Profil-Knopf: das gemeinsame Profil-Fenster (shared/konto.js) mit den Haushalt-Punkten unter "In diesem Bereich".
  // Abmelden dort meldet auch die App ab. Ohne konto.js bleibt das alte Fenster (meDialogAlt).
  function meDialog() {
    if (!window.SkKonto || !SkKonto.setArea) return meDialogAlt();
    SkKonto.setArea({ title: 'Haushalt', rows: [
      { ic: '⏰', t: 'Erinnerungen und App', sub: 'Morgens erinnern, Widget', run: settingsDialog },
      { ic: '🏘️', t: 'Meine Haushalte', sub: 'Wechseln, neu anlegen, beitreten', run: housesDialog }] });
    SkKonto.setLogout(function () { native({ t: 'logout' }); Api.signOut(); });
    SkKonto.open();
  }
  function meDialogAlt() {
    var p = S.profile || {};
    openDlg({ eyebrow: 'Skeison-Konto', title: p.name || 'Konto',
      body: '<div class="row"><span class="av lg" style="--c:' + esc(p.color || '#ffcb05') + '">' + esc(p.avatar || '🙂') + '</span><div class="grow"><b>' + esc(p.name || '') + '</b><small>' + esc(Api.user ? Api.user.email : '') + '</small></div></div>' +
        '<div class="menu-list" style="margin-top:14px">' +
        (window.SkKonto ? '<button type="button" data-konto><span class="em">🔑</span><span>Skeison-Konto<small style="display:block;font-weight:500;color:var(--muted)">Ein Konto für alles: Profil, Apps, Feedback</small></span></button>' : '') +
        '<button type="button" data-settings><span class="em">⏰</span><span>Erinnerungen und App</span></button>' +
        '<button type="button" data-houses><span class="em">🏘️</span><span>Meine Haushalte</span></button></div>' +
        '<p class="hint web-only" style="margin-top:14px">Name und Bild änderst du in der <a href="../wunschliste/">Wunschliste</a>.</p>',
      foot: '<button class="btn ghost" type="button" data-logout>Abmelden</button>',
      init: function () {
        $('dlgFoot').querySelector('[data-logout]').onclick = function () { closeDlg(); native({ t: 'logout' }); Api.signOut(); };
        // Gemeinsames Konto-Fenster (shared/konto.js); Abmelden dort meldet auch die App ab
        var k = $('dlgBody').querySelector('[data-konto]');
        if (k) k.onclick = function () { closeDlg(); SkKonto.setLogout(function () { native({ t: 'logout' }); Api.signOut(); }); SkKonto.open(); };
      } });
  }

  // ---------------------------------------------------------------- Etagenplan
  // Etagen von unten nach oben, Raeume als Rechtecke im Raster COLS x ROWS. Der Assistent fuehrt in vier Schritten
  // (Etagen, Raeume, Grundriss, Aufgaben) zum Plan; danach lassen sich Aufgaben und Maschinen Raeumen oder Etagen
  // zuordnen, und Etagen-Aufgaben raumweise abhaken (hh_room_tick).
  var COLS = 12, ROWS = 8, planFloor = null, tmpId = 0;
  // Raumarten: Schluessel, Name, Symbol, Breite, Hoehe (grobe Vorgabe in Feldern)
  var ROOM_TYPES = [['flur', 'Flur', '🚪', 2, 3], ['kueche', 'Küche', '🍳', 4, 3], ['wohnen', 'Wohnzimmer', '🛋️', 5, 4], ['essen', 'Esszimmer', '🍽️', 4, 3],
    ['bad', 'Bad', '🛁', 3, 3], ['wc', 'WC', '🚽', 2, 2], ['schlafen', 'Schlafzimmer', '🛏️', 4, 3], ['kind', 'Kinderzimmer', '🧸', 3, 3],
    ['buero', 'Büro', '💻', 3, 3], ['gast', 'Gästezimmer', '🛌', 3, 3], ['treppe', 'Treppe', '🪜', 2, 2], ['abstell', 'Abstellraum', '📦', 2, 2],
    ['wasch', 'Waschküche', '🧺', 3, 3], ['hobby', 'Hobbyraum', '🎯', 4, 3], ['keller', 'Kellerraum', '🗄️', 3, 3], ['balkon', 'Balkon', '🌤️', 3, 2],
    ['wintergarten', 'Wintergarten', '🪴', 4, 3], ['garage', 'Garage', '🚗', 4, 4], ['garten', 'Garten', '🌳', 6, 4]];
  var ROOM_EMOJI = ['🚪', '🍳', '🛋️', '🍽️', '🛁', '🚽', '🛏️', '🧸', '💻', '🛌', '🪜', '📦', '🧺', '🎯', '🗄️', '🌤️', '🪴', '🚗', '🌳', '🎮', '🏋️'];
  var FLOOR_EMOJI = ['⬇️', '🏠', '⬆️', '🔺', '🌳', '🏢'];
  var BUILDINGS = [['🏢', 'Wohnung', ['Wohnung']], ['🏡', 'Haus', ['Keller', 'Erdgeschoss', 'Obergeschoss']], ['🏘️', 'Haus mit Dach', ['Keller', 'Erdgeschoss', 'Obergeschoss', 'Dachgeschoss']]];
  // Rhythmus-Auswahl fuer Etagen-Aufgaben: Aus, w1 = jede Woche, w2 = alle 2 Wochen, m1 = monatlich
  var PLAN_FREQ = [['', 'Aus'], ['w1', 'Jede Woche'], ['w2', 'Alle 2 Wochen'], ['m1', 'Monatlich']];
  var PLAN_TASKS = [['saugen', 'saugen', '🧹', 2], ['wischen', 'wischen', '🧽', 2]];

  function rtype(k) { return ROOM_TYPES.filter(function (x) { return x[0] === k; })[0]; }
  function floorEmoji(name) { return /keller|unter/i.test(name) ? '⬇️' : /dach/i.test(name) ? '🔺' : /garten|au(ß|ss)en/i.test(name) ? '🌳' : /erd|wohnung/i.test(name) ? '🏠' : '⬆️'; }
  function defaultKinds(name, single) {
    if (single) return ['flur', 'kueche', 'wohnen', 'bad', 'schlafen'];
    if (/keller/i.test(name)) return ['wasch', 'abstell', 'keller'];
    if (/dach/i.test(name)) return ['abstell'];
    if (/erd/i.test(name)) return ['flur', 'kueche', 'wohnen', 'wc'];
    if (/garten|au(ß|ss)en/i.test(name)) return ['garten'];
    return ['flur', 'bad', 'schlafen', 'kind'];
  }
  function allRooms() { var a = []; (S.floors || []).forEach(function (f) { f.rooms.forEach(function (r) { a.push(r); }); }); return a; }
  function roomById(id) { return allRooms().filter(function (r) { return r.id === id; })[0]; }
  function floorById(id) { return (S.floors || []).filter(function (f) { return f.id === id; })[0]; }
  function floorOfRoom(id) { return (S.floors || []).filter(function (f) { return f.rooms.some(function (r) { return r.id === id; }); })[0]; }
  function placeName(t) {
    if (t.room_id) { var r = roomById(t.room_id), f = floorOfRoom(t.room_id); return r ? r.name + (f && S.floors.length > 1 ? ' · ' + f.name : '') : ''; }
    if (t.floor_id) { var g = floorById(t.floor_id); return g ? g.name : ''; }
    return t.split && t.rooms && t.rooms.length ? 'Ganzes Haus' : '';
  }
  var G = window.Grundriss, clipN = 0;
  function roomStyle(r) {
    return 'left:' + (100 * r.x / COLS) + '%;top:' + (100 * r.y / ROWS) + '%;width:' + (100 * r.w / COLS) + '%;height:' + (100 * r.h / ROWS) + '%';
  }
  function shaped(r) { return !!(r.cells && r.cells.length); }
  // Freie Form: Knopf ueber dem umschliessenden Rechteck, sichtbar und antippbar ist nur die Flaeche (SVG), die
  // Beschriftung sitzt im groessten vollen Rechteck. Zwei Striche (Abstand in Hintergrundfarbe, Linie innen) wie bei
  // den Rechtecken, beide auf die Form beschnitten.
  function shapeSvg(cells, b) {
    var d = G.pathD(cells, b.x, b.y), id = 'rc' + (++clipN);
    return '<svg class="rs" viewBox="0 0 ' + b.w + ' ' + b.h + '" preserveAspectRatio="none" aria-hidden="true"><clipPath id="' + id + '"><path d="' + d + '" clip-rule="evenodd"/></clipPath>' +
      '<path class="rf" d="' + d + '"/><path class="rk" d="' + d + '" clip-path="url(#' + id + ')"/><path class="rg" d="' + d + '" clip-path="url(#' + id + ')"/></svg>';
  }
  function roomHtml(r, o) {
    var cls = 'room ' + (o.cls ? o.cls(r) : ''), attr = ' data-rid="' + esc(r.id) + '"' + (o.attr ? ' ' + o.attr(r) : '');
    var lab = '<span class="re" aria-hidden="true">' + esc(r.emoji) + '</span><span class="rn">' + esc(r.name) + '</span>' + (o.inner ? o.inner(r) : '');
    if (!shaped(r)) return '<button type="button" class="' + cls + '" style="' + roomStyle(r) + '"' + attr + '>' + lab + (o.edit ? '<span class="rz" aria-hidden="true"></span>' : '') + '</button>';
    var b = G.bbox(r.cells), lb = G.labelBox(r.cells);
    return '<button type="button" class="' + cls + ' shaped" style="' + roomStyle(b) + '"' + attr + ' aria-label="' + esc(r.name) + '">' + shapeSvg(r.cells, b) +
      '<span class="rl" style="left:' + (100 * (lb.x - b.x) / b.w) + '%;top:' + (100 * (lb.y - b.y) / b.h) + '%;width:' + (100 * lb.w / b.w) + '%;height:' + (100 * lb.h / b.h) + '%">' + lab + '</span></button>';
  }
  function planInner(f, o) {
    return f.rooms.map(function (r) { return roomHtml(r, o); }).join('') + (f.rooms.length ? '' : '<p class="plan-empty">Noch keine Räume</p>');
  }
  // Ein Grundriss; o.cls(r), o.attr(r), o.inner(r) ergaenzen je Raum
  function planHtml(f, o) {
    o = o || {};
    if (f.mode === 'zeichnen') return drawPlanHtml(f, o);
    return '<div class="plan' + (o.edit ? ' edit' : '') + (o.tool && o.tool !== 'move' ? ' paint' : '') + '" data-plan="' + esc(f.id) + '">' + planInner(f, o) + '</div>';
  }
  // ---------- Zeichen-Etagen: Waende, Tueren, Fenster, Bereichsgrenzen, Flaechen mit einer oder mehreren Nutzungen
  function fx(n) { return +(+n).toFixed(3); }
  function polyD(pts) { return 'M' + pts.map(function (p) { return fx(p[0]) + ' ' + fx(p[1]); }).join('L') + 'Z'; }
  function polyBox(pts) {
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    pts.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    return { x: x0, y: y0, w: Math.max(x1 - x0, 0.01), h: Math.max(y1 - y0, 0.01) };
  }
  // Lage einer Tuer oder eines Fensters auf ihrer Wand: Anfang p1, Ende p2, Richtung u, Normale n
  function onWall(d, o) {
    var s = d.walls[o.w]; if (!s) return null;
    var L = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1, u = [(s[2] - s[0]) / L, (s[3] - s[1]) / L], b = Math.min(o.b, L);
    var c = Math.max(b / 2, Math.min(L - b / 2, o.t * L));
    return { p1: [s[0] + u[0] * (c - b / 2), s[1] + u[1] * (c - b / 2)], p2: [s[0] + u[0] * (c + b / 2), s[1] + u[1] * (c + b / 2)], u: u, n: [-u[1], u[0]], b: b };
  }
  function line(a, b, cls) { return '<line class="' + cls + '" x1="' + fx(a[0]) + '" y1="' + fx(a[1]) + '" x2="' + fx(b[0]) + '" y2="' + fx(b[1]) + '"/>'; }
  // Striche einer Zeichnung (fuer Ansicht und Editor), sel: {kind, i} hervorheben
  function drawStrokes(d, sel) {
    d = d || {};
    var h = (d.bounds || []).map(function (s, i) { return line([s[0], s[1]], [s[2], s[3]], 'bd' + (sel && sel.kind === 'bounds' && sel.i === i ? ' hl' : '')); }).join('');
    h += (d.walls || []).map(function (s, i) { return line([s[0], s[1]], [s[2], s[3]], 'wl' + (sel && sel.kind === 'walls' && sel.i === i ? ' hl' : '')); }).join('');
    h += (d.windows || []).map(function (o, i) {
      var g = onWall(d, o); if (!g) return '';
      var off = function (p, k) { return [p[0] + g.n[0] * k, p[1] + g.n[1] * k]; };
      return '<g class="win' + (sel && sel.kind === 'windows' && sel.i === i ? ' hl' : '') + '">' + line(g.p1, g.p2, 'gap') + line(off(g.p1, 0.06), off(g.p2, 0.06), 'wf') + line(off(g.p1, -0.06), off(g.p2, -0.06), 'wf') + line(g.p1, g.p2, 'wm') + '</g>';
    }).join('');
    h += (d.doors || []).map(function (o, i) {
      var g = onWall(d, o); if (!g) return '';
      var f = o.f || 0, hinge = f & 1 ? g.p2 : g.p1, other = f & 1 ? g.p1 : g.p2, s = f & 2 ? -1 : 1;
      var leaf = [hinge[0] + g.n[0] * g.b * s, hinge[1] + g.n[1] * g.b * s];
      var cr = (leaf[0] - hinge[0]) * (other[1] - hinge[1]) - (leaf[1] - hinge[1]) * (other[0] - hinge[0]);
      return '<g class="door' + (sel && sel.kind === 'doors' && sel.i === i ? ' hl' : '') + '">' + line(g.p1, g.p2, 'gap') + line(hinge, leaf, 'leaf') +
        '<path class="arc" d="M' + fx(leaf[0]) + ' ' + fx(leaf[1]) + 'A' + fx(g.b) + ' ' + fx(g.b) + ' 0 0 ' + (cr > 0 ? 1 : 0) + ' ' + fx(other[0]) + ' ' + fx(other[1]) + '"/></g>';
    }).join('');
    return h;
  }
  // Ansicht einer Zeichen-Etage. Eine Flaeche mit genau einer Nutzung ist selbst der Raum-Knopf (Form wie bei freien
  // Raeumen); mehrere Nutzungen teilen sich die Flaeche: gestreift, mit je einem kleinen Knopf pro Nutzung.
  function drawPlanHtml(f, o) {
    var d = f.drawing || {}, areas = d.areas || [], h = '', free = f.rooms.filter(function (r) { return !r.area || !areas.some(function (a) { return a.id === r.area; }); });
    areas.forEach(function (a) {
      var rs = f.rooms.filter(function (r) { return r.area === a.id; }), b = polyBox(a.pts), pd = polyD(a.pts.map(function (p) { return [p[0] - b.x, p[1] - b.y]; }));
      var ip = G.inner(a.pts), lx = 100 * (ip[0] - b.x) / b.w, ly = 100 * (ip[1] - b.y) / b.h;
      if (rs.length === 1) {
        var r = rs[0], id = 'rc' + (++clipN);
        h += '<button type="button" class="room shaped area1 ' + (o.cls ? o.cls(r) : '') + '" style="' + roomStyle(b) + '" data-rid="' + esc(r.id) + '" data-area="' + esc(a.id) + '"' + (o.attr ? ' ' + o.attr(r) : '') + ' aria-label="' + esc(r.name) + '">' +
          '<svg class="rs" viewBox="0 0 ' + fx(b.w) + ' ' + fx(b.h) + '" preserveAspectRatio="none" aria-hidden="true"><clipPath id="' + id + '"><path d="' + pd + '"/></clipPath>' +
          '<path class="rf" d="' + pd + '"/><path class="rk" d="' + pd + '" clip-path="url(#' + id + ')"/><path class="rg" d="' + pd + '" clip-path="url(#' + id + ')"/></svg>' +
          '<span class="rl at" style="left:' + lx + '%;top:' + ly + '%"><span class="re" aria-hidden="true">' + esc(r.emoji) + '</span><span class="rn">' + esc(r.name) + '</span>' + (o.inner ? o.inner(r) : '') + '</span></button>';
      } else {
        h += '<div class="area' + (rs.length ? ' multi' : ' empty') + '" style="' + roomStyle(b) + '" data-area="' + esc(a.id) + '"><svg viewBox="0 0 ' + fx(b.w) + ' ' + fx(b.h) + '" preserveAspectRatio="none" aria-hidden="true"><path d="' + pd + '"/></svg>' +
          '<div class="uses" style="left:' + lx + '%;top:' + ly + '%">' + (rs.length ? rs.map(function (r) {
            return '<button type="button" class="room use ' + (o.cls ? o.cls(r) : '') + '" data-rid="' + esc(r.id) + '"' + (o.attr ? ' ' + o.attr(r) : '') + '><span class="re" aria-hidden="true">' + esc(r.emoji) + '</span><span class="rn">' + esc(r.name) + '</span>' + (o.inner ? o.inner(r) : '') + '</button>';
          }).join('') : (o.edit ? '<span class="hint-use">Nutzung?</span>' : '')) + '</div></div>';
      }
    });
    h += '<svg class="dw" viewBox="0 0 ' + COLS + ' ' + ROWS + '" preserveAspectRatio="none" aria-hidden="true">' + drawStrokes(d) + '</svg>';
    if (!areas.length && !(d.walls || []).length) h += '<p class="plan-empty">' + (o.edit ? 'Mit „Wand“ die Räume zeichnen' : 'Noch nichts gezeichnet') + '</p>';
    return '<div class="plan draw' + (o.edit ? ' edit' : '') + '" data-plan="' + esc(f.id) + '"><div class="zoomer">' + h + '</div></div>' +
      (free.length ? '<div class="free-uses"><span class="muted small">Noch ohne Fläche:</span>' + free.map(function (r) {
        return '<button type="button" class="room use ' + (o.cls ? o.cls(r) : '') + '" data-rid="' + esc(r.id) + '"' + (o.attr ? ' ' + o.attr(r) : '') + '><span class="re" aria-hidden="true">' + esc(r.emoji) + '</span><span class="rn">' + esc(r.name) + '</span>' + (o.inner ? o.inner(r) : '') + '</button>';
      }).join('') + '</div>' : '');
  }
  // Ueberschneiden sich zwei Feld-Listen? Erlaubt sind nur zwei sich ergaenzende Stuecke im selben Feld.
  function clash(a, b) {
    var m = {}; a.forEach(function (c) { m[c[0] + ',' + c[1]] = c[2]; });
    return b.some(function (c) { var o = m[c[0] + ',' + c[1]]; return o && !G.fits(o, c[2]); });
  }
  function overlaps(f, r) {
    var c = G.cellsOf(r);
    return f.rooms.some(function (o) { return o !== r && o.x >= 0 && clash(G.cellsOf(o), c); });
  }
  // Raeume ohne Platz (x < 0) oder alle (neu) in freie Felder legen: groesste zuerst, von oben links.
  // Freie Formen behalten ihre Form und werden als Ganzes verschoben.
  function pack(f, all) {
    if (f.mode === 'zeichnen') return;
    if (all) f.rooms.forEach(function (r) {
      if (shaped(r)) { var b = G.bbox(r.cells); r.shape = G.shift(r.cells, -b.x, -b.y); }
      r.x = -1;
    });
    var list = f.rooms.filter(function (r) { return r.x < 0; }).sort(function (a, b) { return (b.shape ? G.surface(b.shape) : b.w * b.h) - (a.shape ? G.surface(a.shape) : a.w * a.h); });
    list.forEach(function (r) {
      if (r.shape) {
        var sb = G.bbox(r.shape), sh = r.shape; delete r.shape;
        for (var y0 = 0; y0 + sb.h <= ROWS; y0++) for (var x0 = 0; x0 + sb.w <= COLS; x0++) {
          var c = G.shift(sh, x0, y0);
          if (!overlaps(f, { cells: c })) { r.cells = c; r.x = x0; r.y = y0; r.w = sb.w; r.h = sb.h; return; }
        }
        r.cells = sh; r.x = 0; r.y = 0; r.w = sb.w; r.h = sb.h; return;   // kein Platz: oben links, der Editor zeigt die Ueberlappung
      }
      var sizes = [[r.w, r.h], [r.h, r.w], [Math.min(r.w, 3), Math.min(r.h, 2)], [2, 2], [2, 1], [1, 1]];
      for (var s = 0; s < sizes.length; s++) {
        var w = Math.min(sizes[s][0], COLS), h = Math.min(sizes[s][1], ROWS);
        for (var y = 0; y + h <= ROWS; y++) for (var x = 0; x + w <= COLS; x++) {
          if (!overlaps(f, { x: x, y: y, w: w, h: h })) { r.x = x; r.y = y; r.w = w; r.h = h; return; }
        }
      }
      r.x = 0; r.y = 0; r.w = 1; r.h = 1;   // kein Platz mehr: liegt oben links, der Editor zeigt die Ueberlappung
    });
  }
  // gleiche Namen fuers Zusammenfuehren: ohne Leerraum am Rand, Gross/klein egal ("Kinderzimmer 2" ist ein anderer Name)
  function sameName(a, b) { return a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de'); }
  function nextName(f, base) {
    var n = f.rooms.filter(function (r) { return r.name === base || r.name.indexOf(base + ' ') === 0; }).length;
    return n ? base + ' ' + (n + 1) : base;
  }
  function newRoom(f, kind, name, emoji) {
    var t = rtype(kind) || ['', name || 'Raum', emoji || '🚪', 2, 2], base = name || t[1];
    var r = { id: 'n' + (++tmpId), name: nextName(f, base), emoji: emoji || t[2], kind: kind || '', x: -1, y: 0, w: t[3], h: t[4], cells: null };
    f.rooms.push(r);
    return r;
  }

  // ---------- Ansicht im Haushalt
  function planBox() {
    var fl = S.floors || [];
    if (!fl.length) return '<section class="card plan-cta"><span class="big" aria-hidden="true">🗺️</span><div><p class="eyebrow">Neu</p><h2>Etagenplan einrichten</h2>' +
      '<p class="muted">Ein paar Minuten am Anfang: Etagen, Räume und ein grober Grundriss zum Zusammenschieben. Danach ordnest du Aufgaben und Maschinen den Räumen zu, ' +
      'z. B. „Obergeschoss alle 2 Wochen saugen“, und hakst Raum für Raum ab, auch mit Pause dazwischen.</p></div>' +
      '<button class="btn" type="button" data-plan-new>Los geht’s</button></section>';
    if (!floorById(planFloor)) planFloor = (fl.filter(function (f) { return !/keller/i.test(f.name) && f.rooms.length; })[0] || fl[0]).id;
    var f = floorById(planFloor);
    var here = function (r) {
      var tasks = S.tasks.filter(function (t) { return t.room_id === r.id || (t.split && t.rooms.indexOf(r.id) >= 0); });
      var due = tasks.filter(function (t) { return t.due_in <= 0 && !(t.rooms_done || []).some(function (x) { return x.room === r.id; }); }).length;
      var ms = (S.machines || []).filter(function (m) { return m.room_id === r.id; });
      return '<span class="rb">' + ms.map(function (m) { return '<i class="' + (m.run ? 'run' : '') + '">' + esc(m.emoji) + '</i>'; }).join('') +
        (due ? '<b title="heute fällig">' + due + '</b>' : '') + '</span>';
    };
    var ftasks = S.tasks.filter(function (t) { return t.split && t.rooms.length && (t.floor_id === f.id || !t.floor_id); }).sort(rank);
    return '<div class="sec-h"><h2>Etagenplan</h2><button class="fold" type="button" data-plan-edit>Plan bearbeiten</button></div>' +
      '<div class="card plan-card"><div class="chips floor-tabs">' + fl.slice().reverse().map(function (x) {
        return '<button class="chip' + (x.id === f.id ? ' on' : '') + '" type="button" data-pfloor="' + x.id + '">' + esc(x.emoji + ' ' + x.name) + ' <small>' + x.rooms.length + '</small></button>';
      }).join('') + '</div>' + planHtml(f, { inner: here, attr: function (r) { return 'data-room="' + esc(r.id) + '"'; } }) +
      '<p class="hint" style="margin:10px 0 0">Raum antippen: was dort zu tun ist, Aufgabe für den Raum anlegen. Zahl = heute fällig, Symbol = Maschine.</p></div>' +
      (ftasks.length ? '<div class="sec-h" style="margin-top:18px"><h2>Für die ganze Etage</h2><span>' + ftasks.length + '</span></div><div class="tasks">' + ftasks.map(function (t) { return row(t, { area: false }); }).join('') + '</div>' : '') +
      '<div style="height:22px"></div>';
  }

  function roomDialog(r) {
    var f = floorOfRoom(r.id);
    var own = S.tasks.filter(function (t) { return t.room_id === r.id; }).sort(rank);
    var wide = S.tasks.filter(function (t) { return t.split && t.rooms.indexOf(r.id) >= 0; }).sort(rank);
    var ms = (S.machines || []).filter(function (m) { return m.room_id === r.id; });
    openDlg({ eyebrow: f ? f.emoji + ' ' + f.name : 'Raum', title: r.emoji + ' ' + r.name,
      body: (ms.length ? '<div class="machs" style="margin-bottom:16px">' + ms.map(machineCard).join('') + '</div>' : '') +
        '<div class="sec-h"><h2>Aufgaben hier</h2><span>' + own.length + '</span></div><div class="rows">' +
        (own.length ? own.map(function (t) {
          return '<div class="row click" data-topen="' + t.id + '"><span class="av lg">' + hhSymbol(t.emoji) + '</span><div class="grow"><b>' + esc(t.title) + '</b><small>' + esc(dueText(t.due_in)) + ' · ' + esc(rhythm(t)) + '</small></div><span class="muted">›</span></div>';
        }).join('') : '<p class="hint" style="margin:0">Noch keine Aufgabe nur für diesen Raum.</p>') + '</div>' +
        (wide.length ? '<div class="sec-h" style="margin-top:18px"><h2>Gehört zu</h2></div><div class="rows">' + wide.map(function (t) {
          var ok = (t.rooms_done || []).some(function (x) { return x.room === r.id; });
          return '<div class="row click" data-ttick="' + t.id + '"><span class="av lg">' + (ok ? '✅' : hhSymbol(t.emoji)) + '</span><div class="grow"><b>' + esc(t.title) + '</b><small>' +
            (ok ? 'Hier schon erledigt' : esc(dueText(t.due_in))) + ' · ' + t.rooms_done.length + '/' + t.rooms.length + ' Räume</small></div><span class="muted">›</span></div>';
        }).join('') + '</div>' : ''),
      foot: '<button class="btn ghost" type="button" data-close>Schließen</button><button class="btn" type="button" data-here>+ Aufgabe für den Raum</button>',
      init: function (b) {
        $('dlgFoot').querySelector('[data-here]').onclick = function () { taskDialog(null, null, { room_id: r.id, area: r.name }); };
        b.addEventListener('click', function (e) {
          var x = e.target.closest('[data-topen]'); if (x) return details(S.tasks.filter(function (t) { return t.id === x.dataset.topen; })[0]);
          var y = e.target.closest('[data-ttick]'); if (y) return roomsDialog(S.tasks.filter(function (t) { return t.id === y.dataset.ttick; })[0]);
          var m = e.target.closest('[data-mstart], [data-mrun]');
          if (m) { var mm = S.machines.filter(function (z) { return z.id === (m.dataset.mstart || m.dataset.mrun); })[0]; if (m.dataset.mstart) { closeDlg(); return machineStart(mm); } return runDialog(mm); }
        });
      } });
  }

  // ---------- Raumweise abhaken: der Grundriss fuellt sich Raum fuer Raum
  function roomsDialog(t) {
    var cur = { done: (t.rooms_done || []).slice() };
    var floors = (S.floors || []).filter(function (f) { return f.rooms.some(function (r) { return t.rooms.indexOf(r.id) >= 0; }); });
    function isDone(id) { return cur.done.some(function (x) { return x.room === id; }); }
    function draw() {
      var n = cur.done.filter(function (x) { return t.rooms.indexOf(x.room) >= 0; }).length, all = t.rooms.length;
      $('dlgBody').innerHTML = '<div class="tick-head"><b>' + n + ' von ' + all + ' Räumen</b><span class="bar"><i style="width:' + Math.round(100 * n / Math.max(1, all)) + '%"></i></span></div>' +
        '<p class="hint" style="margin:8px 0 14px">Raum antippen, wenn er fertig ist. Zwischendurch aufhören geht: der Fortschritt bleibt, bis alle Räume dran waren.</p>' +
        floors.map(function (f) {
          return (floors.length > 1 ? '<p class="eyebrow" style="margin:12px 0 6px">' + esc(f.emoji + ' ' + f.name) + '</p>' : '') + planHtml(f, {
            cls: function (r) { return t.rooms.indexOf(r.id) < 0 ? 'dim' : isDone(r.id) ? 'on' : 'todo'; },
            attr: function (r) { return t.rooms.indexOf(r.id) < 0 ? 'disabled' : 'data-tick="' + esc(r.id) + '" aria-pressed="' + isDone(r.id) + '"'; },
            inner: function (r) { var d = cur.done.filter(function (x) { return x.room === r.id; })[0], m = d && member(d.user); return d ? '<span class="rk">' + (m ? esc(m.avatar) : '✓') + '</span>' : ''; } });
        }).join('');
    }
    openDlg({ eyebrow: placeName(t) || 'Raum für Raum', title: t.emoji + ' ' + t.title, body: '',
      foot: '<button class="btn ghost left" type="button" data-all>Alles auf einmal</button><button class="btn" type="button" data-close>Pause</button>',
      init: function (b) {
        draw();
        $('dlgFoot').querySelector('[data-all]').onclick = function () { closeDlg(); done(t); };
        b.addEventListener('click', async function (e) {
          var x = e.target.closest('[data-tick]'); if (!x || x.disabled || x.dataset.busy) return;
          var id = x.dataset.tick, on = !isDone(id);
          if (on) cur.done.push({ room: id, user: S.me }); else cur.done = cur.done.filter(function (y) { return y.room !== id; });
          draw();
          try {
            var r = await Api.rpc('hh_room_tick', { p_task: t.id, p_room: id, p_on: on });
            if (r && r.complete) {
              closeDlg(); await load();
              toast('🎉 ' + t.title + ' komplett · +' + t.level + (t.level === 1 ? ' Punkt' : ' Punkte'), function () { act(function () { return Api.rpc('hh_undo', { p_log: r.log }); }, 'Zurückgenommen'); });
            } else load().catch(function () {});
          } catch (er) {
            if (on) cur.done = cur.done.filter(function (y) { return y.room !== id; }); else cur.done.push({ room: id, user: S.me });
            draw(); toast(errText(er));
          }
        });
      } });
  }

  // ---------- Assistent (neu: ab Schritt 1) und Editor (bestehender Plan: ab Schritt 3)
  function planWizard(step) {
    // tool: Werkzeug im Raster, merged: zusammengefuehrte Raeume (alte id -> bleibende id), noMerge: Paare "nicht wieder fragen"
    var W = { cur: 0, sel: null, freq: {}, mach: {}, seeded: {}, tool: 'move', merged: {}, noMerge: {} };
    W.floors = (S.floors || []).map(function (f) {
      W.seeded[f.id] = true;
      return { id: f.id, name: f.name, emoji: f.emoji, mode: f.mode || 'raster', drawing: f.drawing ? JSON.parse(JSON.stringify(f.drawing)) : null,
        rooms: f.rooms.map(function (r) { return { id: r.id, name: r.name, emoji: r.emoji, kind: r.kind, x: r.x, y: r.y, w: r.w, h: r.h,
          cells: r.cells ? r.cells.map(function (c) { return c.slice(); }) : null, area: r.area || null }; }) };
    });
    W.step = step || (W.floors.length ? 3 : 1);
    if (planFloor) W.floors.forEach(function (f, i) { if (f.id === planFloor) W.cur = i; });
    (S.machines || []).forEach(function (m) { W.mach[m.id] = m.room_id || ''; });
    var fresh = !W.floors.length;
    var TITLES = ['', 'Welche Etagen gibt es?', 'Welche Räume?', 'Grob anordnen', 'Was ist wo zu tun?'];
    function floorsTopDown() { return W.floors.slice().reverse(); }
    function existing(f, key) {
      var e = PLAN_TASKS.filter(function (p) { return p[0] === key; })[0];
      return S.tasks.filter(function (t) { return t.split && t.floor_id === f.id && t.emoji === e[2]; })[0];
    }
    function selRoom() { var f = W.floors[W.cur]; return f && f.rooms.filter(function (x) { return x.id === W.sel; })[0]; }

    function body1() {
      return '<p class="hint" style="margin-top:0">Von oben nach unten. Namen kannst du ändern; der Plan lässt sich später jederzeit anpassen.</p>' +
        (fresh ? '<div class="field"><span class="lb">Schnellstart</span><div class="chips">' + BUILDINGS.map(function (b, i) {
          return '<button class="chip" type="button" data-bld="' + i + '">' + b[0] + ' ' + esc(b[1]) + '</button>'; }).join('') + '</div></div>' : '') +
        '<div class="field"><span class="lb">Etagen (' + W.floors.length + ')</span><div class="floor-list">' + floorsTopDown().map(function (f) {
          var i = W.floors.indexOf(f);
          return '<div class="floor-row"><button class="icon-btn" type="button" data-fem="' + i + '" aria-label="Symbol wechseln">' + esc(f.emoji) + '</button>' +
            '<input class="inp" data-fname="' + i + '" maxlength="30" value="' + esc(f.name) + '" aria-label="Name der Etage">' +
            '<button class="chip fmt" type="button" data-fmt="' + i + '" title="Raster oder Zeichnen">' + (f.mode === 'zeichnen' ? '✏️ Zeichnen' : '▦ Raster') + '</button>' +
            '<span class="muted small">' + f.rooms.length + ' Räume</span><button class="icon-btn" type="button" data-fdel="' + i + '" aria-label="Etage entfernen">×</button></div>';
        }).join('') + (W.floors.length ? '' : '<p class="hint" style="margin:0">Noch keine Etage. Nimm einen Schnellstart oder füge eine hinzu.</p>') + '</div></div>' +
        '<div class="inline"><button class="btn ghost small" type="button" data-fadd="top">+ Etage oben</button><button class="btn ghost small" type="button" data-fadd="bottom">+ Etage unten</button></div>';
    }
    function body2() {
      return '<p class="hint" style="margin-top:0">Ungefähr reicht. Vorschläge sind schon drin; mit + und − anpassen. Mehrere gleiche Räume werden durchnummeriert.</p>' +
        floorsTopDown().map(function (f) {
          var i = W.floors.indexOf(f), by = {}, other = [];
          f.rooms.forEach(function (r) { if (rtype(r.kind)) by[r.kind] = (by[r.kind] || 0) + 1; else other.push(r); });
          return '<section class="card room-pick"><h3>' + esc(f.emoji + ' ' + f.name) + ' <small class="muted">' + f.rooms.length + ' Räume</small></h3><div class="rt-list">' +
            ROOM_TYPES.filter(function (t) { return by[t[0]]; }).map(function (t) {
              return '<div class="rt"><span>' + t[2] + ' ' + esc(t[1]) + '</span><button class="icon-btn" type="button" data-rm="' + i + ':' + t[0] + '" aria-label="' + esc(t[1]) + ' weniger">−</button>' +
                '<b>' + by[t[0]] + '</b><button class="icon-btn" type="button" data-ra="' + i + ':' + t[0] + '" aria-label="' + esc(t[1]) + ' mehr">+</button></div>';
            }).join('') + other.map(function (r) {
              return '<div class="rt"><span>' + esc(r.emoji + ' ' + r.name) + '</span><button class="icon-btn" type="button" data-rx="' + i + ':' + esc(r.id) + '" aria-label="' + esc(r.name) + ' entfernen">×</button></div>';
            }).join('') + '</div><div class="chips add-rooms">' + ROOM_TYPES.filter(function (t) { return !by[t[0]]; }).map(function (t) {
              return '<button class="chip" type="button" data-ra="' + i + ':' + t[0] + '">+ ' + t[2] + ' ' + esc(t[1]) + '</button>'; }).join('') +
            '<button class="chip" type="button" data-rown="' + i + '">+ Eigener Raum</button></div></section>';
        }).join('');
    }
    // Werkzeuge im Raster: Verschieben, Feld (malen), Halb, Diagonal, Radieren
    var TOOLS = [['move', '✋', 'Verschieben', 'Ziehen zum Verschieben, an der Ecke unten rechts größer ziehen. Antippen zum Umbenennen.'],
      ['feld', '▦', 'Feld', 'Raum antippen, dann leere Felder antippen oder darüber wischen: sie kommen zum Raum dazu.'],
      ['halb', '◧', 'Halb', 'Feld antippen: halbes Feld. Nochmal tippen wechselt die Seite.'],
      ['diag', '◩', 'Diagonal', 'Feld antippen: schräg geteilt. Nochmal tippen dreht um 90°.'],
      ['radier', '⌫', 'Radieren', 'Über Felder wischen nimmt sie aus dem Raum.']];
    function body3() {
      var f = W.floors[W.cur]; if (!f) return '<p>Erst eine Etage anlegen.</p>';
      if (f.mode === 'zeichnen') return drawBody(f);
      pack(f, false);
      var r = selRoom(), tool = TOOLS.filter(function (t) { return t[0] === W.tool; })[0];
      return '<div class="chips floor-tabs">' + floorsTopDown().map(function (x) {
          return '<button class="chip' + (x === f ? ' on' : '') + '" type="button" data-wfloor="' + W.floors.indexOf(x) + '">' + esc(x.emoji + ' ' + x.name) + '</button>'; }).join('') + '</div>' +
        '<div class="tools" role="toolbar" aria-label="Werkzeug">' + TOOLS.map(function (t) {
          return '<button type="button" data-tool="' + t[0] + '" class="' + (t[0] === W.tool ? 'on' : '') + '" aria-pressed="' + (t[0] === W.tool) + '"><span aria-hidden="true">' + t[1] + '</span>' + t[2] + '</button>'; }).join('') + '</div>' +
        '<p class="hint" style="margin:10px 0" data-toolhint>' + esc(tool[3]) + (W.tool !== 'move' && !r ? ' <b>Erst einen Raum antippen.</b>' : r && W.tool !== 'move' ? ' Gewählt: ' + esc(r.emoji + ' ' + r.name) + '.' : '') + '</p>' +
        planHtml(f, { edit: true, tool: W.tool, cls: function (x) { return (x.id === W.sel ? 'sel' : '') + (overlaps(f, x) ? ' bad' : ''); } }) +
        '<div class="inline" style="margin-top:10px"><button class="btn ghost small" type="button" data-pack>Neu anordnen</button><button class="btn ghost small" type="button" data-radd>+ Raum</button>' +
        '<button class="btn ghost small" type="button" data-fmode style="margin-left:auto">✏️ In Zeichnung umwandeln</button></div>' +
        (r ? '<div class="card room-edit"><div class="field"><label for="rN">Name</label><input class="inp" id="rN" maxlength="30" value="' + esc(r.name) + '"></div>' +
          '<div class="field"><span class="lb">Symbol</span><div class="emojis" data-remoji>' + ROOM_EMOJI.map(function (e) { return '<button type="button" class="' + (e === r.emoji ? 'on' : '') + '">' + e + '</button>'; }).join('') + '</div></div>' +
          '<div class="inline">' + (shaped(r) ? '<span class="muted">Freie Form · ' + String(G.surface(r.cells)).replace('.', ',') + ' Felder</span>'
            : '<span class="muted">Größe</span><button class="icon-btn" type="button" data-rs="w-1" aria-label="schmaler">◀</button><button class="icon-btn" type="button" data-rs="w1" aria-label="breiter">▶</button>' +
          '<button class="icon-btn" type="button" data-rs="h-1" aria-label="niedriger">▲</button><button class="icon-btn" type="button" data-rs="h1" aria-label="höher">▼</button>') +
          '<button class="btn danger small" type="button" data-rdel style="margin-left:auto">Raum entfernen</button></div></div>' : '');
    }
    // ---- Zeichen-Etage (Bastel-Werkzeug wie ein Zeichenprogramm)
    var DTOOLS = [['move', '✋', 'Verschieben', 'Ecken und Wandenden ziehen, Türen und Fenster entlang der Wand schieben. Vergrößert: auf freier Fläche ziehen verschiebt die Ansicht.'],
      ['wand', '▬', 'Wand', 'Linie ziehen. Sie rastet an halben Feldern und an Wandenden ein.'],
      ['tuer', '🚪', 'Tür', 'Auf eine Wand tippen. Nochmal tippen dreht die Öffnungsrichtung.'],
      ['fenster', '🪟', 'Fenster', 'Auf eine Wand tippen. Nochmal tippen ändert die Breite.'],
      ['grenze', '┄', 'Grenze', 'Gestrichelte Linie ohne Wand: teilt offene Bereiche, z. B. Küche, Essen und Wohnen.'],
      ['nutzung', '🏷️', 'Nutzung', 'Fläche antippen und eine oder mehrere Nutzungen wählen (z. B. Küche und Esszimmer).'],
      ['loeschen', '⌫', 'Löschen', 'Wand, Grenze, Tür oder Fenster antippen.']];
    function emptyDrawing() { return { walls: [], bounds: [], doors: [], windows: [], areas: [] }; }
    function drawBody(f) {
      if (!f.drawing) f.drawing = emptyDrawing();
      if (!DTOOLS.some(function (t) { return t[0] === W.dtool; })) W.dtool = 'wand';
      var r = selRoom(), tool = DTOOLS.filter(function (t) { return t[0] === W.dtool; })[0];
      return '<div class="chips floor-tabs">' + floorsTopDown().map(function (x) {
          return '<button class="chip' + (x === f ? ' on' : '') + '" type="button" data-wfloor="' + W.floors.indexOf(x) + '">' + esc(x.emoji + ' ' + x.name) + (x.mode === 'zeichnen' ? ' ✏️' : '') + '</button>'; }).join('') + '</div>' +
        '<div class="tools dtools" role="toolbar" aria-label="Werkzeug">' + DTOOLS.map(function (t) {
          return '<button type="button" data-dtool="' + t[0] + '" class="' + (t[0] === W.dtool ? 'on' : '') + '" aria-pressed="' + (t[0] === W.dtool) + '"><span aria-hidden="true">' + t[1] + '</span>' + t[2] + '</button>'; }).join('') + '</div>' +
        '<p class="hint" style="margin:10px 0">' + esc(tool[3]) + '</p>' +
        '<div class="dwrap">' + drawPlanHtml(f, { edit: true, cls: function (x) { return x.id === W.sel ? 'sel' : ''; } }) +
        '</div>' +
        '<div class="inline" style="margin-top:10px"><span class="muted small">Klar getrennt mit Wänden, fließend mit gestrichelten Grenzen.</span>' +
        '<span class="inline" style="margin-left:auto;gap:8px"><div class="zoom-btns"><button class="icon-btn" type="button" data-zoom="1" aria-label="Vergrößern">＋</button><button class="icon-btn" type="button" data-zoom="-1" aria-label="Verkleinern">−</button></div><button class="btn ghost small" type="button" data-radd>+ Nutzung ohne Fläche</button></span></div>' +
        (r ? '<div class="card room-edit"><div class="field"><label for="rN">Name</label><input class="inp" id="rN" maxlength="30" value="' + esc(r.name) + '"></div>' +
          '<div class="field"><span class="lb">Symbol</span><div class="emojis" data-remoji>' + ROOM_EMOJI.map(function (e) { return '<button type="button" class="' + (e === r.emoji ? 'on' : '') + '">' + e + '</button>'; }).join('') + '</div></div>' +
          '<div class="inline"><span class="muted">' + (r.area ? 'Auf einer Fläche' : 'Noch ohne Fläche: mit „Nutzung“ einer Fläche geben') + '</span><button class="btn danger small" type="button" data-rdel style="margin-left:auto">Entfernen</button></div></div>' : '');
    }
    // Raum-Rechteck (x/y/w/h, ganze Felder) aus seiner Flaeche, fuer Sortierung und Datenbank-Pruefung
    function boxFromArea(r, a) {
      var b = polyBox(a.pts), x = Math.max(0, Math.min(15, Math.floor(b.x + 1e-6))), y = Math.max(0, Math.min(11, Math.floor(b.y + 1e-6)));
      r.x = x; r.y = y; r.w = Math.max(1, Math.min(16 - x, Math.ceil(b.x + b.w - 1e-6) - x)); r.h = Math.max(1, Math.min(12 - y, Math.ceil(b.y + b.h - 1e-6) - y));
    }
    // Flaechen nach jeder Aenderung neu erkennen; alte Flaechen behalten ihre id, wenn ihr Innenpunkt in der neuen liegt
    // (fallen zwei zusammen, wandern die Nutzungen mit)
    function recalcAreas(f) {
      var d = f.drawing, old = d.areas || [], n = 0;
      old.forEach(function (a) { var m = /^a(\d+)$/.exec(a.id); if (m) n = Math.max(n, +m[1]); });
      var faces = G.faces((d.walls || []).concat(d.bounds || [])), map = {}, taken = {};
      d.areas = faces.map(function (fc) {
        var pts = fc.pts.map(function (p) { return [fx(p[0]), fx(p[1])]; });
        var inside = old.filter(function (a) { var ip = G.inner(a.pts); return G.inPoly(pts, ip[0], ip[1]); });
        var keep = inside.filter(function (a) { return !taken[a.id]; })[0], id = keep ? keep.id : 'a' + (++n);
        taken[id] = 1; inside.forEach(function (a) { map[a.id] = id; });
        return { id: id, pts: pts };
      });
      f.rooms.forEach(function (r) {
        if (!r.area) return;
        r.area = map[r.area] || (d.areas.some(function (a) { return a.id === r.area; }) ? r.area : null);
        var a = d.areas.filter(function (z) { return z.id === r.area; })[0]; if (a) boxFromArea(r, a);
      });
    }
    // Raster-Etage in eine Zeichnung umwandeln: Umrisse werden Waende, jeder Raum die Nutzung seiner Flaeche
    function convertToDrawing(f) {
      var loops = [];
      f.rooms.filter(function (r) { return r.x >= 0; }).forEach(function (r) {
        G.outline(G.cellsOf(r)).forEach(function (l) { loops.push(l.map(function (p) { return [p[0] / 2, p[1] / 2]; })); });
      });
      f.mode = 'zeichnen'; f.drawing = emptyDrawing(); f.drawing.walls = G.wallsFromLoops(loops);
      recalcAreas(f);
      f.rooms.forEach(function (r) {
        var lb = r.x >= 0 ? G.labelBox(G.cellsOf(r)) : null, a = lb && f.drawing.areas.filter(function (z) { return G.inPoly(z.pts, lb.x + lb.w / 2, lb.y + lb.h / 2); })[0];
        r.cells = null; r.area = a ? a.id : null; if (a) boxFromArea(r, a);
      });
    }
    function askConvert(f) {
      ask({ title: 'In eine Zeichnung umwandeln?', cancel: 'no',
        body: '<p>Die Umrisse der Räume von „' + esc(f.name) + '“ werden zu Wänden, die Räume bleiben mit ihren Aufgaben erhalten. Danach kannst du Wände ziehen, Türen und Fenster setzen und Bereiche fließend teilen.</p><p class="hint"><b>Zurück zum Raster geht danach nicht.</b></p>',
        buttons: [['no', 'Abbrechen', 'ghost'], ['yes', 'Umwandeln', '']] }).then(function (v) { if (v === 'yes') { convertToDrawing(f); W.dtool = 'move'; W.sel = null; draw(); } });
    }
    // Nutzungen einer Flaeche waehlen (mehrere moeglich)
    function askUses(f, a) {
      var here = f.rooms.filter(function (r) { return r.area === a.id; }), free = f.rooms.filter(function (r) { return !r.area; });
      var other = here.filter(function (r) { return !rtype(r.kind); });
      var chip = function (attr, on, label) { return '<button class="chip' + (on ? ' on' : '') + '" type="button" ' + attr + ' aria-pressed="' + on + '">' + label + '</button>'; };
      ask({ title: 'Wofür wird die Fläche genutzt?', cancel: 'no',
        body: '<p class="hint" style="margin-top:0">Eine oder mehrere Nutzungen, z. B. Küche und Esszimmer im offenen Wohnbereich. Jede Nutzung bekommt eigene Aufgaben.</p>' +
          '<div class="chips" data-uses>' + ROOM_TYPES.map(function (t) { return chip('data-kind="' + t[0] + '"', here.some(function (r) { return r.kind === t[0]; }), t[2] + ' ' + esc(t[1])); }).join('') +
          other.map(function (r) { return chip('data-rid="' + esc(r.id) + '"', true, esc(r.emoji + ' ' + r.name)); }).join('') + '</div>' +
          (free.length ? '<div class="field" style="margin-top:12px"><span class="lb">Noch ohne Fläche</span><div class="chips" data-uses>' + free.map(function (r) { return chip('data-rid="' + esc(r.id) + '"', false, esc(r.emoji + ' ' + r.name)); }).join('') + '</div></div>' : '') +
          '<div class="field" style="margin-top:12px"><label for="useOwn">Eigene Nutzung</label><input class="inp" id="useOwn" maxlength="30" placeholder="z. B. Leseecke"></div>',
        init: function (bd) { bd.onclick = function (e) { var c = e.target.closest('[data-uses] .chip'); if (c) { c.classList.toggle('on'); c.setAttribute('aria-pressed', c.classList.contains('on')); } }; },
        buttons: [['no', 'Abbrechen', 'ghost'], ['ok', 'Übernehmen', '']] }).then(function (v) {
        if (v !== 'ok') return;
        var bd = $('askBody');
        bd.querySelectorAll('[data-kind]').forEach(function (c) {
          var k = c.dataset.kind, has = here.filter(function (r) { return r.kind === k; });
          if (c.classList.contains('on') && !has.length) { var t = rtype(k), nr = { id: 'n' + (++tmpId), name: nextName(f, t[1]), emoji: t[2], kind: k, area: a.id, cells: null, x: 0, y: 0, w: 1, h: 1 }; boxFromArea(nr, a); f.rooms.push(nr); }
          if (!c.classList.contains('on') && has.length) f.rooms = f.rooms.filter(function (r) { return has.indexOf(r) < 0; });
        });
        bd.querySelectorAll('[data-rid]').forEach(function (c) {
          var r = f.rooms.filter(function (x) { return x.id === c.dataset.rid; })[0]; if (!r) return;
          if (c.classList.contains('on')) { r.area = a.id; boxFromArea(r, a); }
          else if (r.area === a.id) r.area = null;
        });
        var own = ($('useOwn').value || '').trim();
        if (own) { var orr = { id: 'n' + (++tmpId), name: nextName(f, own), emoji: '🚪', kind: '', area: a.id, cells: null, x: 0, y: 0, w: 1, h: 1 }; boxFromArea(orr, a); f.rooms.push(orr); }
        draw();
      });
    }
    function guessRoom(m) {
      var want = /spül/i.test(m.name) ? ['kueche'] : /wasch|trock/i.test(m.name) ? ['wasch', 'bad', 'keller'] : [];
      for (var i = 0; i < want.length; i++) for (var j = 0; j < W.floors.length; j++) {
        var r = W.floors[j].rooms.filter(function (x) { return x.kind === want[i]; })[0]; if (r) return r.id;
      }
      return '';
    }
    function body4() {
      var ms = S.machines || [], opts = function (val) {
        return '<option value="">Kein bestimmter Ort</option>' + floorsTopDown().map(function (f) {
          return '<optgroup label="' + esc(f.name) + '">' + f.rooms.map(function (r) { return '<option value="' + esc(r.id) + '"' + (val === r.id ? ' selected' : '') + '>' + esc(r.emoji + ' ' + r.name) + '</option>'; }).join('') + '</optgroup>';
        }).join('');
      };
      return '<p class="hint" style="margin-top:0">Für jede Etage ein Rhythmus. Die Aufgaben wechseln sich zwischen euch ab und lassen sich Raum für Raum abhaken, auch mit Pause.</p>' +
        floorsTopDown().filter(function (f) { return f.rooms.length; }).map(function (f) {
          return '<section class="card room-pick"><h3>' + esc(f.emoji + ' ' + f.name) + ' <small class="muted">' + f.rooms.length + ' Räume</small></h3>' + PLAN_TASKS.map(function (p) {
            var ex = existing(f, p[0]);
            if (ex) return '<div class="field"><span class="lb">' + p[2] + ' ' + esc(p[1]) + '</span><p class="muted" style="margin:0">Schon angelegt: ' + esc(rhythm(ex)) + '</p></div>';
            var key = f.id + ':' + p[0], val = key in W.freq ? W.freq[key] : (p[0] === 'saugen' && !/keller|garten|au(ß|ss)en/i.test(f.name) ? 'w2' : '');
            W.freq[key] = val;
            return '<div class="field"><span class="lb">' + p[2] + ' ' + esc(p[1]) + '</span>' + seg(key, PLAN_FREQ, val) + '</div>';
          }).join('') + '</section>';
        }).join('') +
        (ms.length ? '<div class="sec-h" style="margin-top:6px"><h2>Wo stehen die Maschinen?</h2></div>' + ms.map(function (m) {
          if (!W.mach[m.id]) W.mach[m.id] = guessRoom(m);
          return '<div class="field"><label for="wm' + m.id + '">' + esc(m.emoji + ' ' + m.name) + '</label><select class="inp" id="wm' + m.id + '" data-wm="' + m.id + '">' + opts(W.mach[m.id]) + '</select></div>';
        }).join('') : '');
    }
    function draw() {
      var b = $('dlgBody'), y = b.scrollTop;
      $('dlgEyebrow').textContent = 'Etagenplan · Schritt ' + W.step + ' von 4';
      $('dlgTitle').textContent = TITLES[W.step];
      b.innerHTML = '<div class="steps" aria-hidden="true">' + [1, 2, 3, 4].map(function (s) { return '<span class="' + (s < W.step ? 'ok' : s === W.step ? 'on' : '') + '"></span>'; }).join('') + '</div>' +
        [null, body1, body2, body3, body4][W.step]();
      $('dlgFoot').innerHTML = (W.step > 1 ? '<button class="btn ghost left" type="button" data-back>Zurück</button>' : '<button class="btn ghost left" type="button" data-close>Abbrechen</button>') +
        (W.step < 4 ? '<button class="btn" type="button" data-next>Weiter</button>' : '') + '<button class="btn' + (W.step < 4 ? ' ghost' : '') + '" type="button" data-submit>Plan speichern</button>';
      $('dlgFoot').hidden = false;
      var bk = $('dlgFoot').querySelector('[data-back]'); if (bk) bk.onclick = function () { go(W.step - 1); };
      var nx = $('dlgFoot').querySelector('[data-next]'); if (nx) nx.onclick = function () { go(W.step + 1); };
      // Ohne fertigen Plan erst bis zum Ende durchgehen
      var sv = $('dlgFoot').querySelector('[data-submit]'); if (sv && W.step < 4 && fresh) sv.hidden = true;
      b.scrollTop = y;
      if (W.step === 3 && W.afterDraw) W.afterDraw();
    }
    function go(s) {
      if (W.step === 1 && s > 1) {
        W.floors = W.floors.filter(function (f) { return f.name.trim(); });
        if (!W.floors.length) { $('dlgBody').insertAdjacentHTML('afterbegin', '<p class="err">Bitte mindestens eine Etage anlegen.</p>'); return; }
        // neue Etagen bekommen Vorschlaege fuer Raeume
        W.floors.forEach(function (f) {
          if (W.seeded[f.id]) return; W.seeded[f.id] = true;
          if (!f.rooms.length) defaultKinds(f.name, W.floors.length === 1).forEach(function (k) { newRoom(f, k); });
        });
      }
      if (s === 3 && W.step < 3) { var g = W.floors.filter(function (f) { return /erd|wohnung/i.test(f.name); })[0]; W.cur = g ? W.floors.indexOf(g) : W.floors.length - 1; }
      if (W.cur >= W.floors.length) W.cur = 0;
      W.step = s; W.sel = null; draw(); $('dlgBody').scrollTop = 0;
    }
    openDlg({ eyebrow: 'Etagenplan', title: TITLES[W.step], body: '', foot: ' ',
      init: function (b) {
        draw();
        b.addEventListener('input', function (e) {
          var n = e.target.dataset.fname; if (n != null) { var fl = W.floors[+n]; fl.name = e.target.value; if (!W.seeded[fl.id]) fl.emoji = floorEmoji(e.target.value); }
          if (e.target.id === 'rN') { var r = selRoom(); if (r && e.target.value.trim()) { r.name = e.target.value; var el = b.querySelector('.room.sel .rn'); if (el) el.textContent = e.target.value; } }
        });
        b.addEventListener('change', function (e) {
          if (e.target.dataset.wm) W.mach[e.target.dataset.wm] = e.target.value;
          // umbenannt: liegt jetzt ein gleichnamiger Raum an?
          if (e.target.id === 'rN' && selRoom()) { draw(); checkMerge(W.floors[W.cur], selRoom()); }
        });
        b.addEventListener('click', function (e) {
          var bt = e.target.closest('button'); if (!bt || bt.closest('.plan.edit')) return;
          var d = bt.dataset, f = W.floors[W.cur];
          if (d.bld != null) { W.floors = BUILDINGS[+d.bld][2].map(function (n) { return { id: 'n' + (++tmpId), name: n, emoji: floorEmoji(n), rooms: [] }; }); W.seeded = {}; return draw(); }
          if (d.fem != null) { var x = W.floors[+d.fem]; x.emoji = FLOOR_EMOJI[(FLOOR_EMOJI.indexOf(x.emoji) + 1) % FLOOR_EMOJI.length]; W.seeded[x.id] = W.seeded[x.id] || 'emoji'; return draw(); }
          if (d.fdel != null) { W.floors.splice(+d.fdel, 1); return draw(); }
          if (d.fadd) {
            var top = d.fadd === 'top', ups = W.floors.filter(function (z) { return /obergeschoss/i.test(z.name); }).length;
            var nm = !top ? 'Keller' : !W.floors.length ? 'Erdgeschoss' : ups ? (ups + 1) + '. Obergeschoss' : 'Obergeschoss';
            if (top && ups === 1) W.floors.forEach(function (z) { if (/^Obergeschoss$/.test(z.name)) z.name = '1. Obergeschoss'; });
            var nf = { id: 'n' + (++tmpId), name: nm, emoji: floorEmoji(nm), mode: 'raster', drawing: null, rooms: [] };
            if (top) W.floors.push(nf); else W.floors.unshift(nf);
            return draw();
          }
          if (d.ra) { var p = d.ra.split(':'); newRoom(W.floors[+p[0]], p[1]); return draw(); }
          if (d.rm) { var q = d.rm.split(':'), fq = W.floors[+q[0]], last = fq.rooms.filter(function (r) { return r.kind === q[1]; }).pop(); fq.rooms.splice(fq.rooms.indexOf(last), 1); return draw(); }
          if (d.rx) { var z = d.rx.split(':'), fz = W.floors[+z[0]]; fz.rooms = fz.rooms.filter(function (r) { return r.id !== z[1]; }); return draw(); }
          if (d.rown != null) { newRoom(W.floors[+d.rown], '', 'Raum', '🚪'); return draw(); }
          if (d.wfloor != null) { W.cur = +d.wfloor; W.sel = null; W.zoom = 1; W.pan = [0, 0]; return draw(); }
          if (d.tool) { W.tool = d.tool; return draw(); }
          if (d.dtool) { W.dtool = d.dtool; W.dsel = null; return draw(); }
          if (d.zoom) { var z0 = W.zoom || 1, zc = [(W.pan || [0, 0])[0] + COLS / z0 / 2, (W.pan || [0, 0])[1] + ROWS / z0 / 2]; W.zoom = Math.max(1, Math.min(4, z0 * (+d.zoom > 0 ? 1.5 : 1 / 1.5))); W.pan = [zc[0] - COLS / W.zoom / 2, zc[1] - ROWS / W.zoom / 2]; return W.afterDraw && W.afterDraw(); }
          if ('fmode' in d) return askConvert(f);
          if (d.fmt != null) { var mf = W.floors[+d.fmt]; if (mf.mode === 'zeichnen') { if (mf.drawing && (mf.drawing.walls.length || mf.drawing.bounds.length)) { toast('Zurück zum Raster geht nicht, die Zeichnung bleibt'); return; } mf.mode = 'raster'; mf.drawing = null; return draw(); } if (S.floors.some(function (z) { return z.id === mf.id && z.rooms.length; })) { W.cur = W.floors.indexOf(mf); return askConvert(mf); } mf.mode = 'zeichnen'; mf.drawing = emptyDrawing(); mf.rooms.forEach(function (r) { r.cells = null; r.area = null; }); return draw(); }
          if ('pack' in d) { pack(f, true); return draw(); }
          if ('radd' in d) { var nr = newRoom(f, '', 'Raum', '🚪'); pack(f, false); W.sel = nr.id; return draw(); }
          if ('rdel' in d) { f.rooms = f.rooms.filter(function (r) { return r.id !== W.sel; }); W.sel = null; return draw(); }
          if (d.rs) {
            var sr = selRoom(), ax = d.rs[0], dv = +d.rs.slice(1), old = sr[ax];
            sr[ax] = Math.max(1, Math.min(ax === 'w' ? COLS - sr.x : ROWS - sr.y, old + dv)); if (overlaps(f, sr)) { sr[ax] = old; toast('Da liegt schon ein Raum'); } return draw();
          }
          var em = e.target.closest('[data-remoji] button'); if (em) { selRoom().emoji = em.textContent; return draw(); }
          var sg = e.target.closest('[data-seg] button');
          if (sg) { sg.parentNode.querySelectorAll('button').forEach(function (y) { y.classList.toggle('on', y === sg); }); W.freq[sg.parentNode.dataset.seg] = sg.dataset.val; }
        });
        // Raster-Editor (Schritt 3). Verschieben: Raum ziehen, Ecke unten rechts aendert die Groesse (nur Rechtecke),
        // ohne Bewegung ist es ein Antippen (Raum auswaehlen). Malen (Feld/Halb/Diagonal/Radieren): auf dem Raster.
        b.addEventListener('pointerdown', function (e) {
          if (e.button > 0) return;
          var f = W.floors[W.cur]; if (!f || f.mode === 'zeichnen') return;
          var plan = e.target.closest('.plan.edit'); if (!plan) return;
          if (W.tool !== 'move') { e.preventDefault(); return paintStart(e, plan, f); }
          var el = e.target.closest('.room'); if (!el) return;
          var r = f.rooms.filter(function (x) { return x.id === el.dataset.rid; })[0]; if (!r) return;
          e.preventDefault();
          var box = plan.getBoundingClientRect(), cw = box.width / COLS, ch = box.height / ROWS, rz = !!e.target.closest('.rz') && !shaped(r);
          var st = { x: r.x, y: r.y, w: r.w, h: r.h, cells: r.cells, px: e.clientX, py: e.clientY }, moved = false;
          var sb = shaped(r) ? G.bbox(r.cells) : null;
          try { el.setPointerCapture(e.pointerId); } catch (x) {}
          el.classList.add('drag');
          function mv(ev) {
            var dx = Math.round((ev.clientX - st.px) / cw), dy = Math.round((ev.clientY - st.py) / ch);
            if (Math.abs(ev.clientX - st.px) + Math.abs(ev.clientY - st.py) > 6) moved = true;
            if (sb) {
              dx = Math.max(-sb.x, Math.min(COLS - sb.w - sb.x, dx)); dy = Math.max(-sb.y, Math.min(ROWS - sb.h - sb.y, dy));
              r.cells = G.shift(st.cells, dx, dy); r.x = sb.x + dx; r.y = sb.y + dy;
            } else if (rz) { r.w = Math.max(1, Math.min(COLS - r.x, st.w + dx)); r.h = Math.max(1, Math.min(ROWS - r.y, st.h + dy)); }
            else { r.x = Math.max(0, Math.min(COLS - r.w, st.x + dx)); r.y = Math.max(0, Math.min(ROWS - r.h, st.y + dy)); }
            el.style.left = 100 * r.x / COLS + '%'; el.style.top = 100 * r.y / ROWS + '%';
            if (!sb) { el.style.width = 100 * r.w / COLS + '%'; el.style.height = 100 * r.h / ROWS + '%'; }
            el.classList.toggle('bad', overlaps(f, r));
          }
          function up(ev) {
            if (ev && ev.type === 'pointerup') mv(ev);
            el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
            var bad = overlaps(f, r);
            if (bad) { r.x = st.x; r.y = st.y; r.w = st.w; r.h = st.h; r.cells = st.cells; if (moved) toast('Da liegt schon ein Raum'); }
            if (!moved) W.sel = W.sel === r.id ? null : r.id;
            draw();
            if (!moved && W.sel) { var ed = $('dlgBody').querySelector('.room-edit'); if (ed) ed.scrollIntoView({ block: 'nearest' }); }
            if (moved && !bad) checkMerge(f, r);
          }
          el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
        });
        // ---- Zeichen-Editor: Zeigen, Ziehen, Zoomen (zwei Finger oder + / −)
        var ptrs = {}, op = null;
        function zoomer() { return $('dlgBody').querySelector('.plan.draw.edit .zoomer'); }
        function applyZoom() {
          var z = zoomer(); if (!z) return;
          W.zoom = Math.max(1, Math.min(4, W.zoom || 1)); W.pan = W.pan || [0, 0];
          W.pan[0] = Math.max(0, Math.min(COLS - COLS / W.zoom, W.pan[0])); W.pan[1] = Math.max(0, Math.min(ROWS - ROWS / W.zoom, W.pan[1]));
          z.style.transform = W.zoom > 1 ? 'scale(' + W.zoom + ') translate(' + (-100 * W.pan[0] / COLS) + '%,' + (-100 * W.pan[1] / ROWS) + '%)' : '';
          paintEdit(W.floors[W.cur]);
        }
        W.afterDraw = applyZoom;
        function ppu() { var z = zoomer(); return z ? z.getBoundingClientRect().width / COLS : 50; }
        function unitAt(ev) { var r = zoomer().getBoundingClientRect(); return [(ev.clientX - r.left) / r.width * COLS, (ev.clientY - r.top) / r.height * ROWS]; }
        function ends(d) {
          var a = [];
          ['walls', 'bounds'].forEach(function (k) { (d[k] || []).forEach(function (s, i) { a.push({ k: k, i: i, j: 0, p: [s[0], s[1]] }, { k: k, i: i, j: 2, p: [s[2], s[3]] }); }); });
          return a;
        }
        // auf Wandenden (in Reichweite) oder halbe Felder einrasten
        function snap(d, p, R, skip) {
          var best = null;
          ends(d).forEach(function (e) {
            if (skip && skip(e)) return;
            var dd = Math.hypot(e.p[0] - p[0], e.p[1] - p[1]); if (dd < R && (!best || dd < best.d)) best = { d: dd, p: e.p };
          });
          if (best) return best.p.slice();
          return [Math.max(0, Math.min(COLS, Math.round(p[0] * 2) / 2)), Math.max(0, Math.min(ROWS, Math.round(p[1] * 2) / 2))];
        }
        function paintEdit(f, extra) {
          var z = zoomer(); if (!z || !f || f.mode !== 'zeichnen') return;
          var d = f.drawing, r = 8 / ppu(), dw = z.querySelector('.dw'), de = z.querySelector('.dedit');
          if (!de) { z.insertAdjacentHTML('beforeend', '<svg class="dedit" viewBox="0 0 ' + COLS + ' ' + ROWS + '" preserveAspectRatio="none" aria-hidden="true"></svg>'); de = z.querySelector('.dedit'); }
          dw.innerHTML = drawStrokes(d, W.dsel);
          var seen = {};
          de.innerHTML = (W.dtool === 'move' || W.dtool === 'wand' || W.dtool === 'grenze' ? ends(d).filter(function (e) { var k = e.p.join(','); if (seen[k]) return false; return (seen[k] = 1); }).map(function (e) {
            return '<circle class="hd" cx="' + fx(e.p[0]) + '" cy="' + fx(e.p[1]) + '" r="' + fx(r) + '" style="stroke-width:' + fx(r / 3) + '"/>'; }).join('') : '') + (extra || '');
        }
        function nearest(d, kinds, p, R) {
          var best = null;
          kinds.forEach(function (k) { (d[k] || []).forEach(function (s, i) { var q = G.nearSeg(s, p[0], p[1]); if (q.d < R && (!best || q.d < best.d)) best = { k: k, i: i, d: q.d, t: q.t, len: q.len }; }); });
          return best;
        }
        function nearOpening(d, p, R) {
          var best = null;
          ['doors', 'windows'].forEach(function (k) { (d[k] || []).forEach(function (o, i) {
            var g = onWall(d, o); if (!g) return;
            var c = [(g.p1[0] + g.p2[0]) / 2, (g.p1[1] + g.p2[1]) / 2], dd = Math.hypot(c[0] - p[0], c[1] - p[1]);
            if (dd < Math.max(R, g.b / 2) && (!best || dd < best.d)) best = { k: k, i: i, d: dd };
          }); });
          return best;
        }
        function removeWall(d, k, i) {
          d[k].splice(i, 1);
          if (k === 'walls') ['doors', 'windows'].forEach(function (z) {
            d[z] = d[z].filter(function (o) { return o.w !== i; }).map(function (o) { return o.w > i ? Object.assign({}, o, { w: o.w - 1 }) : o; });
          });
        }
        b.addEventListener('pointerdown', function (e) {
          var f = W.floors[W.cur]; if (!f || f.mode !== 'zeichnen' || e.button > 0) return;
          var plan = e.target.closest('.plan.draw.edit'); if (!plan) return;
          e.preventDefault();
          try { plan.setPointerCapture(e.pointerId); } catch (x) {}
          ptrs[e.pointerId] = [e.clientX, e.clientY];
          var ids = Object.keys(ptrs);
          if (ids.length === 2) {
            // zwei Finger: Zoomen und Verschieben; angefangene Linie verwerfen
            var a = ptrs[ids[0]], c = ptrs[ids[1]];
            if (op && op.undo) op.undo();
            op = { type: 'pinch', d0: Math.hypot(a[0] - c[0], a[1] - c[1]), z0: W.zoom || 1, mid: unitAt({ clientX: (a[0] + c[0]) / 2, clientY: (a[1] + c[1]) / 2 }) };
            return;
          }
          if (ids.length > 2) return;
          var d = f.drawing, p = unitAt(e), touch = e.pointerType === 'touch', R = (touch ? 20 : 12) / ppu(), R2 = Math.max(R, 0.3);
          var t = W.dtool;
          W.dsel = null;
          if (t === 'wand' || t === 'grenze') { var s0 = snap(d, p, R); op = { type: 'line', k: t === 'wand' ? 'walls' : 'bounds', a: s0, b: s0, R: R }; return paintEdit(f, line(s0, s0, 'pv')); }
          if (t === 'move') {
            var hit = ends(d).filter(function (x) { return Math.hypot(x.p[0] - p[0], x.p[1] - p[1]) < R; });
            if (hit.length) {
              var at = hit.sort(function (x, y) { return Math.hypot(x.p[0] - p[0], x.p[1] - p[1]) - Math.hypot(y.p[0] - p[0], y.p[1] - p[1]); })[0].p.slice();
              var all = ends(d).filter(function (x) { return Math.abs(x.p[0] - at[0]) < 1e-6 && Math.abs(x.p[1] - at[1]) < 1e-6; });
              op = { type: 'corner', list: all, from: at, R: R, before: JSON.stringify(d) }; return;
            }
            var opn = nearOpening(d, p, R2);
            if (opn) { op = { type: 'slide', k: opn.k, i: opn.i }; W.dsel = { kind: opn.k, i: opn.i }; return paintEdit(f); }
            op = { type: 'pan', start: [e.clientX, e.clientY], pan0: (W.pan || [0, 0]).slice(), target: e.target, moved: false }; return;
          }
          if (t === 'tuer' || t === 'fenster') {
            var k = t === 'tuer' ? 'doors' : 'windows', ex = nearOpening(d, p, R2);
            if (ex && ex.k === k) {
              var o = d[k][ex.i];
              if (k === 'doors') o.f = ((o.f || 0) + 1) % 4; else o.b = o.b >= 2 ? 0.5 : o.b + 0.5;
            } else {
              var w = nearest(d, ['walls'], p, R2); if (!w) { toast(t === 'tuer' ? 'Türen gehören auf eine Wand' : 'Fenster gehören auf eine Wand'); return; }
              var bw = Math.min(k === 'doors' ? 1 : 1.5, w.len);
              d[k].push({ w: w.i, t: fx(w.t), b: bw, f: 0 });
              if (k === 'windows') delete d[k][d[k].length - 1].f;
            }
            op = null; return paintEdit(f);
          }
          if (t === 'loeschen') {
            var del = nearOpening(d, p, R2);
            if (del) d[del.k].splice(del.i, 1);
            else { var ln = nearest(d, ['walls', 'bounds'], p, R2); if (!ln) return; removeWall(d, ln.k, ln.i); recalcAreas(f); }
            op = null; return draw();
          }
          if (t === 'nutzung') {
            var ar = (d.areas || []).filter(function (z) { return G.inPoly(z.pts, p[0], p[1]); });
            ar.sort(function (x, y) { return G.polyArea(x.pts) - G.polyArea(y.pts); });
            if (!ar.length) { toast('Hier ist keine geschlossene Fläche. Wände oder Grenzen schließen sie.'); return; }
            op = null; delete ptrs[e.pointerId]; return askUses(f, ar[0]);
          }
        });
        b.addEventListener('pointermove', function (e) {
          if (!(e.pointerId in ptrs)) return;
          ptrs[e.pointerId] = [e.clientX, e.clientY];
          var f = W.floors[W.cur]; if (!op || !f) return;
          var d = f.drawing;
          if (op.type === 'pinch') {
            var ids = Object.keys(ptrs); if (ids.length < 2) return;
            var a = ptrs[ids[0]], c = ptrs[ids[1]], dist = Math.hypot(a[0] - c[0], a[1] - c[1]);
            W.zoom = Math.max(1, Math.min(4, op.z0 * dist / (op.d0 || 1)));
            var zr = zoomer().parentNode.getBoundingClientRect(), mx = ((a[0] + c[0]) / 2 - zr.left) / zr.width, my = ((a[1] + c[1]) / 2 - zr.top) / zr.height;
            W.pan = [op.mid[0] - mx * COLS / W.zoom, op.mid[1] - my * ROWS / W.zoom];
            return applyZoom();
          }
          var p = unitAt(e);
          if (op.type === 'line') { op.b = snap(d, p, op.R); return paintEdit(f, line(op.a, op.b, 'pv')); }
          if (op.type === 'corner') {
            var np = snap(d, p, op.R, function (x) { return op.list.some(function (y) { return y.k === x.k && y.i === x.i && y.j === x.j; }); });
            op.list.forEach(function (x) { var s = d[x.k][x.i]; s[x.j] = np[0]; s[x.j + 1] = np[1]; });
            return paintEdit(f);
          }
          if (op.type === 'slide') { var o = d[op.k][op.i], s = d.walls[o.w]; if (s) o.t = fx(G.nearSeg(s, p[0], p[1]).t); return paintEdit(f); }
          if (op.type === 'pan') {
            var dx = e.clientX - op.start[0], dy = e.clientY - op.start[1];
            if (Math.abs(dx) + Math.abs(dy) > 6) op.moved = true;
            if ((W.zoom || 1) > 1) { W.pan = [op.pan0[0] - dx / ppu(), op.pan0[1] - dy / ppu()]; applyZoom(); }
          }
        });
        function drawUp(e) {
          if (!(e.pointerId in ptrs)) return;
          delete ptrs[e.pointerId];
          var f = W.floors[W.cur]; if (!op || !f) return;
          var d = f.drawing, o = op;
          if (o.type === 'pinch') { if (!Object.keys(ptrs).length) op = null; return; }
          op = null;
          if (o.type === 'line') {
            if (Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) < 0.25) return paintEdit(f);
            d[o.k].push([o.a[0], o.a[1], o.b[0], o.b[1]]); recalcAreas(f); return draw();
          }
          if (o.type === 'corner') {
            // Wand auf Laenge null weg
            ['walls', 'bounds'].forEach(function (k) { for (var i = d[k].length - 1; i >= 0; i--) { var s = d[k][i]; if (Math.hypot(s[2] - s[0], s[3] - s[1]) < 0.01) removeWall(d, k, i); } });
            recalcAreas(f); return draw();
          }
          if (o.type === 'slide') return draw();
          if (o.type === 'pan' && !o.moved) {
            var rb = o.target && o.target.closest && o.target.closest('[data-rid]');
            W.sel = rb ? (W.sel === rb.dataset.rid ? null : rb.dataset.rid) : null; draw();
            if (W.sel) { var ed = $('dlgBody').querySelector('.room-edit'); if (ed) ed.scrollIntoView({ block: 'nearest' }); }
          }
        }
        b.addEventListener('pointerup', drawUp); b.addEventListener('pointercancel', drawUp);
        // ---- Malen
        function cellAt(plan, ev) {
          var box = plan.getBoundingClientRect(), gx = (ev.clientX - box.left) / box.width * COLS, gy = (ev.clientY - box.top) / box.height * ROWS;
          var cx = Math.floor(gx), cy = Math.floor(gy);
          if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return null;
          return { x: cx, y: cy, fx: gx - cx, fy: gy - cy };
        }
        function pieceOf(r, x, y) { var c = G.cellsOf(r).filter(function (c) { return c[0] === x && c[1] === y; })[0]; return c ? c[2] : null; }
        // Raum, dessen Stueck unter dem Punkt liegt (gewaehlter Raum zuerst)
        function hit(f, p) {
          var list = f.rooms.slice().sort(function (a, b) { return (b.id === W.sel) - (a.id === W.sel); });
          return list.filter(function (r) { var pc = pieceOf(r, p.x, p.y); return pc && G.pieceHas(pc, p.fx, p.fy); })[0] || null;
        }
        function othersIn(f, r, x, y) { return f.rooms.filter(function (o) { return o !== r; }).map(function (o) { return pieceOf(o, x, y); }).filter(Boolean); }
        function canPut(f, r, x, y, form) { var o = othersIn(f, r, x, y); return !o.length || (o.length === 1 && G.fits(o[0], form)); }
        function withCell(r, x, y, form) {
          var c = G.cellsOf(r).filter(function (c) { return !(c[0] === x && c[1] === y); });
          if (form) c.push([x, y, form]);
          return G.normalize(c);
        }
        function setCells(r, cells) { r.cells = cells; var bb = G.bbox(cells); r.x = bb.x; r.y = bb.y; r.w = bb.w; r.h = bb.h; }
        function paintStart(e, plan, f) {
          var p = cellAt(plan, e); if (!p) return;
          var under = hit(f, p), r = selRoom();
          // ein anderer Raum unter dem Finger: der wird gewaehlt (Radieren nimmt jeden Raum)
          if (W.tool !== 'radier' && under && under !== r) { W.sel = under.id; return draw(); }
          if (W.tool !== 'radier' && !r) { toast('Erst einen Raum antippen'); return; }
          var snap = f.rooms.map(function (x) { return { r: x, cells: x.cells, x: x.x, y: x.y, w: x.w, h: x.h }; }), touched = {}, warn = '';
          function redraw() { plan.innerHTML = planInner(f, { edit: true, cls: function (x) { return (x.id === W.sel ? 'sel' : '') + (overlaps(f, x) ? ' bad' : ''); } }); }
          function apply(q) {
            if (W.tool === 'feld') {
              var own = pieceOf(r, q.x, q.y); if (own === 'F') return;
              if (!canPut(f, r, q.x, q.y, 'F')) { warn = 'Da liegt schon ein Raum'; return; }
              var nc = withCell(r, q.x, q.y, 'F');
              if (G.components(nc).length > 1) { warn = 'Felder müssen am Raum anliegen'; return; }
              setCells(r, nc); touched[r.id] = r;
            } else if (W.tool === 'halb' || W.tool === 'diag') {
              var list = W.tool === 'halb' ? G.HALVES : G.DIAGS, cur = pieceOf(r, q.x, q.y), oth = othersIn(f, r, q.x, q.y);
              var order = [];
              if (oth.length === 1 && G.COMP[oth[0]] && list.indexOf(G.COMP[oth[0]]) >= 0) order.push(G.COMP[oth[0]]);
              var i0 = list.indexOf(cur);
              for (var k = 1; k <= 4; k++) order.push(list[(i0 + k + 4) % 4]);
              if (i0 < 0) order = order.concat([]);
              var done = order.filter(function (fm) { return fm !== cur; }).some(function (fm) {
                if (!canPut(f, r, q.x, q.y, fm)) return false;
                var c2 = withCell(r, q.x, q.y, fm); if (G.components(c2).length > 1) return false;
                setCells(r, c2); touched[r.id] = r; return true;
              });
              if (!done) warn = oth.length ? 'Hier passt nur die andere Hälfte' : 'So hängt das Stück nicht am Raum';
            } else {
              var v = hit(f, q); if (!v) return;
              var rest = withCell(v, q.x, q.y, null);
              if (!rest.length) { warn = 'Den letzten Rest entfernt „Raum entfernen“'; return; }
              setCells(v, rest); touched[v.id] = v;
            }
          }
          apply(p); redraw();
          var last = p.x + ',' + p.y, multi = W.tool === 'feld' || W.tool === 'radier';
          try { plan.setPointerCapture(e.pointerId); } catch (x) {}
          function mv(ev) {
            if (!multi) return;
            var q = cellAt(plan, ev); if (!q) return;
            var k = q.x + ',' + q.y;
            if (W.tool === 'feld' && k === last) return;
            last = k; var before = JSON.stringify(f.rooms.map(function (x) { return x.cells; }));
            apply(q);
            if (JSON.stringify(f.rooms.map(function (x) { return x.cells; })) !== before) redraw();
          }
          function up() {
            plan.removeEventListener('pointermove', mv); plan.removeEventListener('pointerup', up); plan.removeEventListener('pointercancel', up);
            var ids = Object.keys(touched);
            // Rechtecke bleiben Rechtecke (cells = null), damit unveraenderte Raeume wie bisher gespeichert werden
            ids.forEach(function (id) { var x = touched[id]; if (x.cells && G.isRect(x.cells)) { var bb = G.bbox(x.cells); x.cells = null; x.x = bb.x; x.y = bb.y; x.w = bb.w; x.h = bb.h; } });
            if (warn && !ids.length) toast(warn);
            draw();
            var split = ids.map(function (id) { return touched[id]; }).filter(function (x) { return shaped(x) && G.components(x.cells).length > 1; })[0];
            if (split) return askSplit(f, split, snap);
            ids.forEach(function (id) { if (W.tool !== 'radier') checkMerge(f, touched[id]); });
          }
          plan.addEventListener('pointermove', mv); plan.addEventListener('pointerup', up); plan.addEventListener('pointercancel', up);
        }
        // Radieren hat einen Raum zerteilt: in mehrere Raeume teilen oder zuruecknehmen
        function askSplit(f, r, snap) {
          var parts = G.components(r.cells), b = G.bbox(r.cells);
          var prev = '<div class="ask-prev" style="aspect-ratio:' + b.w + ' / ' + b.h + '"><svg viewBox="0 0 ' + b.w + ' ' + b.h + '">' + parts.map(function (pc, i) {
            return '<path class="p' + Math.min(i, 2) + '" d="' + G.pathD(pc, b.x, b.y) + '"/>'; }).join('') + '</svg></div>';
          ask({ title: parts.length === 2 ? 'In zwei Räume teilen?' : 'In ' + parts.length + ' Räume teilen?', cancel: 'back',
            body: '<p>Durch das Radieren hängt „' + esc(r.name) + '“ nicht mehr zusammen. Der größte Teil bleibt „' + esc(r.name) + '“ mit seinen Aufgaben, der Rest wird zu eigenen Räumen.</p>' + prev,
            buttons: [['back', 'Zurück', 'ghost'], ['split', 'Teilen', '']] }).then(function (v) {
            if (v === 'split') {
              setCells(r, parts[0]);
              parts.slice(1).forEach(function (pc) {
                var bb = G.bbox(pc), nr = { id: 'n' + (++tmpId), name: nextName(f, r.name.replace(/ \d+$/, '')), emoji: r.emoji, kind: r.kind, x: bb.x, y: bb.y, w: bb.w, h: bb.h, cells: G.isRect(pc) ? null : pc };
                f.rooms.push(nr);
              });
              if (G.isRect(r.cells)) r.cells = null;
            } else snap.forEach(function (s) { s.r.cells = s.cells; s.r.x = s.x; s.r.y = s.y; s.r.w = s.w; s.r.h = s.h; });
            draw();
          });
        }
        // Gleichnamiger Raum liegt an: fragen, ob zusammenfuehren (je Paar nur einmal, wenn "Getrennt lassen")
        function checkMerge(f, r) {
          var o = f.rooms.filter(function (x) {
            return x !== r && x.x >= 0 && sameName(x.name, r.name) && !W.noMerge[[x.id, r.id].sort().join('|')] && G.touching(G.cellsOf(x), G.cellsOf(r));
          })[0];
          if (!o) return;
          var big = G.surface(G.cellsOf(o)) > G.surface(G.cellsOf(r)) ? o : r, small = big === o ? r : o;
          var uni = G.normalize(G.cellsOf(big).concat(G.cellsOf(small))), b = G.bbox(uni);
          var prev = '<div class="ask-prev" style="aspect-ratio:' + b.w + ' / ' + b.h + '"><svg viewBox="0 0 ' + b.w + ' ' + b.h + '"><path class="p0" d="' + G.pathD(uni, b.x, b.y) + '"/></svg></div>';
          ask({ title: big.name.trim() + ' zusammenführen?', cancel: 'keep',
            body: '<p>Zwei Räume „' + esc(big.name.trim()) + '“ liegen jetzt aneinander. Zusammengeführt werden sie ein Raum in dieser Form; Aufgaben und Maschinen des kleineren ziehen mit.</p>' + prev,
            buttons: [['keep', 'Getrennt lassen', 'ghost'], ['merge', 'Zusammenführen', '']] }).then(function (v) {
            if (v !== 'merge') { W.noMerge[[o.id, r.id].sort().join('|')] = 1; return; }
            var snap = { rooms: f.rooms.slice(), cells: big.cells, x: big.x, y: big.y, w: big.w, h: big.h, merged: JSON.stringify(W.merged), mach: JSON.stringify(W.mach), sel: W.sel };
            if (G.isRect(uni)) { big.cells = null; big.x = b.x; big.y = b.y; big.w = b.w; big.h = b.h; } else setCells(big, uni);
            f.rooms = f.rooms.filter(function (x) { return x !== small; });
            Object.keys(W.merged).forEach(function (k) { if (W.merged[k] === small.id) W.merged[k] = big.id; });
            W.merged[small.id] = big.id;
            Object.keys(W.mach).forEach(function (k) { if (W.mach[k] === small.id) W.mach[k] = big.id; });
            W.sel = big.id; draw();
            toast(big.name.trim() + ' zusammengeführt', function () {
              f.rooms = snap.rooms; big.cells = snap.cells; big.x = snap.x; big.y = snap.y; big.w = snap.w; big.h = snap.h;
              W.merged = JSON.parse(snap.merged); W.mach = JSON.parse(snap.mach); W.sel = snap.sel;
              W.noMerge[[o.id, r.id].sort().join('|')] = 1; draw();
            });
          });
        }
      },
      submit: async function () {
        W.floors = W.floors.filter(function (f) { return f.name.trim(); });
        W.floors.forEach(function (f) { pack(f, false); });
        // cells: null = Rechteck (wie bisher), sonst die freie Form; merged: zusammengefuehrte Raeume
        var payload = { floors: W.floors.map(function (f) {
          return { id: f.id, name: f.name.trim(), emoji: f.emoji, mode: f.mode || 'raster', drawing: f.mode === 'zeichnen' ? f.drawing : null,
            rooms: f.rooms.map(function (r) {
              var c = shaped(r) ? G.normalize(r.cells) : null;
              if (c && G.isRect(c)) { var bb = G.bbox(c); r.x = bb.x; r.y = bb.y; r.w = bb.w; r.h = bb.h; c = null; }
              if (f.mode === 'zeichnen' && (!r.area || r.x < 0)) { r.x = Math.max(0, r.x); r.y = Math.max(0, r.y); r.w = Math.max(1, Math.min(16 - r.x, r.w)); r.h = Math.max(1, Math.min(12 - r.y, r.h)); }
              return { id: r.id, name: r.name.trim() || 'Raum', emoji: r.emoji, kind: r.kind, x: r.x, y: r.y, w: r.w, h: r.h, cells: f.mode === 'zeichnen' ? null : c, area: f.mode === 'zeichnen' ? r.area || null : null };
            }) };
        }), merged: W.merged };
        var map = await Api.rpc('hh_plan_save', { p_household: S.household, p: payload }) || {};
        var made = 0;
        if (W.step === 4) {
          for (var i = 0; i < W.floors.length; i++) {
            var f = W.floors[i], fid = map[f.id]; if (!fid || !f.rooms.length) continue;
            for (var j = 0; j < PLAN_TASKS.length; j++) {
              var p = PLAN_TASKS[j], v = W.freq[f.id + ':' + p[0]]; if (!v || existing(f, p[0])) continue;
              await Api.rpc('hh_task_save', { p_household: S.household, p: { title: (f.name.trim() + ' ' + p[1]).slice(0, 60), emoji: p[2], area: f.name.trim().slice(0, 30), effort: p[3],
                freq_unit: v[0] === 'm' ? 'monat' : 'woche', freq_n: +v.slice(1), weekdays: 0, mode: 'rotation', group_id: null, assignee: S.me, due: S.today,
                floor_id: fid, room_id: null, split: true } });
              made++;
            }
          }
          var ms = S.machines || [];
          for (var k = 0; k < ms.length; k++) {
            var want = W.mach[ms[k].id] ? map[W.mach[ms[k].id]] || null : null;
            if (want !== (ms[k].room_id || null))
              await Api.rpc('hh_machine_save', { p_household: S.household, p_id: ms[k].id, p_name: ms[k].name, p_emoji: ms[k].emoji, p_minutes: ms[k].minutes, p_room: want });
          }
        }
        closeDlg(); view = 'haushalt'; await load();
        toast('Etagenplan gespeichert' + (made ? ' · ' + made + (made === 1 ? ' Aufgabe' : ' Aufgaben') + ' angelegt' : ''));
      } });
  }

  // ---------------------------------------------------------------- Essensplaner (essen.js)
  document.addEventListener('toggle', function (e) { var k = e.target.dataset && e.target.dataset.sect; if (k) openSect[k] = e.target.open; }, true);

  // essen.js bekommt die Fenster und Helfer dieser Seite; der Reiter "Essen" laedt seine Daten selbst (hh_meal_state).
  window.HH = { esc: esc, openDlg: openDlg, closeDlg: closeDlg, ask: ask, toast: toast, errText: errText, userErr: userErr, confirmDlg: confirmDlg,
    state: function () { return S; }, isOpen: function () { return dlgOpen; } };

  // ---------------------------------------------------------------- Klicks
  // Zurueck fuehrt zum vorigen Reiter statt aus dem Haushalt heraus
  var merkeReiter = SkZurueck.reiter('hh', function (v) { view = v; filter = 'alle'; if (S) render(); window.scrollTo(0, 0); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button, .t-main, .row.click'); if (!b || !S) return;
    var t = function (id) { return S.tasks.filter(function (x) { return x.id === id; })[0]; };
    var d = b.dataset;
    if (d.v) { merkeReiter(view, d.v); view = d.v; filter = view === 'aufgaben' ? filter : 'alle'; render(); window.scrollTo(0, 0); return; }
    if (b.id === 'hhSwitch' || 'houses' in d) return housesDialog();
    if (b.id === 'meBtn') return meDialog();
    if (dlg.contains(b) && !('settings' in d) && !('houses' in d) && !('join' in d) && !('newHouse' in d)) return;   // Fenster regelt seine Knoepfe selbst
    if (d.steps) { openSteps[d.steps] = !openSteps[d.steps]; render(); return focusIn(main, 'data-steps', d.steps); }
    if (d.step) return toggleStep(d.stask, d.step, function () { render(); focusIn(main, 'data-step', d.step); });
    if (d.stepedit) return stepsDialog(t(d.stepedit));
    if (d.done) { var td = t(d.done); return td.split && td.rooms && td.rooms.length ? roomsDialog(td) : done(td); }
    if ('planNew' in d) return planWizard(1);
    if ('planEdit' in d) return planWizard(3);
    if (d.pfloor) { planFloor = d.pfloor; return render(); }
    if (d.room) { var rm = roomById(d.room); return rm && roomDialog(rm); }
    if (d.undo) return act(function () { return Api.rpc('hh_undo', { p_log: +d.undo }); }, 'Wieder offen');
    if (d.open) return details(t(d.open));
    if (d.wedit) return taskDialog((S.waiting || []).filter(function (x) { return x.id === d.wedit; })[0]);
    if ('calMake' in d) return calJoin(b);
    if ('calNo' in d) return act(function () { return Api.rpc('hh_calendar_hint', { p_household: S.household, p_off: true }); }, 'Ausgeblendet. Unter „Haushalt“ geht es jederzeit wieder.');
    if ('calShow' in d) return act(function () { return Api.rpc('hh_calendar_hint', { p_household: S.household, p_off: false }); });
    if ('fold' in d && !('group' in d)) { showDone = !showDone; return render(); }
    if (d.f) { filter = d.f; return render(); }
    if ('new' in d) return taskDialog(null);
    if ('newdauer' in d) return taskDialog(null, null, null, true);
    if ('darea' in d) { dauerArea = d.darea; return render(); }
    if ('tpl' in d) return templates();
    if ('invite' in d) return invite();
    if ('editHouse' in d) return houseDialog(house());
    if ('newHouse' in d) return houseDialog(null);
    if ('join' in d) return joinDialog();
    if ('group' in d) return groupDialog(d.group ? group(d.group) : null);
    if ('settings' in d) return settingsDialog();
    if ('views' in d) return viewsDialog();
    if (d.member) return memberDialog(member(d.member));
    var mach = function (id) { return S.machines.filter(function (x) { return x.id === id; })[0]; };
    if ("mnew" in d) return machineDialog(null);
    if (d.medit) return machineDialog(mach(d.medit));
    if (d.mstart) return machineStart(mach(d.mstart));
    if (d.mrun) return runDialog(mach(d.mrun));
    if ('leave' in d) return confirmDlg('Haushalt verlassen?', 'Deine festen Aufgaben werden frei, Rotationen gehen ohne dich weiter.' + (S.members.length === 1 ? ' Du bist die letzte Person: der Haushalt wird gelöscht.' : ''),
      'Verlassen', function () { return Api.rpc('hh_household_leave', { p_id: S.household }).then(function () { S.household = null; return load(null); }); });
  });

  // ---------------------------------------------------------------- Start
  async function boot() {
    var q = new URLSearchParams(location.search), code = q.get('code'), hq = q.get('h');
    if (hq) { try { localStorage.setItem('hh-last', hq); } catch (e) {} if (!code) history.replaceState(null, '', location.pathname); }
    if (code) { try { sessionStorage.setItem('hh-code', code); } catch (e) {} history.replaceState(null, '', location.pathname); }
    try { code = sessionStorage.getItem('hh-code') || code; } catch (e) {}
    if (!Api.user) { S = null; return renderGate(); }
    main.innerHTML = '<p class="loading">Lädt …</p>';
    var last = null; try { last = localStorage.getItem('hh-last'); } catch (e) {}
    try { await load(last); }
    catch (e) { main.innerHTML = '<div class="empty" style="margin-top:40px"><span class="em">📡</span><b>Laden hat nicht geklappt</b>' + errText(e) + '<p><button class="btn" type="button" onclick="location.reload()">Neu laden</button></p></div>'; return; }
    if (code) joinDialog(code);
  }
  Api.onAuthChange(function () { if (!Api.user) { try { Object.keys(localStorage).forEach(function (k) { if (/^hh-/.test(k)) localStorage.removeItem(k); }); } catch (e) {} } boot(); });
  // App: nach Rueckkehr in den Vordergrund neu laden (vom Widget abgehakt)
  document.addEventListener('visibilitychange', function () { if (!document.hidden && S && Api.user && !dlgOpen) load().catch(function () {}); });
  window.HaushaltPage = { reload: function () { if (S && !dlgOpen) load().catch(function () {}); } };
  boot();
})();

// Hoehe der Reiterleiste messen: grosse Systemschrift macht sie hoeher als die 66px aus der CSS
(function () {
  var t = document.getElementById('tabs'), root = document.documentElement;
  if (!t || !window.ResizeObserver) return;
  new ResizeObserver(function () {
    var c = getComputedStyle(t);
    if (c.position !== 'fixed' || !t.offsetHeight) { root.style.removeProperty('--tabbar'); return; }
    // der sichere Bereich unten wird in der CSS noch dazugerechnet, deshalb hier abziehen
    root.style.setProperty('--tabbar', (t.offsetHeight - (parseFloat(c.paddingBottom) - 6)) + 'px');
  }).observe(t);
})();
