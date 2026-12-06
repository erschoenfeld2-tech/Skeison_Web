// Kategorie-Auswahl im Wunsch-Dialog gegen die LOKALE Supabase pruefen (NUR lokal, wie seite-lokal.mjs).
// Handybreite: Chips sichtbar, Antippen setzt die Kategorie, Vorkategorisierung markiert den passenden Chip.
//   node kategorie-lokal.mjs <anon-key> [bilder-ordner]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
let chromium;
for (const p of [path.join(HIER, '../../test/package.json'), 'C:/Users/HM_2/skeison-dev/hosting/test/package.json']) {
  try { ({ chromium } = createRequire(p)('playwright-core')); break; } catch (e) { /* naechster Ort */ }
}
if (!chromium) throw new Error('playwright-core fehlt: in hosting/test "npm ci --ignore-scripts"');
const KEY = process.argv[2], BILDER = process.argv[3];
if (!KEY) { console.error('Aufruf: node kategorie-lokal.mjs <anon-key> [bilder-ordner]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co';

const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'skeison-kat-'));
fs.cpSync(path.join(HIER, '../../../site'), ziel, { recursive: true });
const ersetze = (datei, fn) => { const f = path.join(ziel, datei); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
ersetze('wunschliste/api.js', s => s.replace(ECHT, LOKAL).replace(/KEY = '[^']+'/, `KEY = '${KEY}'`));
ersetze('wunschliste/index.html', s => s.replace('connect-src ' + ECHT, 'connect-src ' + LOKAL));
for (const d of ['wunschliste/api.js', 'wunschliste/index.html'])
  if (fs.readFileSync(path.join(ziel, d), 'utf8').includes('pumdupjmmvimlxqvuymg')) throw new Error('Echte Adresse noch in ' + d);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const srv = http.createServer((req, res) => {
  let f = path.join(ziel, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(5579, '127.0.0.1');
const SEITE = 'http://127.0.0.1:5579';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'de-DE' });
  await ctx.route(u => !u.href.startsWith(SEITE) && !u.href.startsWith(LOKAL), r => r.abort());
  const p = await ctx.newPage();
  const err = []; p.on('pageerror', e => err.push(e.message));
  await p.goto(SEITE + '/wunschliste/?login');
  await p.locator('#loginForm [name=email]').fill('eric@skeison.test');
  await p.locator('#loginForm [name=password]').fill('lokal-test-1');
  await p.locator('#loginForm [type=submit]').click();
  await p.waitForSelector('#meine', { timeout: 15000 });
  await p.goto(SEITE + '/wunschliste/?liste=00000000-0000-4000-8000-0000000000a1');
  await p.waitForSelector('[data-act="add-item"]', { state: 'attached', timeout: 15000 }); await p.locator('#tabPlus').click();
  await p.waitForSelector('#dlg[open] .cat-pick');
  const n = await p.locator('#dlg .cat-pick .cc').count();
  pruefe(n >= 17, `Chips mit Kategorien sichtbar (${n})`);
  pruefe(!(await p.locator('#dlg datalist#itemCats').count()), 'keine datalist mehr');
  await p.locator('#dlg [name=title]').fill('Laufschuhe für den Winter');
  await p.waitForTimeout(150);
  pruefe((await p.locator('#dlg [name=category]').inputValue()) === 'Schuhe', 'Vorkategorisierung: Schuhe');
  pruefe((await p.locator('#dlg .cat-pick .cc.on').innerText()) === 'Schuhe', 'Chip "Schuhe" markiert');
  await p.locator('#dlg .cat-pick .cc', { hasText: 'Bücher' }).scrollIntoViewIfNeeded();
  await p.locator('#dlg .cat-pick .cc', { hasText: 'Bücher' }).tap();
  pruefe((await p.locator('#dlg [name=category]').inputValue()) === 'Bücher', 'Antippen setzt "Bücher"');
  await p.locator('#dlg [name=category]').scrollIntoViewIfNeeded();
  if (BILDER) await p.screenshot({ path: path.join(BILDER, 'kategorie-handy.png') });
  await p.locator('#dlg .cat-pick .cc.on').tap();
  pruefe((await p.locator('#dlg [name=category]').inputValue()) === '', 'nochmal antippen hebt die Auswahl auf');
  await p.locator('#dlg [name=category]').fill('Eigene Sache');
  pruefe(!(await p.locator('#dlg .cat-pick .cc.on').count()), 'freie Eingabe weiter moeglich');
  pruefe(!err.length, 'keine Skriptfehler ' + err.join('; '));
} finally {
  await browser.close(); srv.close(); fs.rmSync(ziel, { recursive: true, force: true });
}
console.log(fehler ? `${fehler} Fehler` : 'Alles ok');
process.exit(fehler ? 1 : 0);
