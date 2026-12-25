// Konto loeschen (Edge Function wl-account, action admin-delete) nimmt die Kartenfotos aus Skeison Games mit:
// Bucket sc-photos, Ordner <konto-id>/. Laeuft gegen die lokale Supabase, die Function in einem eigenen, voruebergehenden
// Container. Legt zwei Wegwerf-Konten an (Admin und Opfer, Adressen konto-*-<zeit>@skeison.test) und raeumt sie wieder weg.
// Prueft:
//   - ohne Admin-Recht: abgelehnt, Fotos bleiben
//   - als Admin: Konto weg, alle Fotos im Ordner des Kontos weg (auch mehr als eine Seite nicht noetig, aber mehrere Dateien)
//   - Fotos anderer Konten bleiben
//   - Profilbild, Rueckblick-Bilder (auch in Unterordnern) und geschriebenes Feedback gehen mit, fremde bleiben
// Aufruf: node konto-loeschen-lokal.mjs <publishable-key> [edge.env]   (edge.env wie fuer die Testumgebung:
// SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const KEY = process.argv[2], ENV = process.argv[3] || path.join(HIER, '../../../../testumgebung-games/edge.env');
if (!KEY || !fs.existsSync(ENV)) { console.error('Aufruf: node konto-loeschen-lokal.mjs <publishable-key> [edge.env]'); process.exit(2); }
const LOKAL = 'http://127.0.0.1:54321', FN_PORT = 54396, FN = `http://127.0.0.1:${FN_PORT}/`, BOX = 'wl-account-test';
const SERVICE = (fs.readFileSync(ENV, 'utf8').match(/^SUPABASE_SERVICE_ROLE_KEY=(.+)$/m) || [])[1]?.trim();
if (!SERVICE) { console.error('SUPABASE_SERVICE_ROLE_KEY fehlt in ' + ENV); process.exit(2); }

let fehler = 0;
const pruefe = (c, msg) => { console.log((c ? 'ok    ' : 'FEHLER ') + msg); if (!c) fehler++; };
const warte = ms => new Promise(r => setTimeout(r, ms));
const docker = args => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = q => docker(['exec', 'supabase_db_skeison', 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', q]);
const dienst = { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' };
const PW = 'wegwerf-' + Date.now();

async function konto(name) {
  const r = await fetch(LOKAL + '/auth/v1/admin/users', { method: 'POST', headers: dienst,
    body: JSON.stringify({ email: name + '@skeison.test', password: PW, email_confirm: true }) });
  const u = await r.json(); if (!u.id) throw new Error('Konto ' + name + ': ' + JSON.stringify(u));
  const t = await (await fetch(LOKAL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: name + '@skeison.test', password: PW }) })).json();
  return { id: u.id, token: t.access_token };
}
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64');
const hochladen = (k, datei) => fetch(LOKAL + '/storage/v1/object/sc-photos/' + k.id + '/' + datei,
  { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + k.token, 'Content-Type': 'image/jpeg' }, body: JPEG }).then(r => r.status);
const fotos = id => +sql(`select count(*) from storage.objects where bucket_id = 'sc-photos' and name like '${id}/%'`);
// Weitere Ablagen und Feedback: als Dienst angelegt, hier zaehlt nur das Loeschen
const ablegen = (bucket, pfad) => fetch(LOKAL + '/storage/v1/object/' + bucket + '/' + pfad,
  { method: 'POST', headers: { ...dienst, 'Content-Type': 'image/jpeg' }, body: JPEG }).then(r => r.status);
