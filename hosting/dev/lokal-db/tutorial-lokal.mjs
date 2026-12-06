// Einsteiger-Tutorial der Wunschliste gegen die LOKALE Supabase pruefen (NUR lokal, wie seite-lokal.mjs).
// Legt ueber die Seite neue Konten *@skeison.test an (Handy 375 px und Computer), klickt das Tutorial durch,
// prueft "gesehen", erneutes Oeffnen ueber das Profil und dass ein bestehendes Konto es nicht automatisch sieht.
//   node tutorial-lokal.mjs <anon-key> [bilder-ordner]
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

const KEY = process.argv[2];
const BILDER = process.argv[3];
if (!KEY) { console.error('Aufruf: node tutorial-lokal.mjs <anon-key> [bilder-ordner]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const LOKAL = 'http://127.0.0.1:54321';
const ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co';

// Kopie der Seite mit lokaler Supabase
const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'skeison-tutorial-'));
fs.cpSync(path.join(HIER, '../../../site'), ziel, { recursive: true });
const ersetze = (datei, fn) => { const f = path.join(ziel, datei); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
ersetze('wunschliste/api.js', s => s.replace(ECHT, LOKAL).replace(/KEY = '[^']+'/, `KEY = '${KEY}'`));
ersetze('wunschliste/index.html', s => s.replace('connect-src ' + ECHT, 'connect-src ' + LOKAL));
for (const d of ['wunschliste/api.js', 'wunschliste/index.html'])
  if (fs.readFileSync(path.join(ziel, d), 'utf8').includes('pumdupjmmvimlxqvuymg')) throw new Error('Echte Adresse noch in ' + d);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  let f = path.join(ziel, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(5578, '127.0.0.1');
const SEITE = 'http://127.0.0.1:5578';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const browser = await chromium.launch({ channel: 'msedge', headless: true });

async function neu(viewport, extra = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'de-DE', colorScheme: 'dark', ...extra });
  await ctx.route(u => !u.href.startsWith(SEITE) && !u.href.startsWith(LOKAL), r => r.abort());
  const page = await ctx.newPage();
  page.fehler = [];
  page.on('pageerror', e => page.fehler.push(e.message));
  return page;
}
async function registriere(page, name) {
  const mail = name.toLowerCase() + '-' + Date.now() + '@skeison.test';
  await page.goto(SEITE + '/wunschliste/?registrieren');
  await page.waitForSelector('#registerForm:not([hidden])');
  const f = page.locator('#registerForm');
  await f.locator('[name=name]').fill(name);
  await f.locator('[name=email]').fill(mail);
  await f.locator('[name=password]').fill('lokal-test-1');
  await f.locator('[name=password2]').fill('lokal-test-1');
  await f.locator('[type=submit]').click();
  return mail;
}
const schritt = async page => (await page.locator('.tut-step').textContent()).trim();

async function durchklicken(page, praefix) {
  await page.waitForSelector('.tut-card', { timeout: 15000 });
  const titel = [];
  for (let i = 1; i <= 7; i++) {
    await page.waitForTimeout(650);   // Scrollen und Einblenden abwarten
    const t = await page.locator('#tutTitle').innerText();
    titel.push(t);
    const ziel = await page.locator('.tut.has-target').count();
    // Fenster vollstaendig im Bild?
    const r = await page.locator('.tut-card').boundingBox(), vp = page.viewportSize();
    pruefe(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= vp.width + 1 && r.y + r.height <= vp.height + 1, `${praefix} Schritt ${i} "${t}" im Bild${ziel ? ' (mit Spotlight)' : ''}`);
    if (ziel) {
      const lo = await page.locator('.tut-hole').boundingBox();
      pruefe(lo && (r.y >= lo.y + lo.height - 1 || r.y + r.height <= lo.y + 1), `${praefix} Schritt ${i}: Fenster ueberdeckt das hervorgehobene Element nicht`);
    }
    if (BILDER) await page.screenshot({ path: path.join(BILDER, `${praefix}-${i}.png`) });
    if (i < 7) await page.locator('[data-tut="next"]').click();
  }
  pruefe((await page.locator('[data-tut="next"]').innerText()).includes('Los geht'), praefix + ' letzter Knopf "Los geht\'s"');
  return titel;
}

try {
  // 1) Handy: neues Konto -> Tutorial erscheint
  const h = await neu({ width: 375, height: 812 }, { isMobile: true, hasTouch: true });
  await registriere(h, 'Tina');
  const titel = await durchklicken(h, 'handy');
  console.log('Schritte:', titel.join(' | '));
  // Zurueck und Punkte
  await h.locator('[data-tut="back"]').click(); await h.waitForTimeout(300);
  pruefe((await schritt(h)) === 'Schritt 6 von 7', 'Zurueck geht einen Schritt zurueck');
  await h.locator('.tut-dots button').nth(1).click(); await h.waitForTimeout(300);
  pruefe((await schritt(h)) === 'Schritt 2 von 7', 'Punkt springt zu Schritt 2');
  await h.locator('.tut-dots button').nth(6).click(); await h.waitForTimeout(300);
  await h.locator('[data-tut="next"]').click(); await h.waitForTimeout(300);
  pruefe(!(await h.locator('.tut').count()), '"Los geht\'s" schliesst das Tutorial');
  const uid = await h.evaluate(() => JSON.parse(localStorage.getItem('wl-session')).user.id);
  pruefe(await h.evaluate(u => !!localStorage.getItem('wl-tutorial-seen:' + u), uid), 'gesehen im localStorage pro Konto');
  await h.reload(); await h.waitForSelector('#meine', { timeout: 15000 }); await h.waitForTimeout(1200);
  pruefe(!(await h.locator('.tut').count()), 'nach dem Neuladen nicht noch einmal');
  // Erneut ueber das Profil
  await h.goto(SEITE + '/wunschliste/?seite=profil');
  await h.waitForSelector('#pform', { timeout: 15000 });
  await h.locator('a[href="./?tutorial"]').click();
  await h.waitForSelector('.tut-card', { timeout: 10000 });
  pruefe(true, 'Profil -> "Tutorial ansehen" oeffnet es erneut');
  pruefe(await h.evaluate(() => location.search === ''), 'Adresse danach wieder ./');
  await h.keyboard.press('Escape'); await h.waitForTimeout(200);
  pruefe(!(await h.locator('.tut').count()), 'Escape schliesst');
  pruefe(!h.fehler.length, 'Handy: keine Skriptfehler ' + h.fehler.join('; '));

  // 2) Computer: neues Konto, Ueberspringen
  const c = await neu({ width: 1280, height: 860 });
  await registriere(c, 'Tom');
  await durchklicken(c, 'desktop');
  await c.locator('.tut-dots button').first().click(); await c.waitForTimeout(200);
  await c.locator('.tut-skip').click(); await c.waitForTimeout(200);
  pruefe(!(await c.locator('.tut').count()), 'Ueberspringen schliesst');
  pruefe(!c.fehler.length, 'Computer: keine Skriptfehler ' + c.fehler.join('; '));

  // 3) Bestehendes Konto mit Listen/Personen (Testdaten "eric"): kein automatisches Tutorial
  const e = await neu({ width: 375, height: 812 }, { isMobile: true, hasTouch: true });
  await e.goto(SEITE + '/wunschliste/?login');
  await e.locator('#loginForm [name=email]').fill('eric@skeison.test');
  await e.locator('#loginForm [name=password]').fill('lokal-test-1');
  await e.locator('#loginForm [type=submit]').click();
  await e.waitForSelector('#meine', { timeout: 15000 }); await e.waitForTimeout(1200);
  pruefe(!(await e.locator('.tut').count()), 'bestehendes Konto (Eric): kein automatisches Tutorial');
} finally {
  await browser.close();
  srv.close();
  fs.rmSync(ziel, { recursive: true, force: true });
}
console.log(fehler ? `${fehler} Fehler` : 'Alles ok');
process.exit(fehler ? 1 : 0);
