// 12_p3d_freigabe und 13_haushalt_preise_feinschliff ohne Docker pruefen (PGlite + stub.sql), samt Rueckweg.
//   PGLITE_DIR=<ordner mit node_modules/@electric-sql/pglite> node hosting/dev/lokal-db/pglite/p3d-pglite.mjs
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const hier = dirname(fileURLToPath(import.meta.url)), root = join(hier, '..', '..', '..', '..');
if (!process.env.PGLITE_DIR) { console.error('PGLITE_DIR fehlt'); process.exit(2); }
const lib = join(process.env.PGLITE_DIR, 'node_modules', '@electric-sql', 'pglite', 'dist');
const { PGlite } = await import(pathToFileURL(join(lib, 'index.js')).href);
const { pgcrypto } = await import(pathToFileURL(join(lib, 'contrib', 'pgcrypto.js')).href);
const db = new PGlite({ extensions: { pgcrypto } });
const sql = (f) => readFileSync(f, 'utf8'), sup = (n) => sql(join(root, 'supabase', n + '.sql'));
let ok = 0;
const muss = (b, t) => { if (!b) { console.error('FEHLER: ' + t); process.exit(1); } ok++; console.log('ok ' + t); };
await db.exec(sql(join(hier, 'stub.sql')));
await db.exec(`create role service_role nologin; create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  alter table public.wl_profiles add column code text not null default 'ABCDE', add column color text not null default '#fff';`);
for (const f of ['druck3d', 'druck3d_server', 'druck3d_settings', 'druck3d_host', 'druck3d_warteschlange']) await db.exec(sup(f));
await db.exec(`update private.p3d_worker set last_seen = now(), per_ip = 2, per_day = 40;
  insert into public.wl_admins select id from public.wl_profiles where name = 'Eric';
  insert into private.p3d_jobs (description) values ('alt, ohne Konto');`);
const id = Object.fromEntries((await db.query('select id, name from public.wl_profiles')).rows.map((r) => [r.name, r.id]));
for (let i = 0; i < 2; i++) await db.exec(sup('12_p3d_freigabe'));

// Als Rolle mit Konto ausfuehren wie PostgREST; Fehler kommen als Text zurueck
async function als(name, q, args) {
  try {
    return await db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [name && name !== 'dienst' ? id[name] : '']);
      await tx.exec('set local role ' + (name === 'dienst' ? 'service_role' : name ? 'authenticated' : 'anon'));
      const r = await tx.query(q, args);
      return Object.values(r.rows[0] || { x: null })[0];
    });
  } catch (e) { return 'FEHLER ' + e.message; }
}
const neu = (name, set = '{}') => als(name, `select public.p3d_create_job('Halter', 80, false, true, '[]', '', $1::jsonb)`, [set]);
muss((await db.query("select state from private.p3d_jobs")).rows[0].state === 'error', 'wartender Auftrag ohne Konto beendet');
muss(/melde dich an/.test(await neu(null)), 'ohne Anmeldung gesperrt');
muss(/noch nicht freigegeben/.test(await neu('Anna')), 'angemeldet ohne Freigabe gesperrt');
muss((await als('Anna', 'select public.p3d_freigabe()')).status === 'keine', 'Stand: keine');
muss((await als('Anna', "select public.p3d_freigabe_anfragen('Bitte')")) === 'offen', 'Anfrage offen');
muss(/noch nicht freigegeben/.test(await neu('Anna')), 'Anfrage allein reicht nicht');
muss(/not_admin/.test(await als('Anna', 'select public.p3d_freigabe_setzen($1, true)', [id.Anna])), 'niemand gibt sich selbst frei');
muss(/not_admin/.test(await als('Anna', 'select user_id from public.p3d_freigaben_liste()')), 'Liste nur fuer Admins');
muss(/permission denied/.test(await als('Anna', 'select status from private.p3d_freigaben')), 'Tabelle nicht direkt lesbar');
muss(/permission denied/.test(await als(null, 'select public.p3d_freigabe_anfragen()')), 'Anfrage nur angemeldet');
muss((await als('Eric', 'select user_id from public.p3d_freigaben_liste()')) === id.Anna, 'Admin sieht die Anfrage');
await als('Eric', 'select public.p3d_freigabe_setzen($1, true)', [id.Anna]);
const j = await neu('Anna');
muss(/^[0-9a-f-]{36}$/.test(j), 'freigegeben: Auftrag angelegt');
muss((await als('Anna', 'select public.p3d_get_job($1)', [j])).id === j, 'eigener Auftrag lesbar');
muss((await als('Ben', 'select public.p3d_get_job($1)', [j])) === null && (await als(null, 'select public.p3d_get_job($1)', [j])) === null, 'fremder Auftrag nicht lesbar');
muss(/^[0-9a-f-]{36}$/.test(await neu('Eric')), 'Admin immer frei');
muss(/gibt es nicht mehr/.test(await neu('Eric', JSON.stringify({ parent: j }))), 'fremdes Modell nicht weiterbearbeitbar');
muss(/^[0-9a-f-]{36}$/.test(await neu('Anna', JSON.stringify({ parent: j }))), 'eigenes Modell weiterbearbeitbar');
muss(/Tageslimit/.test(await neu('Anna')), 'Tageslimit je Konto');
const c = await als('dienst', 'select public.p3d_claim()');
muss(c.id === j && !('user_id' in c) && !('ip_hash' in c), 'Worker holt den Auftrag ohne Konto-ID');
await als('Eric', 'select public.p3d_freigabe_setzen($1, false)', [id.Anna]);
muss((await db.query("select count(*)::int n from private.p3d_jobs where user_id = $1 and state = 'queued'", [id.Anna])).rows[0].n === 0, 'Entzug loescht wartende Auftraege');
muss((await als('Anna', 'select public.p3d_freigabe_anfragen()')) === 'abgelehnt' && /noch nicht/.test(await neu('Anna')), 'Ablehnung bleibt');
await db.query('delete from public.wl_profiles where id = $1', [id.Anna]);
muss((await db.query('select (select count(*) from private.p3d_jobs where user_id = $1) + (select count(*) from private.p3d_freigaben where user_id = $1) as n', [id.Anna])).rows[0].n == 0, 'Kontoloeschung nimmt Auftraege und Freigabe mit');
await db.exec(sup('12_p3d_freigabe_rueckweg'));
muss(/^[0-9a-f-]{36}$/.test(await neu(null)), 'Rueckweg: alter Zustand laeuft wieder');

