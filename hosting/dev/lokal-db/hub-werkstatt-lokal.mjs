// Neuen Hub gegen die LOKALE Supabase pruefen (NUR lokal): Rechte auf Dateien, hub_list-Angaben, Oberflaeche, Screenshots.
//   node hub-werkstatt-lokal.mjs <publishable-key> [bilder-ordner] [port]
// Voraussetzungen: lokale Supabase mit supabase/15_ und 16_hub_werkstatt.sql, Testdaten aus testdaten.sql bzw. die
// Promo-Konten, Edge Functions lokal (supabase functions serve), playwright-core aus hosting/test, Microsoft Edge.
// Setzt Beispieldaten (Werkstaetten, Errungenschaften, Rueckblicke) und laesst sie zum Ansehen stehen.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
let chromium;
for (const p of [path.join(HIER, '../../test/package.json'), path.join(HIER, '../../../../../repo/hosting/test/package.json')]) {
  try { ({ chromium } = createRequire(p)('playwright-core')); break; } catch (e) { /* naechster Ort */ }
}
if (!chromium) throw new Error('playwright-core fehlt');
const M = require(path.join(HIER, '../../../site/hub/modell3d.js'));

const KEY = process.argv[2], BILDER = process.argv[3], PORT = +(process.argv[4] || 5690);
if (!KEY) { console.error('Aufruf: node hub-werkstatt-lokal.mjs <key> [bilder-ordner] [port]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co';
const SITE = path.join(HIER, '../../../site');
const sql = q => execFileSync('docker', ['exec', '-i', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8' }).trim();
let fehler = 0;
const pruefe = (c, msg, mehr) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg + (!c && mehr !== undefined ? '  -> ' + JSON.stringify(mehr).slice(0, 300) : '')); if (!c) fehler++; };

// ---------------------------------------------------------------- Seite ausliefern
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const srv = http.createServer((req, res) => {
  let f = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  const ext = path.extname(f);
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  if (ext === '.js' || ext === '.html') return res.end(fs.readFileSync(f, 'utf8').split(ECHT).join(LOKAL).replace(/KEY = 'sb_publishable_[^']+'/, `KEY = '${KEY}'`));
  fs.createReadStream(f).pipe(res);
}).listen(PORT, '127.0.0.1');
const BASIS = `http://localhost:${PORT}/hub/`;

// ---------------------------------------------------------------- Konten und Aufrufe wie im Browser
async function anmelden(email) {
  const r = await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'lokal-test-1' }) });
  const d = await r.json();
  if (!d.access_token) throw new Error('Anmeldung ' + email + ' ' + JSON.stringify(d));
  return d;
}
async function api(s, pfad, opts = {}) {
  const headers = { apikey: KEY, ...(s ? { Authorization: 'Bearer ' + s.access_token } : {}), ...(opts.headers || {}) };
  let body = opts.body;
  if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json); }
  const r = await fetch(LOKAL + pfad, { method: opts.method || (body ? 'POST' : 'GET'), headers, body });
  const t = await r.text(); let data = t; try { data = JSON.parse(t); } catch (e) {}
  return { status: r.status, ok: r.ok, data };
}
const rpc = (s, fn, args) => api(s, '/rest/v1/rpc/' + fn, { json: args || {} });
const hoch = (s, bucket, pfad, buf, type) => api(s, `/storage/v1/object/${bucket}/${pfad}`, { method: 'POST', body: buf, headers: { 'Content-Type': type } });
const laden = (s, bucket, pfad) => api(s, `/storage/v1/object/authenticated/${bucket}/${pfad}`);
const oeffentlich = (bucket, pfad) => api(null, `/storage/v1/object/public/${bucket}/${pfad}`);

