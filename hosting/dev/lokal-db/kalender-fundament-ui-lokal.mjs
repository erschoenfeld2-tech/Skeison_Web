// Kalender-Fundament: Oberflaeche gegen die LOKALE Supabase pruefen und Screenshots machen (nur Demo-Daten).
//   PW_DIR=<ordner mit playwright-core> node kalender-fundament-ui-lokal.mjs <publishable-key> [bilder-ordner] [edge.env]
// Wegwerf-Konten t-<lauf>-alex/bea/cem@skeison.test: Alex und Bea in der Gruppe "WG Testhaus", Cem ohne Einwilligung.
// Alex hat zwei Quellen (ICS-Datei mit Details, Stundenplan), Termine kommen ueber die Edge Function kalender-privat
// (eigener Container, Schluessel nur fuer diesen Lauf). Bilder gehoeren in screenshots-kalender-fundament/ (gitignored).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
let chromium;
for (const p of [path.join(HIER, '../../test/package.json'), process.env.PW_DIR && path.join(process.env.PW_DIR, 'package.json')].filter(Boolean)) {
  try { ({ chromium } = createRequire(p)('playwright-core')); break; } catch { /* naechster Ort */ }
}
if (!chromium) throw new Error('playwright-core fehlt: PW_DIR setzen');
const KEY = process.argv[2], BILDER = process.argv[3], ENV = process.argv[4] || path.join(HIER, '../../../../testumgebung-games/edge.env');
if (!KEY || !fs.existsSync(ENV)) { console.error('Aufruf: node kalender-fundament-ui-lokal.mjs <publishable-key> [bilder-ordner] [edge.env]'); process.exit(2); }
if (BILDER) fs.mkdirSync(BILDER, { recursive: true });
const SERVICE = (fs.readFileSync(ENV, 'utf8').match(/^SUPABASE_SERVICE_ROLE_KEY=(.+)$/m) || [])[1]?.trim();
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co';
let SEITE = ''; const FN_PORT = 54394, FN = `http://127.0.0.1:${FN_PORT}/`, BOX = 'kalender-privat-ui';

let fehler = 0, ok = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (c) ok++; else fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const docker = args => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = q => docker(['exec', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1', '-c', q]);
const LAUF = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const MAIL = w => `t-${LAUF}-${w}@skeison.test`;
const PW = 'wegwerf-' + crypto.randomBytes(6).toString('hex');
const NAMEN = { alex: ['Alex', '🦊'], bea: ['Bea', '🐼'], cem: ['Cem', '🐢'] };

// Seite ausliefern, Supabase auf lokal umgebogen
const SITE = path.join(HIER, '../../../site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const srv = http.createServer((req, res) => {
  let f = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  const ext = path.extname(f);
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  if (ext === '.js' || ext === '.html') return res.end(fs.readFileSync(f, 'utf8').split(ECHT).join(LOKAL).replace(/KEY = 'sb_publishable_[^']+'/, `KEY = '${KEY}'`));
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));   // freier Port, damit parallele Tests nicht stoeren
SEITE = 'http://127.0.0.1:' + srv.address().port;

// Edge Function im eigenen Container
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kal-key-'));
fs.writeFileSync(path.join(tmp, 'key.env'), 'KALENDER_TITEL_KEY=' + crypto.randomBytes(32).toString('base64') + '\n', { mode: 0o600 });
try { docker(['rm', '-f', BOX]); } catch { /* gab es nicht */ }
docker(['run', '-d', '--name', BOX, '--network', 'supabase_network_skeison', '--env-file', ENV, '--env-file', path.join(tmp, 'key.env'),
  '-v', `${path.resolve(HIER, '../../../supabase/functions')}:/home/deno/functions:ro`, '-p', `127.0.0.1:${FN_PORT}:9000`,
  'public.ecr.aws/supabase/edge-runtime:v1.80.0', 'start', '--main-service', '/home/deno/functions/kalender-privat', '-p', '9000']);
fs.rmSync(tmp, { recursive: true, force: true });
for (let i = 0; i < 60; i++) { const r = await Promise.race([fetch(FN, { method: 'OPTIONS' }).then(r => r.ok, () => false), warte(2000).then(() => false)]); if (r) break; await warte(500); }

async function konto(w) {
  const r = await fetch(LOKAL + '/auth/v1/admin/users', { method: 'POST', headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: MAIL(w), password: PW, email_confirm: true, user_metadata: { name: NAMEN[w][0] } }) });
  const u = await r.json(); if (!u.id) throw new Error('Konto ' + w);
  sql(`update wl_profiles set name = '${NAMEN[w][0]}', avatar = chr(${NAMEN[w][1].codePointAt(0)}) where id = '${u.id}'`);
  const t = await (await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: MAIL(w), password: PW }) })).json();
  return { id: u.id, tok: t.access_token };
}
const api = (k, method, pfad, body) => fetch(LOKAL + '/rest/v1/' + pfad, { method, headers: { apikey: KEY, Authorization: 'Bearer ' + k.tok, 'Content-Type': 'application/json', Prefer: 'return=representation' },
  body: body === undefined ? undefined : JSON.stringify(body) }).then(r => r.json());
