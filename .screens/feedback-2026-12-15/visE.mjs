// E: Genshin Impact als eigener Reiter (HoYoverse-Konto, Enka-Daten im gp_cache) -- NUR lokal, Testdaten fuer Eric
// (Beispiel-UID aus der Enka-Doku). Bilder von enka.network echt. gp-sync selbst prueft gi-test (siehe FEEDBACK).
import { chromium, SEITE, LOKAL, DIR, pruefe, fehlerZahl, sitzung } from './h.mjs';
const QUELLEN = /^https:\/\/(enka\.network|fortnite-api\.com|shared\.akamai\.steamstatic\.com|cdn\.akamai\.steamstatic\.com)\//;
const b = await chromium.launch({ channel: 'msedge', headless: true });
async function seite(s, opts = {}) {
  const c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', viewport: { width: 1366, height: 900 }, ...opts });
  await c.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL) || QUELLEN.test(u.href)), r => r.abort());
  await c.addInitScript(x => { if (!localStorage.getItem('wl-session')) localStorage.setItem('wl-session', x); }, JSON.stringify(s));
  const p = await c.newPage(); p.fehler = []; p.on('pageerror', e => p.fehler.push(e.message)); return p;
}
try {
  const s = await sitzung('eric@skeison.test');
  for (const [w, h] of [[1366, 900], [344, 800]]) {
    const p = await seite(s, { viewport: { width: w, height: h } });
    await p.goto(SEITE + '/gaming/#genshin'); await p.waitForSelector('#tab-gi', { timeout: 30000 }); await p.waitForTimeout(3500);
    await p.evaluate(() => document.querySelector('#tab-gi').click()); await p.waitForTimeout(2000);
    const tab = await p.locator('#tab-gi').textContent();
    pruefe(/Genshin/.test(tab) && /AR 57/.test(tab), `${w}: Reiter „Genshin“ mit AR (${tab.replace(/\n/g, ' ')})`);
    const over = await p.locator('#p-gi .stats').textContent();
    pruefe(/Abenteuerrang/.test(over) && /458/.test(over) && /8-3/.test(over), `${w}: Überblick mit Abenteuerrang, Erfolgen, Abyss`);
    pruefe(await p.locator('#p-gi .fig-name b').textContent() === 'Algoinde', `${w}: Name in der Figur`);
    await p.screenshot({ path: DIR + `E-genshin-ueberblick-${w}.png` });
    await p.locator('#ct-gi [role=tab]', { hasText: 'Figuren' }).click(); await p.waitForTimeout(1500);
    pruefe(await p.locator('#p-gi .gi-char').count() === 4, `${w}: 4 Figuren im Schaufenster`);
    pruefe(await p.locator('#p-gi .gi-char.s5', { hasText: 'Ganyu' }).count() === 1, `${w}: Ganyu als 5★`);
    pruefe(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}: kein seitliches Scrollen`);
    await p.locator('#p-gi').scrollIntoViewIfNeeded();
    await p.screenshot({ path: DIR + `E-genshin-figuren-${w}.png` });
    const sb = await p.locator('#accBarList', { hasText: 'Abenteuerrang 57' }).count();
    pruefe(sb === 1, `${w}: Konten-Leiste zeigt „Abenteuerrang 57 · Welt 8“`);
    pruefe(!p.fehler.length, `${w}: keine Skriptfehler ${p.fehler.join(' | ')}`);
    await p.context().close();
  }
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
