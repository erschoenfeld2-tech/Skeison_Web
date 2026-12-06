// Steam-Wunschliste und Hub gegen die LOKALE Supabase pruefen (NUR lokal).
//   node steam-hub-lokal.mjs <publishable-key> [bilder-ordner]
// Voraussetzungen: lokale Supabase mit supabase/wunschliste_steam.sql und supabase/hub.sql, Edge Functions lokal
// ("npx supabase functions serve --no-verify-jwt" in diesem Stand), playwright-core, Microsoft Edge.
// Testkonto dora@skeison.test bekommt ein Steam-Konto (STEAM_ID aus der Umgebung, eine oeffentliche Steam-Wunschliste);
// Finn und Dora werden im Hub gezeigt. Am Ende werden Doras Steam-Liste und die Hub-Schalter wieder entfernt.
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

const KEY = process.argv[2], BILDER = process.argv[3], STEAM_ID = process.env.STEAM_ID || '';
if (!KEY || !/^7656\d{13}$/.test(STEAM_ID)) { console.error('Aufruf: STEAM_ID=7656... node steam-hub-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co';
const WER = 'dora@skeison.test', PW = 'lokal-test-1';

const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'skeison-hub-'));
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
}).listen(5578);
const BASIS = 'http://localhost:5578/';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const bild = async (p, n) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png') }); };
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const id = n => `(select id from public.wl_profiles where name = '${n}')`;

