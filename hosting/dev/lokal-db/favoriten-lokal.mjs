// Favoriten im Personen-System gegen die LOKALE Supabase pruefen (NUR lokal):
//   node favoriten-lokal.mjs <publishable-key> [bilder-ordner]      (PORT=5651 Standard)
// Voraussetzungen: lokale Supabase mit freunde_bekannte_v2.sql, gaming*.sql, gruppen_kalender.sql, spiele*.sql und favoriten.sql;
// playwright-core in hosting/test (oder PW_DIR), Microsoft Edge.
// Legt Wegwerf-Konten t-<lauf>-*@skeison.test an und loescht sie am Ende samt Daten (BEHALTEN=1 laesst sie stehen).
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
if (!KEY) { console.error('Aufruf: node favoriten-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co', PW = 'lokal-test-1';
const PORT = +(process.env.PORT || 5651), SEITE = 'http://127.0.0.1:' + PORT;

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
srv.on('error', x => { console.error('Port ' + PORT + ' belegt (' + x.code + '), anderen mit PORT=... waehlen'); process.exit(2); });

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8' }).trim();
const LAUF = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const MAIL = wer => 't-' + LAUF + '-' + wer + '@skeison.test';
const LEUTE = [['eric', 'Eric', '😎', '#ffcb05'], ['anna', 'Anna', '🦊', '#ff5f8f'], ['ben', 'Ben', '🐻', '#5b85ff'], ['cara', 'Cara', '🌵', '#3ddc84'],
  ['david', 'David', '🎸', '#b78bff'], ['jonas', 'Jonas', '🚲', '#4cc9f0'], ['emil', 'Emil', '🐢', '#8ac926'], ['fiona', 'Fiona', '🍓', '#ff6b6b'], ['gustav', 'Gustav', '🧭', '#ffa94d'], ['hanna', 'Hanna', '🎨', '#f783ac']];
const U = {};
function wegraeumen(wo) {
  const u = `(select id from auth.users where ${wo})`;
  sql(`delete from sp_meetings where host in ${u};`.replace('host', sql(`select column_name from information_schema.columns where table_name = 'sp_meetings' and column_name in ('host','owner','created_by') limit 1`)));
  sql(`delete from grp_groups where created_by in ${u}; delete from grp_members where invited_by in ${u}; delete from auth.users where ${wo};`);
}
wegraeumen(`email like 't-%@skeison.test' and created_at < now() - interval '2 hours'`);
for (const [wer, name, av, farbe] of LEUTE) {
  U[wer] = sql(`insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', '${MAIL(wer)}',
      extensions.crypt('${PW}', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('name', '${name}'), now(), now(), '', '', '', '') returning id;`).split('\n')[0];
  sql(`insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), '${U[wer]}', '${U[wer]}', jsonb_build_object('sub', '${U[wer]}', 'email', '${MAIL(wer)}', 'email_verified', true), 'email', now(), now(), now());
    update wl_profiles set avatar = '${av}', color = '${farbe}' where id = '${U[wer]}';
    insert into gp_profiles (id, visibility) values ('${U[wer]}', 'friends') on conflict do nothing;`);
}
const bund = (a, b, status, level, up) => sql(`insert into wl_friendships (requester, addressee, status, level, upgrade_requested_by)
  values ('${U[a]}', '${U[b]}', '${status}', '${level}', ${up ? `'${U[up]}'` : 'null'});`);
['anna', 'ben', 'cara', 'david', 'jonas'].forEach(w => bund('eric', w, 'accepted', 'friend'));
bund('eric', 'emil', 'accepted', 'known');
bund('fiona', 'eric', 'accepted', 'known', 'fiona');
bund('gustav', 'eric', 'pending', 'friend');
bund('eric', 'hanna', 'pending', 'friend');
const gid = sql(`insert into grp_groups (name, emoji, description, created_by) values ('Zock-Runde', '🎮', '', '${U.eric}') returning id;`).split('\n')[0];
sql(`insert into grp_members (group_id, user_id, role, status, invited_by, joined_at) values ('${gid}', '${U.eric}', 'admin', 'member', '${U.eric}', now());`);
const sterne = () => sql(`select coalesce(string_agg(p.name, ',' order by p.name), '') from wl_favorites f join wl_profiles p on p.id = f.other where f.owner = '${U.eric}';`);

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const PC = { viewport: { width: 1280, height: 900 } };
const HANDY = { viewport: { width: 390, height: 844 }, hasTouch: true };
const pfehler = [];
async function seite(opts) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', serviceWorkers: 'block', ...opts });
  await ctx.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL)), r => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  await p.goto(SEITE + '/gaming/');
  await p.fill('#gLogin [name=email]', MAIL('eric')); await p.fill('#gLogin [name=password]', PW);
  await p.click('#gLogin [type=submit]');
  await p.waitForSelector('#pbarList .pchip', { timeout: 15000 });
  return p;
}
const bild = async (p, n) => { if (BILDER) { await p.waitForTimeout(350); await p.screenshot({ path: path.join(BILDER, n + '.png') }); } };
const D = 'dialog.ml-dlg[open]';
const namen = (p, sel) => p.locator(D + ' ' + sel).allInnerTexts();
const chips = p => p.locator('#pbarList .pchip').allInnerTexts().then(a => a.map(t => t.replace(/\s+/g, ' ').trim()));
const oeffnen = async (p, opts) => { await p.evaluate(o => MeineLeute.open(o || { href: x => '../wunschliste/?seite=freund&id=' + x.id }), opts); await p.waitForSelector(D + ' .ml-tabs'); };

