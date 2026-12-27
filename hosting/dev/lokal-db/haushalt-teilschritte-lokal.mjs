// Teilschritte und 1-Punkt-Regel wie ein Nutzer gegen die LOKALE Supabase pruefen (NUR lokal).
//   node haushalt-teilschritte-lokal.mjs [bilder-ordner]
// Voraussetzungen: lokale DB mit 14_haushalt_teilschritte.sql, Testkonten aus testdaten.sql, Docker, Edge,
// playwright-core in hosting/test (oder PW_DIR). Legt die Haushalte "Schritt-WG" an und loescht sie am Ende.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(process.env.PW_DIR || path.join(HIER, '../../test'), 'package.json'))('playwright-core');
const BILDER = process.argv[2];
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co';
const KEY = execFileSync('docker', ['inspect', 'supabase_studio_skeison', '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' })
  .split('\n').find(l => l.startsWith('SUPABASE_ANON_KEY=')).slice(18).trim();

const ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'skeison-ts-'));
fs.cpSync(path.join(HIER, '../../../site'), ziel, { recursive: true });
const ersetze = (d, fn) => { const f = path.join(ziel, d); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
ersetze('wunschliste/api.js', s => s.replace(ECHT, LOKAL).replace(/KEY = '[^']+'/, `KEY = '${KEY}'`));
ersetze('haushalt/index.html', s => s.replace('connect-src ' + ECHT, 'connect-src ' + LOKAL));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/json' };
const srv = http.createServer((req, res) => {
  let f = path.join(ziel, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!f.startsWith(ziel) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(5670, '127.0.0.1');

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8' }).trim();
const zuletzt = s => s.split('\n').pop();
const als = n => `select set_config('request.jwt.claims', json_build_object('sub', (select id from public.wl_profiles where name = '${n}' limit 1), 'role', 'authenticated')::text, false);\n`;
const eric = q => zuletzt(sql(als('Eric') + q));

const alterFav = zuletzt(sql(`select coalesce((select fav_household::text from public.hh_settings where user_id = (select id from public.wl_profiles where name='Eric' limit 1)), '');`));
const hid = eric(`select public.hh_household_save(null, 'Schritt-WG', '🏡');`);
let browser;
try {
  sql(`insert into public.hh_settings (user_id, fav_household) select id, '${hid}' from public.wl_profiles where name = 'Eric' on conflict (user_id) do update set fav_household = excluded.fav_household;`);
  const lege = (title, emoji, unit, effort, seit) => {
    const id = eric(`select public.hh_task_save('${hid}', jsonb_build_object('title','${title}','emoji','${emoji}','freq_unit','${unit}','freq_n',1,'mode','${unit === 'dauer' ? 'frei' : 'fest'}','effort',${effort},'assignee',(select id from public.wl_profiles where name='Eric' limit 1)));`);
    if (seit) sql(`update public.hh_tasks set next_due = private.hh_today() - ${seit} where id = '${id}';`);
    return id;
  };
  const auf = lege('Aufräumen', '🧹', 'woche', 2, 1);
  lege('Müll rausbringen', '🗑️', 'tag', 1, 1);          // 1 Tag liegen: noch 1 Punkt
  lege('Pflanzen gießen', '🪴', 'tag', 1, 4);            // lange liegen: 2 Punkte, rot
  const dauer = lege('Spülmaschine ausräumen', '🍽️', 'dauer', 1, 0);
  const schritte = ['Sofa und Couchtisch', 'Schuhe und Jacken im Flur', 'Geheimecke: Stuhl im Schlafzimmer', 'Geheimecke: Kiste unter der Treppe', 'Ein-sehr-langer-Schritt-ohne-Leerzeichen-zum-Umbrechen-Test'];
  eric(`select public.hh_steps_save('${auf}', '${JSON.stringify(schritte.map(title => ({ title })))}');`);
  eric(`select public.hh_steps_save('${dauer}', '[{"title":"Oberer Korb"},{"title":"Besteck"}]');`);

  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: 2, viewport: { width: 344, height: 820 }, hasTouch: true });
  const p = await ctx.newPage();
  // Skons-Fenster (Geschenk) des Testkontos wuerde Klicks abfangen: Punktesystem hier aus
  await p.route('**/rest/v1/rpc/pk_*', r => r.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"PGRST202"}' }));
  const pf = [];
  p.on('pageerror', e => pf.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) pf.push(m.text()); });
  const ruhe = () => p.evaluate(() => { document.querySelectorAll('dialog.skk-dlg[open]').forEach(d => d.close()); document.getElementById('toast').classList.remove('show'); });
  const bild = async n => { if (!BILDER) return; await ruhe(); await p.waitForTimeout(350); await p.screenshot({ path: path.join(BILDER, n + '.png') }); };
  const breit = async n => pruefe(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('dialog[open] .dlg-body')].every(d => d.scrollWidth <= d.clientWidth)), 'kein Querscrollen: ' + n);
  const karte = name => p.locator('.task', { hasText: name }).first();

  await p.goto('http://127.0.0.1:5670/haushalt/');
  await p.waitForSelector('#login');
  await p.fill('#em', 'eric@skeison.test'); await p.fill('#pw', 'lokal-test-1');
  await p.click('#login button[type=submit]');
  await p.waitForSelector('.ts-btn');
  await ruhe();
  pruefe((await karte('Müll').textContent()).includes('seit') && await karte('Müll').locator('.lvl.l1').count() === 1, '1 Punkt, 1 Tag liegen: bleibt 1');
  pruefe(await karte('Pflanzen').locator('.lvl.l2').count() === 1 && (await karte('Pflanzen').getAttribute('class')).includes('urgent'), '1 Punkt, 4 Tage: Stufe 2 und rot');
  pruefe((await karte('Aufräumen').locator('.ts-btn').textContent()).includes('0/5'), 'Knopf 0/5');
  pruefe(await karte('Müll').locator('.ts-btn').count() === 0, 'ohne Schritte kein Knopf');
  await bild('01-zu-dunkel'); await breit('zu 344');
  await karte('Aufräumen').locator('.ts-btn').click();
  await p.waitForSelector('.ts-step');
  await karte('Aufräumen').locator('.ts-step').nth(0).click();
  await karte('Aufräumen').locator('.ts-step').nth(1).click();
  await p.waitForFunction(() => document.querySelector('.ts-btn').textContent.includes('2/5'));
  await p.waitForTimeout(600);
  pruefe(await karte('Aufräumen').locator('.ts-step.on').count() === 2, 'zwei abgehakt, Liste bleibt offen');
  pruefe(sql(`select count(*) from public.hh_task_steps where task_id='${auf}' and done_at is not null;`) === '2', 'in der Datenbank gespeichert');
  pruefe(sql(`select count(*) from public.hh_log where task_id='${auf}';`) === '0', 'keine Punkte, nicht abgeschlossen');
  await bild('02-auf-dunkel'); await breit('auf 344');

  // Bearbeiten
  await karte('Aufräumen').locator('[data-stepedit]').click();
  await p.waitForSelector('#dlg[open] .ts-edit textarea');
  pruefe(await p.locator('.ts-edit li').count() === 5, 'Editor zeigt 5 Schritte');
  await p.locator('.ts-edit textarea').last().fill('Küchentheke freiräumen');
  await p.locator('.ts-edit textarea').last().press('Enter');
  await p.locator('.ts-edit textarea').last().fill('Neu per Enter');
  await p.locator('.ts-edit li').last().locator('.grip').press('ArrowUp');
  await bild('03-bearbeiten-dunkel'); await breit('bearbeiten 344');
  await p.click('#dlg [data-submit]');
  await p.waitForFunction(() => !document.getElementById('dlg').open && document.querySelector('.ts-btn').textContent.includes('2/6'));
  pruefe(sql(`select string_agg(title, '|' order by pos) from public.hh_task_steps where task_id='${auf}';`).endsWith('Neu per Enter|Küchentheke freiräumen'), 'Enter legt an, Pfeiltaste sortiert');
  // Ziehen am Griff: letzten Schritt nach oben
  await karte('Aufräumen').locator('[data-stepedit]').click();
  await p.waitForSelector('#dlg[open] .ts-edit');
  await p.locator('.ts-edit li').last().scrollIntoViewIfNeeded();
  const von = await p.locator('.ts-edit li').last().locator('.grip').boundingBox(), nach = await p.locator('.ts-edit li').nth(3).boundingBox();
  await p.mouse.move(von.x + von.width / 2, von.y + von.height / 2); await p.mouse.down();
  await p.mouse.move(von.x + von.width / 2, nach.y + 4, { steps: 8 }); await p.mouse.up();
  pruefe((await p.locator('.ts-edit textarea').evaluateAll(a => a.map(x => x.value))).indexOf('Küchentheke freiräumen') < 5, 'Ziehen sortiert');
  await p.locator('.ts-edit li').nth(0).locator('[data-rm]').click();
  await p.click('#dlg [data-submit]');
  await p.waitForFunction(() => !document.getElementById('dlg').open && document.querySelector('.ts-btn').textContent.includes('1/5'));
  pruefe(true, 'Entfernen: 1/5 bleibt');

  // Detailfenster: abhaken und erste Schritte anlegen
  await karte('Aufräumen').locator('.t-title').click();
  await p.waitForSelector('#dlg[open] [data-tsbox]');
  await p.locator('#dlg .ts-step:not(.on)').first().click();
  await p.waitForFunction(() => document.querySelectorAll('#dlg .ts-step.on').length === 2);
  await p.waitForTimeout(800);
  pruefe(sql(`select count(*) from public.hh_task_steps where task_id='${auf}' and done_at is not null;`) === '2', 'Antippen im Detailfenster speichert genau einmal');
  await p.locator('#dlg [data-tsbox]').scrollIntoViewIfNeeded();
  await bild('04-details-dunkel'); await breit('details 344');
  await p.click('#dlg [data-close]');
  await karte('Müll').locator('.t-title').click();
  await p.click('#dlg .ts-new');
  await p.waitForSelector('#dlg[open] .ts-edit textarea');
  await p.fill('.ts-edit textarea', 'Gelber Sack');
  await p.click('#dlg [data-submit]');
  await p.waitForFunction(() => !document.getElementById('dlg').open && document.querySelectorAll('.ts-btn').length >= 2);
  pruefe(true, 'erster Schritt aus dem Detailfenster angelegt');

  // Erledigen setzt zurueck, Rueckgaengig bringt die Haekchen wieder
  await karte('Aufräumen').locator('.check').click();
  await p.waitForSelector('#toast.show #toastBtn:not([hidden])');
  pruefe(sql(`select points from public.hh_log where task_id='${auf}' and kind='done';`) === '2', 'Punkte wie Stufe (2), unabhaengig von Schritten');
  pruefe(sql(`select count(*) from jsonb_array_elements((select private.hh_task_json(t, private.hh_today()) from public.hh_tasks t where id='${auf}')->'steps') x where (x->>'done')::boolean;`) === '0', 'nach Erledigen leer');
  await p.click('#toastBtn');
  await p.waitForFunction(() => [...document.querySelectorAll('.ts-btn')].some(b => b.textContent.includes('2/5')));
  pruefe(true, 'Rueckgaengig: Haekchen wieder da');

  // Reiter Dauer
  await p.click('#tabs [data-v="dauer"]');
  await p.waitForSelector('.drow .ts-btn');
  await p.click('.drow .ts-btn');
  await p.click('.drow .ts-step >> nth=0');
  await p.waitForTimeout(600);
  await bild('05-dauer-dunkel'); await breit('dauer 344');
  await p.click('.drow .plus');
  await p.waitForFunction(() => document.querySelector('.drow .ts-btn').textContent.includes('0/2'));
  pruefe(true, 'Daueraufgabe: nach einem Durchgang wieder leer');

  await p.click('#tabs [data-v="heute"]');
  await p.waitForSelector('.task .ts-list');
  for (const w of [280, 1280]) {
    await p.setViewportSize({ width: w, height: 820 });
    await p.waitForTimeout(300); await breit('heute offen ' + w); await bild('06-auf-dunkel-' + w);
    await karte('Aufräumen').locator('[data-stepedit]').click(); await p.waitForSelector('#dlg[open] .ts-edit'); await breit('bearbeiten ' + w);
    await bild('07-bearbeiten-dunkel-' + w); await p.click('#dlg [data-close]');
  }
  await p.setViewportSize({ width: 344, height: 820 });

  // Geraet auf hell: der Haushalt folgt jetzt dem Geraet (hell.css, assets/mode.js)
  await p.emulateMedia({ colorScheme: 'light' }); await p.reload(); await p.waitForSelector('.ts-btn'); await ruhe();
  await karte('Aufräumen').locator('.ts-btn').click();
  pruefe(await p.evaluate(() => document.documentElement.dataset.mode + ' ' + getComputedStyle(document.body).backgroundColor) === 'light rgb(245, 244, 240)', 'Geraet hell: Seite wird hell (Grau der Hauptseite)');
  await bild('08-geraet-hell');
  // Probe: helle Farben der Hauptseite untergelegt, ob die neuen Teile dann lesbar sind
  await p.addStyleTag({ content: ':root{--bg:#f5f4f0;--panel:#fff;--panel2:#eeede8;--panel3:#e2e0d8;--line:#d9d7cf;--text:#151513;--muted:#5d5c56;--faint:#8a887f;--accent:#f2bd00;--gold-line:rgba(154,116,0,.45);--bad:#c62f2f;--ok:#13804a;color-scheme:light}' }).catch(() => {});
  await bild('09-probe-hell-auf');
  await karte('Aufräumen').locator('[data-stepedit]').click(); await p.waitForSelector('#dlg[open] .ts-edit');
  await bild('10-probe-hell-bearbeiten');
  pruefe(!pf.length, 'keine Skriptfehler' + (pf.length ? ': ' + pf.join(' | ') : ''));
} finally {
  if (browser) await browser.close();
  sql(`update public.hh_settings set fav_household = ${alterFav ? `'${alterFav}'` : 'null'} where user_id = (select id from public.wl_profiles where name='Eric' limit 1);`);
  sql(`delete from public.hh_households where id = '${hid}';`);
  srv.close(); fs.rmSync(ziel, { recursive: true, force: true });
}
console.log(fehler ? fehler + ' FEHLER' : 'alles ok');
process.exit(fehler ? 1 : 0);
