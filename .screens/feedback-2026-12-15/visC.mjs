// C: Rhythmus "Dauernd" (Haushalt) -- NUR lokal, WG Sonnenweg als Eric. Legt "Katzenklo (Test Dauernd)" an und laesst sie
// fuer die Vorschau stehen; die Spuelmaschine wird auf "dauernd anstellen" gestellt (Rueckbau: siehe FEEDBACK-2026-12-15.md).
import { execFileSync } from 'node:child_process';
import { chromium, SEITE, DIR, pruefe, fehlerZahl, sitzung, ctx } from './h.mjs';
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const TITEL = 'Katzenklo (Test Dauernd)';
sql(`delete from hh_tasks where title = '${TITEL}'`);
const b = await chromium.launch({ channel: 'msedge', headless: true });
const offen = p => p.evaluate(() => document.querySelector('#badge').hidden ? 0 : +document.querySelector('#badge').textContent);
try {
  const s = await sitzung('eric@skeison.test');
  const p = await ctx(b, s, { viewport: { width: 1280, height: 900 } });
  await p.goto(SEITE + '/haushalt/'); await p.waitForSelector('#tabs:not([hidden])', { timeout: 20000 });
  const vorher = await offen(p);
  await p.evaluate(() => document.querySelector('#tabs [data-v="aufgaben"]').click()); await p.waitForTimeout(600);
  await p.click('[data-new]'); await p.waitForSelector('#fT');
  await p.fill('#fT', TITEL);
  await p.locator('[data-seg="unit"] button[data-val="dauer"]').click();
  pruefe(await p.locator('#fModeWrap').isHidden() && await p.locator('#fNWrap').isHidden() && await p.locator('#fDWrap').isHidden(), 'Dauernd: Zuteilung, Abstand und Termin ausgeblendet');
  pruefe(await p.locator('#fDauerHint').isVisible(), 'Hinweis zu Dauernd sichtbar');
  await p.screenshot({ path: DIR + 'C-dauernd-dialog.png' });
  await p.click('#dlgFoot [data-submit]'); await p.waitForTimeout(1500);
  pruefe(sql(`select freq_unit || ',' || mode from hh_tasks where title = '${TITEL}'`) === 'dauer,frei', 'Datenbank: dauer, wer Zeit hat');
  await p.evaluate(() => document.querySelector('#tabs [data-v="heute"]').click()); await p.waitForTimeout(800);
  const row = p.locator('.task.dauer', { hasText: TITEL });
  pruefe(await row.count() === 1, 'Heute: steht unter „Immer wieder“');
  pruefe(await offen(p) === vorher, 'Abzeichen zählt dauernde Aufgabe nicht (' + vorher + ')');
  await row.locator('[data-done]').click(); await p.waitForTimeout(1500);
  await row.locator('[data-done]').click(); await p.waitForTimeout(1500);
  const txt = await p.locator('.task.dauer', { hasText: TITEL }).innerText();
  pruefe(/heute 2×/.test(txt) && /Eric/.test(txt), 'Nach 2× Abhaken: „heute 2× · zuletzt … Eric“');
  pruefe(/noch 1× heute/.test(txt), 'Punkte-Hinweis: noch 1× heute');
  await row.locator('[data-done]').click(); await p.waitForTimeout(1500);
  pruefe(/heute keine Punkte mehr/.test(await p.locator('.task.dauer', { hasText: TITEL }).innerText()), 'Nach 3×: heute keine Punkte mehr');
  pruefe(sql(`select string_agg(points::text, ',' order by id) from hh_log where task_id = (select id from hh_tasks where title = '${TITEL}')`) === '2,2,2', 'Punkte in hh_log 2,2,2');
  // Ben sieht die Aufgabe auch und kann sie abhaken
  const ben = await ctx(b, await sitzung('ben@skeison.test'), { viewport: { width: 1280, height: 900 } });
  await ben.goto(SEITE + '/haushalt/'); await ben.waitForSelector('#tabs:not([hidden])', { timeout: 20000 }).catch(() => {});
  const brow = ben.locator('.task.dauer', { hasText: TITEL });
  if (await brow.count()) {
    await brow.locator('[data-done]').click(); await ben.waitForTimeout(1500);
    pruefe(/heute 4×/.test(await ben.locator('.task.dauer', { hasText: TITEL }).innerText()) && /Ben/.test(await ben.locator('.task.dauer', { hasText: TITEL }).innerText()), 'Ben hakt ab: heute 4× · zuletzt Ben');
    pruefe(sql(`select points from hh_log where task_id = (select id from hh_tasks where title = '${TITEL}') order by id desc limit 1`) === '0', 'Vierter Durchgang: 0 Punkte');
  } else pruefe(false, 'Ben sieht die Aufgabe (anderer Haushalt-Favorit?)');
  await ben.close();
  // Maschine: Spuelmaschine dauernd anstellen
  await p.reload(); await p.waitForSelector('#tabs:not([hidden])');
  await p.evaluate(() => document.querySelector('#tabs [data-v="haushalt"]').click()); await p.waitForTimeout(800);
  const mrow = p.locator('.row', { hasText: /Spülmaschine/ }).first();
  await mrow.click(); await p.waitForSelector('#mStart');
  await p.check('#mStart'); await p.check('#mDauer');
  await p.locator('#mDauer').scrollIntoViewIfNeeded(); await p.screenshot({ path: DIR + 'C-maschine-dauernd.png' });
  await p.click('#dlgFoot [data-submit]'); await p.waitForTimeout(1500);
  pruefe(sql(`select freq_unit || ',' || mode from hh_tasks t join hh_machines m on m.id = t.machine_id join hh_households h on h.id = m.household_id where h.name = 'WG Sonnenweg' and m.name like 'Spül%' and t.machine_kind = 'start' and t.active`) === 'dauer,frei', 'Spülmaschine: Anstellen dauernd');
  await p.evaluate(() => document.querySelector('#tabs [data-v="heute"]').click()); await p.waitForTimeout(800);
  const top = await p.evaluate(() => { const c = document.querySelector('.cols > div'); return [...c.querySelectorAll('.sec-h h2')].map(h => h.textContent).slice(0, 3).join(' | '); });
  pruefe(/^Maschinen \| Immer wieder \| Deine Daily Doings/.test(top), 'Heute: Maschinen und Immer wieder oben (' + top + ')');
  await p.screenshot({ path: DIR + 'C-heute-pc.png' });
  // Handy 344
  const m = await ctx(b, s, { viewport: { width: 344, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await m.goto(SEITE + '/haushalt/'); await m.waitForSelector('#tabs:not([hidden])', { timeout: 20000 }); await m.waitForTimeout(800);
  pruefe(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '344 px: kein seitliches Scrollen');
  await m.screenshot({ path: DIR + 'C-heute-344.png', fullPage: true });
  pruefe(!p.fehler.length && !m.fehler.length, 'keine Skriptfehler ' + p.fehler.concat(m.fehler).join(' | '));
  await m.close(); await p.close();
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
