// Punkt 1 + 4: Profil-Fenster bei angehaltenen Animationen, Vergleich der Fenster Hauptseite/Gaming/Feedback
import { chromium, SEITE, DIR, pruefe, fehlerZahl, sitzung, ctx } from './h.mjs';
const b = await chromium.launch({ channel: 'msedge', headless: true });
const s = await sitzung('eric@skeison.test');
const shot = (p, n, sel) => (sel ? p.locator(sel).first() : p).screenshot({ path: DIR + n + '.png' });
try {
  // 1: Animationen angehalten (fx-still) -> Profil oeffnen
  let p = await ctx(b, s, {}, () => localStorage.setItem('fx-still', '1'));
  await p.goto(SEITE + '/'); await p.waitForSelector('.skk-me-btn', { timeout: 15000 });
  pruefe(await p.evaluate(() => document.documentElement.classList.contains('fx-still')), 'Hauptseite: Animationen angehalten (fx-still)');
  await p.click('.skk-me-btn'); await p.waitForTimeout(700);
  const op = await p.locator('dialog.skk-dlg[open]').evaluate(e => getComputedStyle(e).opacity);
  pruefe(+op === 1, 'Profil-Fenster sichtbar trotz angehaltener Animationen (Deckkraft ' + op + ')');
  await shot(p, '1-profil-animationen-aus');
  await p.keyboard.press('Escape');
  // 4: Feedback-Fenster
  await p.click('.skk-ea-pill'); await p.click('dialog.skk-dlg [data-fb]'); await p.waitForTimeout(800);
  await shot(p, '4-feedback-hauptseite');
  await p.keyboard.press('Escape'); await p.close();
  // Gaming: Menue oben rechts, gemeinsames Profil-Fenster, Editor
  p = await ctx(b, s);
  await p.goto(SEITE + '/gaming/'); await p.waitForSelector('#meBtn:visible', { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
  await p.click('#meBtn').catch(e => console.log('meBtn', e.message)); await p.waitForTimeout(500);
  await shot(p, '4-gaming-menue');
  await p.click('#meMenu [data-skk-open="konto"]').catch(e => console.log('konto', e.message)); await p.waitForTimeout(800);
  await shot(p, '4-gaming-profil');
  await p.keyboard.press('Escape');
  await p.click('#meBtn'); await p.click('#meMenu [data-me="edit"]').catch(e => console.log('edit', e.message)); await p.waitForTimeout(1500);
  await shot(p, '4-gaming-editor');
  await p.close();
  p = await ctx(b, s); await p.goto(SEITE + '/'); await p.waitForSelector('.skk-me-btn'); await p.click('.skk-me-btn'); await p.waitForTimeout(700);
  await shot(p, '4-hauptseite-profil');
  console.log('Seitenfehler: ' + p.fehler.join(' | '));
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
