// Spiele ausblenden (site/gaming/ohne.js, ohne-ui.js) ohne Datenbank pruefen: Seite lokal ausliefern, alle
// Supabase-Aufrufe im Browser abfangen (nichts geht ins Netz). Braucht playwright-core und Microsoft Edge.
//   PW_DIR=<ordner mit node_modules/playwright-core> node hosting/dev/lokal-db/spiele-ausblenden-lokal.mjs [bilder-ordner]
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { starteServer } from '../vorschau.mjs';

const HIER = path.dirname(fileURLToPath(import.meta.url)), SITE = path.join(HIER, '../../../site');
const { chromium } = createRequire(path.join(process.env.PW_DIR || path.join(HIER, '../../test'), 'package.json'))('playwright-core');
const BILDER = process.argv[2];
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok     ' : 'FEHLER ') + msg); if (!c) fehler++; };

const ME = '11111111-1111-1111-1111-111111111111', DU = '22222222-2222-2222-2222-222222222222';
const LIB = [{ appid: 3419430, name: 'Bongo Cat', hours: 2400 }, { appid: 105600, name: 'Terraria', hours: 310 }, { appid: 1454400, name: 'Cookie Clicker', hours: 900 },
  { appid: 1145360, name: 'Hades', hours: 120 }, { appid: 413150, name: 'Stardew Valley', hours: 200 }];
const karte = (g) => ({ appid: g.appid, name: g.name, hours: g.hours, recent: 5 });
const STEAM = { steamId: '76561190000000000', url: 'https://steamcommunity.com/id/test', name: 'Testkonto', totalHours: 3930, gameCount: 5, level: 12,
  recent: LIB.slice(0, 4).map(karte), top: LIB.slice().sort((a, b) => b.hours - a.hours).map(karte), library: LIB,
  value: { eur: 100, eurNow: 80, priced: 4, unpriced: 1, count: 5, perHour: 0.03, top: [{ a: 105600, name: 'Terraria', eur: 40, hours: 310 }, { a: 1145360, name: 'Hades', eur: 30, hours: 120 }, { a: 413150, name: 'Stardew Valley', eur: 20, hours: 200 }, { a: 1454400, name: 'Cookie Clicker', eur: 10, hours: 900 }],
    all: { 105600: [40, 30], 1145360: [30, 25], 413150: [20, 20], 1454400: [10, 5] } } };
let layout = {}, gespeichert = 0, kaputt = false;
const RB = { mine: true, sichtbarkeit: 'freunde', sidekicks: false, namen: true, owner: { id: ME, name: 'Ada' }, scans: { jahr: 2026, genutzt: 1, limit: 10 }, rueckblicke: [
  { id: 'r1', dienst: 'steam', jahr: 2026, minuten: 60000, minuten_geschaetzt: false, titel: '', werte: [], quelle: 'manuell', bilder: [],
    eintraege: [{ art: 'spiel', rang: 1, name: 'Bongo Cat', wert: '60 %' }, { art: 'spiel', rang: 2, name: 'Terraria', wert: '20 %' }] }] };
const view = (mine) => ({ mine, tier: mine ? 'me' : 'friend', preview: false, sections: { val: true, steam: true, mc: true, stats: true, value: true }, relation: 'none',
  owner: { id: mine ? ME : DU, name: mine ? 'Ada' : 'Ben', avatar: '🎮', color: '#5b85ff' },
  profile: { tagline: '', layout, pioneer: null, mc_server: '' }, public: { enabled: false, tagline: '' },
  accounts: [{ kind: 'steam', handle: 'test', extra: {}, in_sidebar: true, sort: 0, audience: 'friends', id: 'a1' }],
  val_items: [], fn_items: [], steam_favs: [{ appid: 3419430, name: 'Bongo Cat' }, { appid: 105600, name: 'Terraria' }], mc_skins: [],
  custom: [{ id: 'e1', name: 'Epic Games', platform: 'Epic Games', launcher: true, hours: 60, games: [{ n: 'Alan Wake 2', h: 20 }, { n: 'Cookie Clicker', h: 40 }], stats: [], achievements: [], audience: 'friends' }],
  cache: { steam: { data: STEAM, fetched_at: new Date().toISOString() } } });

