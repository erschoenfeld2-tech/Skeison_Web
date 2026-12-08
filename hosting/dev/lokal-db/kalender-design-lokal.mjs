// Gruppen-Kalender folgt dem Wunschlisten-Design (NUR lokal): fuer alle zwoelf Designs, hell und dunkel, Computer und Handy
// jede Funktion des Kalenders oeffnen und pruefen, dass sie das Design traegt und lesbar bleibt.
//   PW_DIR=<ordner mit playwright-core> node kalender-design-lokal.mjs <publishable-key> [bilder-ordner]
// Voraussetzungen: lokale Supabase mit testdaten.sql und gruppen-kalender-demo.sql (Eric hat Gruppen, Events, eine
// Abstimmung, Caras Geburtstag, den privaten Eintrag "Arzt" und eine offene Einladung von Anna), Microsoft Edge.
// Der Test stellt Erics Design (wl_profiles.theme) nacheinander auf jedes Design und am Ende wieder zurueck.
// Geprueft je Ansicht/Fenster:
//   - data-theme am Kalender und an jedem offenen Fenster = Design des Kontos, auf /gruppen/ auch an der Seite
//   - Hintergrund des Kalenders = Flaechenfarbe des Designs (--panel, bei Pixel die graue Inventar-Flaeche)
//   - keine Flaeche mehr in den festen Kalenderfarben (schwarz/gelb), solange ein Design gesetzt ist
//   - Kontrast jeder sichtbaren Schrift zu ihrem Hintergrund mindestens 3:1 (gedimmte Tage anderer Monate ausgenommen)
// Orte: /gruppen/ (Monat, Liste, Event, Abstimmung, Geburtstag, privater Eintrag, Neu, Event-Formular, Gruppen, Neues,
// Einstellungen, Leiste unten am Handy), /wunschliste/ (Einladungskarte auf der Uebersicht, Kalender unter "Besorgen"),
// /games/ (Reiter Kalender samt Event-Fenster).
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
if (!KEY) { console.error('Aufruf: node kalender-design-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = 'lokal-test-1';
const PORT = +(process.env.PORT || 5596), SEITE = 'http://localhost:' + PORT;
// NUR: Designs einschraenken (z. B. NUR=pixel,gold), FORMEN: pc,handy, MODI: light,dark
const THEMES = (process.env.NUR || 'polarlicht,geschenkpapier,pixel,kaufhaus,magazin,weihnacht,ostern,herbst,winter,gold,sommer,barbie').split(',');
const FORMEN = (process.env.FORMEN || 'pc,handy').split(','), MODI = (process.env.MODI || 'light,dark').split(',');

const SITE = path.join(HIER, '../../../site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  let f = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  const ext = path.extname(f);
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  if (ext === '.js' || ext === '.html') return res.end(fs.readFileSync(f, 'utf8').split(ECHT).join(LOKAL).replace(/KEY = 'sb_publishable_[^']+'/, `KEY = '${KEY}'`));
  fs.createReadStream(f).pipe(res);
}).listen(PORT, '127.0.0.1');

let fehler = 0, ok = 0;
const pruefe = (c, msg) => { if (c) ok++; else { console.log('FEHLER ' + msg); fehler++; } };
const warte = ms => new Promise(r => setTimeout(r, ms));
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const ERIC = sql(`select id from auth.users where email = 'eric@skeison.test'`);
if (!ERIC) { console.error('Testkonto eric@skeison.test fehlt (testdaten.sql)'); process.exit(2); }
if (sql(`select count(*) from grp_groups where description like '%[Demo]%'`) === '0') { console.error('Demo-Daten fehlen (gruppen-kalender-demo.sql)'); process.exit(2); }
const VORHER = sql(`select theme from wl_profiles where id = '${ERIC}'`);

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const pfehler = [];
const FORM = {
  pc: { viewport: { width: 1280, height: 900 } },
  handy: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
};
async function neu(form, mode) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: mode, deviceScaleFactor: 1, ...FORM[form] });
  await ctx.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL)), r => r.abort());
  await ctx.addInitScript(m => { try { localStorage.setItem('wl-mode', m); } catch (e) {} }, mode);
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  p.on('dialog', d => d.dismiss());
  return p;
}
const dlg = p => p.locator('dialog.kal-dlg[open]').last();
async function schliessen(p) { for (let i = 0; i < 6 && await p.locator('dialog.kal-dlg[open]').count(); i++) { await p.keyboard.press('Escape'); await warte(120); } }

