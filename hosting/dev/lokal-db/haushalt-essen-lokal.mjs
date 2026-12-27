// Essensplaner (Reiter "Essen" im Haushalt) wie ein Nutzer gegen die LOKALE Supabase pruefen (NUR lokal).
//   PW_DIR=<ordner mit playwright-core> node haushalt-essen-lokal.mjs [bilder-ordner]
// Voraussetzungen: lokale Supabase mit haushalt.sql + haushalt_essen.sql, Testkonten aus testdaten.sql, Microsoft Edge,
// Testserver (essensplaner-server.mjs) auf BASIS. Legt fuer Eric den Haushalt "WG Sonnenweg" (mit Anna und Ben) an
// und laesst ihn als Vorschau stehen (BEHALTEN=0 loescht ihn am Ende).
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
if (!chromium) throw new Error('playwright-core fehlt: PW_DIR setzen');
const BILDER = process.argv[2], BASIS = process.env.BASIS || 'http://127.0.0.1:5661/haushalt/', PW = 'lokal-test-1';
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
const als = n => `select set_config('request.jwt.claims', json_build_object('sub', (select id from public.wl_profiles where name = '${n}' limit 1), 'role', 'authenticated')::text, false);`;

// Haushalt fuer Eric mit Anna und Ben (vorher eigenen Test-Haushalt gleichen Namens entfernen)
sql(`delete from public.hh_households where name = 'WG Sonnenweg' and id in (select household_id from public.hh_members m join public.wl_profiles p on p.id = m.user_id where p.name = 'Eric');`);
const hid = sql(`${als('Eric')} select public.hh_household_save(null, 'WG Sonnenweg', '🏡');`).split('\n').pop();
const code = sql(`${als('Eric')} select public.hh_invite('${hid}');`).split('\n').pop();
for (const n of ['Anna', 'Ben']) sql(`${als(n)} select public.hh_join('${code}');`);
sql(`insert into public.hh_settings (user_id, fav_household) select id, '${hid}' from public.wl_profiles where name = 'Eric' on conflict (user_id) do update set fav_household = excluded.fav_household;`);

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const pfehler = [];
async function neu(opts) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: 1, viewport: { width: 1280, height: 900 }, ...opts });
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) pfehler.push(m.text()); });
  return p;
}
const bild = async (p, n, full) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!full }); };

