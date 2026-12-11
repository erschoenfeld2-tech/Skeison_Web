// Feedback-Status "Bearbeitet" gegen die LOKALE Supabase pruefen (NUR lokal):
//   node testlab/serve.mjs <site-ordner> 5652   (laeuft schon)  dann
//   PW_DIR=<ordner mit playwright-core> node feedback-bearbeitet-lokal.mjs <publishable-key> [bilder-ordner]   (SEITE=http://127.0.0.1:5652 Standard)
// Voraussetzung: supabase/1_feedback_bearbeitet.sql und 1b_feedback_admin_recht.sql lokal eingespielt, Microsoft Edge.
// Legt Wegwerf-Konten t-<lauf>-nutzer/admin@skeison.test an (admin in wl_admins) und loescht sie am Ende samt Feedback.
// Ablauf: Nutzer oeffnet das Feedback-Fenster (Early-Access-Pill) -> "Deine Feedbacks" mit Status-Chips, Antwort, Loesch-Hinweis;
// alte erledigte Eintraege unsichtbar; Handy 390 px; Leerzustand; Admin hakt in der Verwaltung ab (Bearbeitet mit Antwort,
// Geplant, Ablehnen) -> erledigt_am gesetzt/geleert; Nutzer darf wl_feedback_update nicht; Nutzer sieht neuen Status.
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
const KEY = process.argv[2], BILDER = process.argv[3];
if (!KEY) { console.error('Aufruf: node feedback-bearbeitet-lokal.mjs <publishable-key> [bilder-ordner]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const LOKAL = 'http://127.0.0.1:54321', PW = 'lokal-test-1', SEITE = process.env.SEITE || 'http://127.0.0.1:5652';

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q], { encoding: 'utf8' }).trim();
const LAUF = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const MAIL = wer => 't-' + LAUF + '-' + wer + '@skeison.test';
function wegraeumen(wo) {
  const u = `(select id from auth.users where ${wo})`;
  sql(`delete from wl_feedback where user_id in ${u}; delete from wl_admins where user_id in ${u}; delete from auth.users where ${wo};`);
}
wegraeumen(`email like 't-%@skeison.test' and created_at < now() - interval '2 hours'`);
const U = {};
for (const [wer, name] of [['nutzer', 'Nina'], ['admin', 'Eric']]) {
  U[wer] = sql(`with u as (insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', '${MAIL(wer)}',
      extensions.crypt('${PW}', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('name', '${name}'), now(), now(), '', '', '', '') returning id)
    select id from u`).split('\n')[0];
  sql(`insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), '${U[wer]}', '${U[wer]}', jsonb_build_object('sub', '${U[wer]}', 'email', '${MAIL(wer)}', 'email_verified', true), 'email', now(), now(), now());`);
}
sql(`insert into wl_admins (user_id) values ('${U.admin}')`);
const fb = (kind, msg, status, reply, erledigt, alter) => sql(`with f as (insert into wl_feedback (user_id, user_name, kind, message, page, device, status, reply, erledigt_am, created_at)
  values ('${U.nutzer}', 'Nina', '${kind}', '${msg}', 'hub /hub/', 'Test', '${status}', '${reply}', ${erledigt}, now() - interval '${alter}') returning id) select id from f`).split('\n')[0];
const F = {
  neu: fb('fehler', 'Knopf auf dem Handy zu klein', 'neu', '', 'null', '1 hour'),
  geplant: fb('idee', 'Dunkles Design fuer den Kalender', 'geplant', '', 'null', '1 day'),
  erledigt: fb('idee', 'Sammlung nach Pokedex sortieren', 'erledigt', 'Danke! Ist umgesetzt.', `now() - interval '2 days'`, '3 days'),
  abgelehnt: fb('sonstiges', 'Spam spam spam', 'abgelehnt', '', `now() - interval '1 day'`, '4 days'),
  alt: fb('lob', 'Altes erledigtes Lob', 'erledigt', '', `now() - interval '10 days'`, '20 days'),
};
const zeile = id => sql(`select status || '|' || coalesce(erledigt_am::text, '-') || '|' || reply from wl_feedback where id = '${id}'`);

