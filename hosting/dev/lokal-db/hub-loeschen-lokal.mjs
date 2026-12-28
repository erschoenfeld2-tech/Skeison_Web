// Konto-Loeschung (Edge Function wl-account, admin-delete) mit Hub-Dateien pruefen (NUR lokal).
//   node hub-loeschen-lokal.mjs <publishable-key>
// Voraussetzungen: 16_hub_werkstatt.sql eingespielt, "supabase functions serve" laeuft, eric@skeison.test ist Admin.
// Legt ein Wegwerf-Konto an, laedt Datei, Vorschau und Bild hoch, meldet in beide Richtungen und loescht das Konto.
import { execFileSync } from 'node:child_process';

const KEY = process.argv[2];
if (!KEY) { console.error('Aufruf: node hub-loeschen-lokal.mjs <key>'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321';
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8' }).trim();
let fehler = 0;
const pruefe = (c, msg, mehr) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg + (!c && mehr !== undefined ? '  -> ' + JSON.stringify(mehr).slice(0, 300) : '')); if (!c) fehler++; };

async function api(s, pfad, opts = {}) {
  const headers = { apikey: KEY, ...(s ? { Authorization: 'Bearer ' + s.access_token } : {}), ...(opts.headers || {}) };
  let body = opts.body;
  if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json); }
  const r = await fetch(LOKAL + pfad, { method: opts.method || (body ? 'POST' : 'GET'), headers, body });
  const t = await r.text(); let data = t; try { data = JSON.parse(t); } catch (e) {}
  return { status: r.status, ok: r.ok, data };
}
const anmelden = async (email, password) => (await api(null, '/auth/v1/token?grant_type=password', { json: { email, password } })).data;

// Wegwerf-Konto ueber dieselbe Anmeldung wie die Seite
const stempel = Date.now(), name = 'Weg' + String(stempel).slice(-6), email = `weg-${stempel}@skeison.test`, passwort = 'lokal-test-1';
let neu = await api(null, '/functions/v1/wl-signup', { json: { name, email, password: passwort } });
if (!neu.ok) throw new Error('wl-signup ' + neu.status + ' ' + JSON.stringify(neu.data));
const weg = await anmelden(email, passwort), eric = await anmelden('eric@skeison.test', passwort), dora = await anmelden('dora@skeison.test', passwort);
if (!weg.access_token) throw new Error('Anmeldung Wegwerf-Konto ' + JSON.stringify(weg));
const id = weg.user.id;

const hoch = (bucket, pfad, type) => api(weg, `/storage/v1/object/${bucket}/${pfad}`, { method: 'POST', body: Buffer.from('test'), headers: { 'Content-Type': type } });
const m1 = crypto.randomUUID(), m2 = crypto.randomUUID();
const a = await hoch('hub-modelle', `${id}/${m1}.stl`, 'model/stl');
const b = await hoch('hub-vorschau', `${id}/${m1}.hv`, 'application/octet-stream');
const c = await hoch('hub-vorschau', `${id}/${m2}.jpg`, 'image/jpeg');
// verwaiste Datei ohne Zeile (abgebrochenes Hochladen)
const d = await hoch('hub-modelle', `${id}/${crypto.randomUUID()}.3mf`, 'model/3mf');
const z1 = await api(weg, '/rest/v1/hub_modell', { json: { id: m1, titel: 'Wegwerf Datei', datei: `${id}/${m1}.stl`, vorschau: `${id}/${m1}.hv`, download: true } });
const z2 = await api(weg, '/rest/v1/hub_modell', { json: { id: m2, titel: 'Wegwerf Link', url: 'https://www.printables.com/model/1', bild: `${id}/${m2}.jpg` } });
const w = await api(weg, '/rest/v1/hub_werkstatt', { json: { owner: id, spruch: 'bald weg' } });
pruefe([a, b, c, d, z1, z2, w].every(x => x.ok), 'Wegwerf-Konto hat Dateien und Zeilen', [a, b, c, d, z1, z2, w].map(x => x.status));
// Meldungen: andere melden sein Modell, er meldet ein fremdes
const fremd = sql(`select id from public.hub_modell where owner <> '${id}' and not ausgeblendet limit 1`);
pruefe((await api(dora, '/rest/v1/rpc/hub_melden', { json: { p_modell: m1, p_grund: 'Test' } })).ok, 'fremde Meldung auf sein Modell');
if (fremd) pruefe((await api(weg, '/rest/v1/rpc/hub_melden', { json: { p_modell: fremd, p_grund: 'Test von Wegwerf' } })).ok, 'seine Meldung auf ein fremdes Modell');

const stand = () => ({
  dateien: +sql(`select count(*) from storage.objects where name like '${id}/%'`),
  modelle: +sql(`select count(*) from public.hub_modell where owner='${id}'`),
  werkstatt: +sql(`select count(*) from public.hub_werkstatt where owner='${id}'`),
  meldungen: +sql(`select count(*) from public.hub_meldung where melder='${id}' or modell_id in ('${m1}','${m2}')`),
  konto: +sql(`select (select count(*) from auth.users where id='${id}') + (select count(*) from public.wl_profiles where id='${id}')`),
});
const vorher = stand();
console.log('      vorher :', JSON.stringify(vorher));
const fremdeVorher = sql(`select count(*) from storage.objects where bucket_id like 'hub-%' and name not like '${id}/%'`);

const fremder = await api(dora, '/functions/v1/wl-account', { json: { action: 'admin-delete', user_id: id } });
pruefe(fremder.status === 403 && stand().dateien === vorher.dateien, 'ohne Admin-Recht kein Loeschen', fremder.data);
const weg_ = await api(eric, '/functions/v1/wl-account', { json: { action: 'admin-delete', user_id: id } });
pruefe(weg_.ok, 'Admin loescht das Konto', weg_.data);
const nachher = stand();
console.log('      nachher:', JSON.stringify(nachher));
pruefe(Object.values(nachher).every(n => n === 0), 'alle Dateien, Zeilen, Meldungen und das Konto sind weg', nachher);
pruefe(sql(`select count(*) from storage.objects where bucket_id like 'hub-%' and name not like '${id}/%'`) === fremdeVorher, 'Dateien anderer bleiben');
if (fremd) pruefe(sql(`select count(*) from public.hub_modell where id='${fremd}'`) === '1', 'fremdes Modell bleibt');

console.log(fehler ? `\n${fehler} FEHLER` : '\nalles ok');
process.exit(fehler ? 1 : 0);
