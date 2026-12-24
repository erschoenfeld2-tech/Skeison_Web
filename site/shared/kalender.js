// Gruppen-Kalender: gemeinsamer Baustein fuer site/gruppen/, die Wunschliste (unter "Besorgen") und die Spiele-App.
// Braucht window.Api (wunschliste/api.js) und die Datenbank-Funktionen aus supabase/gruppen_kalender.sql.
// Optional: window.qrcode (wunschliste/qrcode.js) fuer den QR-Code des Einladungslinks, window.FX fuer Meldungen.
//
//   var k = Kalender.mount(el, {
//     gruppe: '<uuid>',            nur diese Gruppe zeigen (ohne: "Mein Kalender" ueber alle Gruppen)
//     ansicht: 'liste' | 'monat',  Standard: Handy Liste ("Was kommt"), PC Monat
//     arten: ['zocken', ...],      nur diese Event-Arten zeigen
//     eventActions: function (ev) { return [{ label: 'Treffen starten', onClick: function (ev) {} }]; },
//     extras: function (von, bis) { return Promise.resolve([{ date, ico, title, short, sub, href, color }]); },
//                                  eigene Zusatz-Eintraege nur in "Mein Kalender" (Wunschliste: Besorgungstermine)
//     geschenkHinweise: false,     Geschenk-Leiste oben ausblenden (Standard: an)
//     onChange: function () {}     nach jeder Aenderung (z. B. Zaehler auffrischen)
//     -- Woche, Vorschau, weitere Quellen (Abschnitt "Woche" weiter unten, Aussehen in kalender-woche.css):
//     ansicht: auch 'woche'        7 Tage Mo-So mit Vor/Zurueck; PC 7 Spalten, schmal (Handy) untereinander
//     kompakt: true,               Vorschau (Hauptseite): nur Titel, Umschalter Liste/Woche/Monat und die Ansicht
//     eyebrow: 'Vorschau', fuss: '<a ...>',  Vorschau: Zeile ueber dem Titel und HTML unter der Ansicht
//     onAnsicht: function (v) {},  wenn jemand die Ansicht umschaltet ('liste' | 'woche' | 'monat'), z. B. im Konto speichern
//     quellen: [function (von, bis) { return Promise.resolve([{ start, end, all_day, title, sub, ico, color, href, busy }]); }],
//                                  weitere Terminquellen (spaeter z. B. importierte Kalender); in allen Ansichten.
//                                  start/end: Date oder ISO-Text, end exklusiv (ganztags: Folgetag 00:00).
//                                  busy: true = nur "belegt" (gestreift wie private Blocker), sonst normaler Termin.
//   });
//   k.reload(); k.openEvent(id); k.newEvent({ type, title, group, note }); k.openGroups(); k.openBell(); k.openQuellen(); k.destroy();
//   Kalender.join(token)          Einladungslink einloesen (Vorschau mit "Beitreten")
//   Kalender.TYPES                Event-Arten mit Symbol, Name, Farbe
//   Kalender.closeAll()           alle offenen Kalender-Fenster schliessen
//   Kalender.offeneZusagen(o)     Popup "Zusage gefragt" fuer offene Termine anderer (Wunschliste beim Oeffnen)
//   Kalender.termine(ev, von, bis) Termine eines (wiederholten) Events im Zeitraum: [{ at, end }]
//   Kalender.setTheme(id)         Design setzen (sonst laedt mount() das Design der Wunschliste aus wl_profiles)
//
// Alle Fenster sind Popups (am Handy als Blatt von unten), kein Vollbild. Farben: das Wunschlisten-Design des Kontos
// (data-theme, siehe Abschnitt Design), ohne Konto schwarz mit gelben Linien.
(function () {
  'use strict';

  var ROOT = '../';
  (function () {
    var me = document.currentScript;
    if (!me) return;
    ROOT = me.src.replace(/shared\/kalender\.js.*$/, '');
    if (!document.querySelector('link[href*="kalender.css"]')) {
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = me.src.replace(/kalender\.js/, 'kalender.css');
      document.head.appendChild(l);
    }
    if (!document.querySelector('link[href*="kalender-woche.css"]')) {
      var w = document.createElement('link'); w.rel = 'stylesheet'; w.href = me.src.replace(/kalender\.js.*$/, 'kalender-woche.css');
      document.head.appendChild(w);
    }
  })();

  var TYPES = {
    zocken: { ico: '🎮', name: 'Zocken', c: '#8f7dff' },
    draussen: { ico: '🌳', name: 'Draußen', c: '#3ddc84' },
    feiern: { ico: '🎉', name: 'Feiern', c: '#ff9f2e' },
    geburtstag: { ico: '🎂', name: 'Geburtstag', c: '#ff6fa3' },
    sonstiges: { ico: '📌', name: 'Sonstiges', c: '#9aa3b5' },
    spielrunde: { ico: '🃏', name: 'Spielrunde', c: '#ffcb05' }
  };
  var PICK = ['zocken', 'draussen', 'feiern', 'geburtstag', 'sonstiges'];
  var ANSWER = { yes: 'Bin dabei', maybe: 'Vielleicht', no: 'Kann nicht' };
  var ANSWER_ICO = { yes: '✓', maybe: '?', no: '✕' };
  var EMOJIS = ['👥', '🎮', '🍻', '🎉', '⚽', '🎓', '🏠', '👨‍👩‍👧', '🌳', '🃏', '🎸', '💼'];

  // ---------------------------------------------------------------- Helfer
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(sel, el) { return (el || document).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function toast(t) { if (window.FX && FX.toast) return FX.toast(t); var d = document.createElement('div'); d.className = 'kal-toast'; d.textContent = t; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 2600); }
  function errText(e) {
    var c = (e && (e.code || e.message)) || '';
    if (/no_access/.test(c)) return 'Dafür fehlen dir die Rechte.';
    if (/not_found/.test(c)) return 'Nicht (mehr) gefunden.';
    if (/too_many/.test(c)) return 'Zu viele Einträge. Bitte später noch einmal.';
    if (/slots_2_to_5/.test(c)) return 'Bitte 2 bis 5 Zeiten vorschlagen.';
    if (/last_admin/.test(c)) return 'Die Gruppe braucht mindestens einen Admin.';
    if (/closed/.test(c)) return 'Die Abstimmung ist schon beendet.';
    if (/network/.test(c)) return 'Keine Verbindung. Bitte später noch einmal.';
    if (/einwilligung_fehlt/.test(c)) return 'Dafür fehlt noch deine Einwilligung.';
    if (/ab16_fehlt/.test(c)) return 'Bitte bestätige, dass du mindestens 16 Jahre alt bist.';
    if (/ueber_edge_function/.test(c)) return 'Diese Verknüpfung wird beim Anbieter getrennt. Das kommt mit dem Google-/Microsoft-Import.';
    if (/pausiert/.test(c)) return 'Die Quelle ist pausiert.';
    if (/check|invalid|violates/.test(c)) return 'Bitte die Eingaben prüfen.';
    return 'Das hat nicht geklappt. Bitte später noch einmal.';
  }
  function rpc(fn, args) { return Api.rpc(fn, args || {}); }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayStart(d) { var x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fromYmd(s) { var p = String(s).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function local(dateStr, timeStr) { var d = fromYmd(dateStr); if (timeStr) { var t = timeStr.split(':'); d.setHours(+t[0], +t[1], 0, 0); } return d; }
  var WD = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'];
  var MON = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
  var MONTH = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  function fmtDay(d) { return WD[d.getDay()] + ' ' + d.getDate() + '. ' + MON[d.getMonth()]; }
  function relDay(d) {
    var t = dayStart(new Date()), diff = Math.round((dayStart(d) - t) / 864e5);
    if (diff === 0) return 'Heute'; if (diff === 1) return 'Morgen'; if (diff === -1) return 'Gestern';
    return fmtDay(d) + (d.getFullYear() !== t.getFullYear() ? ' ' + d.getFullYear() : '');
  }
  function inDays(n) { return n === 0 ? 'heute' : n === 1 ? 'morgen' : 'in ' + n + ' Tagen'; }
  function when(ev) {
    if (!ev.starts_at) return 'Termin wird gesucht';
    var s = new Date(ev.starts_at), e = ev.ends_at ? new Date(ev.ends_at) : null;
    if (ev.all_day) return relDay(s) + (e && !sameDay(s, e) ? ' bis ' + relDay(e) : '') + ' · ganztägig';
    return relDay(s) + ', ' + hm(s) + (e ? (sameDay(s, e) ? '–' + hm(e) : ' bis ' + relDay(e) + ', ' + hm(e)) : '') + ' Uhr';
  }
  // ---------------------------------------------------------------- Wiederholung (supabase/gruppen_kalender_kategorien.sql)
  // Gespeichert ist nur der erste Termin; die weiteren rechnet die Seite in Ortszeit aus, so wie private.grp_occ:
  // monatlich am 31. -> Monatsende, jaehrlich am 29.02. -> 28.02. ausser im Schaltjahr, 19:00 bleibt 19:00.
  var REPEAT = { none: 'Nie', weekly: 'Wöchentlich', monthly: 'Monatlich', yearly: 'Jährlich' };
  var REPEAT_TXT = { weekly: 'jede Woche', monthly: 'jeden Monat', yearly: 'jedes Jahr' };
  function isRep(ev) { return !!(ev && ev.status !== 'abstimmung' && REPEAT_TXT[ev.repeat]); }
  function shiftRep(s, rep, k) {
    if (rep === 'weekly') return addDays(s, 7 * k);
    var m = s.getMonth() + (rep === 'monthly' ? k : 12 * k), y = s.getFullYear() + Math.floor(m / 12);
    m = ((m % 12) + 12) % 12;
    return new Date(y, m, Math.min(s.getDate(), new Date(y, m + 1, 0).getDate()), s.getHours(), s.getMinutes(), 0, 0);
  }
  // Ende fuer "beruehrt den Zeitraum" wie private.grp_end (ohne Ende 2 Stunden, ganztaegig bis Tagesende)
  function effEnd(at, end, allDay) { return allDay ? addDays(dayStart(end || at), 1) : end || new Date(at.getTime() + 2 * 3600e3); }
  // Termine eines Events im Zeitraum [von, bis): [{ at, end }]. Einmalige Events kommen wie bisher unveraendert zurueck.
  function occurrences(ev, von, bis) {
    var s = new Date(ev.starts_at), e0 = ev.ends_at ? new Date(ev.ends_at) : null;
    if (!isRep(ev)) return [{ at: s, end: e0 }];
    // Ende als Wandzeit: gleiche Zahl Tage nach dem Beginn, gleiche Uhrzeit
    var dd = e0 ? Math.round((dayStart(e0) - dayStart(s)) / 864e5) : 0, span = effEnd(s, e0, ev.all_day) - s;
    var vonA = new Date(von.getTime() - span), k0;
    if (ev.repeat === 'weekly') k0 = Math.floor((vonA - s) / (7 * 864e5)) - 1;
    else k0 = (vonA.getFullYear() - s.getFullYear()) * (ev.repeat === 'monthly' ? 12 : 1) + (ev.repeat === 'monthly' ? vonA.getMonth() - s.getMonth() : 0) - 1;
    var out = [];
    for (var k = Math.max(0, k0), n = 0; n < 800; k++, n++) {
      var a = shiftRep(s, ev.repeat, k);
      if (a >= bis) break;
      var e = null;
      if (e0) { e = addDays(dayStart(a), dd); e.setHours(e0.getHours(), e0.getMinutes(), 0, 0); }
      if (effEnd(a, e, ev.all_day) > von) out.push({ at: a, end: e });
    }
    return out;
  }
  // Event so umbauen, dass starts_at/ends_at der naechste Termin ist (fuer Anzeigen wie "Morgen, 19:00")
  function nextEv(ev) {
    if (!isRep(ev)) return ev;
    var now = new Date(), o = occurrences(ev, now, addDays(now, 400))[0];
    return o ? Object.assign({}, ev, { starts_at: o.at.toISOString(), ends_at: o.end ? o.end.toISOString() : null }) : ev;
  }
  function whenRep(ev) { return when(nextEv(ev)) + (isRep(ev) ? ' · 🔁 ' + REPEAT_TXT[ev.repeat] : ''); }
  function repBadge(ev) { return isRep(ev) ? ' <span class="kal-rep" title="Wiederholt sich ' + REPEAT_TXT[ev.repeat] + '" aria-label="wiederholt sich ' + REPEAT_TXT[ev.repeat] + '">🔁</span>' : ''; }

  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : b); }
  function isWide() { return window.matchMedia('(min-width: 900px)').matches; }

  function avatar(p, cls) {
    p = p || {};
    var c = /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : '#ffcb05';
    if (p.avatar_url && /^https?:\/\//.test(p.avatar_url)) return '<span class="kal-av ' + (cls || '') + '" style="--c:' + c + '"><img src="' + esc(p.avatar_url) + '" alt="" loading="lazy"></span>';
    return '<span class="kal-av ' + (cls || '') + '" style="--c:' + c + '" aria-hidden="true">' + esc(String(p.avatar || '🙂').split('|')[0]) + '</span>';
  }
  function typeOf(ev) { return TYPES[ev.type] || TYPES.sonstiges; }
  // Farben aus Zusatz-Eintraegen der Seite nur als Hex-Wert uebernehmen
  var CHORE_C = '#3ddc84';   // Haushalts-Aufgaben im Kalender
  function color(c, dflt) { return /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : dflt; }

  // ---------------------------------------------------------------- Design
  // Der Kalender traegt das Design, das jemand fuer seine Wunschliste gewaehlt hat (wl_profiles.theme; Farben aus
  // wunschliste/themes.css, hell/dunkel ueber assets/mode.js). Ohne Konto oder Design bleibt er schwarz mit gelben Linien.
  // Gemerkt je Konto, damit er beim naechsten Laden nicht erst schwarz aufblitzt. Seiten hoeren auf das Ereignis "kal:theme".
  var THEMES = ['polarlicht', 'geschenkpapier', 'pixel', 'kaufhaus', 'magazin', 'weihnacht', 'ostern', 'herbst', 'winter', 'gold', 'sommer', 'barbie'];
  // plain: Seite will kein Konto-Design am Kalender (Kalender.ohneDesign(true), z. B. /gruppen/ im Grau der Hauptseite)
  var THEME_KEY = 'kal-theme', theme = null, plain = false;
  function uid() { return window.Api && Api.user ? Api.user.id : null; }
  function storedTheme() {
    try { var s = JSON.parse(localStorage.getItem(THEME_KEY) || 'null'); return s && s.u === uid() && THEMES.indexOf(s.t) >= 0 ? s.t : null; } catch (e) { return null; }
  }
  function themeCss() {
    if (document.querySelector('link[href*="themes.css"]')) return;
    var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = ROOT + 'wunschliste/themes.css';
    document.head.appendChild(l);
  }
  function paintTheme(el) { if (theme && !plain) el.setAttribute('data-theme', theme); else el.removeAttribute('data-theme'); }
  function setTheme(t) {
    t = THEMES.indexOf(t) >= 0 && uid() ? t : null;
    try { if (uid()) localStorage.setItem(THEME_KEY, JSON.stringify({ u: uid(), t: t })); } catch (e) {}
    if (t) themeCss();
    var was = theme; theme = t;
    $$('.kal, .kal-dlg').forEach(paintTheme);
    if (was !== t) try { document.dispatchEvent(new CustomEvent('kal:theme', { detail: t })); } catch (e) {}
  }
  function loadTheme() {
    if (!uid()) return setTheme(null);
    if (!theme) setTheme(storedTheme());
    return Api.get('wl_profiles', 'id=eq.' + uid() + '&select=theme').then(function (r) { setTheme(r && r[0] ? r[0].theme : null); }, function () {});
  }

  // ---------------------------------------------------------------- Popups
  // form: Fenster mit Eingaben schliesst nicht per Klick daneben (wie die Wunschliste)
  var openDlgs = [];
  function popup(html, opts) {
    opts = opts || {};
    var d = document.createElement('dialog');
    d.className = 'kal-dlg' + (opts.wide ? ' wide' : '') + (opts.small ? ' small' : '');
    d.innerHTML = '<div class="kal-dlg-in">' + html + '</div>';
    paintTheme(d);
    document.body.appendChild(d);
    // Hintergrund schliesst nur, wenn Druecken UND Loslassen dort waren (sonst schliesst Text markieren und ausserhalb loslassen)
    var downOn = false;
    d.addEventListener('pointerdown', function (e) { downOn = e.target === d; });
    d.addEventListener('click', function (e) {
      if (e.target.closest('[data-k-close]')) { e.preventDefault(); d.close(); return; }
      var bg = downOn && e.target === d; downOn = false;
      if (!bg) return;
      if (!opts.form) d.close(); else if (window.SkZurueck) SkZurueck.wackeln(d);
    });
    d.addEventListener('close', function () { openDlgs = openDlgs.filter(function (x) { return x !== d; }); d.remove(); if (opts.onClose) opts.onClose(); });
    if (opts.form && window.SkZurueck) SkZurueck.schutz(d);
    d.showModal();
    openDlgs.push(d);
    return d;
  }
  function head(eyebrow, title) {
    return '<div class="kal-dh"><div>' + (eyebrow ? '<p class="kal-eyebrow">' + eyebrow + '</p>' : '') + '<h2>' + title + '</h2></div>' +
      '<button type="button" class="kal-x" data-k-close aria-label="Schließen">✕</button></div>';
  }
  function setBody(d, html) { $('.kal-dlg-in', d).innerHTML = html; }
  function busy(btn, p) {
    if (btn) { btn.disabled = true; btn.classList.add('busy'); }
    return p.finally(function () { if (btn) { btn.disabled = false; btn.classList.remove('busy'); } });
  }
  // zweiter Klick bestaetigt (wie meine-leute.js)
  function armed(btn, ask) {
    if (btn.classList.contains('armed')) return true;
    btn.classList.add('armed'); btn.dataset.label = btn.textContent; btn.textContent = ask;
    setTimeout(function () { if (btn.isConnected && btn.classList.contains('armed')) { btn.classList.remove('armed'); btn.textContent = btn.dataset.label; } }, 4000);
    return false;
  }

  // ---------------------------------------------------------------- .ics-Export
  function icsDate(d, allDay) {
    if (allDay) return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }
  function icsText(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1'); }
  function ics(ev) {
    var s = new Date(ev.starts_at), e = ev.ends_at ? new Date(ev.ends_at) : null, L = [];
    L.push('BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Skeison//Gruppen-Kalender//DE', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT');
    L.push('UID:' + ev.id + '@skeison.de', 'DTSTAMP:' + icsDate(new Date(), false));
    if (ev.all_day) { L.push('DTSTART;VALUE=DATE:' + icsDate(s, true), 'DTEND;VALUE=DATE:' + icsDate(addDays(e || s, 1), true)); }
    else { L.push('DTSTART:' + icsDate(s, false), 'DTEND:' + icsDate(e || new Date(s.getTime() + 2 * 3600e3), false)); }
    if (isRep(ev)) L.push('RRULE:FREQ=' + { weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' }[ev.repeat]);
    L.push('SUMMARY:' + icsText(typeOf(ev).ico + ' ' + ev.title));
    if (ev.place) L.push('LOCATION:' + icsText(ev.place));
    var desc = [ev.note, ev.group ? 'Gruppe: ' + ev.group.name : '', ev.link].filter(Boolean).join('\n');
    if (desc) L.push('DESCRIPTION:' + icsText(desc));
    if (ev.link) L.push('URL:' + ev.link);
    L.push('END:VEVENT', 'END:VCALENDAR');
    return L.join('\r\n') + '\r\n';
  }
  function downloadIcs(ev) {
    var blob = new Blob([ics(ev)], { type: 'text/calendar;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = (ev.title || 'termin').replace(/[^\wäöüÄÖÜß -]+/g, '').trim().slice(0, 40) + '.ics';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ---------------------------------------------------------------- Einladungslink einloesen
  function join(token, after) {
    if (!window.Api || !Api.user) return;
    var d = popup(head('Gruppen-Kalender', 'Einladung') + '<p class="kal-muted">Lädt …</p>', { small: true });
    rpc('grp_link_preview', { p_token: token }).then(function (g) {
      if (!g) { setBody(d, head('Gruppen-Kalender', 'Link ungültig') + '<p class="kal-muted">Der Einladungslink ist abgelaufen oder wurde abgeschaltet. Frag nach einem neuen.</p>'); return; }
      var inside = g.state === 'member';
      setBody(d, head('Einladung in eine Gruppe', '<span class="kal-gemoji">' + esc(g.emoji) + '</span> ' + esc(g.name)) +
        (g.description ? '<p>' + esc(g.description) + '</p>' : '') +
        '<p class="kal-muted">' + plural(g.members, 'Mitglied', 'Mitglieder') + (g.by ? ' · eingeladen von ' + esc(g.by.name) : '') + '</p>' +
        '<p class="kal-help">In der Gruppe sehen alle Mitglieder deinen Namen, dein Profilbild, deine Zusagen und deinen Geburtstag, wenn du ihn im Profil eingetragen hast (das Alter nur, wenn du es einschaltest). Wunschlisten und Größen bleiben wie bisher nur für Freunde.</p>' +
        '<div class="kal-actions">' + (inside ? '<button type="button" class="kal-btn" data-k-close>Du bist schon dabei</button>'
          : '<button type="button" class="kal-btn ghost" data-k-close>Nicht jetzt</button><button type="button" class="kal-btn" data-k="join">Beitreten</button>') + '</div>');
      var b = $('[data-k="join"]', d);
      if (b) b.addEventListener('click', function () {
        busy(b, rpc('grp_link_redeem', { p_token: token })).then(function (gid) { toast('Willkommen in ' + g.name + ' 🎉'); d.close(); if (after) after(gid); }, function (e) { toast(errText(e)); });
      });
    }, function (e) { setBody(d, head('', 'Einladung') + '<p class="kal-muted">' + esc(errText(e)) + '</p>'); });
  }

  // ---------------------------------------------------------------- Baustein
  function mount(el, opts) {
    opts = opts || {};
    // picked: Ansicht selbst gewaehlt (dann wechselt sie beim Drehen/Groessenaendern nicht mehr von allein)
    var st = { group: opts.gruppe || null, view: opts.ansicht || (isWide() ? 'monat' : 'liste'), picked: !!opts.ansicht, month: dayStart(new Date()),
      groups: [], data: null, feed: null, seq: 0, alive: true };
    st.month.setDate(1);
    st.week = weekStart(new Date());
    el.classList.add('kal');
    paintTheme(el);
    loadTheme();
    el.innerHTML = '<p class="kal-muted kal-pad">Kalender lädt …</p>';

    function changed() { if (opts.onChange) try { opts.onChange(); } catch (e) {} }
    function myGroups() { return st.groups.filter(function (g) { return g.status === 'member'; }); }
    function byId(list, id) { return (list || []).filter(function (x) { return x.id === id; })[0]; }
    function groupById(id) { return byId(st.groups, id); }
    function dat(k) { return (st.data && st.data[k]) || []; }
    // Kalenderquellen (supabase/kalender_fundament.sql): in einer Gruppe die Belegt-Zeiten der anderen (busy_fuer_gruppe,
    // ohne Titel, Ort oder Quelle), in "Mein Kalender" die eigenen Termine (Titel ueber kalender-privat 'liste', nur fuer
    // mich entschluesselt) und eigene Bloecke ohne Details. Fehlt die Datenbank-Erweiterung (alte Datenbank), bleibt alles wie bisher.
    function kalPrivat(r, group) {
      var von = r[0], bis = new Date(Math.min(r[1].getTime(), r[0].getTime() + 62 * 864e5)), me = uid();
      function ganz(a, e) { return a.getHours() === 0 && a.getMinutes() === 0 && e.getHours() === 0 && e.getMinutes() === 0 && e - a >= 864e5 - 36e5; }
      if (group) {
        return Promise.all([rpc('busy_fuer_gruppe', { p_gruppe: group, p_von: von.toISOString(), p_bis: bis.toISOString() }), rpc('grp_members_of', { p_group: group })]).then(function (x) {
          var who = {}; (x[1] || []).forEach(function (m) { who[m.id] = m; });
          return (x[0] || []).filter(function (b) { return b.user_id !== me && who[b.user_id]; }).map(function (b) {
            var a = new Date(b.start_at), e = new Date(b.end_at);
            return { kind: 'busy', at: a, end: e, ganz: ganz(a, e), p: who[b.user_id] };
          });
        }).catch(function () { return []; });
      }
      return Api.get('calendar_sources', 'select=id,bezeichnung,mit_details,status&order=created_at').then(function (qs) {
        if (!qs || !qs.length) return [];
        var name = {}; qs.forEach(function (q) { name[q.id] = q.bezeichnung; });
        var zeit = '&start_at=lt.' + encodeURIComponent(bis.toISOString()) + '&end_at=gt.' + encodeURIComponent(von.toISOString());
        return Promise.all([
          qs.some(function (q) { return q.mit_details; }) ? Api.fn('kalender-privat', { aktion: 'liste', von: von.toISOString(), bis: bis.toISOString() }).catch(function () { return null; }) : null,
          Api.get('busy_blocks', 'select=source_id,start_at,end_at,ganztags' + zeit + '&order=start_at&limit=3000').catch(function () { return []; })
        ]).then(function (x) {
          var out = [], termine = (x[0] && x[0].termine) || [];
          termine.forEach(function (t) { out.push({ kind: 'mine', at: new Date(t.start_at), end: new Date(t.end_at), ganz: t.ganztags, t: t, quelle: name[t.source_id] }); });
          // Bloecke, zu denen es einen Termin mit Titel gibt, nicht doppelt zeigen
          (x[1] || []).forEach(function (b) {
            var a = new Date(b.start_at), e = new Date(b.end_at);
            if (termine.some(function (t) { return t.source_id === b.source_id && new Date(t.start_at) < e && new Date(t.end_at) > a; })) return;
            out.push({ kind: 'ownbusy', at: a, end: e, ganz: b.ganztags, quelle: name[b.source_id] });
          });
          return out;
        });
      }).catch(function () { return []; });
    }
    // Einladung beantworten (Hinweis oben, Glocke, Gruppenliste); danach neu laden
    function answerInvite(btn, gid, yes, then) {
      return busy(btn, rpc('grp_answer_invite', { p_group: gid, p_accept: yes })).then(function () {
        toast(yes ? 'Du bist jetzt in der Gruppe 🎉' : 'Einladung abgelehnt'); changed(); reload(); if (then) then();
      }, function (err) { toast(errText(err)); });
    }

    function range() {
      if (st.view === 'woche') return [st.week, addDays(st.week, 7)];
      if (st.view === 'monat') {
        var first = new Date(st.month), off = (first.getDay() + 6) % 7, s = addDays(first, -off);
        return [s, addDays(s, 42)];
      }
      var t = dayStart(new Date());
      return [t, addDays(t, 120)];
    }

    function reload() {
      if (!window.Api || !Api.user) { el.innerHTML = '<p class="kal-muted kal-pad">Bitte anmelden, um den Kalender zu sehen.</p>'; return Promise.resolve(); }
      var my = ++st.seq, r = range();
      // Zusatz-Eintraege der einbindenden Seite (z. B. Besorgungstermine der Wunschliste); nur in "Mein Kalender"
      var extra = opts.extras && !st.group ? Promise.resolve().then(function () { return opts.extras(r[0], r[1]); }).catch(function () { return []; }) : [];
      // Haushalt: kommende Aufgaben als virtuelle Termine und Vorschlag "Gruppe fuer den Haushalt" (nicht im Spiele-Kalender)
      var hh = !opts.arten;
      if (opts.quellen && opts.quellen.length) extra = Promise.all([extra, loadQuellen(r)]).then(function (a) { if (my === st.seq) st.src = a[1]; return a[0]; });
      return Promise.all([rpc('grp_my_groups'), rpc('grp_calendar', { p_from: r[0].toISOString(), p_to: r[1].toISOString(), p_group: st.group }),
        rpc('grp_feed').catch(function () { return null; }), extra,
        hh ? rpc('hh_calendar_chores', { p_from: r[0].toISOString(), p_to: r[1].toISOString(), p_group: st.group }).catch(function () { return []; }) : [],
        hh && !st.group ? rpc('hh_calendar_suggestions').catch(function () { return []; }) : [], kalPrivat(r, st.group)]).then(function (x) {
        if (my !== st.seq || !st.alive) return;
        st.groups = x[0] || []; st.data = x[1]; st.feed = x[2]; st.extra = x[3] || []; st.chores = x[4] || []; st.hhSuggest = x[5] || []; st.priv = x[6] || [];
        if (st.group && !groupById(st.group)) { st.group = null; return reload(); }
        render();
      }, function (e) {
        if (my !== st.seq) return;
        // aus einer Gruppe entfernt worden: zurueck zu "Mein Kalender"
        if (st.group && /no_access/.test(e.code || '')) { st.group = null; return reload(); }
        el.innerHTML = '<div class="kal-pad"><p class="kal-muted">Der Kalender konnte nicht geladen werden. ' + esc(errText(e)) + '</p><button type="button" class="kal-btn ghost" data-k="retry">Nochmal</button></div>';
      });
    }

    // ------------------------------------------------ Eintraege eines Zeitraums als einheitliche Liste
    function items() {
      var out = [], r = range();
      dat('events').forEach(function (ev) {
        if (opts.arten && opts.arten.indexOf(ev.type) < 0) return;
        // wiederholte Events: jeder Termin im Zeitraum ein eigener Eintrag (eine Zusage fuer die ganze Serie)
        occurrences(ev, r[0], r[1]).forEach(function (o) { out.push({ kind: 'event', at: o.at, end: o.end, ev: ev }); });
      });
      if (!opts.arten || opts.arten.indexOf('geburtstag') >= 0) dat('birthdays').forEach(function (b) { out.push({ kind: 'bday', at: fromYmd(b.date), b: b }); });
      dat('blocks').forEach(function (b) { out.push({ kind: 'block', at: new Date(b.starts_at), end: new Date(b.ends_at), bl: b }); });
      (st.chores || []).forEach(function (c) { out.push({ kind: 'chore', at: fromYmd(c.date), c: c }); });
      (st.src || []).forEach(function (x) { out.push(srcItem(x)); });
      (st.group ? [] : st.extra || []).forEach(function (x) { if (x && x.date) out.push({ kind: 'extra', at: dayStart(new Date(x.date)), x: x }); });
      // Kalenderquellen: in einer Gruppe die anderen nur als "belegt", in "Mein Kalender" die eigenen Termine
      (st.priv || []).forEach(function (p) { out.push(p); });
      var RANK = { extra: 0, bday: 1, chore: 3 };
      out.sort(function (a, b) { return a.at - b.at || (a.kind in RANK ? RANK[a.kind] : 2) - (b.kind in RANK ? RANK[b.kind] : 2); });
      return out;
    }
    // alle Tage, die ein Eintrag beruehrt (mehrtaegige Events)
    function daysOf(it) {
      var mitternacht = it.end && it.end.getHours() === 0 && it.end.getMinutes() === 0 && it.end > it.at && (it.kind === 'event' ? !it.ev.all_day : it.kind !== 'block');
      var s = dayStart(it.at), e = it.end ? dayStart(mitternacht ? addDays(it.end, -1) : it.end) : s, out = [];
      if (e < s) e = s;
      for (var x = s, n = 0; x <= e && n < 62; x = addDays(x, 1), n++) out.push(ymd(x));
      return out;
    }

    function groupLabel(id) { var g = groupById(id); return g ? '<span class="kal-gtag">' + esc(g.emoji) + ' ' + esc(g.name) + '</span>' : ''; }

    function itemRow(it, compact) {
      if (it.kind === 'src') return srcRow(it, compact);
      if (it.kind === 'extra') {
        var x = it.x, tag = x.href ? 'a' : 'span';
        return '<' + tag + ' class="kal-item extra"' + (x.href ? ' href="' + esc(x.href) + '"' : '') + ' style="--t:' + color(x.color, 'var(--k-acc)') + '">' +
          '<span class="kal-time">' + esc(x.ico || '🛍️') + '</span><span class="kal-it"><b>' + esc(x.title) + '</b>' +
          (compact || !x.sub ? '' : '<small>' + esc(x.sub) + '</small>') + '</span>' + (x.href ? '<span class="kal-arr">→</span>' : '') + '</' + tag + '>';
      }
      if (it.kind === 'chore') {
        var c = it.c, w = c.who;
        return '<a class="kal-item chore' + (c.mine ? ' mine' : '') + '" href="' + ROOT + 'haushalt/?h=' + esc(c.household) + '" style="--t:' + CHORE_C + '">' +
          '<span class="kal-time">' + esc(c.emoji || '🧹') + '</span><span class="kal-it"><b>' + esc(c.title) + (c.overdue ? ' <em class="kal-at">liegt noch</em>' : '') + '</b>' +
          (compact ? '' : '<small>' + [w ? (c.mine ? 'Du bist dran' : esc(w.name) + ' ist dran') : c.mode === 'frei' ? 'Wer Zeit hat' : 'Noch niemand',
            st.group ? '' : esc(c.household_emoji + ' ' + c.household_name)].filter(Boolean).join(' · ') + '</small>') + '</span>' +
          (w ? avatar(w, 'sm') : '') + '<span class="kal-arr">→</span></a>';
      }
      if (it.kind === 'bday') {
        var b = it.b;
        return '<button type="button" class="kal-item bday" data-k="bday" data-id="' + esc(b.id) + '" style="--t:' + TYPES.geburtstag.c + '">' +
          '<span class="kal-time">🎂</span><span class="kal-it"><b>' + (b.me ? 'Dein Geburtstag' : esc(b.name) + ' hat Geburtstag') + (b.age ? ' <small>(' + b.age + ')</small>' : '') + '</b>' +
          (compact ? '' : '<small>' + (b.me ? 'So sehen es deine Gruppen' : 'Geburtstag') + '</small>') + '</span>' + avatar(b, 'sm') + '</button>';
      }
      if (it.kind === 'busy') {
        // fremde Zeiten: nur Person und "belegt", nie Titel, Ort oder Quelle
        return '<div class="kal-item busy"><span class="kal-time">' + (it.ganz ? 'ganzt.' : hm(it.at)) + '</span><span class="kal-it"><b>' + avatar(it.p, 'xs') + ' ' + esc(it.p.name || 'Jemand') + ' · belegt</b>' +
          (compact ? '' : '<small>bis ' + (sameDay(it.at, it.end) ? hm(it.end) : relDay(it.end) + ', ' + hm(it.end)) + ' Uhr · aus Kalender</small>') + '</span></div>';
      }
      if (it.kind === 'mine' || it.kind === 'ownbusy') {
        var t0 = it.t || {};
        return '<div class="kal-item privat' + (it.kind === 'ownbusy' ? ' ownbusy' : '') + '"><span class="kal-time">' + (it.ganz ? 'ganzt.' : hm(it.at)) + '</span><span class="kal-it"><b>' +
          (it.kind === 'mine' ? '📅 ' + esc(t0.titel || 'Termin') : '⏳ belegt') + '</b>' +
          (compact ? '' : '<small>' + [it.kind === 'mine' ? esc(t0.ort) : '', esc(it.quelle || ''), 'nur für dich'].filter(Boolean).join(' · ') + '</small>') + '</span></div>';
      }
      if (it.kind === 'block') {
        var bl = it.bl;
        return '<button type="button" class="kal-item block" data-k="block" data-id="' + esc(bl.id) + '">' +
          '<span class="kal-time">' + (bl.all_day ? 'ganzt.' : hm(it.at)) + '</span><span class="kal-it"><b>🔒 ' + esc(bl.title || 'Privat') + '</b>' +
          (compact ? '' : '<small>Nur für dich sichtbar · gilt als belegt</small>') + '</span></button>';
      }
      var ev = it.ev, t = typeOf(ev);
      var count = '<span class="kal-count" title="Zusagen">✓ ' + ev.yes + (ev.maybe ? ' · ? ' + ev.maybe : '') + '</span>';
      var mine = ev.my ? '<span class="kal-my ' + ev.my + '">' + ANSWER_ICO[ev.my] + '</span>' : '<span class="kal-my open" title="Noch nicht geantwortet">•</span>';
      return '<button type="button" class="kal-item" data-k="event" data-id="' + esc(ev.id) + '" style="--t:' + t.c + '">' +
        '<span class="kal-time">' + (ev.all_day ? 'ganzt.' : hm(it.at)) + '</span>' +
        '<span class="kal-it"><b>' + t.ico + ' ' + esc(ev.title) + repBadge(ev) + (ev.mentioned && !ev.my ? ' <em class="kal-at">@ dich</em>' : '') + '</b>' +
        (compact ? '' : '<small>' + [st.group ? '' : groupLabel(ev.group_id), esc(ev.place)].filter(Boolean).join(' · ') + '</small>') + '</span>' +
        count + mine + '</button>';
    }

    // ------------------------------------------------ Bereiche oben: Einladungen, Abstimmungen, Geschenke
    function banners() {
      var h = '', inv = st.groups.filter(function (g) { return g.status === 'invited'; });
      inv.forEach(function (g) {
        h += '<div class="kal-banner invite"><span class="kal-bico">' + esc(g.emoji) + '</span><span><b>Einladung in „' + esc(g.name) + '“</b>' +
          '<small>' + (g.invited_by ? esc(g.invited_by.name) + ' hat dich eingeladen · ' : '') + plural(g.members, 'Mitglied', 'Mitglieder') + '</small></span>' +
          '<span class="kal-bact"><button type="button" class="kal-btn small ghost" data-k="inv-no" data-id="' + esc(g.id) + '">Ablehnen</button>' +
          '<button type="button" class="kal-btn small" data-k="inv-yes" data-id="' + esc(g.id) + '">Annehmen</button></span></div>';
      });
      (st.group ? [] : st.hhSuggest || []).forEach(function (s) {
        h += '<div class="kal-banner hh"><span class="kal-bico">' + esc(s.emoji || '🏠') + '</span><span><b>' + (s.group ? 'Kalender von „' + esc(s.name) + '“ beitreten?' : 'Gruppe für „' + esc(s.name) + '“?') + '</b>' +
          '<small>Alle aus dem Haushalt: kommende Aufgaben mit der Person, die dran ist, und eure Geburtstage.' + (s.group ? '' : ' Die anderen werden eingeladen.') + '</small></span>' +
          '<span class="kal-bact"><button type="button" class="kal-btn small ghost" data-k="hh-cal-no" data-id="' + esc(s.id) + '">Nein danke</button>' +
          '<button type="button" class="kal-btn small" data-k="hh-cal" data-id="' + esc(s.id) + '">' + (s.group ? 'Beitreten' : 'Gruppe anlegen') + '</button></span></div>';
      });
      dat('polls').forEach(function (p) {
        var pg = st.group ? null : groupById(p.group_id);
        h += '<button type="button" class="kal-banner poll' + (p.voted ? '' : ' hot') + '" data-k="event" data-id="' + esc(p.id) + '"><span class="kal-bico">🗳️</span>' +
          '<span><b>Termin finden: ' + typeOf(p).ico + ' ' + esc(p.title) + '</b><small>' + (pg ? esc(pg.name) + ' · ' : '') +
          plural(p.slots || 0, 'Vorschlag', 'Vorschläge') + ' · ' + (p.voted ? 'du hast abgestimmt' : 'stimm ab, wann du kannst') + '</small></span><span class="kal-arr">→</span></button>';
      });
      (opts.geschenkHinweise === false ? [] : dat('gifts')).forEach(function (g) {
        var link = g.wishlist ? '<a class="kal-btn small" href="' + ROOT + 'wunschliste/?seite=freund&id=' + esc(g.id) + '">Zur Wunschliste</a>' : '';
        h += '<div class="kal-banner gift"><span class="kal-bico">🎁</span><span><b>Geschenk für ' + esc(g.name) + ' besorgen</b>' +
          '<small>Geburtstag ' + inDays(g.days) + ' (' + fmtDay(fromYmd(g.birthday)) + ')' + (g.days <= 5 ? ' · wird knapp!' : '') + '</small></span>' +
          '<span class="kal-gift-bar" aria-hidden="true"><i style="width:' + Math.round((21 - g.days) / 18 * 100) + '%"></i></span>' +
          (link ? '<span class="kal-bact">' + link + '</span>' : '') + '</div>';
      });
      return h ? '<div class="kal-banners">' + h + '</div>' : '';
    }

    function listView() {
      if (st.view === 'woche') return weekView();
      var all = items(), byDay = {}, keys = [];
      all.forEach(function (it) {
        // in der Liste zaehlt der erste Tag ab heute
        var ds = daysOf(it), t = ymd(dayStart(new Date())), k = ds.filter(function (x) { return x >= t; })[0] || ds[0];
        if (!byDay[k]) { byDay[k] = []; keys.push(k); }
        byDay[k].push(it);
      });
      keys.sort();
      if (!keys.length) return '<div class="kal-empty"><p class="kal-empty-ico">🗓️</p><p><b>Nichts geplant</b></p><p class="kal-muted">In den nächsten Wochen steht noch nichts an. Leg einen Termin an oder such mit „Termin finden“ eine Zeit, die allen passt.</p>' +
        '<div class="kal-actions center"><button type="button" class="kal-btn ghost" data-k="poll-new">Termin finden</button><button type="button" class="kal-btn" data-k="event-new">+ Termin</button></div></div>';
      return '<div class="kal-list">' + keys.map(function (k) {
        var d = fromYmd(k);
        return '<section class="kal-day' + (sameDay(d, new Date()) ? ' today' : '') + '"><h3><span>' + relDay(d) + '</span>' + (relDay(d) !== fmtDay(d) ? '<small>' + fmtDay(d) + '</small>' : '') + '</h3>' +
          byDay[k].map(function (it) { return itemRow(it); }).join('') + '</section>';
      }).join('') + '</div>';
    }

    function chipStyle(it) {
      if (it.kind === 'src') return srcStyle(it);
      if (it.kind === 'chore') return { ico: esc(it.c.emoji || '🧹'), c: CHORE_C };
      return it.kind === 'bday' ? TYPES.geburtstag : it.kind === 'block' ? { ico: '🔒', c: '#6b6b6b' }
        : it.kind === 'busy' || it.kind === 'ownbusy' ? { ico: '⏳', c: '#6b6b6b' } : it.kind === 'mine' ? { ico: '📅', c: '#9aa3b5' }
        : it.kind === 'extra' ? { ico: esc(it.x.ico || '🛍️'), c: color(it.x.color, 'var(--k-acc)') } : typeOf(it.ev);
    }
    function monthView() {
      var r = range(), all = items(), byDay = {};
      all.forEach(function (it) { daysOf(it).forEach(function (k) { (byDay[k] = byDay[k] || []).push(it); }); });
      var h = '<div class="kal-month"><div class="kal-mhead"><button type="button" class="kal-icon" data-k="prev" aria-label="Voriger Monat">‹</button>' +
        '<h3>' + MONTH[st.month.getMonth()] + ' ' + st.month.getFullYear() + '</h3><button type="button" class="kal-icon" data-k="next" aria-label="Nächster Monat">›</button>' +
        '<button type="button" class="kal-btn small ghost" data-k="today">Heute</button></div><div class="kal-grid" role="grid">' +
        ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(function (w) { return '<span class="kal-wd" role="columnheader">' + w + '</span>'; }).join('');
      for (var i = 0; i < 42; i++) {
        var d = addDays(r[0], i), k = ymd(d), list = byDay[k] || [], other = d.getMonth() !== st.month.getMonth();
        h += '<button type="button" role="gridcell" class="kal-cell' + (other ? ' other' : '') + (sameDay(d, new Date()) ? ' today' : '') + '" data-k="day" data-day="' + k + '" aria-label="' + fmtDay(d) + ', ' + plural(list.length, 'Eintrag', 'Einträge') + '">' +
          '<span class="kal-dn">' + d.getDate() + '</span>' +
          list.slice(0, 3).map(function (it) {
            var c = chipStyle(it);
            if (it.kind === 'src') return srcChip(it, c);
            var label = it.kind === 'chore' ? it.c.title : it.kind === 'bday' ? it.b.name : it.kind === 'block' ? (it.bl.title || 'Privat') : it.kind === 'extra' ? (it.x.short || it.x.title)
              : it.kind === 'busy' ? (it.p.name || 'Jemand') + ' belegt' : it.kind === 'ownbusy' ? 'belegt' : it.kind === 'mine' ? (it.t.titel || 'Termin') : it.ev.title;
            return '<span class="kal-chip' + (it.kind === 'block' || it.kind === 'busy' || it.kind === 'ownbusy' ? ' block' : '') + '" style="--t:' + c.c + '"><i>' + c.ico + '</i>' + esc(label) + (it.kind === 'event' && isRep(it.ev) ? '<i class="kal-rep" title="wiederholt sich">🔁</i>' : '') + '</span>';
          }).join('') + (list.length > 3 ? '<span class="kal-more">+' + (list.length - 3) + '</span>' : '') +
          (list.length ? '<span class="kal-dots" aria-hidden="true">' + list.slice(0, 4).map(function (it) {
            return '<i style="background:' + chipStyle(it).c + '"></i>'; }).join('') + '</span>' : '') +
          '</button>';
      }
      return h + '</div></div>';
    }

    // ------------------------------------------------ Woche, Vorschau, weitere Quellen
    // Eigener Block, damit Aenderungen an Liste/Monat und an diesem Teil getrennt bleiben (Aussehen: kalender-woche.css).
    var WD2 = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
    function weekStart(d) { var x = dayStart(d); return addDays(x, -((x.getDay() + 6) % 7)); }
    function weekLabel(s) {
      var e = addDays(s, 6);
      if (s.getMonth() === e.getMonth()) return s.getDate() + '.–' + e.getDate() + '. ' + MON[e.getMonth()] + ' ' + e.getFullYear();
      return s.getDate() + '. ' + MON[s.getMonth()] + (s.getFullYear() !== e.getFullYear() ? ' ' + s.getFullYear() : '') + ' – ' + e.getDate() + '. ' + MON[e.getMonth()] + ' ' + e.getFullYear();
    }
    function weekChip(it, k) {
      // Arten, die die Woche nicht kennt (z. B. aus spaeteren Erweiterungen), wie in der Liste zeigen
      if (['event', 'bday', 'block', 'extra', 'src'].indexOf(it.kind) < 0) return itemRow(it, true);
      var c = chipStyle(it), first = ymd(dayStart(it.at)) === k, t = '', label, attr, tag = 'button', cls = '';
      if (it.kind === 'event') { t = it.ev.all_day || !first ? '' : hm(it.at); label = it.ev.title; attr = ' data-k="event" data-id="' + esc(it.ev.id) + '"'; cls = it.ev.my ? ' my-' + it.ev.my : ''; }
      else if (it.kind === 'bday') { label = it.b.me ? 'Dein Geburtstag' : it.b.name; attr = ' data-k="bday" data-id="' + esc(it.b.id) + '"'; }
      else if (it.kind === 'block') { t = it.bl.all_day || !first ? '' : hm(it.at); label = it.bl.title || 'Privat'; attr = ' data-k="block" data-id="' + esc(it.bl.id) + '"'; cls = ' block'; }
      else {
        var x = it.x; label = it.kind === 'src' ? (x.title || (x.busy ? 'Belegt' : 'Termin')) : (x.short || x.title);
        if (it.kind === 'src' && !x.all_day && first) t = hm(it.at);
        if (it.kind === 'src' && x.busy) cls = ' block';
        tag = x.href ? 'a' : 'span'; attr = x.href ? ' href="' + esc(x.href) + '"' : '';
      }
      return '<' + tag + (tag === 'button' ? ' type="button"' : '') + ' class="kal-wchip' + cls + '"' + attr + ' style="--t:' + c.c + '" title="' + esc(label) + '">' +
        (t ? '<span class="kal-wt">' + t + '</span>' : '') + '<span class="kal-wn"><i>' + c.ico + '</i> ' + esc(label) + '</span>' +
        (it.kind === 'event' && it.ev.my ? '<span class="kal-my ' + it.ev.my + '" aria-label="' + ANSWER[it.ev.my] + '">' + ANSWER_ICO[it.ev.my] + '</span>' : '') + '</' + tag + '>';
    }
    function weekView() {
      var all = items(), byDay = {}, today = ymd(new Date()), s = st.week, now = sameDay(s, weekStart(new Date()));
      all.forEach(function (it) { daysOf(it).forEach(function (k) { (byDay[k] = byDay[k] || []).push(it); }); });
      var h = '<div class="kal-week"><div class="kal-mhead"><button type="button" class="kal-icon" data-k="wprev" aria-label="Vorige Woche">‹</button>' +
        '<h3>' + weekLabel(s) + '</h3><button type="button" class="kal-icon" data-k="wnext" aria-label="Nächste Woche">›</button>' +
        '<button type="button" class="kal-btn small ghost" data-k="wtoday"' + (now ? ' disabled' : '') + '>Heute</button></div><div class="kal-wgrid">';
      for (var i = 0; i < 7; i++) {
        var d = addDays(s, i), k = ymd(d), list = byDay[k] || [];
        h += '<section class="kal-wday' + (k === today ? ' today' : '') + (k < today ? ' past' : '') + '">' +
          '<button type="button" class="kal-whead" data-k="day" data-day="' + k + '" aria-label="' + fmtDay(d) + (k === today ? ' (heute)' : '') + ', ' + plural(list.length, 'Eintrag', 'Einträge') + '">' +
          '<span>' + WD2[i] + '</span><b>' + d.getDate() + '.</b>' + (k === today ? '<small>Heute</small>' : '') + '</button>' +
          '<div class="kal-wlist">' + (list.length ? list.map(function (it) { return weekChip(it, k); }).join('') : '<span class="kal-wfree">frei</span>') + '</div></section>';
      }
      return h + '</div></div>';
    }
    // Vorschau (opts.kompakt): Titel, Umschalter und Ansicht; Gruppen, Glocke und Hinweise gibt es im ganzen Kalender
    function renderKompakt() {
      var v = st.view, title = v === 'woche' ? 'Deine Woche' : v === 'monat' ? 'Dein Monat' : 'Was kommt';
      var seg = '<div class="kal-seg" role="group" aria-label="Ansicht">' + [['liste', 'Liste'], ['woche', 'Woche'], ['monat', 'Monat']].map(function (x) {
        return '<button type="button" data-k="view" data-v="' + x[0] + '" aria-pressed="' + (v === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>';
      var none = !st.groups.length ? '<p class="kal-muted kal-wnone">Du bist noch in keiner Gruppe. Im ganzen Kalender legst du eine an und lädst Freunde ein.</p>' : '';
      el.classList.add('kompakt');
      el.innerHTML = '<div class="kal-top"><div class="kal-title"><p class="kal-eyebrow">' + esc(opts.eyebrow || 'Gruppen-Kalender') + '</p><h2>' + title + '</h2></div>' +
        '<div class="kal-tools">' + seg + '</div></div>' + none + '<div class="kal-body">' + (v === 'monat' ? monthView() : listView()) + '</div>' + (opts.fuss || '');
    }
    // weitere Terminquellen (opts.quellen): Fehler einer Quelle blenden nur diese aus
    function loadQuellen(r) {
      return Promise.all(opts.quellen.map(function (f) { return Promise.resolve().then(function () { return f(r[0], r[1]); }).catch(function () { return []; }); }))
        .then(function (l) { return [].concat.apply([], l.map(function (x) { return Array.isArray(x) ? x : []; })).filter(function (x) { return x && x.start && !isNaN(new Date(x.start)); }); });
    }
    function srcItem(x) {
      var s = new Date(x.start), e = x.end ? new Date(x.end) : null;
      return { kind: 'src', at: s, end: e && e > s ? new Date(e - 1) : null, x: x };
    }
    function srcStyle(it) { return { ico: esc(it.x.ico || (it.x.busy ? '⛔' : '📌')), c: it.x.busy ? '#6b6b6b' : color(it.x.color, 'var(--k-acc)') }; }
    function srcChip(it, c) { return '<span class="kal-chip' + (it.x.busy ? ' block' : '') + '" style="--t:' + c.c + '"><i>' + c.ico + '</i>' + esc(it.x.title || (it.x.busy ? 'Belegt' : 'Termin')) + '</span>'; }
    function srcRow(it, compact) {
      var x = it.x, tag = x.href ? 'a' : 'span';
      return '<' + tag + ' class="kal-item src' + (x.busy ? ' block' : '') + '"' + (x.href ? ' href="' + esc(x.href) + '"' : '') + ' style="--t:' + srcStyle(it).c + '">' +
        '<span class="kal-time">' + (x.all_day ? 'ganzt.' : hm(it.at)) + '</span><span class="kal-it"><b>' + srcStyle(it).ico + ' ' + esc(x.title || (x.busy ? 'Belegt' : 'Termin')) + '</b>' +
        (compact || !(x.sub || x.busy) ? '' : '<small>' + esc(x.sub || 'Belegt') + '</small>') + '</span>' + (x.href ? '<span class="kal-arr">→</span>' : '') + '</' + tag + '>';
    }

    function render() {
      if (opts.kompakt) return renderKompakt();
      var gs = myGroups(), unread = st.feed ? st.feed.unread : 0, g = st.group ? groupById(st.group) : null;
      var chips = opts.gruppe ? '' : '<div class="kal-chips" role="tablist" aria-label="Gruppe wählen">' +
        '<button type="button" role="tab" class="kal-fchip' + (!st.group ? ' on' : '') + '" aria-selected="' + !st.group + '" data-k="group" data-id="">🗓️ Mein Kalender</button>' +
        gs.map(function (x) { return '<button type="button" role="tab" class="kal-fchip' + (st.group === x.id ? ' on' : '') + '" aria-selected="' + (st.group === x.id) + '" data-k="group" data-id="' + esc(x.id) + '">' + esc(x.emoji) + ' ' + esc(x.name) + (x.muted ? ' <small title="stumm">🔕</small>' : '') + '</button>'; }).join('') +
        '<button type="button" class="kal-fchip add" data-k="groups">+ Gruppe</button></div>';
      var top = '<div class="kal-top"><div class="kal-title"><p class="kal-eyebrow">Gruppen-Kalender</p><h2>' + (g ? esc(g.emoji) + ' ' + esc(g.name) : 'Mein Kalender') + '</h2></div>' +
        '<div class="kal-tools"><div class="kal-seg" role="group" aria-label="Ansicht"><button type="button" data-k="view" data-v="liste" aria-pressed="' + (st.view === 'liste') + '">Was kommt</button>' +
        '<button type="button" data-k="view" data-v="woche" aria-pressed="' + (st.view === 'woche') + '">Woche</button>' +
        '<button type="button" data-k="view" data-v="monat" aria-pressed="' + (st.view === 'monat') + '">Monat</button></div>' +
        '<button type="button" class="kal-icon bell" data-k="bell" aria-label="Neu in deinen Gruppen' + (unread ? ': ' + unread + ' neu' : '') + '">🔔' + (unread ? '<b class="kal-dot">' + (unread > 9 ? '9+' : unread) + '</b>' : '') + '</button>' +
        '<button type="button" class="kal-icon" data-k="settings" aria-label="Einstellungen">⚙️</button>' +
        '<button type="button" class="kal-btn" data-k="new">+ Neu</button></div></div>';
      var ghead = g ? '<div class="kal-ghead">' + (g.description ? '<p class="kal-muted">' + esc(g.description) + '</p>' : '') +
        '<button type="button" class="kal-btn small ghost" data-k="group-manage" data-id="' + esc(g.id) + '">👥 ' + plural(g.members, 'Mitglied', 'Mitglieder') + ' · Verwalten</button></div>' : '';
      var none = !gs.length && !st.groups.length ? '<div class="kal-banner intro"><span class="kal-bico">👋</span><span><b>Noch in keiner Gruppe</b><small>Leg eine Gruppe an (z. B. „Zock-Runde“ oder „Familie“) und lade Freunde ein. Jede Gruppe hat ihren eigenen Kalender.</small></span>' +
        '<span class="kal-bact"><button type="button" class="kal-btn small" data-k="groups">Gruppe anlegen</button></span></div>' : '';
      el.innerHTML = top + chips + ghead + none + banners() + '<div class="kal-body">' + (st.view === 'monat' ? monthView() : listView()) + '</div>';
      // gewaehlte Gruppe in der waagerechten Leiste sichtbar machen (ohne die Seite zu scrollen)
      var on = $('.kal-fchip.on', el), bar = $('.kal-chips', el);
      if (on && bar) { var ob = on.getBoundingClientRect(), bb = bar.getBoundingClientRect(); if (ob.right > bb.right) bar.scrollLeft += ob.right - bb.right + 12; }
    }

    // ------------------------------------------------ Klicks im Baustein
    function onClick(e) {
      var b = e.target.closest('[data-k]'); if (!b || !el.contains(b)) return;
      var k = b.getAttribute('data-k'), id = b.getAttribute('data-id');
      if (k === 'retry') return reload();
      if (k === 'view' && opts.onAnsicht) try { opts.onAnsicht(b.getAttribute('data-v')); } catch (x) {}
      if (k === 'wprev' || k === 'wnext' || k === 'wtoday') { st.week = k === 'wtoday' ? weekStart(new Date()) : addDays(st.week, k === 'wprev' ? -7 : 7); return reload(); }
      if (k === 'view') { st.view = b.getAttribute('data-v'); st.picked = true; return reload(); }
      if (k === 'group') { st.group = id || null; return reload(); }
      if (k === 'prev' || k === 'next') { st.month = new Date(st.month.getFullYear(), st.month.getMonth() + (k === 'prev' ? -1 : 1), 1); return reload(); }
      if (k === 'today') { st.month = dayStart(new Date()); st.month.setDate(1); return reload(); }
      if (k === 'event') return openEvent(id);
      if (k === 'bday') return openBday(id);
      if (k === 'block') return blockForm(byId(dat('blocks'), id));
      if (k === 'day') return openDay(b.getAttribute('data-day'));
      if (k === 'bell') return openBell();
      if (k === 'settings') return openSettings();
      if (k === 'new') return openNew();
      if (k === 'event-new') return eventForm(null, {});
      if (k === 'poll-new') return pollForm({});
      if (k === 'groups') return openGroups();
      if (k === 'group-manage') return openGroup(id);
      if (k === 'inv-yes' || k === 'inv-no') return answerInvite(b, id, k === 'inv-yes');
      if (k === 'hh-cal') return busy(b, rpc('hh_calendar_group', { p_household: id })).then(function (g) {
        toast('Gruppe für den Haushalt angelegt 🏠'); changed(); st.group = g || null; reload(); }, function (err) { toast(errText(err)); });
      if (k === 'hh-cal-no') return busy(b, rpc('hh_calendar_hint', { p_household: id, p_off: true })).then(function () {
        toast('Ausgeblendet. Im Haushalt lässt sich die Gruppe jederzeit anlegen.'); reload(); }, function (err) { toast(errText(err)); });
    }
    el.addEventListener('click', onClick);

    // ------------------------------------------------ "+ Neu"
    function openNew() {
      var d = popup(head('Neu', 'Was möchtest du anlegen?') +
        '<div class="kal-newgrid">' +
        '<button type="button" class="kal-newbtn" data-n="event"><span>📅</span><b>Termin</b><small>Feste Zeit: Zocken, Treffen, Party …</small></button>' +
        '<button type="button" class="kal-newbtn" data-n="poll"><span>🗳️</span><b>Termin finden</b><small>2–5 Zeiten vorschlagen, alle stimmen ab</small></button>' +
        '<button type="button" class="kal-newbtn" data-n="block"><span>🔒</span><b>Privater Eintrag</b><small>Nur für dich, zählt als belegt</small></button>' +
        '<button type="button" class="kal-newbtn" data-n="group"><span>👥</span><b>Gruppe</b><small>Neue Gruppe anlegen und Leute einladen</small></button></div>', { small: true });
      d.addEventListener('click', function (e) {
        var b = e.target.closest('[data-n]'); if (!b) return;
        var n = b.getAttribute('data-n'); d.close();
        if (n === 'event') eventForm(null, {}); else if (n === 'poll') pollForm({}); else if (n === 'block') blockForm(null); else openGroups(true);
      });
    }

    // ------------------------------------------------ Tag (Monatsansicht)
    function openDay(k) {
      var d0 = fromYmd(k), list = items().filter(function (it) { return daysOf(it).indexOf(k) >= 0; });
      var d = popup(head(d0.getFullYear(), relDay(d0) === fmtDay(d0) ? fmtDay(d0) : relDay(d0) + ' · ' + fmtDay(d0)) +
        (list.length ? '<div class="kal-list in-dlg">' + list.map(function (it) { return itemRow(it); }).join('') + '</div>' : '<p class="kal-muted">An diesem Tag steht nichts an.</p>') +
        '<div class="kal-actions"><button type="button" class="kal-btn ghost" data-n="block">🔒 Privat</button><button type="button" class="kal-btn" data-n="event">+ Termin an diesem Tag</button></div>', { small: true });
      d.addEventListener('click', function (e) {
        var b = e.target.closest('[data-k],[data-n]');
        if (!b) { if (e.target.closest('a.kal-item')) d.close(); return; }
        var kk = b.getAttribute('data-k'), id = b.getAttribute('data-id'), n = b.getAttribute('data-n');
        d.close();
        if (kk === 'event') openEvent(id); else if (kk === 'bday') openBday(id);
        else if (kk === 'block') blockForm(byId(dat('blocks'), id));
        else if (n === 'event') eventForm(null, { day: k }); else if (n === 'block') blockForm(null, k);
      });
    }

    function openBday(id) {
      var b = byId(dat('birthdays'), id); if (!b) return;
      var gift = byId(dat('gifts'), id);
      var d = popup(head('🎂 Geburtstag', b.me ? 'Dein Geburtstag' : esc(b.name)) +
        '<div class="kal-person">' + avatar(b, 'lg') + '<div><b>' + fmtDay(fromYmd(b.date)) + (b.age ? ' · wird ' + b.age : '') + '</b>' +
        '<p class="kal-muted">' + (b.me ? 'So sehen deine Freunde und Gruppen deinen Geburtstag. Ändern unter ⚙️ → Geburtstag oder im Wunschliste-Profil.' : 'Steht automatisch im Kalender, weil ' + esc(b.name) + ' ihn im Profil eingetragen hat.') + '</p></div></div>' +
        (!b.me && b.wishlist ? '<p><a class="kal-btn" href="' + ROOT + 'wunschliste/?seite=freund&id=' + esc(b.id) + '">🎁 Zur Wunschliste von ' + esc(b.name) + '</a></p>' : '') +
        (!b.me && gift ? '<p class="kal-help">Geschenk-Zeitraum läuft: noch ' + plural(gift.days, 'Tag', 'Tage') + '.</p>' : '') +
        '<div class="kal-actions">' + (b.me ? '<button type="button" class="kal-btn ghost" data-n="set">Einstellungen</button>' : '') + '<button type="button" class="kal-btn ghost" data-k-close>Schließen</button></div>', { small: true });
      d.addEventListener('click', function (e) { if (e.target.closest('[data-n="set"]')) { d.close(); birthdayForm(); } });
    }

    // ------------------------------------------------ Event ansehen (mit Zusage, Erwaehnungen, Abstimmung)
    function openEvent(id) {
      var d = popup(head('', 'Lädt …') + '<p class="kal-muted">…</p>');
      function paint() {
        return rpc('grp_event_detail', { p_event: id }).then(function (ev) {
          if (!d.open) return;
          var t = typeOf(ev), extra = [];
          if (opts.eventActions) try { extra = opts.eventActions(ev) || []; } catch (x) { extra = []; }
          var rs = ev.rsvps || [], by = { yes: [], maybe: [], no: [] };
          rs.forEach(function (r) { (by[r.answer] || []).push(r); });
          var h = head(t.ico + ' ' + t.name + ' · ' + esc(ev.group.emoji) + ' ' + esc(ev.group.name), esc(ev.title));
          h += '<div class="kal-evmeta" style="--t:' + t.c + '"><p class="kal-when">🕒 ' + esc(when(nextEv(ev))) + '</p>' +
            (isRep(ev) ? '<p class="kal-repline">🔁 ' + REPEAT[ev.repeat] + ' <small class="kal-muted">· seit ' + fmtDay(new Date(ev.starts_at)) + ' ' + new Date(ev.starts_at).getFullYear() + ' · Zusage gilt für alle Termine</small></p>' : '') +
            (ev.place ? '<p>📍 ' + esc(ev.place) + '</p>' : '') +
            (ev.link ? '<p>🔗 <a href="' + esc(ev.link) + '" target="_blank" rel="noopener noreferrer">' + esc(ev.link.replace(/^https?:\/\//, '').slice(0, 48)) + '</a></p>' : '') +
            (ev.note ? '<p class="kal-note">' + esc(ev.note) + '</p>' : '') +
            '<p class="kal-muted small">Angelegt von ' + esc(ev.creator ? ev.creator.name : 'jemandem, der nicht mehr da ist') + '</p></div>';
          if (ev.status === 'abstimmung') h += pollBlock(ev);
          else {
            h += '<div class="kal-rsvp" role="group" aria-label="Deine Antwort">' + ['yes', 'maybe', 'no'].map(function (a) {
              return '<button type="button" class="kal-ans ' + a + (ev.my === a ? ' on' : '') + '" data-a="' + a + '" aria-pressed="' + (ev.my === a) + '">' + ANSWER_ICO[a] + ' ' + ANSWER[a] + '</button>';
            }).join('') + '</div>';
            h += '<div class="kal-who">' + ['yes', 'maybe', 'no'].map(function (a) {
              if (!by[a].length) return '';
              return '<div><h4>' + ANSWER[a] + ' <small>' + by[a].length + '</small></h4><ul class="kal-people">' + by[a].map(function (p) { return '<li>' + avatar(p, 'sm') + esc(p.name) + '</li>'; }).join('') + '</ul></div>';
            }).join('') + (rs.length ? '' : '<p class="kal-muted">Noch keine Antworten.</p>') +
              '<p class="kal-muted small">' + (ev.members - rs.length > 0 ? plural(ev.members - rs.length, 'Person hat', 'Personen haben') + ' noch nicht geantwortet.' : 'Alle haben geantwortet.') + '</p></div>';
          }
          if ((ev.mentions || []).length) {
            h += '<div class="kal-mentions"><h4>@ Erwähnt · hast du Zeit?</h4><ul class="kal-people">' + ev.mentions.map(function (m) {
              var tag = m.answer ? '<span class="kal-tag ' + m.answer + '">' + ANSWER[m.answer] + '</span>' : m.busy == null ? '<span class="kal-tag">offen</span>'
                : m.busy ? '<span class="kal-tag busy">laut Kalender belegt</span>' : '<span class="kal-tag free">laut Kalender frei</span>';
              return '<li>' + avatar(m, 'sm') + esc(m.name) + tag + '</li>';
            }).join('') + '</ul><p class="kal-muted small">Frei/belegt kommt aus den Kalendern (Zusagen und private Einträge), ohne Grund oder Titel.</p></div>';
          }
          h += '<div class="kal-actions wrap">' +
            extra.map(function (a, i) { return '<button type="button" class="kal-btn" data-x="' + i + '">' + esc(a.label) + '</button>'; }).join('') +
            (ev.status === 'fest' ? '<button type="button" class="kal-btn ghost" data-n="ics">📥 In meinen Kalender (.ics)</button>' : '') +
            (ev.can_edit ? '<button type="button" class="kal-btn ghost" data-n="edit">Bearbeiten</button><button type="button" class="kal-btn ghost danger" data-n="del">Löschen</button>' : '') + '</div>';
          setBody(d, h);
          d._ev = ev; d._extra = extra;
        }, function (e) { setBody(d, head('', 'Termin') + '<p class="kal-muted">' + esc(errText(e)) + '</p>'); });
      }
      d.addEventListener('click', function (e) {
        var ev = d._ev; if (!ev) return;
        var a = e.target.closest('[data-a]'), v = e.target.closest('[data-vote]'), n = e.target.closest('[data-n]'), x = e.target.closest('[data-x]'), fix = e.target.closest('[data-fix]');
        if (a) { var ans = a.getAttribute('data-a'); return busy(a, rpc('grp_rsvp', { p_event: ev.id, p_answer: ev.my === ans ? null : ans })).then(function () { changed(); reload(); return paint(); }, function (err) { toast(errText(err)); }); }
        if (v) { var s = v.getAttribute('data-slot'), vv = v.getAttribute('data-vote'), cur = v.getAttribute('aria-pressed') === 'true';
          return busy(v, rpc('grp_vote', { p_slot: s, p_answer: cur ? null : vv })).then(function () { changed(); reload(); return paint(); }, function (err) { toast(errText(err)); }); }
        if (fix) { if (!armed(fix, 'Wirklich festlegen?')) return;
          return busy(fix, rpc('grp_fix_poll', { p_event: ev.id, p_slot: fix.getAttribute('data-fix') })).then(function () { toast('Termin steht 🎉'); changed(); reload(); return paint(); }, function (err) { toast(errText(err)); }); }
        if (x) { var act = d._extra[+x.getAttribute('data-x')]; d.close(); if (act && act.onClick) act.onClick(ev); return; }
        if (!n) return;
        var k = n.getAttribute('data-n');
        if (k === 'ics') return downloadIcs(ev);
        if (k === 'edit') { d.close(); return ev.status === 'abstimmung' ? pollForm({ ev: ev }) : eventForm(ev, {}); }
        if (k === 'del') { if (!armed(n, 'Wirklich löschen?')) return;
          return busy(n, rpc('grp_delete_event', { p_event: ev.id })).then(function () { toast('Gelöscht'); d.close(); changed(); reload(); }, function (err) { toast(errText(err)); }); }
      });
      paint();
    }

    function pollBlock(ev) {
      var slots = ev.slot_list || [], best = -1, bestScore = -1;
      slots.forEach(function (s, i) {
        var y = s.votes.filter(function (v) { return v.answer === 'yes'; }).length, m = s.votes.filter(function (v) { return v.answer === 'maybe'; }).length;
        var sc = y * 2 + m; if (sc > bestScore) { bestScore = sc; best = i; }
      });
      if (bestScore <= 0) best = -1;
      return '<div class="kal-poll"><h4>Wann kannst du? <small>Tippe pro Zeit an, ob es passt</small></h4>' + slots.map(function (s, i) {
        var y = s.votes.filter(function (v) { return v.answer === 'yes'; }), m = s.votes.filter(function (v) { return v.answer === 'maybe'; }), no = s.votes.filter(function (v) { return v.answer === 'no'; });
        var meBusy = Api.user && s.busy_ids.indexOf(Api.user.id) >= 0;
        return '<div class="kal-slot' + (i === best ? ' best' : '') + '"><div class="kal-slot-t"><b>' + esc(when({ starts_at: s.starts_at, ends_at: s.ends_at, all_day: s.all_day })) + '</b>' +
          '<small>✓ ' + y.length + ' · ? ' + m.length + ' · ✕ ' + no.length + ' · laut Kalender frei: ' + s.free + ' von ' + ev.members + (meBusy ? ' · <em>du bist belegt</em>' : '') + '</small>' +
          (s.votes.length ? '<span class="kal-mini">' + s.votes.map(function (v) { return '<span class="kal-mv ' + v.answer + '" title="' + esc(v.name + ': ' + ANSWER[v.answer]) + '">' + avatar(v, 'xs') + '</span>'; }).join('') + '</span>' : '') +
          (i === best ? '<span class="kal-besttag">Beste Zeit</span>' : '') + '</div>' +
          '<div class="kal-votes">' + ['yes', 'maybe', 'no'].map(function (a) {
            return '<button type="button" class="kal-vote ' + a + (s.my === a ? ' on' : '') + '" data-slot="' + esc(s.id) + '" data-vote="' + a + '" aria-pressed="' + (s.my === a) + '" aria-label="' + ANSWER[a] + '">' + ANSWER_ICO[a] + '</button>';
          }).join('') + (ev.can_edit ? '<button type="button" class="kal-btn small' + (i === best ? '' : ' ghost') + '" data-fix="' + esc(s.id) + '">Festlegen</button>' : '') + '</div></div>';
      }).join('') + '</div>';
    }

    // ------------------------------------------------ Mitglieder fuer Erwaehnungen mit frei/belegt
    function mentionPicker(wrap, groupId, getTime, selected, skipEvent) {
      var members = [], timer = null, seq = 0;
      function paintM(avail) {
        var others = members.filter(function (m) { return m.status === 'member' && !m.me; });
        if (!others.length) { wrap.innerHTML = '<p class="kal-muted small">Noch niemand außer dir in der Gruppe.</p>'; return; }
        wrap.innerHTML = '<div class="kal-mpick">' + others.map(function (m) {
          var on = selected.indexOf(m.id) >= 0, a = avail && avail[m.id];
          var tag = a == null ? '' : a ? '<em class="busy">belegt</em>' : '<em class="free">frei</em>';
          return '<button type="button" class="kal-mchip' + (on ? ' on' : '') + '" data-m="' + esc(m.id) + '" aria-pressed="' + on + '">' + avatar(m, 'xs') + '@' + esc(m.name) + tag + '</button>';
        }).join('') + '</div>';
      }
      function check() {
        var tm = getTime(); if (!tm || !members.length) return paintM(null);
        var ids = members.filter(function (m) { return !m.me && m.status === 'member'; }).map(function (m) { return m.id; }), my = ++seq;
        wrap.setAttribute('aria-busy', 'true');
        var args = { p_users: ids, p_from: tm[0].toISOString(), p_to: tm[1].toISOString(), p_skip_event: skipEvent || null };
        // mit Gruppe: importierte Kalender zaehlen nur, wenn die Person sie in dieser Gruppe zeigt (alte Datenbank: ohne p_group)
        rpc('grp_availability', Object.assign({ p_group: groupId || null }, args)).catch(function () { return rpc('grp_availability', args); }).then(function (rows) {
          if (my !== seq) return;   // eine neuere Abfrage laeuft (Zeit wurde geaendert)
          wrap.removeAttribute('aria-busy');
          var map = {}; (rows || []).forEach(function (r) { map[r.user_id] = r.busy; }); paintM(map);
        }, function () { if (my === seq) { wrap.removeAttribute('aria-busy'); paintM(null); } });
      }
      wrap.addEventListener('click', function (e) {
        var b = e.target.closest('[data-m]'); if (!b) return;
        var id = b.getAttribute('data-m'), i = selected.indexOf(id);
        if (i >= 0) selected.splice(i, 1); else selected.push(id);
        b.classList.toggle('on', i < 0); b.setAttribute('aria-pressed', i < 0);
      });
      function load(gid) {
        groupId = gid; wrap.innerHTML = '<p class="kal-muted small">Lädt …</p>';
        if (!gid) { members = []; wrap.innerHTML = ''; return; }
        rpc('grp_members_of', { p_group: gid }).then(function (m) { members = m || []; check(); }, function () { wrap.innerHTML = ''; });
      }
      load(groupId);
      return { load: load, refresh: function () { clearTimeout(timer); timer = setTimeout(check, 250); } };
    }

    function groupSelect(cur) {
      var gs = myGroups();
      return '<label>Gruppe<select name="group" required>' + gs.map(function (g) {
        return '<option value="' + esc(g.id) + '"' + (g.id === cur ? ' selected' : '') + '>' + esc(g.emoji) + ' ' + esc(g.name) + '</option>';
      }).join('') + '</select></label>';
    }
    function typePicker(cur) {
      var list = PICK.slice(); if (cur && list.indexOf(cur) < 0) list.push(cur);
      return '<fieldset class="kal-types"><legend>Art</legend>' + list.map(function (k) {
        var t = TYPES[k];
        return '<label style="--t:' + t.c + '"><input type="radio" name="type" value="' + k + '"' + (k === (cur || 'zocken') ? ' checked' : '') + '><span>' + t.ico + '</span><small>' + t.name + '</small></label>';
      }).join('') + '</fieldset>';
    }
    function needGroup() {
      if (myGroups().length) return false;
      toast('Leg zuerst eine Gruppe an.'); openGroups(true); return true;
    }

    // ------------------------------------------------ Event anlegen/bearbeiten
    function eventForm(ev, pre) {
      if (!ev && needGroup()) return;
      pre = pre || {};
      var s = ev ? new Date(ev.starts_at) : pre.day ? local(pre.day, '19:00') : (function () { var x = new Date(); x.setMinutes(0, 0, 0); x.setHours(x.getHours() + 2); return x; })();
      // ohne Ende bleibt "Bis" leer (sonst bekaeme ein Event beim Bearbeiten unbemerkt eine Endzeit)
      var e2 = ev ? (ev.ends_at ? new Date(ev.ends_at) : null) : new Date(s.getTime() + 3 * 3600e3);
      var gid = ev ? ev.group_id : pre.group || st.group || (myGroups()[0] || {}).id;
      var mentions = ev ? (ev.mentions || []).map(function (m) { return m.id; }) : [];
      var allDay = ev ? ev.all_day : pre.type === 'geburtstag';
      // Wiederholung: Geburtstag ist von selbst jaehrlich (bleibt aenderbar)
      var repeat = ev ? (REPEAT[ev.repeat] ? ev.repeat : 'none') : REPEAT[pre.repeat] ? pre.repeat : pre.type === 'geburtstag' ? 'yearly' : 'none';
      // laufende Abstimmung: nur Texte aendern, die Zeiten kommen aus den Vorschlaegen
      var poll = ev && ev.status === 'abstimmung';
      var d = popup(head(ev ? (poll ? 'Abstimmung bearbeiten' : 'Termin bearbeiten') : 'Neuer Termin', ev ? esc(ev.title) : 'Was steht an?') +
        '<form class="kal-form" novalidate>' + (ev ? '' : groupSelect(gid)) + typePicker(ev ? ev.type : pre.type) +
        '<label>Titel<input name="title" maxlength="80" required placeholder="z. B. Valorant-Abend, Grillen im Park" value="' + esc(ev ? ev.title : pre.title || '') + '"></label>' +
        '<div class="kal-whenf"' + (poll ? ' hidden' : '') + '><label class="kal-switch"><input type="checkbox" name="all_day"' + (allDay ? ' checked' : '') + '><span>Ganztägig</span></label>' +
        '<div class="kal-row"><label>Datum<input type="date" name="date" required value="' + ymd(s) + '"></label>' +
        '<label class="t">Von<input type="time" name="from" value="' + hm(s) + '"></label><label class="t">Bis<input type="time" name="to" value="' + (e2 ? hm(e2) : '') + '"></label></div>' +
        '<label>Bis Datum <small>(optional, mehrtägig)</small><input type="date" name="date2" value="' + (e2 && !sameDay(s, e2) ? ymd(e2) : '') + '"></label>' +
        '<label class="kal-repeat">🔁 Wiederholen<select name="repeat">' + Object.keys(REPEAT).map(function (k) {
          return '<option value="' + k + '"' + (k === repeat ? ' selected' : '') + '>' + REPEAT[k] + '</option>'; }).join('') + '</select></label>' +
        (ev && isRep(ev) ? '<p class="kal-help">Änderungen gelten für alle Termine der Serie. Das Datum ist der erste Termin.</p>' : '') + '</div>' +
        (poll ? '<p class="kal-help">Die Zeitvorschläge bleiben, wie sie sind. Mit „Festlegen“ wird daraus ein fester Termin.</p>' : '') +
        '<label>Ort <small>(optional)</small><input name="place" maxlength="200" placeholder="z. B. bei Anna, Discord, Stadtpark" value="' + esc(ev ? ev.place : '') + '"></label>' +
        '<label>Link <small>(optional, z. B. Discord)</small><input name="link" type="url" maxlength="400" placeholder="https://" value="' + esc(ev ? ev.link : '') + '"></label>' +
        '<label>Notiz <small>(optional)</small><textarea name="note" maxlength="1000" rows="2">' + esc(ev ? ev.note : pre.note || '') + '</textarea></label>' +
        '<div class="kal-field"><span class="kal-lbl">@ Leute erwähnen <small>– sie bekommen eine Anfrage; frei/belegt laut Kalender</small></span><div class="kal-mwrap"></div></div>' +
        '<p class="kal-msg" role="status"></p>' +
        '<div class="kal-actions"><button type="button" class="kal-btn ghost" data-k-close>Abbrechen</button><button type="submit" class="kal-btn">' + (ev ? 'Speichern' : 'Termin anlegen') + '</button></div></form>', { form: true });
      var f = $('form', d);
      function times() {
        if (!f.date.value) return null;
        var ad = f.all_day.checked, a = ad ? local(f.date.value) : local(f.date.value, f.from.value || '00:00');
        var endDay = f.date2.value || f.date.value, b = ad ? addDays(local(endDay), 1) : local(endDay, f.to.value || f.from.value || '00:00');
        if (!ad && f.to.value && !f.date2.value && b <= a) b = addDays(b, 1);   // ueber Mitternacht
        if (!ad && !f.to.value) b = new Date(a.getTime() + 2 * 3600e3);
        return [a, b];
      }
      function sync() { $$('.t', f).forEach(function (l) { l.hidden = f.all_day.checked; }); }
      sync();
      var mp = mentionPicker($('.kal-mwrap', f), gid, poll ? function () { return null; } : times, mentions, ev && ev.id);
      f.addEventListener('change', function (e) {
        if (e.target.name === 'group') mp.load(e.target.value);
        // Kategorie Geburtstag: ganztaegig und jaehrlich vorauswaehlen (beides bleibt aenderbar)
        if (e.target.name === 'type' && e.target.value === 'geburtstag' && !poll) { f.all_day.checked = true; f.repeat.value = 'yearly'; sync(); }
        if (e.target.name === 'all_day' || e.target.name === 'type') sync();
        mp.refresh();
      });
      f.addEventListener('input', function (e) { if (/date|from|to/.test(e.target.name)) mp.refresh(); });
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var msg = $('.kal-msg', f), tm = times(), title = f.title.value.trim(), link = f.link.value.trim();
        if (!title) { msg.textContent = 'Bitte einen Titel eingeben.'; return f.title.focus(); }
        if (!tm) { msg.textContent = 'Bitte ein Datum wählen.'; return; }
        if (f.date2.value && f.date2.value < f.date.value) { msg.textContent = 'Das Bis-Datum liegt vor dem Datum.'; return f.date2.focus(); }
        if (link && !/^https?:\/\//i.test(link)) { msg.textContent = 'Der Link muss mit https:// beginnen.'; return f.link.focus(); }
        var ad = f.all_day.checked, endIso = ad ? (f.date2.value ? local(f.date2.value).toISOString() : null) : (f.to.value || f.date2.value ? tm[1].toISOString() : null);
        var rp = poll ? 'none' : f.repeat.value, maxDays = { weekly: 7, monthly: 28, yearly: 365 }[rp];
        if (maxDays && effEnd(tm[0], endIso ? new Date(endIso) : null, ad) - tm[0] > maxDays * 864e5) { msg.textContent = 'Ein Termin, der sich wiederholt, darf nicht länger dauern als bis zur nächsten Wiederholung.'; return; }
        var btn = $('[type=submit]', f);
        var args = { p_id: ev ? ev.id : null, p_group: ev ? ev.group_id : f.group.value, p_type: f.type.value, p_title: title,
          p_starts_at: tm[0].toISOString(), p_ends_at: endIso, p_all_day: ad, p_place: f.place.value.trim(), p_link: link, p_note: f.note.value.trim(),
          p_mentions: mentions, p_ref_app: ev ? ev.ref_app : pre.ref_app || null, p_ref_id: ev ? ev.ref_id : pre.ref_id || null };
        // p_repeat nur, wenn es um eine Wiederholung geht (so speichert die Seite auch mit einer Datenbank ohne die Erweiterung)
        if (!poll && (rp !== 'none' || (ev && isRep(ev)))) args.p_repeat = rp;
        busy(btn, rpc('grp_save_event', args)).then(function (id) {
          toast(ev ? 'Gespeichert ✓' : 'Termin angelegt 🎉'); d.close(); changed(); reload(); if (pre.onSaved) pre.onSaved(id);
        }, function (err) { msg.textContent = errText(err); });
      });
      setTimeout(function () { if (!ev) f.title.focus(); }, 50);
    }

    // ------------------------------------------------ Termin finden
    function pollForm(pre) {
      if (pre.ev) return eventForm(Object.assign({}, pre.ev, { starts_at: new Date().toISOString() }), {});   // Abstimmung: nur Texte aendern
      if (needGroup()) return;
      var gid = pre.group || st.group || (myGroups()[0] || {}).id, mentions = [];
      function slotRow(i, dt) {
        return '<div class="kal-slotrow" data-i="' + i + '"><span class="kal-sn">' + (i + 1) + '</span><input type="date" name="sd" value="' + ymd(dt) + '" aria-label="Datum ' + (i + 1) + '">' +
          '<input type="time" name="st" value="' + hm(dt) + '" aria-label="Uhrzeit ' + (i + 1) + '"><button type="button" class="kal-icon" data-rm aria-label="Vorschlag entfernen">✕</button></div>';
      }
      var base = dayStart(addDays(new Date(), 1)); base.setHours(19);
      var d = popup(head('Termin finden', 'Wann passt es allen?') +
        '<form class="kal-form" novalidate>' + groupSelect(gid) + typePicker(pre.type) +
        '<label>Titel<input name="title" maxlength="80" required placeholder="z. B. Spieleabend, Grillen" value="' + esc(pre.title || '') + '"></label>' +
        '<div class="kal-field"><span class="kal-lbl">Zeitvorschläge <small>(2 bis 5)</small></span><div class="kal-slots">' +
        [0, 1, 2].map(function (i) { return slotRow(i, addDays(base, i)); }).join('') + '</div>' +
        '<button type="button" class="kal-btn small ghost" data-add>+ Weitere Zeit</button></div>' +
        '<label>Ort <small>(optional)</small><input name="place" maxlength="200"></label>' +
        '<label>Notiz <small>(optional)</small><textarea name="note" maxlength="1000" rows="2"></textarea></label>' +
        '<div class="kal-field"><span class="kal-lbl">@ Leute erwähnen <small>(optional)</small></span><div class="kal-mwrap"></div></div>' +
        '<p class="kal-help">Alle in der Gruppe stimmen ab. Pro Zeit siehst du, wer laut Kalender frei wäre. Mit „Festlegen“ machst du aus der besten Zeit einen festen Termin.</p>' +
        '<p class="kal-msg" role="status"></p>' +
        '<div class="kal-actions"><button type="button" class="kal-btn ghost" data-k-close>Abbrechen</button><button type="submit" class="kal-btn">Abstimmung starten</button></div></form>', { form: true });
      var f = $('form', d), wrap = $('.kal-slots', f);
      var mp = mentionPicker($('.kal-mwrap', f), gid, function () { return null; }, mentions);
      function renumber() { $$('.kal-slotrow', wrap).forEach(function (r, i) { $('.kal-sn', r).textContent = i + 1; }); $('[data-add]', f).hidden = $$('.kal-slotrow', wrap).length >= 5; }
      f.addEventListener('click', function (e) {
        if (e.target.closest('[data-add]')) { var n = $$('.kal-slotrow', wrap).length; if (n < 5) wrap.insertAdjacentHTML('beforeend', slotRow(n, addDays(base, n))); renumber(); }
        var rm = e.target.closest('[data-rm]'); if (rm) { if ($$('.kal-slotrow', wrap).length > 2) rm.closest('.kal-slotrow').remove(); else toast('Mindestens 2 Vorschläge.'); renumber(); }
      });
      f.addEventListener('change', function (e) { if (e.target.name === 'group') mp.load(e.target.value); });
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var msg = $('.kal-msg', f), title = f.title.value.trim();
        if (!title) { msg.textContent = 'Bitte einen Titel eingeben.'; return; }
        var slots = $$('.kal-slotrow', wrap).map(function (r) {
          var dv = $('[name=sd]', r).value, tv = $('[name=st]', r).value;
          if (!dv) return null;
          return { starts_at: (tv ? local(dv, tv) : local(dv)).toISOString(), all_day: !tv };
        }).filter(Boolean);
        if (slots.length < 2) { msg.textContent = 'Bitte mindestens 2 Zeiten vorschlagen.'; return; }
        busy($('[type=submit]', f), rpc('grp_create_poll', { p_group: f.group.value, p_type: f.type.value, p_title: title, p_slots: slots,
          p_place: f.place.value.trim(), p_link: '', p_note: f.note.value.trim(), p_mentions: mentions })).then(function (id) {
          toast('Abstimmung gestartet 🗳️'); d.close(); changed(); reload().then(function () { openEvent(id); });
        }, function (err) { msg.textContent = errText(err); });
      });
    }

    // ------------------------------------------------ Privater Eintrag
    function blockForm(bl, day) {
      var s = bl ? new Date(bl.starts_at) : day ? local(day, '09:00') : (function () { var x = new Date(); x.setMinutes(0, 0, 0); x.setHours(x.getHours() + 1); return x; })();
      var e2 = bl ? new Date(bl.ends_at) : new Date(s.getTime() + 2 * 3600e3);
      var d = popup(head('🔒 Privat · nur für dich', bl ? 'Privaten Eintrag bearbeiten' : 'Privater Eintrag') +
        '<form class="kal-form" novalidate><p class="kal-help">Niemand sieht Titel oder Inhalt. Für andere zählt die Zeit nur als „belegt“, z. B. wenn sie dich bei einem Termin erwähnen.</p>' +
        '<label>Titel <small>(nur für dich)</small><input name="title" maxlength="80" placeholder="z. B. Arbeit, Urlaub, Arzt" value="' + esc(bl ? bl.title : '') + '"></label>' +
        '<label class="kal-switch"><input type="checkbox" name="all_day"' + (bl && bl.all_day ? ' checked' : '') + '><span>Ganztägig</span></label>' +
        '<div class="kal-row"><label>Von<input type="date" name="d1" value="' + ymd(s) + '"></label><label class="t">Uhrzeit<input type="time" name="t1" value="' + hm(s) + '"></label></div>' +
        '<div class="kal-row"><label>Bis<input type="date" name="d2" value="' + ymd(e2) + '"></label><label class="t">Uhrzeit<input type="time" name="t2" value="' + hm(e2) + '"></label></div>' +
        '<p class="kal-msg" role="status"></p><div class="kal-actions">' + (bl ? '<button type="button" class="kal-btn ghost danger" data-del>Löschen</button>' : '') +
        '<button type="button" class="kal-btn ghost" data-k-close>Abbrechen</button><button type="submit" class="kal-btn">Speichern</button></div></form>', { form: true });
      var f = $('form', d);
      function sync() { $$('.t', f).forEach(function (l) { l.hidden = f.all_day.checked; }); }
      sync(); f.all_day.addEventListener('change', sync);
      f.addEventListener('click', function (e) {
        var b = e.target.closest('[data-del]'); if (!b || !armed(b, 'Wirklich löschen?')) return;
        busy(b, Api.remove('grp_private_blocks', 'id=eq.' + bl.id)).then(function () { toast('Gelöscht'); d.close(); reload(); }, function (err) { toast(errText(err)); });
      });
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var ad = f.all_day.checked, msg = $('.kal-msg', f);
        var a = ad ? local(f.d1.value) : local(f.d1.value, f.t1.value || '00:00'), b = ad ? local(f.d2.value || f.d1.value, '23:59') : local(f.d2.value || f.d1.value, f.t2.value || '23:59');
        if (!f.d1.value || b <= a) { msg.textContent = 'Das Ende muss nach dem Anfang liegen.'; return; }
        var row = { title: f.title.value.trim(), starts_at: a.toISOString(), ends_at: b.toISOString(), all_day: ad };
        busy($('[type=submit]', f), bl ? Api.update('grp_private_blocks', 'id=eq.' + bl.id, row) : Api.insert('grp_private_blocks', row)).then(function () {
          toast('Gespeichert ✓'); d.close(); reload();
        }, function (err) { msg.textContent = errText(err); });
      });
    }

    // ------------------------------------------------ Glocke
    function feedText(it) {
      var g = it.group ? esc(it.group.emoji) + ' ' + esc(it.group.name) : '', ev = it.event, by = it.by ? esc(it.by.name) : 'Jemand';
      switch (it.kind) {
        case 'invite': return ['📨', by + ' lädt dich in „' + esc(it.group.name) + '“ ein', g];
        case 'event': return [typeOf(ev).ico, by + ' hat „' + esc(ev.title) + '“ angelegt', g + ' · ' + esc(whenRep(ev))];
        case 'poll': return ['🗳️', by + ' sucht einen Termin: „' + esc(ev.title) + '“', g + (ev.voted ? ' · abgestimmt' : ' · stimm ab')];
        case 'mention': return ['@', by + ' fragt, ob du Zeit hast: „' + esc(ev.title) + '“', g + ' · ' + (it.answer ? 'du: ' + ANSWER[it.answer] : esc(whenRep(ev)))];
        case 'reminder': return ['⏰', (it.soon ? 'Gleich: ' : 'Morgen: ') + '„' + esc(ev.title) + '“', g + ' · ' + esc(whenRep(ev))];
        case 'birthday': return ['🎂', esc(it.person.name) + ' hat ' + (it.days === 0 ? 'heute' : 'morgen') + ' Geburtstag', ''];
        case 'gift': return ['🎁', 'Geschenk für ' + esc(it.person.name) + ' besorgen', 'Geburtstag ' + inDays(it.days) + (it.wishlist ? ' · Wunschliste ansehen' : '')];
      }
      return ['•', '', ''];
    }
    function openBell() {
      var d = popup(head('Gruppen-Kalender', 'Neu in deinen Gruppen') + '<p class="kal-muted">Lädt …</p>', { small: true });
      rpc('grp_feed').then(function (f) {
        var seen = f.seen_at ? new Date(f.seen_at) : new Date(0), list = f.items || [];
        setBody(d, head('Gruppen-Kalender', 'Neu in deinen Gruppen') + (list.length ? '<ul class="kal-feed">' + list.map(function (it, i) {
          var t = feedText(it), fresh = new Date(it.at) > seen;
          return '<li class="' + (fresh ? 'new' : '') + '"><button type="button" data-i="' + i + '"><span class="kal-fico">' + t[0] + '</span><span><b>' + t[1] + '</b><small>' + t[2] + '</small></span></button>' +
            (it.kind === 'invite' ? '<span class="kal-bact"><button type="button" class="kal-btn small ghost" data-inv="no" data-id="' + esc(it.group.id) + '">Ablehnen</button><button type="button" class="kal-btn small" data-inv="yes" data-id="' + esc(it.group.id) + '">Annehmen</button></span>' : '') + '</li>';
        }).join('') + '</ul>' : '<p class="kal-muted">Nichts Neues. Hier erscheinen Einladungen, neue Termine, Erwähnungen, Abstimmungen, Erinnerungen und Geburtstage.</p>') +
          '<div class="kal-actions"><button type="button" class="kal-btn ghost" data-n="notify">Benachrichtigungen einstellen</button></div>');
        d._items = list;
        rpc('grp_feed_seen').then(function () { if (st.feed) st.feed.unread = 0; var b = $('.bell .kal-dot', el); if (b) b.remove(); changed(); }, function () {});
      }, function (e) { setBody(d, head('', 'Neu in deinen Gruppen') + '<p class="kal-muted">' + esc(errText(e)) + '</p>'); });
      d.addEventListener('click', function (e) {
        var inv = e.target.closest('[data-inv]');
        if (inv) return answerInvite(inv, inv.getAttribute('data-id'), inv.getAttribute('data-inv') === 'yes', function () { d.close(); });
        if (e.target.closest('[data-n="notify"]')) { d.close(); return notifyForm(); }
        var b = e.target.closest('[data-i]'); if (!b) return;
        var it = d._items[+b.getAttribute('data-i')]; d.close();
        if (it.event) openEvent(it.event.id);
        else if (it.kind === 'invite') openGroups();
        else if (it.kind === 'gift' && it.wishlist) location.href = ROOT + 'wunschliste/?seite=freund&id=' + encodeURIComponent(it.person.id);
      });
    }

    // ------------------------------------------------ Einstellungen
    function openSettings() {
      var d = popup(head('Gruppen-Kalender', 'Einstellungen') +
        '<div class="kal-newgrid">' +
        '<button type="button" class="kal-newbtn" data-n="groups"><span>👥</span><b>Gruppen</b><small>Anlegen, einladen, verlassen</small></button>' +
        '<button type="button" class="kal-newbtn" data-n="notify"><span>🔔</span><b>Benachrichtigungen</b><small>Was in der Glocke erscheint</small></button>' +
        '<button type="button" class="kal-newbtn" data-n="bday"><span>🎂</span><b>Geburtstag</b><small>Für Freunde und Gruppen, Alter freiwillig</small></button>' +
        '<button type="button" class="kal-newbtn" data-n="quellen"><span>🔗</span><b>Kalenderquellen</b><small>Eigene Kalender, frei/belegt, Datenschutz</small></button></div>', { small: true });
      d.addEventListener('click', function (e) {
        var b = e.target.closest('[data-n]'); if (!b) return; var n = b.getAttribute('data-n'); d.close();
        if (n === 'groups') openGroups(); else if (n === 'notify') notifyForm(); else if (n === 'quellen') openQuellen(); else birthdayForm();
      });
    }

    // ------------------------------------------------ Meine Kalenderquellen (Einwilligungen, Schalter, Loeschen, Vorschau)
    var ART = { google: ['🟢', 'Google Kalender'], microsoft: ['🟦', 'Microsoft / Outlook'], ics_link: ['🔗', 'Kalender-Link (ICS)'], ics_datei: ['📄', 'ICS-Datei'], stundenplan: ['🏫', 'Stundenplan'] };
    var QSTATUS = { aktiv: 'aktiv', abgelaufen: 'Zugang abgelaufen', fehler: 'Abgleich fehlgeschlagen', pausiert: 'pausiert' };
    var EINW = {
      import: ['Zeiten aus meinen Kalendern holen', 'Skeison speichert nur Beginn und Ende deiner Termine (14 Tage zurück bis 60 Tage voraus), ohne Titel. Grundlage für alles andere.'],
      details_fuer_mich: ['Details nur für mich', 'Titel und Ort deiner Termine werden verschlüsselt gespeichert, damit nur du sie in „Mein Kalender“ siehst. Niemand sonst, auch nicht deine Gruppen.'],
      andere_sehen_belegt: ['Für andere als „belegt“ zeigen', 'Mitglieder deiner Gruppen sehen bei Quellen, die du freigibst, nur „belegt“ zu bestimmten Zeiten. Nie Titel, Ort oder woher der Termin kommt.']
    };
    // Einwilligung mit Haekchen "mindestens 16" in einem eigenen kleinen Fenster; then(true) nach Erfolg
    function einwilligen(art) {
      return new Promise(function (resolve) {
        var ok = false;
        var d = popup(head('Einwilligung', esc(EINW[art][0])) + '<form class="kal-form" novalidate><p class="kal-help">' + esc(EINW[art][1]) + '</p>' +
          '<label class="kal-check"><input type="checkbox" name="ab16"><span>Ich bin mindestens 16 Jahre alt.</span></label>' +
          '<label class="kal-check"><input type="checkbox" name="ja"><span>Ich willige ein. Widerrufen kann ich jederzeit unter ⚙️ → Kalenderquellen; dann wird sofort gelöscht bzw. ausgeblendet.</span></label>' +
          '<p class="kal-muted small"><a href="' + ROOT + 'datenschutz/#kalender" target="_blank" rel="noopener">Mehr in der Datenschutzerklärung</a></p>' +
          '<p class="kal-msg" role="status"></p><div class="kal-actions"><button type="button" class="kal-btn ghost" data-k-close>Abbrechen</button><button type="submit" class="kal-btn">Einwilligen</button></div></form>',
          { form: true, small: true, onClose: function () { resolve(ok); } });
        var f = $('form', d);
        f.addEventListener('submit', function (e) {
          e.preventDefault();
          var msg = $('.kal-msg', f);
          if (!f.ab16.checked) { msg.textContent = 'Kalenderquellen sind erst ab 16 Jahren möglich.'; return; }
          if (!f.ja.checked) { msg.textContent = 'Bitte setze das Häkchen bei der Einwilligung.'; return; }
          busy($('[type=submit]', f), rpc('kalender_einwilligung', { p_art: art, p_erteilen: true, p_ab16: true })).then(function () { ok = true; d.close(); }, function (err) { msg.textContent = errText(err); });
        });
      });
    }
    function openQuellen() {
      var d = popup(head('Gruppen-Kalender', 'Meine Kalenderquellen') + '<p class="kal-muted">Lädt …</p>', { form: true });
      var vorschau = null;
      function paint() {
        return Promise.all([Api.get('calendar_consents', 'select=art,ab16_bestaetigt,widerrufen_am'),
          Api.get('calendar_sources', 'select=id,art,bezeichnung,mit_details,status,last_sync_at,sichtbar_fuer_andere,created_at&order=created_at'),
          Api.get('calendar_group_visibility', 'select=gruppe_id,sichtbar,private_blocker_zeigen')]).then(function (x) {
          if (!d.open) return;
          var ein = {}; (x[0] || []).forEach(function (c) { ein[c.art] = c.ab16_bestaetigt && !c.widerrufen_am; });
          var qs = x[1] || [], vis = {}, blk = {}; (x[2] || []).forEach(function (v) { vis[v.gruppe_id] = v.sichtbar; blk[v.gruppe_id] = v.private_blocker_zeigen === true; });
          var gs = myGroups(), h = head('Gruppen-Kalender', 'Meine Kalenderquellen');
          if (!ein.import) {
            h += '<div class="kal-consent"><p class="kal-help">Hier verbindest du bald eigene Kalender (Datei, Link, Stundenplan, Google, Microsoft) mit Skeison. ' +
              'Gespeichert werden <b>nur Zeiten</b>: Beginn und Ende, 14 Tage zurück bis 60 Tage voraus. Titel nur, wenn du „Details nur für mich“ einschaltest, und dann verschlüsselt.</p>' +
              '<ul class="kal-pts"><li>Andere sehen höchstens „belegt“, nie Titel, Ort oder woher der Termin kommt.</li><li>Pro Quelle und pro Gruppe einzeln abschaltbar.</li><li>„Verknüpfung lösen“ löscht alles zu dieser Quelle sofort.</li></ul>' +
              '<div class="kal-actions"><button type="button" class="kal-btn ghost" data-k-close>Später</button><button type="button" class="kal-btn" data-q="start">Einwilligen und einrichten</button></div></div>';
          } else {
            h += '<div class="kal-banner intro"><span class="kal-bico">🔜</span><span><b>Bald: ICS, Stundenplan, Google, Microsoft</b><small>Das Verknüpfen kommt in den nächsten Updates. Deine Einstellungen hier gelten dann sofort.</small></span></div>';
            h += '<h4>Quellen <small>' + qs.length + ' von 10</small></h4>' + (qs.length ? '<ul class="kal-srcs">' + qs.map(function (q) {
              var a = ART[q.art] || ['📅', q.art];
              return '<li class="kal-src" data-id="' + esc(q.id) + '"><div class="kal-src-h"><span class="kal-gemoji">' + a[0] + '</span><span><b>' + esc(q.bezeichnung) + '</b><small>' + esc(a[1]) + ' · ' +
                esc(QSTATUS[q.status] || q.status) + (q.last_sync_at ? ' · abgeglichen ' + relDay(new Date(q.last_sync_at)) + ', ' + hm(new Date(q.last_sync_at)) : '') + '</small></span></div>' +
                '<label class="kal-switch"><input type="checkbox" data-sw="sichtbar_fuer_andere"' + (q.sichtbar_fuer_andere ? ' checked' : '') + '><span>Für andere als „belegt“ zeigen</span></label>' +
                '<label class="kal-switch"><input type="checkbox" data-sw="mit_details"' + (q.mit_details ? ' checked' : '') + '><span>Details nur für mich <small class="kal-muted">(Titel/Ort verschlüsselt)</small></span></label>' +
                '<div class="kal-actions wrap"><button type="button" class="kal-btn small ghost" data-q="pause">' + (q.status === 'pausiert' ? 'Fortsetzen' : 'Pausieren') + '</button>' +
                '<button type="button" class="kal-btn small ghost" data-q="details">Details löschen</button><button type="button" class="kal-btn small ghost danger" data-q="loesen">Verknüpfung lösen</button></div></li>';
            }).join('') + '</ul>' : '<p class="kal-muted small">Noch keine Quelle verknüpft.</p>');
            h += '<h4>Pro Gruppe</h4>' + (gs.length ? '<p class="kal-muted small">Gilt für alle Quellen, die du für andere als „belegt“ zeigst.</p>' + gs.map(function (g) {
              // private Eintraege (🔒) nur mit eigenem Schalter als Zeitspanne (Standard aus; sonst nur frei/belegt beim Erwaehnen)
              return '<label class="kal-switch"><input type="checkbox" data-grp="' + esc(g.id) + '"' + (vis[g.id] === false ? '' : ' checked') + '><span>' + esc(g.emoji) + ' ' + esc(g.name) + ': belegt zeigen</span></label>' +
                '<label class="kal-switch sub"><input type="checkbox" data-grpb="' + esc(g.id) + '"' + (blk[g.id] && vis[g.id] !== false ? ' checked' : '') + (vis[g.id] === false ? ' disabled' : '') +
                '><span>auch private Einträge 🔒 als Zeitspanne <small class="kal-muted">(ohne Titel; sonst nur „frei/belegt“ beim Erwähnen)</small></span></label>';
            }).join('') : '<p class="kal-muted small">Du bist noch in keiner Gruppe.</p>');
            h += '<div class="kal-preview"><p><b>Was sehen andere?</b> <small class="kal-muted">die nächsten 7 Tage</small></p>' + (gs.length ? '<span class="kal-inline"><select data-q="vgruppe" aria-label="Gruppe für die Vorschau">' +
              gs.map(function (g) { return '<option value="' + esc(g.id) + '"' + (vorschau && vorschau.g === g.id ? ' selected' : '') + '>' + esc(g.emoji) + ' ' + esc(g.name) + '</option>'; }).join('') +
              '</select><button type="button" class="kal-btn small" data-q="vorschau">Ansehen</button></span>' + (vorschau ? vorschauHtml(vorschau) : '') : '<p class="kal-muted small">Erst in einer Gruppe sichtbar.</p>') + '</div>';
            h += '<h4>Einwilligungen</h4><ul class="kal-mlist">' + ['import', 'details_fuer_mich', 'andere_sehen_belegt'].map(function (art) {
              return '<li><span class="kal-ein"><b>' + esc(EINW[art][0]) + '</b><small>' + (ein[art] ? 'erteilt' : 'nicht erteilt') + '</small></span><span class="kal-bact">' +
                (ein[art] ? '<button type="button" class="kal-btn small ghost danger" data-widerruf="' + art + '">Widerrufen</button>' : (art === 'import' ? '' : '<button type="button" class="kal-btn small ghost" data-erteilen="' + art + '">Erteilen</button>')) + '</span></li>';
            }).join('') + '</ul><p class="kal-muted small">Widerruf von „Zeiten holen“ löscht alle Quellen mit allem. Widerruf von „Details“ löscht alle Titel, von „belegt zeigen“ blendet sofort alles für andere aus.</p>';
            h += '<div class="kal-actions wrap"><button type="button" class="kal-btn ghost" data-q="export">📥 Meine Kalender-Daten (JSON)</button><button type="button" class="kal-btn" data-k-close>Fertig</button></div>';
          }
          setBody(d, h); d._qs = qs; d._ein = ein;
        }, function (e) { setBody(d, head('', 'Meine Kalenderquellen') + '<p class="kal-muted">' + esc(/404|PGRST|relation/.test(String(e.code || e.status)) ? 'Kommt bald.' : errText(e)) + '</p>'); });
      }
      function vorschauHtml(v) {
        if (!v.rows.length) return '<p class="kal-muted small">Die anderen sehen bei dir in den nächsten 7 Tagen nichts als belegt.</p>';
        return '<ul class="kal-vor">' + v.rows.map(function (b) {
          var a = new Date(b.start_at), e = new Date(b.end_at);
          return '<li><span class="kal-vor-t">' + esc(relDay(a)) + ', ' + hm(a) + '–' + (sameDay(a, e) ? hm(e) : relDay(e) + ' ' + hm(e)) + '</span><span class="kal-vor-b">belegt</span></li>';
        }).join('') + '</ul><p class="kal-muted small">Nur so, ohne Titel, Ort oder Quelle. Private Einträge (🔒) erscheinen hier nur, wenn du sie für die Gruppe einschaltest.</p>';
      }
      function fail(err) { toast(errText(err)); return paint(); }
      d.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        var q = b.getAttribute('data-q'), li = b.closest('.kal-src'), id = li ? li.getAttribute('data-id') : null;
        var src = id ? (d._qs || []).filter(function (x) { return x.id === id; })[0] : null;
        if (q === 'start') return einwilligen('import').then(function (ok) { if (ok) { toast('Eingerichtet ✓'); paint(); } });
        if (b.hasAttribute('data-erteilen')) return einwilligen(b.getAttribute('data-erteilen')).then(function (ok) { if (ok) paint(); });
        if (b.hasAttribute('data-widerruf')) { if (!armed(b, 'Wirklich widerrufen?')) return;
          return busy(b, rpc('kalender_einwilligung', { p_art: b.getAttribute('data-widerruf'), p_erteilen: false })).then(function () { toast('Widerrufen'); changed(); reload(); paint(); }, fail); }
        if (q === 'pause' && src) return busy(b, Api.update('calendar_sources', 'id=eq.' + id + '&select=id', { status: src.status === 'pausiert' ? 'aktiv' : 'pausiert' })).then(function () { reload(); paint(); }, fail);
        if (q === 'details' && src) { if (!armed(b, 'Titel wirklich löschen?')) return;
          return busy(b, rpc('kalender_details_loeschen', { p_source: id })).then(function (n) { toast(plural(n || 0, 'Titel', 'Titel') + ' gelöscht'); reload(); paint(); }, fail); }
        if (q === 'loesen' && src) { if (!armed(b, 'Alles zu dieser Quelle löschen?')) return;
          return busy(b, rpc('kalender_quelle_loesen', { p_source: id })).then(function () { toast('Verknüpfung gelöst, Daten gelöscht'); changed(); reload(); paint(); }, fail); }
        if (q === 'vorschau') {
          var sel = $('[data-q="vgruppe"]', d), von = new Date(), bis = addDays(von, 7);
          return busy(b, rpc('busy_fuer_gruppe', { p_gruppe: sel.value, p_von: von.toISOString(), p_bis: bis.toISOString() })).then(function (rows) {
            vorschau = { g: sel.value, rows: (rows || []).filter(function (r) { return r.user_id === uid(); }) }; paint();
          }, function (err) { toast(errText(err)); });
        }
        if (q === 'export') return busy(b, rpc('kalender_meine_daten')).then(function (data) {
          var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
          a.download = 'skeison-kalender-daten.json'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        }, function (err) { toast(errText(err)); });
      });
      d.addEventListener('change', function (e) {
        var t = e.target, li = t.closest('.kal-src');
        if (t.hasAttribute('data-grp')) return rpc('kalender_gruppe_sichtbar', { p_gruppe: t.getAttribute('data-grp'), p_sichtbar: t.checked }).then(function () { toast(t.checked ? 'In der Gruppe sichtbar' : 'In der Gruppe ausgeblendet'); changed(); paint(); }, fail);
        if (t.hasAttribute('data-grpb')) {
          var gb = t.getAttribute('data-grpb'), an = t.checked;
          return (an && !d._ein.andere_sehen_belegt ? einwilligen('andere_sehen_belegt') : Promise.resolve(true)).then(function (ok) {
            if (!ok) { t.checked = false; return; }
            return rpc('kalender_gruppe_blocker', { p_gruppe: gb, p_an: an }).then(function () { toast(an ? 'Private Einträge zeigen dort „belegt“' : 'Private Einträge dort ausgeblendet'); changed(); paint(); }, fail);
          });
        }
        if (!t.hasAttribute('data-sw') || !li) return;
        var col = t.getAttribute('data-sw'), id = li.getAttribute('data-id'), on = t.checked;
        var art = col === 'mit_details' ? 'details_fuer_mich' : 'andere_sehen_belegt';
        var weiter = on && !d._ein[art] ? einwilligen(art) : Promise.resolve(true);
        weiter.then(function (ok) {
          if (!ok) { t.checked = !on; return; }
          var patch = {}; patch[col] = on;
          return Api.update('calendar_sources', 'id=eq.' + id + '&select=id', patch).then(function () {
            toast(col === 'mit_details' ? (on ? 'Details werden beim nächsten Abgleich verschlüsselt gespeichert' : 'Details aus und gelöscht') : (on ? 'Andere sehen hier „belegt“' : 'Für andere ausgeblendet'));
            changed(); reload(); paint();
          }, fail);
        });
      });
      paint();
    }
    var NOTIFY = [['invites', 'Einladungen in Gruppen'], ['new_events', 'Neue Termine und Abstimmungen'], ['mentions', 'Erwähnungen (@ du)'],
      ['remind_1d', 'Erinnerung 1 Tag vorher'], ['remind_1h', 'Erinnerung 1 Stunde vorher'], ['birthdays', 'Geburtstage (heute/morgen)'], ['gift_hints', 'Geschenk-Hinweise vor Geburtstagen']];
    function notifyForm() {
      var d = popup(head('Einstellungen', 'Benachrichtigungen') + '<p class="kal-muted">Lädt …</p>', { form: true, small: true });
      rpc('grp_my_settings').then(function (s) {
        var n = s.notify || {}, gs = myGroups();
        setBody(d, head('Einstellungen', 'Benachrichtigungen') + '<form class="kal-form" novalidate><p class="kal-help">Bestimmt, was in der Glocke „Neu in deinen Gruppen“ erscheint. Push-Nachrichten aufs Handy kommen später.</p>' +
          NOTIFY.map(function (x) { return '<label class="kal-switch"><input type="checkbox" name="' + x[0] + '"' + (n[x[0]] !== false ? ' checked' : '') + '><span>' + x[1] + '</span></label>'; }).join('') +
          (gs.length ? '<h4>Gruppen stummschalten</h4><p class="kal-muted small">Neue Termine und Erinnerungen dieser Gruppen erscheinen nicht in der Glocke. Einladungen und Erwähnungen schon.</p>' +
            gs.map(function (g) { return '<label class="kal-switch"><input type="checkbox" data-mute="' + esc(g.id) + '"' + (g.muted ? ' checked' : '') + '><span>🔕 ' + esc(g.emoji) + ' ' + esc(g.name) + '</span></label>'; }).join('') : '') +
          '<p class="kal-msg" role="status"></p><div class="kal-actions"><button type="button" class="kal-btn ghost" data-k-close>Abbrechen</button><button type="submit" class="kal-btn">Speichern</button></div></form>');
        var f = $('form', d);
        f.addEventListener('submit', function (e) {
          e.preventDefault();
          var p = {}; NOTIFY.forEach(function (x) { p[x[0]] = f[x[0]].checked; });
          var calls = [rpc('grp_set_notify', { p: p })];
          $$('[data-mute]', f).forEach(function (c) {
            var g = groupById(c.getAttribute('data-mute'));
            if (g && g.muted !== c.checked) calls.push(rpc('grp_set_muted', { p_group: g.id, p_muted: c.checked }));
          });
          busy($('[type=submit]', f), Promise.all(calls)).then(function () { toast('Gespeichert ✓'); d.close(); changed(); reload(); }, function (err) { $('.kal-msg', f).textContent = errText(err); });
        });
      }, function (e) { setBody(d, head('', 'Benachrichtigungen') + '<p class="kal-muted">' + esc(errText(e)) + '</p>'); });
    }
    function birthdayForm() {
      var d = popup(head('Einstellungen', '🎂 Geburtstag') + '<p class="kal-muted">Lädt …</p>', { form: true, small: true });
      rpc('grp_my_settings').then(function (s) {
        setBody(d, head('Einstellungen', '🎂 Geburtstag') + '<form class="kal-form" novalidate>' +
          '<p class="kal-help">Dein Geburtstag ist derselbe wie im Wunschliste-Profil. Ist er eingetragen, steht er automatisch im Kalender deiner Freunde und deiner Gruppen – wie in der Wunschliste. Ein paar Wochen vorher bekommen die anderen einen Geschenk-Hinweis (du nicht). Leer lassen, wenn du das nicht möchtest.</p>' +
          '<label>Geburtstag<input type="date" name="birthday" value="' + esc(s.birthday || '') + '" max="' + ymd(new Date()) + '"></label>' +
          '<label class="kal-switch"><input type="checkbox" name="age"' + (s.show_age ? ' checked' : '') + '><span>Alter mit anzeigen (freiwillig)</span></label>' +
          '<p class="kal-msg" role="status"></p><div class="kal-actions"><button type="button" class="kal-btn ghost" data-k-close>Abbrechen</button><button type="submit" class="kal-btn">Speichern</button></div></form>');
        var f = $('form', d);
        f.addEventListener('submit', function (e) {
          e.preventDefault();
          busy($('[type=submit]', f), rpc('grp_set_birthday', { p_birthday: f.birthday.value || null, p_show_age: f.age.checked })).then(function () {
            toast('Gespeichert ✓'); d.close(); reload();
          }, function (err) { $('.kal-msg', f).textContent = errText(err); });
        });
      }, function (e) { setBody(d, head('', 'Geburtstag') + '<p class="kal-muted">' + esc(errText(e)) + '</p>'); });
    }

    // ------------------------------------------------ Gruppen verwalten
    function openGroups(createNow) {
      var d = popup(head('Gruppen-Kalender', 'Deine Gruppen') + '<p class="kal-muted">Lädt …</p>', { form: true });
      function paint() {
        rpc('grp_my_groups').then(function (gs) {
          st.groups = gs || [];
          var inv = st.groups.filter(function (g) { return g.status === 'invited'; }), mine = st.groups.filter(function (g) { return g.status === 'member'; });
          setBody(d, head('Gruppen-Kalender', 'Deine Gruppen') +
            (inv.length ? '<h4>Einladungen</h4><ul class="kal-glist">' + inv.map(function (g) {
              return '<li><span class="kal-gemoji">' + esc(g.emoji) + '</span><span><b>' + esc(g.name) + '</b><small>' + (g.invited_by ? 'von ' + esc(g.invited_by.name) + ' · ' : '') + plural(g.members, 'Mitglied', 'Mitglieder') + '</small></span>' +
                '<span class="kal-bact"><button type="button" class="kal-btn small ghost" data-inv="no" data-id="' + esc(g.id) + '">Ablehnen</button><button type="button" class="kal-btn small" data-inv="yes" data-id="' + esc(g.id) + '">Annehmen</button></span></li>';
            }).join('') + '</ul>' : '') +
            (mine.length ? '<ul class="kal-glist">' + mine.map(function (g) {
              return '<li><button type="button" class="kal-grow" data-g="' + esc(g.id) + '"><span class="kal-gemoji">' + esc(g.emoji) + '</span><span><b>' + esc(g.name) + '</b><small>' + plural(g.members, 'Mitglied', 'Mitglieder') + (g.role === 'admin' ? ' · Admin' : '') + (g.muted ? ' · 🔕 stumm' : '') + '</small></span><span class="kal-arr">→</span></button></li>';
            }).join('') + '</ul>' : '<p class="kal-muted">Du bist noch in keiner Gruppe.</p>') +
            '<form class="kal-form kal-newgroup" novalidate><h4>Neue Gruppe</h4>' +
            '<div class="kal-emojis" role="radiogroup" aria-label="Symbol">' + EMOJIS.map(function (x, i) { return '<label><input type="radio" name="emoji" value="' + x + '"' + (i === 0 ? ' checked' : '') + '><span>' + x + '</span></label>'; }).join('') + '</div>' +
            '<label>Name<input name="name" maxlength="40" required placeholder="z. B. Zock-Runde, Abi-Leute, Familie"></label>' +
            '<label>Beschreibung <small>(optional)</small><input name="desc" maxlength="200"></label>' +
            '<p class="kal-msg" role="status"></p><div class="kal-actions"><button type="submit" class="kal-btn">Gruppe anlegen</button></div></form>');
          if (createNow) { createNow = false; var nf = $('.kal-newgroup [name=name]', d); if (nf) { nf.scrollIntoView({ block: 'center' }); nf.focus(); } }
        }, function (e) { setBody(d, head('', 'Gruppen') + '<p class="kal-muted">' + esc(errText(e)) + '</p>'); });
      }
      d.addEventListener('click', function (e) {
        var g = e.target.closest('[data-g]'); if (g) { d.close(); return openGroup(g.getAttribute('data-g')); }
        var inv = e.target.closest('[data-inv]');
        if (inv) return answerInvite(inv, inv.getAttribute('data-id'), inv.getAttribute('data-inv') === 'yes', paint);
      });
      d.addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.target, name = f.name.value.trim();
        if (name.length < 2) { $('.kal-msg', f).textContent = 'Der Name braucht mindestens 2 Zeichen.'; return; }
        busy($('[type=submit]', f), rpc('grp_create_group', { p_name: name, p_emoji: f.emoji.value, p_description: f.desc.value.trim() })).then(function (id) {
          toast('Gruppe angelegt 🎉 Jetzt Leute einladen.'); d.close(); st.group = opts.gruppe ? st.group : id; changed(); reload(); openGroup(id);
        }, function (err) { $('.kal-msg', f).textContent = errText(err); });
      });
      paint();
    }

    function openGroup(id) {
      var d = popup(head('Gruppe', 'Lädt …') + '<p class="kal-muted">…</p>', { form: true });
      var link = null;
      function paint() {
        Promise.all([rpc('grp_my_groups'), rpc('grp_members_of', { p_group: id }), rpc('wl_my_people').catch(function () { return []; }),
          rpc('wl_my_favs').catch(function () { return []; })]).then(function (x) {
          st.groups = x[0] || [];
          var g = groupById(id); if (!g) { d.close(); return; }
          var members = x[1] || [], inGroup = {}; members.forEach(function (m) { inGroup[m.id] = m.status; });
          var admin = g.role === 'admin', me = members.filter(function (m) { return m.me; })[0] || {};
          // Favoriten (Stern unter "Personen") zuerst, sonst wie von der Datenbank sortiert
          var favs = x[3] || [], isFav = function (p) { return favs.indexOf(p.id) >= 0; };
          var people = (x[2] || []).filter(function (p) { return p.status === 'accepted' && !inGroup[p.id]; }).sort(function (a, b) { return isFav(b) - isFav(a); });
          var url = link ? ROOT + 'gruppen/?beitreten=' + encodeURIComponent(link.token) : '';
          var abs = url ? new URL(url, location.href).href : '';
          setBody(d, head('Gruppe', esc(g.emoji) + ' ' + esc(g.name)) +
            (admin ? '<details class="kal-det"><summary>Name und Symbol ändern</summary><form class="kal-form" data-f="edit" novalidate>' +
              '<div class="kal-emojis">' + EMOJIS.map(function (x) { return '<label><input type="radio" name="emoji" value="' + x + '"' + (x === g.emoji ? ' checked' : '') + '><span>' + x + '</span></label>'; }).join('') + '</div>' +
              '<label>Name<input name="name" maxlength="40" value="' + esc(g.name) + '"></label><label>Beschreibung<input name="desc" maxlength="200" value="' + esc(g.description) + '"></label>' +
              '<div class="kal-actions"><button type="submit" class="kal-btn small">Speichern</button></div></form></details>' : (g.description ? '<p class="kal-muted">' + esc(g.description) + '</p>' : '')) +
            '<h4>Mitglieder <small>' + members.filter(function (m) { return m.status === 'member'; }).length + '</small></h4><ul class="kal-mlist">' + members.map(function (m) {
              var acts = '';
              if (admin && !m.me && m.status === 'member') acts = '<button type="button" class="kal-btn small ghost" data-role="' + (m.role === 'admin' ? 'member' : 'admin') + '" data-id="' + esc(m.id) + '">' + (m.role === 'admin' ? 'Admin entziehen' : 'Zum Admin') + '</button>' +
                '<button type="button" class="kal-btn small ghost danger" data-rm="' + esc(m.id) + '">Entfernen</button>';
              if (m.status === 'invited') acts = '<button type="button" class="kal-btn small ghost" data-cancel="' + esc(m.id) + '">Zurückziehen</button>';
              return '<li>' + avatar(m, 'sm') + '<span><b>' + esc(m.name) + (m.me ? ' (du)' : '') + '</b><small>' + (m.status === 'invited' ? 'eingeladen' : m.role === 'admin' ? 'Admin' : 'Mitglied') + '</small></span><span class="kal-bact">' + acts + '</span></li>';
            }).join('') + '</ul>' +
            '<h4>Einladen</h4><p class="kal-muted small">Jede Einladung muss die Person annehmen oder ablehnen. Bis dahin ist sie nicht in der Gruppe.</p>' +
            (people.length ? '<ul class="kal-mlist">' + people.map(function (p) {
              return '<li>' + avatar(p, 'sm') + '<span><b>' + (isFav(p) ? '★ ' : '') + esc(p.name) + '</b><small>' + (p.level === 'friend' ? 'Freund' : 'Bekannt') + '</small></span><span class="kal-bact"><button type="button" class="kal-btn small" data-invite="' + esc(p.id) + '">Einladen</button></span></li>';
            }).join('') + '</ul>' : '<p class="kal-muted small">Alle deine Personen sind schon drin oder eingeladen.</p>') +
            '<form class="kal-form kal-handle" data-f="handle" novalidate><label>Jemand anderen per Name#CODE <small>(wie beim Freund-Hinzufügen)</small>' +
            '<span class="kal-inline"><input name="handle" maxlength="60" placeholder="z. B. Lena#K7Q2P" autocomplete="off" spellcheck="false"><button type="submit" class="kal-btn small">Einladen</button></span></label><p class="kal-msg" role="status"></p></form>' +
            '<div class="kal-linkbox"><p><b>Per Link oder QR-Code</b> <small class="kal-muted">für alle mit Skeison-Konto, gilt 14 Tage</small></p>' +
            (link ? '<div class="kal-link"><input readonly value="' + esc(abs) + '" aria-label="Einladungslink"><button type="button" class="kal-btn small" data-copy>Kopieren</button>' +
              (navigator.share ? '<button type="button" class="kal-btn small ghost" data-share>Teilen</button>' : '') + '</div>' +
              (window.qrcode ? '<div class="kal-qr">' + qrSvg(abs) + '</div>' : '') +
              '<p class="kal-muted small">Gültig bis ' + fmtDay(new Date(link.expires_at)) + '.' + (admin ? ' <button type="button" class="kal-linkbtn" data-linkoff>Link abschalten</button>' : '') + '</p>'
              : '<button type="button" class="kal-btn small ghost" data-link>Link und QR-Code erzeugen</button>') + '</div>' +
            '<h4>Für dich</h4><label class="kal-switch"><input type="checkbox" data-mute' + (g.muted ? ' checked' : '') + '><span>🔕 Gruppe stummschalten (keine neuen Termine in der Glocke)</span></label>' +
            '<div class="kal-actions wrap"><button type="button" class="kal-btn ghost danger" data-leave>Gruppe verlassen</button>' + (admin ? '<button type="button" class="kal-btn ghost danger" data-delgroup>Gruppe löschen</button>' : '') +
            '<button type="button" class="kal-btn" data-k-close>Fertig</button></div>');
          d._g = g; d._me = me;
        }, function (e) { setBody(d, head('', 'Gruppe') + '<p class="kal-muted">' + esc(errText(e)) + '</p>'); });
      }
      function after(msg) { return function () { if (msg) toast(msg); changed(); reload(); paint(); }; }
      d.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b || !d._g) return;
        var g = d._g, fail = function (err) { toast(errText(err)); };
        if (b.hasAttribute('data-invite')) return busy(b, rpc('grp_invite', { p_group: g.id, p_user: b.getAttribute('data-invite') })).then(function (r) {
          after(INVITE_MSG[r] || 'Erledigt')(); }, fail);
        if (b.hasAttribute('data-cancel')) return busy(b, rpc('grp_cancel_invite', { p_group: g.id, p_user: b.getAttribute('data-cancel') })).then(after('Einladung zurückgezogen'), fail);
        if (b.hasAttribute('data-role')) return busy(b, rpc('grp_set_role', { p_group: g.id, p_user: b.getAttribute('data-id'), p_role: b.getAttribute('data-role') })).then(after('Gespeichert ✓'), fail);
        if (b.hasAttribute('data-rm')) { if (!armed(b, 'Wirklich entfernen?')) return; return busy(b, rpc('grp_remove_member', { p_group: g.id, p_user: b.getAttribute('data-rm') })).then(after('Entfernt'), fail); }
        if (b.hasAttribute('data-link')) return busy(b, rpc('grp_link_create', { p_group: g.id })).then(function (l) { link = l; paint(); }, fail);
        if (b.hasAttribute('data-linkoff')) { if (!armed(b, 'Wirklich abschalten?')) return; return busy(b, rpc('grp_link_disable', { p_group: g.id })).then(function () { link = null; toast('Link abgeschaltet'); paint(); }, fail); }
        if (b.hasAttribute('data-copy')) { var inp = $('.kal-link input', d); (navigator.clipboard ? navigator.clipboard.writeText(inp.value) : Promise.reject()).then(function () { toast('Link kopiert'); }, function () { inp.select(); document.execCommand('copy'); toast('Link kopiert'); }); return; }
        if (b.hasAttribute('data-share')) { navigator.share({ title: 'Gruppe ' + g.name, text: 'Komm in unsere Gruppe „' + g.name + '“ im Skeison-Kalender', url: $('.kal-link input', d).value }).catch(function () {}); return; }
        if (b.hasAttribute('data-leave')) { if (!armed(b, 'Wirklich verlassen?')) return; return busy(b, rpc('grp_leave', { p_group: g.id })).then(function () { toast('Gruppe verlassen'); d.close(); if (st.group === g.id) st.group = null; changed(); reload(); }, fail); }
        if (b.hasAttribute('data-delgroup')) { if (!armed(b, 'Wirklich für alle löschen?')) return; return busy(b, rpc('grp_delete_group', { p_group: g.id })).then(function () { toast('Gruppe gelöscht'); d.close(); if (st.group === g.id) st.group = null; changed(); reload(); }, fail); }
      });
      d.addEventListener('change', function (e) {
        if (e.target.hasAttribute('data-mute') && d._g) rpc('grp_set_muted', { p_group: d._g.id, p_muted: e.target.checked }).then(function () { toast(e.target.checked ? 'Stumm 🔕' : 'Wieder an 🔔'); reload(); }, function (err) { toast(errText(err)); });
      });
      d.addEventListener('submit', function (e) {
        e.preventDefault(); var f = e.target;
        if (f.getAttribute('data-f') === 'handle') {
          var h = f.handle.value.trim(), m = $('.kal-msg', f);
          if (!/^.+#\s*[A-Za-z0-9]+$/.test(h)) { m.textContent = 'Bitte Name und Code mit # eingeben, z. B. Lena#K7Q2P.'; return; }
          return busy($('[type=submit]', f), rpc('grp_invite_handle', { p_group: id, p_handle: h })).then(function (r) {
            if (r === 'invited') return after('Eingeladen ✓ – die Person muss noch zustimmen')();
            m.textContent = INVITE_MSG[r] || 'Hat nicht geklappt.';
          }, function (err) { m.textContent = errText(err); });
        }
        busy($('[type=submit]', f), rpc('grp_update_group', { p_group: id, p_name: f.name.value.trim(), p_emoji: f.emoji.value, p_description: f.desc.value.trim() })).then(after('Gespeichert ✓'), function (err) { toast(errText(err)); });
      });
      paint();
    }
    var INVITE_MSG = { invited: 'Eingeladen ✓', already_member: 'Schon in der Gruppe', already_invited: 'Schon eingeladen', self: 'Das bist du selbst',
      not_found: 'Niemand mit diesem Namen und Code gefunden.', invalid: 'Bitte Name und Code mit # eingeben, z. B. Lena#K7Q2P.' };
    function qrSvg(url) { var q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); }

    var onResize = null;
    if (!opts.ansicht) {
      var wide = isWide();
      onResize = function () { var w = isWide(); if (w !== wide) { wide = w; if (!st.picked) { st.view = w ? 'monat' : 'liste'; reload(); } } };
      window.addEventListener('resize', onResize);
    }
    reload();

    return {
      reload: reload, openEvent: openEvent, openNew: openNew, openGroups: openGroups, openGroup: openGroup, openBell: openBell, openSettings: openSettings, openQuellen: openQuellen,
      newEvent: function (pre) { eventForm(null, pre || {}); }, findTime: function (pre) { pollForm(pre || {}); }, newBlock: function () { blockForm(null); },
      setGroup: function (id) { st.group = id || null; return reload(); }, setView: function (v) { st.view = v; st.picked = true; return reload(); },
      get unread() { return st.feed ? st.feed.unread : 0; },
      destroy: function () { st.alive = false; el.removeEventListener('click', onClick); if (onResize) window.removeEventListener('resize', onResize); el.innerHTML = ''; el.classList.remove('kal'); el.removeAttribute('data-theme'); }
    };
  }

  // ---------------------------------------------------------------- Offene Zusagen (Popup, z. B. beim Oeffnen der Wunschliste)
  // Termine der Arten Feiern, Draussen, Sonstiges, die andere in meinen Gruppen eingestellt haben und auf die ich noch nicht
  // geantwortet habe (grp_open_rsvps; leer, wenn Einladungen oder neue Events in den Benachrichtigungen aus sind).
  // Nacheinander mit "1 von 3". Antwort ueber grp_rsvp wie im Kalender. "Spaeter" blendet den Termin fuer diese Sitzung aus
  // (sessionStorage), ✕ schliesst nur (beim naechsten Laden kommt die Frage wieder). Gibt ein Promise mit der Zahl der Fragen.
  var LATER_KEY = 'kal-zusage-spaeter';
  function laterIds() { try { return JSON.parse(sessionStorage.getItem(LATER_KEY) || '[]'); } catch (e) { return []; } }
  function addLater(id) { try { var l = laterIds(); if (l.indexOf(id) < 0) l.push(id); sessionStorage.setItem(LATER_KEY, JSON.stringify(l.slice(-200))); } catch (e) {} }
  var askOpen = false;
  function offeneZusagen(o) {
    o = o || {};
    if (!window.Api || !Api.user || askOpen) return Promise.resolve(0);
    askOpen = true;
    return Promise.all([rpc('grp_open_rsvps'), Promise.resolve(loadTheme()).catch(function () {})]).then(function (x) {
      var later = laterIds(), list = (x[0] || []).filter(function (ev) { return ev && later.indexOf(ev.id) < 0 && ev.my == null; });
      if (!list.length) { askOpen = false; return 0; }
      var i = 0, d = popup('', { small: true, onClose: function () { askOpen = false; if (o.onClose) o.onClose(); } });
      d.classList.add('kal-ask');
      function paint() {
        var ev = list[i], t = typeOf(ev), nx = nextEv(ev);
        var note = ev.note && ev.note.length > 140 ? ev.note.slice(0, 137).replace(/\s+\S*$/, '') + ' …' : ev.note;
        setBody(d, head('Zusage gefragt' + (list.length > 1 ? ' · ' + (i + 1) + ' von ' + list.length : ''), t.ico + ' ' + esc(ev.title) + repBadge(ev)) +
          '<div class="kal-ask-body" style="--t:' + t.c + '">' +
          '<p class="kal-ask-tags"><span class="kal-ask-tag">' + t.ico + ' ' + t.name + '</span>' + (ev.group ? '<span class="kal-ask-tag">' + esc(ev.group.emoji) + ' ' + esc(ev.group.name) + '</span>' : '') + '</p>' +
          '<ul class="kal-ask-list">' +
          '<li>' + avatar(ev.creator, 'xs') + '<span><b>' + esc(ev.creator ? ev.creator.name : 'Jemand') + '</b> fragt, ob du dabei bist</span></li>' +
          '<li><span class="kal-ask-ico">🕒</span><span>' + esc(when(nx)) + (isRep(ev) ? ' <small class="kal-muted">· 🔁 ' + REPEAT_TXT[ev.repeat] + ', Zusage für alle Termine</small>' : '') + '</span></li>' +
          (ev.place ? '<li><span class="kal-ask-ico">📍</span><span>' + esc(ev.place) + '</span></li>' : '') +
          (note ? '<li><span class="kal-ask-ico">📝</span><span class="kal-ask-note">' + esc(note) + '</span></li>' : '') +
          '</ul></div>' +
          '<div class="kal-ask-ans" role="group" aria-label="Deine Antwort">' +
          '<button type="button" class="kal-ans yes" data-a="yes">✅ Dabei</button><button type="button" class="kal-ans maybe" data-a="maybe">🤔 Vielleicht</button>' +
          '<button type="button" class="kal-ans no" data-a="no">❌ Nein</button></div>' +
          '<div class="kal-actions kal-ask-foot"><button type="button" class="kal-btn ghost" data-later>Später</button></div>');
      }
      function next() { i++; if (i >= list.length) d.close(); else paint(); }
      d.addEventListener('click', function (e) {
        var a = e.target.closest('[data-a]'), l = e.target.closest('[data-later]'), ev = list[i];
        if (l) { addLater(ev.id); return next(); }
        if (!a) return;
        $$('[data-a],[data-later]', d).forEach(function (b) { b.disabled = true; });
        var ans = a.getAttribute('data-a');
        busy(a, rpc('grp_rsvp', { p_event: ev.id, p_answer: ans })).then(function () {
          toast(ans === 'yes' ? 'Zugesagt ✓' : ans === 'maybe' ? 'Vielleicht – gemerkt' : 'Abgesagt');
          if (o.onAnswer) try { o.onAnswer(ev, ans); } catch (x) {}
          next();
        }, function (err) { $$('[data-a],[data-later]', d).forEach(function (b) { b.disabled = false; }); toast(errText(err)); });
      });
      paint();
      return list.length;
    }, function () { askOpen = false; return 0; });
  }

  window.Kalender = { mount: mount, join: join, TYPES: TYPES, ics: ics, setTheme: setTheme, ohneDesign: function (b) { plain = !!b; $$('.kal, .kal-dlg').forEach(paintTheme); }, offeneZusagen: offeneZusagen, termine: occurrences, get theme() { return theme; }, closeAll: function () { openDlgs.slice().forEach(function (d) { d.close(); }); } };
})();