const srv = await starteServer(SITE, { port: 5697, reload: false, leise: true });
const browser = await chromium.launch({ channel: 'msedge' });
async function seite(mode, breite = 1280, hoehe = 900) {
  const ctx = await browser.newContext({ viewport: { width: breite, height: hoehe }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  await ctx.addInitScript(([me, m]) => {
    localStorage.setItem('wl-session', JSON.stringify({ access: 'x', refresh: 'x', exp: Date.now() + 3600e3, user: { id: me, email: 'ada@skeison.test' } }));
    localStorage.setItem('wl-mode', m);
  }, [ME, mode]);
  await ctx.route(/^https?:\/\/(?!localhost|127\.)/, async (route) => {
    const u = new URL(route.request().url()), j = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (!u.host.endsWith('supabase.co')) return route.abort();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const p = u.pathname;
    if (p.endsWith('/rpc/gp_view')) { const a = route.request().postDataJSON(); return j(view(!a.p_owner || a.p_owner === ME)); }
    if (p.endsWith('/rpc/gp_people')) return j([{ id: ME, name: 'Ada', avatar: '🎮', color: '#5b85ff', me: true, has_profile: true, tier: 'me' }, { id: DU, name: 'Ben', avatar: '🦊', color: '#ff9a3c', me: false, has_profile: true, tier: 'friend' }]);
    if (p.endsWith('/rpc/rb_view')) return j(RB);
    if (p.endsWith('/rpc/gp_games')) return j([]);
    if (p.endsWith('/rest/v1/gp_profiles')) {
      if (kaputt) return j({ message: 'nein' }, 500);
      const row = [].concat(route.request().postDataJSON())[0]; if (row.layout) { layout = row.layout; gespeichert++; } return j([row]);
    }
    if (p.includes('/rpc/')) return j(null);
    return j(p.includes('/rest/v1/') ? [] : {});
  });
  await ctx.route(/\/shared\/skons[^/]*\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));   // Skons braucht eigene Daten, hier egal
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pruefe(false, 'Skriptfehler: ' + e.message));
  await page.goto(srv.url + 'gaming/');
  await page.waitForSelector('#tab-steam');
  await page.waitForSelector('.ohne-dots', { state: 'attached' });
  return page;
}
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const bild = async (page, name) => { if (BILDER) { await warte(900); await page.screenshot({ path: path.join(BILDER, name + '.png') }); } };
const text = (page, sel) => page.$eval(sel, (e) => e.textContent.replace(/\s+/g, ' '));
const wahl = (page, name, knopf) => page.locator('.ohne-row', { hasText: name }).first().getByRole('button', { name: knopf, exact: true }).click();
const buehne = async (page, tab) => { await page.click('#tab-' + tab); await page.locator('#stage').scrollIntoViewIfNeeded(); };