try {
  let p = await seite(PC);
  await oeffnen(p, { tab: 'alle' });
  pruefe((await namen(p, '[role=tab]')).length === 4, 'vier Reiter');
  pruefe((await namen(p, '.ml-row .ml-name')).join() === 'Anna,Ben,Cara,David,Jonas,Emil,Fiona', 'Alle: Freunde A-Z, dann Bekannte');
  pruefe(await p.locator(D + ' .ml-row .ml-tag').count() === 2, 'nur Bekannte haben ein Schild');
  pruefe(await p.locator(D + ' .ml-favs').count() === 0, 'ohne Favoriten keine Reihe');
  for (const w of ['cara', 'david', 'emil']) await p.click(`${D} .ml-star[data-ml-fav="${U[w]}"]`);
  await p.waitForTimeout(600);
  pruefe(sterne() === 'Cara,David,Emil', 'Sterne in der Datenbank: ' + sterne());
  pruefe((await namen(p, '.ml-favname')).join() === 'Cara,David,Emil', 'Favoriten-Reihe oben');
  await p.evaluate(() => { document.querySelector('dialog.ml-dlg[open]').scrollTop = 0; });
  await bild(p, '01-pc-alle');
  await p.click(`${D} [data-ml-more="${U.ben}"]`);
  pruefe((await namen(p, '.ml-mi')).join('|') === '☆ Als Favorit merken|Auf Bekannte zurückstufen|Verbindung beenden', 'Menue Freund');
  await bild(p, '02-pc-menue');
  await p.click(`${D} [data-ml-tab=favoriten]`);
  pruefe((await namen(p, '.ml-row .ml-name')).join() === 'Cara,David,Emil', 'Reiter Favoriten');
  await bild(p, '03-pc-favoriten');
  await p.click(`${D} [data-ml-tab=anfragen]`);
  pruefe(await p.locator(D + ' .ml-row .ml-main').count() === 2, 'Anfragen: zweimal Annehmen als Hauptknopf');
  await bild(p, '04-pc-anfragen');
  await p.click(`${D} [data-ml-tab=alle]`);
  await p.fill(D + ' .ml-q', 'an');
  await p.waitForTimeout(100);
  pruefe((await namen(p, '.ml-row .ml-name')).join() === 'Anna', 'Suche');
  await p.keyboard.type('x');
  pruefe(await p.locator(D + ' .ml-empty').count() === 1, 'Suche ohne Treffer, Feld behaelt den Fokus');
  await p.click(D + ' [data-ml-close]');
  await p.waitForTimeout(800);
  pruefe((await chips(p)).map(t => t.replace(/[^★A-Za-z ]/g, '').trim()).slice(0, 3).join('|').match(/Ich\|★ ?Cara\|★ ?David/), 'Profil-Leiste: ich, dann Favoriten: ' + (await chips(p)).join(' / '));
  await bild(p, '05-pc-profilleiste');

  // Verbindung beenden nimmt den Stern mit
  await oeffnen(p, { tab: 'alle' });
  await p.click(`${D} [data-ml-more="${U.david}"]`);
  const weg = p.locator(D + ' .ml-mi[data-ml-act=remove]');
  await weg.click(); await weg.click();
  await p.waitForTimeout(1000);
  pruefe(sterne() === 'Cara,Emil', 'Verbindung beendet: Stern weg (' + sterne() + ')');
  await p.click(D + ' [data-ml-close]');

  // Fenster im Aufbau "Bearbeiten" (Gaming)
  await p.evaluate(() => MeineLeute.open({ tab: 'alle', look: 'ged' }));
  await p.waitForSelector('dialog.ml-ged[open] .ml-row');
  await bild(p, '06-pc-gaming-ged');
  await p.click('dialog.ml-ged [data-ml-close]');

  // Kalender: Einladen
  await p.goto(SEITE + '/gruppen/');
  await p.waitForSelector('.kal-top', { timeout: 15000 });
  await p.locator('[data-k=groups], [data-k=group-manage]').first().waitFor({ timeout: 8000 }).catch(() => {});
  const g = p.locator(`[data-k=group-manage]`).first();
  if (await g.count() && await g.isVisible()) await g.click();
  else { await p.locator('[data-k=groups]').first().click(); await p.locator('dialog[open]').getByText('Zock-Runde').click(); }
  await p.waitForSelector('dialog[open] [data-invite]');
  const einl = await p.locator('dialog[open] li:has([data-invite]) b').allInnerTexts();
  pruefe(einl.slice(0, 2).sort().join() === '★ Cara,★ Emil', 'Kalender-Einladung: Favoriten zuerst: ' + einl.join(', '));
  await p.locator('dialog[open] [data-invite]').first().scrollIntoViewIfNeeded();
  await bild(p, '07-pc-kalender-einladen');

  // Skeison Games: Spielerwahl
  await p.goto(SEITE + '/games/');
  await p.waitForSelector('#startForm', { timeout: 15000 });
  await p.click('#startForm [type=submit]');
  await p.waitForSelector('dialog[open] [data-in]');
  const sp = await p.locator('dialog[open] .people [data-in] > span:last-child').allInnerTexts();
  pruefe(sp.slice(0, 2).every(t => /★/.test(t)) && sp.slice(2).every(t => !/★/.test(t)), 'Games-Spielerwahl: Favoriten zuerst: ' + sp.map(t => t.replace(/\s+/g, ' ')).join(', '));
  await bild(p, '08-pc-games-spieler');

  // Wunschliste: Freigabe-Auswahl einer neuen Liste
  await p.goto(SEITE + '/wunschliste/?seite=freunde');
  await p.waitForSelector('[data-act=new-group]', { timeout: 15000 });
  await p.click('[data-act=new-group]');
  await p.waitForSelector('dialog[open] input[name=members]');
  const gr = await p.locator('dialog[open] label:has(input[name=members]) > span').allInnerTexts();
  pruefe(/★ Cara/.test(gr[0]) && /★ Emil/.test(gr[1]), 'Wunschliste-Gruppe: Favoriten zuerst: ' + gr.map(t => t.replace(/\s+/g, ' ')).join(', '));
  await bild(p, '09-pc-wunschliste-gruppe');
  await p.context().close();

  // Handy
  p = await seite(HANDY);
  await bild(p, '10-handy-profilleiste');
  await oeffnen(p, { tab: 'alle' });
  await bild(p, '11-handy-alle');
  await p.click(`${D} [data-ml-more="${U.fiona}"]`);
  await p.locator(`${D} [data-ml-row="${U.fiona}"]`).scrollIntoViewIfNeeded();
  await bild(p, '12-handy-menue');
  for (const w of [320, 390]) {
    await p.setViewportSize({ width: w, height: 800 });
    const quer = await p.evaluate(() => { const d = document.querySelector('dialog.ml-dlg[open]'); return d.scrollWidth - d.clientWidth; });
    const breit = await p.evaluate(() => { const d = document.querySelector('dialog.ml-dlg[open]'), r = d.getBoundingClientRect(); return [...d.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > r.right + 1 && !e.closest('.ml-favs ul')).slice(0, 4).map(e => e.tagName + '.' + e.className).join(' '); });
    pruefe(quer <= 0, 'kein Querscrollen im Fenster bei ' + w + ' px (' + quer + ') ' + breit);
  }
  await p.context().close();

  // Datenbank ohne favoriten.sql: Fenster wie ohne Sterne
  p = await seite(PC);
  await p.route('**/rest/v1/rpc/wl_my_favs', r => r.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST202","message":"nicht da"}' }));
  await oeffnen(p, { tab: 'favoriten' });
  pruefe((await namen(p, '[role=tab]')).length === 3 && await p.locator(D + ' .ml-star').count() === 0, 'ohne SQL: kein Reiter Favoriten, keine Sterne');
  await p.context().close();
  pruefe(!pfehler.length, 'keine Skriptfehler ' + pfehler.join(' | '));
} finally {
  await browser.close(); srv.close();
  if (!process.env.BEHALTEN) wegraeumen(`email like 't-${LAUF}-%@skeison.test'`);
}
console.log(fehler ? fehler + ' Fehler' : 'ALLES OK');
process.exit(fehler ? 1 : 0);
