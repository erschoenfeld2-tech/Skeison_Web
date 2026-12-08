// Skeison Games Phase 3 (Reiter Sammlung) gegen die LOKALE Supabase pruefen (NUR lokal).
//   node games-sammlung-lokal.mjs <publishable-key> [bilder-ordner]
// Voraussetzungen wie games-lokal.mjs, dazu supabase/spiele_sammlung.sql. Braucht Netz zu TCGdex, Scryfall und YGOPRODeck.
// Die Edge Function sc-ref-image muss erreichbar sein: SC_FN=http://127.0.0.1:54399/ (eigener Edge-Runtime-Container,
// siehe README) oder ueber die lokale Supabase (Standard: <lokal>/functions/v1/sc-ref-image).
// Kamera: Edge bekommt ein kuenstliches Kamerabild (Y4M, 1920 x 1080 wie eine Handykamera) mit einer echten Kartenabbildung auf einem Tisch, leicht gedreht
// und verrauscht. Ablauf: Eric scannt eine Pokemon-Karte (Abzeichen "Gescannt"), sucht eine Magic- und eine Yu-Gi-Oh!-Karte
// von Hand (kein Abzeichen), zaehlt Energie, traegt eine Uno-Karte mit Foto ein, stellt Sichtbarkeit um. Cara (Freundin)
// sieht freigegebene Vitrinen, das Foto ueber einen signierten Link und meldet eine Karte; Anna (Bekannte) sieht nichts.
// Am Ende werden Erics Karten, Fotos, Energie, Vitrinen und Caras Meldungen wieder geloescht.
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
if (!KEY) { console.error('Aufruf: node games-sammlung-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = 'lokal-test-1';
const FN = process.env.SC_FN || null;
const KARTE = 'https://assets.tcgdex.net/de/sv/sv01/081/high.png';      // Miraidon-ex, 081/198

const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'skeison-games-'));
fs.cpSync(path.join(HIER, '../../../site'), ziel, { recursive: true });
const ersetze = (d, fn) => { const f = path.join(ziel, d); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
ersetze('wunschliste/api.js', s => s.split(ECHT).join(LOKAL).replace(/KEY = '[^']+'/, `KEY = '${KEY}'`));
ersetze('games/index.html', s => s.split(ECHT).join(LOKAL));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.gz': 'application/gzip' };
const srv = http.createServer((req, res) => {
  let f = path.join(ziel, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(5583);
const BASIS = 'http://localhost:5583/games/';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const bild = async (p, n, full) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!full }); };
const psql = (args, input) => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', ...args], { encoding: 'utf8', input }).trim();
const sql = q => psql(['-tA', '-c', q]);
const id = n => `(select id from auth.users where email = lower('${n}') || '@skeison.test')`; // ueber die feste Test-Adresse, Wegwerf-Konten anderer Tests heissen gleich
const ERIC = sql(`select ${id('Eric')}`);
const fotos = () => sql(`select name from storage.objects where bucket_id = 'sc-photos' and name like '${ERIC}/%'`).split('\n').filter(Boolean);
const aufraeumen = () => sql(`delete from public.sc_reports where card_owner = '${ERIC}'; delete from public.sc_cards where owner = '${ERIC}';
  delete from public.sc_energy where owner = '${ERIC}'; delete from public.sc_showcases where owner = '${ERIC}';`);

// ------------------------------------------------------------ Kamerabild bauen (Y4M, 1920 x 1080, ein Bild)
const vorbereitung = await chromium.launch({ channel: 'msedge' });
const vp = await vorbereitung.newPage();
const roh = await (await fetch(KARTE)).arrayBuffer();
const datenUrl = 'data:image/png;base64,' + Buffer.from(roh).toString('base64');
await vp.goto('about:blank');
const rahmen = await vp.evaluate(async d => {
  const img = await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = d; });
  const v = document.createElement('canvas'); v.width = 1920; v.height = 1080; const x = v.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1920, 1080); g.addColorStop(0, '#6b5236'); g.addColorStop(1, '#4a3826'); x.fillStyle = g; x.fillRect(0, 0, 1920, 1080);
  const h = 1080 * 0.78 * 0.98, w = h * 63 / 88;
  x.save(); x.translate(968, 535); x.rotate(1.2 * Math.PI / 180); x.filter = 'brightness(0.93) contrast(1.05)'; x.drawImage(img, -w / 2, -h / 2, w, h); x.restore();
  const id = x.getImageData(0, 0, 1920, 1080);
  // Rauschen mit festem Startwert, damit jeder Lauf dasselbe Kamerabild bekommt (die Trefferquote ueber viele
  // zufaellige Bilder steht im Bericht; hier geht es um den Ablauf)
  let seed = 20261207; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < id.data.length; i += 4) { const n = (rnd() - 0.5) * 10; id.data[i] += n; id.data[i + 1] += n; id.data[i + 2] += n; }
  return Array.from(id.data);
}, datenUrl);
// Uno-Foto (eigene Zeichnung, keine Marke)
const unoPng = await vp.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 315; c.height = 440; const x = c.getContext('2d');
  x.fillStyle = '#111'; x.fillRect(0, 0, 315, 440); x.fillStyle = '#d33'; x.beginPath(); x.ellipse(157, 220, 110, 170, 0.5, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.font = 'bold 120px sans-serif'; x.textAlign = 'center'; x.fillText('7', 157, 262); return c.toDataURL('image/png');
});
await vorbereitung.close();
const W = 1920, H = 1080, y = Buffer.alloc(W * H), u = Buffer.alloc(W * H / 4), v = Buffer.alloc(W * H / 4);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const k = (j * W + i) * 4, r = rahmen[k], g = rahmen[k + 1], b = rahmen[k + 2];
  y[j * W + i] = Math.max(0, Math.min(255, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
  if (!(j & 1) && !(i & 1)) { const q = (j / 2) * (W / 2) + i / 2; u[q] = Math.max(0, Math.min(255, Math.round(128 - 0.168736 * r - 0.331264 * g + 0.5 * b))); v[q] = Math.max(0, Math.min(255, Math.round(128 + 0.5 * r - 0.418688 * g - 0.081312 * b))); }
}
const kamera = path.join(ziel, 'kamera.y4m');
fs.writeFileSync(kamera, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F15:1 Ip A1:1 C420jpeg\nFRAME\n`), y, u, v]));
const unoDatei = path.join(ziel, 'uno.png'); fs.writeFileSync(unoDatei, Buffer.from(unoPng.split(',')[1], 'base64'));

const browser = await chromium.launch({ channel: 'msedge', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + kamera] });
async function kontext(opts) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: BILDER ? 2 : 1, locale: 'de-DE' }, opts || {}));
  if (FN) await ctx.route('**/functions/v1/sc-ref-image', async r => {
    const q = r.request();
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }, body: 'ok' });
    const h = Object.assign({}, q.headers()); delete h.host; delete h['content-length'];
    const a = await fetch(FN, { method: q.method(), headers: h, body: q.postData() });
    r.fulfill({ status: a.status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }, body: await a.text() });
  });
  // Richtwerte holt der Server (sc-prices, eigener Test games-preise-lokal.mjs); hier eine feste Antwort
  await ctx.route('**/functions/v1/sc-prices', async r => {
    const q = r.request();
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }, body: 'ok' });
    const cards = JSON.parse(q.postData() || '{}').cards || [];
    preisAnfragen.push(cards.map(c => c.ref).join(','));
    r.fulfill({ status: 200, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ prices: cards.map(c => ({ source: c.source, ref: c.ref, variant: c.variant, eur: 2.5, fetched_on: new Date().toISOString().slice(0, 10) })) }) });
  });
  return ctx;
}
const preisAnfragen = [];
async function anmelden(ctx, wer) {
  const p = await ctx.newPage();
  p.on('pageerror', e => { console.log('Seitenfehler: ' + e.message); fehler++; });
  await p.goto(BASIS);
  await p.fill('#em', wer + '@skeison.test'); await p.fill('#pw', PW);
  await p.click('#login button[type=submit]');
  await p.waitForSelector('#startForm, .meet-bar');
  await p.click('#tabs [data-v="sammlung"]');
  await p.waitForSelector('.sc-shelf, .sc .empty', { timeout: 20000 });
  return p;
}
const toast = async (p, re) => { await p.waitForFunction(r => new RegExp(r).test(document.getElementById('toastText').textContent) && document.getElementById('toast').classList.contains('show'), re.source, { timeout: 30000 }); };
const zu = async p => { await p.waitForFunction(() => !document.getElementById('dlg').open); await warte(450); };
const vitrine = async (p, k) => { await p.click('[data-sc-cat="' + k + '"]'); await p.waitForSelector('[data-sc-cat="' + k + '"].on'); };
const fotosWeg = async p => { const f = fotos(); if (f.length) await p.evaluate(x => Api.removeFiles('sc-photos', x), f); };

try {
  aufraeumen();
  // ------------------------------------------------------------ Eric, Desktop
  const ctx = await kontext();
  const p = await anmelden(ctx, 'eric');
  await fotosWeg(p);
  await p.reload(); await p.click('#tabs [data-v="sammlung"]'); await p.waitForSelector('.sc-shelf');
  pruefe(await p.$$eval('.sc-tab', b => b.length) === 4, 'Vier Vitrinen: Pokémon, Magic, Yu-Gi-Oh!, Uno & Sonstige');
  pruefe(await p.$$eval('.sc-chip', b => b.length) >= 3, 'Personen-Leiste: Meine + verbundene Personen');
  pruefe((await p.textContent('.sc-fan')).includes('inoffizielles Fan-Projekt'), 'Fan-Hinweis unter der Sammlung');
  pruefe(await p.$$eval('.sc-energy tbody tr', r => r.length) === 10, 'Energie-Zaehler: 10 eigene Typen');
  pruefe(await p.$$eval('.sc-energy thead th', t => t.map(x => x.textContent).join('|')) === 'Typ|Normal|Holo-Reverse|Spezial', 'Energie nach Seltenheit: Normal, Holo-Reverse, Spezial');
  await bild(p, '01-sammlung-leer', true);

  // Scan mit (kuenstlicher) Kamera
  await p.click('[data-sc-scan]');
  await p.waitForSelector('#scShoot:not([disabled])', { timeout: 20000 });
  await p.waitForFunction(() => document.getElementById('scVideo').videoWidth > 0);
  await warte(800);
  await bild(p, '02-scan-kamera');
  await p.click('#scShoot');
  await p.waitForFunction(() => { const s = document.getElementById('scStat'); return s && !/Lese Nummer|Prüfe ähnliche/.test(s.textContent); }, null, { timeout: 90000 });
  const erkannt = await p.textContent('#scStat');
  pruefe(/Erkannt: \d+\/\d+/.test(erkannt), 'Texterkennung liest eine Kartennummer: ' + erkannt.trim());
  const kand = await p.$$eval('#scRes .sc-cand b', b => b.map(x => x.textContent));
  pruefe(kand[0] === 'Miraidon-ex', 'Richtige Karte steht vorn (nach Bildaehnlichkeit sortiert): ' + kand.join(', '));
  await bild(p, '03-scan-vorschlaege');
  await p.click('#scRes .sc-cand:has-text("Miraidon-ex")');
  await p.waitForSelector('.sc-pair', { timeout: 60000 });
  const notiz = await p.textContent('#dlgBody');
  pruefe(/Gescannt/.test(notiz) && /Bildvergleich \d+ %/.test(notiz), 'Bildvergleich ueber der Schwelle: ' + (notiz.match(/Bildvergleich \d+ %/) || [''])[0]);
  pruefe(await p.$eval('#scKeep', x => x.checked && x.disabled), 'Foto ist fuer das Abzeichen Pflicht');
  await bild(p, '04-scan-bestaetigen');
  await p.click('#dlgFoot [data-submit]');
  await toast(p, /Gescannt und in die Vitrine/); await zu(p);
  const k1 = JSON.parse(sql(`select row_to_json(c) from public.sc_cards c where owner = '${ERIC}' and ref = 'sv01-081'`) || 'null');
  pruefe(k1 && k1.scanned && k1.scan_score >= 0.8 && k1.photo_path === ERIC + '/' + k1.id + '.jpg', 'Karte gespeichert: gescannt, Bildvergleich ' + (k1 && k1.scan_score) + ', Foto im privaten Bucket');
  pruefe(fotos().length === 1, 'Foto liegt in sc-photos');
  pruefe(await p.$$eval('.sc-grid .sc-card .sc-scanned', b => b.length) === 1, 'Kachel mit Abzeichen "Gescannt"');
  // Richtwert: die Seite fragt den Server (sc-prices) und schreibt selbst nichts mehr in sc_prices
  await p.waitForFunction(() => !/–/.test((document.querySelector('.sc-grid .sc-p') || {}).textContent || '–'), null, { timeout: 30000 }).catch(() => {});
  pruefe(preisAnfragen.some(x => x.includes('sv01-081')), 'Seite fragt den Richtwert der neuen Karte beim Server an');
  pruefe(sql(`select count(*) from public.sc_prices where ref = 'sv01-081' and fetched_on = current_date and eur = 2.5`) === '0', 'Seite schreibt keinen Richtwert selbst');
  pruefe(/Richtwert, Stand/.test(await p.textContent('.sc-sum')), 'Gesamtwert der Vitrine mit "Richtwert, Stand ..."');

  // 3D-Karte: ziehen dreht, Tippen zeigt die eigene Rueckseite
  await p.click('.sc-grid .sc-card');
  await p.waitForSelector('.sc3d');
  const box = await p.$eval('.sc3d', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await p.mouse.move(box.x, box.y); await p.mouse.down(); await p.mouse.move(box.x + 50, box.y - 20, { steps: 6 });
  const gedreht = await p.$eval('.sc3d-in', e => e.style.transform);
  pruefe(/rotateY\((?!0\.00)/.test(gedreht), '3D-Karte folgt dem Finger: ' + gedreht);
  await bild(p, '05-3d-gedreht');
  await p.mouse.up(); await warte(500);
  await p.mouse.click(box.x, box.y); await warte(600);
  pruefe(/rotateY\(180/.test(await p.$eval('.sc3d-in', e => e.style.transform)), 'Tippen dreht die Karte um');
  pruefe(await p.$eval('.sc3d-b', e => /Skeison/.test(e.textContent)), 'Rueckseite ist das eigene Skeison-Motiv');
  await bild(p, '06-3d-rueckseite');
  pruefe(/Kein Echtheitsnachweis/.test(await p.textContent('#dlgBody')), 'Abzeichen-Text verspricht keine Echtheit');
  pruefe(await p.$('.sc3d-glare') !== null, 'Glanz ueber dem Pokémon-Bild');
  await p.fill('#scQty', '2'); await p.check('#scFav'); await p.selectOption('#scVar', 'holo');
  await p.click('#dlgFoot [data-submit]'); await toast(p, /Gespeichert/); await zu(p);
  pruefe(await p.$$eval('.sc-favs .sc-card', b => b.length) === 1, 'Lieblingskarte steht oben');
  pruefe(sql(`select qty || variant || favorite from public.sc_cards where owner = '${ERIC}' and ref = 'sv01-081'`) === '2holotrue', 'Anzahl, Variante, Favorit gespeichert');
  pruefe(sql(`select scanned from public.sc_cards where owner = '${ERIC}' and ref = 'sv01-081'`) === 't', 'Abzeichen bleibt bei Variantenwechsel');

  // Energie zaehlen
  await p.click('[data-sc-e="fire|normal|1"]'); await p.click('[data-sc-e="fire|normal|1"]'); await p.click('[data-sc-e="water|special|1"]');
  await p.waitForFunction(() => document.querySelector('[data-sc-e="fire|normal|1"]').parentNode.querySelector('b').textContent === '2');
  await warte(1200);
  pruefe(sql(`select string_agg(etype || ':' || rarity || ':' || count, ',' order by etype) from public.sc_energy where owner = '${ERIC}'`) === 'fire:normal:2,water:special:1', 'Energie-Zaehler in der Datenbank');
  await bild(p, '07-pokemon-vitrine', true);

  // Magic von Hand (Scryfall, ohne Abzeichen, ohne Glanz, mit Illustrator)
  await vitrine(p, 'magic');
  await p.click('[data-sc-search]');
  await p.fill('#scQ', 'DOM 168'); await p.click('#scGo');
  await p.waitForSelector('#scOut .sc-cand', { timeout: 30000 });
  await p.click('#scOut .sc-cand >> nth=0');
  await p.waitForSelector('.sc-one');
  await p.click('#dlgFoot [data-submit]'); await toast(p, /In die Vitrine/); await zu(p);
  const k2 = JSON.parse(sql(`select row_to_json(c) from public.sc_cards c where owner = '${ERIC}' and category = 'magic'`) || 'null');
  pruefe(k2 && !k2.scanned && k2.source === 'scryfall' && /^https:\/\/cards\.scryfall\.io\//.test(k2.image_url) && k2.artist, 'Magic von Hand: ' + (k2 && k2.name) + ', kein Abzeichen, Illustrator ' + (k2 && k2.artist));
  pruefe((await p.textContent('.sc-shelf')).includes('Fan Content Policy'), 'Magic-Vitrine zeigt den Pflichttext der Fan Content Policy');
  await p.click('.sc-grid .sc-card'); await p.waitForSelector('.sc3d');
  pruefe(await p.$('.sc3d-glare') === null, 'Kein Glanz ueber Scryfall-Bildern');
  pruefe(/Illustration/.test(await p.textContent('.sc-facts')), 'Illustrator steht bei der Karte');
  await p.click('#dlgFoot [data-close]'); await zu(p);

  // Yu-Gi-Oh! von Hand ueber den Code (Bild ueber sc-ref-image selbst gespeichert)
  await vitrine(p, 'yugioh');
  await p.click('[data-sc-search]');
  await p.fill('#scQ', 'LOB-DE001'); await p.click('#scGo');
  await p.waitForSelector('#scOut .sc-cand', { timeout: 30000 });
  await p.click('#scOut .sc-cand >> nth=0');
  await p.waitForSelector('.sc-one', { timeout: 30000 });
  await p.click('#dlgFoot [data-submit]'); await toast(p, /In die Vitrine/); await zu(p);
  const k3 = JSON.parse(sql(`select row_to_json(c) from public.sc_cards c where owner = '${ERIC}' and category = 'yugioh'`) || 'null');
  pruefe(k3 && k3.image_url === 'sc-ref:ygo/' + k3.ref + '.jpg', 'Yu-Gi-Oh!: Bild selbst gespeichert (' + (k3 && k3.image_url) + ')');
  await p.waitForFunction(() => { const i = document.querySelector('.sc-grid .sc-img img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 15000 }).catch(() => {});
  pruefe(await p.$eval('.sc-grid .sc-img img', i => i.naturalWidth > 0 && /\/storage\/v1\/object\/public\/sc-ref\/ygo\//.test(i.src)), 'Bild kommt aus dem eigenen Bucket, nicht von YGOPRODeck');

  // Uno & Sonstige: Foto und Name, eigener Preis
  await vitrine(p, 'other');
  await p.click('[data-sc-manual]');
  await p.fill('#scName', 'Uno Rot 7'); await p.fill('#scSet', 'Uno'); await p.setInputFiles('#scFile', unoDatei);
  await p.waitForSelector('#scPrev img'); await p.fill('#scPrice', '0,5'); await p.fill('#scQty', '3');
  await p.click('#dlgFoot [data-submit]'); await toast(p, /In die Vitrine/); await zu(p);
  pruefe(sql(`select name || '|' || manual_price || '|' || qty || '|' || (photo_path is not null) || '|' || scanned from public.sc_cards where owner = '${ERIC}' and category = 'other'`) === 'Uno Rot 7|0.50|3|true|false', 'Uno-Karte mit Foto, Preis und Anzahl, ohne Abzeichen');
  pruefe((await p.textContent('.sc-sum')).includes('1,50'), 'Wert der Vitrine: 3 × 0,50 €');
  await bild(p, '08-uno-vitrine', true);

  // Sichtbarkeit: Pokémon nur ich
  await vitrine(p, 'pokemon');
  await p.selectOption('[data-sc-vis]', 'me'); await toast(p, /Nur ich/);
  pruefe(sql(`select visibility from public.sc_showcases where owner = '${ERIC}' and category = 'pokemon'`) === 'me', 'Vitrine Pokémon: nur ich');

  // ------------------------------------------------------------ Cara (Freundin)
  const ctx2 = await kontext();
  const c = await anmelden(ctx2, 'cara');
  await c.click('[data-sc-owner="' + ERIC + '"]');
  await c.waitForSelector('.sc-shelf');
  pruefe(/nicht freigegeben/.test(await c.textContent('[data-sc-cat="pokemon"]')), 'Cara: Erics Pokémon-Vitrine gesperrt');
  await vitrine(c, 'magic');
  pruefe(await c.$$eval('.sc-grid .sc-card', b => b.length) === 1, 'Cara: Erics Magic-Vitrine sichtbar (Freunde)');
  pruefe(await c.$('[data-sc-search]') === null && await c.$('[data-sc-vis]') === null, 'Cara: fremde Vitrine ohne Bearbeiten');
  await c.click('.sc-grid .sc-card'); await c.waitForSelector('#scReport');
  await c.click('#scReport'); await c.fill('#scWhy', 'Test: Foto passt nicht'); await c.click('#dlgFoot [data-submit]');
  await toast(c, /Meldung ist eingegangen/); await zu(c);
  pruefe(sql(`select count(*) from public.sc_reports where reporter = ${id('Cara')} and card_owner = '${ERIC}'`) === '1', 'Cara meldet eine Karte (sc_reports)');
  // Pokémon wieder fuer Freunde: Foto ueber signierten Link
  sql(`update public.sc_showcases set visibility = 'friends' where owner = '${ERIC}' and category = 'pokemon'`);
  await c.reload(); await c.click('#tabs [data-v="sammlung"]'); await c.click('[data-sc-owner="' + ERIC + '"]'); await c.waitForSelector('.sc-shelf');
  await vitrine(c, 'pokemon');
  await c.click('.sc-grid .sc-card'); await c.waitForSelector('[data-sc-photo]');
  await c.click('[data-sc-photo]');
  await c.waitForFunction(() => { const i = document.querySelector('.sc3d-f img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 15000 }).catch(() => {});
  pruefe(await c.$eval('.sc3d-f img', i => i.naturalWidth > 0 && /\/storage\/v1\/object\/sign\/sc-photos\//.test(i.src)), 'Cara sieht Erics Foto nur ueber einen signierten Link');
  await bild(c, '09-cara-foto');
  await c.click('#dlgFoot [data-close]'); await zu(c);
  const pub = await c.evaluate(async p => (await fetch(p)).status, LOKAL + '/storage/v1/object/public/sc-photos/' + fotos()[0]);
  pruefe(pub >= 400, 'Foto ist nicht oeffentlich abrufbar (HTTP ' + pub + ')');

  // ------------------------------------------------------------ Anna (Bekannte): Freunde-Vitrinen bleiben zu
  const ctx3 = await kontext();
  const a = await anmelden(ctx3, 'anna');
  await a.click('[data-sc-owner="' + ERIC + '"]'); await a.waitForSelector('.sc-shelf');
  pruefe(/nicht freigegeben/.test(await a.textContent('[data-sc-cat="magic"]')) && /nicht freigegeben/.test(await a.textContent('[data-sc-cat="pokemon"]')), 'Anna (Bekannte): Freunde-Vitrinen gesperrt');
  sql(`insert into public.sc_showcases (owner, category, visibility) values ('${ERIC}', 'other', 'circle') on conflict (owner, category) do update set visibility = 'circle'`);
  await a.reload(); await a.click('#tabs [data-v="sammlung"]'); await a.click('[data-sc-owner="' + ERIC + '"]'); await a.waitForSelector('.sc-shelf');
  await vitrine(a, 'other');
  await a.waitForSelector('.sc-grid .sc-card', { timeout: 10000 }).catch(() => {});
  pruefe(await a.$$eval('.sc-grid .sc-card', b => b.length) === 1, 'Anna: Vitrine "Freunde und Bekannte" sichtbar');

  // ------------------------------------------------------------ Handy-Ansicht und offline
  const ctx4 = await kontext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const m = await anmelden(ctx4, 'eric');
  pruefe(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Handy: nichts ragt seitlich heraus');
  await bild(m, '10-handy-pokemon', true);
  await m.click('.sc-grid .sc-card'); await m.waitForSelector('.sc3d'); await warte(400);
  await bild(m, '11-handy-3d');
  await m.click('#dlgFoot [data-close]'); await zu(m);
  await ctx4.route('**/rest/v1/rpc/sc_collection', r => r.abort());
  await m.reload(); await m.click('#tabs [data-v="sammlung"]');
  await m.waitForSelector('.sc-shelf', { timeout: 15000 });
  pruefe(await m.$$eval('.sc-grid .sc-card', b => b.length) === 1 && await m.$('.sc-off') !== null, 'Offline: letzter Stand aus dem Speicher');

  // Impressum
  const im = await ctx.newPage(); await im.goto(BASIS.replace('/games/', '/impressum/'));
  const it = await im.textContent('main');
  pruefe(it.includes('inoffizielles Fan-Projekt') && it.includes('Fan Content Policy'), 'Impressum: Fan-Hinweis und Wizards-Pflichttext');
  const letzte = await im.$$eval('main section, main > div, main article', s => (s[s.length - 1] || {}).textContent || '');
  pruefe(/Kontakt|E-Mail|@/.test(letzte), 'Impressum: Kontakt bleibt der letzte Punkt');

  // Aufraeumen ueber die Seite (Fotos) und die Datenbank
  await fotosWeg(p);
  pruefe(fotos().length === 0, 'Fotos wieder geloescht');
} catch (e) {
  console.log('FEHLER Abbruch: ' + (e && e.stack || e)); fehler++;
} finally {
  try { aufraeumen(); } catch (e) { console.log('Aufraeumen: ' + e.message); }
  await browser.close(); srv.close();
}
console.log(fehler ? fehler + ' Fehler' : 'Alles in Ordnung');
process.exit(fehler ? 1 : 0);