// Im Browser: Design-Zuordnung, Hintergrund, feste Kalenderfarben und Kontrast aller sichtbaren Schrift pruefen
function messen(arg) {
  const { theme, seite } = arg;
  const fehl = [];
  function parse(s) {
    let m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(s);
    if (m) return [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]];
    m = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)/.exec(s);
    if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] == null ? 1 : +m[4]];
    return null;
  }
  // eine Probe-Farbe ueber ein Element aufloesen (Variablen wie --panel koennen Hex, rgba oder color-mix sein)
  function farbe(el, v) {
    const d = document.createElement('i'); d.style.cssText = 'position:absolute;width:0;height:0;color:' + v;
    el.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return parse(c);
  }
  const over = (a, b) => [a[0] * a[3] + b[0] * (1 - a[3]), a[1] * a[3] + b[1] * (1 - a[3]), a[2] * a[3] + b[2] * (1 - a[3]), 1];
  function hinter(el) {
    const st = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c[3] > 0) { st.push(c); if (c[3] >= 1) break; }
      if (e.matches('dialog[open]')) break;
    }
    let b = [255, 255, 255, 1];
    for (let i = st.length - 1; i >= 0; i--) b = over(st[i], b);
    return b;
  }
  const lum = c => { const f = x => { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const kontrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const hex = c => '#' + c.slice(0, 3).map(x => Math.round(x).toString(16).padStart(2, '0')).join('');
  const name = el => el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '');
  const FEST = ['#0a0a0b', '#141416', '#1c1c20', '#ffcb05', '#18181b', '#1d1d21'];

  const roots = [...document.querySelectorAll('.kal, dialog.kal-dlg[open]')];
  if (!roots.length) fehl.push('kein Kalender auf der Seite');
  for (const r of roots) {
    if (r.getAttribute('data-theme') !== theme) fehl.push(name(r) + ': data-theme=' + r.getAttribute('data-theme'));
    const soll = farbe(r, theme === 'pixel' ? 'var(--px-face)' : 'var(--panel)'), ist = parse(getComputedStyle(r).backgroundColor);
    if (!soll || !ist || Math.abs(soll[0] - ist[0]) + Math.abs(soll[1] - ist[1]) + Math.abs(soll[2] - ist[2]) > 3) fehl.push(name(r) + ': Hintergrund ' + (ist && hex(ist)) + ' statt ' + (soll && hex(soll)));
  }
  if (seite && document.body.getAttribute('data-theme') !== theme) fehl.push('Seite: body data-theme=' + document.body.getAttribute('data-theme'));
  const scope = roots.concat(seite ? [...document.querySelectorAll('.grp-bar')] : []);
  let min = 99, n = 0;
  for (const r of scope) for (const el of [r, ...r.querySelectorAll('*')]) {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const bg = parse(cs.backgroundColor);
    if (bg && bg[3] >= .99 && FEST.includes(hex(bg)) && !el.closest('.kal-qr, .kal-dots')) fehl.push(name(el) + ': feste Kalenderfarbe ' + hex(bg));
    const text = [...el.childNodes].filter(t => t.nodeType === 3).map(t => t.textContent).join('').trim();
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height || el.closest('[disabled], .kal-qr, svg')) continue;
    let dim = false;
    for (let e = el; e && e !== document.body; e = e.parentElement) if (+getComputedStyle(e).opacity < .9) { dim = true; break; }
    if (dim) continue;
    const b = hinter(el), c = parse(cs.color);
    if (!c) continue;
    const k = kontrast(over(c, b), b);
    n++; min = Math.min(min, k);
    if (k < 3) fehl.push(name(el) + ' "' + text.slice(0, 24) + '": Kontrast ' + k.toFixed(2) + ' (' + hex(c) + ' auf ' + hex(b) + ')');
  }
  return { fehl: [...new Set(fehl)].slice(0, 12), min: Math.round(min * 100) / 100, n };
}

