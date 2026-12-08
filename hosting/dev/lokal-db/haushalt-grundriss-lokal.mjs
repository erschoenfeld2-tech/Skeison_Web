// Grundriss-Editor (freie Raumformen, Teilen, Zusammenfuehren) wie ein Nutzer gegen die LOKALE Supabase pruefen.
//   PW_DIR=<ordner mit playwright-core> node haushalt-grundriss-lokal.mjs <seiten-url> [bilder-ordner]
//   <seiten-url> z. B. http://localhost:5627/haushalt/ (testlab/serve.mjs liefert site/ mit lokaler Supabase aus)
// Voraussetzungen: lokale Supabase mit haushalt.sql, gruppen_kalender.sql, haushalt_rhythmus.sql, haushalt_grundriss.sql,
// Demo-Haushalt "WG Sonnenweg" (Eric, Anna, Ben) und dessen Erdgeschoss als Rechteck-Plan (Flur, Kueche, Wohnzimmer, Bad,
// Schlafzimmer wie in der Testbeschreibung). Der Test aendert den Plan dieses Haushalts.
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
const BASIS = process.argv[2], BILDER = process.argv[3];
if (!BASIS) { console.error('Aufruf: node haushalt-grundriss-lokal.mjs <seiten-url> [bilder-ordner]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const PW = 'lokal-test-1', COLS = 12, ROWS = 8;
let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const HH = sql(`select id from public.hh_households where name = 'WG Sonnenweg'`);
const ERIC = sql(`select id from public.wl_profiles where name = 'Eric'`);
const raum = n => sql(`select id from public.hh_rooms where household_id = '${HH}' and name = '${n}' order by created_at limit 1`);
const als = `select set_config('request.jwt.claims', '{"sub":"${ERIC}","role":"authenticated"}', true), set_config('request.jwt.claim.sub', '${ERIC}', true);`;
const alsEric = q => sql(`begin; ${als} ${q}; commit;`);

// Ausgangsplan herstellen: Erdgeschoss mit fuenf Rechtecken (Raeume neu, also ohne alte Formen)
sql(`delete from public.hh_floors where household_id = '${HH}'`);
alsEric(`select public.hh_plan_save('${HH}', '{"floors":[{"id":"n1","name":"Erdgeschoss","emoji":"🏠","rooms":[{"name":"Flur","emoji":"🚪","kind":"flur","x":0,"y":0,"w":2,"h":4},{"name":"Küche","emoji":"🍳","kind":"kueche","x":2,"y":0,"w":4,"h":3},{"name":"Wohnzimmer","emoji":"🛋️","kind":"wohnen","x":6,"y":0,"w":5,"h":4},{"name":"Bad","emoji":"🛁","kind":"bad","x":2,"y":3,"w":3,"h":3},{"name":"Schlafzimmer","emoji":"🛏️","kind":"schlafen","x":5,"y":4,"w":4,"h":3}]}]}'::jsonb)`);

// Vorbereitung: Aufgabe und Maschine im Flur (wandern beim Zusammenfuehren mit), Etagen-Aufgabe zum Abhaken
const flurAlt = raum('Flur');
pruefe(!!flurAlt && sql(`select count(*) from public.hh_rooms where household_id = '${HH}' and cells is null`) === '5', 'Ausgangsplan: 5 Rechteck-Raeume');
sql(`delete from public.hh_tasks where household_id = '${HH}' and title in ('Flur fegen', 'EG saugen'); delete from public.hh_machines where household_id = '${HH}' and name = 'Staubsauger-Roboter';`);
alsEric(`select public.hh_task_save('${HH}', jsonb_build_object('title', 'Flur fegen', 'emoji', '🧹', 'freq_unit', 'woche', 'freq_n', 1, 'mode', 'fest', 'assignee', '${ERIC}', 'room_id', '${flurAlt}'))`);
alsEric(`select public.hh_machine_save('${HH}', null, 'Staubsauger-Roboter', '🤖', 60, '${flurAlt}')`);
alsEric(`select public.hh_task_save('${HH}', jsonb_build_object('title', 'EG saugen', 'emoji', '🧹', 'freq_unit', 'woche', 'freq_n', 1, 'mode', 'fest', 'assignee', '${ERIC}',
  'floor_id', (select floor_id from public.hh_rooms where id = '${flurAlt}'), 'split', true))`);
const vorher = sql(`select string_agg(name || ':' || x || ',' || y || ',' || w || ',' || h, ' ' order by name) from public.hh_rooms where household_id = '${HH}'`);

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const pfehler = [];
async function neu(opts) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: 2, viewport: { width: 1280, height: 900 }, ...opts });
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  return p;
}
const bild = async (p, n, full) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!full }); };
async function anmelden(p, wer) {
  await p.waitForSelector('#login');
  await p.fill('#em', wer + '@skeison.test'); await p.fill('#pw', PW);
  await p.click('#login button[type=submit]');
  await p.waitForSelector('.hello');
}
// Mittelpunkt (oder Bruchteil fx/fy) eines Rasterfelds im offenen Editor
async function feld(p, x, y, fx = 0.5, fy = 0.5) {
  const b = await p.locator('#dlgBody .plan.edit').boundingBox();
  return { x: b.x + (x + fx) * b.width / COLS, y: b.y + (y + fy) * b.height / ROWS };
}
async function tippe(p, x, y, fx, fy) { const q = await feld(p, x, y, fx, fy); await p.mouse.click(q.x, q.y); await warte(120); }
async function wische(p, punkte) {
  const q0 = await feld(p, ...punkte[0]); await p.mouse.move(q0.x, q0.y); await p.mouse.down();
  for (const pt of punkte.slice(1)) { const q = await feld(p, ...pt); await p.mouse.move(q.x, q.y, { steps: 6 }); }
  await p.mouse.up(); await warte(200);
}
const werkzeug = (p, t) => p.click(`#dlgBody [data-tool="${t}"]`);
const raumImEditor = (p, name) => p.locator('#dlgBody .plan.edit .room', { hasText: name });