async function sitzung(wer) {
  const r = await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: MAIL(wer), password: PW }) });
  const d = await r.json();
  return { access: d.access_token, refresh: d.refresh_token, exp: Date.now() + d.expires_in * 1000, user: { id: d.user.id, email: d.user.email } };
}
const S = { nutzer: await sitzung('nutzer'), admin: await sitzung('admin') };

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const PC = { viewport: { width: 1366, height: 900 } };
const HANDY = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const pfehler = [];
async function seite(wer, opts) {
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: 2, ...opts });
  await ctx.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL)), r => r.abort());
  await ctx.addInitScript(s => { if (!localStorage.getItem('wl-session')) localStorage.setItem('wl-session', s); }, JSON.stringify(S[wer]));
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  return p;
}
const bild = async (p, n, sel) => { if (BILDER) await (sel ? p.locator(sel) : p).screenshot({ path: path.join(BILDER, n + '.png') }); };
async function fensterAuf(p) {
  await p.goto(SEITE + '/');
  await p.click('.skk-ea-pill');
  await p.click('dialog.skk-dlg [data-fb]');
  await p.waitForFunction(() => { const b = document.querySelector('.skk-fbm-box'); return b && !/Lädt/.test(b.textContent); }, null, { timeout: 15000 })
    .catch(async e => { console.log('Box: ' + await p.locator('dialog.skk-dlg').innerText().catch(() => '?') + ' | ' + pfehler.join(' | ')); throw e; });
}

