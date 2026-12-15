// Punkt 8: Essen heute in der Wohnzimmer-Ansicht (Demo ohne Datenbank), Tablet quer/hoch und Fold 344 px
import { chromium, SEITE, DIR, pruefe, fehlerZahl, ctx } from './h.mjs';
const b = await chromium.launch({ channel: 'msedge', headless: true });
try {
  for (const [n, vp, extra] of [['tablet-quer', { width: 1280, height: 800 }, ''], ['tablet-hoch', { width: 800, height: 1280 }, ''], ['fold-344', { width: 344, height: 800 }, ''], ['ohne-essen', { width: 1280, height: 800 }, '&ohne-essen']]) {
    const p = await ctx(b, null, { viewport: vp, deviceScaleFactor: n.startsWith('fold') ? 2 : 1 }, () => localStorage.setItem('hh-view-started', '1'));
    await p.goto(SEITE + '/haushalt/ansicht/?demo=1' + extra); await p.waitForTimeout(1500);
    await p.evaluate(() => { const s = document.getElementById('start'); if (s) s.hidden = true; });
    const t = await p.locator('.essen-box').innerText().catch(() => '');
    if (extra) pruefe(!t, 'Ohne Essensdaten: kein Block');
    else pruefe(/Spaghetti Bolognese/.test(t) && /Morgen: Essen gehen/.test(t), n + ': Essen heute und morgen sichtbar');
    const sw = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    pruefe(sw[0] <= sw[1], n + ': kein Querscroll ' + sw);
    pruefe(await p.locator('.essen-box input, .essen-box button, .essen-box .check').count() === 0, n + ': nur Info, kein Haken');
    await p.screenshot({ path: DIR + '8-ansicht-' + n + '.png', fullPage: n.startsWith('fold') });
    if (p.fehler.length) console.log('Seitenfehler: ' + p.fehler.join(' | '));
    await p.close();
  }
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
