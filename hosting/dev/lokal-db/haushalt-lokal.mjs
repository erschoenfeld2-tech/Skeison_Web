// Haushaltsmanager wie ein Nutzer gegen die LOKALE Supabase pruefen (NUR lokal).
//   PW_DIR=<ordner mit playwright-core> node haushalt-lokal.mjs <publishable-key> [bilder-ordner]
// Voraussetzungen: lokale Supabase mit supabase/haushalt.sql, Testkonten aus testdaten.sql, Microsoft Edge.
// Ablauf: Anna legt einen Haushalt an, nimmt Vorlagen, hakt ab und nimmt zurueck, laedt Ben per Link ein,
// Ben tritt bei und sieht seine Aufgaben, Anna legt eine Gruppe an. Am Ende werden die Haushalte wieder geloescht.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
let chromium, devices;
for (const p of [path.join(HIER, '../../test/package.json'), process.env.PW_DIR && path.join(process.env.PW_DIR, 'package.json')].filter(Boolean)) {
  try { ({ chromium, devices } = createRequire(p)('playwright-core')); break; } catch (e) { /* naechster Ort */ }
}
if (!chromium) throw new Error('playwright-core fehlt: in hosting/test "npm ci --ignore-scripts" oder PW_DIR setzen');
const KEY = process.argv[2], BILDER = process.argv[3];
if (!KEY) { console.error('Aufruf: node haushalt-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = 'lokal-test-1';

const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'skeison-haushalt-'));
fs.cpSync(path.join(HIER, '../../../site'), ziel, { recursive: true });
const ersetze = (d, fn) => { const f = path.join(ziel, d); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
ersetze('wunschliste/api.js', s => s.replace(ECHT, LOKAL).replace(/KEY = '[^']+'/, `KEY = '${KEY}'`));
ersetze('haushalt/haushalt.js', s => s.replace(ECHT, LOKAL).replace(/KEY = '[^']+'/, `KEY = '${KEY}'`));
ersetze('haushalt/index.html', s => s.replace('connect-src ' + ECHT, 'connect-src ' + LOKAL));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  let f = path.join(ziel, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(5579);
const BASIS = 'http://localhost:5579/haushalt/';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const aufraeumen = () => sql(`delete from public.hh_households where id in (select household_id from public.hh_members m join public.wl_profiles p on p.id = m.user_id where p.name in ('Anna','Ben','Cara'));
  delete from public.hh_settings where user_id in (select id from public.wl_profiles where name in ('Anna','Ben','Cara'));
  delete from public.hh_devices where user_id in (select id from public.wl_profiles where name in ('Anna','Ben','Cara'));`);
aufraeumen();

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const pfehler = [];
async function neu(opts) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: 2, viewport: { width: 1280, height: 880 }, ...opts });
  await ctx.route(u => !(u.href.startsWith('http://localhost:5579') || u.href.startsWith(LOKAL)), r => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  return p;
}
const bild = async (p, n, full) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!full }); };
async function anmelden(p, wer) {
  await p.waitForSelector('#login');
  await p.fill('#em', wer + '@skeison.test'); await p.fill('#pw', PW);
  await p.click('#login button[type=submit]');
}

