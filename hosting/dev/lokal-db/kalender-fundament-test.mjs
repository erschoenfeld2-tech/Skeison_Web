// Kalender-Fundament (supabase/kalender_fundament.sql + Edge Function kalender-privat) gegen die LOKALE Supabase pruefen.
// Nur erfundene Daten, nur Wegwerf-Konten t-<lauf>-a/b/c@skeison.test (A und B in einer Gruppe, C fremd), dazu anon.
// Die lokale Supabase (Port 54321) laeuft mit Standardschluesseln: hier nie echte Kalender, Links oder Tokens verwenden.
// Die Edge Function laeuft in einem eigenen, voruebergehenden Container; ihr Schluessel KALENDER_TITEL_KEY wird nur fuer
// diesen Lauf zufaellig erzeugt (Datei im Temp-Ordner, danach geloescht), nie im Repo.
// Aufruf: node kalender-fundament-test.mjs <publishable-key> [edge.env]
//   edge.env: SUPABASE_URL (aus Sicht des Containers), SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY der lokalen Supabase
//   BEHALTEN=1 laesst die Wegwerf-Konten stehen.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const KEY = process.argv[2], ENV = process.argv[3] || path.join(HIER, '../../../../testumgebung-games/edge.env');
if (!KEY || !fs.existsSync(ENV)) { console.error('Aufruf: node kalender-fundament-test.mjs <publishable-key> [edge.env]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', FN_PORT = 54395, FN = `http://127.0.0.1:${FN_PORT}/`, BOX = 'kalender-privat-test';
// CORS: dieser Container erlaubt nur den Test-Ursprung; ein zweiter Container (ohne Variable) prueft den Standard skeison.de
const TEST_ORIGIN = 'http://127.0.0.1:5599', FN2_PORT = 54396, FN2 = `http://127.0.0.1:${FN2_PORT}/`, BOX2 = 'kalender-privat-test-cors';
const SERVICE = (fs.readFileSync(ENV, 'utf8').match(/^SUPABASE_SERVICE_ROLE_KEY=(.+)$/m) || [])[1]?.trim();
if (!SERVICE) { console.error('SUPABASE_SERVICE_ROLE_KEY fehlt in ' + ENV); process.exit(2); }

let fehler = 0, ok = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (c) ok++; else fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const docker = args => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = q => docker(['exec', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1', '-c', q]);
const LAUF = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const MAIL = w => `t-${LAUF}-${w}@skeison.test`;
const PW = 'wegwerf-' + crypto.randomBytes(6).toString('hex');
const TITEL = 'Geheimtermin-' + crypto.randomBytes(4).toString('hex'), ORT = 'Teststrasse ' + crypto.randomBytes(3).toString('hex');

async function rest(tok, method, pfad, body, extra = {}) {
  const h = { apikey: tok === SERVICE ? SERVICE : KEY, 'Content-Type': 'application/json', ...(method === 'GET' || pfad.startsWith('rpc/') ? {} : { Prefer: 'return=representation' }), ...extra };
  if (tok) h.Authorization = 'Bearer ' + tok;
  const r = await fetch(LOKAL + '/rest/v1/' + pfad, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; }
  return { status: r.status, body: b, range: r.headers.get('content-range') };
}
const rpc = (tok, fn, args) => rest(tok, 'POST', 'rpc/' + fn, args || {});
const msg = r => String((r.body && (r.body.message || r.body.code)) || r.status);
const fn = (tok, body) => fetch(FN, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const leer = r => r.status === 200 && Array.isArray(r.body) && r.body.length === 0;
const abgelehnt = r => r.status >= 400 || leer(r);

async function konto(w) {
  const r = await fetch(LOKAL + '/auth/v1/admin/users', { method: 'POST', headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: MAIL(w), password: PW, email_confirm: true, user_metadata: { name: 'T' + w.toUpperCase() } }) });
  const u = await r.json(); if (!u.id) throw new Error('Konto ' + w + ': ' + r.status);
  const t = await (await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: MAIL(w), password: PW }) })).json();
  return { id: u.id, tok: t.access_token };
}
function wegraeumen() {
  const u = `(select id from auth.users where email like 't-${LAUF}-%@skeison.test')`;
  sql(`delete from grp_groups where created_by in ${u}; delete from auth.users where id in ${u};`);
}

// Zeiten: morgen in Berliner Zeit
const morgen = sql(`select to_char(((now() at time zone 'Europe/Berlin')::date + 1)::timestamp at time zone 'Europe/Berlin', 'YYYY-MM-DD"T"HH24:MI:SSOF')`);
const T0 = new Date(morgen.replace(/([+-]\d\d)$/, '$1:00'));
const um = (h, m = 0, tage = 0) => new Date(T0.getTime() + tage * 864e5 + (h * 60 + m) * 6e4).toISOString();
const iso = s => new Date(s).toISOString();

// ------------------------------------------------------------ Edge Function im eigenen Container, Schluessel nur fuer diesen Lauf
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kal-key-'));
const keyEnv = path.join(tmp, 'key.env');
fs.writeFileSync(keyEnv, 'KALENDER_TITEL_KEY=' + crypto.randomBytes(32).toString('base64') + '\n', { mode: 0o600 });
try { docker(['rm', '-f', BOX]); } catch { /* gab es nicht */ }
const starte = (box, port, extra = []) => {
  try { docker(['rm', '-f', box]); } catch { /* gab es nicht */ }
  docker(['run', '-d', '--name', box, '--network', 'supabase_network_skeison', '--env-file', ENV, '--env-file', keyEnv, ...extra,
    '-v', `${path.resolve(HIER, '../../../supabase/functions')}:/home/deno/functions:ro`, '-p', `127.0.0.1:${port}:9000`,
    'public.ecr.aws/supabase/edge-runtime:v1.80.0', 'start', '--main-service', '/home/deno/functions/kalender-privat', '-p', '9000']);
};
starte(BOX, FN_PORT, ['-e', 'KALENDER_CORS_URSPRUENGE=' + TEST_ORIGIN]);
starte(BOX2, FN2_PORT);
fs.rmSync(tmp, { recursive: true, force: true });
for (const url of [FN, FN2]) for (let i = 0; i < 60; i++) { const r = await Promise.race([fetch(url, { method: 'OPTIONS' }).then(r => r.ok, () => false), warte(2000).then(() => false)]); if (r) break; await warte(500); }

