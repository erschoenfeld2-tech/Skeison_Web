// Seite gegen die LOKALE Supabase pruefen (NUR lokal). Kopiert site/ in einen Temp-Ordner, stellt Adresse und Schluessel
// auf die lokale Supabase um, meldet "Eric" (Testkonto) an und klickt die Freunde/Bekannte-Ablaeufe durch.
//   node seite-lokal.mjs <anon-key> [bilder-ordner]
// Voraussetzung: lokal-db.ps1 ist gelaufen (Testdaten mit v2), playwright-core aus hosting/test, Microsoft Edge.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
// playwright-core aus hosting/test (im Worktree oft nicht installiert: dann aus dem Dev-Klon)
let chromium;
for (const p of [path.join(HIER, '../../test/package.json'), 'C:/Users/HM_2/skeison-dev/hosting/test/package.json']) {
  try { ({ chromium } = createRequire(p)('playwright-core')); break; } catch (e) { /* naechster Ort */ }
}
if (!chromium) throw new Error('playwright-core fehlt: in hosting/test "npm ci --ignore-scripts"');

const KEY = process.argv[2];
const BILDER = process.argv[3];
if (!KEY) { console.error('Aufruf: node seite-lokal.mjs <anon-key> [bilder-ordner]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321';
const ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co';

// 1) Kopie der Seite mit lokaler Supabase
const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'skeison-lokal-'));
fs.cpSync(path.join(HIER, '../../../site'), ziel, { recursive: true });
const ersetze = (datei, fn) => { const f = path.join(ziel, datei); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
ersetze('wunschliste/api.js', s => s.replace(ECHT, LOKAL).replace(/KEY = '[^']+'/, `KEY = '${KEY}'`));
ersetze('wunschliste/index.html', s => s.replace('connect-src ' + ECHT, 'connect-src ' + LOKAL));
ersetze('gaming/gaming.js', s => s.split(ECHT).join(LOKAL));
for (const d of ['wunschliste/api.js', 'wunschliste/index.html', 'gaming/gaming.js'])
  if (fs.readFileSync(path.join(ziel, d), 'utf8').includes('pumdupjmmvimlxqvuymg')) throw new Error('Echte Adresse noch in ' + d);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  let f = path.join(ziel, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(5577);
const SEITE = 'http://localhost:5577';

// Datenbank direkt lesen (Kontrolle), ueber psql im Container
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const zustand = (a, b) => sql(`select f.status||'/'||f.level||coalesce('/'||u.name,'') from wl_friendships f
  join wl_profiles x on x.name='${a}' join wl_profiles y on y.name='${b}' left join wl_profiles u on u.id=f.upgrade_requested_by
  where (f.requester=x.id and f.addressee=y.id) or (f.requester=y.id and f.addressee=x.id)`) || 'keine';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };

// 2) Anmelden ueber die lokale Auth und die Sitzung so ablegen wie api.js
async function sitzung(name) {
  const r = await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: name + '@skeison.test', password: 'lokal-test-1' }) });
  const d = await r.json();
  if (!r.ok) throw new Error('Anmeldung ' + name + ': ' + JSON.stringify(d));
  return { access: d.access_token, refresh: d.refresh_token, exp: Date.now() + d.expires_in * 1000, user: { id: d.user.id, email: d.user.email } };
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
async function als(name) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: 'de-DE' });
  const s = await sitzung(name);
  await ctx.addInitScript(v => localStorage.setItem('wl-session', v), JSON.stringify(s));
  // fremde Seiten (Bilder, Schriften) nicht laden
  await ctx.route(u => !u.href.startsWith(SEITE) && !u.href.startsWith(LOKAL), r => r.abort());
  const page = await ctx.newPage();
  page.fehler = [];
  page.on('pageerror', e => page.fehler.push(e.message));
  return page;
}
const bild = async (page, n) => { if (BILDER) await page.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: true }); };
const texte = async (page, sel) => (await page.locator(sel).allInnerTexts()).join(' | ');

