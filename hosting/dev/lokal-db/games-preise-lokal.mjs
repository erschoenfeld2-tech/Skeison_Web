// Skeison Games, Richtwerte (spiele_preise.sql + Edge Function sc-prices) auf der lokalen Supabase. Die Kartendienste
// (TCGdex, Scryfall, YGOPRODeck) ersetzt eine Attrappe auf dem Rechner (zaehlt Abrufe und Abstaende), die Function laeuft in
// einem eigenen, voruebergehenden Container. Prueft:
//   - die Seite fragt fuer eigene Karten ohne Richtwert beim Server nach, der Server holt und speichert (Stand heute)
//   - zweite Anfrage: kein neuer Abruf (Richtwert frisch), fremde Karten und Abmeldung werden abgelehnt
//   - Monatslauf: falsches Geheimnis abgelehnt, richtiges arbeitet die Warteschlange ab (Richtwert aelter als ein Monat)
//   - Scryfall-Abstand (Function 110 ms, am Empfaenger mindestens 50 ms wie von Scryfall verlangt), fremdsprachiger Magic-Druck ohne Preis -> englischer Druck
//   - Anzeige "Richtwert, Stand ..." an Vitrine und Karte, eigener Preis gilt nur in der eigenen Sammlung
// Legt nur eigene Testkarten (ids eeee0000-...) und Richtwerte (zz-...) an und raeumt sie wieder weg.
// Aufruf: node games-preise-lokal.mjs <publishable-key> [edge.env]   (edge.env: SUPABASE_URL, ANON und SERVICE_ROLE KEY,
// Standard: skeison-dev/testumgebung-games/edge.env wie fuer die Testumgebung)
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

const KEY = process.argv[2], ENV = process.argv[3] || path.join(HIER, '../../../../testumgebung-games/edge.env');
if (!KEY || !fs.existsSync(ENV)) { console.error('Aufruf: node games-preise-lokal.mjs <publishable-key> [edge.env]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = process.env.TEST_PW || 'lokal-test-1';
const ATTRAPPE = 5586, FN_PORT = 54397, FN = `http://127.0.0.1:${FN_PORT}/`, BOX = 'sc-prices-test';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const docker = (args, input) => execFileSync('docker', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = q => docker(['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q]);
const id = n => `(select id from auth.users where email = lower('${n}') || '@skeison.test')`;
const K = n => `eeee0000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const aufraeumen = () => sql(`delete from public.sc_cards where id::text like 'eeee0000-%'; delete from public.sc_prices where ref like 'zz-%' or ref = '99999901';`);
const heute = sql('select current_date');

// ------------------------------------------------------------ Attrappe der Kartendienste
const abrufe = [];
const ANTWORT = {
  '/tcg/de/cards/zz-poke-1': { pricing: { cardmarket: { trend: 1.5, 'trend-holo': 3.2 } } },
  '/tcg/de/cards/zz-poke-cara': { pricing: { cardmarket: { trend: 9 } } },
  '/tcg/de/cards/zz-poke-alt': { pricing: { cardmarket: { trend: 4.4 } } },
  '/scry/cards/zz-scry-1': { lang: 'de', set: 'dom', collector_number: '168', prices: { eur: null, eur_foil: null } },
  '/scry/cards/dom/168': { lang: 'en', prices: { eur: '0.25', eur_foil: '1.10' } },
  '/scry/cards/zz-scry-2': { lang: 'en', prices: { eur: '2.00' } },
  '/ygo/cardinfo.php?id=99999901': { data: [{ card_prices: [{ cardmarket_price: '0.12' }] }] },
};
const attrappe = http.createServer((req, res) => {
  abrufe.push({ url: req.url, at: Date.now(), ua: req.headers['user-agent'] || '' });
  const a = ANTWORT[req.url];
  res.writeHead(a ? 200 : 404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(a || { error: 'nf' }));
}).listen(ATTRAPPE, '0.0.0.0');

// ------------------------------------------------------------ Function im eigenen Container (Kartendienste -> Attrappe)
try { docker(['rm', '-f', BOX]); } catch (e) { /* gab es nicht */ }
docker(['run', '-d', '--name', BOX, '--network', 'supabase_network_skeison', '--add-host', 'host.docker.internal:host-gateway', '--env-file', ENV,
  '-e', `SC_TCG=http://host.docker.internal:${ATTRAPPE}/tcg/`, '-e', `SC_SCRY=http://host.docker.internal:${ATTRAPPE}/scry/`, '-e', `SC_YGO=http://host.docker.internal:${ATTRAPPE}/ygo/`,
  '-v', `${path.resolve(HIER, '../../../supabase/functions')}:/home/deno/functions:ro`, '-p', `127.0.0.1:${FN_PORT}:9000`,
  'public.ecr.aws/supabase/edge-runtime:v1.80.0', 'start', '--main-service', '/home/deno/functions/sc-prices', '-p', '9000']);
for (let i = 0; i < 60; i++) { const ok = await fetch(FN, { method: 'OPTIONS' }).then(r => r.ok, () => false); if (ok) break; await warte(500); }

// ------------------------------------------------------------ Seite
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
}).listen(5584);

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
const token = async (wer) => (await (await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: wer + '@skeison.test', password: PW }) })).json()).access_token;
const rufe = (body, headers) => fetch(FN, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body) })
  .then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));

