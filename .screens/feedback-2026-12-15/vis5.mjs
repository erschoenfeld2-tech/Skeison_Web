// Punkt 5: Haushalt auf sehr schmalen Handys (320/344/466 px): Querscroll und ueberstehende Teile je Ansicht
import { chromium, SEITE, DIR, pruefe, fehlerZahl, sitzung, ctx } from './h.mjs';
const NUR = process.argv[2];   // "bilder" = Screenshots, sonst nur messen
const b = await chromium.launch({ channel: 'msedge', headless: true });
const s = await sitzung('eric@skeison.test');
function messen() {
  const W = document.documentElement.clientWidth, out = [];
  const sw = document.documentElement.scrollWidth;
  for (const e of document.querySelectorAll('body *')) {
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.position === 'fixed' && r.right <= W + 1) {}
    // Nur sichtbare Elemente, die rechts ueber den Bildschirm ragen oder links abgeschnitten sind
    let p = e.parentElement, clip = false;
    while (p && p !== document.body) { const pc = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(pc.overflowX)) { const pr = p.getBoundingClientRect(); if (pr.right <= W + 1) { clip = true; break; } } p = p.parentElement; }
    if (clip) continue;
    if (r.right > W + 1 || r.left < -1) out.push((e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
  }
  // Text, der innerhalb seines Kastens abgeschnitten ist (scrollWidth > clientWidth bei overflow hidden), ohne Ellipsis
  for (const e of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(e); if (cs.overflowX !== 'hidden' || cs.textOverflow === 'ellipsis' || !e.clientWidth) continue;
    if (e.scrollWidth > e.clientWidth + 2 && e.children.length < 8) out.push('abgeschnitten: ' + (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0]) + ' ' + e.clientWidth + '<' + e.scrollWidth);
  }
  return { sw, W, out: [...new Set(out)].slice(0, 25) };
}
const ANSICHTEN = [
  ['heute', p => p.evaluate(() => document.querySelector('#tabs [data-v="heute"]').click())],
  ['aufgaben', p => p.evaluate(v => document.querySelector('#tabs [data-v="' + v + '"]').click(), 'aufgaben')],
  ['essen', p => p.evaluate(v => document.querySelector('#tabs [data-v="' + v + '"]').click(), 'essen')],
  ['haushalt', p => p.evaluate(v => document.querySelector('#tabs [data-v="' + v + '"]').click(), 'haushalt')],
];
try {
  for (const w of [320, 344, 466]) {
    const p = await ctx(b, s, { viewport: { width: w, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: NUR === 'bilder' ? 2 : 1 });
    await p.goto(SEITE + '/haushalt/'); await p.waitForSelector('#tabs:not([hidden])', { timeout: 20000 });
    for (const [n, go] of ANSICHTEN) {
      await go(p); await p.waitForTimeout(1200);
      const m = await p.evaluate(messen);
      pruefe(m.sw <= m.W && !m.out.length, `${w}px ${n}: Breite ${m.sw}/${m.W}` + (m.out.length ? '\n        ' + m.out.join('\n        ') : ''));
      if (NUR === 'bilder') await p.screenshot({ path: DIR + `5-haushalt-${w}-${n}.png`, fullPage: true });
    }
    // Fenster: neue Aufgabe und erste Aufgabe bearbeiten
    await p.evaluate(() => document.querySelector('#tabs [data-v="aufgaben"]').click()); await p.waitForTimeout(800);
    const neu = p.locator('main button:has-text("Neue Aufgabe"), main button:has-text("Aufgabe")').first();
    if (await neu.count()) { await neu.click(); await p.waitForTimeout(800);
      const m = await p.evaluate(messen); pruefe(m.sw <= m.W && !m.out.length, `${w}px Fenster neue Aufgabe` + (m.out.length ? '\n        ' + m.out.join('\n        ') : ''));
      if (NUR === 'bilder') await p.screenshot({ path: DIR + `5-haushalt-${w}-aufgabe-neu.png` });
      await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
    console.log('Seitenfehler: ' + p.fehler.join(' | '));
    await p.close();
  }
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
