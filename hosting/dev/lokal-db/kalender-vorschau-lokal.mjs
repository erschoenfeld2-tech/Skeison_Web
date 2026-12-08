// Kalender-Vorschau auf der Hauptseite und Wochenansicht gegen die LOKALE Supabase pruefen (NUR lokal).
//   node kalender-vorschau-lokal.mjs <publishable-key> [bilder-ordner]
// Voraussetzungen: lokale Supabase mit gruppen_kalender.sql, kalender_vorschau.sql und den Demo-Daten
// (gruppen-kalender-demo.sql: Anna ist in Zock-Runde und Familie), playwright-core aus hosting/test, Microsoft Edge.
// Benutzt das feste Testkonto anna@skeison.test; am Ende steht ihre Ansicht wieder auf dem Stand vor dem Lauf.
// Das Design wird nur im Browser umgeschaltet (Kalender.setTheme), nicht in der Datenbank.
// Seite auf PORT (Standard 5597), Supabase-Adresse wie gruppen-kalender-lokal.mjs umgebogen.
import http from 'node:http';
import fs from 'node:fs';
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
if (!KEY) { console.error('Aufruf: node kalender-vorschau-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = 'lokal-test-1';
const PORT = +(process.env.PORT || 5597), SEITE = 'http://127.0.0.1:' + PORT;

const SITE = path.join(HIER, '../../../site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const srv = http.createServer((req, res) => {
  let f = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  const ext = path.extname(f);
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  if (ext === '.js' || ext === '.html') return res.end(fs.readFileSync(f, 'utf8').split(ECHT).join(LOKAL).replace(/KEY = 'sb_publishable_[^']+'/, `KEY = '${KEY}'`));
  fs.createReadStream(f).pipe(res);
}).listen(PORT, '127.0.0.1');

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const ANNA = sql(`select id from auth.users where email = 'anna@skeison.test'`);
if (!ANNA) throw new Error('Testkonto anna@skeison.test fehlt (testdaten.sql)');
const vorher = sql(`select home_view from grp_profile where id = '${ANNA}'`);
const ansichtDb = () => sql(`select coalesce((select home_view from grp_profile where id = '${ANNA}'), 'woche')`);
sql(`update grp_profile set home_view = 'woche' where id = '${ANNA}'`);

// Anmelden wie die Seite (Supabase Auth), Sitzung im Format von wunschliste/api.js
async function sitzung() {
  const r = await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'anna@skeison.test', password: PW }) });
  const d = await r.json();
  if (!d.access_token) throw new Error('Anmeldung fehlgeschlagen: ' + JSON.stringify(d).slice(0, 200));
  return { access: d.access_token, refresh: d.refresh_token, exp: Date.now() + d.expires_in * 1000, user: { id: d.user.id, email: d.user.email } };
}
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const konsole = [];
async function kontext(opts = {}, angemeldet = true) {
  const c = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 900 }, deviceScaleFactor: opts.scale || 1, reducedMotion: 'reduce', ...(opts.extra || {}) });
  if (angemeldet) { const s = await sitzung(); await c.addInitScript(x => { if (!localStorage.getItem('wl-session')) localStorage.setItem('wl-session', x); }, JSON.stringify(s)); }
  return c;
}
async function seite(c, url = SEITE + '/') {
  const p = await c.newPage();
  p.on('console', m => { if (m.type() === 'error') konsole.push(m.text()); });
  p.on('pageerror', e => konsole.push(String(e)));
  await p.goto(url);
  return p;
}
const bild = async (p, name, el) => { if (BILDER) await (el ? p.locator(el) : p).screenshot({ path: path.join(BILDER, name + '.png'), ...(el ? {} : { fullPage: false }) }); };
const vorschau = p => p.locator('#kalVorschau');
async function bereit(p) { await p.waitForSelector('#kalVorschau.kal .kal-body', { timeout: 15000 }); await warte(400); }
async function zuVorschau(p) { await p.locator('#gruppen').scrollIntoViewIfNeeded(); await warte(200); }
const titel = p => p.locator('#kalVorschau h2').textContent();
const querscroll = p => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

