// Punkt 3: Knopf "Zur Hauptseite" in der Wunschliste (Browser ja, Android-App nein); Punkt 6: Hinweis "Ein Konto" beim Anmelden
import { chromium, SEITE, DIR, pruefe, fehlerZahl, sitzung, ctx } from './h.mjs';
const b = await chromium.launch({ channel: 'msedge', headless: true });
const APP_UA = 'Mozilla/5.0 (Linux; Android 16; SM-F936B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 SkeisonWunschlisteApp/1.0';
try {
  const s = await sitzung('eric@skeison.test');
  for (const [n, opts] of [['pc', { viewport: { width: 1280, height: 800 } }], ['handy-344', { viewport: { width: 344, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
      ['app', { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, userAgent: APP_UA }]]) {
    const p = await ctx(b, s, opts);
    await p.goto(SEITE + '/wunschliste/'); await p.waitForTimeout(2500);
    const vis = await p.locator('.home-btn').isVisible();
    if (n === 'app') pruefe(!vis, 'Android-App: kein Knopf Zur Hauptseite');
    else {
      pruefe(vis, n + ': Knopf Zur Hauptseite sichtbar');
      pruefe(await p.locator('.home-btn').getAttribute('href') === '../', n + ': fuehrt zu skeison.de/');
      const sw = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      pruefe(sw[0] <= sw[1], n + ': kein Querscroll ' + sw);
    }
    await p.screenshot({ path: DIR + '3-wunschliste-' + n + '.png', clip: { x: 0, y: 0, width: opts.viewport.width, height: 120 } });
    await p.close();
  }
  // 6: abgemeldet, Anmelde-Fenster der Hauptseite und Anmelde-Karte der Wunschliste
  let p = await ctx(b, null);
  await p.goto(SEITE + '/'); await p.waitForSelector('.skk-in-btn'); await p.click('.skk-in-btn'); await p.waitForTimeout(600);
  pruefe(/Ein Konto für ganz skeison\.de/.test(await p.locator('dialog.skk-dlg').innerText()), 'Anmelde-Fenster: Hinweis Ein Konto fuer ganz skeison.de');
  await p.locator('dialog.skk-dlg').screenshot({ path: DIR + '6-anmelden-hauptseite.png' });
  await p.goto(SEITE + '/wunschliste/?login'); await p.waitForTimeout(1500);
  pruefe(await p.locator('#loginForm .one-acc').isVisible(), 'Wunschliste-Anmeldung: Hinweis sichtbar');
  await p.locator('.auth-card').screenshot({ path: DIR + '6-anmelden-wunschliste.png' });
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