try {
  const p = await neu();
  await p.goto(BASIS);
  await anmelden(p, 'eric');
  await p.click('#tabs [data-v="haushalt"]');
  await p.waitForSelector('.plan-card .plan');
  pruefe(await p.locator('.plan-card .room').count() === 5 && await p.locator('.plan-card .room.shaped').count() === 0, 'Alter Plan: 5 Raeume, alle als Rechteck gezeichnet');
  await p.locator('.plan-card').scrollIntoViewIfNeeded();
  await bild(p, '01-alter-plan-unveraendert');

  // Editor oeffnen (Schritt 3 "Grob anordnen")
  await p.click('[data-plan-edit]');
  await p.waitForSelector('#dlgBody .tools');
  pruefe(await p.locator('#dlgBody .tools button').count() === 5, 'Werkzeugleiste mit 5 Werkzeugen');
  await bild(p, '02-editor-werkzeuge');

  // Wintergarten in der Vorauswahl (Schritt 2)
  await p.click('#dlgFoot [data-back]');
  pruefe(await p.locator('#dlgBody .add-rooms .chip', { hasText: 'Wintergarten' }).count() === 1, 'Wintergarten 🪴 in der Raum-Vorauswahl');
  await p.click('#dlgFoot [data-next]');
  await p.waitForSelector('#dlgBody .tools');

  // Feld: Wohnzimmer waehlen, zwei Felder rechts daneben anwischen
  await werkzeug(p, 'feld');
  await tippe(p, 7, 1);
  pruefe(await p.locator('#dlgBody .room.sel', { hasText: 'Wohnzimmer' }).count() === 1, 'Feld-Werkzeug: Antippen waehlt den Raum');
  await wische(p, [[11, 0], [11, 1]]);
  pruefe(await raumImEditor(p, 'Wohnzimmer').evaluate(e => e.classList.contains('shaped')), 'Feld: Wohnzimmer hat jetzt eine freie Form');
  // nicht anliegendes Feld wird nicht genommen
  await tippe(p, 11, 6);
  pruefe(await p.textContent('#toastText') === 'Felder müssen am Raum anliegen', 'Feld: nicht anliegende Felder werden abgelehnt (Meldung im Fenster)');
  pruefe(await p.locator('#dlg #toast.show').count() === 1, 'Meldung steckt im offenen Fenster (sichtbar)');
  // Halb: Feld unter dem neuen Stueck, zweimal tippen wechselt die Seite
  await werkzeug(p, 'halb');
  await tippe(p, 11, 2);
  await bild(p, '03-halbes-feld');
  // Diagonal: links unten am Wohnzimmer
  await werkzeug(p, 'diag');
  await tippe(p, 5, 3);
  await bild(p, '04-diagonal');

  // Radieren: Schlafzimmer in der Mitte durchtrennen -> Rueckfrage Teilen
  await werkzeug(p, 'radier');
  await wische(p, [[7, 4], [7, 5], [7, 6]]);
  await p.waitForSelector('.dlg-ask[open]');
  pruefe(/In zwei Räume teilen\?/.test(await p.textContent('#askTitle')), 'Radieren: Rueckfrage "In zwei Räume teilen?"');
  await warte(400); await bild(p, '05-teilen-frage');
  await p.click('.dlg-ask [data-ask="split"]');
  pruefe(await p.locator('#dlgBody .plan.edit .room', { hasText: 'Schlafzimmer 2' }).count() === 1, 'Geteilt: neuer Raum "Schlafzimmer 2"');

  // Zusammenfuehren nach Umbenennen: Bad -> "flur " liegt am Flur an
  await werkzeug(p, 'move');
  await raumImEditor(p, 'Bad').click();
  await p.fill('#rN', 'flur ');
  await p.press('#rN', 'Tab');
  await p.waitForSelector('.dlg-ask[open]');
  pruefe(/zusammenführen\?/.test(await p.textContent('#askTitle')), 'Gleicher Name und anliegend: Rueckfrage Zusammenfuehren');
  await warte(400); await bild(p, '06-zusammenfuehren-frage');
  await p.click('.dlg-ask [data-ask="merge"]');
  await warte(200);
  pruefe(await p.locator('#dlg #toast.show #toastBtn:not([hidden])').count() === 1, 'Nach dem Zusammenfuehren: Rueckgaengig angeboten');
  await bild(p, '07-zusammengefuehrt');
  pruefe(await p.locator('#dlgBody .plan.edit .room').count() === 5, 'Zusammengefuehrt: ein Raum weniger');

  // Getrennt lassen: Schlafzimmer 2 -> "Schlafzimmer", Feld dazwischen wieder malen -> Frage, "Getrennt lassen"
  await raumImEditor(p, 'Schlafzimmer 2').click();
  await p.fill('#rN', 'Schlafzimmer'); await p.press('#rN', 'Tab');
  await warte(200);
  pruefe(await p.locator('.dlg-ask[open]').count() === 0, 'Nicht anliegend: keine Rueckfrage');
  await werkzeug(p, 'feld');
  await wische(p, [[7, 5]]);
  await p.waitForSelector('.dlg-ask[open]');
  await p.click('.dlg-ask [data-ask="keep"]');
  await werkzeug(p, 'radier'); await wische(p, [[7, 5]]);
  await werkzeug(p, 'feld'); await wische(p, [[7, 5]]);
  await warte(200);
  pruefe(await p.locator('.dlg-ask[open]').count() === 0, 'Getrennt lassen: fuer dieses Paar keine neue Frage');
  await bild(p, '08-editor-fertig');

  // Ziehen ueber den Fensterrand schliesst nicht (Markieren im Namensfeld bis nach draussen)
  const inp = await p.locator('#rN').boundingBox();
  await p.mouse.move(inp.x + 10, inp.y + inp.height / 2); await p.mouse.down();
  await p.mouse.move(5, 5, { steps: 8 }); await p.mouse.up(); await warte(200);
  pruefe(await p.locator('#dlg[open]').count() === 1, 'Markieren bis ausserhalb schliesst das Fenster nicht');

  await p.click('#dlgFoot [data-submit]');
  await p.waitForSelector('#dlg', { state: 'hidden' });
  await p.waitForSelector('.plan-card .plan');
  await warte(300);

  // Datenbank
  const flurNeu = raum('Flur') || raum('flur');
  pruefe(sql(`select count(*) from public.hh_rooms where household_id = '${HH}' and lower(btrim(name)) = 'flur'`) === '1', 'DB: nur noch ein Flur');
  pruefe(sql(`select room_id from public.hh_tasks where household_id = '${HH}' and title = 'Flur fegen'`) === flurNeu && flurNeu !== flurAlt, 'DB: Aufgabe "Flur fegen" haengt am bleibenden Raum');
  pruefe(sql(`select room_id from public.hh_machines where household_id = '${HH}' and name = 'Staubsauger-Roboter'`) === flurNeu, 'DB: Maschine zieht mit um');
  pruefe(sql(`select cells is not null and w = 7 from public.hh_rooms where household_id = '${HH}' and name = 'Wohnzimmer'`) === 't', 'DB: Wohnzimmer als freie Form, Rechteck mitgerechnet');
  pruefe(sql(`select cells is null and x = 2 and w = 4 from public.hh_rooms where household_id = '${HH}' and name = 'Küche'`) === 't', 'DB: unveraenderte Kueche bleibt Rechteck');
  pruefe(sql(`select count(*) from public.hh_rooms where household_id = '${HH}' and name like 'Schlafzimmer%'`) === '2', 'DB: zwei Schlafzimmer nach dem Teilen');

  // Ansicht im Haushalt: freie Formen, Antippen der Form oeffnet den Raum
  pruefe(await p.locator('.plan-card .room.shaped').count() >= 2, 'Haushalt-Ansicht zeigt freie Formen');
  await p.locator('.plan-card').scrollIntoViewIfNeeded();
  await bild(p, '09-plan-freie-formen');
  const wz = await p.locator('.plan-card .room', { hasText: 'Wohnzimmer' }).boundingBox();
  // rechts oben im umschliessenden Rechteck liegt das angemalte Feld (11, 0)
  await p.mouse.click(wz.x + wz.width - 8, wz.y + 8);
  await p.waitForSelector('#dlg[open]');
  pruefe(/Wohnzimmer/.test(await p.textContent('#dlgTitle')), 'Antippen des angemalten Felds oeffnet das Wohnzimmer');
  await p.click('#dlg [data-close]');
  await p.waitForSelector('#dlg', { state: 'hidden' });
  // Ecke ausserhalb der Form (unter dem halben Feld) gehoert nicht zum Wohnzimmer
  const leer = await p.locator('.plan-card .plan').boundingBox();
  await p.mouse.click(leer.x + 11.5 * leer.width / COLS, leer.y + 2.8 * leer.height / ROWS);
  await warte(250);
  pruefe(await p.locator('#dlg[open]').count() === 0, 'Leerer Teil des Rechtecks ist nicht anklickbar');

  // Raum fuer Raum abhaken zeigt die Formen
  await p.click('#tabs [data-v="aufgaben"]');
  await p.locator('.task', { hasText: 'EG saugen' }).locator('[data-done]').click();
  await p.waitForSelector('#dlg .plan .room.todo');
  pruefe(await p.locator('#dlg .plan .room.shaped.todo').count() >= 2, 'Abhaken: freie Formen als offene Raeume');
  const lb = await p.locator('#dlg .plan .room.shaped', { hasText: 'Wohnzimmer' }).locator('.rl').boundingBox();
  await p.mouse.click(lb.x + lb.width / 2, lb.y + lb.height / 2);
  await warte(500);
  await bild(p, '10-abhaken-formen');
  pruefe(await p.locator('#dlg .plan .room.shaped.on', { hasText: 'Wohnzimmer' }).count() === 1, 'Abhaken: Form antippen hakt den Raum ab');
  await p.keyboard.press('Escape');

  // Handy
  const m = await neu({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await m.goto(BASIS);
  await anmelden(m, 'eric');
  await m.evaluate(() => document.querySelector('#tabs [data-v="haushalt"]').click());
  await m.waitForSelector('.plan-card .plan');
  await m.locator('.plan-card').scrollIntoViewIfNeeded();
  await bild(m, '11-handy-plan');
  await m.click('[data-plan-edit]');
  await m.waitForSelector('#dlgBody .tools');
  await m.click('#dlgBody [data-tool="feld"]');
  await bild(m, '12-handy-editor');
  pruefe(await m.evaluate(() => { const t = document.querySelector('#dlgBody .tools'); return t.scrollWidth <= t.clientWidth + 2; }), 'Handy: Werkzeugleiste passt in die Breite');

  pruefe(!pfehler.length, 'Keine Skriptfehler' + (pfehler.length ? ': ' + pfehler.join(' | ') : ''));
} catch (e) {
  console.log('FEHLER Abbruch: ' + e.message); fehler++;
} finally {
  await browser.close();
}
console.log(fehler ? fehler + ' Fehler' : 'Alle Grundriss-Pruefungen bestanden');
console.log('Plan vorher: ' + vorher);
process.exit(fehler ? 1 : 0);
