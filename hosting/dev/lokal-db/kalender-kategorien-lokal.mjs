// Gruppen-Kalender: wiederholte Termine und Zusage-Popup der Wunschliste gegen die LOKALE Supabase pruefen (NUR lokal):
//   node kalender-kategorien-lokal.mjs <publishable-key> [bilder-ordner]      (PORT=5617 Standard, PW_DIR wie gruppen-kalender-lokal.mjs)
// Voraussetzungen: lokale Supabase mit supabase/gruppen_kalender.sql, kalender_fundament.sql und gruppen_kalender_kategorien.sql,
// Microsoft Edge. Legt Wegwerf-Konten t-<lauf>-eric/anna@skeison.test an (Eric und Anna in einer Gruppe) und loescht sie am Ende
// samt Gruppe und Events (BEHALTEN=1 laesst sie stehen). Feste Testkonten und Demo-Daten bleiben unberuehrt.
// Ablauf: Eric legt per Formular einen Geburtstag (ganztaegig + jaehrlich vorausgewaehlt) und eine woechentliche Runde an,
// Monats- und Listenansicht zeigen jeden Termin mit 🔁, auch Monate spaeter bzw. im naechsten Jahr; Rechnung der Seite
// (Monatsende, 29.02., Zeitumstellung) gegen private.grp_occ. Danach Anna in der Wunschliste: Popup "Zusage gefragt"
// (1 von 3, Dabei/Spaeter/Nein), Spaeter haelt bis zum naechsten Laden, Handy-Blatt im Wunschlisten-Design, kein Popup
// bei ausgeschalteter Benachrichtigung und keins fuer den Ersteller.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
let chromium;
for (const p of [path.join(HIER, '../../test/package.json'), process.env.PW_DIR && path.join(process.env.PW_DIR, 'package.json')].filter(Boolean)) {
  try { ({ chromium } = createRequire(p)('playwright-core')); break; } catch (e) { /* naechster Ort */ }
}
if (!chromium) throw new Error('playwright-core fehlt: in hosting/test "npm ci --ignore-scripts" oder PW_DIR setzen');
const KEY = process.argv[2], BILDER = process.argv[3];
if (!KEY) { console.error('Aufruf: node kalender-kategorien-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = 'lokal-test-1';
const PORT = +(process.env.PORT || 5617), SEITE = 'http://127.0.0.1:' + PORT;

const SITE = path.join(HIER, '../../../site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  let f = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  const ext = path.extname(f);
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  if (ext === '.js' || ext === '.html') return res.end(fs.readFileSync(f, 'utf8').split(ECHT).join(LOKAL).replace(/KEY = 'sb_publishable_[^']+'/, `KEY = '${KEY}'`));
  fs.createReadStream(f).pipe(res);
}).listen(PORT, '127.0.0.1');
srv.on('error', x => { console.error('Port ' + PORT + ' belegt (' + x.code + '), anderen mit PORT=... waehlen'); process.exit(2); });

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const LAUF = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const MAIL = wer => 't-' + LAUF + '-' + wer + '@skeison.test';
const KONTEN = { eric: ['Eric', '😎'], anna: ['Anna', '🦊'] };
function wegraeumen(wo) {
  const u = `(select id from auth.users where ${wo})`;
  sql(`delete from grp_groups where created_by in ${u};
    delete from grp_event_mentions where mentioned_by in ${u};
    delete from grp_events where created_by in ${u};
    delete from grp_invite_links where created_by in ${u};
    delete from grp_members where invited_by in ${u};
    delete from wl_feedback where user_id in ${u};
    delete from auth.users where ${wo};`);
}
wegraeumen(`email like 't-%@skeison.test' and created_at < now() - interval '2 hours'`);
const U = {};
let gid;
try {
  for (const [wer, [name, av]] of Object.entries(KONTEN)) {
    U[wer] = sql(`with u as (insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
      values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', '${MAIL(wer)}',
        extensions.crypt('${PW}', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
        jsonb_build_object('name', '${name}'), now(), now(), '', '', '', '') returning id)
      select id from u`).split('\n')[0];
    sql(`insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
        values (gen_random_uuid(), '${U[wer]}', '${U[wer]}', jsonb_build_object('sub', '${U[wer]}', 'email', '${MAIL(wer)}', 'email_verified', true), 'email', now(), now(), now());
      update wl_profiles set avatar = chr(${av.codePointAt(0)})  where id = '${U[wer]}';
      insert into gp_profiles (id) values ('${U[wer]}') on conflict do nothing;`);
  }
  sql(`insert into wl_friendships (requester, addressee, status, level) values ('${U.eric}', '${U.anna}', 'accepted', 'known');`);
  gid = sql(`with g as (insert into grp_groups (name, emoji, description, created_by) values ('Kategorien-Test', '🎉', '', '${U.eric}') returning id)
    select id from g`).split('\n')[0];
  sql(`insert into grp_members (group_id, user_id, role, status, invited_by, joined_at) values
    ('${gid}', '${U.eric}', 'admin', 'member', '${U.eric}', now()), ('${gid}', '${U.anna}', 'member', 'member', '${U.eric}', now());`);
} catch (x) { wegraeumen(`email like 't-${LAUF}-%@skeison.test'`); throw x; }

// Daten in Berliner Zeit
const tag = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() + n * 864e5));
const berlin = (d, hm) => sql(`select to_char(('${d} ${hm}'::timestamp at time zone 'Europe/Berlin') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`);
const event = (typ, titel, d, hm, extra = '') => sql(`with e as (insert into grp_events (group_id, type, title, starts_at, place, note, created_by)
  values ('${gid}', '${typ}', '${titel}', '${berlin(d, hm)}', ${extra || "'', ''"}, '${U.eric}') returning id)
  insert into grp_event_rsvp (event_id, user_id, answer) select id, '${U.eric}', 'yes' from e returning event_id`).split('\n')[0];