// Ausgangslage
sql(`delete from public.wl_lists where owner = ${id('Dora')} and source = 'steam';
  insert into public.gp_accounts (owner, kind, handle, audience) values (${id('Dora')}, 'steam', '${STEAM_ID}', 'public')
    on conflict (owner, kind) do update set handle = excluded.handle, audience = 'public';
  insert into public.gp_profiles (id, audience) values (${id('Finn')}, '{"steam":"public"}'), (${id('Dora')}, '{"steam":"public"}')
    on conflict (id) do update set audience = public.gp_profiles.audience || '{"steam":"public"}';
  insert into public.gp_steam_favs (owner, appid, name, sort) values (${id('Finn')}, 526870, 'Satisfactory', 0), (${id('Finn')}, 427520, 'Factorio', 1), (${id('Finn')}, 1599340, 'Lost Ark', 2)
    on conflict do nothing;
  insert into public.gp_accounts (owner, kind, handle, audience) values (${id('Finn')}, 'discord', 'finn', 'public') on conflict (owner, kind) do update set audience = 'public';
  insert into public.gp_public (owner, enabled, tagline, hub, hub_since) values
    (${id('Finn')}, true, 'Fabriken bauen, bis es raucht', true, now() - interval '60 days'),
    (${id('Dora')}, true, 'Cozy Games und Koop', true, now()),
    (${id('Gina')}, true, 'Nur Ausstellung, nicht im Hub', false, null)
    on conflict (owner) do update set enabled = true, tagline = excluded.tagline, hub = excluded.hub, hub_since = excluded.hub_since;`);

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const erlaubt = u => u.href.startsWith('http://localhost:5578') || u.href.startsWith(LOKAL) || /^https:\/\/(shared|cdn)\.\w+\.steamstatic\.com\//.test(u.href);
const pfehler = [];
async function neu(opts) {
  const ctx = await browser.newContext({ locale: 'de-DE', deviceScaleFactor: 2, viewport: { width: 1280, height: 860 }, ...opts });
  await ctx.route(u => !erlaubt(u), r => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  return p;
}

try {
  // 1) Hub ohne Anmeldung, erster Besuch: Tour
  let p = await neu();
  await p.goto(BASIS + 'hub/');
  await p.waitForSelector('.tour.center');
  pruefe(/Neu auf Skeison/.test(await p.textContent('.tour')), 'Tour startet beim ersten Besuch');
  await bild(p, '1-hub-tour-start');
  await p.click('.tour [data-next]');
  await warte(400); await bild(p, '2-hub-tour-hub-link');
  await p.click('.tour [data-next]');
  await warte(400); await bild(p, '3-hub-tour-profile');
  await p.click('.tour [data-next]');
  await p.click('.tour [data-next]');
  pruefe(!(await p.$('.tour')), 'Tour endet mit „Los geht’s“');
  const karten = await p.$$eval('.hcard h3', l => l.map(x => x.textContent));
  pruefe(karten.length === 2 && karten.some(k => /Finn/.test(k)) && karten.some(k => /Dora/.test(k)), 'Hub zeigt nur Profile mit „Im Hub zeigen“ (Finn, Dora; nicht Gina)');
  pruefe(!(await p.$('.hcard .go a')), 'Ohne Anmeldung kein Link ins ganze Profil');
  pruefe(/Satisfactory/.test(await p.innerHTML('.hcard:first-child .cov')) || /Satisfactory/.test(await p.innerHTML('#profile')), 'Lieblingsspiele als Bilder');
  await p.evaluate(() => window.scrollTo(0, 0)); await warte(300);
  await bild(p, '4-hub-ohne-anmeldung');
  await p.reload(); await p.waitForSelector('.hcard'); await warte(300);
  pruefe(!(await p.$('.tour')), 'Tour kommt nur einmal');
  await p.click('[data-f="new"]');
  pruefe((await p.$$('.hcard')).length === 1, 'Filter „Neu dabei“ (Dora seit heute)');
  await p.click('[data-f="3d"]');
  pruefe(/3D-Werkstätten/.test(await p.textContent('#profile')), '3D-Druck: Hinweis „kommt bald“');
  await p.context().close();

  // 2) Handy mit ?tour=1
  p = await neu({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.goto(BASIS + 'hub/?tour=1');
  await p.waitForSelector('.tour');
  await p.click('.tour [data-next]'); await p.click('.tour [data-next]'); await warte(500);
  await bild(p, '5-hub-handy-tour');
  await p.context().close();

  // 3) Wunschliste: Steam-Wunschliste uebernehmen
  p = await neu();
  await p.goto(BASIS + 'wunschliste/');
  await p.evaluate(([e, w]) => Api.signIn(e, w), [WER, PW]);
  await p.waitForSelector('[data-act="new-list"]');
  await p.click('[data-act="new-list"]');
  await p.waitForSelector('.steam-start');
  await bild(p, '6-neue-liste-steam');
  await p.click('[data-act="steam-start"]');
  await p.waitForSelector('.banner.steam', { timeout: 20000 });
  await warte(800);
  const n = Number(sql(`select count(*) from public.wl_items i join public.wl_lists l on l.id = i.list_id where l.owner = ${id('Dora')} and l.source = 'steam'`));
  pruefe(n > 0, 'Steam-Wunschliste übernommen: ' + n + ' Spiele');
  pruefe(await p.$$eval('.wish a.shop', l => l.length > 0 && l.every(a => /^https:\/\/store\.steampowered\.com\/app\/\d+\/$/.test(a.href))), 'Shop-Link je Spiel');
  await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } window.scrollTo(0, 0); });
  await warte(1500);
  pruefe(await p.$$eval('.wish img', l => l.length > 0 && l.every(i => i.complete && i.naturalWidth > 0)), 'Titelbilder von Steam laden');
  pruefe(!(await p.$('[data-act="share"]')), 'Kein „Teilen“ bei der Steam-Liste');
  pruefe(sql(`select visibility from public.wl_lists where owner = ${id('Dora')} and source = 'steam'`) === 'friends', 'Sichtbar nur für Freunde');
  await bild(p, '7-steam-liste');
  await p.click('[data-act="steam-sync"]');
  await p.waitForFunction(() => /Gerade erst abgeglichen|Abgeglichen/.test(document.body.innerText), null, { timeout: 15000 });
  pruefe(/Gerade erst abgeglichen/.test(await p.evaluate(() => document.body.innerText)), '„Jetzt abgleichen“ höchstens alle 5 Minuten');
  await p.click('[data-act="edit-list"]');
  await p.waitForSelector('fieldset.vis');
  pruefe(!(await p.$('fieldset.vis input[value="custom"]')), 'Liste bearbeiten: keine „Ausgewählten“');
  await p.keyboard.press('Escape');

  // 4) Hub angemeldet: eigene Karte
  await p.goto(BASIS + 'hub/');
  await p.waitForSelector('.hcard.me');
  pruefe(/Mein Profil bearbeiten/.test(await p.textContent('.hcard.me')), 'Angemeldet: eigene Karte mit Link zum Editor');
  pruefe(/Profil ansehen/.test(await p.textContent('#profile')), 'Angemeldet mit öffentlichem Profil: andere Profile öffnen');
  pruefe(pfehler.length === 0, 'keine Skriptfehler' + (pfehler.length ? ': ' + pfehler.join(' | ') : ''));
} catch (e) {
  console.log('FEHLER ' + e.message); fehler++;
} finally {
  sql(`delete from public.wl_lists where owner = ${id('Dora')} and source = 'steam';
    update public.gp_public set hub = false, hub_since = null where owner in (${id('Finn')}, ${id('Dora')});`);
  await browser.close(); srv.close();
  fs.rmSync(ziel, { recursive: true, force: true });
}
console.log(fehler ? fehler + ' Fehler' : 'Alle Prüfungen bestanden.');
process.exit(fehler ? 1 : 0);
