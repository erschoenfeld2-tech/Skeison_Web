// Wohnzimmer-Ansicht: Punkte-Liste (Avatar-Ring, Balken, Zahl) bei 320/344/466 px, Tablet hoch/quer; Hintergrund grau
import { chromium, SEITE, DIR, pruefe, fehlerZahl, ctx } from './h.mjs';
const b = await chromium.launch({ channel: 'msedge', headless: true });
try {
  for (const [w, h] of [[320, 760], [344, 800], [466, 800], [800, 1280], [1280, 800], [1920, 1080]]) {
    const p = await ctx(b, null, { viewport: { width: w, height: h }, deviceScaleFactor: 2 }, () => localStorage.setItem('hh-view-started', '1'));
    await p.goto(SEITE + '/haushalt/ansicht/?demo=1'); await p.waitForTimeout(1500);
    const r = await p.evaluate(() => {
      const box = document.querySelector('.punkte'), br = box.getBoundingClientRect(), out = [];
      box.querySelectorAll('.person').forEach(pe => {
        const av = pe.querySelector('.av').getBoundingClientRect(), bar = pe.querySelector('.bar').getBoundingClientRect(), z = pe.querySelector('.p'), zr = z.getBoundingClientRect();
        const spalte = pe.closest('.spalte').getBoundingClientRect();
        if (av.left - 2 < br.left - 0.5) out.push('Ring links abgeschnitten');
        if (bar.right > Math.min(br.right, innerWidth) + 0.5) out.push('Balken rechts abgeschnitten');
        if (zr.right > innerWidth || !zr.width) out.push('Zahl nicht sichtbar');
        if (innerWidth - bar.right < 8) out.push('kein Abstand rechts (' + Math.round(innerWidth - bar.right) + ')');
      });
      return { out: [...new Set(out)], bg: getComputedStyle(document.body).backgroundColor, sw: document.documentElement.scrollWidth };
    });
    pruefe(!r.out.length && r.sw <= w, `${w}x${h}: Punkte-Liste ok ${r.out.join(', ')} (Breite ${r.sw})`);
    pruefe(r.bg === 'rgb(15, 15, 14)', `${w}x${h}: Hintergrund grau (${r.bg})`);
    await p.locator('.punkte').screenshot({ path: DIR + `8-punkte-${w}x${h}.png` });
    if (w === 344 || w === 1280) await p.screenshot({ path: DIR + `8-ansicht-grau-${w}.png`, fullPage: w < 500 });
    await p.close();
  }
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