try {
  // 1) Anna: Anmelden, Haushalt anlegen
  const a = await neu();
  await a.goto(BASIS);
  await bild(a, '01-anmelden');
  await anmelden(a, 'anna');
  await a.waitForSelector('[data-new-house]');
  pruefe(/Willkommen, Anna/.test(await a.textContent('main')), 'Ohne Haushalt: Willkommen mit Anlegen und Beitreten');
  await bild(a, '02-willkommen');
  await a.click('[data-new-house]');
  await a.fill('#hN', 'WG Sonnenweg');
  await a.click('[data-emoji] button:nth-child(2)');
  await bild(a, '03-haushalt-anlegen');
  await a.click('[data-submit]');
  await a.waitForSelector('.hello');
  pruefe((await a.textContent('#hhName')) === 'WG Sonnenweg', 'Haushalt angelegt und gewaehlt');

  // 2) Vorlagen: Spuelmaschine (abwechselnd), Bad putzen, Muell an festen Tagen
  await a.click('[data-v=aufgaben]');
  await a.click('[data-tpl]');
  await bild(a, '04-vorlagen');
  await a.click('.tpl [data-i="0"]');
  await a.waitForSelector('#fT');
  pruefe((await a.inputValue('#fT')) === 'Spülmaschine ausräumen', 'Vorlage fuellt das Formular');
  await a.click('[data-submit]');
  await a.waitForSelector('.task');
  await a.click('[data-tpl]'); await a.click('.tpl [data-i="3"]'); await a.waitForSelector('#fT'); await a.click('[data-submit]'); await warte(500);
  await a.click('[data-new]');
  await a.fill('#fT', 'Müll rausbringen');
  await a.click('[data-emoji] button:nth-child(4)');
  await a.fill('#fA', 'Küche');
  await a.click('[data-days] [data-i="0"]'); await a.click('[data-days] [data-i="3"]');
  await a.click('[data-seg=effort] [data-val="1"]');
  await a.click('[data-seg=mode] [data-val="frei"]');
  pruefe(await a.isHidden('#fWhoWrap'), '"Wer Zeit hat": keine Person auswaehlen');
  await bild(a, '05-aufgabe-anlegen');
  await a.click('[data-submit]');
  await a.waitForFunction(() => document.querySelectorAll('.task').length === 3);
  pruefe(/Mo, Do/.test(await a.textContent('main')), 'Muell: Wochentage Mo, Do in der Liste');
  await bild(a, '06-aufgaben', true);

  // 3) Heute: abhaken und zuruecknehmen
  await a.click('[data-v=heute]');
  await a.waitForSelector('.hello');
  const offen = await a.$$eval('.tasks .task:not(.done)', x => x.length);
  pruefe(offen === 3, 'Heute: drei offene Aufgaben fuer Anna (' + offen + ')');
  await bild(a, '07-heute', true);
  await a.click('.task[data-t] .check');
  await a.waitForSelector('#toast.show');
  pruefe(await a.waitForFunction(() => /erledigt · \+\d Punkt/.test(document.getElementById('toastText').textContent)).then(() => true, () => false), 'Meldung mit Punkten');
  await a.waitForFunction(() => /1\/3/.test(document.querySelector('.ring').textContent));
  pruefe(true, 'Fortschritt 1/3');
  await bild(a, '08-heute-abgehakt');
  await a.click('#toastBtn');
  await a.waitForFunction(() => /0\/3/.test(document.querySelector('.ring').textContent));
  pruefe(true, 'Rueckgaengig');

  // 4) Details und Verschieben
  await a.click('.task[data-t] .more');
  await a.waitForSelector('#dlg[open] [data-by]');
  await bild(a, '09-details');
  await a.click('#dlgFoot [data-snooze]');
  await a.waitForFunction(() => document.querySelectorAll('.tasks')[0].querySelectorAll('.task').length === 2);
  pruefe(true, 'Auf morgen verschieben');

  // 5) Einladen
  await a.click('[data-v=haushalt]');
  await a.click('[data-invite]');
  await a.waitForSelector('.code');
  const code = (await a.textContent('.code')).trim();
  pruefe(/^[A-Z0-9]{8}$/.test(code), 'Einladungscode ' + code);
  await bild(a, '10-einladen');
  await a.keyboard.press('Escape');

  // 6) Ben oeffnet den Link (Handy), meldet sich an und tritt bei
  const b = await neu({ ...devices['Pixel 7'], colorScheme: 'dark' });
  await b.goto(BASIS + '?code=' + code);
  await anmelden(b, 'ben');
  await b.waitForSelector('#dlg[open] #jPrev .row');
  pruefe(/WG Sonnenweg/.test(await b.textContent('#jPrev')), 'Ben sieht die Vorschau der Einladung');
  await bild(b, '11-handy-beitreten');
  await b.click('[data-submit]');
  await b.waitForSelector('.hello');
  pruefe((await b.textContent('#hhName')) === 'WG Sonnenweg', 'Ben ist im Haushalt');
  await bild(b, '12-handy-heute', true);

  // 7) Anna: Gruppe anlegen, Rotation zeigt Reihenfolge
  await a.reload(); await a.waitForSelector('.hello');
  await a.click('[data-v=haushalt]');
  pruefe((await a.$$eval('[data-member]', x => x.length)) === 1, 'Anna sieht Ben als Mitglied');
  await a.click('button[data-group=""]');
  await a.fill('#gN', 'Küchendienst');
  await a.click('#dlg .people label:nth-child(1)'); await a.click('#dlg .people label:nth-child(2)');
  await bild(a, '13-gruppe');
  await a.click('[data-submit]');
  await a.waitForSelector('.row[data-group]');
  await bild(a, '14-haushalt', true);
  await a.click('[data-v=aufgaben]');
  await a.click('.task:has-text("Spülmaschine") .more');
  await a.click('#dlgFoot [data-edit]');
  pruefe(/Anna → Ben/.test(await a.textContent('#fRotHint')), 'Rotation: Reihenfolge Anna -> Ben');
  await bild(a, '15-bearbeiten-rotation');
  await a.keyboard.press('Escape');

  // 8) Ben am Handy: Fenster als Blatt, Zurueck schliesst es
  await b.reload(); await b.waitForSelector('.hello');
  await b.click('[data-v=aufgaben]');
  await b.click('[data-new]');
  await b.waitForSelector('#dlg[open]');
  await bild(b, '16-handy-neue-aufgabe');
  await b.goBack();
  await warte(400);
  pruefe(!(await b.$('#dlg[open]')), 'Zurueck schliesst das Fenster am Handy');
  await b.click('[data-v=haushalt]');
  await bild(b, '17-handy-haushalt', true);

  // 9) Maschinen: Anna legt Spuel- und Waschmaschine an (Vorschlaege), startet die Waschmaschine
  await a.click('[data-v=heute]');
  await a.click('.mach.add');
  await a.click('#dlg [data-preset="0"]');
  pruefe((await a.inputValue('#mN')) === 'Spülmaschine' && (await a.inputValue('#mM')) === '150', 'Vorschlag Spuelmaschine fuellt Name und Dauer');
  await bild(a, '18-maschine-anlegen');
  await a.click('[data-submit]');
  await a.waitForSelector('.mach[data-mstart]');
  await a.click('[data-v=haushalt]'); await a.click('[data-mnew]'); await a.click('#dlg [data-preset="1"]'); await a.fill('#mM', '95'); await a.click('[data-submit]');
  await a.waitForSelector('[data-medit]:nth-child(2)');
  await a.click('[data-v=heute]');
  await a.click('.mach:has-text("Waschmaschine")');
  await a.waitForSelector('.mach.running');
  pruefe(/noch 1:3\d h/.test(await a.textContent('.mach.running')), 'Waschmaschine laeuft mit Restzeit');
  await bild(a, '19-maschine-laeuft');
  await a.click('.mach.running');
  await a.waitForSelector('#dlg[open] [data-cancel]');
  await bild(a, '20-maschine-details');
  await a.click('#dlgFoot [data-submit]');
  await a.waitForFunction(() => !document.querySelector('.mach.running'));
  pruefe(true, 'Schon fertig: ausgeraeumt');
  await a.click('.mach:has-text("Spülmaschine")');
  await a.waitForSelector('.mach.running');

  // 10) Statistik und Haushaltssieger (Anna hakt eine Aufgabe ab, damit es Punkte gibt)
  await a.click('.tasks .task[data-t] .check'); await a.waitForSelector('#toast.show');
  await a.click('[data-v=haushalt]');
  await a.waitForSelector('.stat-t');
  const zeile = await a.textContent('.stat-t tr:has-text("Waschmaschine")');
  pruefe(/Waschmaschine\s*1\s*1\s*1\s*1/.test(zeile.replace(/\s+/g, ' ')), 'Statistik zaehlt die Waschmaschine (' + zeile.replace(/\s+/g, ' ').trim() + ')');
  pruefe(await a.waitForSelector('.winner', { timeout: 5000 }).then(() => true, () => false), 'Haushaltssieger wird gezeigt');
  await bild(a, '21-statistik', true);
  await a.click('[data-edit-house]');
  await a.click('#dlg [data-seg=win] [data-val="0"]');
  await a.click('[data-submit]');
  await a.waitForFunction(() => !document.querySelector('.winner'));
  pruefe(true, 'Haushaltssieger abschaltbar');
  await b.reload(); await b.waitForSelector('.hello');
  pruefe(/Spülmaschine/.test(await b.textContent('.machs')) && await b.$('.mach.running') !== null, 'Ben sieht die laufende Spuelmaschine');
  await bild(b, '22-handy-maschinen', true);

  pruefe(pfehler.length === 0, 'Keine Skriptfehler' + (pfehler.length ? ': ' + pfehler.join(' | ') : ''));
} catch (e) {
  console.error(String(e).slice(0, 300)); fehler++;
  try { for (const p of browser.contexts().flatMap(c => c.pages())) await p.screenshot({ path: path.join(BILDER || os.tmpdir(), "fehler-" + Math.random().toString(36).slice(2, 6) + ".png") }); } catch (x) {}
} finally {
  await browser.close(); srv.close();
  if (!process.env.BEHALTEN) aufraeumen();
}
console.log(fehler ? fehler + ' Fehler' : 'Alles ok');
process.exit(fehler ? 1 : 0);