const rest = id => sql(`select (select count(*) from storage.objects where bucket_id in ('avatars','rb-bilder') and name like '${id}/%') || '/' || (select count(*) from public.wl_feedback where message = 'Wegwerf ${id}')`);
const aufruf = (k, body) => fetch(FN, { method: 'POST', headers: { Authorization: 'Bearer ' + k.token, apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));

// ------------------------------------------------------------ Function im eigenen Container
try { docker(['rm', '-f', BOX]); } catch (e) { /* gab es nicht */ }
docker(['run', '-d', '--name', BOX, '--network', 'supabase_network_skeison', '--env-file', ENV,
  '-v', `${path.resolve(HIER, '../../../supabase/functions')}:/home/deno/functions:ro`, '-p', `127.0.0.1:${FN_PORT}:9000`,
  'public.ecr.aws/supabase/edge-runtime:v1.80.0', 'start', '--main-service', '/home/deno/functions/wl-account', '-p', '9000']);
for (let i = 0; i < 60; i++) { const ok = await Promise.race([fetch(FN, { method: 'OPTIONS' }).then(r => r.ok, () => false), warte(2000).then(() => false)]); if (ok) break; await warte(500); }

const zeit = Date.now();
let chef, opfer, fremd;
try {
  chef = await konto('konto-admin-' + zeit); opfer = await konto('konto-opfer-' + zeit); fremd = await konto('konto-fremd-' + zeit);
  const st = [await hochladen(opfer, 'a.jpg'), await hochladen(opfer, 'b.jpg'), await hochladen(opfer, 'c.jpg'), await hochladen(fremd, 'x.jpg')];
  pruefe(st.every(s => s === 200), 'Testfotos hochgeladen (' + st.join(',') + ')');
  pruefe(fotos(opfer.id) === 3 && fotos(fremd.id) === 1, 'vorher: 3 Fotos beim Opfer, 1 bei einem anderen Konto');

  const st2 = [];
  for (const k of [opfer, fremd]) {
    sql(`insert into public.wl_profiles (id, name, code) values ('${k.id}', 'Wegwerf', upper(left(replace('${k.id}', '-', ''), 5))) on conflict (id) do nothing`);
    for (const [b, p] of [['avatars', 'bild.jpg'], ['rb-bilder', '2026/a.jpg'], ['rb-bilder', '2026/tief/b.jpg']]) st2.push(await ablegen(b, k.id + '/' + p));
    sql(`insert into public.wl_feedback (user_id, message) values ('${k.id}', 'Wegwerf ${k.id}')`);
  }
  pruefe(st2.every(s => s === 200) && rest(opfer.id) === '3/1' && rest(fremd.id) === '3/1', 'vorher: je 3 weitere Bilder und 1 Feedback (' + st2.join(',') + ')');

  // ohne Admin-Recht
  const nein = await aufruf(fremd, { action: 'admin-delete', user_id: opfer.id });
  pruefe(nein.status === 403 && fotos(opfer.id) === 3, 'ohne Admin-Recht abgelehnt (' + nein.status + '), Fotos bleiben');

  // als Admin
  sql(`insert into public.wl_admins (user_id) values ('${chef.id}')`);
  const ja = await aufruf(chef, { action: 'admin-delete', user_id: opfer.id });
  pruefe(ja.status === 200 && ja.body.ok, 'Admin loescht das Konto (' + ja.status + ' ' + JSON.stringify(ja.body) + ')');
  pruefe(+sql(`select count(*) from auth.users where id = '${opfer.id}'`) === 0, 'Konto ist weg');
  pruefe(fotos(opfer.id) === 0, 'alle Fotos im Ordner sc-photos/<konto-id>/ sind weg');
  pruefe(fotos(fremd.id) === 1, 'Fotos anderer Konten bleiben');
  pruefe(rest(opfer.id) === '0/0', 'Profilbild, Rueckblick-Bilder und Feedback sind weg (' + rest(opfer.id) + ')');
  pruefe(rest(fremd.id) === '3/1', 'bei anderen Konten bleiben sie (' + rest(fremd.id) + ')');

  // Konto ohne Fotos: Loeschen klappt trotzdem
  const leer = await konto('konto-leer-' + zeit);
  const l = await aufruf(chef, { action: 'admin-delete', user_id: leer.id });
  pruefe(l.status === 200 && +sql(`select count(*) from auth.users where id = '${leer.id}'`) === 0, 'Konto ohne Fotos laesst sich loeschen');
} catch (e) {
  console.log('FEHLER ' + e.message); fehler++;
} finally {
  // aufraeumen: Fotos und Wegwerf-Konten
  for (const k of [chef, opfer, fremd].filter(Boolean)) {
    await fetch(LOKAL + '/storage/v1/object/sc-photos', { method: 'DELETE', headers: dienst, body: JSON.stringify({ prefixes: [k.id + '/a.jpg', k.id + '/b.jpg', k.id + '/c.jpg', k.id + '/x.jpg'] }) }).catch(() => {});
    for (const [b, p] of [['avatars', ['bild.jpg']], ['rb-bilder', ['2026/a.jpg', '2026/tief/b.jpg']]])
      await fetch(LOKAL + '/storage/v1/object/' + b, { method: 'DELETE', headers: dienst, body: JSON.stringify({ prefixes: p.map(x => k.id + '/' + x) }) }).catch(() => {});
    try { sql(`delete from public.wl_feedback where message = 'Wegwerf ${k.id}'`); } catch (e) { /* schon weg */ }
    await fetch(LOKAL + '/auth/v1/admin/users/' + k.id, { method: 'DELETE', headers: dienst }).catch(() => {});
  }
  try { docker(['rm', '-f', BOX]); } catch (e) { /* schon weg */ }
}
pruefe(+sql(`select count(*) from auth.users where email like 'konto-%-${zeit}@skeison.test'`) === 0, 'Wegwerf-Konten aufgeraeumt');
console.log(fehler ? fehler + ' Fehler' : 'Alle Pruefungen bestanden.');
process.exit(fehler ? 1 : 0);