try {
  // Eric: Freunde-Seite mit Abschnitten
  const e = await als('eric');
  await e.goto(SEITE + '/wunschliste/?seite=freunde');
  await e.waitForSelector('#fgrid', { timeout: 15000 });
  const h = await texte(e, '#app h2');
  console.log('Abschnitte:', h);
  pruefe(/Anfragen/.test(h) && /Freunde/.test(h) && /Bekannte/.test(h), 'Freunde-Seite: Abschnitte Anfragen, Freunde, Bekannte');
  pruefe((await e.locator('#fgrid .ml-badge, #fgrid [data-ml-act]').count()) > 0 || (await texte(e, '#fgrid')).includes('Anna'), 'Anna unter Freunde');
  pruefe((await texte(e, '#kgrid')).includes('Ben') && (await texte(e, '#kgrid')).includes('Finn'), 'Ben und Finn unter Bekannte');
  await bild(e, 'l1-freunde');

  // Caras Freundschaftsanfrage annehmen
  await e.locator('.requests li', { hasText: 'Cara' }).locator('[data-ml-act="accept-up"]').click();
  await e.waitForTimeout(1200);
  pruefe(zustand('Eric', 'Cara') === 'accepted/friend', 'Cara angenommen -> Freunde (Datenbank)');

  // Ben um Freundschaft bitten
  await e.locator('#kgrid [data-ml-act="upgrade"]').first().click();
  await e.waitForTimeout(1200);
  pruefe(/accepted\/known\/Eric/.test(zustand('Eric', 'Ben')) || /accepted\/known\/Eric/.test(zustand('Eric', 'Finn')), 'Freundschaftsanfrage an Bekannten gestellt (Datenbank)');

  // Doras Anfrage annehmen
  await e.locator('.requests li', { hasText: 'Dora' }).locator('[data-ml-act="accept"]').click();
  await e.waitForTimeout(1200);
  pruefe(zustand('Eric', 'Dora') === 'accepted/friend', 'Dora angenommen -> Freunde (Datenbank)');

  // Anna zurueckstufen auf ihrer Freundesseite (zwei Klicks)
  await e.goto(SEITE + '/wunschliste/?seite=freund&id=' + sql("select id from wl_profiles where name='Anna'"));
  const d = e.locator('[data-ml-act="downgrade"]');
  await d.waitFor({ timeout: 15000 });
  await d.click(); await d.click(); await e.waitForTimeout(1200);
  pruefe(zustand('Eric', 'Anna') === 'accepted/known', 'Anna zurueckgestuft -> Bekannt (Datenbank)');

  // Gaming: fremdes Profil von Ben, Personen-Fenster
  await e.goto(SEITE + '/gaming/?u=' + sql("select id from wl_profiles where name='Ben'"));
  await e.waitForTimeout(3000);
  console.log('Gaming rel-box:', await texte(e, '.rel-box'));
  await e.locator('.ml-nav').first().click();
  await e.waitForSelector('.ml-dlg[open] .ml-tabs', { timeout: 8000 });
  console.log('Reiter:', await texte(e, '.ml-tabs button'));
  pruefe((await e.locator('#mlTitle').innerText()).includes('Personen'), 'Gaming: Fenster "Personen"');
  await bild(e, 'l2-gaming-personen');

  // Groessen: Freigabe fuer Bekannte im Profil
  await e.goto(SEITE + '/wunschliste/?seite=profil');
  await e.waitForSelector('#pform', { timeout: 15000 });
  await e.locator('input[name="sizes_known"]').check();
  await e.locator('#szOk').click();
  await e.locator('#pform [type=submit]').click();
  await e.waitForTimeout(1500);
  pruefe(sql("select sizes_for_known from wl_profile_private where id=(select id from wl_profiles where name='Eric')") === 't', 'Groessen fuer Bekannte freigegeben (Datenbank)');
  pruefe(!e.fehler.length, 'Eric: keine Skriptfehler ' + e.fehler.join('; '));

  // Ben: sieht Erics Anfrage und nimmt an
  const b = await als('ben');
  await b.goto(SEITE + '/wunschliste/?seite=freunde');
  await b.waitForSelector('#fgrid', { timeout: 15000 });
  const anfr = b.locator('.requests li', { hasText: 'Eric' }).locator('[data-ml-act="accept-up"]');
  if (await anfr.count()) { await anfr.click(); await b.waitForTimeout(1200); }
  pruefe(zustand('Eric', 'Ben') === 'accepted/friend' || zustand('Eric', 'Finn') === 'accepted/known/Eric', 'Ben nimmt an -> Freunde (Datenbank)');
  pruefe(!b.fehler.length, 'Ben: keine Skriptfehler ' + b.fehler.join('; '));
} finally {
  await browser.close(); srv.close();
  fs.rmSync(ziel, { recursive: true, force: true });
}
console.log(fehler ? fehler + ' Fehler' : 'Seite gegen lokale Supabase: alles ok');
process.exit(fehler ? 1 : 0);
