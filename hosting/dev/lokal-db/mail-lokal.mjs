// "Passwort vergessen" gegen die LOKALE Supabase pruefen (NUR lokal). Die Mails faengt Mailpit ab (http://127.0.0.1:54324).
//   node mail-lokal.mjs <publishable-key> [bilder-ordner]
// Ablauf: Seite mit lokaler Adresse auf :5577 ausliefern, als "dora" "Passwort vergessen?" ausfuellen, Mail in Mailpit
// lesen (Betreff, deutscher Text, Link), Link oeffnen, neues Passwort setzen, mit dem neuen Passwort anmelden,
// Hinweis-Mail "Passwort geaendert" pruefen, denselben Link erneut oeffnen (muss als abgelaufen gemeldet werden).
// Danach wird das Passwort wieder auf "lokal-test-1" gesetzt.
// Voraussetzung: lokale Supabase laeuft mit supabase/config.jsonc dieses Stands (Vorlagen), playwright-core, Microsoft Edge.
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
if (!KEY) { console.error('Aufruf: node mail-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', MAILPIT = 'http://127.0.0.1:54324', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co';
const WER = 'dora@skeison.test', NEU = 'neues-pw-' + Date.now();

const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'skeison-mail-'));
fs.cpSync(path.join(HIER, '../../../site'), ziel, { recursive: true });
const ersetze = (d, fn) => { const f = path.join(ziel, d); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
ersetze('wunschliste/api.js', s => s.replace(ECHT, LOKAL).replace(/KEY = '[^']+'/, `KEY = '${KEY}'`));
ersetze('wunschliste/index.html', s => s.replace('connect-src ' + ECHT, 'connect-src ' + LOKAL));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const srv = http.createServer((req, res) => {
  let f = path.join(ziel, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(5577);
const SEITE = 'http://localhost:5577/wunschliste/';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const bild = async (p, n) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png') }); };
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
// Neueste Mail an WER mit passendem Betreff (wartet bis 15 s)
async function mail(betreff) {
  for (let i = 0; i < 30; i++) {
    const l = await (await fetch(MAILPIT + '/api/v1/search?query=' + encodeURIComponent('to:' + WER))).json();
    const m = (l.messages || []).find(x => x.Subject === betreff);
    if (m) return (await fetch(MAILPIT + '/api/v1/message/' + m.ID)).json();
    await warte(500);
  }
  return null;
}

await fetch(MAILPIT + '/api/v1/messages', { method: 'DELETE' });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: 'de-DE', deviceScaleFactor: 2 });
await ctx.route(u => !u.href.startsWith('http://localhost:5577') && !u.href.startsWith(LOKAL) && !u.href.startsWith('http://127.0.0.1:5432'), r => r.abort());
const page = await ctx.newPage();
const pfehler = [];
page.on('pageerror', e => pfehler.push(e.message));

try {
  // 1) Passwort vergessen ausfuellen
  await page.goto(SEITE + '?login');
  await page.fill('#loginForm input[name=email]', WER);
  await page.click('#loginForm .forgot-open');
  pruefe(await page.isVisible('#forgotForm'), 'Formular "Passwort vergessen" erscheint');
  pruefe(await page.inputValue('#forgotForm input[name=email]') === WER, 'eingegebene Adresse wird mitgenommen');
  await page.click('#forgotForm [type=submit]');
  await page.waitForFunction(() => /unterwegs/.test(document.querySelector('#forgotForm .msg').textContent), null, { timeout: 10000 });
  pruefe(true, 'Meldung "Mail ist unterwegs"');
  await bild(page, '1-passwort-vergessen');

  // unbekannte Adresse: gleiche Antwort, keine Mail
  await page.fill('#forgotForm input[name=email]', 'gibtsnicht@skeison.test');
  await page.click('#forgotForm [type=submit]');
  await warte(1500);
  pruefe(/unterwegs/.test(await page.textContent('#forgotForm .msg')), 'unbekannte Adresse: gleiche Antwort (verraet nichts)');

  // 2) Mail lesen
  const m = await mail('Neues Passwort für Skeison');
  pruefe(!!m, 'Mail "Neues Passwort für Skeison" angekommen');
  const html = m ? m.HTML : '';
  pruefe(/Neues Passwort festlegen/.test(html) && /#ffcb05/.test(html), 'Mail deutsch und im Seitendesign');
  pruefe(!/<img/i.test(html), 'Mail ohne Bilder/Zaehlpixel');
  const link = ((html.match(/href="([^"]+verify[^"]+)"/) || [])[1] || '').replace(/&amp;/g, '&');
  pruefe(/type=recovery/.test(link) && /redirect_to=(http:\/\/|http%3A%2F%2F)localhost(:|%3A)5577(\/|%2F)wunschliste/.test(link), 'Link fuehrt zurueck zur Wunschliste');
  if (BILDER && html) { const mp = await ctx.newPage(); await mp.setViewportSize({ width: 640, height: 700 }); await mp.setContent(html); await mp.screenshot({ path: path.join(BILDER, '2-mail-passwort.png') }); await mp.close(); }

  // 3) Link oeffnen -> neues Passwort festlegen
  await page.goto(link);
  await page.waitForSelector('.force-pw', { timeout: 15000 });
  pruefe(/Link aus der Mail/.test(await page.textContent('.force-pw')), 'Seite "Neues Passwort festlegen" nach dem Link');
  pruefe(!/access_token/.test(page.url()), 'Schluessel aus der Adresse entfernt');
  await bild(page, '3-neues-passwort');
  await page.fill('.force-pw input[name=pw]', NEU);
  await page.fill('.force-pw input[name=pw2]', NEU);
  await page.click('.force-pw [type=submit]');
  await page.waitForSelector('.force-pw', { state: 'detached', timeout: 15000 });
  pruefe(await page.evaluate(() => document.body.classList.contains('is-in')), 'danach angemeldet in der Wunschliste');
  await bild(page, '4-angemeldet');

  // 4) mit neuem Passwort anmelden (Auth direkt)
  const r = await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: WER, password: NEU }) });
  pruefe(r.ok, 'Anmeldung mit dem neuen Passwort klappt');
  pruefe(!!(await mail('Dein Skeison-Passwort wurde geändert')), 'Hinweis-Mail "Passwort geändert" verschickt');

  // 5) Link ein zweites Mal: abgelaufen
  const p2 = await ctx.newPage();
  await p2.evaluate(() => localStorage.clear()).catch(() => {});
  await p2.goto(SEITE);
  await p2.evaluate(() => localStorage.clear());
  await p2.goto(link);
  await p2.waitForFunction(() => /abgelaufen/.test((document.querySelector('#forgotForm .msg') || {}).textContent || ''), null, { timeout: 15000 });
  pruefe(await p2.isVisible('#forgotForm'), 'zweiter Klick: "Link abgelaufen", Formular fuer neuen Link offen');
  await bild(p2, '5-link-abgelaufen');
  pruefe(!pfehler.length, 'keine Skriptfehler auf der Seite' + (pfehler.length ? ': ' + pfehler.join(' | ') : ''));
} finally {
  // Testkonto zuruecksetzen
  sql(`update auth.users set encrypted_password = crypt('lokal-test-1', gen_salt('bf')) where email = '${WER}'`);
  await browser.close(); srv.close();
}
console.log(fehler ? fehler + ' Fehler' : 'Alle Pruefungen bestanden.');
process.exit(fehler ? 1 : 0);
