// Skeison Games Phase 2 (Reiter Statistik, Gast zuordnen, QR-Beitritt) gegen die LOKALE Supabase pruefen (NUR lokal).
//   node games-statistik-lokal.mjs <publishable-key> [bilder-ordner]
// Voraussetzungen wie games-lokal.mjs, dazu supabase/spiele_statistik.sql. Spielt spiele-demo.sql ein (30 Abende von
// Eric 2025/2026, bleiben stehen) und vergleicht die Seite mit sp_stats() aus der Datenbank. Danach: Gast "Tante Uta"
// nach dem Treffen Cara zuordnen, Hugo tritt per QR-Link einem laufenden Treffen bei, Statistik offline aus dem Speicher.
// Am Ende werden Erics neue Treffen wieder geloescht (die Beispieldaten bleiben).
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
if (!chromium) throw new Error('playwright-core fehlt: in hosting/test "npm ci --ignore-scripts" oder PW_DIR setzen');

const KEY = process.argv[2], BILDER = process.argv[3];
if (!KEY) { console.error('Aufruf: node games-statistik-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = 'lokal-test-1';

const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'skeison-games-'));
fs.cpSync(path.join(HIER, '../../../site'), ziel, { recursive: true });
const ersetze = (d, fn) => { const f = path.join(ziel, d); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
ersetze('wunschliste/api.js', s => s.split(ECHT).join(LOKAL).replace(/KEY = '[^']+'/, `KEY = '${KEY}'`));
ersetze('games/index.html', s => s.split(ECHT).join(LOKAL));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  let f = path.join(ziel, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(5582);
const BASIS = 'http://localhost:5582/games/';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const bild = async (p, n, full) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!full }); };
const psql = (args, input) => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', ...args], { encoding: 'utf8', input }).trim();
const sql = q => psql(['-tA', '-c', q]);
const id = n => `(select id from auth.users where email = lower('${n}') || '@skeison.test')`; // ueber die feste Test-Adresse, Wegwerf-Konten anderer Tests heissen gleich
// sp_stats aus Sicht einer Person (wie die Seite sie bekommt)
const stats = (wer, jahr) => JSON.parse(sql(`select set_config('request.jwt.claim.sub', ${id(wer)}::text, false); select public.sp_stats(${jahr || 'null'})::text;`).split('\n').pop());
const aufraeumen = () => sql(`delete from public.sp_meetings where created_by = ${id('Eric')} and id::text not like 'dede0000-%';`);
const gesendet = async p => { await p.waitForFunction(() => /gespeichert/.test(document.getElementById('syncText').textContent), null, { timeout: 15000 }); };

psql(['-q', '-v', 'ON_ERROR_STOP=1'], fs.readFileSync(path.join(HIER, 'spiele-demo.sql'), 'utf8'));
aufraeumen();
const browser = await chromium.launch({ channel: 'msedge' });
async function anmelden(ctx, wer, url) {
  const p = await ctx.newPage();
  p.on('pageerror', e => { console.log('Seitenfehler: ' + e.message); fehler++; });
  await p.goto(url || BASIS);
  await p.fill('#em', wer + '@skeison.test'); await p.fill('#pw', PW);
  await p.click('#login button[type=submit]');
  await p.waitForSelector('#startForm, .meet-bar');
  return p;
}
const statistik = async p => { await p.click('#tabs [data-v="statistik"]'); await p.waitForSelector('.stat-hero'); };

