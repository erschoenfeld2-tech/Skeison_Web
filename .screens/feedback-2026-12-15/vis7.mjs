// Punkt 7: Mitglied aus einer Rotation nehmen (Aufgabe anlegen als Eric in "WG Sonnenweg", Ben herausnehmen) -- NUR lokal.
// Legt die Aufgabe "Bad putzen (Test Rotation)" an und laesst sie fuer die Vorschau stehen (wegraeumen: siehe FEEDBACK-2026-12-15.md).
import { execFileSync } from 'node:child_process';
import { chromium, SEITE, DIR, pruefe, fehlerZahl, sitzung, ctx } from './h.mjs';
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const TITEL = 'Bad putzen (Test Rotation)';
sql(`delete from hh_tasks where title = '${TITEL}'`);
const b = await chromium.launch({ channel: 'msedge', headless: true });
try {
  for (const [w, n] of [[1280, 'pc'], [344, 'fold']]) {
    const p = await ctx(b, await sitzung('eric@skeison.test'), w < 500 ? { viewport: { width: w, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: w, height: 900 } });
    await p.goto(SEITE + '/haushalt/'); await p.waitForSelector('#tabs:not([hidden])', { timeout: 20000 });
    await p.evaluate(() => document.querySelector('#tabs [data-v="aufgaben"]').click()); await p.waitForTimeout(600);
    if (n === 'pc') {
      await p.click('[data-new]'); await p.waitForSelector('#fT');
      await p.fill('#fT', TITEL);
      await p.locator('[data-seg="mode"] button[data-val="rotation"]').click();
      pruefe(await p.locator('[data-order] li').count() === 3, 'Reihenfolge zeigt 3 Personen');
      await p.locator('[data-order] li', { hasText: 'Ben' }).locator('[data-skip]').click();
      pruefe(await p.locator('[data-order] li').count() === 2 && await p.locator('[data-order-out] li', { hasText: 'Ben' }).count() === 1, 'Ben unter "macht hier nicht mit"');
      const hint = await p.locator('#fRotHint').innerText();
      pruefe(!/Ben/.test(hint), 'Hinweis ohne Ben: ' + hint);
      pruefe(await p.locator('[data-order] [data-skip]:disabled').count() === 0, 'Bei 2 Personen ist ✕ noch frei');
      await p.locator('#fOrderWrap').screenshot({ path: DIR + '7-rotation-auswahl-pc.png' });
      await p.screenshot({ path: DIR + '7-rotation-dialog-pc.png' });
      await p.click('#dlgFoot [data-submit]'); await p.waitForTimeout(1500);
      const pool = sql(`select array_to_string(array(select (select name from wl_profiles where id = x) from unnest(private.hh_pool(t)) x), ',') from hh_tasks t where title = '${TITEL}'`);
      pruefe(pool && !/Ben/.test(pool), 'Datenbank: Kreis ohne Ben (' + pool + ')');
    } else {
      await p.locator('.task', { hasText: TITEL }).first().click(); await p.waitForTimeout(400);
      const ed = p.locator('button:has-text("Bearbeiten"), [data-edit]').first(); if (await ed.count()) { await ed.click(); }
      await p.waitForSelector('#fOrderWrap', { timeout: 8000 }).catch(() => {});
      pruefe(await p.locator('[data-order-out] li', { hasText: 'Ben' }).count() === 1, 'Erneut geoeffnet: Ben ist weiter herausgenommen');
      const sw = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      pruefe(sw[0] <= sw[1], 'Fold 344 px: kein Querscroll im Fenster ' + sw);
      await p.locator('#fOrderWrap').scrollIntoViewIfNeeded(); await p.screenshot({ path: DIR + '7-rotation-fold-344.png' });
    }
    console.log('Seitenfehler: ' + p.fehler.join(' | '));
    await p.close();
  }
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
