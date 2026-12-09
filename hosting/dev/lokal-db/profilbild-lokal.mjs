// Profilbild hochladen gegen die lokale Supabase (testlab/serve.mjs auf BASIS), Desktop und Handy.
// node profilbild-lokal.mjs [basis-url] [screenshot-ordner]
// Prueft: Dateidialog abbrechen ('cancel' + change ohne Datei) sperrt den Editor nicht, echter Upload, Fehlermeldungen, Entfernen.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright-core'); } catch { pw = require(path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '../../test/node_modules/playwright-core')); }
const BASIS = process.argv[2] || 'http://localhost:5631/';
const SHOTS = process.argv[3] || '';
const WER = 'ben@skeison.test', PW = 'lokal-test-1';
let ok = 0, bad = 0;
const check = (name, cond, info) => { if (cond) { ok++; console.log('ok   ' + name); } else { bad++; console.log('FEHL ' + name + (info ? '  ' + info : '')); } };
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

// kleines Testbild (PNG 300x200) im Browser erzeugen
async function testPng(page) {
  const b64 = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#ffcb05'; x.fillRect(0, 0, 300, 200); x.fillStyle = '#0f0f0e'; x.fillRect(100, 50, 100, 100); return c.toDataURL('image/png').split(',')[1]; });
  return Buffer.from(b64, 'base64');
}

