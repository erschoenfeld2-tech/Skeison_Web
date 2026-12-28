// Suche ueber den Gerichten (Reiter "Essen" im Haushalt) gegen die LOKALE Supabase pruefen (NUR lokal).
//   PW_DIR=<ordner mit playwright-core> node haushalt-essen-suche-lokal.mjs [bilder-ordner]
// Voraussetzungen: lokale Supabase mit haushalt_essen.sql, Testkonten aus testdaten.sql, Microsoft Edge,
// Testserver (testlab/serve.mjs <site> <port>) auf BASIS. Legt fuer Eric den Haushalt "Suchtest" an und loescht ihn am Ende.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
let chromium;
for (const p of [path.join(HIER, '../../test/package.json'), process.env.PW_DIR && path.join(process.env.PW_DIR, 'package.json')].filter(Boolean)) {
  try { ({ chromium } = createRequire(p)('playwright-core')); break; } catch (e) { /* naechster Ort */ }
}
if (!chromium) throw new Error('playwright-core fehlt: PW_DIR setzen');
const BILDER = process.argv[2], BASIS = process.env.BASIS || 'http://127.0.0.1:5693/haushalt/';
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8' }).trim();
const als = "select set_config('request.jwt.claims', json_build_object('sub', (select id from public.wl_profiles where name = 'Eric' limit 1), 'role', 'authenticated')::text, false);";

const hid = sql(`${als} select public.hh_household_save(null, 'Suchtest', '🔎');`).split('\n').pop();
const gericht = (name, emoji, zutaten, note = '') => sql(`${als} select public.hh_meal_save('${hid}', null, '${JSON.stringify({ name, emoji, note, ingredients: zutaten.map(n => ({ n, q: '' })) })}'::jsonb);`);
gericht('Käsespätzle', '🧀', ['Spätzle', 'Bergkäse', 'Zwiebel']);
gericht('Omas Linsensuppe', '🍲', ['Linsen', 'Möhren', 'Würstchen'], 'mit Essig abschmecken');
gericht('Pizza', '🍕', ['Pizzateig', 'Mozzarella']);
gericht('Süßkartoffel-Pfanne', '🍠', ['Süßkartoffel', 'Feta']);

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const pfehler = [];
async function seite(breite, hoehe, modus) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: modus, viewport: { width: breite, height: hoehe }, deviceScaleFactor: 2, hasTouch: breite < 700 });
  await ctx.addInitScript(m => { try { localStorage.setItem('wl-mode', m); } catch (e) {} }, modus);
  const p = await ctx.newPage();
  // Das Skons-Tagesfenster geht kurz nach dem Laden auf und nimmt dabei den Fokus: mitten im Tippen fehlen dann
  // Buchstaben (Ursache der wackelnden Laeufe). Hier unterdruecken, geprueft wird die Suche.
  await ctx.addInitScript(() => { const s = HTMLDialogElement.prototype.showModal; HTMLDialogElement.prototype.showModal = function () { if (!this.classList.contains('sks-ask')) s.call(this); }; const a = HTMLDialogElement.prototype.setAttribute; HTMLDialogElement.prototype.setAttribute = function (n, v) { if (!(n === 'open' && this.classList.contains('sks-ask'))) a.call(this, n, v); }; });
  p.on('pageerror', e => pfehler.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) pfehler.push(m.text()); });
  await p.goto(BASIS + '?h=' + hid);
  await p.waitForSelector('#login');
  await p.fill('#em', 'eric@skeison.test'); await p.fill('#pw', 'lokal-test-1');
  await p.click('#login button[type=submit]');
  await p.waitForSelector('#tabs:not([hidden])');
  if (!(await p.locator('#hhName').textContent()).includes('Suchtest')) throw new Error('falscher Haushalt');
  await p.click('#tabs [data-v="essen"]');
  await p.waitForSelector('#essSuche');
  return p;
}
const karten = p => p.locator('[data-treffer] .ess-card:not(.add) b').allTextContents();
const ideen = p => p.locator('[data-treffer] .ess-idealist button span:last-child').allTextContents();
const tippe = async (p, t) => { await p.fill('#essSuche', ''); await p.locator('#essSuche').pressSequentially(t, { delay: 15 }); };
const fokus = p => p.evaluate(() => document.activeElement && document.activeElement.id === 'essSuche');
const bild = async (p, n) => {
  if (!BILDER) return;
  await p.evaluate(() => { const s = document.querySelector('#essSuche').closest('section'); window.scrollTo(0, s.getBoundingClientRect().top + scrollY - 90); });
  await p.screenshot({ path: path.join(BILDER, n + '.png') });
};

