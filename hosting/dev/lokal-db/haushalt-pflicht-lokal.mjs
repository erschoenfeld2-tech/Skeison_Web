// Daueraufgaben mit Pflichtperson wie ein Nutzer gegen die LOKALE Supabase pruefen (NUR lokal).
//   PW_DIR=<ordner mit playwright-core> node haushalt-pflicht-lokal.mjs [bilder-ordner]
// Voraussetzungen: lokale DB mit haushalt_pflicht.sql, Testkonten aus testdaten.sql, Edge, Testserver auf BASIS.
// Legt fuer Eric den Haushalt "Pflicht-WG" an und loescht ihn am Ende.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(path.join(process.env.PW_DIR, 'package.json'))('playwright-core');
const BILDER = process.argv[2], BASIS = process.env.BASIS || 'http://127.0.0.1:5662/haushalt/';
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8' }).trim();
const als = n => `select set_config('request.jwt.claims', json_build_object('sub', (select id from public.wl_profiles where name = '${n}' limit 1), 'role', 'authenticated')::text, false);\n`;
const zuletzt = s => s.split('\n').pop();

const hid = zuletzt(sql(als('Eric') + `select public.hh_household_save(null, 'Pflicht-WG', '🏡');`));
const code = zuletzt(sql(als('Eric') + `select public.hh_invite('${hid}');`));
for (const n of ['Anna', 'Ben']) sql(als(n) + `select public.hh_join('${code}');`);
sql(`insert into public.hh_settings (user_id, fav_household) select id, '${hid}' from public.wl_profiles where name = 'Eric' on conflict (user_id) do update set fav_household = excluded.fav_household;`);
const lege = (title, emoji, duty, wer) => {
  const id = zuletzt(sql(als('Eric') + `select public.hh_task_save('${hid}', jsonb_build_object('title','${title}','emoji','${emoji}','area','Küche','freq_unit','dauer','freq_n',1,'mode','frei','effort',1));`));
  if (duty) sql(als('Eric') + `select public.hh_task_duty('${id}', '${duty}', 1, ${wer ? `(select id from public.wl_profiles where name='${wer}' limit 1)` : 'null'});`);
  return id;
};
const a = lege('Spülmaschine ausräumen', '🍽️', 'fest', 'Eric');
const b = lege('Spülmaschine einräumen', '🍽️', 'fest', 'Anna');
lege('Waschmaschine ausräumen', '👕', 'fest', 'Ben');
lege('Blumen gießen', '🪴', '');
sql(als('Anna') + `select public.hh_done('${b}');`);
sql(als('Eric') + `select public.hh_task_save('${hid}', jsonb_build_object('title','Bad putzen','emoji','🛁','freq_unit','woche','freq_n',1,'mode','fest','effort',2,'assignee',(select id from public.wl_profiles where name='Eric' limit 1)));`);

// Widget und Wohnzimmer-Ansicht laufen mit offener Pflicht
const tok = zuletzt(sql(als('Eric') + `select public.hh_device_create('Test');`));
const widget = JSON.parse(zuletzt(sql(`select public.hh_widget('${tok}');`)));
pruefe(widget.open.some(t => t.id === a) && !widget.open.some(t => t.id === b), 'Widget: nur meine offene Pflicht');

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const pfehler = [];
try {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) pfehler.push(m.text()); });
  const bild = async n => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png') }); };
  const breit = async n => pruefe(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'kein Querscrollen: ' + n);
  await p.goto(BASIS);
  await p.waitForSelector('#login');
  await p.fill('#em', 'eric@skeison.test'); await p.fill('#pw', 'lokal-test-1');
  await p.click('#login button[type=submit]');
  await p.waitForSelector('#tabs:not([hidden])');
  await p.waitForSelector('.task.duty');
  pruefe(await p.locator('.task.duty').count() === 1, 'eine Pflicht unter Du bist dran');
  pruefe(await p.locator('.tile').count() === 3, 'drei Kacheln Immer moeglich');
  pruefe(await p.textContent('#badge') === '2', 'Abzeichen zaehlt Pflicht und feste Aufgabe');
  await bild('01-heute'); await breit('heute');
  await p.click('.task.duty .check');
  await p.waitForFunction(() => !document.querySelector('.task.duty'));
  pruefe(await p.locator('.tile').count() === 4, 'erledigte Pflicht wandert zu den Kacheln');
  pruefe(await p.textContent('#badge') === '1', 'Abzeichen 1');
  await p.locator('.tile', { hasText: 'Blumen' }).locator('.tile-go').click();
  await p.waitForFunction(() => [...document.querySelectorAll('.tile')].some(t => t.textContent.includes('Blumen') && t.querySelector('.tally').textContent === '1×'));
  pruefe(true, 'Kachel zaehlt 1x');
  await p.click('#tabs [data-v="dauer"]');
  await p.waitForSelector('.drow');
  pruefe(await p.locator('.drow').count() === 4, 'Reiter Dauer: vier Zeilen');
  await bild('02-dauer'); await breit('dauer');
  await p.evaluate(() => { document.querySelectorAll('dialog.skk-dlg[open]').forEach(d => d.close()); document.getElementById('toast').classList.remove('show'); });
  await p.click('[data-newdauer]');
  await p.waitForSelector('#dlg[open] #fT');
  pruefe(await p.isVisible('#fDutyWrap') && !(await p.isVisible('#fModeWrap')), 'neue Daueraufgabe: Pflichtfelder sichtbar');
  await p.fill('#fT', 'Müll rausbringen');
  await p.click('[data-seg="duty"] [data-val="fest"]');
  await p.click('[data-duser] button >> nth=1');
  await bild('03-anlegen');
  await p.click('#dlg [data-submit]');
  await p.waitForFunction(() => document.querySelectorAll('.drow').length === 5);
  pruefe((await p.textContent('.drow:has-text("Müll")')).includes('Pflicht: Anna'), 'Pflichtperson gespeichert');
  await p.locator('.drow:has-text("Müll") .t-main').click();
  await p.click('#dlg [data-edit]');
  await p.waitForSelector('#dlg[open] [data-seg="duty"]');
  await p.click('[data-seg="duty"] [data-val="none"]');
  await p.click('#dlg [data-submit]');
  await p.waitForFunction(() => [...document.querySelectorAll('.drow')].some(t => t.textContent.includes('Müll') && t.textContent.includes('ohne Pflicht')));
  pruefe(true, 'Pflicht wieder entfernt');
  for (const w of [344, 1280]) {
    await p.setViewportSize({ width: w, height: 844 });
    await breit('dauer ' + w); await bild('04-dauer-' + w);
    await p.click('#tabs [data-v="heute"]'); await p.waitForSelector('.tile');
    await breit('heute ' + w); await bild('05-heute-' + w);
    await p.click('#tabs [data-v="dauer"]');
  }
  pruefe(!pfehler.length, 'keine Skriptfehler ' + pfehler.join(' | '));
} finally {
  await browser.close();
  sql(`delete from public.hh_households where id = '${hid}';`);
}
process.exit(fehler ? 1 : 0);
