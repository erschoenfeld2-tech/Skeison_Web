// Watchlist (Reiter auf skeison.de/gruppen/) gegen die LOKALE Supabase pruefen (NUR lokal):
//   PW_DIR=<ordner mit playwright-core> node watchlist-lokal.mjs <publishable-key> [bilder-ordner]      (PORT=5641 Standard)
// Voraussetzungen: lokale Supabase mit supabase/gruppen_kalender.sql und supabase/watchlist.sql, Microsoft Edge.
// Legt Wegwerf-Konten t-<lauf>-eric/anna@skeison.test an (Eric in einer Gruppe) und loescht sie am Ende samt Daten
// (BEHALTEN=1 laesst sie stehen). Feste Testkonten und Demo-Daten bleiben unberuehrt.
// Ablauf: ohne Anmeldung Watchlist leer -> MCU hinzufuegen (Popup), Haekchen in localStorage, Reihenfolge Chronologisch/
// Erscheinung, Zeitstraenge (Knoten, Pfeile), Grau der Hauptseite, Filter, Optionale ausblenden, Legende, Info-Popup (schliesst nur bei Druecken UND Loslassen daneben).
// Anmelden als Eric -> lokale Haekchen landen im Konto; Star Wars abhaken, Dashboard-Zahlen, Filmabend planen oeffnet den
// Termin-Dialog des Kalenders vorbefuellt; Anna sieht nichts von Eric; Zuruecksetzen mit Bestaetigung. PC und Handy (390 px).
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
if (!KEY) { console.error('Aufruf: node watchlist-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = 'lokal-test-1';
const PORT = +(process.env.PORT || 5641), SEITE = 'http://127.0.0.1:' + PORT;

const SITE = path.join(HIER, '../../../site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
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
    delete from grp_events where created_by in ${u};
    delete from grp_members where invited_by in ${u};
    delete from wl_feedback where user_id in ${u};
    delete from auth.users where ${wo};`);
}
wegraeumen(`email like 't-%@skeison.test' and created_at < now() - interval '2 hours'`);
const U = {};
for (const [wer, [name, av]] of Object.entries(KONTEN)) {
  U[wer] = sql(`with u as (insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', '${MAIL(wer)}',
      extensions.crypt('${PW}', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('name', '${name}'), now(), now(), '', '', '', '') returning id)
    select id from u`).split('\n')[0];
  sql(`insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), '${U[wer]}', '${U[wer]}', jsonb_build_object('sub', '${U[wer]}', 'email', '${MAIL(wer)}', 'email_verified', true), 'email', now(), now(), now());
    update wl_profiles set avatar = chr(${av.codePointAt(0)}) where id = '${U[wer]}';`);
}
const gid = sql(`with g as (insert into grp_groups (name, emoji, description, created_by) values ('Filmabend-Runde', '🎬', '', '${U.eric}') returning id) select id from g`).split('\n')[0];
sql(`insert into grp_members (group_id, user_id, role, status, invited_by, joined_at) values ('${gid}', '${U.eric}', 'admin', 'member', '${U.eric}', now());`);
const zeilen = wer => +sql(`select count(*) from watchlist_gesehen where user_id = '${U[wer]}'`);

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const PC = { viewport: { width: 1366, height: 900 } };
const HANDY = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const pfehler = [];
async function seite(opts) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: 2, ...opts });
  await ctx.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL)), r => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  p.on('dialog', d => d.dismiss());
  return p;
}
const bild = async (p, n, full) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!full }); };
const dlg = p => p.locator('dialog.wl-dlg[open]').last();
const zeilenText = p => p.locator('.wl-row .wl-rtitle b').allInnerTexts();
async function anmelden(p, wer) {
  await p.click('#tabKal');
  await p.fill('#login [name=email]', MAIL(wer)); await p.fill('#login [name=password]', PW);
  await p.click('#login [type=submit]');
  await p.waitForSelector('.kal-top', { timeout: 15000 });
}

try {
  // ------------------------------------------------ ohne Anmeldung (PC)
  let p = await seite(PC);
  await p.goto(SEITE + '/gruppen/?ansicht=watchlist');
  await p.waitForSelector('.wl-empty');
  pruefe(await p.locator('#tabWl[aria-selected=true]').count() === 1, 'Reiter Watchlist aktiv per ?ansicht=watchlist');
  pruefe(await p.locator('#out').isHidden(), 'ohne Anmeldung: Watchlist statt Anmeldeformular');
  await p.click('.wl-top [data-w=add]');
  pruefe(await dlg(p).locator('.wl-pickbtn').count() === 15, 'Popup "Reihe hinzufügen" zeigt 15 Reihen');
  // Popup schliesst NICHT, wenn nur Loslassen auf dem Hintergrund war (Text markieren und ausserhalb loslassen)
  const box = await dlg(p).locator('.wl-dlg-in').boundingBox();
  await p.mouse.move(box.x + 30, box.y + 30); await p.mouse.down(); await p.mouse.move(5, 5); await p.mouse.up();
  pruefe(await dlg(p).count() === 1, 'Popup bleibt offen bei Druecken drinnen und Loslassen draussen');
  await p.mouse.click(5, 5);
  pruefe(await dlg(p).count() === 0, 'Popup schliesst bei Druecken UND Loslassen auf dem Hintergrund');
  await p.click('.wl-top [data-w=add]');
  await dlg(p).locator('[data-add=mcu]').click();
  await p.waitForSelector('.wl-detail');
  pruefe(/reihe=mcu/.test(p.url()), 'URL merkt sich die Reihe');
  pruefe(await p.locator('.wl-row').count() === 65, 'MCU-Detail zeigt 65 Titel');
  let t = await zeilenText(p);
  pruefe(/Eyes of Wakanda/.test(t[0]) && /Captain America: The First Avenger/.test(t[1]), 'chronologisch: Eyes of Wakanda, dann The First Avenger');
  await p.check('[data-w=hideopt]');
  t = await zeilenText(p);
  pruefe(/The First Avenger/.test(t[0]) && !t.some(x => /What If/.test(x)), 'Optionale ausblenden: What If…? weg, First Avenger zuerst');
  await p.click('[data-w=modus][data-v=release]');
  t = await zeilenText(p);
  pruefe(/^1Iron Man$/.test(t[0].replace(/\s+/g, '')) || /Iron Man/.test(t[0]), 'Erscheinung: Iron Man zuerst');
  pruefe(await p.locator('.wl-sec h3', { hasText: 'Phase 1' }).count() === 1, 'Erscheinung: Abschnitte nach Phasen');
  await p.click('[data-w=filter][data-v=filme]');
  pruefe(await p.locator('.wl-row').count() === 38, 'Filter Filme: 38 Filme');
  await p.click('[data-w=filter][data-v=serien]');
  pruefe(await p.locator('.wl-row .wl-tag.film').count() === 0, 'Filter Serien: keine Filme');
  await p.click('[data-w=filter][data-v=alle]'); await p.uncheck('[data-w=hideopt]'); await p.click('[data-w=modus][data-v=chrono]');
  await p.click('[data-w=legende]');
  pruefe(await p.locator('.wl-legend li').count() === 15, 'Legende zeigt 15 Unterreihen');
  // Grau der Hauptseite, freistehende Symbole, Verlauf ueber die ganze Zeile
  pruefe(await p.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(15, 15, 14)', 'Seitengrund im Watchlist-Reiter = Grau der Hauptseite (#0f0f0e)');
  pruefe(await p.evaluate(() => getComputedStyle(document.querySelector('.wl-detail')).backgroundColor) === 'rgb(22, 22, 21)', 'Detail-Grund = Kartengrau der Hauptseite (#161615)');
  pruefe(await p.locator('.wl-row svg.wl-sym path, .wl-row svg.wl-sym circle').count() > 65 && (await p.locator('.wl-row .wl-sym').first().evaluate(e => e.textContent.trim())) === '', 'Symbole sind Zeichnungen ohne Kuerzel-Text');
  pruefe(/linear-gradient\(90deg/.test(await p.locator('.wl-row').first().evaluate(e => getComputedStyle(e).backgroundImage)), 'Zeile: waagerechter Farbverlauf');
  // Zeitstraenge
  await p.click('[data-w=modus][data-v=straenge]');
  pruefe(await p.locator('.wl-gsvg .wl-node').count() === 65 && await p.locator('.wl-gr').count() === 65, 'Zeitstraenge: 65 Knoten und 65 Titel');
  pruefe(await p.locator('.wl-ghead').count() === 15, 'Zeitstraenge: 15 Straenge mit Symbol');
  pruefe(await p.locator('.wl-gsvg path[marker-end]').count() >= 30, 'Zeitstraenge: belegte Abhaengigkeiten als Pfeile (' + await p.locator('.wl-gsvg path[marker-end]').count() + ')');
  await p.locator('.wl-node[data-id=avengers-1]').click();
  const avInfo = await dlg(p).innerText();
  pruefe(/baut auf Iron Man 2/.test(avInfo) && /baut auf Der unglaubliche Hulk/.test(avInfo) && /Geht weiter/.test(avInfo), 'Knoten oeffnet Info: Vorher (baut auf …) und Geht weiter');
  await dlg(p).locator('[data-w-close]').click();
  await p.click('[data-w=modus][data-v=chrono]');
  // Haekchen ohne Konto: localStorage
  await p.locator('.wl-row', { hasText: 'Captain Marvel' }).first().locator('.wl-check').click();
  await p.locator('.wl-row', { hasText: 'The First Avenger' }).first().locator('.wl-check').click();
  pruefe(await p.locator('.wl-prog b').innerText() === '2 / 65', 'Fortschritt 2 / 65');
  const lokal = await p.evaluate(() => JSON.parse(localStorage.getItem('skeison-watchlist-v1') || '[]'));
  pruefe(lokal.filter(x => x.reihe === 'mcu').length === 3, 'ohne Konto: Merker + 2 Haekchen im localStorage');
  await p.reload(); await p.waitForSelector('.wl-detail');
  pruefe(await p.locator('.wl-check[aria-pressed=true]').count() === 2, 'nach Neuladen sind die Haekchen noch da');
  // Info-Popup
  await p.locator('.wl-row', { hasText: 'Iron Man 2' }).locator('.wl-rtitle').click();
  pruefe(/Warum hier\?/.test(await dlg(p).innerText()) && await dlg(p).locator('a[href^="https://en.wikipedia.org/"]').count() === 1, 'Info-Popup: Warum hier? und Quelle');
  pruefe(/125 Minuten/.test(await dlg(p).innerText()), 'Info-Popup: belegte Laufzeit');
  await dlg(p).locator('[data-i=tick]').click();
  pruefe(/✓ Gesehen/.test(await dlg(p).locator('[data-i=tick]').innerText()), 'Info-Popup: Gesehen umschalten');
  await bild(p, 'pc-popup-info');
  await p.keyboard.press('Escape');
  await p.locator('[data-w=home]').click();
  await p.waitForSelector('.wl-stats');
  pruefe(/3/.test(await p.locator('.wl-stat').first().innerText()), 'Dashboard: 3 Titel gesehen');
  // Filmabend ohne Konto: zum Anmelden
  await p.locator('.wl-next [data-w=plan]').first().click();
  pruefe(await p.locator('#login').isVisible(), 'Filmabend planen ohne Konto fuehrt zum Anmelden');

  // ------------------------------------------------ Anmelden: lokale Haekchen gehen ins Konto
  await anmelden(p, 'eric');
  await p.click('#tabWl');
  await p.waitForSelector('.wl-stats');
  await warte(500);
  pruefe(zeilen('eric') === 4, 'nach Anmelden: Merker + 3 Haekchen im Konto (' + zeilen('eric') + ')');
  pruefe(await p.evaluate(() => localStorage.getItem('skeison-watchlist-v1')) === null, 'localStorage danach leer');
  await p.click('.wl-top [data-w=add]');
  await bild(p, 'pc-popup-hinzufuegen');
  await dlg(p).locator('[data-add=star-wars]').click();
  await p.waitForSelector('.wl-detail.wl-muster-sterne');
  pruefe(await p.locator('.wl-row').count() === 49, 'Star Wars: 49 Titel');
  for (const n of ['Episode I –', 'Episode II –', 'Episode IV –', 'Episode V –']) await p.locator('.wl-row', { hasText: n }).locator('.wl-check').click();
  await warte(600);
  pruefe(zeilen('eric') === 9, 'Star Wars: Merker + 4 Haekchen gespeichert');
  await p.click('[data-w=legende]');
  await bild(p, 'pc-star-wars-detail');
  await bild(p, 'pc-star-wars-detail-ganz', true);
  await p.click('[data-w=legende]'); await p.click('[data-w=modus][data-v=straenge]');
  pruefe(await p.locator('.wl-gsvg .wl-node').count() === 49, 'Star Wars Zeitstraenge: 49 Knoten');
  await bild(p, 'pc-star-wars-straenge'); await bild(p, 'pc-star-wars-straenge-ganz', true);
  await p.click('[data-w=modus][data-v=chrono]');
  // Filmabend planen: Termin-Dialog vorbefuellt
  await p.locator('.wl-row', { hasText: 'Episode VI –' }).locator('.wl-rtitle').click();
  await dlg(p).locator('[data-i=plan]').click();
  const kd = p.locator('dialog.kal-dlg[open]').last();
  await kd.waitFor();
  pruefe(/Filmabend: Episode VI/.test(await kd.locator('[name=title]').inputValue()), 'Filmabend planen: Titel vorbefuellt');
  pruefe(/Watchlist Star Wars/.test(await kd.locator('[name=note]').inputValue()), 'Filmabend planen: Notiz vorbefuellt');
  pruefe(await kd.locator('[name=group] option', { hasText: 'Filmabend-Runde' }).count() === 1, 'Filmabend planen: Gruppe waehlbar');
  await kd.locator('[type=submit]').click();
  await warte(800);
  pruefe(+sql(`select count(*) from grp_events where group_id = '${gid}' and title like 'Filmabend: Episode VI%'`) === 1, 'Filmabend als Termin in der Gruppe gespeichert');
  // MCU-Detail im Theme
  await p.locator('[data-w=home]').click();
  await p.locator('.wl-tile[data-id=mcu]').click();
  await p.waitForSelector('.wl-detail.wl-muster-linien');
  await warte(2800);   // Meldung 'Event angelegt' abwarten
  await bild(p, 'pc-mcu-detail');
  await bild(p, 'pc-mcu-detail-ganz', true);
  await p.click('[data-w=modus][data-v=straenge]');
  await bild(p, 'pc-mcu-straenge'); await bild(p, 'pc-mcu-straenge-ganz', true);
  await p.click('[data-w=modus][data-v=chrono]');
  await p.locator('[data-w=home]').click(); await p.waitForSelector('.wl-stats');
  await bild(p, 'pc-dashboard');
  await bild(p, 'pc-dashboard-ganz', true);
  const zahlen = await p.locator('.wl-stat b').allInnerTexts();
  pruefe(zahlen[0] === '7' && zahlen[1] === '7' && zahlen[2] === '0', 'Dashboard: 7 gesehen, 7 Filme, 0 Staffeln (' + zahlen.join('|') + ')');
  // 124+124+125+134+142+121+124 = 894 Min = 14,9 Std
  pruefe(/14,9/.test(zahlen[3]), 'Dashboard: Stunden nur aus belegten Laufzeiten (' + zahlen[3] + ')');
  // Neue Reihen: DC (Detail + Zeitstraenge), MonsterVerse, Conjuring, Fast & Furious
  await p.locator('.wl-top [data-w=add]').click();
  await dlg(p).locator('[data-add=dc]').click();
  await p.waitForSelector('.wl-detail .wl-row');
  pruefe(await p.locator('.wl-row').count() === 27, 'DC: 27 Titel (mit Elseworlds)');
  pruefe(await p.locator('.wl-sec h3', { hasText: 'Elseworlds' }).count() === 1, 'DC: Elseworlds als eigener Abschnitt');
  pruefe(await p.locator('.wl-sec h3', { hasText: 'DCEU' }).count() === 1 && await p.locator('.wl-sec h3', { hasText: 'DCU: Gods and Monsters' }).count() === 1, 'DC: DCEU und DCU als getrennte Abschnitte');
  pruefe(/Wonder Woman/.test((await zeilenText(p))[0]), 'DC chronologisch: Wonder Woman (1918) zuerst');
  await warte(2800);
  await bild(p, 'pc-dc-detail');
  await p.click('[data-w=modus][data-v=straenge]');
  pruefe(await p.locator('.wl-gsvg .wl-node').count() === 27 && await p.locator('.wl-ghead').count() === 11, 'DC Zeitstraenge: 27 Knoten, 11 Straenge');
  await bild(p, 'pc-dc-straenge'); await bild(p, 'pc-dc-straenge-ganz', true);
  await p.click('[data-w=modus][data-v=chrono]');
  for (const [id, n] of [['monsterverse', 8], ['conjuring', 9], ['fast-furious', 11]]) {
    await p.locator('[data-w=home]').click(); await p.locator('.wl-top [data-w=add]').click();
    await dlg(p).locator('[data-add=' + id + ']').click();
    await p.waitForSelector('.wl-detail .wl-row');
    pruefe(await p.locator('.wl-row').count() === n, id + ': ' + n + ' Titel');
  }
  pruefe(/Fast & Furious 6/.test((await zeilenText(p))[4]) && /Tokyo Drift/.test((await zeilenText(p))[5]), 'Fast & Furious chronologisch: Tokyo Drift nach Teil 6');
  // Weitere Reihen (Eric 09.12. spaet): Transformers, Vampire Diaries & Co., James Bond
  async function neueReihe(id, n) {
    await p.locator('[data-w=home]').click(); await p.locator('.wl-top [data-w=add]').click();
    await dlg(p).locator('[data-add=' + id + ']').click();
    await p.waitForSelector('.wl-detail .wl-row');
    pruefe(await p.locator('.wl-row').count() === n, id + ': ' + n + ' Titel');
  }
  await neueReihe('transformers', 8);
  const tf = await zeilenText(p);
  pruefe(/Bumblebee/.test(tf[0]) && /Bestien/.test(tf[1]) && /^\d*Transformers$/.test(tf[2].trim()), 'Transformers chronologisch: Bumblebee (1987), Bestien (1994), dann die Bay-Filme (' + tf.slice(0, 3).join(' / ') + ')');
  pruefe(await p.locator('.wl-sec h3', { hasText: 'Ohne feste Einordnung' }).count() === 1 && /Transformers One/.test(tf[7]), 'Transformers One am Ende ohne feste Einordnung');
  await warte(2800); await bild(p, 'pc-transformers-detail');
  await neueReihe('vampire-diaries', 17);
  const vd = await zeilenText(p);
  pruefe(/Vampire Diaries/.test(vd[4]) && /The Originals/.test(vd[5]) && /Legacies/.test(vd[13]), 'Vampire Diaries: nach Ausstrahlung verzahnt (TVD 5, Originals 1, ... Legacies ab Zeile 14)');
  await p.click('[data-w=modus][data-v=straenge]');
  pruefe(await p.locator('.wl-gsvg .wl-node').count() === 17 && await p.locator('.wl-ghead').count() === 3, 'Vampire Diaries Zeitstraenge: 17 Knoten, 3 Straenge');
  await warte(1200); await bild(p, 'pc-vampire-diaries-straenge'); await bild(p, 'pc-vampire-diaries-straenge-ganz', true);
  await p.click('[data-w=modus][data-v=chrono]');
  await neueReihe('james-bond', 25);
  const jb = await zeilenText(p);
  pruefe(/Dr\. No/.test(jb[0]) && /Casino Royale/.test(jb[20]) && /Keine Zeit zu sterben/.test(jb[24]), 'James Bond: Erscheinungsreihenfolge, Casino Royale als 21. Film');
  await warte(2800); await bild(p, 'pc-bond-detail');
  await p.click('[data-w=modus][data-v=straenge]');
  pruefe(await p.locator('.wl-ghead').count() === 6, 'James Bond Zeitstraenge: 6 Darsteller-Straenge');
  await bild(p, 'pc-bond-straenge-ganz', true);
  await p.click('[data-w=modus][data-v=chrono]');
  // Letzte Runde: Star Trek, Jurassic, Alien & Predator
  await neueReihe('star-trek', 64);
  const st = await zeilenText(p);
  pruefe(/Enterprise/.test(st[0]) && /Kelvin|Beyond/.test(st[63]) && await p.locator('.wl-sec h3', { hasText: 'Kelvin' }).count() === 1, 'Star Trek: beginnt mit Enterprise (22. Jh.), Kelvin-Filme am Ende');
  await warte(2800); await bild(p, 'pc-star-trek-detail');
  await p.click('[data-w=modus][data-v=straenge]');
  pruefe(await p.locator('.wl-gsvg .wl-node').count() === 64 && await p.locator('.wl-ghead').count() === 13, 'Star Trek Zeitstraenge: 64 Knoten, 13 Straenge');
  await warte(1200); await bild(p, 'pc-star-trek-straenge'); await bild(p, 'pc-star-trek-straenge-ganz', true);
  await p.click('[data-w=modus][data-v=chrono]');
  await neueReihe('jurassic', 16);
  const jp = await zeilenText(p);
  pruefe(/^\d*Jurassic Park$/.test(jp[0].trim()) && /Rebirth/.test(jp[15]), 'Jurassic: Jurassic Park zuerst, Rebirth zuletzt');
  await warte(2800); await bild(p, 'pc-jurassic-detail');
  await neueReihe('alien-predator', 17);
  const ap = await zeilenText(p);
  pruefe(/Killer of Killers/.test(ap[0]) && /Prometheus/.test(ap[8]) && /Badlands/.test(ap[16]), 'Alien & Predator: Predator-Filme zuerst, dann Alien ab Prometheus, Badlands ohne Einordnung');
  await warte(2800); await bild(p, 'pc-alien-predator-detail');
  await p.click('[data-w=modus][data-v=straenge]');
  await warte(1200); await bild(p, 'pc-alien-predator-straenge-ganz', true);
  await p.click('[data-w=modus][data-v=chrono]');
  await p.locator('[data-w=home]').click(); await p.waitForSelector('.wl-stats');
  pruefe(await p.locator('.wl-tile').count() === 12, 'Dashboard: 12 Reihen');
  await bild(p, 'pc-dashboard-neue-reihen', true);
  // Kalender-Reiter im Grau der Hauptseite
  await p.click('#tabKal'); await p.waitForSelector('.kal'); await warte(800);
  pruefe(await p.locator('.kal').first().evaluate(e => getComputedStyle(e).backgroundColor) === 'rgb(22, 22, 21)', 'Kalender-Reiter: Kalender im Kartengrau der Hauptseite (#161615)');
  pruefe(await p.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(15, 15, 14)', 'Kalender-Reiter: Seitengrund #0f0f0e');
  await warte(400);
  await bild(p, 'pc-kalender-grau');
  await p.click('#tabWl'); await p.waitForSelector('.wl-stats');

  // ------------------------------------------------ Anna sieht nichts von Eric
  const a = await seite(PC);
  await a.goto(SEITE + '/gruppen/');
  await anmelden(a, 'anna');
  await a.click('#tabWl');
  await a.waitForSelector('.wl-empty');
  pruefe(true, 'Anna: leere Watchlist (Erics Haekchen nicht sichtbar)');
  const r = await (await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: MAIL('anna'), password: PW }) })).json();
  const rows = await (await fetch(LOKAL + '/rest/v1/watchlist_gesehen?select=*', { headers: { apikey: KEY, Authorization: 'Bearer ' + r.access_token } })).json();
  pruefe(Array.isArray(rows) && rows.length === 0, 'Anna per REST: 0 Zeilen');
  const anon = await fetch(LOKAL + '/rest/v1/watchlist_gesehen?select=*', { headers: { apikey: KEY } });
  pruefe(anon.status === 401 || anon.status === 403 || (await anon.json()).length === 0, 'ohne Anmeldung per REST: kein Zugriff');

  // ------------------------------------------------ Zuruecksetzen
  await p.locator('.wl-tile[data-id=star-wars]').click();
  await p.waitForSelector('.wl-detail');
  await p.click('[data-w=reset]');
  pruefe(/Zurücksetzen\?/.test(await dlg(p).innerText()), 'Zuruecksetzen fragt nach');
  await bild(p, 'pc-popup-zuruecksetzen');
  await dlg(p).locator('[data-w-close]').last().click();
  pruefe(zeilen('eric') === 19, 'Abbrechen laesst alles stehen (9 + 10 Merker der neuen Reihen)');
  await p.click('[data-w=reset]');
  await dlg(p).locator('[data-ok]').click();
  await warte(600);
  pruefe(zeilen('eric') === 15 && await p.locator('.wl-check[aria-pressed=true]').count() === 0, 'Zuruecksetzen: Star-Wars-Haekchen weg, Reihe bleibt');

  // ------------------------------------------------ Handy 390 px
  const h = await seite(HANDY);
  await h.goto(SEITE + '/gruppen/');
  await anmelden(h, 'eric');
  await h.click('#tabWl');
  await h.waitForSelector('.wl-stats');
  pruefe(await h.evaluate(() => document.documentElement.scrollWidth <= 390), 'Handy: kein Querscrollen (Dashboard)');
  await bild(h, 'handy-dashboard'); await bild(h, 'handy-dashboard-ganz', true);
  await h.locator('.wl-tile[data-id=mcu]').click();
  await h.waitForSelector('.wl-detail');
  pruefe(await h.evaluate(() => document.documentElement.scrollWidth <= 390), 'Handy: kein Querscrollen (MCU)');
  await bild(h, 'handy-mcu-detail');
  await h.click('[data-w=modus][data-v=straenge]');
  pruefe(await h.evaluate(() => document.documentElement.scrollWidth <= 390), 'Handy: Zeitstraenge ohne Seiten-Querscrollen');
  pruefe(await h.locator('.wl-gleis-wrap').evaluate(e => e.scrollWidth > e.clientWidth), 'Handy: Zeitstraenge im Kasten waagerecht scrollbar');
  await bild(h, 'handy-mcu-straenge');
  await h.click('[data-w=modus][data-v=chrono]');
  await h.locator('[data-w=home]').click();
  await h.locator('.wl-tile[data-id=star-wars]').click();
  await h.waitForSelector('.wl-detail');
  await h.locator('.wl-row', { hasText: 'Andor' }).first().locator('.wl-check').click();
  await bild(h, 'handy-star-wars-detail');
  await h.locator('.wl-row', { hasText: 'Andor' }).first().locator('.wl-rtitle').click();
  await dlg(h).waitFor(); await warte(300);
  const sheet = await dlg(h).boundingBox();
  pruefe(sheet.width >= 389 && sheet.y + sheet.height >= 843, 'Handy: Popup als Blatt von unten');
  await bild(h, 'handy-popup-info');
  await h.keyboard.press('Escape');
  pruefe(await h.evaluate(() => document.documentElement.scrollWidth <= 390), 'Handy: kein Querscrollen (Star Wars)');
  // Kalender-Reiter weiter da
  await h.click('#tabKal');
  pruefe(await h.locator('.kal-top').isVisible() && await h.locator('#bar').isVisible(), 'Handy: Kalender-Reiter mit Leiste unten');

  pruefe(pfehler.length === 0, 'keine JavaScript-Fehler' + (pfehler.length ? ': ' + pfehler.join(' | ') : ''));
} catch (e) {
  fehler++; console.log('FEHLER Abbruch: ' + (e && e.stack || e));
} finally {
  await browser.close();
  srv.close();
  if (!process.env.BEHALTEN) wegraeumen(`email like 't-${LAUF}-%@skeison.test'`);
}
console.log(fehler ? fehler + ' Fehler' : 'Alles ok');
process.exit(fehler ? 1 : 0);
