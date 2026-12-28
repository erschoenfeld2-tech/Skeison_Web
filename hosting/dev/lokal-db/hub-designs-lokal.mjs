// Neuen Hub mit jedem Kapsel-Design pruefen (NUR lokal): kein seitliches Scrollen, Namen bleiben gross, Bilder ansehen.
//   node hub-designs-lokal.mjs <publishable-key> <bilder-ordner> [basis-url]
// Voraussetzungen: hub-werkstatt-lokal.mjs ist gelaufen (Beispieldaten), laufender testlab/serve.mjs auf der basis-url.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(HIER, '../../test/package.json'))('playwright-core');
const [, , KEY, BILDER, BASIS = 'http://localhost:5690/hub/'] = process.argv;
if (!KEY || !BILDER) { console.error('Aufruf: node hub-designs-lokal.mjs <key> <bilder-ordner> [basis-url]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321';
fs.mkdirSync(BILDER, { recursive: true });

const DESIGNS = [...['polarlicht', 'geschenkpapier', 'pixel', 'kaufhaus', 'magazin', 'weihnacht', 'ostern', 'herbst', 'winter', 'gold', 'sommer', 'barbie'].map(n => 'design-wl-' + n),
  ...['kupfer', 'wald', 'nachthimmel', 'winternacht', 'tannenzauber', 'schneegestoeber', 'zuckerstange'].map(n => 'design-' + n)];

const s = await (await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'finn@skeison.test', password: 'lokal-test-1' }) })).json();
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
let fehler = 0;
const bilder = {};

async function ansicht(name, opts) {
  const ctx = await browser.newContext({ locale: 'de-DE', ...opts });
  await ctx.route(u => !(u.href.startsWith(new URL(BASIS).origin) || u.href.startsWith(LOKAL) || u.protocol === 'blob:' || u.protocol === 'data:'), r => r.abort());
  await ctx.addInitScript(([s]) => {
    localStorage.setItem('skeison-tour', '2026-12-hub2');
    setInterval(() => document.querySelectorAll('dialog.sks-ask[open]').forEach(d => d.close()), 100);
    localStorage.setItem('wl-session', JSON.stringify({ access: s.access_token, refresh: s.refresh_token, exp: Date.now() + 3500e3, user: { id: s.user.id, email: s.user.email } }));
  }, [s]);
  const p = await ctx.newPage(), pfehler = [];
  p.on('pageerror', e => pfehler.push(e.message));
  for (const reiter of ['g', 'd']) {
    await p.goto(BASIS + (reiter === 'd' ? '?r=d#3d' : '?r=g'));
    await p.waitForSelector(reiter === 'd' ? '.mod' : '.prow');
    await p.waitForTimeout(1200);
    if (!(await p.$('script[src*="skons-design"]'))) await p.addScriptTag({ url: new URL('../shared/skons-design.js', BASIS).href });
    if (!(await p.$('link[href*="shared/skons.css"]'))) await p.addStyleTag({ url: new URL('../shared/skons.css', BASIS).href });
    for (const d of DESIGNS) {
      await p.evaluate(d => { window.SkDesign.set(d); scrollTo(0, 0); }, d);
      await p.waitForTimeout(350);
      // alle Karten einmal ins Bild holen (Einblenden), dann wieder nach oben
      await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise(r => setTimeout(r, 25)); } });
      await p.waitForTimeout(900);
      const m = await p.evaluate(breite => ({
        ueber: document.documentElement.scrollWidth - breite,
        name: Math.min(...[...document.querySelectorAll('#teil-g:not([hidden]) .gross')].map(e => parseFloat(getComputedStyle(e).fontSize)), 999),
        // Text, der aus seiner Karte ragt
        raus: [...document.querySelectorAll('.teil:not([hidden]) :is(.pc, .werk) :is(h2, h3, b, .btn, .kind, dd)')].filter(e => {
          const k = e.closest('.pc, .werk').getBoundingClientRect(), r = e.getBoundingClientRect();
          return r.width && (r.right > k.right + 2 || r.left < k.left - 2);
        }).length
      }), opts.viewport.width);
      if (m.ueber > 0 || m.name < (d === 'design-wl-pixel' ? 28 : 32) || m.raus) { fehler++; console.log('FEHLER', name, reiter, d, JSON.stringify(m)); }
      // Bild: erste Karte bzw. Werkstatt
      await p.evaluate(r => { const e = document.querySelector(r === 'd' ? '.mod canvas' : '.prow:nth-child(2)'); e && e.scrollIntoView({ block: 'center' }); }, reiter);
      await p.waitForTimeout(700);
      (bilder[name + '-' + reiter] ||= []).push([d.replace('design-', ''), (await p.screenshot({ type: 'jpeg', quality: 80 })).toString('base64')]);
    }
  }
  if (pfehler.length) { fehler++; console.log('FEHLER Skript', name, pfehler.slice(0, 3)); }
  await ctx.close();
}

await ansicht('pc-dunkel', { colorScheme: 'dark', viewport: { width: 1180, height: 760 } });
await ansicht('pc-hell', { colorScheme: 'light', viewport: { width: 1180, height: 760 } });
await ansicht('handy-hell', { colorScheme: 'light', viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
await ansicht('handy-dunkel', { colorScheme: 'dark', viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });

// Uebersichtsblaetter: alle Designs je Ansicht auf ein Bild
const p = await browser.newPage({ viewport: { width: 1600, height: 900 } });
for (const [name, liste] of Object.entries(bilder)) {
  const w = name.startsWith('pc') ? 390 : 200;
  await p.setContent(`<body style="margin:0;background:#777;display:flex;flex-wrap:wrap;gap:8px;padding:8px;font:14px sans-serif;width:1600px">` +
    liste.map(([d, b]) => `<figure style="margin:0;width:${w}px"><figcaption style="background:#fff;padding:2px 6px">${d}</figcaption><img style="width:100%;display:block" src="data:image/jpeg;base64,${b}"></figure>`).join('') + '</body>');
  await p.screenshot({ path: path.join(BILDER, name + '.jpg'), fullPage: true, type: 'jpeg', quality: 85 });
}
await browser.close();
console.log(fehler ? `\n${fehler} Befunde` : '\nalles ok');
process.exit(fehler ? 1 : 0);
