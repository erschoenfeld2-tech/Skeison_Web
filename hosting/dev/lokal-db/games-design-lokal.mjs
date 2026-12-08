// Skeison Games, Karten-Design: hell und dunkel, Desktop und Handy (lokale Supabase, Playwright).
// Prueft: Modus folgt dem Geraet und der Wahl im Konto-Fenster, eigene Linien-Symbole in der Reiterleiste,
// Karten-Flaechen (Innenrahmen, gestapelte Karten), Kontrast der wichtigen Schriften, nichts ragt am Handy heraus.
// Aufruf: node games-design-lokal.mjs <publishable-key> [bilder-ordner]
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
if (!KEY) { console.error('Aufruf: node games-design-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = 'lokal-test-1';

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
}).listen(5584);
const BASIS = 'http://localhost:5584/games/';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const bild = async (p, n, full) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!full }); };
const psql = (args, input) => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', ...args], { encoding: 'utf8', input }).trim();
const sql = q => psql(['-tA', '-c', q]);
const id = n => `(select id from auth.users where email = lower('${n}') || '@skeison.test')`; // ueber die feste Test-Adresse, Wegwerf-Konten anderer Tests heissen gleich
const aufraeumen = () => {
  sql(`delete from public.sp_meetings where created_by = ${id('Eric')} and id::text not like 'dede0000-%';`);
  sql(`delete from public.sc_cards where id::text like 'de51a000-%';`);
};
// Ein paar Karten fuer die Vitrine (Bilder von TCGdex), zwei davon Favoriten
const KARTEN = [['006', 'Glurak-ex', 'Doppelselten', true, 'holo'], ['150', 'Mewtu', 'Selten', true, 'normal'], ['025', 'Pikachu', 'Häufig', false, 'reverse'],
  ['001', 'Bisasam', 'Häufig', false, 'normal'], ['004', 'Glumanda', 'Häufig', false, 'normal'], ['007', 'Schiggy', 'Häufig', false, 'normal']];
const kartenRein = () => sql(`insert into public.sc_cards (id, owner, category, source, ref, lang, name, set_id, set_name, number, rarity, image_url, variant, favorite) values ` +
  KARTEN.map((k, i) => `('de51a000-0000-4000-8000-00000000000${i}', ${id('Eric')}, 'pokemon', 'tcgdex', 'sv03.5-${k[0]}', 'de', '${k[1]}', 'sv03.5', '151', '${k[0]}', '${k[2]}', 'https://assets.tcgdex.net/de/sv/sv03.5/${k[0]}', '${k[4]}', ${k[3]})`).join(',') + ';');

aufraeumen();
kartenRein();
const browser = await chromium.launch({ channel: 'msedge' });
async function anmelden(ctx) {
  const p = await ctx.newPage();
  p.on('pageerror', e => { console.log('Seitenfehler: ' + e.message); fehler++; });
  await p.goto(BASIS);
  await p.fill('#em', 'eric@skeison.test'); await p.fill('#pw', PW);
  await p.click('#login button[type=submit]');
  await p.waitForSelector('#startForm, .meet-bar');
  return p;
}
const tippe = async (p, name, n = 1) => { for (let i = 0; i < n; i++) { await p.click(`.tile[data-win]:has(.nm:text-is("${name}"))`); await warte(120); } };
const gesendet = async p => { await p.waitForFunction(() => /gespeichert/.test(document.getElementById('syncText').textContent), null, { timeout: 15000 }); };