// ---------------------------------------------------------------- Beispielmodelle
function kaesten(liste) {
  const t = [];
  for (const [x, y, z, w, h, d] of liste) {
    const v = [[x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z], [x, y, z + d], [x + w, y, z + d], [x + w, y + h, z + d], [x, y + h, z + d]];
    for (const f of [[4, 5, 6, 7], [1, 0, 3, 2], [5, 1, 2, 6], [0, 4, 7, 3], [7, 6, 2, 3], [0, 1, 5, 4]]) t.push([v[f[0]], v[f[1]], v[f[2]]], [v[f[0]], v[f[2]], v[f[3]]]);
  }
  return t;
}
function alsStl(t) {
  const b = Buffer.alloc(84 + t.length * 50); b.writeUInt32LE(t.length, 80);
  t.forEach((tri, i) => tri.flat().forEach((n, k) => b.writeFloatLE(n, 84 + i * 50 + 12 + k * 4)));
  return b;
}
// Regal (X = breit, Y = tief, Z = hoch), Rueckwand hinten
const regal = [[0, 30, 0, 160, 3, 90], [0, 0, 0, 160, 33, 3], [0, 0, 87, 160, 33, 3], [0, 0, 0, 3, 33, 90], [52, 0, 0, 3, 33, 90], [105, 0, 0, 3, 33, 90], [157, 0, 0, 3, 33, 90], [10, 4, 3, 34, 22, 26], [66, 6, 3, 28, 20, 44]];
const figur = [[0, 0, 0, 60, 60, 8], [18, 18, 8, 24, 24, 40], [8, 22, 34, 44, 16, 10], [14, 14, 48, 32, 32, 30], [20, 10, 66, 8, 6, 8], [34, 10, 66, 8, 6, 8]];
function alsDreimf(t) {
  const xml = '<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices>' +
    t.flat().map(v => `<vertex x="${v[0]}" y="${v[1]}" z="${v[2]}"/>`).join('') + '</vertices><triangles>' +
    t.map((_, i) => `<triangle v1="${i * 3}" v2="${i * 3 + 1}" v3="${i * 3 + 2}"/>`).join('') + '</triangles></mesh></object></resources><build><item objectid="1"/></build></model>';
  const name = Buffer.from('3D/3dmodel.model'), roh = Buffer.from(xml), zip = zlib.deflateRawSync(roh), crc = zlib.crc32(roh);
  const lok = Buffer.alloc(30); lok.writeUInt32LE(0x04034b50, 0); lok.writeUInt16LE(20, 4); lok.writeUInt16LE(8, 8); lok.writeUInt32LE(crc, 14); lok.writeUInt32LE(zip.length, 18); lok.writeUInt32LE(roh.length, 22); lok.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(zip.length, 20); cen.writeUInt32LE(roh.length, 24); cen.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + zip.length, 16);
  return Buffer.concat([lok, name, zip, cen, name, end]);
}
const ab = buf => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

const eric = await anmelden('eric@skeison.test'), finn = await anmelden('finn@skeison.test'), dora = await anmelden('dora@skeison.test');
const uid = s => s.user.id;

// Ausgangslage: Werkstaetten leeren (Dateien ueber die Storage-API mit dem jeweiligen Konto)
for (const s of [eric, finn, dora]) {
  for (const b of ['hub-modelle', 'hub-vorschau']) {
    const namen = sql(`select name from storage.objects where bucket_id='${b}' and name like '${uid(s)}/%'`).split('\n').filter(Boolean);
    if (namen.length) await api(s, '/storage/v1/object/' + b, { method: 'DELETE', json: { prefixes: namen } });
  }
}
sql(`delete from public.hub_modell; delete from public.hub_werkstatt;`);

