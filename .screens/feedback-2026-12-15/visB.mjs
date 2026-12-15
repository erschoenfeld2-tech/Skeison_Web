// B: fehlende Karten eines Sets ausgegraut (Pokemon/Magic/Yu-Gi-Oh). Lokal, Kartenquellen echt (Netz).
import { chromium, DIR, pruefe, fehlerZahl, sitzung } from './h.mjs';
import { seite, zurSammlung } from './visA.mjs';
const b = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const s = await sitzung('eric@skeison.test');
  for (const [cat, w] of [['pokemon', 1366], ['magic', 1366], ['yugioh', 1366], ['pokemon', 344]]) {
    const p = await seite(b, s, { viewport: { width: w, height: 900 } });
    await zurSammlung(p, cat);
    const t = p.locator('[data-sc-miss]').first();
    pruefe(await t.count() === 1, `${cat} ${w}: Umschalter „Fehlende zeigen“ da`);
    await t.click();
    await p.waitForSelector('.sc-miss', { timeout: 30000 }).catch(() => null);
    await p.waitForTimeout(1500);
    const r = await p.evaluate(() => ({ own: document.querySelectorAll('.sc-grid .sc-card:not(.sc-miss)').length, miss: document.querySelectorAll('.sc-miss').length,
      head: document.querySelector('.sc-h small:not(:empty)') && [...document.querySelectorAll('.sc-h')].map(h => h.textContent).join(' | '), sw: document.documentElement.scrollWidth, iw: innerWidth,
      first: [...document.querySelectorAll('.sc-grid')].pop().firstElementChild.textContent }));
    pruefe(r.miss > 10, `${cat} ${w}: ${r.miss} fehlende grau, ${r.own} eigene (${r.head})`);
    pruefe(r.sw <= r.iw, `${cat} ${w}: kein seitliches Scrollen`);
    await p.waitForTimeout(1500);
    await p.screenshot({ path: DIR + `B-fehlende-${cat}-${w}.png` });
    // Umschalter bleibt gemerkt
    await zurSammlung(p, cat); await p.waitForTimeout(1500);
    pruefe(await p.locator('.sc-miss').count() > 10, `${cat} ${w}: nach Neuladen weiter an (aus dem Zwischenspeicher)`);
    await p.locator('[data-sc-miss]').first().click(); await p.waitForTimeout(500);
    pruefe(await p.locator('.sc-miss').count() === 0, `${cat} ${w}: ausblenden geht`);
    pruefe(!p.fehler.length, `${cat} ${w}: keine Skriptfehler ${p.fehler.join(' | ')}`);
    await p.context().close();
  }
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