// Kontrast nach WCAG zwischen Schrift eines Elements und einer Flaechenfarbe (CSS-Variable)
const kontrast = (p, sel, flaeche) => p.evaluate(([sel, flaeche]) => {
  const rgb = c => { const d = document.createElement('i'); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color.match(/[\d.]+/g).map(Number); d.remove(); return v; };
  const lum = ([r, g, b]) => { const f = x => { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const el = document.querySelector(sel); if (!el) return 0;
  const a = lum(rgb(getComputedStyle(el).color)), b = lum(rgb(getComputedStyle(document.documentElement).getPropertyValue(flaeche).trim()));
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}, [sel, flaeche]);

async function durchlauf(modus) {
  const n = modus === 'dark' ? 'dunkel' : 'hell';
  // ------------------------------------------------------------ Desktop
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: BILDER ? 2 : 1, locale: 'de-DE', colorScheme: modus });
  const p = await anmelden(ctx);
  pruefe(await p.getAttribute('html', 'data-mode') === modus, `${n}: Seite folgt dem Geraet (data-mode=${modus})`);
  pruefe(await p.$$eval('#tabs .ti svg', s => s.length) === 5, `${n}: 5 eigene Linien-Symbole in der Reiterleiste`);
  pruefe(await p.$$eval('#tabs .ti', s => s.every(x => !/\p{Extended_Pictographic}/u.test(x.textContent))), `${n}: keine Emoji mehr in der Reiterleiste`);
  pruefe(await p.$eval('.card', e => getComputedStyle(e, '::after').borderTopWidth === '1px' && (getComputedStyle(e).boxShadow.match(/rgb/g) || []).length >= 5), `${n}: Flaeche als Karte mit Innenrahmen und Stapel`);
  pruefe(await kontrast(p, '.start h1', '--stock-a') >= 7, `${n}: Ueberschrift gut lesbar (Kontrast >= 7)`);
  pruefe(await kontrast(p, '.start p', '--stock-a') >= 4.5, `${n}: graue Schrift lesbar (Kontrast >= 4.5)`);
  await bild(p, `${n}-desktop-01-start`);
  await p.fill('#place', 'Kartenrunde');
  await p.click('#startForm button');
  await p.waitForSelector('#dlg[open] .people');
  await p.click('#dlg .people button:has-text("Anna")');
  await p.click('#dlg .people button:has-text("Ben")');
  await p.click('#dlg .people button:has-text("Cara")');
  await bild(p, `${n}-desktop-02-spieler`);
  await p.click('#dlgFoot [data-close]');
  await p.waitForSelector('#dlg[open] .games');
  await p.click('#dlg .games button:has-text("Uno")');
  await p.waitForSelector('.tile[data-win]');
  await tippe(p, 'Anna', 2); await tippe(p, 'Eric', 3); await tippe(p, 'Ben', 1);
  await warte(900);
  pruefe(await p.$eval('.tile.lead', e => Math.abs(e.offsetWidth / e.offsetHeight - 63 / 88) < .03), `${n}: Spieler-Kachel im Spielkarten-Format 63:88`);
  await bild(p, `${n}-desktop-03-kacheln`);
  await p.click('[data-end]'); await p.waitForSelector('#dlg[open]');
  await p.click('#dlgFoot [data-submit]'); await p.waitForSelector('.podium');
  await gesendet(p); await warte(800);
  await bild(p, `${n}-desktop-04-tagessieger`);
  await p.click('[data-done]').catch(() => {});
  await p.click('#tabs [data-v="statistik"]'); await p.waitForSelector('.stat-hero'); await warte(500);
  pruefe(await kontrast(p, '.sec-h h2', '--stock-a') >= 4.5, `${n}: Register-Reiter (Gold) lesbar (Kontrast >= 4.5)`);
  await bild(p, `${n}-desktop-05-statistik`);
  await p.click('#tabs [data-v="sammlung"]'); await p.waitForSelector('.sc-grid .sc-card'); await warte(2500);
  await bild(p, `${n}-desktop-06-sammlung`);
  await p.click('.sc-favs .sc-card'); await p.waitForSelector('#dlg[open] .sc3d'); await warte(1500);
  await bild(p, `${n}-desktop-07-karte`);
  await p.click('#dlg [data-close]'); await warte(400);
  // Konto-Fenster: Darstellung waehlen
  await p.click('#meBtn'); await p.waitForSelector('#dlg[open] .modes');
  pruefe(await p.$eval('.modes button.on', b => b.dataset.mode) === 'auto', `${n}: Konto-Fenster zeigt "Wie Gerät"`);
  const anders = modus === 'dark' ? 'light' : 'dark';
  await p.click(`.modes [data-mode="${anders}"]`);
  pruefe(await p.getAttribute('html', 'data-mode') === anders && await p.evaluate(() => localStorage.getItem('wl-mode')) === anders, `${n}: Wahl "${anders === 'light' ? 'Hell' : 'Dunkel'}" gilt sofort und bleibt gespeichert`);
  await bild(p, `${n}-desktop-08-konto-umgeschaltet`);
  await p.click(`.modes [data-mode="auto"]`);
  pruefe(await p.getAttribute('html', 'data-mode') === modus && await p.evaluate(() => localStorage.getItem('wl-mode')) === null, `${n}: zurueck auf "Wie Gerät"`);
  await ctx.close();

  // ------------------------------------------------------------ Handy
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: BILDER ? 3 : 1, isMobile: true, hasTouch: true, locale: 'de-DE', colorScheme: modus });
  const m = await anmelden(ctxM);
  pruefe(await m.$eval('.tabs', e => getComputedStyle(e).position === 'fixed' && e.getBoundingClientRect().left >= 8 && e.getBoundingClientRect().bottom > innerHeight - 40), `${n}: Handy-Leiste schwebt unten mit Rand`);
  pruefe(await m.$eval('.tabs button.on .ti', e => getComputedStyle(e).transform !== 'none'), `${n}: aktiver Reiter als angehobene Karte`);
  await m.fill('#place', 'Kartenrunde');
  await m.click('#startForm button');
  await m.waitForSelector('#dlg[open] .people');
  await m.click('#dlg .people button:has-text("Anna")');
  await m.click('#dlg .people button:has-text("Ben")');
  await m.click('#dlg .people button:has-text("Dora")');
  await m.click('#dlgFoot [data-close]');
  await m.waitForSelector('#dlg[open] .games');
  await m.click('#dlg .games button:has-text("Wizard")');
  await m.waitForSelector('.tile[data-win]');
  await tippe(m, 'Dora', 2); await tippe(m, 'Anna', 1);
  await warte(900);
  await bild(m, `${n}-handy-01-kacheln`);
  const breit = async () => m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  pruefe(await breit(), `${n}: Handy Runde: nichts ragt seitlich heraus`);
  await m.click('[data-end]'); await m.waitForSelector('#dlg[open]');
  await m.click('#dlgFoot [data-submit]'); await m.waitForSelector('.podium');
  await gesendet(m); await warte(800);
  await bild(m, `${n}-handy-02-tagessieger`);
  await m.click('[data-done]').catch(() => {});
  await m.click('#tabs [data-v="statistik"]'); await m.waitForSelector('.stat-hero'); await warte(500);
  pruefe(await breit(), `${n}: Handy Statistik: nichts ragt seitlich heraus`);
  await bild(m, `${n}-handy-03-statistik`);
  await m.click('#tabs [data-v="sammlung"]'); await m.waitForSelector('.sc-grid .sc-card'); await warte(2500);
  pruefe(await breit(), `${n}: Handy Sammlung: nichts ragt seitlich heraus`);
  await bild(m, `${n}-handy-04-sammlung`);
  await m.click('#meBtn'); await m.waitForSelector('#dlg[open] .modes'); await warte(400);
  await bild(m, `${n}-handy-05-konto`);
  await ctxM.close();
}

try {
  await durchlauf('dark');
  await durchlauf('light');
} catch (e) {
  console.log('FEHLER Abbruch: ' + e.message); fehler++;
} finally {
  await browser.close();
  srv.close();
  if (!process.env.BEHALTEN) aufraeumen();
}
console.log(fehler ? `${fehler} Fehler` : 'Alle Pruefungen bestanden.');
process.exit(fehler ? 1 : 0);