// ---------------------------------------------------------------- 1) Anlegen
async function modell(s, titel, typ, buf, extra = {}) {
  const id = crypto.randomUUID(), datei = `${uid(s)}/${id}.${typ}`, vorschau = `${uid(s)}/${id}.hv`;
  const v = Buffer.from(M.vereinfache(M.stl(ab(typ === 'stl' ? buf : alsStl(extra.tris)))));
  delete extra.tris;
  const a = await hoch(s, 'hub-modelle', datei, buf, 'model/' + typ);
  const b = await hoch(s, 'hub-vorschau', vorschau, v, 'application/octet-stream');
  const c = await api(s, '/rest/v1/hub_modell', { json: { id, titel, datei, vorschau, ...extra } });
  if (!a.ok || !b.ok || !c.ok) throw new Error('anlegen ' + JSON.stringify([a.data, b.data, c.data]));
  return { id, datei, vorschau };
}
const stlRegal = alsStl(kaesten(regal));
const frei = await modell(eric, 'Setzkasten fürs Regal', 'stl', stlRegal, { eigenes: true, download: true, url: 'https://www.printables.com/model/1967469-holy_spender' });
const zu = await modell(finn, 'Werkbank-Halter', 'stl', alsStl(kaesten(figur)), { eigenes: true, download: false });
const mf = await modell(dora, 'Kleine Figur', '3mf', alsDreimf(kaesten(figur)), { tris: kaesten(figur), eigenes: false, download: true });
const link = await api(finn, '/rest/v1/hub_modell', { json: { titel: 'Kabelclip (nur Link)', url: 'https://makerworld.com/de/models/1', eigenes: false } });
pruefe(link.ok, 'Eintrag nur mit Link', link.data);
const w = await api(eric, '/rest/v1/hub_werkstatt', { json: { owner: uid(eric), spruch: 'Druckt, was im Haushalt fehlt', links: ['https://www.printables.com/@Eric_5883031'] } });
pruefe(w.ok, 'Werkstatt mit Spruch und Link', w.data);

// ---------------------------------------------------------------- 2) Rechte auf Dateien
pruefe((await laden(eric, 'hub-modelle', frei.datei)).ok, 'Besitzer laedt eigene Datei');
pruefe((await laden(finn, 'hub-modelle', frei.datei)).ok, 'angemeldet + Haken: darf laden');
pruefe(!(await laden(dora, 'hub-modelle', zu.datei)).ok, 'angemeldet ohne Haken: kein Laden');
pruefe((await laden(eric, 'hub-modelle', zu.datei)).ok, 'Admin darf laden (zum Pruefen)');
pruefe(!(await laden(null, 'hub-modelle', frei.datei)).ok, 'anonym: kein Laden, auch mit Haken');
pruefe(!(await oeffentlich('hub-modelle', frei.datei)).ok, 'keine oeffentliche Adresse fuer Modelle');
pruefe(!(await oeffentlich('hub-vorschau', frei.vorschau)).ok, 'keine oeffentliche Adresse fuer Vorschauen');
const sign = s => api(s, `/storage/v1/object/sign/hub-modelle/${zu.datei}`, { json: { expiresIn: 60 } });
pruefe(!(await sign(dora)).ok, 'keine signierte Adresse ohne Haken (angemeldet)');
pruefe(!(await sign(null)).ok, 'keine signierte Adresse anonym');
const kopie = await api(dora, '/storage/v1/object/copy', { json: { bucketId: 'hub-modelle', sourceKey: zu.datei, destinationKey: `${uid(dora)}/${crypto.randomUUID()}.stl` } });
pruefe(!kopie.ok, 'fremde Datei nicht in eigenen Ordner kopierbar', kopie.data);
const liste = s => api(s, '/storage/v1/object/list/hub-modelle', { json: { prefix: uid(finn), limit: 100 } });
pruefe((await liste(dora)).data.length === 0, 'fremder Ordner ohne Haken: nichts aufgelistet');
pruefe((await liste(null)).data.length === 0 || !(await liste(null)).ok, 'anonym: nichts aufgelistet');
pruefe((await laden(null, 'hub-vorschau', zu.vorschau)).ok, 'anonym sieht die Vorschau');
pruefe(!(await hoch(dora, 'hub-modelle', `${uid(finn)}/${crypto.randomUUID()}.stl`, stlRegal, 'model/stl')).ok, 'nicht in fremden Ordner hochladen');
pruefe(!(await hoch(null, 'hub-modelle', `${uid(finn)}/${crypto.randomUUID()}.stl`, stlRegal, 'model/stl')).ok, 'anonym nicht hochladen');
const ueber = await hoch(finn, 'hub-modelle', zu.datei, stlRegal, 'model/stl');
pruefe(!ueber.ok, 'hochgeladene Datei nicht ueberschreibbar');
await api(dora, '/storage/v1/object/hub-modelle', { method: 'DELETE', json: { prefixes: [zu.datei] } });
pruefe((await laden(finn, 'hub-modelle', zu.datei)).ok, 'Fremde koennen nicht loeschen');
pruefe(!(await hoch(dora, 'hub-modelle', `${uid(dora)}/${crypto.randomUUID()}.stl`, Buffer.alloc(21 * 1024 * 1024), 'model/stl')).ok, 'ueber 20 MB abgelehnt');