// 13: Ansichten beim Austritt trennen, Monatslauf der Kartenpreise
await db.exec(`create table public.hh_view_devices (id uuid primary key default gen_random_uuid(), household_id uuid, created_by uuid references public.wl_profiles on delete set null, revoked_at timestamptz);
  alter table public.sc_cards add column source text, add column ref text, add column variant text default '', add column lang text default 'de';
  create table public.sc_prices (source text, ref text, variant text default '', fetched_on date);`);
const hh = '00000000-0000-0000-0000-000000000001';
for (const n of ['Ben', 'Cara', 'Dora']) await db.query('insert into public.hh_members (household_id, user_id) values ($1, $2)', [hh, id[n]]);
for (const n of ['Ben', 'Cara', 'Dora', 'Hugo']) await db.query('insert into public.hh_view_devices (household_id, created_by) values ($1, $2)', [hh, id[n]]);
for (let i = 0; i < 2; i++) await db.exec(sup('13_haushalt_preise_feinschliff'));
const offen = async () => (await db.query('select count(*)::int n from public.hh_view_devices where revoked_at is null')).rows[0].n;
muss(await offen() === 3, '13: Altbestand ausgezogener Leute getrennt');
await db.query('delete from public.hh_members where user_id = $1', [id.Ben]);
muss(await offen() === 2, '13: Austritt trennt nur die eigenen Ansichten');
await db.query('delete from auth.users where id = $1', [id.Cara]);
muss(await offen() === 1, '13: geloeschtes Konto trennt die Ansicht');
await db.query("insert into public.sc_cards (owner, source, ref) values ($1, 'tcgdex', 'alt'), ($1, 'tcgdex', 'neu')", [id.Ben]);
await db.exec("insert into public.sc_prices values ('tcgdex', 'alt', '', date_trunc('month', current_date)::date - 1), ('tcgdex', 'neu', '', current_date)");
muss((await db.query('select string_agg(ref, $1) r from public.sc_price_queue(10)', [','])).rows[0].r === 'alt', '13: Monatslauf nimmt alle Preise aus dem Vormonat');
await db.exec(sup('13_haushalt_preise_feinschliff_rueckweg'));
console.log(ok + ' Pruefungen ok');