const tief = {};
async function pruefen(p, wo, opt = {}) {
  await warte(opt.ms || 250);
  const r = await p.evaluate(messen, { theme: opt.theme, seite: !!opt.seite });
  pruefe(!r.fehl.length && r.n > 0, wo + ': ' + (r.fehl.join(' | ') || 'keine Schrift gefunden'));
  const k = wo.split(' ')[0];
  tief[k] = Math.min(tief[k] ?? 99, r.min);
  if (BILDER && opt.bild !== false) await p.screenshot({ path: path.join(BILDER, wo.replace(/[^a-z0-9-]+/gi, '-').replace(/-+$/, '') + '.png') });
}
async function klick(p, sel) { await p.locator(sel).first().click(); await p.waitForSelector('dialog.kal-dlg[open]', { timeout: 8000 }); }

try {
  for (const form of FORMEN) for (const mode of MODI) {
    const p = await neu(form, mode);
    const handy = form === 'handy';
    await p.goto(SEITE + '/gruppen/');
    await p.waitForSelector('#login:not([hidden]), #out:not([hidden])');
    await p.fill('#login [name=email]', 'eric@skeison.test'); await p.fill('#login [name=password]', PW);
    await p.click('#login [type=submit]');
    await p.waitForSelector('.kal-top', { timeout: 15000 });
    for (const theme of THEMES) {
      sql(`update wl_profiles set theme = '${theme}' where id = '${ERIC}'`);
      const T = `${theme} ${mode} ${form}`, o = { theme };
      await p.goto(SEITE + '/gruppen/');
      await p.waitForSelector(`.kal[data-theme="${theme}"] .kal-top`, { timeout: 15000 });
      await p.waitForSelector('.kal-body .kal-grid, .kal-body .kal-list, .kal-body .kal-empty', { timeout: 15000 });
      await p.click('.kal-seg [data-v="monat"]'); await p.waitForSelector('.kal-grid');
      await pruefen(p, `${T} 01-monat`, { ...o, seite: true });
      await p.click('.kal-seg [data-v="liste"]'); await p.waitForSelector('.kal-list');
      await pruefen(p, `${T} 02-liste`, { ...o, seite: true });
      pruefe(await p.locator('.kal-banner.invite').count() > 0, `${T}: Einladung von Anna als Hinweis oben`);
      await klick(p, '.kal-list .kal-item[data-k="event"]'); await pruefen(p, `${T} 03-event`, o);
      pruefe(await dlg(p).locator('.kal-ans').count() === 3, `${T}: Zusagen-Knoepfe im Event`);
      await schliessen(p);
      await klick(p, '.kal-banner.poll'); await pruefen(p, `${T} 04-abstimmung`, o);
      pruefe(await dlg(p).locator('.kal-vote').count() > 0, `${T}: Abstimmen-Knoepfe`);
      await schliessen(p);
      if (await p.locator('.kal-item.bday').count()) { await klick(p, '.kal-item.bday'); await pruefen(p, `${T} 05-geburtstag`, o); await schliessen(p); }
      else pruefe(false, `${T}: Caras Geburtstag fehlt in der Liste`);
      if (await p.locator('.kal-item.block').count()) { await klick(p, '.kal-item.block'); await pruefen(p, `${T} 06-privat`, o); await schliessen(p); }
      else pruefe(false, `${T}: privater Eintrag "Arzt" fehlt in der Liste`);
      await klick(p, handy ? '#bar [data-b="new"]' : '.kal-tools [data-k="new"]'); await pruefen(p, `${T} 07-neu`, o);
      await dlg(p).locator('[data-n="event"]').click(); await p.waitForSelector('dialog.kal-dlg[open] .kal-form');
      await pruefen(p, `${T} 08-event-formular`, o);
      const schema = await dlg(p).locator('.kal-form input:not([type=checkbox]):not([type=radio])').first().evaluate(e => getComputedStyle(e).colorScheme);
      const hell = mode === 'light' && ['geschenkpapier', 'kaufhaus', 'magazin', 'ostern', 'winter', 'sommer', 'barbie'].includes(theme);
      pruefe(schema === (hell ? 'light' : 'dark'), `${T}: Eingabefelder color-scheme ${schema}`);
      await schliessen(p);
      await klick(p, handy ? '#bar [data-b="groups"]' : '.kal-chips [data-k="groups"]'); await pruefen(p, `${T} 09-gruppen`, o); await schliessen(p);
      await klick(p, handy ? '#bar [data-b="bell"]' : '.kal-tools [data-k="bell"]'); await pruefen(p, `${T} 10-neues`, o); await schliessen(p);
      await klick(p, handy ? '#bar [data-b="settings"]' : '.kal-tools [data-k="settings"]'); await pruefen(p, `${T} 11-einstellungen`, o); await schliessen(p);

      // Wunschliste: Einladungskarte auf der Uebersicht (Design der Seite) und Kalender unter "Besorgen"
      await p.goto(SEITE + '/wunschliste/');
      await p.waitForSelector('.banner.grp-inv', { timeout: 15000 });
      const karte = await p.evaluate(t => document.body.getAttribute('data-theme') === t, theme);
      pruefe(karte, `${T}: Wunschliste-Uebersicht mit Einladungskarte im Design`);
      if (BILDER) await p.locator('.banner.grp-inv').first().screenshot({ path: path.join(BILDER, `${theme}-${mode}-${form}-12-wunschliste-einladung.png`) });
      await p.goto(SEITE + '/wunschliste/?seite=kalender');
      await p.waitForSelector(`#kalBox.kal[data-theme="${theme}"] .kal-body :is(.kal-grid, .kal-list)`, { timeout: 15000 });
      await p.locator('#kalBox').scrollIntoViewIfNeeded();
      await pruefen(p, `${T} 13-wunschliste-kalender`, o);
      // Games: Reiter Kalender, Event-Fenster
      await p.goto(SEITE + '/games/');
      await p.waitForSelector('#tabs [data-v="kalender"]', { timeout: 20000 });
      await p.click('#tabs [data-v="kalender"]');
      await p.waitForSelector(`#gkal.kal[data-theme="${theme}"] .kal-body :is(.kal-grid, .kal-list)`, { timeout: 15000 });
      await pruefen(p, `${T} 14-games-kalender`, o);
      await p.locator('#gkal .kal-seg [data-v="liste"]').click(); await p.waitForSelector('#gkal .kal-list');
      await klick(p, '#gkal .kal-list .kal-item[data-k="event"]'); await pruefen(p, `${T} 15-games-event`, o); await schliessen(p);
      console.log('ok    ' + T);
    }
    await p.context().close();
  }
  pruefe(!pfehler.length, 'keine Skriptfehler ' + [...new Set(pfehler)].join('; '));
} catch (err) {
  console.log('FEHLER Ablauf: ' + err.message.split('\n')[0]);
  for (const ctx of browser.contexts()) for (const p of ctx.pages()) if (BILDER) await p.screenshot({ path: path.join(BILDER, 'fehler.png') }).catch(() => {});
  fehler++;
} finally {
  await browser.close(); srv.close();
  sql(`update wl_profiles set theme = '${VORHER}' where id = '${ERIC}'`);
}
console.log('Niedrigster Kontrast je Design: ' + Object.entries(tief).map(([k, v]) => k + ' ' + v).join(', '));
console.log(fehler ? fehler + ' Fehler (' + ok + ' ok)' : 'Kalender folgt dem Design: alles ok (' + ok + ' Pruefungen)');
process.exit(fehler ? 1 : 0);