try {
  const soll = stats('Eric'), soll25 = stats('Eric', 2025);
  pruefe(soll.summary.meetings === 30, 'Beispieldaten: 30 Treffen fuer Eric');

  // ------------------------------------------------------------ Desktop: Statistik alle Jahre
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: BILDER ? 2 : 1, locale: 'de-DE' });
  const p = await anmelden(ctx, 'eric');
  await statistik(p);
  pruefe(await p.$$eval('.years button', b => b.map(x => x.textContent).join('|')) === 'Alle Jahre|' + soll.years.join('|'), 'Jahre: Alle Jahre, ' + soll.years.join(', '));
  pruefe((await p.textContent('.champ h1')) === soll.summary.winner.name, 'Gesamtsieger wie in der Datenbank: ' + soll.summary.winner.name);
  pruefe((await p.textContent('.facts')).includes(String(soll.summary.rounds)), 'Ueberblick: ' + soll.summary.rounds + ' Runden');
  const balken = soll.people.filter(x => x.rounds);
  pruefe(await p.$$eval('.bar', b => b.length) === balken.length, 'Rangliste: ' + balken.length + ' Balken');
  pruefe(+(await p.textContent('.bar >> nth=0 >> b')) === balken[0].wins, 'Rangliste: Platz 1 mit ' + balken[0].wins + ' Siegen');
  pruefe(await p.$$eval('.vs', v => v.length) === soll.people.filter(x => x.h2h).length, 'Direktvergleich: eine Karte je Mitspieler');
  const anna = soll.people.find(x => x.name === 'Anna');
  pruefe((await p.$$eval('.vs:has-text("Anna") .split b', b => b.map(x => x.textContent).join(' '))) === anna.h2h.mine + ' ' + anna.h2h.theirs, `Direktvergleich Anna: ${anna.h2h.mine} zu ${anna.h2h.theirs}`);
  pruefe(await p.$$eval('.badge', b => b.length) === soll.badges.length, 'Abzeichen: ' + soll.badges.length + ' (Koenige, Jahressieger, Stammgast, Serie)');
  pruefe(await p.isVisible('.badge:has-text("Stammgast")'), 'Abzeichen Stammgast sichtbar');
  pruefe(await p.$$eval('.mates tbody tr', r => r.length) === soll.people.length - 1, 'Mitspieler-Tabelle: ' + (soll.people.length - 1) + ' Personen');
  pruefe(await p.$$eval('.row.hist', r => r.length) === 8, 'Tagessieger: erst 8 Abende');
  await bild(p, 'desktop-01-statistik');
  await bild(p, 'desktop-02-statistik-ganz', true);
  await p.click('[data-hist]');
  pruefe(await p.$$eval('.row.hist', r => r.length) === soll.history.length, 'Tagessieger: alle ' + soll.history.length + ' nach "Alle zeigen"');

  // Jahresrueckblick 2025
  await p.click('.years [data-year="2025"]');
  await p.waitForFunction(() => /Jahresrückblick 2025/.test((document.querySelector('.stat-hero') || {}).textContent));
  pruefe((await p.textContent('.champ p')).includes('Jahressieger 2025'), 'Jahresrueckblick 2025: ' + soll25.summary.winner.name + ' ist Jahressieger');
  pruefe((await p.textContent('.facts')).includes(String(soll25.summary.meetings)), '2025: ' + soll25.summary.meetings + ' Treffen');
  pruefe(!(await p.isVisible('.badge:has-text("2026")')), '2025: keine Abzeichen aus 2026');
  await bild(p, 'desktop-03-jahr-2025');

  // Person im Detail
  await p.click('.years [data-year="all"]'); await p.waitForSelector('.stat-hero');
  await p.click('.mates tr:has-text("Anna")');
  await p.waitForSelector('#dlg[open] .pd-head');
  pruefe((await p.textContent('#dlgTitle')) === 'Anna', 'Detail: Anna');
  pruefe((await p.textContent('#dlgBody')).includes(anna.meetings + ' Treffen mit dir'), `Detail: ${anna.meetings} Treffen mit dir`);
  await bild(p, 'desktop-04-person');
  await p.click('#dlgFoot [data-close]'); await p.waitForSelector('#dlg', { state: 'hidden' });
  await p.click('.mates tr:has-text("Kurt")');
  await p.waitForSelector('#dlg[open] [data-linkguest]');
  pruefe(true, 'Detail Gast Kurt: "Konto zuordnen" angeboten');
  await p.click('#dlgFoot [data-close]'); await p.waitForSelector('#dlg', { state: 'hidden' });

  // ------------------------------------------------------------ Offline: Statistik aus dem Speicher
  await warte(800); // Fenster zu: history.back() soll durch sein
  const sperre = r => r.abort('internetdisconnected');
  await p.route('http://127.0.0.1:54321/**', sperre);
  await p.goto(BASIS, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#startForm, .meet-bar');
  await statistik(p);
  pruefe((await p.textContent('.champ h1')) === soll.summary.winner.name, 'offline: Statistik aus dem Speicher');
  await p.waitForSelector('.stat-note');
  pruefe((await p.textContent('.stat-note')).includes('Offline'), 'offline: Hinweis "Stand vom ..."');
  await bild(p, 'desktop-05-offline');
  await p.unroute('http://127.0.0.1:54321/**', sperre);
  await p.goto(BASIS, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('#startForm, .meet-bar');

  // ------------------------------------------------------------ Gast nach dem Treffen einem Konto zuordnen
  await p.fill('#place', 'Gartenlaube');
  await p.click('#startForm button');
  await p.waitForSelector('#dlg[open] .people');
  await p.fill('#guest', 'Tante Uta'); await p.press('#guest', 'Enter');
  await p.waitForSelector('#dlg .people button.on:has-text("Tante Uta")');
  await p.click('#dlgFoot [data-close]');
  await p.waitForSelector('#dlg[open] .games');
  await p.click('#dlg .games button:has-text("Uno")');
  await p.waitForSelector('.tile[data-win]');
  for (const n of ['Tante Uta', 'Tante Uta', 'Eric']) { await p.click(`.tile[data-win]:has(.nm:text-is("${n}"))`); await warte(150); }
  await gesendet(p);
  await p.click('[data-end]'); await p.waitForSelector('#dlg[open]');
  await p.click('#dlgFoot [data-submit]');
  await p.waitForSelector('.podium');
  await gesendet(p);
  await p.waitForSelector('.pod-guests [data-linkp]');
  pruefe(true, 'Podium: "Tante Uta zuordnen" angeboten');
  await p.click('.pod-guests [data-linkp]');
  await p.waitForSelector('#dlg[open] #linkPeople');
  await p.click('#linkPeople button:has-text("Cara")');
  await bild(p, 'desktop-06-gast-zuordnen');
  await p.click('#dlgFoot [data-submit]');
  await p.waitForSelector('#dlg', { state: 'hidden' });
  await p.waitForFunction(() => /Tante Uta ist jetzt Cara/.test(document.getElementById('toastText').textContent));
  pruefe(sql(`select count(*) from public.sp_meeting_players p join public.sp_meetings m on m.id = p.meeting_id where m.place = 'Gartenlaube' and m.created_by = ${id('Eric')} and p.user_id = ${id('Cara')}`) === '1', 'Datenbank: Tante Uta ist jetzt Cara');
  pruefe(!(await p.isVisible('.pod-guests')) && (await p.textContent('.podium-wrap h1')).includes('Cara'), 'Podium zeigt jetzt Cara als Tagessiegerin');
  await p.click('[data-done]');

  // ------------------------------------------------------------ QR-Code am Tisch, Hugo tritt bei
  await p.fill('#place', 'Spieltisch QR');
  await p.click('#startForm button');
  await p.waitForSelector('#dlg[open] .people');
  await gesendet(p);
  // Code erscheint im offenen Fenster, sobald das Treffen gespeichert ist (ohne neu oeffnen)
  pruefe(await p.waitForSelector('#dlg[open] .qr-img svg', { state: 'attached', timeout: 10000 }).then(() => true, () => false), 'QR-Code erscheint ohne Fenster neu zu oeffnen');
  await p.click('#dlgFoot [data-close]'); await p.waitForSelector('#dlg[open] .games');
  await p.click('#dlg .games button:has-text("Skat")'); await p.waitForSelector('#dlg', { state: 'hidden' });
  await p.click('.acts [data-players]'); await p.waitForSelector('#dlg[open] details.qr');
  // Bereich ist bei weniger als zwei Spielern schon offen; nicht per Klick umschalten (Fenster gleitet noch herein)
  await p.evaluate(() => { document.querySelector('details.qr').open = true; });
  pruefe(await p.waitForSelector('.qr-img svg', { state: 'visible', timeout: 5000 }).then(() => true, () => false), 'QR-Code im Spieler-Fenster');
  const [mid, code] = sql(`select id || '|' || join_code from public.sp_meetings where place = 'Spieltisch QR' and created_by = ${id('Eric')}`).split('|');
  await bild(p, 'desktop-07-qr');
  await p.click('#dlgFoot [data-close]'); await p.waitForSelector('#dlg', { state: 'hidden' });

  const ctxH = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: BILDER ? 2 : 1, isMobile: true, hasTouch: true, locale: 'de-DE' });
  const hp = await ctxH.newPage();
  hp.on('pageerror', e => { console.log('Seitenfehler: ' + e.message); fehler++; });
  await hp.goto(BASIS + '?join=' + mid + '.' + code);
  await hp.waitForSelector('#login');
  pruefe((await hp.textContent('#login')).includes('an einen Spieltisch eingeladen'), 'Hugo (nicht angemeldet): Einladung zum Spieltisch');
  pruefe(!hp.url().includes('join='), 'Code verschwindet aus der Adresszeile');
  await bild(hp, 'handy-01-einladung');
  await hp.fill('#em', 'hugo@skeison.test'); await hp.fill('#pw', PW);
  await hp.click('#login button[type=submit]');
  await hp.waitForSelector('.meet-bar');
  pruefe((await hp.textContent('.meet-bar h1')) === 'Spieltisch QR', 'Hugo sitzt nach der Anmeldung am Tisch "Spieltisch QR"');
  pruefe(sql(`select count(*) from public.sp_meeting_players where meeting_id = '${mid}' and user_id = ${id('Hugo')}`) === '1', 'Datenbank: Hugo ist Mitspieler (ohne Verbindung zu Eric)');
  await warte(600);
  await bild(hp, 'handy-02-beigetreten');
  // falscher Code
  await hp.goto(BASIS + '?join=' + mid + '.000000000000'); await hp.waitForSelector('.meet-bar, #startForm');
  await hp.waitForFunction(() => /vorbei oder der Code/.test(document.getElementById('toastText').textContent));
  pruefe(true, 'falscher Code: Meldung "vorbei oder der Code stimmt nicht"');
  await ctxH.close();
  // Eric sieht Hugo am Tisch
  await p.goto(BASIS, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.tile[data-win]');
  pruefe(await p.waitForSelector('.tile[data-win]:has(.nm:text-is("Hugo"))', { timeout: 8000 }).then(() => true, () => false), 'Eric sieht Hugos Kachel');

  // ------------------------------------------------------------ Handy: Statistik
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: BILDER ? 2 : 1, isMobile: true, hasTouch: true, locale: 'de-DE' });
  const m = await anmelden(ctxM, 'eric');
  await statistik(m);
  pruefe(await m.$eval('.mates th.hide-s', e => getComputedStyle(e).display) === 'none', 'Handy: Tabelle ohne Nebenspalten');
  pruefe(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Handy: nichts ragt seitlich heraus');
  await bild(m, 'handy-03-statistik');
  await m.evaluate(() => document.querySelector('.bars').scrollIntoView());
  await bild(m, 'handy-04-rangliste');
  await m.evaluate(() => document.querySelector('.h2h').scrollIntoView());
  await bild(m, 'handy-05-direktvergleich');
  await m.click('.bar:has-text("Ben")'); await m.waitForSelector('#dlg[open] .pd-head');
  await warte(300);
  await bild(m, 'handy-06-person');
  await ctxM.close();
  // Anna sieht ihre eigene Statistik (andere Sicht)
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'de-DE' });
  const a = await anmelden(ctxA, 'anna');
  await statistik(a);
  const sollA = stats('Anna');
  pruefe((await a.textContent('.bar.me .bn')).includes('(du)') && +(await a.textContent('.bar.me > b')) === sollA.people.find(x => x.me).wins, 'Anna: eigene Siege wie in der Datenbank');
  await ctxA.close();
  await ctx.close();
} catch (e) {
  console.log('FEHLER Abbruch: ' + e.message); fehler++;
} finally {
  await browser.close();
  srv.close();
  if (!process.env.BEHALTEN) aufraeumen();
}
console.log(fehler ? `${fehler} Fehler` : 'Alle Pruefungen bestanden.');
process.exit(fehler ? 1 : 0);
