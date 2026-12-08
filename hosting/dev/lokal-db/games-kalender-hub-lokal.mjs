// Skeison Games Phase 4: Reiter Kalender (Gruppen-Kalender, "Treffen starten" aus einem Zock-Event, Ergebnis als Spielrunde)
// und Reiter Hub (Profil-Fenster mit Kartenabenden und Vitrine) gegen die lokale Supabase, hell und dunkel, Desktop und Handy.
// Aufruf: node games-kalender-hub-lokal.mjs <publishable-key> [bilder-ordner]   (BEHALTEN=1 laesst die Testdaten stehen)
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
if (!KEY) { console.error('Aufruf: node games-kalender-hub-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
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
}).listen(5585);
const BASIS = 'http://localhost:5585/games/';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const bild = async (p, n, full) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!full }); };
const psql = (args, input) => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', ...args], { encoding: 'utf8', input }).trim();
const sql = q => psql(['-tA', '-c', q]);
const id = n => `(select id from auth.users where email = lower('${n}') || '@skeison.test')`; // ueber die feste Test-Adresse, Wegwerf-Konten anderer Tests heissen gleich
// Als Person (auth.uid()) ausfuehren, letzte Zeile zurueck
const als = (wer, q) => sql(`select set_config('request.jwt.claim.sub', ${id(wer)}::text, false); ${q}`).split('\n').pop();
const aufraeumen = () => {
  sql(`delete from public.grp_groups where name in ('Kartenclub', 'Hugos Runde') and created_by in (${id('Eric')}, ${id('Hugo')});`);
  sql(`delete from public.sp_meetings where created_by = ${id('Eric')} and id::text not like 'dede0000-%';`);
  sql(`delete from public.sc_cards where id::text like 'de51b000-%';`);
};

aufraeumen();
// Gruppe "Kartenclub": Eric (Admin), Cara (eingeladen, angenommen), Hugo (per Link, mit Eric nicht verbunden)
const G = als('Eric', `select public.grp_create_group('Kartenclub', '🃏', 'Kartenabende');`);
als('Eric', `select public.grp_invite('${G}', ${id('Cara')});`);
als('Eric', `select public.grp_invite('${G}', ${id('Dora')});`);
const TOK = als('Eric', `select public.grp_link_create('${G}')->>'token';`);
als('Cara', `select public.grp_answer_invite('${G}', true);`);
als('Dora', `select public.grp_answer_invite('${G}', true);`);
als('Hugo', `select public.grp_link_redeem('${TOK}');`);
const E = als('Eric', `select public.grp_save_event(null, '${G}', 'zocken', 'Kartenabend bei Cara', date_trunc('hour', now()) + interval '2 hours', null, false, 'bei Cara');`);
als('Cara', `select public.grp_rsvp('${E}', 'yes');`);
als('Hugo', `select public.grp_rsvp('${E}', 'yes');`);
als('Dora', `select public.grp_rsvp('${E}', 'maybe');`);
// Doras Vitrine: drei Lieblingskarten (Freunde sehen sie), eine weitere
psql(['-q', '-v', 'ON_ERROR_STOP=1', '-c', `insert into public.sc_cards (id, owner, category, source, ref, lang, name, set_id, set_name, number, rarity, image_url, variant, favorite) values
  ('de51b000-0000-4000-8000-000000000001', ${id('Dora')}, 'pokemon', 'tcgdex', 'sv03.5-025', 'de', 'Pikachu', 'sv03.5', '151', '025', 'Häufig', 'https://assets.tcgdex.net/de/sv/sv03.5/025', 'reverse', true),
  ('de51b000-0000-4000-8000-000000000002', ${id('Dora')}, 'pokemon', 'tcgdex', 'sv03.5-150', 'de', 'Mewtu', 'sv03.5', '151', '150', 'Selten', 'https://assets.tcgdex.net/de/sv/sv03.5/150', 'normal', true),
  ('de51b000-0000-4000-8000-000000000003', ${id('Dora')}, 'pokemon', 'tcgdex', 'sv03.5-006', 'de', 'Glurak-ex', 'sv03.5', '151', '006', 'Doppelselten', 'https://assets.tcgdex.net/de/sv/sv03.5/006', 'holo', true),
  ('de51b000-0000-4000-8000-000000000004', ${id('Dora')}, 'pokemon', 'tcgdex', 'sv03.5-007', 'de', 'Schiggy', 'sv03.5', '151', '007', 'Häufig', 'https://assets.tcgdex.net/de/sv/sv03.5/007', 'normal', false);`]);