const browser = await chromium.launch({ channel: 'msedge', headless: true }).catch(x => { wegraeumen(`email like 't-${LAUF}-%@skeison.test'`); throw x; });
const pfehler = [];
const PC = { viewport: { width: 1280, height: 900 } };
const HANDY = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
async function neu(opts) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: 2, ...opts });
  await ctx.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL)), r => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && process.env.KONSOLE) console.log('Konsole: ' + m.text()); });
  p.on('dialog', d => d.dismiss());
  return p;
}
const bild = async (p, n, full) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!full }); };
const dlg = p => p.locator('dialog.kal-dlg[open]').last();
async function anmelden(p, wer) {
  await p.waitForSelector('#login:not([hidden]), #out:not([hidden])');
  await p.fill('#login [name=email]', MAIL(wer)); await p.fill('#login [name=password]', PW);
  await p.click('#login [type=submit]');
  // wie in der Wunschliste: haengt die lokale Supabase, einmal neu laden (bekannt flaky, siehe popup-alle)
  if (!(await p.waitForSelector('.kal-top', { timeout: 12000 }).catch(() => null))) {
    console.log('Hinweis: Kalender startet nicht, lade neu');
    await p.reload(); await p.waitForSelector('.kal-top', { timeout: 15000 });
  }
}
async function schliessen(p) { while (await p.locator('dialog.kal-dlg[open]').count()) { await p.keyboard.press('Escape'); await warte(150); } }
const wlLogin = async (p, wer) => {
  await p.goto(SEITE + '/wunschliste/');
  const t = await (await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: MAIL(wer), password: PW }) })).json();
  await p.evaluate(([v, uid]) => { localStorage.setItem('wl-session', v); localStorage.setItem('wl-tutorial-seen:' + uid, '1'); },
    [JSON.stringify({ access: t.access_token, refresh: t.refresh_token, exp: Date.now() + t.expires_in * 1000, user: { id: t.user.id, email: t.user.email } }), t.user.id]);
  const offen = new Map(); p.on('request', r => offen.set(r, Date.now())); p.on('requestfinished', r => offen.delete(r)); p.on('requestfailed', r => offen.delete(r));
  await p.goto(SEITE + '/wunschliste/');
  // Die lokale Supabase haengt unter Last gelegentlich an einer Anfrage: dann einmal neu laden (und melden, welche)
  if (!(await p.waitForSelector('.page-head', { timeout: 12000 }).catch(() => null))) {
    console.log('Hinweis: Wunschliste startet nicht, offen: ' + [...offen.keys()].map(r => r.url().replace(LOKAL, '').slice(0, 90)).join(' | '));
    await p.reload(); await p.waitForSelector('.page-head', { timeout: 15000 });
  }
};
const frage = p => p.locator('dialog.kal-dlg.kal-ask[open]');
async function neuesEvent(p) {
  await p.click('.kal-top [data-k="new"]');
  await dlg(p).locator('[data-n="event"]').click();
  await p.waitForSelector('dialog.kal-dlg[open] form.kal-form [name=title]');
}
const art = (p, typ) => dlg(p).locator(`.kal-types label:has(input[value="${typ}"])`).click();