try {
  const p = await seite(1280, 900, 'dark');
  pruefe((await karten(p)).length === 4, 'Ohne Suche alle vier Gerichte');
  await bild(p, 'desktop-dunkel-ohne-suche');

  await tippe(p, 'käse');
  pruefe(await fokus(p) && await p.inputValue('#essSuche') === 'käse', 'Fokus bleibt beim Tippen');
  const a = await karten(p);
  pruefe(a.includes('Käsespätzle'), 'Name: käse');
  for (const w of ['KAESE', 'kase']) { await tippe(p, w); pruefe((await karten(p)).join() === a.join(), 'Schreibweise ' + w + ' findet dasselbe'); }
  await tippe(p, 'suesskartoffel'); pruefe((await karten(p)).join() === 'Süßkartoffel-Pfanne', 'ue und ss');
  await tippe(p, 'moehren'); { const z = await karten(p); pruefe(z.join() === 'Omas Linsensuppe', 'Zutat (' + z.join(', ') + ')'); }
  await tippe(p, 'essig'); pruefe((await karten(p)).join() === 'Omas Linsensuppe', 'Notiz');
  await tippe(p, 'linsen oma'); pruefe((await karten(p)).join() === 'Omas Linsensuppe', 'Mehrere Woerter');
  await tippe(p, 'asien'); const asien = await ideen(p);
  pruefe(asien.length > 0, 'Kueche: asien (' + asien.length + ' Ideen)');
  await tippe(p, 'pizza'); pruefe((await karten(p)).join() === 'Pizza' && !(await ideen(p)).includes('Pizza'), 'Vorhandenes Gericht steht nicht doppelt bei den Ideen');
  await tippe(p, 'lasagne'); await bild(p, 'desktop-dunkel-idee');
  await tippe(p, 'ka'); await bild(p, 'desktop-dunkel-treffer');

  // Jeder Vorschlag ist ueber seinen Namen auffindbar
  await p.click('.ess-such button'); await p.waitForSelector('[data-e="group"]');
  const alle = [];
  for (let i = 0, n = await p.locator('[data-e="group"]').count(); i < n; i++) { await p.click(`[data-e="group"] >> nth=${i}`); alle.push(...await ideen(p)); }
  const fehlt = [];
  for (const name of alle) { await p.fill('#essSuche', name); if (!(await ideen(p)).includes(name)) fehlt.push(name); }
  pruefe(alle.length >= 55 && !fehlt.length, 'Alle ' + alle.length + ' offenen Vorschlaege per Name gefunden ' + fehlt.join(', '));

  await tippe(p, 'xyzzy<b>');
  pruefe((await p.textContent('.ess-nix')).includes('Nichts gefunden für „xyzzy<b>“') && await p.textContent('[data-zahl]') === '0 von 4', 'Meldung bei null Treffern, Eingabe bleibt Text');
  await bild(p, 'desktop-dunkel-nichts');
  await p.click('.ess-nix [data-e="suchweg"]');
  pruefe(await p.inputValue('#essSuche') === '' && (await karten(p)).length === 4 && await fokus(p), 'Loeschen ueber die Meldung');
  await tippe(p, 'pizza'); await p.click('.ess-such button');
  pruefe(await p.inputValue('#essSuche') === '' && await p.locator('.ess-such button').isHidden() && await fokus(p), 'Loeschen-Knopf');
  await tippe(p, 'pizza'); await p.press('#essSuche', 'Escape');
  pruefe(await p.inputValue('#essSuche') === '', 'Escape loescht');

  // Neuzeichnen von aussen (Server-Abgleich): Eingabe, Fokus und Schreibmarke bleiben
  await tippe(p, 'linsen'); await p.press('#essSuche', 'ArrowLeft');
  await p.evaluate(() => window.HHEssen.render(document.getElementById('inhalt')));
  await p.waitForTimeout(600);
  pruefe(await fokus(p) && await p.inputValue('#essSuche') === 'linsen' && await p.evaluate(() => document.activeElement.selectionStart) === 5, 'Neuzeichnen behaelt Eingabe und Schreibmarke');
  // Treffer oeffnen, Reiter wechseln
  await p.click('[data-treffer] .ess-card:not(.add)'); await p.waitForSelector('#dlg[open] #mN');
  pruefe(await p.inputValue('#mN') === 'Omas Linsensuppe', 'Treffer oeffnet das Gericht');
  await p.click('#dlg [data-close] >> nth=0');
  await p.click('#tabs [data-v="heute"]'); await p.click('#tabs [data-v="essen"]');
  pruefe(await p.inputValue('#essSuche') === 'linsen', 'Suche bleibt beim Reiterwechsel');

  for (const [n, w, h, m] of [['desktop-hell', 1280, 900, 'light'], ['schmal-dunkel', 344, 820, 'dark'], ['schmal-hell', 344, 820, 'light']]) {
    const q = await seite(w, h, m);
    await tippe(q, 'ka'); await bild(q, n + '-treffer');
    await tippe(q, 'donaudampfschifffahrtsgericht'); await bild(q, n + '-nichts');
    pruefe(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), n + ': kein Querscrollen');
    pruefe(await q.evaluate(() => document.documentElement.dataset.mode) === m, n + ': Modus ' + m);
    await q.context().close();
  }
  pruefe(!pfehler.length, 'Keine Fehler in der Konsole ' + pfehler.join(' | '));
} finally {
  await browser.close();
  sql(`delete from public.hh_households where id = '${hid}';`);
}
console.log(fehler ? fehler + ' FEHLER' : 'alles ok');
process.exit(fehler ? 1 : 0);
