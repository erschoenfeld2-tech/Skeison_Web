// D: Fortnite im Epic-Launcher-Reiter (Live-Zahlen) und Anzeige-Skin (Editor) -- NUR lokal, Testdaten fuer Eric
// (Epic-Cache, zwei Outfits, Launcher-Reiter "Epic Games"; siehe FEEDBACK-2026-12-15.md). fortnite-api.com/Steam-Bilder echt.
import { chromium, SEITE, LOKAL, DIR, pruefe, fehlerZahl, sitzung } from './h.mjs';
import { execFileSync } from 'node:child_process';
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
sql(`update gp_profiles set layout = layout #- '{g,fn,skin}' where id = '00000000-0000-4000-8000-000000000001'`);
const QUELLEN = /^https:\/\/(fortnite-api\.com|shared\.akamai\.steamstatic\.com|cdn\.akamai\.steamstatic\.com|steamcdn-a\.akamaihd\.net|shared\.fastly\.steamstatic\.com|cdn\.cloudflare\.steamstatic\.com)\//;
const b = await chromium.launch({ channel: 'msedge', headless: true });
async function seite(s, opts = {}) {
  const c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', viewport: { width: 1366, height: 900 }, ...opts });
  await c.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL) || QUELLEN.test(u.href)), r => r.abort());
  await c.addInitScript(x => { if (!localStorage.getItem('wl-session')) localStorage.setItem('wl-session', x); }, JSON.stringify(s));
  const p = await c.newPage(); p.fehler = []; p.on('pageerror', e => p.fehler.push(e.message)); return p;
}
const tab = async (p, key) => { await p.evaluate(k => document.querySelector('#tab-' + CSS.escape(k)).click(), key); await p.waitForTimeout(1800); };
try {
  const s = await sitzung('eric@skeison.test');
  const p = await seite(s);
  await p.goto(SEITE + '/gaming/'); await p.waitForSelector('#tab-fn', { timeout: 30000 }); await p.waitForTimeout(4000);
  await tab(p, 'fn');
  await p.waitForFunction(() => document.querySelector('#figFnName b').textContent !== 'Fortnite', null, { timeout: 60000 }).catch(() => {});
  const f1 = await p.locator('#figFnName b').innerText();
  pruefe(f1 && !/^Fortnite$/i.test(f1), 'Bühne ohne Wahl: erstes Outfit (' + f1 + ')');
  // Epic-Launcher-Reiter
  const ck = await p.evaluate(() => [...document.querySelectorAll('[role=tab][data-game^="c-"]')].map(x => x.dataset.game)[0]);
  await tab(p, ck);
  const pan = p.locator('#p-' + ck);
  const first = await pan.locator('.games .game').first().innerText();
  pruefe(/Fortnite/.test(first) && /Live · 42 Siege · K\/D 2,37/.test(first), 'Epic-Reiter: Fortnite oben mit Live-Zahlen (' + first.replace(/\n/g, ' / ') + ')');
  pruefe(/150,5 Std|150 Std|150,5/.test(first), 'Spielzeit aus dem Epic-Konto (9030 min)');
  pruefe(await pan.locator('.games .game', { hasText: 'Fortnite' }).count() === 1, 'Fortnite nur einmal (selbst eingetragenes ersetzt)');
  await pan.locator('.subtabs [role=tab]', { hasText: 'Überblick' }).click().catch(() => {}); await p.waitForTimeout(600);
  pruefe(await pan.locator('.stats', { hasText: 'Fortnite-Siege' }).count() === 1, 'Überblick: Kachel Fortnite-Siege');
  await p.screenshot({ path: DIR + 'D-epic-ueberblick.png' });
  await pan.locator('.subtabs [role=tab]', { hasText: 'Bibliothek' }).click().catch(() => {}); await p.waitForTimeout(600);
  await p.screenshot({ path: DIR + 'D-epic-bibliothek.png' });
  // Editor: Anzeige-Skin
  await p.evaluate(() => window.Gaming.onEdit('g:fortnite/skins')); 
  await p.waitForSelector('.fn-show-row [data-show-id]', { timeout: 90000 });
  pruefe(await p.locator('.fn-show-row [data-show-id]').count() === 2, 'Editor: zwei Outfits zur Wahl');
  const ziel = await p.locator('.fn-show-row [data-show-id]:not(.on)').first().getAttribute('data-show-id'), zielName = await p.locator('.fn-show-row [data-show-id="' + ziel + '"]').getAttribute('title');
  await p.locator('.fn-show-row [data-show-id="' + ziel + '"]').click(); await p.waitForTimeout(3500);
  pruefe(await p.locator('.fn-show-row .on').getAttribute('data-show-id') === ziel, zielName + ' markiert');
  await p.locator('.fn-show').screenshot({ path: DIR + 'D-anzeige-skin-editor.png' });
  pruefe(sql(`select layout->'g'->'fn'->>'skin' from gp_profiles where id = '00000000-0000-4000-8000-000000000001'`) === ziel, 'gespeichert in gp_profiles.layout (g.fn.skin)');
  const p2 = await seite(s);
  await p2.goto(SEITE + '/gaming/#fortnite'); await p2.waitForSelector('#tab-fn', { timeout: 30000 }); await p2.waitForTimeout(3000); await tab(p2, 'fn');
  await p2.waitForFunction(n => document.querySelector('#figFnName b').textContent === n, zielName, { timeout: 60000 }).catch(() => {});
  pruefe(await p2.locator('#figFnName b').textContent() === zielName, 'Bühne zeigt ' + zielName + ' als Anzeige-Skin (vorher ' + f1 + ')');
  await p2.waitForTimeout(2500); await p2.screenshot({ path: DIR + 'D-buehne-peely.png' });
  const m = await seite(s, { viewport: { width: 344, height: 800 } });
  await m.goto(SEITE + '/gaming/'); await m.waitForSelector('#tab-fn', { timeout: 30000 }); await m.waitForTimeout(3000); await tab(m, ck);
  pruefe(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '344 px: kein seitliches Scrollen');
  await m.screenshot({ path: DIR + 'D-epic-344.png' });
  pruefe(!p.fehler.length && !p2.fehler.length && !m.fehler.length, 'keine Skriptfehler ' + p.fehler.concat(p2.fehler, m.fehler).join(' | '));
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