try {
  // ------------------------------------------------ 1) Eric: Geburtstag per Formular (ganztaegig + jaehrlich vorausgewaehlt)
  const e = await neu(PC);
  await e.goto(SEITE + '/gruppen/');
  await anmelden(e, 'eric');
  await neuesEvent(e);
  pruefe(await dlg(e).locator('[name=repeat]').inputValue() === 'none', 'Formular: Wiederholen steht zuerst auf "Nie"');
  await art(e, 'geburtstag');
  pruefe(await dlg(e).locator('[name=all_day]').isChecked(), 'Geburtstag: Ganztägig vorausgewählt');
  pruefe(await dlg(e).locator('[name=repeat]').inputValue() === 'yearly', 'Geburtstag: Jährlich vorausgewählt');
  pruefe((await dlg(e).locator('[name=repeat] option').allTextContents()).join(',') === 'Nie,Wöchentlich,Monatlich,Jährlich', 'Auswahl Nie, Wöchentlich, Monatlich, Jährlich');
  // bleibt aenderbar
  await dlg(e).locator('[name=repeat]').selectOption('monthly');
  await dlg(e).locator('[name=all_day]').uncheck();
  pruefe(await dlg(e).locator('[name=repeat]').inputValue() === 'monthly' && !(await dlg(e).locator('[name=all_day]').isChecked()), 'Vorauswahl bleibt änderbar');
  await dlg(e).locator('[name=repeat]').selectOption('yearly');
  await dlg(e).locator('[name=all_day]').check();
  await dlg(e).locator('[name=title]').fill('Omas Geburtstag');
  await dlg(e).locator('[name=date]').fill(tag(3));
  await dlg(e).locator('[name=repeat]').scrollIntoViewIfNeeded();
  await bild(e, '01-formular-geburtstag');
  await dlg(e).locator('[type=submit]').click();
  await warte(900);
  pruefe(sql(`select repeat || '|' || all_day || '|' || type from grp_events where group_id='${gid}' and title='Omas Geburtstag'`) === 'yearly|true|geburtstag',
    'Geburtstag gespeichert: jährlich, ganztägig (Datenbank)');

  // ------------------------------------------------ 2) woechentliche Runde
  await neuesEvent(e);
  await art(e, 'draussen');
  pruefe(!(await dlg(e).locator('[name=all_day]').isChecked()) && await dlg(e).locator('[name=repeat]').inputValue() === 'none', 'Draußen: keine Vorauswahl');
  await dlg(e).locator('[name=title]').fill('Laufen');
  await dlg(e).locator('[name=date]').fill(tag(1));
  await dlg(e).locator('[name=from]').fill('18:00');
  await dlg(e).locator('[name=to]').fill('19:00');
  await dlg(e).locator('[name=repeat]').selectOption('weekly');
  await dlg(e).locator('[type=submit]').click();
  await warte(900);
  pruefe(sql(`select repeat from grp_events where group_id='${gid}' and title='Laufen'`) === 'weekly', 'Laufen gespeichert: wöchentlich (Datenbank)');
  // zu lang fuer woechentlich: Seite sagt es vorher
  await neuesEvent(e);
  await dlg(e).locator('[name=title]').fill('Zu lang');
  await dlg(e).locator('[name=date]').fill(tag(1));
  await dlg(e).locator('[name=date2]').fill(tag(10));
  await dlg(e).locator('[name=repeat]').selectOption('weekly');
  await dlg(e).locator('[type=submit]').click();
  await warte(300);
  pruefe(/nicht länger dauern/.test(await dlg(e).locator('.kal-msg').innerText()), 'mehrtägig länger als eine Woche + wöchentlich: Hinweis statt Speichern');
  await schliessen(e);

  // ------------------------------------------------ 3) Monatsansicht: jeder Termin mit 🔁, auch spaeter
  if (await e.locator('[data-k="view"][data-v="monat"][aria-pressed="false"]').count()) await e.click('[data-k="view"][data-v="monat"]');
  await e.waitForSelector('.kal-month');
  await warte(400);
  const laufen = () => e.locator('.kal-cell:not(.other) .kal-chip', { hasText: 'Laufen' });
  const n0 = await laufen().count();
  pruefe(n0 >= 3, 'Monat: Laufen erscheint mehrfach (' + n0 + ')');
  pruefe(await e.locator('.kal-cell:not(.other) .kal-chip:has-text("Laufen") .kal-rep').count() === n0, 'Monat: jeder Laufen-Termin trägt 🔁');
  await bild(e, '02-kalender-monat-wiederholung');
  await e.click('[data-k="next"]'); await e.waitForSelector('.kal-month'); await warte(500);
  pruefe(await laufen().count() >= 4, 'nächster Monat: Laufen weiter jede Woche (' + await laufen().count() + ')');
  for (let i = 0; i < 2; i++) { await e.click('[data-k="next"]'); await warte(400); }
  pruefe(await laufen().count() >= 4, 'drei Monate später: Laufen weiter jede Woche');
  // Geburtstag im naechsten Jahr
  const g3 = tag(3).split('-'), jetzt = tag(0).split('-');
  const bisGeb = (+g3[0] + 1 - +jetzt[0]) * 12 + (+g3[1] - +jetzt[1]);
  for (let i = 3; i < bisGeb; i++) { await e.click('[data-k="next"]'); await warte(350); }
  await warte(400);
  pruefe(await e.locator('.kal-cell:not(.other) .kal-chip', { hasText: 'Omas Geburtstag' }).count() === 1, 'Geburtstag steht im nächsten Jahr wieder im Kalender');
  pruefe(await e.locator('.kal-cell:not(.other) .kal-chip:has-text("Omas Geburtstag") .kal-rep').count() === 1, 'auch mit 🔁');
  await bild(e, '03-kalender-geburtstag-naechstes-jahr');
  await e.click('[data-k="today"]'); await warte(400);

  // ------------------------------------------------ 4) Liste und Event-Popup
  await e.click('[data-k="view"][data-v="liste"]');
  await e.waitForSelector('.kal-list');
  const zeilen = e.locator('.kal-item', { hasText: 'Laufen' });
  pruefe(await zeilen.count() >= 15, 'Liste (120 Tage): Laufen ' + await zeilen.count() + '-mal');
  pruefe(/18:00/.test(await zeilen.first().innerText()) && await zeilen.first().locator('.kal-rep').count() === 1, 'Liste: 18:00 und 🔁');
  await zeilen.nth(3).click();
  await e.waitForSelector('dialog.kal-dlg[open] .kal-repline');
  const det = await dlg(e).innerText();
  pruefe(/Wöchentlich/.test(det) && /Zusage gilt für alle Termine/.test(det), 'Event-Popup: 🔁 Wöchentlich, Zusage für alle Termine');
  pruefe(/18:00–19:00/.test(det), 'Event-Popup: nächster Termin 18:00–19:00');
  await bild(e, '04-event-serie');
  await schliessen(e);

  // ------------------------------------------------ 5) Rechnung der Seite gleich wie in der Datenbank
  const faelle = [
    ['2026-01-31T18:00:00Z', '2026-01-31T20:00:00Z', false, 'monthly', '2026-01-01T00:00:00+01:00', '2026-05-01T00:00:00+02:00'],
    ['2024-02-28T23:00:00Z', null, true, 'yearly', '2026-01-01T00:00:00+01:00', '2029-01-01T00:00:00+01:00'],
    ['2026-03-20T18:00:00Z', null, false, 'weekly', '2026-03-25T00:00:00+01:00', '2026-04-10T00:00:00+02:00'],
    ['1990-07-13T22:00:00Z', null, true, 'yearly', '2026-07-01T00:00:00+02:00', '2026-08-01T00:00:00+02:00'],
    ['2026-01-05T19:00:00Z', '2026-01-05T22:00:00Z', false, 'weekly', '2026-02-02T22:00:00+01:00', '2026-02-03T00:00:00+01:00']
  ];
  for (const [s, en, ad, rep, von, bis] of faelle) {
    const web = await e.evaluate(([s, en, ad, rep, von, bis]) => Kalender.termine({ starts_at: s, ends_at: en, all_day: ad, repeat: rep, status: 'fest' }, new Date(von), new Date(bis))
      .map(o => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' }).format(o.at)).join(' '), [s, en, ad, rep, von, bis]);
    const db = sql(`select coalesce(string_agg(to_char(o.occ_start at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI'), ' ' order by o.occ_start), '')
      from private.grp_occ('${s}', ${en ? `'${en}'` : 'null'}, ${ad}, '${rep}', '${von}', '${bis}') o`);
    pruefe(web === db && web, `Seite = Datenbank (${rep} ab ${s.slice(0, 10)}): ${web}`);
  }

  // ------------------------------------------------ 6) Handy: Liste mit 🔁
  const eh = await neu(HANDY);
  await eh.goto(SEITE + '/gruppen/');
  await anmelden(eh, 'eric');
  await eh.waitForSelector('.kal-list');
  await warte(400);
  await bild(eh, '05-handy-liste-wiederholung');
  pruefe(await eh.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Handy: nichts ragt seitlich heraus');

  // ------------------------------------------------ 7) Wunschliste: Popup fuer Anna
  const silvester = event('feiern', 'Silvester-Party', tag(3), '20:00', `'bei Eric', 'Bring Snacks und gute Laune mit. Wir grillen erst, dann geht es zum Feuerwerk an den See, wer mag, bleibt über Nacht. Schlafsack nicht vergessen, Isomatten sind da.'`);
  const grillen = event('draussen', 'Grillen im Park', tag(5), '17:00', `'Stadtpark', ''`);
  event('zocken', 'Zockabend', tag(2), '19:00');
  event('sonstiges', 'Schon vorbei', tag(-2), '19:00');
  const laufenId = sql(`select id from grp_events where group_id='${gid}' and title='Laufen'`);
  const a = await neu(PC);
  await wlLogin(a, 'anna');
  await frage(a).waitFor({ timeout: 8000 });
  let txt = await frage(a).innerText();
  pruefe(/1 von 3/i.test(txt) && /Laufen/.test(txt) && /🔁/.test(txt), 'Anna: Popup "Zusage gefragt · 1 von 3", zuerst Laufen (Serie, 🔁)');
  pruefe(!/Zockabend|Omas Geburtstag|Schon vorbei/.test(txt), 'Zocken, Geburtstag und Vergangenes fragen nicht');
  const farben = await frage(a).evaluate(d => { const s = getComputedStyle(d); return [s.backgroundColor, s.borderTopColor, s.fontFamily]; });
  const annaTheme = sql(`select theme from wl_profiles where id = '${U.anna}'`);
  pruefe(await frage(a).getAttribute('data-theme') === annaTheme && farben[1] !== farben[0], 'Popup im Wunschlisten-Design von Anna (' + annaTheme + ', Linie ' + farben[1] + ')');
  pruefe(/system-ui/.test(farben[2]), 'Schrift der Hauptseite (Systemschrift)');
  const box = await frage(a).boundingBox();
  pruefe(box.width < 600 && box.height < 860, 'Desktop: Dialog, kein Vollbild (' + Math.round(box.width) + '×' + Math.round(box.height) + ')');
  await bild(a, '06-popup-desktop');
  await frage(a).locator('[data-a="yes"]').click();
  await warte(800);
  pruefe(sql(`select answer from grp_event_rsvp where event_id='${laufenId}' and user_id='${U.anna}'`) === 'yes', '✅ Dabei: Zusage über grp_rsvp (Datenbank)');
  txt = await frage(a).innerText();
  pruefe(/2 von 3/i.test(txt) && /Silvester-Party/.test(txt) && /Eric/.test(txt) && /bei Eric/.test(txt) && /🎉 Feiern/.test(txt) && /Kategorien-Test/.test(txt),
    '2 von 3: Silvester mit Ersteller, Ort, Kategorie, Gruppe');
  pruefe(/…/.test(txt) && !/Isomatten/.test(txt), 'Notiz gekürzt');
  await bild(a, '07-popup-desktop-2von3');
  await frage(a).locator('[data-later]').click();
  await warte(300);
  pruefe(/3 von 3/i.test(await frage(a).innerText()) && /Grillen im Park/.test(await frage(a).innerText()), 'Später: weiter zu 3 von 3 (Grillen)');
  await frage(a).locator('[data-a="no"]').click();
  await warte(800);
  pruefe(sql(`select answer from grp_event_rsvp where event_id='${grillen}' and user_id='${U.anna}'`) === 'no', '❌ Nein gespeichert (Datenbank)');
  pruefe(await frage(a).count() === 0, 'nach dem letzten Termin geschlossen');
  pruefe(sql(`select count(*) from grp_event_rsvp where event_id='${silvester}' and user_id='${U.anna}'`) === '0', 'Später speichert keine Antwort');
  await a.reload(); await a.waitForSelector('.page-head'); await warte(2500);
  pruefe(await frage(a).count() === 0, 'Später: bis zum nächsten Laden ausgeblendet (sessionStorage)');

  // ------------------------------------------------ 8) Handy, Wunschlisten-Design, neue Sitzung: Silvester fragt wieder
  sql(`update wl_profiles set theme = 'weihnacht' where id = '${U.anna}'`);
  const ah = await neu(HANDY);
  await wlLogin(ah, 'anna');
  await frage(ah).waitFor({ timeout: 8000 });
  txt = await frage(ah).innerText();
  pruefe(/Silvester-Party/.test(txt) && !/von \d/.test(txt), 'neue Sitzung: nur noch Silvester offen, ohne Zähler');
  pruefe(await frage(ah).getAttribute('data-theme') === 'weihnacht', 'Popup im Wunschlisten-Design (weihnacht)');
  const hb = await frage(ah).boundingBox();
  pruefe(hb.width >= 389 && hb.y > 100, 'Handy: Blatt von unten (' + Math.round(hb.width) + ' breit, oben bei ' + Math.round(hb.y) + ')');
  pruefe(await ah.evaluate(() => { const b = [...document.querySelectorAll('dialog.kal-ask[open] .kal-ans')].map(x => x.getBoundingClientRect()); return b.every(r => r.right <= innerWidth && r.height >= 40); }),
    'Handy: Antwort-Knöpfe passen und sind groß genug');
  await bild(ah, '08-popup-handy');
  await frage(ah).locator('[data-a="maybe"]').click();
  await warte(800);
  pruefe(sql(`select answer from grp_event_rsvp where event_id='${silvester}' and user_id='${U.anna}'`) === 'maybe', '🤔 Vielleicht gespeichert (Datenbank)');
  pruefe(await frage(ah).count() === 0, 'Handy: danach geschlossen');

  // Desktop im Design
  event('sonstiges', 'Flohmarkt', tag(7), '10:00', `'Marktplatz', 'Wer hat Lust?'`);
  const ad = await neu(PC);
  await wlLogin(ad, 'anna');
  await frage(ad).waitFor({ timeout: 8000 });
  pruefe(/Flohmarkt/.test(await frage(ad).innerText()) && /📌 Sonstiges/.test(await frage(ad).innerText()), 'Sonstiges fragt auch (Flohmarkt)');
  await bild(ad, '09-popup-desktop-design');
  await frage(ad).locator('[data-k-close]').click();
  await warte(300);
  await ad.reload(); await ad.waitForSelector('.page-head');
  await frage(ad).waitFor({ timeout: 8000 }).catch(() => {});
  pruefe(await frage(ad).count() === 1, '✕ schließt nur: beim nächsten Laden fragt es wieder');
  await schliessen(ad);

  // ------------------------------------------------ 9) Benachrichtigung aus, Ersteller
  sql(`insert into grp_notify_settings (user_id, invites) values ('${U.anna}', false) on conflict (user_id) do update set invites = false`);
  const an = await neu(PC);
  await wlLogin(an, 'anna');
  await warte(3000);
  pruefe(await frage(an).count() === 0, 'Einladungen-Benachrichtigung aus: kein Popup');
  sql(`update grp_notify_settings set invites = true, new_events = false where user_id = '${U.anna}'`);
  await an.reload(); await an.waitForSelector('.page-head'); await warte(3000);
  pruefe(await frage(an).count() === 0, 'Neue-Events-Benachrichtigung aus: kein Popup');
  const ew = await neu(PC);
  await wlLogin(ew, 'eric');
  await warte(3000);
  pruefe(await frage(ew).count() === 0, 'Eric (Ersteller) bekommt kein Popup');

  pruefe(!pfehler.length, 'keine Skriptfehler ' + pfehler.join('; '));
} catch (err) {
  console.log('FEHLER Ablauf: ' + err.message.split('\n')[0]);
  if (pfehler.length) console.log('Skriptfehler: ' + pfehler.join('; '));
  for (const ctx of browser.contexts()) for (const p of ctx.pages()) {
    if (BILDER) await p.screenshot({ path: path.join(BILDER, 'fehler-' + browser.contexts().indexOf(ctx) + '.png') }).catch(() => {});
  }
  fehler++;
} finally {
  await browser.close(); srv.close();
  if (process.env.BEHALTEN) console.log('BEHALTEN: Konten t-' + LAUF + '-*@skeison.test bleiben stehen');
  else try { wegraeumen(`email like 't-${LAUF}-%@skeison.test'`); } catch (x) { console.log('FEHLER Aufraeumen: ' + x.message.split('\n')[0]); fehler++; }
}
console.log(fehler ? fehler + ' Fehler' : 'Wiederholung und Zusage-Popup gegen lokale Supabase: alles ok');
process.exit(fehler ? 1 : 0);