const fn = (k, body) => fetch(FN, { method: 'POST', headers: { Authorization: 'Bearer ' + k.tok, apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
function wegraeumen() {
  const u = `(select id from auth.users where email like 't-${LAUF}-%@skeison.test')`;
  sql(`delete from grp_groups where created_by in ${u}; delete from auth.users where id in ${u};`);
}

// Zeiten relativ zu morgen (Berlin)
const morgen = sql(`select to_char(((now() at time zone 'Europe/Berlin')::date + 1)::timestamp at time zone 'Europe/Berlin', 'YYYY-MM-DD"T"HH24:MI:SSOF')`);
const T0 = new Date(morgen.replace(/([+-]\d\d)$/, '$1:00'));
const um = (h, m = 0, tage = 0) => new Date(T0.getTime() + tage * 864e5 + (h * 60 + m) * 6e4).toISOString();

const U = {};
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const pfehler = [];
try {
  for (const w of Object.keys(NAMEN)) U[w] = await konto(w);
  const G = sql(`with g as (insert into grp_groups (name, emoji, created_by) values ('WG Testhaus', '🏠', '${U.alex.id}') returning id) select id from g`).split('\n')[0];
  sql(`insert into grp_members (group_id, user_id, role, status, joined_at) values ('${G}', '${U.alex.id}', 'admin', 'member', now()), ('${G}', '${U.bea.id}', 'member', 'member', now())`);
  for (const w of ['alex', 'bea']) for (const art of ['import', 'details_fuer_mich', 'andere_sehen_belegt'])
    await api(U[w], 'POST', 'rpc/kalender_einwilligung', { p_art: art, p_erteilen: true, p_ab16: true });
  const QA = (await api(U.alex, 'POST', 'calendar_sources?select=id', { art: 'ics_datei', bezeichnung: 'Arbeit (Demo)', mit_details: true, sichtbar_fuer_andere: true }))[0].id;
  const QS = (await api(U.alex, 'POST', 'calendar_sources?select=id', { art: 'stundenplan', bezeichnung: 'Abendkurs (Demo)', sichtbar_fuer_andere: true }))[0].id;
  // privater Eintrag aus dem Gruppen-Kalender (morgen 20-21 Uhr): fuer andere nur mit eigenem Schalter als Zeitspanne
  sql(`insert into grp_private_blocks (owner, title, starts_at, ends_at) values ('${U.alex.id}', 'Demo: Privat', '${um(20)}', '${um(21)}')`);
  const blockerBeiBea = async () => (await api(U.bea, 'POST', 'rpc/busy_fuer_gruppe', { p_gruppe: G, p_von: um(0), p_bis: um(0, 0, 7) }))
    .some(x => x.user_id === U.alex.id && new Date(x.start_at).toISOString() === um(20) && new Date(x.end_at).toISOString() === um(21));
  const wtag = +sql(`select extract(isodow from (now() at time zone 'Europe/Berlin')::date + 2)`);
  await api(U.alex, 'POST', 'timetable_rules?select=id', { source_id: QS, wochentag: wtag, start_zeit: '18:00', end_zeit: '20:00', gueltig_von: sql('select current_date'), gueltig_bis: sql('select current_date + 40') });
  const r = await fn(U.alex, { aktion: 'ersetzen', source_id: QA, termine: [
    { start: um(9), ende: um(12, 30), titel: 'Demo: Team-Besprechung', ort: 'Büro 3' },
    { start: um(14), ende: um(15), titel: 'Demo: Zahnarzt', ort: 'Praxis am Markt' },
    { start: um(10, 0, 3), ende: um(17, 0, 3), titel: 'Demo: Workshop', ort: '' },
  ] });
  pruefe(r.termine === 3, 'Demo-Termine fuer Alex ueber kalender-privat gespeichert');
  const QB = (await api(U.bea, 'POST', 'calendar_sources?select=id', { art: 'ics_datei', bezeichnung: 'Uni (Demo)', sichtbar_fuer_andere: true }))[0].id;
  await fn(U.bea, { aktion: 'ersetzen', source_id: QB, termine: [{ start: um(8, 15), ende: um(11, 45), titel: 'Demo: Vorlesung' }] });

  async function seite(wer, opts = {}) {
    const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', deviceScaleFactor: BILDER ? 2 : 1, viewport: { width: 1280, height: 900 }, ...opts });
    await ctx.route(u => !(u.href.startsWith(SEITE) || u.href.startsWith(LOKAL)), x => x.abort());
    // Edge Function: auf den Testcontainer umleiten
    await ctx.route(LOKAL + '/functions/v1/kalender-privat', async x => {
      if (x.request().method() === 'OPTIONS') return x.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' } });
      const a = await fetch(FN, { method: 'POST', headers: { Authorization: x.request().headers().authorization, 'Content-Type': 'application/json' }, body: x.request().postData() });
      x.fulfill({ status: a.status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: await a.text() });
    });
    const p = await ctx.newPage();
    p.on('pageerror', e => pfehler.push(e.message));
    // Anmelden; der allererste Seitenaufruf eines Laufs haengt auf tiny-lab gelegentlich (leere Seite) -> einmal neu laden
    for (let v = 1; ; v++) {
      try {
        await p.goto(SEITE + '/gruppen/');
        await p.waitForSelector('#login:not([hidden]), #out:not([hidden])', { timeout: 10000 });
        await p.fill('#login [name=email]', MAIL(wer)); await p.fill('#login [name=password]', PW);
        await p.click('#login [type=submit]');
        await p.waitForSelector('.kal-top', { timeout: 15000 });
        break;
      } catch (e) { if (v >= 2) throw e; console.log('Hinweis: Anmeldung ' + wer + ' wiederholt'); }
    }
    await warte(1200);
    return { p, ctx };
  }
  const bild = async (p, n, el) => { if (BILDER) await (el ? p.locator(el).last().screenshot({ path: path.join(BILDER, n + '.png') }) : p.screenshot({ path: path.join(BILDER, n + '.png') })); };
  const dlg = p => p.locator('dialog.kal-dlg[open]').last();

  // ------------------------------------------------ Alex: Mein Kalender mit eigenen Titeln
  const { p: a, ctx: ca } = await seite('alex');
  await a.click('[data-k="view"][data-v="liste"]'); await warte(1200);
  let txt = await a.textContent('#kalender');
  pruefe(/Demo: Zahnarzt/.test(txt) && /Praxis am Markt/.test(txt) && /nur für dich/.test(txt), 'Alex sieht in "Mein Kalender" die eigenen Titel und Orte (nur für dich)');
  pruefe(/belegt/.test(txt) && /Abendkurs/.test(txt), 'Stundenplan-Bloecke ohne Details als "belegt" mit Quellname');
  await bild(a, '01-mein-kalender-liste-pc');
  await a.click('[data-k="view"][data-v="monat"]'); await warte(1000);
  await bild(a, '02-mein-kalender-monat-pc');
  // Kalenderquellen
  await a.click('[data-k="settings"]'); await dlg(a).locator('[data-n="quellen"]').click(); await warte(1200);
  txt = await dlg(a).textContent();
  pruefe(/Arbeit \(Demo\)/.test(txt) && /Abendkurs \(Demo\)/.test(txt) && /Bald: ICS, Stundenplan, Google, Microsoft/.test(txt), 'Popup "Meine Kalenderquellen" listet die Quellen und den Platzhalter');
  pruefe(await dlg(a).locator('[data-sw="sichtbar_fuer_andere"]').count() === 2 && await dlg(a).locator('[data-q="loesen"]').count() === 2, 'je Quelle Schalter und "Verknuepfung loesen"');
  await bild(a, '03-kalenderquellen-pc', 'dialog.kal-dlg[open]');
  await dlg(a).locator('[data-q="vorschau"]').click(); await warte(1000);
  txt = await dlg(a).textContent();
  pruefe(/belegt/.test(txt) && !/Zahnarzt/.test(await dlg(a).locator('.kal-preview').textContent()), '"Was sehen andere?" zeigt nur belegt, ohne Titel');
  await dlg(a).locator('.kal-preview').scrollIntoViewIfNeeded();
  await bild(a, '04-was-sehen-andere-pc', 'dialog.kal-dlg[open]');
  // "Details loeschen" braucht zwei Klicks
  const det = dlg(a).locator('.kal-src').first().locator('[data-q="details"]');
  await det.click(); pruefe(/wirklich/i.test(await det.textContent()), '"Details löschen" fragt nach');
  // Schalter "auch private Eintraege" pro Gruppe: Standard aus, wirkt erst nach dem Einschalten
  const sw = dlg(a).locator(`[data-grpb="${G}"]`);
  pruefe(await sw.count() === 1 && !(await sw.isChecked()) && !(await blockerBeiBea()), 'Schalter "auch private Einträge" steht aus; Bea sieht den privaten Eintrag nicht als Zeitspanne');
  await sw.scrollIntoViewIfNeeded(); await sw.click({ force: true }); await warte(1500);
  pruefe(await blockerBeiBea() && await dlg(a).locator(`[data-grpb="${G}"]`).isChecked(), 'nach dem Einschalten: privater Eintrag als Zeitspanne fuer Bea (ohne Titel)');
  await bild(a, '10-schalter-private-eintraege-pc', 'dialog.kal-dlg[open]');
  await dlg(a).locator(`[data-grpb="${G}"]`).click({ force: true }); await warte(1500);
  pruefe(!(await blockerBeiBea()), 'wieder aus: Bea sieht ihn nicht mehr');
  await ca.close();

  // ------------------------------------------------ Bea: Gruppenansicht, Alex nur grau "belegt"
  const { p: b, ctx: cb } = await seite('bea');
  await b.click(`.kal-chips [data-k="group"]:has-text("WG Testhaus")`); await warte(1200);
  await b.click('[data-k="view"][data-v="liste"]'); await warte(1200);
  txt = await b.textContent('#kalender');
  const grau = await b.locator('.kal-item.busy').count();
  pruefe(grau >= 2 && /Alex · belegt/.test(txt), 'Bea sieht Alex in der Gruppe als graues "belegt" (' + grau + ' Eintraege)');
  pruefe(!/Zahnarzt|Team-Besprechung|Workshop|Büro 3|Praxis|Arbeit \(Demo\)|Abendkurs/.test(txt), 'keine Titel, Orte oder Quellnamen von Alex bei Bea');
  pruefe(!/Vorlesung/.test(txt), 'Bea sieht ihren eigenen Titel nicht in der Gruppenansicht');
  await bild(b, '05-gruppe-belegt-liste-pc');
  await b.click('[data-k="view"][data-v="monat"]'); await warte(1000);
  await bild(b, '06-gruppe-belegt-monat-pc');
  await cb.close();

  // ------------------------------------------------ Cem: Einwilligung mit "mindestens 16"
  const { p: c, ctx: cc } = await seite('cem', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await c.click('[data-b="settings"]'); await dlg(c).locator('[data-n="quellen"]').click(); await warte(800);   // am Handy: untere Leiste
  pruefe(/nur Zeiten/.test(await dlg(c).textContent()), 'ohne Einwilligung: Erklaerung statt Quellen');
  await bild(c, '07-handy-erklaerung');
  await dlg(c).locator('[data-q="start"]').click(); await warte(400);
  await dlg(c).locator('[name=ja]').check(); await dlg(c).locator('[type=submit]').click(); await warte(300);
  pruefe(/ab 16/.test(await dlg(c).locator('.kal-msg').textContent()), 'ohne Haekchen "mindestens 16" geht es nicht weiter');
  await bild(c, '08-handy-einwilligung-16');
  await dlg(c).locator('[name=ab16]').check(); await dlg(c).locator('[type=submit]').click(); await warte(1200);
  pruefe(sql(`select count(*) from calendar_consents where user_id = '${U.cem.id}' and art = 'import' and ab16_bestaetigt and widerrufen_am is null`) === '1', 'Einwilligung "import" mit 16+ gespeichert');
  pruefe(/Bald: ICS/.test(await dlg(c).textContent()), 'danach Quellen-Ansicht');
  await bild(c, '09-handy-kalenderquellen');
  await dlg(c).locator('[data-widerruf="import"]').click(); await dlg(c).locator('[data-widerruf="import"]').click(); await warte(1200);
  pruefe(sql(`select count(*) from calendar_consents where user_id = '${U.cem.id}' and widerrufen_am is not null`) === '1', 'Widerruf ueber den Knopf (mit Bestaetigung)');
  await cc.close();
  pruefe(pfehler.length === 0, 'keine Seitenfehler' + (pfehler.length ? ': ' + pfehler.join(' | ') : ''));
} catch (e) {
  console.log('FEHLER Abbruch: ' + (e.stack || e)); fehler++;
} finally {
  await browser.close(); srv.close();
  try { docker(['rm', '-f', BOX]); } catch { /* weg */ }
  if (process.env.BEHALTEN) console.log('BEHALTEN: Konten t-' + LAUF + '-*@skeison.test bleiben stehen');
  else try { wegraeumen(); } catch (x) { console.log('FEHLER Aufraeumen: ' + x.message.split('\n')[0]); fehler++; }
}
console.log(`${ok} ok, ${fehler} Fehler`);
process.exit(fehler ? 1 : 0);
