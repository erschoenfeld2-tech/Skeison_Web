// Kopfzeile im Pixel-Design am Handy pruefen (NUR lokal): Schriftzug laeuft nicht ueber, Knoepfe bleiben im Bild.
//   node kopf-pixel-lokal.mjs <publishable-key> [bilder-ordner] [basis-url]
// Voraussetzung: laufender testlab/serve.mjs auf der basis-url (Wurzel der Seite).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(HIER, '../../test/package.json'))('playwright-core');
const [, , KEY, BILDER, BASIS = 'http://localhost:5690/'] = process.argv;
if (!KEY) { console.error('Aufruf: node kopf-pixel-lokal.mjs <key> [bilder-ordner] [basis-url]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321';
const SEITEN = ['', 'hub/', 'gaming/', 'gaming/rueckblicke/', 'games/', 'gruppen/', 'haushalt/', 'wunschliste/', '3d/', 'malocha-craft/', 'cobblemon/', 'datenschutz/', 'impressum/'];
const s = await (await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'finn@skeison.test', password: 'lokal-test-1' }) })).json();
const browser = await chromium.launch({ channel: 'msedge', headless: true });
let fehler = 0;
const bilder = [];
for (const angemeldet of [true, false]) for (const breite of [390, 320]) for (const seite of SEITEN) {
  const ctx = await browser.newContext({ locale: 'de-DE', viewport: { width: breite, height: 700 }, isMobile: true, hasTouch: true });
  // die Seiten haben die Live-Adresse fest drin: auf die lokale Datenbank umlenken, alles andere sperren
  await ctx.route(u => !(u.href.startsWith(new URL(BASIS).origin) || u.href.startsWith(LOKAL)), r => {
    const u = new URL(r.request().url());
    return u.hostname.endsWith('.supabase.co') ? r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }) : r.abort();
  });
  await ctx.addInitScript(([s]) => {
    setInterval(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()), 100);
    if (s) localStorage.setItem('wl-session', JSON.stringify({ access: s.access_token, refresh: s.refresh_token, exp: Date.now() + 3500e3, user: { id: s.user.id, email: s.user.email } }));
  }, [angemeldet ? s : null]);
  const p = await ctx.newPage();
  await p.goto(BASIS + seite);
  await p.waitForTimeout(900);
  if (!(await p.$('script[src*="skons-design"]'))) await p.addScriptTag({ url: new URL('shared/skons-design.js', BASIS).href });
  if (!(await p.$('link[href*="shared/skons.css"]'))) await p.addStyleTag({ url: new URL('shared/skons.css', BASIS).href });
  await p.evaluate(() => window.SkDesign.set('design-wl-pixel'));
  await p.waitForTimeout(600);
  const m = await p.evaluate(breite => {
    const b = [...document.querySelectorAll('a.brand')].find(e => e.getBoundingClientRect().width);
    if (!b) return null;
    const kopf = b.parentElement, r = b.getBoundingClientRect();
    const sicht = e => { const q = e.getBoundingClientRect(); return q.width && q.height && getComputedStyle(e).visibility !== 'hidden'; };
    const rest = [...kopf.children].filter(e => e !== b && sicht(e) && !['absolute', 'fixed'].includes(getComputedStyle(e).position)).map(e => e.getBoundingClientRect());
    return {
      pille: !!kopf.querySelector('.sks-pill'),
      schrift: getComputedStyle(b).fontSize,
      breite: Math.round(r.width),
      // Text ragt aus dem Logo-Link, ueber den Nachbarn oder aus dem Bild
      abgeschnitten: b.scrollWidth - b.clientWidth,
      drueber: rest.filter(q => q.left < r.right - 1 && q.top < r.bottom - 4 && q.bottom > r.top + 4).length,
      raus: rest.filter(q => q.right > breite + 1).length,
      seite: document.documentElement.scrollWidth - breite,
    };
  }, breite);
  const name = `${breite} ${angemeldet ? 'an ' : 'ab '} /${seite}`;
  if (!m) console.log('--    ', name, 'keine Kopfzeile mit Logo');
  else {
    const schlecht = m.abgeschnitten > 1 || m.drueber || m.raus || m.seite > 0;
    if (schlecht) fehler++;
    console.log(schlecht ? 'FEHLER' : 'ok    ', name, JSON.stringify(m));
    if (BILDER) bilder.push([name, (await p.screenshot({ type: 'png', clip: { x: 0, y: 0, width: breite, height: 76 } })).toString('base64')]);
  }
  await ctx.close();
}
if (BILDER) {
  fs.mkdirSync(BILDER, { recursive: true });
  const p = await browser.newPage({ viewport: { width: 1240, height: 600 } });
  await p.setContent('<body style="margin:0;background:#777;display:flex;flex-wrap:wrap;gap:8px;padding:8px;font:13px sans-serif">' +
    bilder.map(([n, b]) => `<figure style="margin:0"><figcaption style="background:#fff;padding:2px 6px">${n}</figcaption><img style="display:block" src="data:image/png;base64,${b}"></figure>`).join('') + '</body>');
  await p.screenshot({ path: path.join(BILDER, 'kopf-pixel.png'), fullPage: true });
}
await browser.close();
console.log(fehler ? `\n${fehler} Befunde` : '\nalles ok');
process.exit(fehler ? 1 : 0);