// Zeilen: keine fremden Pfade, keine fremden Zeilen, "ausgeblendet" nicht selbst setzen
const klau = await api(dora, '/rest/v1/hub_modell', { json: { titel: 'klau', datei: zu.datei, vorschau: zu.vorschau, download: true } });
pruefe(!klau.ok, 'fremde Datei nicht als eigenes Modell eintragbar', klau.data);
await api(dora, `/rest/v1/hub_modell?id=eq.${zu.id}`, { method: 'PATCH', json: { download: true } });
pruefe(sql(`select download from hub_modell where id='${zu.id}'`) === 'f', 'fremden Haken nicht aenderbar');
const selbst = await api(finn, `/rest/v1/hub_modell?id=eq.${zu.id}`, { method: 'PATCH', json: { ausgeblendet: false } });
pruefe(!selbst.ok, '"ausgeblendet" nicht selbst setzbar', selbst.data);
pruefe(!(await api(finn, `/rest/v1/hub_modell?id=eq.${zu.id}`, { method: 'PATCH', json: { datei: null } })).ok, 'Datei-Pfad nicht aenderbar');
pruefe(!(await api(null, '/rest/v1/hub_modell?select=*')).ok, 'anonym liest die Tabelle nicht');
pruefe((await api(dora, `/rest/v1/hub_modell?owner=eq.${uid(finn)}&select=*`)).data.length === 0, 'fremde Zeilen nicht direkt lesbar');
for (const url of ['https://boese.example/model/1', 'http://www.printables.com/model/1', 'https://printables.com.boese.example/x', 'javascript:alert(1)']) {
  pruefe(!(await api(dora, '/rest/v1/hub_modell', { json: { titel: 'x', url } })).ok, 'Link abgelehnt: ' + url);
}
pruefe(!(await api(dora, '/rest/v1/hub_modell', { json: { titel: 'x', url: 'https://www.printables.com/model/1', bild_url: 'https://boese.example/pixel.png' } })).ok, 'fremder Bildserver abgelehnt');
pruefe(!(await api(dora, '/rest/v1/hub_werkstatt', { json: { owner: uid(dora), links: ['https://boese.example/'] } })).ok, 'fremder Profillink abgelehnt');

// Liste ohne Anmeldung: kein Dateipfad
let l = (await rpc(null, 'hub_werkstaetten')).data;
const alle = () => l.flatMap(p => p.modelle);
pruefe(Array.isArray(l) && alle().length === 4, 'anonym sieht 4 Modelle', l);
pruefe(alle().every(m => m.datei === null && m.meldungen === null), 'anonym: keine Dateipfade, keine Meldungen');
l = (await rpc(dora, 'hub_werkstaetten')).data;
pruefe(alle().find(m => m.id === zu.id).datei === null && alle().find(m => m.id === frei.id).datei === frei.datei, 'angemeldet: Pfad nur mit Haken');