const U = {};
let G;
try {
  for (const w of ['a', 'b', 'c']) U[w] = await konto(w);
  const { a: A, b: B, c: C } = U;
  G = sql(`with g as (insert into grp_groups (name, emoji, created_by) values ('Testgruppe ${LAUF}', '🧪', '${A.id}') returning id)
    select id from g`).split('\n')[0];
  sql(`insert into grp_members (group_id, user_id, role, status, joined_at) values ('${G}', '${A.id}', 'admin', 'member', now()), ('${G}', '${B.id}', 'member', 'member', now())`);

  console.log('--- Einwilligung und Quellen');
  let r = await rest(A.tok, 'POST', 'calendar_sources?select=id', { art: 'ics_datei', bezeichnung: 'Arbeit' });
  pruefe(r.status >= 400 && /einwilligung_fehlt/.test(msg(r)), 'ohne Einwilligung keine Quelle: ' + msg(r));
  r = await rpc(A.tok, 'kalender_einwilligung', { p_art: 'import', p_erteilen: true, p_ab16: false });
  pruefe(/ab16_fehlt/.test(msg(r)), 'Einwilligung ohne "mindestens 16" abgelehnt');
  r = await rpc(A.tok, 'kalender_einwilligung', { p_art: 'details_fuer_mich', p_erteilen: true, p_ab16: true });
  pruefe(/einwilligung_fehlt/.test(msg(r)), '"Details" ohne "import" abgelehnt');
  r = await rpc(A.tok, 'kalender_einwilligung', { p_art: 'import', p_erteilen: true, p_ab16: true });
  pruefe(r.status === 200 && r.body.import?.aktiv === true, 'Einwilligung import erteilt');
  r = await rest(A.tok, 'POST', 'calendar_sources?select=id', { art: 'ics_datei', bezeichnung: 'Arbeit', secret_id: crypto.randomUUID() });
  pruefe(r.status >= 400, 'secret_id beim Anlegen nicht setzbar (' + r.status + ')');
  r = await rest(A.tok, 'POST', 'calendar_sources?select=id', { art: 'ics_datei', bezeichnung: 'Arbeit', user_id: B.id });
  pruefe(r.status >= 400, 'Quelle fuer andere anlegen nicht moeglich (' + r.status + ')');
  r = await rest(A.tok, 'POST', 'calendar_sources?select=id', { art: 'ics_datei', bezeichnung: 'Arbeit', sichtbar_fuer_andere: true });
  pruefe(/einwilligung_fehlt/.test(msg(r)), 'sichtbar_fuer_andere ohne Einwilligung abgelehnt');
  r = await rest(A.tok, 'POST', 'calendar_sources?select=id', { art: 'ics_datei', bezeichnung: 'Arbeit' });
  pruefe(r.status === 201, 'A legt Quelle "Arbeit" an');
  const Q = r.body[0].id;
  r = await rest(A.tok, 'GET', `calendar_sources?id=eq.${Q}&select=secret_id`);
  pruefe(r.status >= 400, 'secret_id ist fuer den Browser nicht lesbar (' + r.status + ')');
  r = await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { secret_id: crypto.randomUUID() });
  pruefe(r.status >= 400, 'secret_id nicht aenderbar');
  r = await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { art: 'google' });
  pruefe(r.status >= 400, 'art nicht aenderbar');
  r = await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { status: 'fehler' });
  pruefe(r.status >= 400, 'status "fehler" nicht vom Browser setzbar');
  r = await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { status: 'pausiert' });
  const r2 = await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { status: 'aktiv' });
  pruefe(r.status === 200 && r2.status === 200, 'pausieren und fortsetzen geht');
  r = await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { mit_details: true });
  pruefe(/einwilligung_fehlt/.test(msg(r)), 'mit_details ohne Einwilligung abgelehnt');
  await rpc(A.tok, 'kalender_einwilligung', { p_art: 'details_fuer_mich', p_erteilen: true, p_ab16: true });
  await rpc(A.tok, 'kalender_einwilligung', { p_art: 'andere_sehen_belegt', p_erteilen: true, p_ab16: true });
  r = await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id,mit_details,sichtbar_fuer_andere`, { mit_details: true, sichtbar_fuer_andere: true });
  pruefe(r.status === 200 && r.body[0]?.mit_details && r.body[0]?.sichtbar_fuer_andere, 'mit Einwilligungen: Details und "belegt zeigen" an');

  console.log('--- Zeitbloecke');
  r = await rest(A.tok, 'POST', 'busy_blocks?select=start_at,end_at', { source_id: Q, start_at: um(10, 7), end_at: um(11, 52) });
  pruefe(r.status === 201 && iso(r.body[0].start_at) === um(10) && iso(r.body[0].end_at) === um(12), 'Block wird nach aussen auf 15 Minuten gerundet (10:07-11:52 -> 10:00-12:00)');
  r = await rest(A.tok, 'POST', 'busy_blocks?select=id', { source_id: Q, start_at: um(12), end_at: um(13) });
  pruefe(r.status === 201, 'anschliessender Block 12-13 Uhr');
  r = await rest(A.tok, 'POST', 'busy_blocks?select=id', { source_id: Q, start_at: um(10, 0, 70), end_at: um(11, 0, 70) });
  pruefe(/ausserhalb_fenster/.test(msg(r)), 'Block 70 Tage voraus aus dem Browser abgelehnt');
  r = await rest(A.tok, 'POST', 'busy_blocks?select=id', { source_id: Q, start_at: um(10), end_at: um(10, 0, 15) });
  pruefe(r.status >= 400, 'Block laenger als 14 Tage abgelehnt');
  r = await rest(B.tok, 'POST', 'busy_blocks?select=id', { source_id: Q, start_at: um(10), end_at: um(11) });
  pruefe(r.status >= 400, 'B kann keinen Block in A\'s Quelle schreiben (' + msg(r) + ')');

  console.log('--- Edge Function kalender-privat');
  const termine = [
    { start: um(14), ende: um(15), titel: TITEL, ort: ORT },
    { start: um(14, 50), ende: um(16), titel: 'Zweiter Termin', ort: '' },
    { start: um(0, 0, 3), ende: um(0, 0, 23), ganztags: true, titel: 'Lange Reise' },
    { start: um(9, 0, 90), ende: um(10, 0, 90), titel: 'zu weit weg' },
    { start: um(9), ende: um(8), titel: 'kaputt' },
  ];
  r = await fn(B.tok, { aktion: 'ersetzen', source_id: Q, termine });
  pruefe(r.status === 404, 'B kann A\'s Quelle nicht befuellen (' + r.status + ')');
  r = await fn('kein-token', { aktion: 'liste', von: um(0), bis: um(0, 0, 7) });
  pruefe(r.status === 401, 'ohne Anmeldung 401');
  r = await fn(A.tok, { aktion: 'ersetzen', source_id: Q, termine });
  pruefe(r.status === 200 && r.body.termine === 2 && r.body.bloecke === 4, 'ersetzen: 2 Termine mit Details, 4 Bloecke (lange Reise in 2 Teilen, Fernes/Kaputtes verworfen): ' + JSON.stringify(r.body));
  pruefe(+sql(`select count(*) from busy_blocks where source_id = '${Q}'`) === 4, 'direkt eingetragene Bloecke wurden atomar ersetzt');
  pruefe(+sql(`select count(*) from calendar_events_private where position(convert_to('${TITEL}', 'UTF8') in titel_enc) > 0
    or position(convert_to('Geheimtermin', 'UTF8') in coalesce(ort_enc, ''::bytea)) > 0 or position(convert_to('${ORT}', 'UTF8') in coalesce(ort_enc, ''::bytea)) > 0`) === 0,
    'kein Klartext-Titel/-Ort in der Datenbank');
  pruefe(sql(`select count(*) from information_schema.columns where table_name = 'calendar_events_private' and data_type not in ('uuid','timestamp with time zone','boolean','bytea','smallint')`) === '0',
    'calendar_events_private hat keine Textspalte');
  r = await fn(A.tok, { aktion: 'liste', von: um(0), bis: um(0, 0, 30) });
  pruefe(r.status === 200 && r.body.termine.some(t => t.titel === TITEL && t.ort === ORT) && r.body.nicht_lesbar === 0, 'A liest die eigenen Titel entschluesselt');
  r = await fn(A.tok, { aktion: 'liste', von: um(0), bis: um(0, 0, 70) });
  pruefe(r.status === 400, 'liste: Zeitraum ueber 62 Tage abgelehnt');
  r = await fn(B.tok, { aktion: 'liste', von: um(0), bis: um(0, 0, 30) });
  pruefe(r.status === 200 && r.body.termine.length === 0, 'B bekommt ueber die Function keine Termine von A');
  // falsche AAD: A's Chiffrat in eine Zeile von C kopieren (als Datenbank-Admin) -> Entschluesselung scheitert
  await rpc(C.tok, 'kalender_einwilligung', { p_art: 'import', p_erteilen: true, p_ab16: true });
  await rpc(C.tok, 'kalender_einwilligung', { p_art: 'details_fuer_mich', p_erteilen: true, p_ab16: true });
  const QC = (await rest(C.tok, 'POST', 'calendar_sources?select=id', { art: 'ics_datei', bezeichnung: 'C privat', mit_details: true })).body[0].id;
  sql(`insert into calendar_events_private (user_id, source_id, start_at, end_at, titel_enc, schluessel_version)
    select '${C.id}', '${QC}', start_at, end_at, titel_enc, schluessel_version from calendar_events_private where source_id = '${Q}' limit 1`);
  r = await fn(C.tok, { aktion: 'liste', von: um(0), bis: um(0, 0, 30) });
  pruefe(r.status === 200 && r.body.termine.length === 0 && r.body.nicht_lesbar === 1, 'kopiertes Chiffrat (falsche AAD) laesst sich nicht entschluesseln');
  const logs = (() => { try { return execFileSync('docker', ['logs', BOX], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); } })();
  pruefe(!logs.includes(TITEL) && !logs.includes(ORT), 'Function-Logs ohne Titel/Ort');

  console.log('--- Schreiben verboten');
  r = await rest(A.tok, 'POST', 'calendar_events_private?select=id', { source_id: Q, start_at: um(9), end_at: um(10), titel_enc: '\\x' + '00'.repeat(40) });
  pruefe(r.status >= 400, 'A kann calendar_events_private nicht direkt einfuegen (' + r.status + ')');
  r = await rest(A.tok, 'PATCH', `calendar_events_private?source_id=eq.${Q}`, { start_at: um(1) });
  pruefe(r.status >= 400, 'A kann calendar_events_private nicht aendern');
  r = await rpc(A.tok, 'kalender_quelle_ersetzen', { p_source: Q, p_blocks: [], p_events: [] });
  pruefe(r.status >= 400, 'A kann kalender_quelle_ersetzen nicht selbst aufrufen');
  r = await rpc(A.tok, 'kalender_quelle_secret_setzen', { p_source: Q, p_secret: 'x' });
  pruefe(r.status >= 400, 'A kann kein Secret setzen');
  r = await rpc(B.tok, 'kalender_quelle_loesen', { p_source: Q });
  pruefe(/not_found/.test(msg(r)), 'B kann A\'s Quelle nicht loesen');
  r = await rest(B.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { bezeichnung: 'gekapert', sichtbar_fuer_andere: false });
  pruefe(leer(r) && sql(`select bezeichnung from calendar_sources where id = '${Q}'`) === 'Arbeit', 'B kann A\'s Quelle nicht aendern');
  r = await rest(B.tok, 'DELETE', `busy_blocks?source_id=eq.${Q}`, undefined, { Prefer: 'return=representation' });
  pruefe(leer(r) && +sql(`select count(*) from busy_blocks where source_id = '${Q}'`) === 4, 'B kann A\'s Bloecke nicht loeschen');

  console.log('--- busy_fuer_gruppe');
  const spannen = async (k, von = um(0), bis = um(0, 0, 7)) => {
    const x = await rpc(k.tok, 'busy_fuer_gruppe', { p_gruppe: G, p_von: von, p_bis: bis });
    return x.status === 200 ? x.body.filter(b => b.user_id === A.id).map(b => iso(b.start_at) + '/' + iso(b.end_at)) : null;
  };
  let s = await spannen(B);
  pruefe(s && s.includes(um(14) + '/' + um(16)), 'B sieht A belegt 14-16 Uhr (14-15 und 14:50-16 zusammengefuehrt): ' + JSON.stringify(s));
  r = await rpc(B.tok, 'busy_fuer_gruppe', { p_gruppe: G, p_von: um(0), p_bis: um(0, 0, 7) });
  pruefe(r.status === 200 && r.body.every(b => Object.keys(b).sort().join() === 'end_at,start_at,user_id'), 'nur user_id/start_at/end_at, kein Titel, keine Quelle, keine Art');
  // direkte Bloecke 10:07-11:52 und 12-13 (gerundet und aneinanderstossend) fuer den Rundungs-/Zusammenfuehrungstest
  sql(`insert into busy_blocks (source_id, start_at, end_at) values ('${Q}', '${um(10, 7)}', '${um(11, 52)}'), ('${Q}', '${um(12)}', '${um(13)}')`);
  s = await spannen(B);
  pruefe(s && s.includes(um(10) + '/' + um(13)), 'gerundet und aneinanderstossende Spannen zusammengefuehrt (10-13 Uhr)');
  r = await rpc(C.tok, 'busy_fuer_gruppe', { p_gruppe: G, p_von: um(0), p_bis: um(0, 0, 7) });
  pruefe(/no_access/.test(msg(r)), 'C (nicht in der Gruppe) bekommt einen Fehler');
  r = await rpc(B.tok, 'busy_fuer_gruppe', { p_gruppe: G, p_von: um(0), p_bis: um(0, 0, 63) });
  pruefe(/invalid/.test(msg(r)), 'Fenster ueber 62 Tage abgelehnt');
  await rpc(A.tok, 'kalender_gruppe_sichtbar', { p_gruppe: G, p_sichtbar: false });
  s = await spannen(B);
  pruefe(s && s.length === 0, 'Gruppen-Schalter aus: B sieht nichts');
  r = await rpc(B.tok, 'grp_availability', { p_users: [A.id], p_from: um(14, 30), p_to: um(15), p_group: G });
  pruefe(r.status === 200 && r.body[0]?.busy === false, '@Erwaehnung: Gruppen-Schalter aus -> frei');
  await rpc(A.tok, 'kalender_gruppe_sichtbar', { p_gruppe: G, p_sichtbar: true });
  r = await rpc(B.tok, 'grp_availability', { p_users: [A.id], p_from: um(14, 30), p_to: um(15), p_group: G });
  pruefe(r.body[0]?.busy === true, '@Erwaehnung mit p_group und Schalter an -> belegt');
  const r3 = await rpc(B.tok, 'grp_availability', { p_users: [A.id], p_from: um(14, 30), p_to: um(15) });
  pruefe(r3.status === 200 && r3.body[0]?.busy === false, 'grp_availability ohne p_group: importierte Zeiten zaehlen nicht (altes Verhalten)');
  const rSelbst = await rpc(A.tok, 'grp_availability', { p_users: [A.id], p_from: um(14, 30), p_to: um(15) });
  pruefe(rSelbst.status === 200 && rSelbst.body[0]?.busy === false, 'ohne p_group auch fuer sich selbst keine importierten Zeiten');
  // zweite gemeinsame Gruppe H: dort hat A die Anzeige aus -> nur die Freigabe genau dieser Gruppe zaehlt
  const H = sql(`with g as (insert into grp_groups (name, emoji, created_by) values ('Zweitgruppe ${LAUF}', '🧪', '${A.id}') returning id) select id from g`);
  sql(`insert into grp_members (group_id, user_id, role, status, joined_at) values ('${H}', '${A.id}', 'admin', 'member', now()), ('${H}', '${B.id}', 'member', 'member', now())`);
  await rpc(A.tok, 'kalender_gruppe_sichtbar', { p_gruppe: H, p_sichtbar: false });
  const rh = await rpc(B.tok, 'grp_availability', { p_users: [A.id], p_from: um(14, 30), p_to: um(15), p_group: H });
  const rg = await rpc(B.tok, 'grp_availability', { p_users: [A.id], p_from: um(14, 30), p_to: um(15), p_group: G });
  pruefe(rh.body[0]?.busy === false && rg.body[0]?.busy === true, 'p_group zaehlt nur die Freigabe genau dieser Gruppe (H aus -> frei, G an -> belegt)');
  r = await rpc(B.tok, 'busy_fuer_gruppe', { p_gruppe: H, p_von: um(0), p_bis: um(0, 0, 7) });
  pruefe(r.status === 200 && !r.body.some(b => b.user_id === A.id), 'busy_fuer_gruppe in H: A unsichtbar, obwohl in G freigegeben');
  await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { sichtbar_fuer_andere: false });
  s = await spannen(B);
  pruefe(s && s.length === 0, 'Quelle nicht sichtbar: B sieht nichts');
  await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { sichtbar_fuer_andere: true });
  await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { status: 'pausiert' });
  s = await spannen(B);
  pruefe(s && s.length === 0, 'Quelle pausiert: B sieht nichts');
  await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { status: 'aktiv' });
  r = await rpc(A.tok, 'kalender_einwilligung', { p_art: 'andere_sehen_belegt', p_erteilen: false });
  s = await spannen(B);
  pruefe(s && s.length === 0 && sql(`select sichtbar_fuer_andere from calendar_sources where id = '${Q}'`) === 'f', 'Widerruf "andere sehen belegt": Quellen unsichtbar, B sieht nichts');
  await rpc(A.tok, 'kalender_einwilligung', { p_art: 'andere_sehen_belegt', p_erteilen: true, p_ab16: true });
  await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { sichtbar_fuer_andere: true });
  // private Blocker aus dem Gruppen-Kalender: als Zeitspanne nur mit eigenem Schalter (Standard aus)
  sql(`insert into grp_private_blocks (owner, title, starts_at, ends_at) values ('${A.id}', '${TITEL}', '${um(18, 5)}', '${um(19)}')`);
  const blocker = rows => rows.some(b => b.user_id === A.id && iso(b.start_at) === um(18) && iso(b.end_at) === um(19));
  r = await rpc(B.tok, 'busy_fuer_gruppe', { p_gruppe: G, p_von: um(0), p_bis: um(0, 0, 7) });
  pruefe(r.status === 200 && !blocker(r.body) && !JSON.stringify(r.body).includes(TITEL), 'privater Blocker ohne Schalter: NICHT als Zeitspanne sichtbar');
  pruefe(sql(`select private_blocker_zeigen from calendar_group_visibility where user_id = '${A.id}' and gruppe_id = '${G}'`) === 'f', 'Schalter "private Eintraege zeigen" steht standardmaessig aus');
  r = await rpc(B.tok, 'grp_availability', { p_users: [A.id], p_from: um(18, 15), p_to: um(18, 45) });
  pruefe(r.status === 200 && r.body[0]?.busy === true, 'altes Verhalten bleibt: @Erwaehnung zeigt den Blocker als "belegt" (ja/nein)');
  r = await rpc(C.tok, 'kalender_gruppe_blocker', { p_gruppe: G, p_an: true });
  pruefe(/no_access/.test(msg(r)), 'C (nicht Mitglied) kann den Blocker-Schalter fuer G nicht setzen');
  r = await rpc(A.tok, 'kalender_gruppe_blocker', { p_gruppe: G, p_an: true });
  pruefe(r.status < 300, 'A schaltet "private Eintraege als Zeitspanne zeigen" fuer G ein');
  r = await rpc(B.tok, 'busy_fuer_gruppe', { p_gruppe: G, p_von: um(0), p_bis: um(0, 0, 7) });
  pruefe(blocker(r.body) && !JSON.stringify(r.body).includes(TITEL), 'mit Schalter: privater Blocker als Zeitspanne 18-19 Uhr, ohne Titel');
  r = await rpc(B.tok, 'busy_fuer_gruppe', { p_gruppe: H, p_von: um(0), p_bis: um(0, 0, 7) });
  pruefe(r.status === 200 && !blocker(r.body), 'Schalter gilt nur fuer G, nicht fuer H');
  await rpc(A.tok, 'kalender_einwilligung', { p_art: 'andere_sehen_belegt', p_erteilen: false });
  r = await rpc(B.tok, 'busy_fuer_gruppe', { p_gruppe: G, p_von: um(0), p_bis: um(0, 0, 7) });
  pruefe(!blocker(r.body) && sql(`select private_blocker_zeigen from calendar_group_visibility where user_id = '${A.id}' and gruppe_id = '${G}'`) === 'f',
    'Widerruf "andere sehen belegt": Blocker-Schalter aus, Blocker unsichtbar');
  r = await rpc(A.tok, 'kalender_gruppe_blocker', { p_gruppe: G, p_an: true });
  pruefe(/einwilligung_fehlt/.test(msg(r)), 'ohne Einwilligung "andere sehen belegt" laesst sich der Blocker-Schalter nicht einschalten');
  await rpc(A.tok, 'kalender_einwilligung', { p_art: 'andere_sehen_belegt', p_erteilen: true, p_ab16: true });
  await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { sichtbar_fuer_andere: true });
  pruefe(!blocker((await rpc(B.tok, 'busy_fuer_gruppe', { p_gruppe: G, p_von: um(0), p_bis: um(0, 0, 7) })).body), 'nach erneuter Einwilligung bleibt der Blocker aus, bis A ihn wieder einschaltet');
  sql(`delete from grp_private_blocks where owner = '${A.id}'`);

  console.log('--- Stundenplan');
  const QS = (await rest(A.tok, 'POST', 'calendar_sources?select=id', { art: 'stundenplan', bezeichnung: 'Schule' })).body[0].id;
  const wtag = +sql(`select extract(isodow from (now() at time zone 'Europe/Berlin')::date + 1)`);
  r = await rest(A.tok, 'POST', 'timetable_rules?select=id', { source_id: QS, wochentag: wtag, start_zeit: '08:00', end_zeit: '09:30', gueltig_von: sql('select current_date'), gueltig_bis: sql('select current_date + 30') });
  pruefe(r.status === 201, 'Regel angelegt');
  pruefe(sql(`select count(*) from busy_blocks where source_id = '${QS}' and start_at = '${um(8)}' and end_at = '${um(9, 30)}'`) === '1', 'Regel ausgerollt: morgen 08:00-09:30 Berliner Zeit');
  r = await rest(A.tok, 'POST', 'timetable_rules?select=id', { source_id: Q, wochentag: 1, start_zeit: '08:00', end_zeit: '09:00', gueltig_von: '2027-01-01', gueltig_bis: '2027-02-01' });
  pruefe(/invalid/.test(msg(r)), 'Regel an einer Nicht-Stundenplan-Quelle abgelehnt');
  r = await rest(A.tok, 'POST', 'timetable_rules?select=id', { source_id: QS, wochentag: 1, start_zeit: '08:00', end_zeit: '09:00', gueltig_von: '2027-01-01', gueltig_bis: '2027-02-01', zeitzone: 'Mars/Olympus' });
  pruefe(r.status >= 400, 'unbekannte Zeitzone abgelehnt');
  r = await rest(B.tok, 'POST', 'timetable_rules?select=id', { source_id: QS, wochentag: 1, start_zeit: '08:00', end_zeit: '09:00', gueltig_von: '2027-01-01', gueltig_bis: '2027-02-01' });
  pruefe(r.status >= 400, 'B kann keine Regel in A\'s Stundenplan schreiben');
  // Sommerzeit: Montag 08:00 Berlin = 07:00 UTC am 22.03.2027, 06:00 UTC am 29.03.2027 (Fenster per Testdatum)
  await rest(A.tok, 'POST', 'timetable_rules?select=id', { source_id: QS, wochentag: 1, start_zeit: '08:00', end_zeit: '09:00', gueltig_von: '2027-03-15', gueltig_bis: '2027-04-05' });
  sql(`select private.kal_stundenplan_ausrollen('${QS}', '2027-03-20')`);
  const dst = sql(`select string_agg(to_char(start_at at time zone 'UTC', 'MM-DD HH24:MI'), ',' order by start_at) from busy_blocks where source_id = '${QS}' and start_at > '2027-03-21' and start_at < '2027-04-01'`);
  pruefe(dst === '03-22 07:00,03-29 06:00', 'Ausrollen ueber die Zeitumstellung korrekt: ' + dst);
  sql(`select private.kal_stundenplan_ausrollen('${QS}')`);

  console.log('--- Lesen fremder Daten (B in der Gruppe, C fremd, anon)');
  for (const [wer, k] of [['B', B], ['C', C]]) {
    for (const t of ['calendar_sources', 'busy_blocks', 'timetable_rules', 'calendar_events_private', 'calendar_consents', 'calendar_group_visibility']) {
      const sel = t === 'calendar_sources' ? 'id' : '*';
      const x = await rest(k.tok, 'GET', `${t}?user_id=eq.${A.id}&select=${sel}`, undefined, { Prefer: 'count=exact' });
      pruefe(leer(x) && /\/0$/.test(x.range || ''), `${wer} liest von A nichts aus ${t} (auch nicht per Count)`);
    }
  }
  for (const t of ['calendar_sources', 'busy_blocks', 'timetable_rules', 'calendar_events_private', 'calendar_consents']) {
    const x = await rest(null, 'GET', `${t}?select=user_id`);
    pruefe(abgelehnt(x), `anon liest nichts aus ${t} (${x.status})`);
  }
  r = await rpc(null, 'busy_fuer_gruppe', { p_gruppe: G, p_von: um(0), p_bis: um(0, 0, 7) });
  pruefe(r.status >= 400, 'anon darf busy_fuer_gruppe nicht aufrufen (' + r.status + ')');

  console.log('--- Aufraeumen per Cron-Funktion');
  sql(`insert into busy_blocks (source_id, start_at, end_at) values ('${Q}', now() - interval '20 days', now() - interval '19 days'), ('${Q}', now() - interval '11 days', now() - interval '10 days');
    insert into calendar_events_private (source_id, start_at, end_at, titel_enc) values
      ('${Q}', now() - interval '10 days', now() - interval '9 days', decode(repeat('ab', 40), 'hex')),
      ('${Q}', now() - interval '4 days', now() - interval '3 days', decode(repeat('ab', 40), 'hex'));
    insert into timetable_rules (source_id, wochentag, start_zeit, end_zeit, gueltig_von, gueltig_bis) values ('${QS}', 3, '10:00', '11:00', current_date - 60, current_date - 20);`);
  const vorher = sql(`select (select count(*) from busy_blocks where source_id = '${Q}') || ',' || (select count(*) from calendar_events_private where source_id = '${Q}') || ',' || (select count(*) from timetable_rules where source_id = '${QS}')`);
  const erg = JSON.parse(sql(`select private.kalender_aufraeumen()`));
  const nachher = sql(`select (select count(*) from busy_blocks where source_id = '${Q}' and end_at < now() - interval '14 days') || ',' || (select count(*) from busy_blocks where source_id = '${Q}' and end_at < now() - interval '9 days')
    || ',' || (select count(*) from calendar_events_private where source_id = '${Q}' and end_at < now() - interval '7 days') || ',' || (select count(*) from calendar_events_private where source_id = '${Q}' and end_at < now() - interval '2 days')
    || ',' || (select count(*) from timetable_rules where source_id = '${QS}' and gueltig_bis < current_date - 14)`);
  pruefe(nachher === '0,1,0,1,0', `Fristen: Bloecke >14 Tage, Titel >7 Tage, alte Regeln weg; juengere bleiben (vorher ${vorher}, nachher ${nachher}, ${JSON.stringify(erg)})`);
  pruefe(sql(`select count(*) from cron.job where jobname = 'kalender-aufraeumen' and schedule = '15 3 * * *'`) === '1', 'Cron-Job kalender-aufraeumen taeglich 03:15 UTC angelegt');

  console.log('--- Details loeschen, Details aus, Widerruf Details');
  const vorBl = +sql(`select count(*) from busy_blocks where source_id = '${Q}'`);
  r = await rpc(A.tok, 'kalender_details_loeschen', { p_source: Q });
  pruefe(r.status === 200 && r.body >= 2 && sql(`select count(*) from calendar_events_private where source_id = '${Q}'`) === '0' && +sql(`select count(*) from busy_blocks where source_id = '${Q}'`) === vorBl,
    'Details loeschen: Termine weg, Bloecke bleiben');
  await fn(A.tok, { aktion: 'ersetzen', source_id: Q, termine: termine.slice(0, 2) });
  await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { mit_details: false });
  pruefe(sql(`select count(*) from calendar_events_private where source_id = '${Q}'`) === '0', '"Details nur fuer mich" aus: Titel sofort geloescht');
  r = await fn(A.tok, { aktion: 'ersetzen', source_id: Q, termine: termine.slice(0, 2) });
  pruefe(r.status === 200 && r.body.termine === 0 && r.body.bloecke === 2, 'ohne Details: nur Bloecke gespeichert');
  await rest(A.tok, 'PATCH', `calendar_sources?id=eq.${Q}&select=id`, { mit_details: true });
  await fn(A.tok, { aktion: 'ersetzen', source_id: Q, termine: termine.slice(0, 2) });
  await rpc(A.tok, 'kalender_einwilligung', { p_art: 'details_fuer_mich', p_erteilen: false });
  pruefe(sql(`select count(*) from calendar_events_private where user_id = '${A.id}'`) === '0' && sql(`select bool_or(mit_details) from calendar_sources where user_id = '${A.id}'`) === 'f',
    'Widerruf "Details": alle Titel geloescht, mit_details aus');
  r = await fn(A.tok, { aktion: 'ersetzen', source_id: Q, termine: termine.slice(0, 2) });
  pruefe(r.body.termine === 0, 'nach Widerruf keine Details mehr gespeichert');

  console.log('--- Vault und Loeschen');
  r = await rpc(SERVICE, 'kalender_quelle_secret_setzen', { p_source: Q, p_secret: 'https://example.invalid/test-' + LAUF });
  const sid = sql(`select secret_id from calendar_sources where id = '${Q}'`);
  pruefe(r.status < 300 && /^[0-9a-f-]{36}$/.test(sid) && sql(`select count(*) from vault.secrets where id = '${sid}'`) === '1', 'service_role legt Vault-Secret an, secret_id gesetzt');
  r = await rpc(SERVICE, 'kalender_quelle_secret_lesen', { p_source: Q });
  pruefe(r.body === 'https://example.invalid/test-' + LAUF, 'service_role liest das Secret');
  r = await rpc(A.tok, 'kalender_quelle_secret_lesen', { p_source: Q });
  pruefe(r.status >= 400, 'A kann das Secret nicht lesen');
  await rest(A.tok, 'POST', 'timetable_rules?select=id', { source_id: QS, wochentag: wtag, start_zeit: '13:00', end_zeit: '14:00', gueltig_von: sql('select current_date'), gueltig_bis: sql('select current_date + 7') });
  r = await rpc(A.tok, 'kalender_quelle_loesen', { p_source: Q });
  pruefe(r.status < 300 && sql(`select count(*) from calendar_sources where id = '${Q}'`) === '0' && sql(`select count(*) from busy_blocks where source_id = '${Q}'`) === '0'
    && sql(`select count(*) from calendar_events_private where source_id = '${Q}'`) === '0' && sql(`select count(*) from vault.secrets where id = '${sid}'`) === '0',
    'Quelle loesen: Quelle, Bloecke, Termine und Vault-Secret weg');
  r = await rpc(A.tok, 'kalender_quelle_loesen', { p_source: QS });
  pruefe(r.status < 300 && sql(`select count(*) from timetable_rules where source_id = '${QS}'`) === '0' && sql(`select count(*) from busy_blocks where source_id = '${QS}'`) === '0', 'Stundenplan loesen: Regeln und Bloecke weg');
  // Google mit Token: erst ueber die Edge Function (Revoke beim Anbieter), nicht direkt
  const QG = (await rest(A.tok, 'POST', 'calendar_sources?select=id', { art: 'google', bezeichnung: 'Google (Test)' })).body[0].id;
  await rpc(SERVICE, 'kalender_quelle_secret_setzen', { p_source: QG, p_secret: 'test-token-' + LAUF });
  const sidG = sql(`select secret_id from calendar_sources where id = '${QG}'`);
  r = await rpc(A.tok, 'kalender_quelle_loesen', { p_source: QG });
  const r4 = await rpc(A.tok, 'kalender_einwilligung', { p_art: 'import', p_erteilen: false });
  pruefe(/ueber_edge_function/.test(msg(r)) && /ueber_edge_function/.test(msg(r4)), 'Google mit Token: loesen/Widerruf nur ueber die Edge Function');

  console.log('--- Widerruf "import" und Grenze 10 Quellen (B)');
  await rpc(B.tok, 'kalender_einwilligung', { p_art: 'import', p_erteilen: true, p_ab16: true });
  for (let i = 0; i < 10; i++) await rest(B.tok, 'POST', 'calendar_sources?select=id', { art: 'ics_datei', bezeichnung: 'Quelle ' + i });
  r = await rest(B.tok, 'POST', 'calendar_sources?select=id', { art: 'ics_datei', bezeichnung: 'Quelle 11' });
  pruefe(/too_many/.test(msg(r)), 'hoechstens 10 Quellen');
  const QB = sql(`select id from calendar_sources where user_id = '${B.id}' limit 1`);
  await rest(B.tok, 'POST', 'busy_blocks?select=id', { source_id: QB, start_at: um(9), end_at: um(10) });
  await rpc(SERVICE, 'kalender_quelle_secret_setzen', { p_source: QB, p_secret: 'https://example.invalid/b-' + LAUF });
  const sidB = sql(`select secret_id from calendar_sources where id = '${QB}'`);
  r = await rpc(B.tok, 'kalender_einwilligung', { p_art: 'import', p_erteilen: false });
  pruefe(r.status === 200 && sql(`select count(*) from calendar_sources where user_id = '${B.id}'`) === '0' && sql(`select count(*) from busy_blocks where user_id = '${B.id}'`) === '0'
    && sql(`select count(*) from vault.secrets where id = '${sidB}'`) === '0', 'Widerruf "import": alle Quellen, Bloecke und Secrets von B weg');
  r = await rest(B.tok, 'GET', 'calendar_consents?select=art,widerrufen_am');
  pruefe(r.body.length === 1 && r.body[0].widerrufen_am, 'Einwilligung bleibt als widerrufen nachweisbar');

  console.log('--- CORS');
  const cors = async (url, origin, method = 'OPTIONS') => {
    const h = origin ? { Origin: origin } : {};
    const x = await fetch(url, method === 'OPTIONS' ? { method, headers: { ...h, 'Access-Control-Request-Method': 'POST' } }
      : { method, headers: { ...h, Authorization: 'Bearer ' + B.tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ aktion: 'liste', von: um(0), bis: um(0, 0, 1) }) });
    await x.text();
    return { status: x.status, acao: x.headers.get('access-control-allow-origin') };
  };
  let c = await cors(FN, TEST_ORIGIN);
  pruefe(c.status === 200 && c.acao === TEST_ORIGIN, 'Vorabfrage vom erlaubten Test-Ursprung: Allow-Origin genau dieser Ursprung');
  c = await cors(FN, TEST_ORIGIN, 'POST');
  pruefe(c.status === 200 && c.acao === TEST_ORIGIN, 'POST vom erlaubten Ursprung funktioniert');
  c = await cors(FN, 'https://boese.example');
  pruefe(c.status === 403 && c.acao === null, 'fremder Ursprung: 403, kein Allow-Origin');
  c = await cors(FN, 'https://boese.example', 'POST');
  pruefe(c.status === 403 && c.acao === null, 'POST von fremdem Ursprung abgelehnt (auch mit gueltigem JWT)');
  c = await cors(FN, null, 'POST');
  pruefe(c.status === 200 && c.acao === null, 'ohne Origin (Server-Aufruf): geht, keine CORS-Koepfe');
  c = await cors(FN2, 'https://skeison.de');
  const c2 = await cors(FN2, 'https://www.skeison.de'), c3 = await cors(FN2, TEST_ORIGIN), c4 = await cors(FN2, 'https://skeison.de.boese.example');
  pruefe(c.acao === 'https://skeison.de' && c2.acao === 'https://www.skeison.de', 'Standard ohne Variable: skeison.de und www.skeison.de erlaubt');
  pruefe(c3.status === 403 && c3.acao === null && c4.status === 403 && c4.acao === null, 'Standard ohne Variable: lokale und aehnlich klingende Ursprunge abgelehnt');

  console.log('--- Auskunft und Konto loeschen');
  r = await rpc(A.tok, 'kalender_meine_daten');
  pruefe(r.status === 200 && Array.isArray(r.body.quellen) && !JSON.stringify(r.body).includes('secret_id') && !JSON.stringify(r.body).includes(TITEL), 'kalender_meine_daten: Export ohne Titel und ohne secret_id');
  const del = await fetch(LOKAL + '/auth/v1/admin/users/' + A.id, { method: 'DELETE', headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE } });
  const reste = sql(`select (select count(*) from calendar_sources where user_id = '${A.id}') + (select count(*) from busy_blocks where user_id = '${A.id}')
    + (select count(*) from timetable_rules where user_id = '${A.id}') + (select count(*) from calendar_events_private where user_id = '${A.id}')
    + (select count(*) from calendar_consents where user_id = '${A.id}') + (select count(*) from calendar_group_visibility where user_id = '${A.id}')
    + (select count(*) from vault.secrets where id = '${sidG}')`);
  pruefe(del.ok && reste === '0', 'Konto loeschen (auth.admin): alle Kalenderdaten und das Google-Token im Vault weg');
} catch (e) {
  console.log('FEHLER Abbruch: ' + (e.stack || e)); fehler++;
} finally {
  for (const b of [BOX, BOX2]) try { docker(['rm', '-f', b]); } catch { /* schon weg */ }
  if (process.env.BEHALTEN) console.log('BEHALTEN: Konten t-' + LAUF + '-*@skeison.test bleiben stehen');
  else try { wegraeumen(); } catch (x) { console.log('FEHLER Aufraeumen: ' + x.message.split('\n')[0]); fehler++; }
  try { pruefe(sql(`select count(*) from vault.secrets where name like 'kalender_quelle_%' and not exists (select 1 from calendar_sources s where s.secret_id = vault.secrets.id)`) === '0', 'keine verwaisten Kalender-Secrets im Vault'); } catch { /* egal */ }
}
console.log(`${ok} ok, ${fehler} Fehler`);
console.log(fehler ? 'Kalender-Fundament: FEHLER' : 'Kalender-Fundament gegen lokale Supabase: alles ok');
process.exit(fehler ? 1 : 0);