try {
  aufraeumen();
  // Eric: Pokemon (Reverse), zwei Magic, ein Yu-Gi-Oh!, alle ohne Richtwert; Cara: eine eigene Pokemon-Karte
  sql(`insert into public.sc_cards (id, owner, category, source, ref, lang, name, number, variant) values
    ('${K(1)}', ${id('Eric')}, 'pokemon', 'tcgdex', 'zz-poke-1', 'de', 'Testmon', '1', 'reverse'),
    ('${K(2)}', ${id('Eric')}, 'magic', 'scryfall', 'zz-scry-1', 'de', 'Llanowar-Elfen', '168', 'normal'),
    ('${K(3)}', ${id('Eric')}, 'magic', 'scryfall', 'zz-scry-2', 'en', 'Shock', '1', 'normal'),
    ('${K(4)}', ${id('Eric')}, 'yugioh', 'ygoprodeck', '99999901', 'de', 'Testdrache', 'TST-DE001', 'normal'),
    ('${K(5)}', ${id('Cara')}, 'pokemon', 'tcgdex', 'zz-poke-cara', 'de', 'Caramon', '2', 'normal')`);

  // ---------------------------------------------- 1. Seite fragt nach, Server holt und speichert
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'de-DE' });
  const anfragen = [];
  await ctx.route('**/functions/v1/sc-prices', async r => {
    const q = r.request();
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }, body: 'ok' });
    anfragen.push(JSON.parse(q.postData() || '{}'));
    const h = Object.assign({}, q.headers()); delete h.host; delete h['content-length'];
    const a = await fetch(FN, { method: 'POST', headers: h, body: q.postData() });
    r.fulfill({ status: a.status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }, body: await a.text() });
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => { console.log('Seitenfehler: ' + e.message); fehler++; });
  await p.goto('http://localhost:5584/games/');
  await p.fill('#em', 'eric@skeison.test'); await p.fill('#pw', PW);
  await p.click('#login button[type=submit]');
  await p.waitForSelector('#startForm, .meet-bar');
  await p.click('#tabs [data-v="sammlung"]');
  await p.waitForSelector('.sc-shelf', { timeout: 20000 });
  await p.waitForFunction(() => /Stand/.test((document.querySelector('.sc-tab.on') || {}).textContent || '') || /Stand/.test((document.querySelector('.sc-sum') || {}).textContent || ''), null, { timeout: 30000 }).catch(() => {});
  pruefe(anfragen.length >= 1 && anfragen[0].cards && anfragen[0].cards.length === 4, 'Seite fragt fuer 4 eigene Karten ohne Richtwert beim Server nach');
  const stand = sql(`select string_agg(ref || '=' || coalesce(eur::text, 'leer') || '@' || fetched_on, ' ' order by ref) from public.sc_prices where ref like 'zz-%' or ref = '99999901'`);
  pruefe(stand === `99999901=0.12@${heute} zz-poke-1=3.20@${heute} zz-scry-1=0.25@${heute} zz-scry-2=2.00@${heute}`, 'Server hat die Richtwerte gespeichert (Reverse = Holo-Trend, deutscher Magic-Druck -> englischer): ' + stand);
  pruefe(!/zz-poke-cara/.test(stand), 'Caras Karte nicht mit abgerufen');
  const scry = abrufe.filter(a => a.url.startsWith('/scry/'));
  pruefe(scry.length === 3 && scry.every((a, i) => i === 0 || a.at - scry[i - 1].at >= 50), 'Scryfall: 3 Abrufe mit mindestens 50 ms Abstand (Scryfall verlangt 50-100 ms; Function wartet 110 ms, der erste Abruf kommt durch Verbindungsaufbau spaeter an): ' + scry.map((a, i) => i ? a.at - scry[i - 1].at : 0).join(','));
  pruefe(abrufe.every(a => /SkeisonGames/.test(a.ua)), 'Kartendienste sehen einen eigenen User-Agent');
  // Anzeige
  await p.click('[data-sc-cat="pokemon"]'); await warte(600);
  const sum = await p.textContent('.sc-sum');
  const datum = new Date(heute + 'T12:00:00').toLocaleDateString('de-DE');
  pruefe(sum.includes('3,20') && sum.includes('Richtwert, Stand ' + datum), 'Vitrine: Wert mit "Richtwert, Stand ' + datum + '"');
  await p.click('[data-sc-card]'); await p.waitForSelector('dialog[open] .sc-facts'); await warte(400);
  const facts = await p.textContent('dialog[open] .sc-facts');
  pruefe(/Richtwert, Stand/.test(facts) && /einmal im Monat/.test(await p.textContent('dialog[open] .sc-rwnote')), 'Karte: Preis mit "Richtwert, Stand", Hinweis "einmal im Monat"');
  // eigener Preis: nur diese Sammlung
  await p.fill('#scPrice', '5,50'); await p.click('dialog[open] [data-submit]'); await p.waitForFunction(() => !document.getElementById('dlg').open); await warte(500);
  pruefe(sql(`select manual_price from public.sc_cards where id = '${K(1)}'`) === '5.50' && sql(`select eur from public.sc_prices where ref = 'zz-poke-1'`) === '3.20', 'eigener Preis 5,50 gespeichert, gemeinsamer Richtwert bleibt 3,20');
  await p.click('[data-sc-card]'); await p.waitForSelector('dialog[open] .sc-facts'); await warte(400);
  const f2 = await p.textContent('dialog[open] .sc-facts');
  pruefe(/5,50/.test(f2) && /eigener Preis/.test(f2) && /3,20/.test(f2),'Karte zeigt eigenen Preis und daneben den Richtwert');
  await p.keyboard.press('Escape'); await warte(300);
  await ctx.close();

  // ---------------------------------------------- 2. Anfrage direkt: frisch, fremd, abgemeldet
  const eric = await token('eric'), vorher = abrufe.length;
  const alle = [{ source: 'tcgdex', ref: 'zz-poke-1', variant: 'reverse' }, { source: 'tcgdex', ref: 'zz-poke-cara', variant: 'normal' }];
  const r2 = await rufe({ cards: alle }, { Authorization: 'Bearer ' + eric, apikey: KEY });
  pruefe(r2.status === 200 && r2.body.prices.length === 0 && abrufe.length === vorher, 'zweite Anfrage: Richtwert frisch, fremde Karte abgelehnt, kein Abruf bei den Diensten');
  const r3 = await rufe({ cards: alle }, { apikey: KEY });
  pruefe(r3.status === 401, 'ohne Anmeldung: 401');
  const r4 = await rufe({ cards: alle }, { Authorization: 'Bearer ' + KEY, apikey: KEY });
  pruefe(r4.status === 401, 'nur mit dem oeffentlichen Schluessel: 401');

  // ---------------------------------------------- 3. Monatslauf (nur wenn sonst keine Karten in Sammlungen liegen: der Lauf
  // wuerde sonst echte Richtwerte aus der Attrappe ueberschreiben)
  const fremd = sql(`select count(*) from public.sc_cards where id::text not like 'eeee0000-%'`);
  if (fremd !== '0') throw new Error(`Monatslauf uebersprungen: ${fremd} andere Karten in Sammlungen`);
  sql(`insert into public.sc_cards (id, owner, category, source, ref, lang, name, number, variant) values ('${K(6)}', ${id('Cara')}, 'pokemon', 'tcgdex', 'zz-poke-alt', 'de', 'Altmon', '3', 'normal')`);
  sql(`insert into public.sc_prices (source, ref, variant, eur, fetched_on) values ('tcgdex', 'zz-poke-alt', 'normal', 1, current_date - 40)`);
  const r5 = await rufe({ mode: 'monat', wait: true }, { 'x-webhook-secret': 'falsch' });
  pruefe(r5.status === 403, 'Monatslauf mit falschem Geheimnis: 403');
  const geheim = sql(`select value from public.app_config where key = 'sc_price_secret'`);
  const r6 = await rufe({ mode: 'monat', wait: true }, { 'x-webhook-secret': geheim });
  pruefe(r6.status === 200 && r6.body.done >= 2, 'Monatslauf arbeitet die Warteschlange ab: ' + JSON.stringify(r6.body));
  pruefe(sql(`select eur || '@' || fetched_on from public.sc_prices where ref = 'zz-poke-alt'`) === '4.40@' + heute, 'Richtwert aelter als ein Monat erneuert (4,40, Stand heute)');
  pruefe(sql(`select eur || '@' || fetched_on from public.sc_prices where ref = 'zz-poke-cara'`) === '9.00@' + heute, 'Caras Karte ohne Richtwert im Monatslauf geholt');
  const r7 = await rufe({ mode: 'monat', wait: true }, { 'x-webhook-secret': geheim });
  pruefe(r7.status === 200 && !(r7.body.done > 0 && abrufe.some(a => a.url.includes('zz-poke-alt') && a.at > Date.now() - 2000)), 'zweiter Monatslauf: nichts mehr zu tun fuer die Testkarten');
} catch (e) {
  console.log('FEHLER Abbruch: ' + (e.stack || e)); fehler++;
} finally {
  try { aufraeumen(); } catch (e) { console.log('Aufraeumen: ' + e.message); }
  try { docker(['rm', '-f', BOX]); } catch (e) { /* schon weg */ }
  await browser.close(); srv.close(); attrappe.close();
}
console.log(fehler ? `${fehler} Fehler` : 'Alle Pruefungen bestanden.');
process.exit(fehler ? 1 : 0);