for (const mode of ['dark', 'light']) {
  layout = { tabs: ['steam', 'c-e1', 'stats', 'rb'] }; gespeichert = 0;
  const page = await seite(mode);
  await buehne(page, 'steam');
  pruefe((await text(page, '#pkSteam')).includes('3.930'), mode + ': vorher 3.930 Std');
  await bild(page, mode + '-1-vorher');
  const punkte = page.locator('#stPages').locator('xpath=ancestor::div[contains(@class,"info")]').locator('.ohne-dots');
  await punkte.click();
  await bild(page, mode + '-2-menue');
  await page.getByRole('button', { name: 'Spiel ausblenden', exact: true }).click();
  await page.waitForSelector('.ohne-dlg[open]');
  pruefe((await text(page, '.ohne-out')).includes('Vorschläge'), mode + ': Idle-Vorschlaege zuerst');
  await wahl(page, 'Bongo Cat', 'Ganz');
  await wahl(page, 'Cookie Clicker', 'Spielzeit');
  await wahl(page, 'Terraria', 'Kosten');
  await warte(300);
  await bild(page, mode + '-3-fenster');
  pruefe(gespeichert === 3 && layout.ohne.length === 3, mode + ': gespeichert ' + JSON.stringify(layout.ohne));
  pruefe(JSON.stringify(layout.tabs) === '["steam","c-e1","stats","rb"]', mode + ': uebriges layout bleibt');
  await page.click('.ohne-dlg .rbdlg-x');
  // Steam: 3930 - 2400 - 900 = 630
  pruefe((await text(page, '#pkSteam')).includes('630'), mode + ': Steam-Karte ' + await text(page, '#pkSteam'));
  const st = await text(page, '#stPages');
  pruefe(!st.includes('Bongo Cat') && st.includes('Terraria'), mode + ': Bongo Cat weg, Terraria bleibt');
  const top = await text(page, '#stPages [data-page="top"]');
  pruefe(!top.includes('Cookie Clicker') && top.includes('Terraria'), mode + ': Cookie Clicker nicht in Meistgespielt');
  const w = await text(page, '#stPages .worth');
  pruefe(w.includes('60 €') && !w.includes('Terraria') && w.includes('Cookie Clicker'), mode + ': Wert 60 € ohne Terraria: ' + w.slice(0, 90));
  await bild(page, mode + '-4-nachher');
  await buehne(page, 'stats');
  const xs = await text(page, '#xstats');
  pruefe(!xs.includes('Bongo Cat') && !xs.includes('Cookie Clicker') && /650\s*Std/.test(xs), mode + ': Statistik 650 Std ohne Idle');
  await bild(page, mode + '-5-statistik');
  await buehne(page, 'c-e1');
  pruefe((await text(page, '#p-c-e1 .subtabs ~ .pages')).includes('auf Epic Games'), mode + ': Epic zeigt Cookie Clicker ohne Zeit');
  await buehne(page, 'rb');
  const rb = await text(page, '#rbBox');
  // 60000 Minuten - 60 % = 24000 = 400 Std
  pruefe(!rb.includes('Bongo Cat') && rb.includes('400'), mode + ': Rueckblick 400 Std ohne Bongo Cat');
  await bild(page, mode + '-6-rueckblick');
  await page.click('.rb-edit');
  await page.waitForSelector('.rbdlg[open] form, .rbdlg[open] input');
  pruefe((await page.$$eval('.rbdlg[open] input', (l) => l.map((x) => x.value))).includes('Bongo Cat'), mode + ': Bearbeiten behaelt das ausgeblendete Spiel');
  await page.click('.rbdlg .rbdlg-x');
  // wieder einblenden
  await buehne(page, 'steam');
  await punkte.click();
  await page.getByRole('button', { name: 'Spiel ausblenden', exact: true }).click();
  pruefe((await text(page, '.ohne-out')).startsWith('Ausgeblendet'), mode + ': Ausgeblendete oben');
  await wahl(page, 'Bongo Cat', 'Ganz');
  await warte(300);
  await page.click('.ohne-dlg .rbdlg-x');
  pruefe((await text(page, '#pkSteam')).includes('3.030'), mode + ': Bongo Cat wieder da');
  // Speichern scheitert: Wahl wird zurueckgenommen
  kaputt = true;
  await punkte.click();
  await page.getByRole('button', { name: 'Spiel ausblenden', exact: true }).click();
  await wahl(page, 'Hades', 'Ganz');
  await page.waitForSelector('.ohne-dlg .rb-msg:not([hidden])');
  pruefe((await page.locator('.ohne-row.on', { hasText: 'Hades' }).count()) === 0, mode + ': Fehler nimmt die Wahl zurueck');
  kaputt = false;
  await page.context().close();
}
// Besucher: kein Menue, Filter wirkt
layout = { ohne: [{ k: 's3419430', n: 'Bongo Cat', w: 'a' }] };
const b = await seite('dark');
await b.goto(srv.url + 'gaming/?u=' + DU);
await warte(1500);
await buehne(b, 'steam');
pruefe((await b.locator('.ohne-dots').count()) === 0, 'Besucher: kein Menue');
pruefe((await text(b, '#pkSteam')).includes('1.530'), 'Besucher: Summe gefiltert ' + await text(b, '#pkSteam'));
await b.context().close();
// Handy
layout = { ohne: [{ k: 's3419430', n: 'Bongo Cat', w: 'a' }] };
const h = await seite('dark', 390, 800);
await buehne(h, 'steam');
const punkte = h.locator('#stPages').locator('xpath=ancestor::div[contains(@class,"info")]').locator('.ohne-dots');
await punkte.click();
await bild(h, 'handy-1-menue');
await h.getByRole('button', { name: 'Spiel ausblenden', exact: true }).click();
await bild(h, 'handy-2-fenster');
pruefe(await h.$eval('.ohne-dlg .rbdlg-body', (e) => e.scrollWidth <= e.clientWidth + 1), 'Handy: Fenster ohne Querscrollen');
await h.context().close();

await browser.close(); srv.schliessen();
console.log(fehler ? fehler + ' Fehler' : 'alles ok');
process.exit(fehler ? 1 : 0);