try {
  // ------------------------------------------------ Nutzer, PC
  let p = await seite('nutzer', PC);
  await fensterAuf(p);
  const items = p.locator('.skk-fbm-item');
  pruefe(await items.count() === 4, 'Deine Feedbacks: 4 Eintraege (altes erledigtes ausgeblendet), war ' + await items.count());
  const chips = await p.locator('.skk-fbm-chip').allInnerTexts();
  pruefe(JSON.stringify(chips.map(c => c.toLowerCase())) === JSON.stringify(['neu', 'geplant', 'bearbeitet', 'abgelehnt']), 'Chips neueste zuerst: ' + chips.join(', '));
  const gelb = await p.locator('.skk-fbm-chip.is-erledigt').evaluate(e => getComputedStyle(e).backgroundColor);
  pruefe(gelb === 'rgb(255, 203, 5)', 'Bearbeitet-Chip gelb (#ffcb05): ' + gelb);
  pruefe(await p.locator('.skk-fbm-reply').innerText().then(t => t.includes('Ist umgesetzt')), 'Antwort unter dem Eintrag');
  const hinweise = await p.locator('.skk-fbm-del').allInnerTexts();
  const tag = d => new Date(Date.now() + d * 864e5).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  pruefe(hinweise.length === 2 && hinweise[0] === 'wird am ' + tag(5) + ' gelöscht' && hinweise[1] === 'wird am ' + tag(6) + ' gelöscht', 'Loesch-Hinweise: ' + hinweise.join(' / '));
  pruefe(!(await p.locator('.skk-fbm').innerText()).includes('Altes erledigtes Lob'), 'Eintrag aelter als 7 Tage nach Erledigung nicht sichtbar');
  const font = await p.locator('.skk-fbm-text').first().evaluate(e => getComputedStyle(e).fontFamily);
  pruefe(/system-ui/.test(font), 'Schrift der Hauptseite: ' + font);
  await bild(p, '1-nutzer-pc-popup', 'dialog.skk-dlg');
  // Nutzer darf nicht abhaken
  const r = await p.evaluate(async ([L, K, id]) => {
    const s = JSON.parse(localStorage.getItem('wl-session'));
    const x = await fetch(L + '/rest/v1/rpc/wl_feedback_update', { method: 'POST', headers: { apikey: K, Authorization: 'Bearer ' + s.access, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_id: id, p_status: 'erledigt' }) });
    return x.status + ' ' + (await x.text());
  }, [LOKAL, KEY, F.neu]);
  pruefe(/not_admin/.test(r) && zeile(F.neu).startsWith('neu|-'), 'Nutzer kann wl_feedback_update nicht aufrufen (' + r.slice(0, 3) + ')');
  await p.context().close();

  // ------------------------------------------------ Nutzer, Handy
  p = await seite('nutzer', HANDY);
  await fensterAuf(p);
  const box = await p.locator('dialog.skk-dlg').boundingBox();
  pruefe(box.width <= 390 && box.height < 844, 'Handy: Blatt von unten, nicht Vollbild (' + Math.round(box.width) + 'x' + Math.round(box.height) + ')');
  const quer = await p.locator('dialog.skk-dlg').evaluate(e => e.scrollWidth > e.clientWidth + 1);
  pruefe(!quer, 'Handy: kein waagerechtes Scrollen');
  await bild(p, '2-nutzer-handy-oben', null);
  await p.locator('.skk-fbm').scrollIntoViewIfNeeded();
  await bild(p, '3-nutzer-handy-liste', null);
  await p.context().close();

  // ------------------------------------------------ Leerzustand (Admin hat kein eigenes Feedback)
  p = await seite('admin', PC);
  await fensterAuf(p);
  pruefe(await p.locator('.skk-fbm-empty').innerText().then(t => /Noch nichts gesendet/.test(t)), 'Leerzustand freundlich');
  await bild(p, '4-leerzustand', 'dialog.skk-dlg');

  // ------------------------------------------------ Admin hakt ab (gemeinsames Admin-Panel, shared/konto-profil.js; ?seite=admin oeffnet es)
  await p.goto(SEITE + '/wunschliste/?seite=admin');
  await p.waitForSelector('dialog.skk-dlg [data-tab=feedback]');
  await p.click('dialog.skk-dlg [data-tab=feedback]');
  await p.waitForSelector('dialog.skk-dlg [data-fid]');
  const it = id => p.locator(`dialog.skk-dlg [data-fid="${id}"]`);
  const steht = (id, st) => p.waitForFunction(([i, s]) => document.querySelector(`dialog.skk-dlg [data-fid="${i}"] [data-fbset="${s}"][disabled]`), [id, st]);
  pruefe(await it(F.neu).locator('[data-fbset]').count() === 3, 'Admin: drei Knoepfe Bearbeitet/Geplant/Ablehnen');
  await bild(p, '5-admin-vorher', 'dialog.skk-dlg');
  await it(F.neu).locator('[name=reply]').fill('Danke! Der Knopf ist jetzt groesser.');
  await it(F.neu).locator('[data-fbset=erledigt]').click();
  await steht(F.neu, 'erledigt');
  let z = zeile(F.neu).split('|');
  pruefe(z[0] === 'erledigt' && z[1] !== '-' && z[2] === 'Danke! Der Knopf ist jetzt groesser.', 'Bearbeitet: Status erledigt, erledigt_am gesetzt, Antwort gespeichert');
  pruefe(await it(F.neu).locator('.skk-fb-delhint').innerText() === 'wird am ' + tag(7) + ' gelöscht', 'Admin: Loesch-Hinweis nach Bearbeitet');
  await it(F.abgelehnt).locator('[data-fbset=geplant]').click();
  await steht(F.abgelehnt, 'geplant');
  z = zeile(F.abgelehnt).split('|');
  pruefe(z[0] === 'geplant' && z[1] === '-', 'Geplant: erledigt_am wieder leer');
  await it(F.abgelehnt).locator('[data-fbset=abgelehnt]').click();
  await steht(F.abgelehnt, 'abgelehnt');
  pruefe(zeile(F.abgelehnt).split('|')[1] !== '-', 'Ablehnen: erledigt_am gesetzt');
  pruefe(await it(F.alt).count() === 1, 'Admin sieht auch alte erledigte Eintraege (bis der Job sie loescht)');
  await bild(p, '6-admin-nachher', 'dialog.skk-dlg');
  await p.setViewportSize({ width: 390, height: 844 });
  await it(F.neu).scrollIntoViewIfNeeded();
  await bild(p, '7-admin-handy', null);
  await p.context().close();

  // ------------------------------------------------ Nutzer sieht neuen Status (Fenster und Wunschliste-Seite)
  p = await seite('nutzer', PC);
  await fensterAuf(p);
  const neu = await p.locator('.skk-fbm-item').first();
  pruefe(await neu.locator('.skk-fbm-chip').innerText().then(t => /bearbeitet/i.test(t)), 'Nutzer: erster Eintrag jetzt Bearbeitet');
  pruefe(await neu.locator('.skk-fbm-reply').innerText().then(t => t.includes('groesser')), 'Nutzer: Antwort sichtbar');
  pruefe(await neu.locator('.skk-fbm-del').innerText() === 'wird am ' + tag(7) + ' gelöscht', 'Nutzer: Loesch-Hinweis 7 Tage');
  await bild(p, '8-nutzer-nachher', 'dialog.skk-dlg');
  await p.goto(SEITE + '/wunschliste/?seite=feedback');
  await p.waitForSelector('.fb-mine');
  const st = await p.locator('.fb-mine .fb-status').allInnerTexts();
  pruefe(st.length === 4 && /Bearbeitet/.test(st[0]), 'Wunschliste-Seite: 4 Eintraege, erster Bearbeitet (' + st.join(', ') + ')');
  pruefe(await p.locator('.fb-mine .fb-del-hint').count() === 3, 'Wunschliste-Seite: Loesch-Hinweise bei erledigt/abgelehnt');
  await bild(p, '9-wunschliste-seite', '.fb-mine');
  await p.context().close();
  pruefe(pfehler.length === 0, 'keine Seitenfehler' + (pfehler.length ? ': ' + pfehler.join(' | ') : ''));
} catch (e) {
  fehler++; console.log('FEHLER Abbruch: ' + e.message);
} finally {
  await browser.close();
  if (!process.env.BEHALTEN) wegraeumen(`email like 't-${LAUF}-%@skeison.test'`);
}
console.log(fehler ? fehler + ' Fehler' : 'alles ok');
process.exit(fehler ? 1 : 0);