// Melden und Ausblenden
pruefe((await rpc(dora, 'hub_melden', { p_modell: frei.id, p_grund: 'Testmeldung' })).ok, 'melden');
pruefe(!(await rpc(null, 'hub_melden', { p_modell: frei.id })).ok, 'anonym nicht melden');
pruefe(!(await rpc(dora, 'hub_admin_ausblenden', { p_modell: frei.id, p_aus: true })).ok, 'ausblenden nur Admin');
pruefe((await rpc(eric, 'hub_admin_ausblenden', { p_modell: mf.id, p_aus: true })).ok, 'Admin blendet aus');
pruefe(!(await laden(finn, 'hub-modelle', mf.datei)).ok && !(await laden(null, 'hub-vorschau', mf.vorschau)).ok, 'ausgeblendet: weder Datei noch Vorschau');
l = (await rpc(null, 'hub_werkstaetten')).data;
pruefe(!alle().some(m => m.id === mf.id), 'ausgeblendet: nicht in der Liste');
l = (await rpc(dora, 'hub_werkstaetten')).data;
pruefe(alle().find(m => m.id === mf.id)?.ausgeblendet === true, 'Besitzer sieht den Hinweis');
await rpc(eric, 'hub_admin_ausblenden', { p_modell: mf.id, p_aus: false });
l = (await rpc(eric, 'hub_werkstaetten')).data;
pruefe(alle().find(m => m.id === frei.id).meldungen.length === 0 || alle().find(m => m.id === frei.id).meldungen[0] === 'Testmeldung', 'Admin sieht Meldungen');

// Grenze: 10 Dateien je Person
let ok = 1;
for (let i = 0; i < 11; i++) { const r = await hoch(finn, 'hub-modelle', `${uid(finn)}/${crypto.randomUUID()}.stl`, stlRegal, 'model/stl'); if (r.ok) ok++; }
pruefe(ok === 10, 'hoechstens 10 Dateien je Person', ok);
const rest = sql(`select name from storage.objects where bucket_id='hub-modelle' and name like '${uid(finn)}/%' and name <> '${zu.datei}'`).split('\n').filter(Boolean);
await api(finn, '/storage/v1/object/hub-modelle', { method: 'DELETE', json: { prefixes: rest } });

