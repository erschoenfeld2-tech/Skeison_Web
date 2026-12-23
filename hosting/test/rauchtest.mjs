// Rauchtest fuer Skeison Web (hosting/README.md, Phase 4). Laeuft vor jedem "deploy prod"; schlaegt er fehl,
// bleibt Produktion unveraendert. Braucht playwright-core (package.json hier) und den installierten Microsoft Edge
// (anderer Browser: RAUCHTEST_BROWSER=chrome).
//   node rauchtest.mjs <ordner>              Release-Ordner (oder site/) ueber einen eigenen Server unter / pruefen
//   node rauchtest.mjs --url <basis-url>     eine laufende Seite pruefen, z. B. http://localhost:8080/
//   weitere Optionen: --bilder <ordner>      Bildschirmfotos fehlgeschlagener Seiten dort ablegen
// Geprueft je Seite: HTTP 200, Ueberschrift sichtbar, Navigation vorhanden, keine unbehandelten Skriptfehler,
// keine fehlerhaften eigenen Dateien (CSS, JS, Bilder, JSON). Supabase wird abgefangen (wie in CLAUDE.md):
// leere Antworten, nie ein echter Aufruf, also auch keine Anmeldung und kein Schreiben. Bilder fremder Seiten
// werden nicht geladen; oeffentliche Daten (GitHub, valorant-api, jsDelivr) duerfen gelesen werden.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { starteServer } from '../dev/vorschau.mjs';

const SEITEN = [
  { pfad: '', name: 'Hauptseite' },
  { pfad: 'wunschliste/', name: 'Wunschliste' },
  { pfad: 'gaming/', name: 'Gaming' },
  { pfad: '3d/', name: '3D-Druck' },
  { pfad: 'cobblemon/', name: 'Cobblemon' },
  { pfad: 'cobblemon/handbuch/', name: 'Cobblemon-Handbuch' },
  { pfad: 'malocha-craft/', name: 'Malochcraft 4' },
  { pfad: 'hub/', name: 'Hub' },
  { pfad: 'gruppen/', name: 'Kalender' },
  // Apps ohne Kopf-Navigation; ohne Anmeldung zeigen sie ihre Start- oder Anmeldeansicht
  { pfad: 'games/', name: 'Skeison Games', da: 'header' },
  { pfad: 'haushalt/', name: 'Haushaltsmanager', da: 'header' },
  { pfad: 'haushalt/ansicht/', name: 'Wohnzimmer-Ansicht', da: 'body' },
  { pfad: 'impressum/', name: 'Impressum' },
  { pfad: 'datenschutz/', name: 'Datenschutz' },
];
const LESEN_ERLAUBT = /^https:\/\/(raw\.githubusercontent\.com|api\.github\.com|valorant-api\.com|media\.valorant-api\.com|cdn\.jsdelivr\.net)\//;

const a = process.argv.slice(2);
const wert = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : null; };
const bilder = wert('--bilder');
let basis = wert('--url');
let server = null;
if (!basis) {
  const ordner = a.find((x, i) => !x.startsWith('--') && !['--url', '--bilder'].includes(a[i - 1]));
  if (!ordner) { console.error('Aufruf: node rauchtest.mjs <ordner> | --url <basis-url> [--bilder <ordner>]'); process.exit(2); }
  server = await starteServer(ordner, { port: 0, reload: false, leise: true });
  basis = server.url;
}
if (!basis.endsWith('/')) basis += '/';
const eigen = new URL(basis).origin;

let fehler = 0;
const zeile = (ok, text) => { console.log(`${ok ? 'OK     ' : 'FEHLER '} ${text}`); if (!ok) fehler++; };
setTimeout(() => { console.log('FEHLER  Zeitlimit (3 Minuten) erreicht'); process.exit(1); }, 180000).unref();

const browser = await chromium.launch({ channel: process.env.RAUCHTEST_BROWSER || 'msedge', headless: true });
const kontext = await browser.newContext({ locale: 'de-DE', serviceWorkers: 'block' });
await kontext.route('**/*', (route) => {
  const r = route.request(), u = r.url();
  if (u.startsWith(eigen) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
  if (/\.supabase\.co\//.test(u)) {
    if (/\/auth\/v1\//.test(u)) return route.fulfill({ status: 401, contentType: 'application/json', body: '{"msg":"rauchtest: nicht angemeldet"}' });
    if (/\/functions\/v1\//.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  }
  if (r.method() === 'GET' && LESEN_ERLAUBT.test(u) && r.resourceType() !== 'image') return route.continue();
  return route.abort('blockedbyclient');
});

for (const s of SEITEN) {
  const seite = await kontext.newPage();
  const skriptfehler = [], eigeneFehler = [];
  // von der Content-Security-Policy blockiert: nur eigene Dateien, Inline-Skripte und Datenabrufe zaehlen
  seite.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) skriptfehler.push('Schutzregel: ' + m.text().slice(0, 160)); });
  seite.on('pageerror', (e) => skriptfehler.push(String(e && e.message || e).split('\n')[0]));
  seite.on('response', (r) => { if (r.url().startsWith(eigen) && r.status() >= 400) eigeneFehler.push(`${r.status()} ${r.url().slice(eigen.length)}`); });
  seite.on('requestfailed', (r) => { if (r.url().startsWith(eigen)) eigeneFehler.push(`abgebrochen ${r.url().slice(eigen.length)}`); });
  let status = 0;
  try {
    const antwort = await seite.goto(basis + s.pfad, { waitUntil: 'load', timeout: 30000 });
    status = antwort ? antwort.status() : 0;
    await seite.locator('h1').first().waitFor({ state: 'visible', timeout: 10000 });
    await seite.waitForTimeout(1500);   // spaete Skripte (Daten, Animationen) noch laufen lassen
  } catch (e) { skriptfehler.push('Laden: ' + String(e.message).split('\n')[0]); }
  const nav = await seite.locator(s.da || '#navLinks').count().catch(() => 0);
  const ok = status === 200 && nav > 0 && !skriptfehler.length && !eigeneFehler.length;
  const gruende = [status !== 200 && `HTTP ${status}`, !nav && 'Navigation fehlt', ...skriptfehler, ...eigeneFehler].filter(Boolean);
  zeile(ok, `${s.name} (/${s.pfad})${gruende.length ? ': ' + gruende.slice(0, 4).join('; ') : ''}`);
  if (!ok && bilder) {
    mkdirSync(bilder, { recursive: true });
    await seite.screenshot({ path: join(resolve(bilder), `rauchtest-${s.name}.png`), fullPage: false }).catch(() => {});
  }
  await seite.close();
}

await browser.close();
if (server) server.schliessen();
console.log(fehler ? `Rauchtest: ${fehler} Seite(n) fehlerhaft` : `Rauchtest: alle ${SEITEN.length} Seiten ok`);
process.exit(fehler ? 1 : 0);