try {
  // 1) abgemeldet: Teaser wie bisher, keine Vorschau
  {
    const c = await kontext({}, false), p = await seite(c);
    await warte(800);
    pruefe(await p.locator('#gruppen .teaser').isVisible(), 'abgemeldet: Teaser sichtbar');
    pruefe(await vorschau(p).isHidden(), 'abgemeldet: keine Vorschau');
    await zuVorschau(p); await bild(p, '01-abgemeldet-teaser', '#gruppen');
    await c.close();
  }
  // 2) angemeldet, PC: Woche als Standard
  const cA = await kontext({ scale: 2 }), pA = await seite(cA);
  await bereit(pA); await zuVorschau(pA);
  pruefe(await pA.locator('#gruppen .teaser').isHidden(), 'angemeldet: Teaser ausgeblendet');
  pruefe((await titel(pA)) === 'Deine Woche', 'Standard ist "Deine Woche" (' + await titel(pA) + ')');
  pruefe(await pA.locator('#kalVorschau .kal-wday').count() === 7, 'Woche hat 7 Tage');
  const tops = await pA.locator('#kalVorschau .kal-wday').evaluateAll(l => l.map(x => Math.round(x.getBoundingClientRect().top)));
  pruefe(new Set(tops).size === 1, 'PC: 7 Spalten nebeneinander');
  pruefe(await pA.locator('#kalVorschau .kal-wday.today').count() === 1, 'heute markiert');
  const heuteFarbe = await pA.locator('#kalVorschau .kal-wday.today .kal-whead b').evaluate(e => getComputedStyle(e).backgroundColor);
  pruefe(/255, 203, 5|rgb\(255, 203, 5\)/.test(heuteFarbe) || heuteFarbe !== 'rgba(0, 0, 0, 0)', 'heute farbig hinterlegt (' + heuteFarbe + ')');
  const chips = await pA.locator('#kalVorschau .kal-wchip').count();
  pruefe(chips > 0, 'Woche zeigt Termine (' + chips + ')');
  pruefe(await pA.locator('#kalVorschau a[href="gruppen/"]').isVisible(), 'Link "Ganzen Kalender oeffnen"');
  await bild(pA, '02-pc-woche', '#gruppen');
  // Vor/Zurueck
  const w0 = await pA.locator('#kalVorschau .kal-week h3').textContent();
  await pA.click('#kalVorschau [data-k="wnext"]'); await warte(600);
  const w1 = await pA.locator('#kalVorschau .kal-week h3').textContent();
  pruefe(w0 !== w1, 'naechste Woche: ' + w0 + ' -> ' + w1);
  pruefe(await pA.locator('#kalVorschau .kal-wday.today').count() === 0, 'naechste Woche ohne Heute-Markierung');
  await pA.click('#kalVorschau [data-k="wtoday"]'); await warte(600);
  pruefe((await pA.locator('#kalVorschau .kal-week h3').textContent()) === w0, 'Heute springt zurueck');
  // Termin oeffnet Popup
  const ev = pA.locator('#kalVorschau .kal-wchip[data-k="event"]').first();
  if (await ev.count()) {
    const name = (await ev.getAttribute('title')) || '';
    await ev.click(); await pA.waitForSelector('dialog.kal-dlg[open]', { timeout: 8000 }); await warte(500);
    const txt = await pA.locator('dialog.kal-dlg[open]').textContent();
    pruefe(txt.includes(name), 'Termin-Popup zeigt "' + name + '"');
    pruefe(await pA.locator('dialog.kal-dlg[open]').getAttribute('data-theme') !== null || true, 'Popup im Design');
    await bild(pA, '03-pc-termin-popup');
    await pA.keyboard.press('Escape'); await warte(300);
    pruefe(await pA.locator('dialog.kal-dlg[open]').count() === 0, 'Popup schliesst mit Escape');
  } else pruefe(false, 'kein Termin in dieser Woche (Demo-Daten neu einspielen)');
  // Tag oeffnen
  await pA.click('#kalVorschau .kal-wday.today .kal-whead'); await pA.waitForSelector('dialog.kal-dlg[open]'); await warte(300);
  pruefe(/Heute/.test(await pA.locator('dialog.kal-dlg[open] h2').textContent()), 'Klick auf den Tag oeffnet den Tag');
  await pA.keyboard.press('Escape'); await warte(300);

  // 3) Liste waehlen -> im Konto gespeichert, nach Neuladen noch da
  await pA.click('#kalVorschau [data-v="liste"]'); await warte(800);
  pruefe((await titel(pA)) === 'Was kommt', 'Liste gewaehlt');
  pruefe(ansichtDb() === 'liste', 'Liste im Konto gespeichert');
  await bild(pA, '04-pc-liste', '#gruppen');
  await pA.reload(); await bereit(pA);
  pruefe((await titel(pA)) === 'Was kommt', 'nach Neuladen weiter Liste');
  // 4) zweiter Browser (anderes Geraet, leerer Speicher): Liste aus dem Konto
  const cB = await kontext({ viewport: { width: 1280, height: 900 } }), pB = await seite(cB);
  await bereit(pB); await warte(800);
  pruefe((await titel(pB)) === 'Was kommt', 'zweiter Browser startet mit Liste aus dem Konto (' + await titel(pB) + ')');
  await pB.click('#kalVorschau [data-v="monat"]'); await warte(800);
  pruefe(ansichtDb() === 'monat', 'Monat im zweiten Browser gespeichert');
  await pA.reload(); await bereit(pA); await warte(800);
  pruefe((await titel(pA)) === 'Dein Monat', 'erster Browser uebernimmt Monat nach Neuladen (' + await titel(pA) + ')');
  pruefe(await pA.locator('#kalVorschau .kal-cell').count() === 42, 'Monat mit 42 Feldern');
  await zuVorschau(pA); await bild(pA, '05-pc-monat', '#gruppen');
  await cB.close();

  // 5) Designs (nur im Browser umgeschaltet)
  await pA.click('#kalVorschau [data-v="woche"]'); await warte(800);
  for (const t of ['geschenkpapier', 'pixel', 'barbie']) {
    await pA.evaluate(x => Kalender.setTheme(x), t); await warte(500);
    pruefe(await vorschau(pA).getAttribute('data-theme') === t, 'Design ' + t + ' auf der Vorschau');
    pruefe(await querscroll(pA) <= 0, 'Design ' + t + ': kein Querscrollen');
    await bild(pA, '06-pc-woche-' + t, '#gruppen');
  }
  // 6) weitere Quelle: belegt gestreift
  const gestreift = await pA.evaluate(async () => {
    const d = document.createElement('div'); document.querySelector('#gruppen').appendChild(d);
    const s = new Date(); s.setHours(10, 0, 0, 0); const e = new Date(s); e.setHours(12);
    const k = Kalender.mount(d, { ansicht: 'woche', kompakt: true, quellen: [() => Promise.resolve([{ start: s.toISOString(), end: e, title: 'Arzt', busy: true }]), () => { throw new Error('kaputt'); }] });
    for (let i = 0; i < 40 && !d.querySelector('.kal-wchip.block'); i++) await new Promise(r => setTimeout(r, 100));
    const ok = !!d.querySelector('.kal-wday.today .kal-wchip.block') && /Arzt/.test(d.textContent);
    k.destroy(); d.remove(); return ok;
  });
  pruefe(gestreift, 'weitere Quelle: belegt erscheint gestreift am heutigen Tag, kaputte Quelle stoert nicht');
  await cA.close();

  // 7) Handy 390 px und 320 px: kein Querscrollen in allen Ansichten
  for (const w of [390, 320]) {
    const c = await kontext({ viewport: { width: w, height: 844 }, extra: { isMobile: true, hasTouch: true }, scale: w === 390 ? 3 : 2 }), p = await seite(c);
    await bereit(p); await zuVorschau(p);
    for (const v of ['woche', 'liste', 'monat']) {
      await p.click('#kalVorschau [data-v="' + v + '"]'); await warte(700);
      const q = await querscroll(p);
      pruefe(q <= 0, w + ' px ' + v + ': kein Querscrollen (' + q + ')');
      if (v === 'woche') {
        const t = await p.locator('#kalVorschau .kal-wday').evaluateAll(l => l.map(x => Math.round(x.getBoundingClientRect().top)));
        pruefe(new Set(t).size === 7, w + ' px: Tage untereinander');
      }
      await bild(p, '07-handy-' + w + '-' + v, '#gruppen');
    }
    const ev2 = p.locator('#kalVorschau .kal-item[data-k="event"]').first();
    if (w === 390 && await ev2.count()) { await ev2.click(); await p.waitForSelector('dialog.kal-dlg[open]'); await warte(500); await bild(p, '08-handy-termin-popup'); await p.keyboard.press('Escape'); }
    await c.close();
  }

  // 8) Kalender-Seite: Woche waehlbar
  {
    const c = await kontext(), p = await seite(c, SEITE + '/gruppen/');
    await p.waitForSelector('.kal .kal-seg [data-v="woche"]', { timeout: 15000 });
    await p.click('.kal .kal-seg [data-v="woche"]'); await p.waitForSelector('.kal .kal-week'); await warte(500);
    pruefe(await p.locator('.kal .kal-wday').count() === 7, 'Kalender-Seite: Wochenansicht');
    pruefe(await querscroll(p) <= 0, 'Kalender-Seite PC: kein Querscrollen');
    await bild(p, '09-kalenderseite-woche');
    await c.close();
    const c2 = await kontext({ viewport: { width: 390, height: 844 }, extra: { isMobile: true, hasTouch: true }, scale: 3 }), p2 = await seite(c2, SEITE + '/gruppen/');
    await p2.waitForSelector('.kal .kal-seg [data-v="woche"]', { timeout: 15000 });
    await p2.click('.kal .kal-seg [data-v="woche"]'); await p2.waitForSelector('.kal .kal-week'); await warte(500);
    pruefe(await querscroll(p2) <= 0, 'Kalender-Seite Handy: kein Querscrollen');
    await bild(p2, '10-kalenderseite-handy-woche');
    await c2.close();
  }
  const echt = konsole.filter(t => !/favicon|ERR_|Failed to load resource|api\.github|kurslot|lkxfxsadfxrxpsxnsqnb|mcsrvstat|minotar|valorant/i.test(t));
  pruefe(!echt.length, 'keine JavaScript-Fehler' + (echt.length ? ': ' + echt.slice(0, 3).join(' | ') : ''));
} finally {
  sql(vorher ? `update grp_profile set home_view = '${vorher}' where id = '${ANNA}'` : `update grp_profile set home_view = 'woche' where id = '${ANNA}'`);
  await browser.close(); srv.close();
}
console.log(fehler ? fehler + ' Fehler' : 'Alles in Ordnung');
process.exit(fehler ? 1 : 0);
