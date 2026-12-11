// Gruppen-Kalender wie Nutzer gegen die LOKALE Supabase pruefen (NUR lokal), mit Wegwerf-Konten:
//   PW_DIR=<ordner mit playwright-core> node gruppen-kalender-lokal.mjs <publishable-key> [bilder-ordner]
// Voraussetzungen: lokale Supabase mit supabase/gruppen_kalender.sql, Microsoft Edge.
// Jeder Lauf legt eigene Konten an (t-<lauf>-eric/anna/cara/hugo@skeison.test; Eric ist mit Anna und Cara verbunden,
// Anna und Cara nicht, Hugo mit niemandem) und entfernt sie am Ende samt Gruppen, Events und Listen wieder. Die festen
// Konten aus testdaten.sql (eric@skeison.test usw.), deren Daten und die Demo-Daten fasst der Test nicht an.
// Ablauf: Eric legt eine Gruppe an und laedt Anna (Personen) und Hugo (Name#CODE) ein, Cara kommt per Link, Cara traegt
// Geburtstag und einen privaten Blocker ein, Eric legt ein Event an und erwaehnt beide (frei/belegt), Anna sagt zu und
// startet "Termin finden", Eric stimmt ab und legt fest, Geschenk-Hinweis, Kalender unter "Besorgen" der Wunschliste mit
// Besorgungstermin, Profil-Schalter Sichtbarkeit, Cara verlaesst die Gruppe (Eric sieht ihren Geburtstag als Freund weiter).
// Am Ende werden die Wegwerf-Konten mit allem geloescht (BEHALTEN=1 laesst sie stehen). Reste abgebrochener Laeufe,
// die aelter als 2 Stunden sind, raeumt der naechste Lauf weg.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
let chromium;
for (const p of [path.join(HIER, '../../test/package.json'), process.env.PW_DIR && path.join(process.env.PW_DIR, 'package.json')].filter(Boolean)) {
  try { ({ chromium } = createRequire(p)('playwright-core')); break; } catch (e) { /* naechster Ort */ }
}
if (!chromium && !process.env.NUR_SERVER) throw new Error('playwright-core fehlt: in hosting/test "npm ci --ignore-scripts" oder PW_DIR setzen');
const KEY = process.argv[2], BILDER = process.argv[3];
if (!KEY) { console.error('Aufruf: node gruppen-kalender-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = 'lokal-test-1';
const PORT = +(process.env.PORT || 5591), SEITE = 'http://localhost:' + PORT;
// Fuer Tests von anderen Geraeten (z. B. ueber Tailscale): LOKAL_API ist die Supabase-Adresse, die die ausgelieferte Seite
// benutzt (z. B. http://100.96.103.53:54321), HOST die Adresse, auf der der Server lauscht (Standard nur 127.0.0.1).
const API_SEITE = process.env.LOKAL_API || LOKAL, HOST = process.env.HOST || '127.0.0.1';

// Seite ausliefern, Supabase auf lokal umgebogen (wie testlab/serve.mjs)
const SITE = path.join(HIER, '../../../site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  let f = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  const ext = path.extname(f);
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  if (ext === '.js' || ext === '.html') return res.end(fs.readFileSync(f, 'utf8').split(ECHT).join(API_SEITE).replace(/KEY = 'sb_publishable_[^']+'/, `KEY = '${KEY}'`));
  fs.createReadStream(f).pipe(res);
}).listen(PORT, HOST);
// NUR_SERVER=1: nur ausliefern (z. B. fuer die Debug-App im Emulator mit adb reverse 5591 und 54321), keine Tests
if (process.env.NUR_SERVER) { console.log('Seite laeuft auf ' + SITE.replace(/\\/g, '/') + ' -> http://' + HOST + ':' + PORT + ', Supabase ' + API_SEITE + ' (Strg+C beendet)'); await new Promise(() => {}); }

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
// Wegwerf-Konten dieses Laufs: eindeutiger Praefix, nur Kleinbuchstaben und Ziffern
const LAUF = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const MAIL = wer => 't-' + LAUF + '-' + wer + '@skeison.test';
const KONTEN = { eric: ['Eric', '😎'], anna: ['Anna', '🦊'], cara: ['Cara', '🐱'], hugo: ['Hugo', '🐢'] };
// Alles entfernen, was an den gewaehlten Konten haengt (Fremdschluessel ohne Kaskade zuerst), dann die Konten selbst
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
// Reste abgebrochener Laeufe (aelter als 2 Stunden, damit parallele Laeufe nicht gestoert werden)
wegraeumen(`email like 't-%@skeison.test' and created_at < now() - interval '2 hours'`);
const U = {};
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
      update wl_profiles set avatar = chr(${av.codePointAt(0)}) where id = '${U[wer]}';
      insert into gp_profiles (id) values ('${U[wer]}') on conflict do nothing;`);
  }
  // Verbindungen wie bei den festen Testkonten: Eric-Anna bekannt, Cara-Eric befreundet, Hugo mit niemandem
  sql(`insert into wl_friendships (requester, addressee, status, level) values
    ('${U.eric}', '${U.anna}', 'accepted', 'known'), ('${U.cara}', '${U.eric}', 'accepted', 'friend');`);
} catch (x) { wegraeumen(`email like 't-${LAUF}-%@skeison.test'`); throw x; }
const ID = n => U[n.toLowerCase()];

// Daten in Berliner Zeit
const tag = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() + n * 864e5));
const MORGEN = tag(1);
const geb = (() => { const d = tag(20).split('-'); return (+d[0] - 25) + '-' + d[1] + '-' + d[2]; })();

const browser = await chromium.launch({ channel: 'msedge', headless: true }).catch(x => { wegraeumen(`email like 't-${LAUF}-%@skeison.test'`); throw x; });
const pfehler = [];
const PC = { viewport: { width: 1280, height: 900 } };
const HANDY = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
async function neu(opts) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: 2, ...opts });
  await ctx.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL)), r => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  p.on('dialog', d => d.dismiss());
  return p;
}
const bild = async (p, n, full) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!full }); };
const dlg = p => p.locator('dialog.kal-dlg[open]').last();
async function anmelden(p, wer) {
  await p.waitForSelector('#login:not([hidden]), #out:not([hidden])');
  await p.fill('#login [name=email]', MAIL(wer)); await p.fill('#login [name=password]', PW);
  await p.click('#login [type=submit]');
  await p.waitForSelector('.kal-top', { timeout: 15000 });
}
async function schliessen(p) { while (await p.locator('dialog.kal-dlg[open]').count()) { await p.keyboard.press('Escape'); await warte(150); } }

try {
  // ------------------------------------------------ 1) Eric: anmelden, Gruppe anlegen, Anna einladen, Link erzeugen
  const e = await neu(PC);
  await e.goto(SEITE + '/gruppen/');
  await bild(e, '01-pc-anmelden');
  await anmelden(e, 'eric');
  await warte(600);
  await bild(e, '02-pc-leer');
  pruefe(/Noch in keiner Gruppe/.test(await e.textContent('#kalender')), 'Eric: Hinweis "Noch in keiner Gruppe"');
  await e.click('.kal-chips [data-k="groups"]');
  await dlg(e).locator('.kal-newgroup [name=name]').fill('Zock-Runde');
  await dlg(e).locator('.kal-newgroup [name=desc]').fill('Freitags zocken, ab und zu raus');
  await dlg(e).locator('.kal-newgroup [type=submit]').click();
  await e.waitForSelector('dialog.kal-dlg[open] [data-invite]', { timeout: 10000 });
  const gid = sql(`select id from grp_groups where name='Zock-Runde' and created_by='${ID('Eric')}'`);
  pruefe(!!gid, 'Gruppe "Zock-Runde" angelegt (Datenbank)');
  await dlg(e).locator(`[data-invite="${ID('Anna')}"]`).click();
  await warte(700);
  pruefe(sql(`select status from grp_members where group_id='${gid}' and user_id='${ID('Anna')}'`) === 'invited', 'Anna eingeladen (Datenbank)');
  // jemand ohne Verbindung: per Name#CODE (Hugo muss zustimmen)
  await dlg(e).locator('.kal-handle [name=handle]').fill('Hugo#ZZZZZ');
  await dlg(e).locator('.kal-handle [type=submit]').click();
  await warte(600);
  pruefe(/Niemand mit diesem Namen/.test(await dlg(e).locator('.kal-handle .kal-msg').innerText()), 'Name#CODE falsch: Hinweis "nicht gefunden"');
  await dlg(e).locator('.kal-handle [name=handle]').fill('Hugo#' + sql(`select code from wl_profiles where id='${ID('Hugo')}'`));
  await dlg(e).locator('.kal-handle [type=submit]').click();
  await warte(900);
  pruefe(sql(`select status from grp_members where group_id='${gid}' and user_id='${ID('Hugo')}'`) === 'invited', 'Hugo (nicht verbunden) per Name#CODE eingeladen (Datenbank)');
  await dlg(e).locator('.kal-handle').scrollIntoViewIfNeeded();
  await bild(e, '24-pc-einladen-name-code');
  await dlg(e).locator('[data-link]').click();
  await e.waitForSelector('dialog.kal-dlg[open] .kal-link input');
  const link = await dlg(e).locator('.kal-link input').inputValue();
  pruefe(/\/gruppen\/\?beitreten=/.test(link), 'Einladungslink erzeugt: ' + link);
  pruefe(await dlg(e).locator('.kal-qr svg').count() === 1, 'QR-Code wird angezeigt');
  await bild(e, '03-pc-gruppe-verwalten');
  await schliessen(e);

  // ------------------------------------------------ 2) Anna (Handy): Einladung annehmen
  const a = await neu(HANDY);
  await a.goto(SEITE + '/gruppen/');
  await anmelden(a, 'anna');
  await a.waitForSelector('.kal-banner.invite');
  await bild(a, '04-handy-einladung');
  await a.click('.kal-banner.invite [data-k="inv-yes"]');
  await warte(900);
  pruefe(sql(`select status from grp_members where group_id='${gid}' and user_id='${ID('Anna')}'`) === 'member', 'Anna hat angenommen (Datenbank)');

  // ------------------------------------------------ 3) Cara: per Link beitreten, Geburtstag, privater Blocker
  const c = await neu(PC);
  await c.goto(link.replace(/^https?:\/\/[^/]+/, SEITE));
  await anmelden(c, 'cara');
  await c.waitForSelector('dialog.kal-dlg[open] [data-k="join"]', { timeout: 10000 });
  await bild(c, '05-pc-link-beitreten');
  await dlg(c).locator('[data-k="join"]').click();
  await warte(900);
  pruefe(sql(`select status from grp_members where group_id='${gid}' and user_id='${ID('Cara')}'`) === 'member', 'Cara per Link beigetreten (Datenbank)');
  await c.click('[data-k="settings"]');
  await dlg(c).locator('[data-n="bday"]').click();
  await dlg(c).locator('[name=birthday]').fill(geb);
  await dlg(c).locator('[name=age]').check();
  await bild(c, '06-pc-geburtstag');
  await dlg(c).locator('[type=submit]').click();
  await warte(800);
  pruefe(sql(`select show_age::text from grp_profile where id='${ID('Cara')}'`) === 'true' && sql(`select birthday::text from wl_profile_private where id='${ID('Cara')}'`) === geb, 'Cara: Geburtstag (wie im Profil) mit Alter gespeichert (Datenbank)');
  await c.click('[data-k="new"]');
  await dlg(c).locator('[data-n="block"]').click();
  await dlg(c).locator('[name=title]').fill('Arbeit (geheim)');
  await dlg(c).locator('[name=d1]').fill(MORGEN); await dlg(c).locator('[name=t1]').fill('18:00');
  await dlg(c).locator('[name=d2]').fill(MORGEN); await dlg(c).locator('[name=t2]').fill('22:00');
  await bild(c, '07-pc-privater-eintrag');
  await dlg(c).locator('[type=submit]').click();
  await warte(800);
  pruefe(sql(`select count(*) from grp_private_blocks where owner='${ID('Cara')}'`) === '1', 'Caras privater Eintrag gespeichert (Datenbank)');

  // ------------------------------------------------ 4) Eric: Event mit Erwaehnungen (frei/belegt)
  await e.reload(); await e.waitForSelector('.kal-top');
  await e.click('[data-k="new"]');
  await dlg(e).locator('[data-n="event"]').click();
  await dlg(e).locator('[name=title]').fill('Valorant-Abend');
  await dlg(e).locator('[name=date]').fill(MORGEN);
  await dlg(e).locator('[name=from]').fill('19:00'); await dlg(e).locator('[name=to]').fill('23:00');
  await dlg(e).locator('[name=place]').fill('Discord');
  await dlg(e).locator('[name=link]').fill('https://discord.gg/beispiel');
  await warte(400);   // Abfrage frei/belegt nach der letzten Zeitaenderung abwarten
  await e.waitForSelector(`dialog.kal-dlg[open] .kal-mwrap:not([aria-busy]) [data-m="${ID('Cara')}"] em`, { timeout: 8000 });
  const caraChip = await dlg(e).locator(`[data-m="${ID('Cara')}"]`).innerText();
  const annaChip = await dlg(e).locator(`[data-m="${ID('Anna')}"]`).innerText();
  pruefe(/belegt/.test(caraChip), 'Erwaehnen: Cara laut Kalender belegt (' + caraChip.replace(/\s+/g, ' ') + ')');
  pruefe(/frei/.test(annaChip), 'Erwaehnen: Anna laut Kalender frei');
  await dlg(e).locator(`[data-m="${ID('Cara')}"]`).click();
  await dlg(e).locator(`[data-m="${ID('Anna')}"]`).click();
  await bild(e, '08-pc-event-anlegen');
  await dlg(e).locator('[type=submit]').click();
  await warte(1000);
  const eid = sql(`select id from grp_events where group_id='${gid}' and title='Valorant-Abend'`);
  pruefe(!!eid && sql(`select count(*) from grp_event_mentions where event_id='${eid}'`) === '2', 'Event mit 2 Erwaehnungen gespeichert (Datenbank)');
  await e.click(`.kal-item[data-id="${eid}"], .kal-cell[data-day="${MORGEN}"]`);
  if (await dlg(e).locator(`[data-k="event"][data-id="${eid}"]`).count()) await dlg(e).locator(`[data-k="event"][data-id="${eid}"]`).click();
  await e.waitForSelector('dialog.kal-dlg[open] .kal-rsvp');
  pruefe(/laut Kalender belegt/.test(await dlg(e).innerText()), 'Event-Detail: Cara "laut Kalender belegt"');
  pruefe(!/geheim/.test(await e.content()), 'Eric sieht den Titel von Caras privatem Eintrag nicht');
  await bild(e, '09-pc-event-details');
  await schliessen(e);

  // ------------------------------------------------ 5) Anna (Handy): Glocke, zusagen, Termin finden
  await a.reload(); await a.waitForSelector('.kal-top');
  await bild(a, '10-handy-was-kommt', true);
  await a.click('.grp-bar [data-b="bell"]');
  await a.waitForSelector('dialog.kal-dlg[open] .kal-feed');
  pruefe(/fragt, ob du Zeit hast/.test(await dlg(a).innerText()), 'Anna: Glocke zeigt die Erwaehnung');
  await bild(a, '11-handy-glocke');
  await dlg(a).locator('.kal-feed li', { hasText: 'Valorant-Abend' }).first().locator('button').first().click();
  await a.waitForSelector('dialog.kal-dlg[open] .kal-rsvp');
  await dlg(a).locator('.kal-ans.yes').click();
  await warte(900);
  pruefe(sql(`select answer from grp_event_rsvp where event_id='${eid}' and user_id='${ID('Anna')}'`) === 'yes', 'Anna sagt zu (Datenbank)');
  pruefe(sql(`select answer from grp_event_mentions where event_id='${eid}' and user_id='${ID('Anna')}'`) === 'yes', 'Zusage beantwortet die Erwaehnung');
  await bild(a, '12-handy-event-zugesagt');
  await schliessen(a);
  // "+" in der Leiste unten oeffnet die Auswahl (Event, Termin finden, Privat, Gruppe)
  await a.click('.grp-bar [data-b="new"]');
  await bild(a, '13a-handy-neu-auswahl');
  await dlg(a).locator('[data-n="poll"]').click();
  await dlg(a).locator('[name=title]').fill('Grillen am See');
  await dlg(a).locator('input[name=type][value=draussen]').check({ force: true });
  const rows = dlg(a).locator('.kal-slotrow');
  for (let i = 0; i < 3; i++) { await rows.nth(i).locator('[name=sd]').fill(tag(4 + i)); await rows.nth(i).locator('[name=st]').fill('16:00'); }
  await bild(a, '13-handy-termin-finden');
  await dlg(a).locator('[type=submit]').click();
  await a.waitForSelector('dialog.kal-dlg[open] .kal-poll', { timeout: 10000 });
  const pid = sql(`select id from grp_events where group_id='${gid}' and title='Grillen am See'`);
  pruefe(sql(`select count(*) from grp_slots where event_id='${pid}'`) === '3', 'Abstimmung mit 3 Vorschlaegen (Datenbank)');
  await dlg(a).locator('.kal-slot').nth(1).locator('.kal-vote.yes').click();
  await warte(800);
  await bild(a, '14-handy-abstimmung');
  await schliessen(a);

  // ------------------------------------------------ 6) Eric: abstimmen, festlegen; Geschenk-Hinweis; Monatsansicht
  await e.reload(); await e.waitForSelector('.kal-banner.poll');
  await e.click('.kal-banner.poll');
  await e.waitForSelector('dialog.kal-dlg[open] .kal-poll');
  await dlg(e).locator('.kal-slot').nth(1).locator('.kal-vote.maybe').click();
  await warte(800);
  await bild(e, '15-pc-abstimmung');
  const fix = dlg(e).locator('.kal-slot').nth(1).locator('[data-fix]');
  await fix.click(); await fix.click();
  await warte(1000);
  pruefe(sql(`select status from grp_events where id='${pid}'`) === 'fest', 'Eric legt den Termin fest (Datenbank)');
  pruefe(sql(`select answer from grp_event_rsvp where event_id='${pid}' and user_id='${ID('Anna')}'`) === 'yes', 'Annas Stimme wurde zur Zusage');
  await schliessen(e);
  await e.reload(); await e.waitForSelector('.kal-top');
  pruefe(await e.locator('.kal-banner.gift', { hasText: 'Cara' }).count() === 1, 'Eric: Geschenk-Leiste fuer Cara (Geburtstag in 20 Tagen)');
  pruefe(await e.locator('.kal-item.extra').count() === 0, '/gruppen/: keine Besorgungstermine (nur Wunschliste)');
  await bild(e, '16-pc-monat', true);
  await e.click('[data-k="view"][data-v="liste"]');
  await e.waitForSelector('.kal-list');
  pruefe(/Cara hat Geburtstag/.test(await e.textContent('.kal-body')), 'Liste: Caras Geburtstag steht automatisch drin');
  await bild(e, '17-pc-was-kommt', true);
  await e.click('.kal-chips [data-k="group"][data-id="' + gid + '"]');
  await e.waitForSelector('.kal-ghead');
  await bild(e, '18-pc-gruppenkalender', true);

  // Cara sieht keinen Geschenk-Hinweis fuer sich selbst, aber ihren eigenen Blocker
  await c.reload(); await c.waitForSelector('.kal-top');
  pruefe(await c.locator('.kal-banner.gift', { hasText: 'Cara' }).count() === 0, 'Cara: kein Geschenk-Hinweis fuer sich selbst');
  pruefe(/Arbeit \(geheim\)/.test(await c.textContent('.kal-body')), 'Cara sieht ihren privaten Eintrag');
  await bild(c, '19-pc-cara-mein-kalender', true);

  // ------------------------------------------------ 7) Wunschliste (Handy, Eric): Kalender unter "Besorgen", Besorgungstermin, Benachrichtigungen
  const wlLogin = async (p, wer) => {
    await p.goto(SEITE + '/wunschliste/');
    const t = await (await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: MAIL(wer), password: PW }) })).json();
    // Tutorial (leeres Konto) als gesehen markieren, sonst liegt es ueber der Uebersicht
    await p.evaluate(([v, uid]) => { localStorage.setItem('wl-session', v); localStorage.setItem('wl-tutorial-seen:' + uid, '1'); },
      [JSON.stringify({ access: t.access_token, refresh: t.refresh_token, exp: Date.now() + t.expires_in * 1000, user: { id: t.user.id, email: t.user.email } }), t.user.id]);
    await p.goto(SEITE + '/wunschliste/');
    await p.waitForSelector('.page-head', { timeout: 15000 });
  };
  const w = await neu(HANDY);
  await wlLogin(w, 'eric');
  await w.waitForSelector('#tabbar [data-tab="geschenke"]', { timeout: 15000 });
  pruefe(await w.locator('#tabbar [data-tab="kalender"]').count() === 0 && await w.locator('#tabbar [data-tab]').count() === 4, 'Wunschliste: kein eigener Reiter Kalender (wieder die bisherigen Reiter)');
  await w.click('#tabbar [data-tab="geschenke"]');
  await w.waitForSelector('#kalBox .kal-top', { timeout: 15000 });
  await warte(800);
  const wtxt = await w.textContent('#kalBox');
  pruefe(/Valorant-Abend/.test(wtxt), 'Besorgen: Kalender zeigt das Event der Gruppe');
  // Cara (Wegwerf-Konto) hat keine Listen: genau ein Besorgungstermin, der zum Geburtstag (Link aufs Profil).
  // Erwartetes Datum aus dem Berliner Kalendertag, nicht aus der Uhrzeit.
  const gebText = (() => { const [y, m, d] = tag(20).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' }); })();
  const caraTexte = await w.locator('#kalBox .kal-item.extra', { hasText: 'Geschenk für Cara besorgen' }).allTextContents();
  pruefe(caraTexte.length === 1 && caraTexte[0].includes('Geburtstag am ' + gebText), 'Besorgen: Besorgungstermin fuer Cara (14 Tage vor dem Geburtstag am ' + gebText + ')');
  pruefe(await w.locator('#kalBox .kal-banner.gift').count() === 0, 'Besorgen: keine doppelte Geschenk-Leiste');
  await bild(w, '20-handy-besorgen-kalender', true);
  await w.locator('#kalBox .kal-item.extra').first().scrollIntoViewIfNeeded();
  await bild(w, '25-handy-besorgungstermin');
  await w.evaluate(() => document.querySelector('#kalBox [data-k="settings"]').click());
  await dlg(w).locator('[data-n="notify"]').click();
  await dlg(w).locator('[name=remind_1h]').waitFor();
  await bild(w, '21-handy-benachrichtigungen');
  await dlg(w).locator('[name=gift_hints]').uncheck({ force: true });
  await dlg(w).locator('[type=submit]').click();
  await warte(800);
  pruefe(sql(`select gift_hints::text from grp_notify_settings where user_id='${ID('Eric')}'`) === 'false', 'Eric: Geschenk-Hinweise abgeschaltet (Datenbank)');
  await schliessen(w);
  // Profil: "In Profilen meiner Freunde als Freund sichtbar" (bestehende Einstellung discoverable)
  // seit der Profil-Buendelung (shared/konto-profil.js) im gemeinsamen Profil-Fenster, Unterfenster "Sichtbarkeit"
  await w.goto(SEITE + '/wunschliste/');
  await w.waitForFunction(() => window.SkKonto && window.SkKonto.sub, null, { timeout: 15000 });
  await w.evaluate(() => window.SkKonto.sub('visible'));
  await w.waitForSelector('dialog.skk-dlg [name=disc]', { timeout: 15000 });
  pruefe(/In Profilen meiner Freunde als Freund sichtbar/.test(await w.textContent('dialog.skk-dlg .skk-opt:has([name=disc])')), 'Profil: Schalter "In Profilen meiner Freunde als Freund sichtbar"');
  await w.locator('dialog.skk-dlg .skk-opt:has([name=disc])').screenshot({ path: BILDER ? path.join(BILDER, '26-handy-profil-sichtbarkeit.png') : path.join(os.tmpdir(), 'y.png') });

  // ------------------------------------------------ 7b) Hugo: Einladung als Karte auf der Wunschliste-Uebersicht (Handy + PC)
  const hugoId = ID('Hugo');
  sql(`delete from grp_notify_settings where user_id='${hugoId}'`);
  const hu = await neu(HANDY);
  await wlLogin(hu, 'hugo');
  await hu.waitForSelector('.banner.grp-inv', { timeout: 10000 });
  pruefe(/Eric lädt dich in die Gruppe „Zock-Runde“ ein/.test(await hu.textContent('.banner.grp-inv')), 'Hugo (Handy): Karte "Eric lädt dich in die Gruppe Zock-Runde ein" auf der Uebersicht');
  pruefe(await hu.locator('#tabInv').isVisible() && (await hu.textContent('#tabInv')) === '1', 'Hugo (Handy): Zaehler 1 am Reiter Uebersicht');
  await bild(hu, '28-handy-uebersicht-einladung');
  const hp = await neu(PC);
  await wlLogin(hp, 'hugo');
  await hp.waitForSelector('.banner.grp-inv', { timeout: 10000 });
  pruefe(await hp.locator('#invBadge').isVisible() && (await hp.textContent('#invBadge')) === '1', 'Hugo (PC): Zaehler 1 an "Übersicht" oben');
  await bild(hp, '29-pc-uebersicht-einladung');
  // Einstellung "Einladungen" aus: keine Karte, kein Zaehler; die Einladung selbst bleibt
  sql(`insert into grp_notify_settings (user_id, invites) values ('${hugoId}', false)`);
  await hu.reload(); await hu.waitForSelector('.page-head', { timeout: 15000 }); await warte(800);
  pruefe(await hu.locator('.banner.grp-inv').count() === 0 && await hu.locator('#tabInv').isHidden(), 'Hugo: mit "Einladungen" aus keine Karte und kein Zaehler');
  sql(`update grp_notify_settings set invites = true where user_id='${hugoId}'`);
  await hu.reload(); await hu.waitForSelector('.banner.grp-inv', { timeout: 10000 });
  await hu.click('.banner.grp-inv [data-act="grp-inv-no"]');
  await warte(900);
  pruefe(sql(`select count(*) from grp_members where group_id='${gid}' and user_id='${hugoId}'`) === '0', 'Hugo lehnt auf der Uebersicht ab (Datenbank)');
  pruefe(await hu.locator('.banner.grp-inv').count() === 0 && await hu.locator('#tabInv').isHidden(), 'Hugo: Karte und Zaehler danach weg');
  sql(`delete from grp_notify_settings where user_id='${hugoId}'`);

  // ------------------------------------------------ 8) Cara verlaesst die Gruppe
  await c.click('.kal-chips [data-k="group"][data-id="' + gid + '"]');
  await c.waitForSelector('[data-k="group-manage"]');
  await c.click('[data-k="group-manage"]');
  await c.waitForSelector('dialog.kal-dlg[open] [data-leave]');
  await bild(c, '22-pc-gruppe-mitglied');
  const lv = dlg(c).locator('[data-leave]'); await lv.click(); await lv.click();
  await warte(1000);
  pruefe(sql(`select count(*) from grp_members where group_id='${gid}' and user_id='${ID('Cara')}'`) === '0', 'Cara hat die Gruppe verlassen (Datenbank)');
  pruefe(!/Valorant-Abend/.test(await c.textContent('#kalender')), 'Cara sieht die Events der Gruppe nicht mehr');
  // Geburtstage haengen nicht an Gruppen: Eric (Freund von Cara) sieht ihn weiter, Anna (nur ueber die Gruppe) nicht mehr
  await e.reload(); await e.waitForSelector('.kal-top');
  if (await e.locator('[data-k="view"][data-v="liste"][aria-pressed="false"]').count()) await e.click('[data-k="view"][data-v="liste"]');
  await e.waitForSelector('.kal-list');
  pruefe(/Cara hat Geburtstag/.test(await e.textContent('.kal-body')), 'Eric (Freund) sieht Caras Geburtstag auch ohne gemeinsame Gruppe');
  await bild(e, '27-pc-freund-geburtstag-ohne-gruppe', true);
  await a.reload(); await a.waitForSelector('.kal-top'); await warte(500);
  pruefe(!/Cara hat Geburtstag/.test(await a.textContent('#kalender')), 'Anna (keine Freundin von Cara) sieht ihn nach Caras Austritt nicht mehr');

  // ------------------------------------------------ 9) Hauptseite mit Kachel
  const h = await neu(PC);
  await h.goto(SEITE + '/');
  await h.locator('#gruppen').scrollIntoViewIfNeeded();
  await warte(600);
  pruefe(await h.locator('#gruppen a[href="gruppen/"]').count() === 1, 'Hauptseite: Kachel Gruppen-Kalender');
  await h.locator('#gruppen').screenshot({ path: BILDER ? path.join(BILDER, '23-hauptseite-kachel.png') : path.join(os.tmpdir(), 'x.png') });

  pruefe(!pfehler.length, 'keine Skriptfehler ' + pfehler.join('; '));
} catch (err) {
  console.log('FEHLER Ablauf: ' + err.message.split('\n')[0]);
  if (pfehler.length) console.log('Skriptfehler: ' + pfehler.join('; '));
  for (const ctx of browser.contexts()) for (const p of ctx.pages()) {
    console.log('Seite ' + p.url() + ': ' + (await p.textContent('main').catch(() => '')).replace(/\s+/g, ' ').slice(0, 300));
    if (BILDER) await p.screenshot({ path: path.join(BILDER, 'fehler-' + ctx.pages().indexOf(p) + '-' + browser.contexts().indexOf(ctx) + '.png') }).catch(() => {});
  }
  fehler++;
} finally {
  await browser.close(); srv.close();
  if (process.env.BEHALTEN) console.log('BEHALTEN: Konten t-' + LAUF + '-*@skeison.test bleiben stehen');
  else try { wegraeumen(`email like 't-${LAUF}-%@skeison.test'`); } catch (x) { console.log('FEHLER Aufraeumen: ' + x.message.split('\n')[0]); fehler++; }
}
console.log(fehler ? fehler + ' Fehler' : 'Gruppen-Kalender gegen lokale Supabase: alles ok');
process.exit(fehler ? 1 : 0);
