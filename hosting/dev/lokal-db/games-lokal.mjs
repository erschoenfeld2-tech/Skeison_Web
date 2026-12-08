// Skeison Games (site/games/) gegen die LOKALE Supabase pruefen (NUR lokal).
//   node games-lokal.mjs <publishable-key> [bilder-ordner]
// Voraussetzungen: lokale Supabase mit supabase/spiele.sql, Testdaten (eric@skeison.test ..., Passwort lokal-test-1),
// playwright-core (hosting/test oder PW_DIR), Microsoft Edge. Ablauf: Eric startet ein Treffen in der "Bar Hafen" mit
// Anna, Ben und Gast Onkel Kurt, tippt Runden in Uno und Skat, nimmt eine zurueck, tippt bei gesperrter Supabase
// (offline) weiter, laedt neu, sendet nach und beendet das Treffen mit Tagessieger. Danach Handy-Ansicht und Annas Sicht.
// Am Ende werden Erics Treffen und eigene Spiele wieder geloescht (BEHALTEN=1 laesst sie stehen).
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
if (!KEY) { console.error('Aufruf: node games-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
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
const bild = async (p, n) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png') }); };
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const id = n => `(select id from auth.users where email = lower('${n}') || '@skeison.test')`; // ueber die feste Test-Adresse, Wegwerf-Konten anderer Tests heissen gleich
// Beispieldaten aus spiele-demo.sql (IDs dede0000-...) bleiben stehen
const aufraeumen = () => sql(`delete from public.sp_meetings where created_by = ${id('Eric')} and id::text not like 'dede0000-%'; delete from public.sp_games where created_by = ${id('Eric')};`);
const runden = () => +sql(`select count(*) from public.sp_rounds r join public.sp_meetings m on m.id = r.meeting_id where m.created_by = ${id('Eric')} and m.place = 'Bar Hafen'`);
// warten, bis die Seite alles gesendet hat (Anzeige "gespeichert")
const gesendet = async p => { await p.waitForFunction(() => /gespeichert/.test(document.getElementById('syncText').textContent), null, { timeout: 15000 }); };

aufraeumen();
const browser = await chromium.launch({ channel: 'msedge' });
async function anmelden(ctx, wer) {
  const p = await ctx.newPage();
  p.on('pageerror', e => { console.log('Seitenfehler: ' + e.message); fehler++; });
  await p.goto(BASIS);
  await p.fill('#em', wer + '@skeison.test'); await p.fill('#pw', PW);
  await p.click('#login button[type=submit]');
  await p.waitForSelector('#startForm, .meet-bar');
  return p;
}
const tippe = async (p, name, n = 1) => { for (let i = 0; i < n; i++) { await p.click(`.tile[data-win]:has(.nm:text-is("${name}"))`); await warte(120); } };
const siege = (p, name) => p.$eval(`.tile[data-win]:has(.nm:text-is("${name}")) .wins`, e => +e.textContent);

try {
  // ------------------------------------------------------------ Desktop: Treffen starten
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: BILDER ? 2 : 1, locale: 'de-DE' });
  const p = await anmelden(ctx, 'eric');
  pruefe(await p.isVisible('text=Spieleabend starten'), 'Start: "Spieleabend starten" sichtbar');
  pruefe(await p.$$eval('#tabs button', b => b.map(x => x.lastChild.textContent.trim()).join('|')) === 'Kalender|Runde|Statistik|Sammlung|Hub', 'Reiter: Kalender, Runde, Statistik, Sammlung, Hub');
  await bild(p, 'desktop-01-start');
  await p.fill('#place', 'Bar Hafen');
  await p.click('#startForm button');
  await p.waitForSelector('#dlg[open] .people');
  pruefe(await p.isVisible('#dlg .people button.on:has-text("Eric")'), 'Eric ist automatisch dabei');
  await p.click('#dlg .people button:has-text("Anna")');
  await p.click('#dlg .people button:has-text("Ben")');
  await p.fill('#guest', 'Onkel Kurt'); await p.press('#guest', 'Enter');
  await p.waitForSelector('#dlg .people button.on:has-text("Onkel Kurt")');
  await bild(p, 'desktop-02-spieler');
  await p.click('#dlgFoot [data-close]');
  await p.waitForSelector('#dlg[open] .games');
  pruefe(await p.$$eval('#dlg .games button', b => b.length) === 9, 'Spiel waehlen: 9 Spiele im Katalog');
  await bild(p, 'desktop-03-spiel');
  await p.click('#dlg .games button:has-text("Uno")');
  await p.waitForSelector('.tile[data-win]');
  pruefe(await p.$$eval('.tile[data-win]', t => t.length) === 4, '4 Kacheln (Eric, Anna, Ben, Onkel Kurt)');

  // ------------------------------------------------------------ Runden tippen
  await tippe(p, 'Anna', 3); await tippe(p, 'Eric'); await tippe(p, 'Onkel Kurt');
  await p.click('[data-pick]'); await p.waitForSelector('#dlg[open] .games');
  // eigenes Spiel anlegen und wieder zurueck zu Skat
  await p.fill('#gname', 'Kniffel'); await p.press('#gname', 'Enter');
  await p.waitForSelector('#dlg', { state: 'hidden' });
  const gb = await p.waitForFunction(() => /Kniffel/.test(document.querySelector('.game-btn').textContent), null, { timeout: 5000 }).then(() => 'Kniffel', () => '');
  pruefe(gb.includes('Kniffel'), 'eigenes Spiel Kniffel angelegt und gewaehlt');
  await p.click('[data-pick]'); await p.waitForSelector('#dlg[open] .games');
  await p.click('#dlg .games button:has-text("Skat")');
  await p.waitForSelector('#dlg', { state: 'hidden' });
  await tippe(p, 'Ben', 2); await tippe(p, 'Anna');
  pruefe(await siege(p, 'Anna') === 4, 'Anna: 4 Siege');
  await p.click('[data-undo]');
  pruefe(await siege(p, 'Anna') === 3, 'Rueckgaengig: Anna wieder 3');
  pruefe(await p.isVisible('.tile.lead:has-text("Anna") .crown'), 'Krone bei Anna (fuehrt)');
  await gesendet(p);
  pruefe(runden() === 7, 'Datenbank: 7 Runden gespeichert');
  await warte(900);
  await bild(p, 'desktop-04-kacheln');

  // ------------------------------------------------------------ Offline: Supabase gesperrt, neu laden, nachsenden
  const sperre = r => r.abort('internetdisconnected');
  await p.route('http://127.0.0.1:54321/**', sperre);
  await tippe(p, 'Eric', 2);
  await p.waitForFunction(() => /ausstehend/.test(document.getElementById('syncText').textContent), null, { timeout: 15000 });
  pruefe((await p.textContent('#syncText')).includes('2 ausstehend'), 'offline: "2 ausstehend" angezeigt');
  pruefe(runden() === 7, 'offline: Datenbank noch bei 7 Runden');
  await p.reload(); await p.waitForSelector('.tile[data-win]');
  pruefe(await siege(p, 'Eric') === 3, 'nach Neuladen ohne Netz: Erics 3 Siege aus dem Speicher');
  await bild(p, 'desktop-05-offline');
  await p.unroute('http://127.0.0.1:54321/**', sperre);
  await p.click('#sync');
  await gesendet(p);
  pruefe(runden() === 9, 'wieder online: nachgesendet, 9 Runden');

  // ------------------------------------------------------------ Beenden: Tagessieger
  await p.click('[data-end]'); await p.waitForSelector('#dlg[open]');
  await p.click('#dlgFoot [data-submit]');
  await p.waitForSelector('.podium');
  pruefe((await p.textContent('.podium-wrap h1')).includes('Gleichstand'), 'Tagessieger: Gleichstand Anna & Eric (je 3)');
  await gesendet(p);
  pruefe(sql(`select ended_at is not null from public.sp_meetings where place = 'Bar Hafen' and created_by = ${id('Eric')}`) === 't', 'Datenbank: Treffen beendet');
  await warte(700);
  await bild(p, 'desktop-06-tagessieger');
  await p.click('[data-done]');
  pruefe(await p.isVisible('[data-show]:has-text("Anna & Eric gewinnen")'), 'Start: letztes Treffen mit Siegern');

  // ------------------------------------------------------------ Anna sieht das Ergebnis
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 820 }, locale: 'de-DE' });
  const a = await anmelden(ctxA, 'anna');
  pruefe(await a.isVisible('[data-show]:has-text("Bar Hafen")'), 'Anna sieht das Treffen unter "Letzte Treffen"');
  await ctxA.close();
  // Hugo (nicht verbunden, nicht dabei) sieht es nicht
  const ctxH = await browser.newContext({ viewport: { width: 1280, height: 820 }, locale: 'de-DE' });
  const h = await anmelden(ctxH, 'hugo');
  pruefe(!(await h.isVisible('[data-show]:has-text("Bar Hafen")')), 'Hugo sieht das Treffen nicht');
  await ctxH.close();

  // ------------------------------------------------------------ Handy: zweites Treffen
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: BILDER ? 2 : 1, isMobile: true, hasTouch: true, locale: 'de-DE' });
  const m = await anmelden(ctxM, 'eric');
  await bild(m, 'handy-01-start');
  await m.click('[data-show]:has-text("Bar Hafen")'); await m.waitForSelector('.podium');
  await m.click('[data-again]');
  await m.waitForSelector('.tile[data-win]');
  pruefe(await m.$$eval('.tile[data-win]', t => t.length) === 4, 'Handy: mit denselben Leuten neu gestartet');
  await m.click('.tile[data-win]:has(.nm:text-is("Ben"))');
  await m.waitForSelector('#dlg[open] .games');
  await bild(m, 'handy-02-spiel');
  await m.click('#dlg .games button:has-text("Wizard")');
  await m.waitForSelector('#dlg', { state: 'hidden' });
  await warte(500);
  pruefe(await siege(m, 'Ben') === 1, 'Handy: Tipp vor der Spielwahl zaehlt nach der Wahl');
  await tippe(m, 'Ben', 2); await tippe(m, 'Onkel Kurt', 1); await tippe(m, 'Anna', 1);
  await warte(900);
  await bild(m, 'handy-03-kacheln');
  pruefe(await m.$eval('.tabs', e => getComputedStyle(e).position) === 'fixed', 'Handy: Reiter unten');
  await m.click('[data-end]'); await m.waitForSelector('#dlg[open]');
  await m.click('#dlgFoot [data-submit]'); await m.waitForSelector('.podium');
  pruefe((await m.textContent('.podium-wrap h1')).includes('Ben ist Tagessieger'), 'Handy: Ben ist Tagessieger');
  await gesendet(m);
  await warte(700);
  await bild(m, 'handy-04-tagessieger');
  await m.click('#tabs [data-v="sammlung"]');
  await m.waitForSelector('.sc-vtabs, .sc-vitrinen, [data-sc-cat]', { timeout: 8000 }).catch(() => {});
  pruefe(!(await m.isVisible('text=Kommt bald')), 'Reiter Sammlung ist kein Platzhalter mehr');
  await bild(m, 'handy-05-platzhalter');
  await ctxM.close();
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
