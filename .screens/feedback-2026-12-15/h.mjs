// Gemeinsame Helfer fuer die Sichtpruefung Feedback 15.12. (NUR lokal: Seite auf testlab/serve.mjs, lokale Supabase)
import { createRequire } from 'node:module';
const req = createRequire('C:/Users/tiny-lab/skeison-dev/repo/hosting/test/package.json');
export const { chromium } = req('playwright-core');
export const SEITE = process.env.SEITE || 'http://127.0.0.1:5655', LOKAL = 'http://127.0.0.1:54321';
export const KEY = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
export const DIR = new URL('.', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
let fehler = 0; export const pruefe = (c, m) => { console.log((c ? 'ok     ' : 'FEHLER ') + m); if (!c) fehler++; };
export const fehlerZahl = () => fehler;
export async function sitzung(mail, pw = 'lokal-test-1') {
  const r = await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: mail, password: pw }) });
  const d = await r.json(); if (!d.access_token) throw new Error('Anmeldung ' + mail + ': ' + JSON.stringify(d));
  return { access: d.access_token, refresh: d.refresh_token, exp: Date.now() + d.expires_in * 1000, user: { id: d.user.id, email: d.user.email } };
}
export async function ctx(browser, s, opts = {}, init) {
  const c = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: 1, viewport: { width: 1366, height: 900 }, ...opts });
  await c.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL)), r => r.abort());
  if (s) await c.addInitScript(x => { if (!localStorage.getItem('wl-session')) localStorage.setItem('wl-session', x); }, JSON.stringify(s));
  if (init) await c.addInitScript(init);
  const p = await c.newPage(); p.fehler = []; p.on('pageerror', e => p.fehler.push(e.message));
  return p;
}