async function lauf(browser, name, ctxOpts) {
  console.log('--- ' + name);
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  page.on('response', async r => { if (r.status() >= 400) console.log('HTTP ' + r.status() + ' ' + r.request().method() + ' ' + r.url().slice(0, 120) + ' ' + (await r.text().catch(() => '')).slice(0, 200)); });
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  // Die lokale DB prueft avatar_url gegen die Live-Adresse: beim Speichern die lokale Adresse durch die Live-Adresse ersetzen
  await page.route(u => u.pathname === '/rest/v1/wl_profiles', r => r.request().method() === 'PATCH' ? r.continue({ postData: (r.request().postData() || '').split('http://127.0.0.1:54321').join('https://pumdupjmmvimlxqvuymg.supabase.co') }) : r.continue());
  await page.goto(BASIS + 'wunschliste/');
  await page.evaluate(([e, w]) => Api.signIn(e, w), [WER, PW]);
  await page.goto(BASIS + 'gaming/');
  await page.waitForFunction(() => window.Editor && window.Api && Api.user, null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  // Editor im Bereich "Skeison Account" oeffnen (wie der Knopf "Profilbild")
  await page.evaluate(() => { const b = document.querySelector('#meMenu [data-me="pic"]'); b.click(); });
  await page.waitForSelector('#gdlg .pic-card input[type="file"]', { state: 'attached', timeout: 10000 });
  const zustand = () => page.evaluate(() => { const d = document.getElementById('gdlg'); return { open: d.open, kinder: d.childElementCount, karte: !!d.querySelector('.pic-card'), busy: !!d.querySelector('.file-btn.busy') }; });

  // 1) Abbrechen wie Chrome/Edge/WebView: 'cancel' am input (blubbert hoch), danach change ohne Datei
  await page.evaluate(() => { const i = document.querySelector('#gdlg .pic-card input[type="file"]'); i.dispatchEvent(new Event('cancel', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(300);
  let z = await zustand();
  check(name + ': Abbrechen laesst den Editor stehen', z.open && z.kinder > 0 && z.karte, JSON.stringify(z));
  check(name + ': Abbrechen setzt keine Lade-Sperre', !z.busy);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '-1-nach-abbrechen.png') });
  // nach dem Abbrechen weiter bedienbar: Bereich wechseln und zurueck
  await page.locator('.ged-nav [data-tab="profil"]').click();
  await page.locator('.ged-nav [data-tab="account"]').click();
  z = await zustand();
  check(name + ': nach Abbrechen weiter bedienbar', z.open && z.karte);
  // 1b) Skin-Upload (Minecraft) abbrechen: 'cancel' blubbert ungebremst bis zum Dialog
  await page.locator('.ged-nav [data-tab="minecraft"]').click();
  await page.waitForSelector('#gdlg .upload input[type="file"]', { state: 'attached', timeout: 10000 });
  await page.evaluate(() => { const i = document.querySelector('#gdlg .upload input[type="file"]'); i.dispatchEvent(new Event('cancel', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(300);
  const sk = await page.evaluate(() => { const d = document.getElementById('gdlg'); return { open: d.open, skins: !!d.querySelector('.mc-skin-list'), msg: (d.querySelector('[data-m="skins"]') || {}).hidden }; });
  check(name + ': Skin-Dialog abbrechen laesst den Editor stehen', sk.open && sk.skins && sk.msg !== false, JSON.stringify(sk));
  await page.locator('.ged-nav [data-tab="account"]').click();

  // 2) Abbrechen ueber den echten Dateidialog (Playwright filechooser ohne Datei)
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#gdlg .pic-card .file-btn').click()]);
  await fc.setFiles([]);
  await page.waitForTimeout(300);
  z = await zustand();
  check(name + ': Dateidialog ohne Auswahl sperrt nicht', z.open && z.karte && !z.busy, JSON.stringify(z));

  // 3) Falscher Typ: Meldung, keine Sperre
  await page.setInputFiles('#gdlg .pic-card input[type="file"]', { name: 'notiz.txt', mimeType: 'text/plain', buffer: Buffer.from('hallo') });
  await page.waitForTimeout(300);
  let msg = await page.locator('#gdlg .pic-card .msg').textContent();
  check(name + ': falscher Typ meldet sich', /Bild/.test(msg || ''), msg);

  // 4) Kaputtes Bild: Meldung
  await page.setInputFiles('#gdlg .pic-card input[type="file"]', { name: 'kaputt.png', mimeType: 'image/png', buffer: Buffer.from('kein png') });
  await page.waitForFunction(() => !document.querySelector('#gdlg .file-btn.busy'), null, { timeout: 10000 });
  msg = await page.locator('#gdlg .pic-card .msg').textContent();
  check(name + ': kaputtes Bild meldet sich', /nicht lesen/.test(msg || ''), msg);

  // 5) Echter Upload
  const png = await testPng(page);
  const resp = page.waitForResponse(r => /\/storage\/v1\/object\/avatars\//.test(r.url()) && r.request().method() === 'POST', { timeout: 15000 }).catch(() => null);
  await page.setInputFiles('#gdlg .pic-card input[type="file"]', { name: 'bild.png', mimeType: 'image/png', buffer: png });
  const r = await resp;
  await page.waitForFunction(() => !document.querySelector('#gdlg .file-btn.busy'), null, { timeout: 15000 });
  msg = await page.locator('#gdlg .pic-card .msg').textContent();
  check(name + ': Upload antwortet 200', r && r.status() === 200, r ? r.status() + ' ' + (await r.text().catch(() => '')) : 'keine Anfrage');
  check(name + ': Upload meldet gespeichert', /gespeichert/.test(msg || ''), msg);
  const url = await page.evaluate(() => (document.querySelector('#gdlg .pic-prev img') || {}).src || '');
  check(name + ': Vorschau zeigt das Bild', /\/avatars\//.test(url), url);
  const geladen = await page.waitForFunction(() => { const i = document.querySelector('#gdlg .pic-prev img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 15000 }).then(() => true, () => false);
  check(name + ': Bild oeffentlich abrufbar (in der Vorschau geladen)', geladen);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '-2-hochgeladen.png') });

  // 6) Entfernen
  await page.locator('#gdlg [data-rmpic]').click();
  await page.waitForFunction(() => /entfernt/.test((document.querySelector('#gdlg .pic-card .msg') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
  msg = await page.locator('#gdlg .pic-card .msg').textContent();
  check(name + ': Entfernen klappt', /entfernt/.test(msg || ''), msg);

  // 6b) Name/Emoji/Farbe speichern (gleicher PATCH auf wl_profiles)
  await page.evaluate(() => document.getElementById('fAcc').requestSubmit());
  await page.waitForFunction(() => { const m = document.querySelector('#fAcc .msg'); return m && !m.hidden; }, null, { timeout: 10000 }).catch(() => {});
  msg = await page.locator('#fAcc .msg').textContent();
  check(name + ': Account-Formular speichert', /Gespeichert/.test(msg || ''), msg);

  // 7) Escape schliesst den Editor weiterhin (eigentliches 'cancel' am Dialog)
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  z = await zustand();
  check(name + ': Escape schliesst den Editor', !z.open, JSON.stringify(z));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '-3-nach-escape.png') });
  const echt = errs.filter(e => !/favicon|Failed to load resource/.test(e));
  check(name + ': keine Skriptfehler', echt.length === 0, echt.join(' | '));
  await ctx.close();
}

const browser = await pw.chromium.launch({ channel: 'msedge' });
await lauf(browser, 'desktop', { viewport: { width: 1280, height: 860 } });
await lauf(browser, 'handy', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await browser.close();
console.log(`\n${ok} ok, ${bad} fehlgeschlagen`);
process.exit(bad ? 1 : 0);