try {
  const p = await neu();
  await p.goto(BASIS);
  await p.waitForSelector('#login');
  await p.fill('#em', 'eric@skeison.test'); await p.fill('#pw', PW);
  await p.click('#login button[type=submit]');
  await p.waitForSelector('#tabs:not([hidden])');
  // Skons-Geschenkfenster kann waehrend des Laufs aufgehen: schliessen
  await p.addLocatorHandler(p.locator('dialog.sks-ask[open]'), d => d.evaluate(x => x.close()));
  pruefe(await p.isVisible('#tabs [data-v="essen"]'), 'Reiter Essen da');
  await p.click('#tabs [data-v="essen"]');
  await p.waitForSelector('.ess-hero');
  pruefe(await p.isDisabled('[data-e="shuffle"]'), 'Ohne Gerichte ist Shuffeln aus');
  pruefe(await p.locator('[data-e="group"]').count() === 10 && await p.locator('[data-e="idea"]').count() >= 4, 'Schnellstart-Vorschlaege in Gruppen da');
  await bild(p, '01-leer', true);

  // Sechs Vorschlaege uebernehmen
  for (let i = 0; i < 6; i++) {
    await p.click('[data-e="idea"] >> nth=0');
    await p.waitForSelector('#dlg[open] #mN');
    if (i === 0) await bild(p, '02-gericht-vorschlag');
    await p.click('#dlg [data-submit]');
    await p.waitForFunction(() => !document.getElementById('dlg').open);
    await p.waitForFunction(n => document.querySelectorAll('.ess-card:not(.add)').length === n, i + 1);
  }
  pruefe(await p.locator('.ess-card:not(.add)').count() === 6, 'Sechs Gerichte als Karten');

  // Eigenes Gericht mit Zutaten, Enter legt neue Zeile an
  await p.click('[data-e="new"]');
  await p.fill('#mN', 'Omas Linsensuppe');
  await p.click('#dlg [data-emoji] button:has-text("🍲")');
  await p.fill('#dlg [data-ing] >> nth=0 >> [data-n]', 'Linsen'); await p.fill('#dlg [data-ing] >> nth=0 >> [data-q]', '250 g');
  await p.fill('#dlg [data-ing] >> nth=1 >> [data-n]', 'Möhren'); await p.fill('#dlg [data-ing] >> nth=1 >> [data-q]', '3');
  await p.fill('#dlg [data-ing] >> nth=2 >> [data-n]', 'Zwiebel'); await p.fill('#dlg [data-ing] >> nth=2 >> [data-q]', '1');
  await p.press('#dlg [data-ing] >> nth=2 >> [data-q]', 'Enter');
  pruefe(await p.locator('#dlg [data-ing]').count() === 4, 'Enter in der letzten Zutat legt neue Zeile an');
  await p.fill('#dlg [data-ing] >> nth=3 >> [data-n]', 'Würstchen'); await p.fill('#dlg [data-ing] >> nth=3 >> [data-q]', '4');
  await p.fill('#mT', 'Mit Essig abschmecken');
  await bild(p, '03-gericht-eigenes');
  await p.click('#dlg [data-submit]');
  await p.waitForFunction(() => !document.getElementById('dlg').open);
  pruefe(await p.waitForFunction(() => document.querySelectorAll('.ess-card:not(.add)').length === 7).then(() => true, () => false), 'Eigenes Gericht angelegt');

  // Shuffle
  await p.click('[data-e="shuffle"]');
  await p.waitForTimeout(300);
  await bild(p, '04-shuffle-laeuft');
  await p.waitForFunction(() => !document.querySelector('.ess-day.spin') && document.querySelector('.toast.show'), null, { timeout: 8000 });
  await warte(400);
  const heute = sql(`select private.hh_today()`);
  const offen = +sql(`select 7 - extract(isodow from private.hh_today())::int + 1`);
  const geplant = +sql(`select count(*) from public.hh_meal_days where household_id = '${hid}' and meal_id is not null`);
  pruefe(geplant === offen, 'Shuffle plant alle Tage ab heute bis Sonntag (' + geplant + '/' + offen + ')');
  pruefe(+sql(`select count(distinct meal_id) from public.hh_meal_days where household_id = '${hid}'`) === Math.min(geplant, 7), 'Keine Wiederholung in der Woche');
  const need = await p.locator('.ess-col:not(.have) .ess-item').count();
  pruefe(need > 0, 'Einkaufsliste aus dem Plan (' + need + ' Sachen)');
  await bild(p, '05-woche', true);

  // Abhaken: wandert zu Haben
  const erste = await p.locator('.ess-col:not(.have) .ess-item b >> nth=0').textContent();
  await p.click('.ess-col:not(.have) [data-e="tick"] >> nth=0');
  await p.waitForFunction(n => [...document.querySelectorAll('.ess-col.have .ess-item b')].some(b => b.textContent === n), erste);
  pruefe(true, 'Abgehakt: ' + erste + ' steht unter Haben');
  await warte(500);
  pruefe(sql(`select have and have_until is not null from public.hh_shop where household_id = '${hid}' and key = lower('${erste}')`) === 't', 'Gekauft gilt bis zum letzten Plantag');
  // immer da
  await p.click('.ess-col.have [data-e="always"] >> nth=0');
  await p.waitForSelector('.ess-col.have .ess-inf.on');
  pruefe(sql(`select have_until is null from public.hh_shop where household_id = '${hid}' and key = lower('${erste}')`) === 't', '♾ immer da gespeichert');
  // Von Hand
  await p.fill('.ess-add input', 'Kaffee');
  await p.press('.ess-add input', 'Enter');
  await p.waitForFunction(() => [...document.querySelectorAll('.ess-col:not(.have) .ess-item b')].some(b => b.textContent === 'Kaffee'));
  pruefe(true, 'Kaffee von Hand auf der Liste');

  // Tag festhalten und neu shuffeln: bleibt stehen
  const tag = sql(`select private.hh_today() + case when extract(isodow from private.hh_today()) < 7 then 1 else 0 end`);
  const vorher = sql(`select meal_id from public.hh_meal_days where household_id = '${hid}' and day = '${tag}'`);
  await p.click(`.ess-day[data-day="${tag}"]`);
  await p.waitForSelector('#dlg[open] #eK');
  await p.check('#eK');
  await bild(p, '06-tag');
  await p.click('#dlg [data-submit]');
  await p.waitForFunction(() => !document.getElementById('dlg').open);
  await p.waitForSelector(`.ess-day.locked[data-day="${tag}"]`);
  for (let i = 0; i < 3; i++) {
    await p.click('[data-e="shuffle"]');
    await p.waitForFunction(() => !document.querySelector('.ess-day.spin'), null, { timeout: 8000 });
    await warte(800);
  }
  pruefe(sql(`select meal_id from public.hh_meal_days where household_id = '${hid}' and day = '${tag}'`) === vorher, 'Festgehaltener Tag bleibt nach 3x Shuffle');

  // Vergangene Tage (fuer die Vorschau direkt in die DB): gelten als abgehakt
  sql(`insert into public.hh_meal_days (household_id, day, meal_id) select '${hid}', d::date, (select id from public.hh_meals where household_id = '${hid}' and d is not null order by random() limit 1)
    from generate_series(date_trunc('week', private.hh_today()), private.hh_today() - 1, interval '1 day') d on conflict do nothing;`);
  await p.reload(); await p.click('#tabs [data-v="essen"]'); await p.waitForSelector('.ess-week');
  const vorbei = await p.locator('.ess-day.past').count();
  pruefe(vorbei === 7 - offen, 'Vergangene Tage der Woche abgehakt (' + vorbei + ')');
  pruefe(vorbei === 0 || await p.locator('.ess-day.past .ok').count() === vorbei, 'Haken an vergangenen Tagen');
  pruefe(await p.locator('.ess-day.today').count() === 1, 'Heute hervorgehoben');
  await bild(p, '07-desktop', true);
  if (vorbei) { await p.click('.ess-day.past >> nth=0'); await p.waitForSelector('#dlg[open] .ess-past'); pruefe(/automatisch abgehakt/.test(await p.textContent('#dlg')), 'Vergangener Tag: nur ansehen'); await bild(p, '08-tag-vorbei'); await p.click('#dlg [data-close] >> nth=0'); }

  // Naechste Woche
  await p.click('[data-e="wk"][data-n="1"]');
  pruefe(/Nächste Woche/.test(await p.textContent('.ess-nav')), 'Naechste Woche anzeigbar');
  pruefe(await p.locator('.ess-day.empty').count() === 7, 'Naechste Woche noch leer');
  await p.click('[data-e="wk"][data-n="-1"]');

  // Handy
  const h = await neu({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await h.goto(BASIS);
  await h.waitForSelector('#login');
  await h.fill('#em', 'eric@skeison.test'); await h.fill('#pw', PW);
  await h.click('#login button[type=submit]');
  await h.waitForSelector('#tabs:not([hidden])');
  await h.click('#tabs [data-v="essen"]');
  await h.waitForSelector('.ess-week');
  const breit = await h.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  pruefe(breit, 'Handy: kein waagerechtes Scrollen');
  const bg = await h.evaluate(() => getComputedStyle(document.body).backgroundColor);
  pruefe(bg === 'rgb(15, 15, 14)', 'Hintergrund im Grau der Hauptseite (' + bg + ')');
  await bild(h, '09-handy', true);
  await h.click('.ess-card:not(.add) >> nth=0');
  await h.waitForSelector('#dlg[open]');
  await bild(h, '10-handy-gericht');
} catch (e) { pruefe(false, 'Abbruch: ' + e.message.split('\n').slice(0,6).join(' | ')); } finally {
  pruefe(pfehler.length === 0, 'Keine Skriptfehler' + (pfehler.length ? ': ' + pfehler.join(' | ') : ''));
  await browser.close();
  if (process.env.BEHALTEN === '0') sql(`delete from public.hh_households where id = '${hid}'`);
  console.log(fehler ? fehler + ' FEHLER' : 'ALLES OK');
  process.exit(fehler ? 1 : 0);
}