const browser = await chromium.launch({ channel: 'msedge' });
async function anmelden(ctx, wer = 'eric') {
  const p = await ctx.newPage();
  p.on('pageerror', e => { console.log('Seitenfehler: ' + e.message); fehler++; });
  await p.goto(BASIS);
  await p.fill('#em', wer + '@skeison.test'); await p.fill('#pw', PW);
  await p.click('#login button[type=submit]');
  await p.waitForSelector('#startForm, .meet-bar');
  return p;
}
const tippe = async (p, name, n = 1) => { for (let i = 0; i < n; i++) { await p.click(`.tile[data-win]:has(.nm:text-is("${name}"))`); await warte(120); } };
const gesendet = async p => { await p.waitForFunction(() => /gespeichert/.test(document.getElementById('syncText').textContent), null, { timeout: 15000 }); };
const kalDlg = p => p.locator('dialog.kal-dlg[open]');

try {
  // ------------------------------------------------------------ Desktop dunkel: Kalender, Treffen aus dem Event
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: BILDER ? 2 : 1, locale: 'de-DE', colorScheme: 'dark' });
  const p = await anmelden(ctx);
  await p.click('#tabs [data-v="kalender"]');
  await p.click('#gkal [data-k="view"][data-v="liste"]');
  await p.waitForSelector(`#gkal [data-k="event"][data-id="${E}"]`, { timeout: 15000 });
  pruefe(true, 'Kalender: Zock-Event "Kartenabend bei Cara" sichtbar');
  // Der Kalender traegt das Wunschlisten-Design des Kontos (wl_profiles.theme), nicht das Karten-Design von Games
  const DESIGN = sql(`select theme from wl_profiles where id = ${id('Eric')}`);
  await p.waitForSelector(`#gkal[data-theme="${DESIGN}"]`, { timeout: 10000 }).catch(() => {});
  pruefe(await p.$eval('#gkal', (e, t) => e.classList.contains('kal') && e.getAttribute('data-theme') === t &&
    getComputedStyle(e).getPropertyValue('--k-acc').trim() === getComputedStyle(e).getPropertyValue('--accent').trim(), DESIGN), 'Kalender im Wunschlisten-Design des Kontos (' + DESIGN + ')');
  await bild(p, 'dunkel-desktop-01-kalender');
  await p.click(`#gkal [data-k="event"][data-id="${E}"]`);
  await kalDlg(p).locator('[data-x]', { hasText: 'Treffen starten' }).waitFor();
  pruefe(true, 'Event-Fenster: Knopf "Treffen starten"');
  await bild(p, 'dunkel-desktop-02-event');
  await kalDlg(p).locator('[data-x]', { hasText: 'Treffen starten' }).click();
  await p.waitForSelector('.meet-bar');
  const namen = await p.$$eval('.tile[data-win] .nm', t => t.map(x => x.textContent).join('|'));
  pruefe(namen === 'Eric|Cara|Hugo', 'Zusagen als Spieler: Eric, Cara (Konto), Hugo (Gast) — ' + namen);
  pruefe(!(await p.isVisible('text=Dora')), 'Dora ("vielleicht") nicht dabei');
  await gesendet(p);
  const M = sql(`select id from public.sp_meetings where created_by = ${id('Eric')} and grp_event = '${E}'`);
  pruefe(/^[0-9a-f-]{36}$/.test(M) && sql(`select grp_group from public.sp_meetings where id = '${M}'`) === G, 'Treffen in der DB mit grp_event und grp_group');
  pruefe(sql(`select count(*) from public.sp_meeting_players where meeting_id = '${M}' and user_id = ${id('Cara')}`) === '1'
    && sql(`select count(*) from public.sp_meeting_players where meeting_id = '${M}' and guest_name = 'Hugo' and user_id is null`) === '1', 'Cara mit Konto, Hugo als Gast gespeichert');
  await p.click('[data-pick]'); await p.waitForSelector('#dlg[open] .games');
  await p.click('#dlg .games button:has-text("Uno")');
  await tippe(p, 'Cara', 3); await tippe(p, 'Eric', 1); await tippe(p, 'Hugo', 1);
  await warte(800);
  await bild(p, 'dunkel-desktop-03-treffen-aus-event');
  await p.click('[data-end]'); await p.waitForSelector('#dlg[open] .kal-note');
  pruefe((await p.textContent('#dlg .kal-note')).includes('Kartenclub'), 'Beenden: Hinweis "kommt in den Kalender von Kartenclub"');
  await bild(p, 'dunkel-desktop-04-beenden');
  await p.click('#dlgFoot [data-submit]'); await p.waitForSelector('.podium');
  await gesendet(p); await warte(500);
  const R = sql(`select type || '|' || title || '|' || group_id from public.grp_events where ref_app = 'spiele' and ref_id = '${M}'`);
  pruefe(R === `spielrunde|Cara ist Tagessieger · bei Cara|${G}`, 'Kalender-Eintrag Spielrunde mit Tagessieger: ' + R);
  pruefe(/3 Runden|5 Runden/.test(sql(`select note from public.grp_events where ref_app = 'spiele' and ref_id = '${M}'`)), 'Notiz mit Runden je Spiel');
  await p.click('[data-done]');
  // Ergebnis im Kalender, "Ergebnis ansehen" fuehrt zum Podium
  await p.click('#tabs [data-v="kalender"]');
  await p.click('#gkal [data-k="view"][data-v="liste"]');
  const RID = sql(`select id from public.grp_events where ref_app = 'spiele' and ref_id = '${M}'`);
  await p.waitForSelector(`#gkal [data-k="event"][data-id="${RID}"]`, { timeout: 15000 });
  pruefe(true, 'Spielrunde steht im Kalender');
  await p.click(`#gkal [data-k="event"][data-id="${RID}"]`);
  await kalDlg(p).locator('[data-x]', { hasText: 'Ergebnis ansehen' }).click();
  await p.waitForSelector('.podium');
  pruefe((await p.textContent('.podium-wrap h1')).includes('Cara ist Tagessieger'), '"Ergebnis ansehen" zeigt das Podium');
  await p.click('[data-done]');

  // Normales Treffen, beim Beenden Gruppe waehlen
  await p.fill('#place', 'Kneipe');
  await p.click('#startForm button');
  await p.waitForSelector('#dlg[open] .people');
  await p.click('#dlg .people button:has-text("Dora")');
  await p.click('#dlgFoot [data-close]');
  await p.waitForSelector('#dlg[open] .games');
  await p.click('#dlg .games button:has-text("Skat")');
  await tippe(p, 'Dora', 2); await tippe(p, 'Eric', 1);
  await p.click('[data-end]'); await p.waitForSelector('#dlg[open] #kalGroup');
  pruefe(await p.$eval('#kalGroup', s => s.value === '' && [...s.options].some(o => o.textContent.includes('Kartenclub'))), 'Beenden ohne Event: Gruppe wählbar, Standard "Nicht eintragen"');
  await p.selectOption('#kalGroup', G);
  await bild(p, 'dunkel-desktop-05-gruppe-waehlen');
  await p.click('#dlgFoot [data-submit]'); await p.waitForSelector('.podium');
  await gesendet(p); await warte(500);
  const M2 = sql(`select id from public.sp_meetings where created_by = ${id('Eric')} and place = 'Kneipe' order by started_at desc limit 1`);
  pruefe(sql(`select title from public.grp_events where ref_app = 'spiele' and ref_id = '${M2}'`) === 'Dora ist Tagessieger · Kneipe'
    && sql(`select grp_group from public.sp_meetings where id = '${M2}'`) === G, 'gewählte Gruppe: Eintrag "Dora ist Tagessieger" und grp_group gesetzt');
  await p.click('[data-done]');

  // ------------------------------------------------------------ Hub
  await p.click('#tabs [data-v="hub"]');
  await p.waitForSelector('.hub-grid .hub-p');
  const hubNamen = await p.$$eval('.hub-p b', b => b.map(x => x.firstChild.textContent.trim()).sort().join('|'));
  pruefe(hubNamen === 'Anna|Dora|Finn', 'Hub zeigt nur Profile mit Hub-Schalter: ' + hubNamen);
  await bild(p, 'dunkel-desktop-06-hub');
  await p.click(`.hub-p:has(b:text("Dora"))`);
  await p.waitForSelector('#dlg[open] .sc-minis .sc3d', { timeout: 15000 });
  pruefe(await p.$$eval('#dlg .sc-mini', m => m.length) === 3, 'Dora (Freundin): Vitrine mit 3 Lieblingskarten in 3D');
  pruefe(!(await p.isVisible('#dlg >> text=Schiggy')), 'keine Nicht-Lieblingskarte in der Vitrine');
  pruefe(await p.isVisible('#dlg h3:has-text("Kartenabende")') && (await p.textContent('#dlg .facts.pd')).includes('Treffen'), 'Kachel Kartenabende (gemeinsames Treffen heute)');
  await warte(1500);
  // Eine Karte drehen (ziehen)
  const k = await p.$('#dlg .sc-mini .sc3d'); const bb = await k.boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down(); await p.mouse.move(bb.x + bb.width / 2 + 50, bb.y + bb.height / 2 - 20, { steps: 6 });
  pruefe(/rotateY\((?!0\.00)/.test(await p.$eval('#dlg .sc-mini .sc3d-in', e => e.style.transform)), 'Vitrine-Karte dreht sich beim Ziehen');
  await bild(p, 'dunkel-desktop-07-profil-dora');
  await p.mouse.up();
  await p.click('#dlgFoot [data-close]'); await warte(400);
  await p.click(`.hub-p:has(b:text("Anna"))`);
  await p.waitForSelector('#dlg[open] h3:has-text("Gaming")');
  await warte(600);
  pruefe(!(await p.isVisible('#dlg .sc-minis')), 'Anna (Bekannt, Vitrine nur für Freunde): keine Vitrine');
  await bild(p, 'dunkel-desktop-08-profil-anna');
  await p.click('#dlgFoot [data-close]');
  await ctx.close();

  // ------------------------------------------------------------ Hell, Handy: Kalender, Hub, Profil
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: BILDER ? 3 : 1, isMobile: true, hasTouch: true, locale: 'de-DE', colorScheme: 'light' });
  const m = await anmelden(ctxM);
  const breit = async () => m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  await m.click('#tabs [data-v="kalender"]');
  await m.waitForSelector('#gkal .kal-body', { timeout: 15000 }); await warte(1500);
  pruefe(await m.isVisible(`#gkal [data-k="event"][data-id="${E}"]`), 'Handy: "Was kommt" zeigt den Kartenabend');
  pruefe(await breit(), 'Handy Kalender: nichts ragt seitlich heraus');
  pruefe(await m.$eval('#gkal', (e, t) => e.getAttribute('data-theme') === t && document.documentElement.getAttribute('data-mode') === 'light', DESIGN), 'Kalender hell: Wunschlisten-Design in der hellen Fassung');
  await bild(m, 'hell-handy-01-kalender');
  await m.click(`#gkal [data-k="event"][data-id="${E}"]`);
  await kalDlg(m).locator('[data-x]', { hasText: 'Treffen starten' }).waitFor();
  await bild(m, 'hell-handy-02-event');
  await kalDlg(m).locator('[data-k-close]').first().click();
  await m.click('#tabs [data-v="hub"]');
  await m.waitForSelector('.hub-grid .hub-p'); await warte(800);
  pruefe(await breit(), 'Handy Hub: nichts ragt seitlich heraus');
  await bild(m, 'hell-handy-03-hub');
  await m.click(`.hub-p:has(b:text("Dora"))`);
  await m.waitForSelector('#dlg[open] .sc-minis .sc3d', { timeout: 15000 }); await warte(1500);
  await bild(m, 'hell-handy-04-profil-dora');
  await m.evaluate(() => document.getElementById('dlgBody').scrollTo(0, 9999)); await warte(400);
  await bild(m, 'hell-handy-05-profil-vitrine');
  await ctxM.close();

  // ------------------------------------------------------------ Hell Desktop und dunkles Handy (je ein Bild)
  const ctxH = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: BILDER ? 2 : 1, locale: 'de-DE', colorScheme: 'light' });
  const h = await anmelden(ctxH);
  await h.click('#tabs [data-v="kalender"]'); await h.waitForSelector('#gkal .kal-month', { timeout: 15000 }); await warte(800);
  await bild(h, 'hell-desktop-01-kalender');
  await h.click('#tabs [data-v="hub"]'); await h.waitForSelector('.hub-grid .hub-p'); await warte(800);
  await bild(h, 'hell-desktop-02-hub');
  await ctxH.close();
  const ctxD = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: BILDER ? 3 : 1, isMobile: true, hasTouch: true, locale: 'de-DE', colorScheme: 'dark' });
  const d = await anmelden(ctxD);
  await d.click('#tabs [data-v="hub"]'); await d.waitForSelector('.hub-grid .hub-p'); await warte(800);
  await bild(d, 'dunkel-handy-01-hub');
  await d.click('#tabs [data-v="kalender"]'); await d.waitForSelector('#gkal .kal-body', { timeout: 15000 }); await warte(1500);
  await bild(d, 'dunkel-handy-02-kalender');
  await ctxD.close();
} catch (e) {
  console.log('FEHLER Abbruch: ' + e.message); fehler++;
} finally {
  await browser.close();
  srv.close();
  if (!process.env.BEHALTEN) aufraeumen();
}
console.log(fehler ? `${fehler} Fehler` : 'Alle Pruefungen bestanden.');
process.exit(fehler ? 1 : 0);
