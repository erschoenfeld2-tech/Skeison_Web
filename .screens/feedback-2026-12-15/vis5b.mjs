// Punkt 5 (Teil 2): Wohnzimmer-Ansicht (Demo) und Anmelde-Seite des Haushalts bei 320/344/466 px
import { chromium, SEITE, DIR, pruefe, fehlerZahl, ctx } from './h.mjs';
const b = await chromium.launch({ channel: 'msedge', headless: true });
try {
  for (const w of [320, 344, 466]) {
    for (const [n, url] of [['ansicht-demo', '/haushalt/ansicht/?demo=1'], ['anmelden', '/haushalt/']]) {
      const p = await ctx(b, null, { viewport: { width: w, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await p.goto(SEITE + url); await p.waitForTimeout(2500);
      const m = await p.evaluate(() => { const W = innerWidth; return { sw: document.documentElement.scrollWidth, W,
        out: [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > W + 1 || r.left < -1) && getComputedStyle(e).position !== 'fixed'; })
          .slice(0, 8).map(e => e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0] + ' ' + Math.round(e.getBoundingClientRect().right)) }; });
      pruefe(m.sw <= m.W, `${w}px ${n}: Breite ${m.sw}/${m.W} ${m.out.join(', ')}`);
      await p.screenshot({ path: DIR + `5-haushalt-${w}-${n}.png` });
      await p.close();
    }
  }
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
