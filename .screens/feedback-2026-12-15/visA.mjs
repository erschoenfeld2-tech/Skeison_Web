// A: Sprache je Karte aendern (Bearbeiten-Fenster der Sammlung). Lokal, TCGdex echt (Netz), sonst alles abgefangen.
import { chromium, SEITE, LOKAL, DIR, pruefe, fehlerZahl, sitzung } from './h.mjs';
const QUELLEN = /^https:\/\/(api\.tcgdex\.net|assets\.tcgdex\.net|api\.scryfall\.com|cards\.scryfall\.io|db\.ygoprodeck\.com)\//;
export async function seite(b, s, opts = {}) {
  const c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1, ...opts });
  await c.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL) || QUELLEN.test(u.href)), r => r.abort());
  await c.addInitScript(x => { if (!localStorage.getItem('wl-session')) localStorage.setItem('wl-session', x); localStorage.setItem('sg-tut-done', '1'); }, JSON.stringify(s));
  const p = await c.newPage(); p.fehler = []; p.on('pageerror', e => p.fehler.push(e.message));
  return p;
}
export async function zurSammlung(p, cat) {
  await p.goto(SEITE + '/games/'); await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelector('#tabs [data-v="sammlung"]').click()); await p.waitForTimeout(1500);
  if (cat) { await p.evaluate(k => document.querySelector('[data-sc-cat="' + k + '"]').click(), cat); await p.waitForTimeout(800); }
}
const sql = q => fetch('http://x').catch(() => null); // Platzhalter
if (import.meta.url.endsWith('visA.mjs') && process.argv[1].endsWith('visA.mjs')) {
  const b = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const s = await sitzung('eric@skeison.test');
    const p = await seite(b, s);
    await zurSammlung(p, 'pokemon');
    await p.locator('.sc-card', { hasText: 'Pikachu' }).first().click(); await p.waitForTimeout(800);
    pruefe(await p.locator('#scLang').count() === 1, 'Auswahlfeld Sprache im Bearbeiten-Fenster');
    pruefe(await p.locator('#scLang').inputValue() === 'de', 'steht auf Deutsch');
    pruefe(await p.locator('.sc-facts', { hasText: 'Sprache' }).count() === 1, 'Sprache steht in den Angaben');
    await p.selectOption('#scLang', 'fr');
    await p.screenshot({ path: DIR + 'A-sprache-dialog.png' });
    await p.click('[data-submit]'); await p.waitForTimeout(2500);
    const r = await fetch(LOKAL + '/rest/v1/sc_cards?select=lang,name,set_name,image_url&ref=eq.sv03.5-025', { headers: { apikey: 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH', Authorization: 'Bearer ' + s.access } }).then(r => r.json());
    pruefe(r[0].lang === 'fr', 'gespeichert: lang = fr (' + r[0].lang + ')');
    pruefe(r[0].image_url.includes('/fr/'), 'Bild in Französisch (' + r[0].image_url + ')');
    console.log('       Name jetzt: ' + r[0].name + ' · Set: ' + r[0].set_name);
    await p.locator('.sc-card', { hasText: r[0].name }).first().click(); await p.waitForTimeout(1200);
    pruefe(await p.locator('#scLang').inputValue() === 'fr', 'Fenster zeigt danach Französisch');
    await p.screenshot({ path: DIR + 'A-sprache-fr.png' });
    // zurueck auf Deutsch
    await p.selectOption('#scLang', 'de'); await p.click('[data-submit]'); await p.waitForTimeout(2500);
    const r2 = await fetch(LOKAL + '/rest/v1/sc_cards?select=lang,name&ref=eq.sv03.5-025', { headers: { apikey: 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH', Authorization: 'Bearer ' + s.access } }).then(r => r.json());
    pruefe(r2[0].lang === 'de' && r2[0].name === 'Pikachu', 'zurück auf Deutsch: ' + r2[0].name);
    // Handy schmal
    const m = await seite(b, s, { viewport: { width: 344, height: 800 } });
    await zurSammlung(m, 'pokemon');
    await m.locator('.sc-card', { hasText: 'Pikachu' }).first().click(); await m.waitForTimeout(800);
    await m.locator('#scLang').scrollIntoViewIfNeeded();
    pruefe(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '344 px ohne seitliches Scrollen');
    await m.screenshot({ path: DIR + 'A-sprache-344.png' });
    pruefe(!p.fehler.length && !m.fehler.length, 'keine Skriptfehler ' + p.fehler.concat(m.fehler).join(' | '));
  } finally { await b.close(); }
  process.exit(fehlerZahl() ? 1 : 0);
}
