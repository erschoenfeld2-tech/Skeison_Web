// Skeison Games, Nutzertest (lokale Supabase, Playwright): alle Reiter und Fenster in 360/390/430 px und Desktop, hell
// und dunkel. Prueft je Ansicht: nichts ragt seitlich heraus, Tippflaechen mindestens 44 px, Knoepfe und Felder haben
// einen Namen, Bilder ein alt, keine Fehler in der Konsole, Ladezeit. Aendert keine Daten (nur ansehen).
// Aufruf: node games-nutzertest-lokal.mjs <publishable-key> [bilder-ordner]
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
let chromium;
for (const p of [path.join(HIER, '../../test/package.json'), process.env.PW_DIR && path.join(process.env.PW_DIR, 'package.json')].filter(Boolean)) {
  try { ({ chromium } = createRequire(p)('playwright-core')); break; } catch (e) { /* naechster Ort */ }
}
if (!chromium) throw new Error('playwright-core fehlt: in hosting/test "npm ci --ignore-scripts" oder PW_DIR setzen');

const KEY = process.argv[2], BILDER = process.argv[3];
if (!KEY) { console.error('Aufruf: node games-nutzertest-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co';
const PW = process.env.TEST_PW || 'lokal-test-1'; // lokales Testkonto aus testdaten.sql

const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'skeison-games-'));
fs.cpSync(path.join(HIER, '../../../site'), ziel, { recursive: true });
const ersetze = (d, fn) => { const f = path.join(ziel, d); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
ersetze('wunschliste/api.js', s => s.split(ECHT).join(LOKAL).replace(/KEY = '[^']+'/, `KEY = '${KEY}'`));
ersetze('games/index.html', s => s.split(ECHT).join(LOKAL));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
const srv = http.createServer((req, res) => {
  let f = path.join(ziel, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(5585);
const BASIS = 'http://localhost:5585/games/';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });

// Prueft die sichtbare Ansicht (Seite oder offenes Fenster) und gibt Befunde zurueck
async function pruefeAnsicht(p) {
  return p.evaluate(() => {
    const out = { breit: [], klein: [], ohneName: [], ohneAlt: [] };
    const root = document.querySelector('dialog[open]') || document.body;
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > vw + 1) out.breit.push('Seite ' + document.documentElement.scrollWidth + ' > ' + vw);
    const sichtbar = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !e.closest('[hidden]'); };
    const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || e.value || e.placeholder || '').trim() ||
      (e.id && document.querySelector('label[for="' + e.id + '"]') ? 'label' : '') || (e.closest('label') ? 'label' : '');
    const kurz = (e) => (e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + ' "' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24) + '"');
    root.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [tabindex="0"]').forEach((e) => {
      if (!sichtbar(e)) return;
      const r = e.getBoundingClientRect();
      // Links im Fliesstext (innerhalb eines Absatzes) sind ausgenommen, wie in WCAG 2.5.8
      const imText = e.tagName === 'A' && e.closest('p, li, small, footer');
      // Energie-Zaehler am Handy: volle Hoehe, schmaler (drei Spalten nebeneinander), mindestens 24 px wie WCAG 2.5.8
      const minW = e.closest('.sc-cnt') && vw < 761 ? 24 : 43.5;
      if (!imText && (r.height < 43.5 || r.width < minW)) out.klein.push(kurz(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
      if (!name(e)) out.ohneName.push(kurz(e));
      // in waagerecht scrollenden Leisten (Abzeichen, Personen, Gruppen) ist das gewollt
      let sc = false; for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { if (/auto|scroll/.test(getComputedStyle(a).overflowX)) { sc = true; break; } }
      if (!sc && r.right > vw + 1) out.breit.push(kurz(e) + ' rechts ' + Math.round(r.right));
    });
    // Energie-Tabelle passt ganz in ihren Rahmen (keine versteckte dritte Spalte)
    root.querySelectorAll('.sc-energy table').forEach((t) => { const w = t.parentElement; if (sichtbar(t) && t.scrollWidth > w.clientWidth + 1) out.breit.push('Energie-Tabelle ' + t.scrollWidth + ' > ' + w.clientWidth); });
    root.querySelectorAll('img').forEach((i) => { if (sichtbar(i) && !i.hasAttribute('alt')) out.ohneAlt.push(i.src.slice(-40)); });
    return out;
  });
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
const BREITEN = [[360, 760], [390, 844], [430, 932], [1280, 860]];
const REITER = ['runde', 'statistik', 'sammlung', 'kalender', 'hub'];
const befunde = {};
const merke = (ansicht, b) => { for (const k of Object.keys(b)) for (const x of b[k]) { const key = k + ': ' + x.replace(/\d+x\d+$/, '').replace(/ rechts \d+$/, ''); (befunde[key] = befunde[key] || new Set()).add(ansicht); } };
const konsole = [];
for (const modus of ['dark', 'light']) {
  for (const [w, h] of BREITEN) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: modus, deviceScaleFactor: 1, hasTouch: w < 800, isMobile: w < 800 });
    const p = await ctx.newPage();
    p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_|net::/.test(m.text())) konsole.push(w + ' ' + modus + ': ' + m.text().slice(0, 160)); });
    p.on('pageerror', (e) => konsole.push(w + ' ' + modus + ' Seitenfehler: ' + e.message));
    const t0 = Date.now();
    await p.goto(BASIS);
    await p.waitForSelector('#login');
    if (w === 390 && modus === 'dark') {
      merke('anmelden ' + w + ' ' + modus, await pruefeAnsicht(p));
      if (BILDER) await p.screenshot({ path: path.join(BILDER, `anmelden-${w}-${modus}.png`) });
    }
    await p.fill('#em', 'eric@skeison.test'); await p.fill('#pw', PW);
    await p.click('#login button[type=submit]');
    await p.waitForSelector('#tabs:not([hidden])', { timeout: 20000 });
    const ladezeit = Date.now() - t0;
    if (modus === 'dark') pruefe(ladezeit < 6000, `${w}px: Anmelden bis Reiter ${ladezeit} ms`);
    for (const v of REITER) {
      await p.click(`#tabs [data-v="${v}"]`);
      await p.waitForTimeout(v === 'kalender' || v === 'hub' || v === 'sammlung' ? 1500 : 600);
      const a = `${v} ${w} ${modus}`;
      merke(a, await pruefeAnsicht(p));
      if (BILDER) await p.screenshot({ path: path.join(BILDER, `${v}-${w}-${modus}.png`), fullPage: w < 800 });
    }
    // Fenster: Konto, Statistik-Person, Sammlung-Karte, Spiel waehlen nur ansehen
    await p.click('#meBtn'); await p.waitForSelector('dialog[open]'); await p.waitForTimeout(500); // Fenster gleitet/skaliert herein
    merke(`konto ${w} ${modus}`, await pruefeAnsicht(p));
    if (BILDER && w !== 1280) await p.screenshot({ path: path.join(BILDER, `konto-${w}-${modus}.png`) });
    await p.keyboard.press('Escape'); await p.waitForTimeout(250);
    await p.click('#tabs [data-v="statistik"]'); await p.waitForTimeout(600);
    const pers = await p.$('tr[data-person], button[data-person]');
    if (pers) {
      await pers.click(); await p.waitForSelector('dialog[open]'); await p.waitForTimeout(500);
      merke(`person ${w} ${modus}`, await pruefeAnsicht(p));
      if (BILDER && w === 390) await p.screenshot({ path: path.join(BILDER, `person-${w}-${modus}.png`) });
      await p.keyboard.press('Escape'); await p.waitForTimeout(250);
    }
    await p.click('#tabs [data-v="sammlung"]'); await p.waitForTimeout(1200);
    const karte = await p.$('[data-sc-card]');
    if (karte) {
      await karte.click(); await p.waitForSelector('dialog[open]');
      await p.waitForTimeout(500);
      merke(`karte ${w} ${modus}`, await pruefeAnsicht(p));
      if (BILDER && w === 390) await p.screenshot({ path: path.join(BILDER, `karte-${w}-${modus}.png`) });
      await p.keyboard.press('Escape'); await p.waitForTimeout(250);
    }
    // Offline: Netz weg, Seite neu laden bleibt bedienbar (aus dem Zwischenspeicher)
    if (w === 390 && modus === 'dark') {
      await ctx.setOffline(true);
      await p.click('#tabs [data-v="runde"]'); await p.waitForTimeout(400);
      await p.reload().catch(() => {});
      await p.waitForTimeout(1500);
      const txt = await p.textContent('main').catch(() => '');
      pruefe(!/Laden hat nicht geklappt/.test(txt) && /Treffen|Spieleabend/.test(txt), 'offline: Reiter Runde aus dem Zwischenspeicher');
      if (BILDER) await p.screenshot({ path: path.join(BILDER, `offline-${w}-${modus}.png`) });
      await ctx.setOffline(false);
    }
    await ctx.close();
  }
}
await browser.close();
srv.close();
const liste = Object.entries(befunde).sort();
for (const [k, s] of liste) console.log('BEFUND ' + k + '  [' + [...s].slice(0, 4).join(', ') + (s.size > 4 ? ' … +' + (s.size - 4) : '') + ']');
for (const k of konsole) console.log('KONSOLE ' + k);
pruefe(!liste.some(([k]) => k.startsWith('breit')), 'nichts ragt seitlich heraus');
pruefe(!liste.some(([k]) => k.startsWith('klein')), 'Tippflaechen mindestens 44 px');
pruefe(!liste.some(([k]) => k.startsWith('ohneName')), 'Knoepfe und Felder haben einen Namen');
pruefe(!liste.some(([k]) => k.startsWith('ohneAlt')), 'Bilder haben alt');
pruefe(!konsole.length, 'keine Fehler in der Konsole');
console.log(fehler ? `${fehler} Pruefung(en) fehlgeschlagen` : 'Nutzertest bestanden');
process.exit(fehler ? 1 : 0);