// ---------------------------------------------------------------- 3) hub_list: Zusatzangaben, ausgeblendete Spiele, private Reiter
const id = n => `(select id from public.wl_profiles where name='${n}' order by created_at limit 1)`;
const fav = sql(`select appid||'|'||name from gp_steam_favs where owner=${id('Mia')} order by sort, appid limit 2`).split('\n').map(x => x.split('|'));
const ach = (game, list) => JSON.stringify({ game, total: 50, done: 31, list }).replace(/'/g, "''");
sql(`delete from gp_cache where owner=${id('Mia')} and kind like 'ach:%';
  delete from gp_custom_games where owner=${id('Mia')} and name like 'Hubtest%';
  insert into gp_cache (owner, kind, data) values
   (${id('Mia')}, 'ach:${fav[0][0]}', '${ach(fav[0][1], [{ n: 'Gipfelstürmer', p: 1.2, done: true }, { n: 'Letzter Hafen', p: 3.8, done: true }, { n: 'Nie geschafft', p: 0.1, done: false }, { n: 'Häufig', p: 80, done: true }])}'),
   (${id('Mia')}, 'ach:${fav[1][0]}', '${ach(fav[1][1], [{ n: 'Knollenkaiser', p: 4.1, done: true }])}'),
   (${id('Mia')}, 'ach:424242', '${ach('Geheimspiel', [{ n: 'Darf nicht erscheinen', p: 0.01, done: true }])}');
  insert into gp_custom_games (owner, name, appid, audience) values (${id('Mia')}, 'Hubtest geheim', 424242, 'me');`);
const mia = async () => (await rpc(null, 'hub_list')).data.find(p => p.name === 'Mia');
let m = await mia();
pruefe(m && m.since && m.oft && m.erfolge.length === 3 && m.erfolge[0].n === 'Gipfelstürmer', 'hub_list: im Hub seit, oft, 3 seltenste', m);
pruefe(!('dabei' in m) && !/created_at/.test(JSON.stringify(m)), 'hub_list nennt das Kontodatum nicht', m);
pruefe(!m.erfolge.some(e => /nicht erscheinen|Nie geschafft/.test(e.n)), 'privater Reiter und nicht Erreichtes fehlen');
const layout = sql(`select coalesce(layout,'{}'::jsonb) from gp_profiles where id=${id('Mia')}`);
const oft = m.oft.name;
sql(`update gp_profiles set layout = coalesce(layout,'{}'::jsonb) || jsonb_build_object('ohne', jsonb_build_array(
  jsonb_build_object('k','s${fav[0][0]}','n','${fav[0][1].replace(/'/g, "''")}','w','a'), jsonb_build_object('k','n','n','${oft.replace(/'/g, "''")}','w','a'))) where id=${id('Mia')}`);
m = await mia();
pruefe(!JSON.stringify([m.games, m.erfolge, m.oft]).includes(fav[0][1]) && m.oft?.name !== oft, 'ausgeblendete Spiele erscheinen nirgends', m);
sql(`update gp_profiles set layout = '${layout.replace(/'/g, "''")}'::jsonb where id=${id('Mia')}`);
const oftId = sql(`select e->>'appid' from gp_cache c, jsonb_array_elements(c.data->'library') e where c.owner=${id('Mia')} and c.kind='steam' and e->>'name'='${oft.replace(/'/g, "''")}' limit 1`);
sql(`insert into public.gp_custom_games (owner, name, appid, audience) values (${id('Mia')}, 'Hubtest oft', ${oftId}, 'me')`);
pruefe((await mia()).oft?.name !== oft, '"oft" zeigt kein Spiel mit privatem Reiter');
sql(`delete from public.gp_custom_games where owner=${id('Mia')} and name='Hubtest oft'`);
sql(`update gp_profiles set audience = audience || '{"steam":"friends"}' where id=${id('Mia')}`);
m = await mia();
pruefe(m.erfolge.length === 0 && m.oft === null, 'Steam nicht oeffentlich: keine Spiele-Angaben', m);
sql(`update gp_profiles set audience = audience || '{"steam":"public"}' where id=${id('Mia')}`);

// Rueckblicke fuer den Recap (eigene, Finn) und freigegeben (Mia fuer Freunde)
sql(`delete from rb_rueckblick where user_id=${id('Finn')} and jahr between 2022 and 2026;
  insert into rb_rueckblick (user_id, dienst, jahr) select ${id('Finn')}, 'steam', j from generate_series(2022,2026) j;
  insert into rb_eintrag (rueckblick_id, art, rang, name, wert) select id, 'spiel', 1,
    (array['Sternenhafen','Sternenhafen','Nebelwald','Nebelwald','Kartoffelfarm'])[jahr-2021], (array['210','340','285','412','468'])[jahr-2021]||' Std.'
    from rb_rueckblick where user_id=${id('Finn')} and jahr between 2022 and 2026;`);

// ---------------------------------------------------------------- 4) Funktion hub-link-preview
const prev = url => api(dora, '/functions/v1/hub-link-preview', { json: { url } });
const mw = await prev('https://makerworld.com/de/models/1');
pruefe(mw.ok && mw.data.manuell === true, 'MakerWorld: ohne Abruf, Handeingabe', mw.data);
pruefe((await prev('https://boese.example/x')).status === 400, 'fremde Seite abgelehnt');
pruefe((await prev('https://127.0.0.1/x')).status === 400, 'private Adresse abgelehnt');
pruefe((await api(null, '/functions/v1/hub-link-preview', { json: { url: 'https://www.printables.com/model/1' } })).status === 401, 'Linkpruefung nur angemeldet');
const pr = await prev('https://www.printables.com/model/3161-3d-benchy');
console.log('      Printables-Abruf:', JSON.stringify(pr.data));
const tv = await prev('https://www.thingiverse.com/thing:763622');
console.log('      Thingiverse-Abruf:', JSON.stringify(tv.data));

// ---------------------------------------------------------------- 5) Oberflaeche
const bild = async (p, n, voll) => { if (BILDER) await p.screenshot({ path: path.join(BILDER, n + '.png'), fullPage: !!voll }); };
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] });
const pfehler = [];
async function seite(s, opts = {}) {
  const ctx = await browser.newContext({ locale: 'de-DE', colorScheme: 'dark', viewport: { width: 1280, height: 860 }, ...opts });
  await ctx.route(u => !(u.href.startsWith(`http://localhost:${PORT}`) || u.href.startsWith(LOKAL) || u.protocol === 'blob:' || u.protocol === 'data:'), r => r.abort());
  await ctx.addInitScript(([s]) => {
    localStorage.setItem('skeison-tour', '2026-12-hub2');
    setInterval(() => document.querySelectorAll('dialog.sks-ask[open]').forEach(d => d.close()), 100);
    if (s) localStorage.setItem('wl-session', JSON.stringify({ access: s.access_token, refresh: s.refresh_token, exp: Date.now() + 3500e3, user: { id: s.user.id, email: s.user.email } }));
  }, [s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => pfehler.push(e.message));
  p.on('console', c => { if (c.type() === 'error' && /Content Security|Refused/.test(c.text())) pfehler.push(c.text()); });
  return p;
}
const durchscrollen = async p => { for (let i = 0; i < 40; i++) { await p.mouse.wheel(0, 500); await p.waitForTimeout(60); } await p.waitForTimeout(1500); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300); };
const breit = p => p.evaluate(b => document.documentElement.scrollWidth - b, p.viewportSize().width);
try {
  let p = await seite(finn);
  await p.goto(BASIS);
  await p.waitForSelector('.prow');
  await durchscrollen(p);
  pruefe(await p.$$eval('.prow .recap .jahre li', x => x.length) >= 5, 'Recap mit Balken (eigene Rueckblicke)');
  pruefe(await p.$$eval('.prow .pc .av', x => x.length) === 0, 'Karte ohne Profilbild');
  pruefe(await breit(p) <= 0, 'Desktop: kein seitliches Scrollen', await breit(p));
  await bild(p, '01-gaming-desktop', true);
  await p.click('[data-pf="0"]'); await p.waitForSelector('#pfDlg[open]');
  await bild(p, '02-ganzes-profil');
  await p.keyboard.press('Escape');

  p = await seite(null);
  await p.goto(BASIS);
  await p.waitForSelector('.prow'); await durchscrollen(p);
  pruefe(await p.$$eval('.recap h3', x => x.length) === 0, 'anonym: kein Recap');
  await p.click('#tab-d');
  await p.waitForSelector('.mod'); await p.waitForSelector('canvas.m3d[data-bereit]', { timeout: 15000 });
  await p.waitForTimeout(800);
  await bild(p, '03-3d-anonym', true);
  pruefe(await p.isHidden('#neuModell') && !(await p.$('[data-act="laden"]')), 'anonym: kein Hinzufuegen, kein Download');

  p = await seite(eric, { acceptDownloads: true });
  await p.goto(BASIS + '#3d');
  await p.waitForSelector('canvas.m3d[data-bereit]', { timeout: 15000 });
  const c = p.locator(`[data-id="${frei.id}"] canvas`);
  await c.scrollIntoViewIfNeeded(); await p.waitForTimeout(600);
  const pixel = () => c.evaluate(e => e.toDataURL());
  const leer = await c.evaluate(e => e.getContext('2d').getImageData(0, 0, e.width, e.height).data.some((v, i) => i % 4 === 3 && v > 0));
  pruefe(leer, 'Modell wird gezeichnet');
  const a1 = await pixel(); await p.waitForTimeout(2200); const a2 = await pixel();
  pruefe(a1 !== a2, 'Modell dreht sich von selbst');
  await c.focus(); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150);
  pruefe((await pixel()) !== a2, 'Drehen mit Pfeiltaste');
  await bild(p, '04-3d-angemeldet');
  for (const x of [zu, mf, frei]) {
    const k = p.locator('[data-id="' + x.id + '"] canvas'); await k.scrollIntoViewIfNeeded(); await p.waitForTimeout(900);
    pruefe(await k.evaluate(e => e.getContext('2d').getImageData(0, 0, e.width, e.height).data.some((v, i) => i % 4 === 3 && v > 0)), 'gezeichnet nach Hinscrollen (' + x.datei.split('.')[1] + ')');
    if (x === mf) await bild(p, '04b-3d-3mf');
  }
  await c.scrollIntoViewIfNeeded(); await p.waitForTimeout(600);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click(`[data-id="${frei.id}"] [data-act="laden"]`)]);
  pruefe(fs.readFileSync(await dl.path()).equals(stlRegal), 'Download liefert die Originaldatei');

  // Hinzufuegen im Fenster: 3MF hochladen
  const tmp = path.join(fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'hubm-')), 'Probe_Teil.3mf');
  fs.writeFileSync(tmp, alsDreimf(kaesten(figur)));
  await p.click('#neuModell'); await p.waitForSelector('#mDlg[open]');
  await p.setInputFiles('#fDatei', tmp);
  await p.check('#fEigen');
  await bild(p, '05-hinzufuegen');
  await p.click('#fOk');
  await p.waitForSelector('#mDlg', { state: 'hidden', timeout: 20000 }).catch(async () => pruefe(false, 'Fenster schliesst nach dem Hinzufuegen', await p.textContent('#mBody')));
  await p.waitForTimeout(800);
  const neu = sql(`select id||'|'||download||'|'||eigenes from hub_modell where titel='Probe Teil'`);
  pruefe(/\|false\|true$/.test(neu), '3MF hochgeladen, Download standardmaessig aus', neu);
  await p.click(`[data-id="${neu.split('|')[0]}"] [data-act="loeschen"]`); await p.click('#fOk'); await p.waitForTimeout(1200);
  pruefe(sql(`select count(*) from storage.objects where name like '%/${neu.split('|')[0]}.%'`) === '0', 'Loeschen entfernt Zeile und Dateien');

  // Handy und hell
  for (const [name, opts] of [['handy', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }], ['schmal', { viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true }]]) {
    p = await seite(finn, opts);
    await p.goto(BASIS); await p.waitForSelector('.prow'); await durchscrollen(p);
    pruefe(await breit(p) <= 0, name + ' Gaming: kein seitliches Scrollen', await breit(p));
    await bild(p, '06-gaming-' + name, name === 'handy');
    await p.click('#tab-d'); await p.locator('canvas.m3d').first().scrollIntoViewIfNeeded(); await p.waitForSelector('canvas.m3d[data-bereit]', { timeout: 15000 }); await p.waitForTimeout(700); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
    pruefe(await breit(p) <= 0, name + ' 3D: kein seitliches Scrollen', await breit(p));
    await bild(p, '07-3d-' + name, name === 'handy');
  }
  p = await seite(eric, { colorScheme: 'light' });
  await p.addInitScript(() => localStorage.setItem('wl-mode', 'light'));
  await p.goto(BASIS); await p.waitForSelector('.prow');
  await p.evaluate(() => { document.documentElement.dataset.mode = 'light'; }); await durchscrollen(p);
  await bild(p, '08-gaming-hell', true);
  await p.click('#tab-d'); await p.waitForSelector('canvas.m3d[data-bereit]', { timeout: 15000 }).catch(async e => { console.log('DEBUG', name, pfehler, await p.evaluate(() => [location.hash, scrollY, document.getElementById('teil-d').hidden, [...document.querySelectorAll('[data-pfad]')].map(c => [c.tagName, c.dataset.bereit, Math.round(c.getBoundingClientRect().top), c.clientHeight])])); console.log(await p.$eval('#werkstaetten', x => x.innerHTML.slice(0, 900))); throw e; }); await p.waitForTimeout(700);
  await bild(p, '09-3d-hell');

  p = await seite(null, { reducedMotion: 'reduce' });
  await p.goto(BASIS); await p.waitForSelector('.prow');
  pruefe(await p.$$eval('.prow .pc', x => x.every(e => getComputedStyle(e).opacity === '1')), 'weniger Bewegung: alles sofort sichtbar');
  pruefe(pfehler.length === 0, 'keine Skript- oder CSP-Fehler', pfehler);
} finally {
  await browser.close();
  srv.close();
}
console.log(fehler ? `\n${fehler} FEHLER` : '\nalles ok');
process.exit(fehler ? 1 : 0);
