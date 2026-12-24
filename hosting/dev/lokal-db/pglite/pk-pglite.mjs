// Skons-SQL ohne Docker pruefen: PGlite (Postgres als WASM) + stub.sql statt Supabase.
// Start (Git Bash, im Worktree):
//   PGLITE_DIR=<ordner mit node_modules/@electric-sql/pglite> node hosting/dev/lokal-db/pglite/pk-pglite.mjs
// Spielt 1_pk_grundlage, 2_pk_katalog, 5_.., 6_.., 7_.. zweimal ein (mehrfach ausfuehrbar), dann die Tests,
// danach alle Rueckwege (7 -> 5) und prueft, dass nichts Neues uebrig bleibt.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const hier = dirname(fileURLToPath(import.meta.url));
const root = join(hier, '..', '..', '..', '..');
const pgDir = process.env.PGLITE_DIR;
if (!pgDir) { console.error('PGLITE_DIR fehlt'); process.exit(2); }
const lib = join(pgDir, 'node_modules', '@electric-sql', 'pglite', 'dist');
const { PGlite } = await import(pathToFileURL(join(lib, 'index.js')).href);
const { pgcrypto } = await import(pathToFileURL(join(lib, 'contrib', 'pgcrypto.js')).href);

const db = new PGlite({ extensions: { pgcrypto } });
let ok = 0;
const notice = (n) => { if (/^ok /.test(n.message)) { ok++; if (process.env.LAUT) console.log(n.message); } else if (process.env.LAUT) console.log('NOTICE', n.message); };
const sql = (f) => readFileSync(f, 'utf8');
const sup = (n) => join(root, 'supabase', n + '.sql');
async function run(name, text) {
  try { await db.exec(text); }
  catch (e) { console.error('FEHLER in ' + name + ': ' + e.message + (e.where ? '\n  ' + e.where : '')); process.exit(1); }
}

await run('stub', sql(join(hier, 'stub.sql')));
const dateien = ['1_pk_grundlage', '2_pk_katalog', '5_pk_kapseln', '6_pk_weihnachten', '7_pk_aufgaben'];
for (let r = 0; r < 2; r++) for (const f of dateien) await run(f, sql(sup(f)));
db.onNotice ? db.onNotice(notice) : null;
// PGlite meldet Notices ueber die Query-Option
const tests = sql(join(hier, 'pk-neu-tests.sql'));
try { await db.exec(tests, { onNotice: notice }); }
catch (e) { console.error(e.message + (e.where ? '\n  ' + e.where : '')); process.exit(1); }
console.log(ok + ' Pruefungen ok');

// 10 (Wunschlisten-Designs) und 11 (Aufgaben ab Januar): zweimal einspielen, Werte und Rueckweg pruefen
const eins = async (q) => (await db.query(q)).rows[0];
const muss = (b, t) => { if (!b) { console.error('FEHLER: ' + t); process.exit(1); } console.log('ok ' + t); };
const katalog = "select md5(string_agg(a::text, '|' order by id)) h from public.pk_aufgaben a";
const vorher = (await eins(katalog)).h;
for (let r = 0; r < 2; r++) for (const f of ['10_pk_wl_designs', '11_pk_aufgaben_januar']) await run(f, sql(sup(f)));
muss((await eins("select count(*)::int n from public.pk_items where id like 'k-design-wl-%' and aktiv and stufe = 'legendaer'")).n === 11, '10: elf legendaere Designs');
muss((await eins("select string_agg(id, ',' order by id) s from public.pk_items where aktiv_von = '2027-02-01' and id like 'k-design-wl-%'")).s === 'k-design-wl-ostern,k-design-wl-sommer', '10: Ostern und Sommer ab Februar');
muss((await eins("select sum(a.skons)::int n from public.pk_aufgaben_monat m join public.pk_aufgaben a on a.id = m.aufgabe where m.monat = '2027-01'")).n === 320, '11: Januar bringt 320 Skons');
muss((await eins("select ziel || '/' || skons s from public.pk_aufgaben where id = 'm-abholen'")).s === '12/80', '11: Abholen 12 Tage, 80 Skons');
await run('11_rueckweg', sql(sup('11_pk_aufgaben_januar_rueckweg')));
muss((await eins(katalog)).h === vorher, '11: Rueckweg stellt den Katalog genau wieder her');
await run('10_rueckweg', sql(sup('10_pk_wl_designs_rueckweg')));
muss((await eins("select count(*)::int n from public.pk_items where id like 'k-design-wl-%' and aktiv")).n === 0, '10: Rueckweg nimmt die Designs aus dem Pool');

for (const f of ['7_pk_aufgaben_rueckweg', '6_pk_weihnachten_rueckweg', '5_pk_kapseln_rueckweg']) await run(f, sql(sup(f)));
const rest = await db.query(`select string_agg(table_name, ', ') t from information_schema.tables where table_schema = 'public'
  and table_name in ('pk_kapseln', 'pk_kapsel_chancen', 'pk_kapsel_gutscheine', 'pk_boni', 'pk_aufgaben', 'pk_aufgaben_monat', 'pk_aufgaben_erledigt',
  'pk_aufgaben_tausch', 'pk_besuche', 'pk_aufgaben_log')`);
if (rest.rows[0].t) { console.error('Rueckweg unvollstaendig: ' + rest.rows[0].t); process.exit(1); }
const z = await db.query(`select (select count(*) from public.pk_items where id like 'x26-%' or id = 'sticker-entdecker')::int n,
  (select count(*) from information_schema.columns where table_name = 'pk_pulls' and column_name = 'kapsel')::int c`);
if (z.rows[0].c) { console.error('Rueckweg: pk_pulls.kapsel noch da'); process.exit(1); }
console.log('Rueckwege ok (alte Weihnachtssachen bleiben: ' + z.rows[0].n + ')');
