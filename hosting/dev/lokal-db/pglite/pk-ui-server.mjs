// Seite mit echter Skons-SQL testen, ganz ohne Docker und ohne Netz: PGlite + Mini-PostgREST + statische Seite.
// Start (im Worktree):
//   PGLITE_DIR=<ordner mit node_modules/@electric-sql/pglite> node hosting/dev/lokal-db/pglite/pk-ui-server.mjs [port]
// Dann im Browser http://localhost:8787/_login?als=Eric&weiter=/wunschliste/ aufrufen (setzt die Sitzung).
// Tag umstellen: http://localhost:8787/_heute?d=2027-01-05 (leer = echter Tag). Nur fuer lokale Tests.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const hier = dirname(fileURLToPath(import.meta.url));
const root = join(hier, '..', '..', '..', '..');
const site = join(root, 'site');
const port = +(process.argv[2] || 8787);
const lib = join(process.env.PGLITE_DIR || '', 'node_modules', '@electric-sql', 'pglite', 'dist');
const { PGlite } = await import(pathToFileURL(join(lib, 'index.js')).href);
const { pgcrypto } = await import(pathToFileURL(join(lib, 'contrib', 'pgcrypto.js')).href);

const db = new PGlite({ extensions: { pgcrypto }, parsers: { 1082: (v) => v, 1114: (v) => v, 1184: (v) => v } });
const sql = (f) => readFileSync(f, 'utf8');
await db.exec(sql(join(hier, 'stub.sql')));
// PK_DATEIEN=1_pk_grundlage,2_pk_katalog testet die Seite gegen den alten Stand (vor dem Einspielen)
const dateien = (process.env.PK_DATEIEN || '1_pk_grundlage,2_pk_katalog,5_pk_kapseln,6_pk_weihnachten,7_pk_aufgaben').split(',');
for (const f of dateien) await db.exec(sql(join(root, 'supabase', f + '.sql')));
// Testtag einstellbar, Startguthaben, Konten alt genug fuer Kapseln
await db.exec(`
  create or replace function private.pk_heute() returns date language sql stable set search_path = '' as $$
    select coalesce(nullif(current_setting('t.heute', true), '')::date, (now() at time zone 'Europe/Berlin')::date);
  $$;
  update auth.users set created_at = '2026-11-01 10:00+01';
  select private.pk_wallet_sicher(id) from auth.users;
  update public.pk_wallet set stand = 5000;
  insert into public.wl_friendships (requester, addressee, status) select a.id, b.id, 'accepted' from public.wl_profiles a, public.wl_profiles b
    where a.name = 'Eric' and b.name in ('Anna', 'Ben');
`);
let heute = '';

const TYP = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

// PostgREST-Filter grob nachbauen: eq/in/order/limit; alles andere wird ignoriert
function whereOf(q) {
  const w = [], args = [];
  for (const [k, v] of q) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    let m = /^eq\.(.*)$/.exec(v);
    if (m) { args.push(m[1]); w.push(`"${k.replace(/"/g, '')}"::text = $${args.length}`); continue; }
    m = /^in\.\((.*)\)$/.exec(v);
    if (m) { args.push(m[1].split(',').map((s) => s.replace(/^"|"$/g, ''))); w.push(`"${k.replace(/"/g, '')}"::text = any($${args.length}::text[])`); }
  }
  let s = w.length ? ' where ' + w.join(' and ') : '';
  const o = q.get('order');
  if (o) s += ' order by ' + o.split(',').map((p) => { const [c, d] = p.split('.'); return `"${c.replace(/"/g, '')}" ${d === 'desc' ? 'desc' : 'asc'}`; }).join(', ');
  if (q.get('limit')) s += ' limit ' + (+q.get('limit') || 100);
  return { s, args };
}

async function alsNutzer(uid, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('t.heute', $2, true)`, [uid || '', heute]);
    await tx.exec('set local role authenticated');
    return fn(tx);
  });
}

function senden(res, code, body, typ) {
  res.writeHead(code, { 'Content-Type': typ || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const lesen = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => ok(d)); });

createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const uid = (req.headers.authorization || '').replace(/^Bearer /, '');
  try {
    if (u.pathname === '/_login') {
      const r = await db.query(`select id, email from auth.users where email = lower($1) || '@skeison.test'`, [u.searchParams.get('als') || 'Eric']);
      const s = { access: r.rows[0].id, refresh: 'x', exp: Date.now() + 864e5 * 30, user: r.rows[0] };
      return senden(res, 200, `<script>localStorage.setItem('wl-session', ${JSON.stringify(JSON.stringify(s))});location.href=${JSON.stringify(u.searchParams.get('weiter') || '/wunschliste/')}</script>`, TYP['.html']);
    }
    if (u.pathname === '/_heute') { heute = u.searchParams.get('d') || ''; return senden(res, 200, { heute }); }
    if (u.pathname === '/_sql' && req.method === 'POST') { const r = await db.query(await lesen(req)); return senden(res, 200, r.rows); }
    if (u.pathname.startsWith('/auth/v1/')) {
      const r = await db.query('select id, email from auth.users where id::text = $1', [uid]);
      return senden(res, 200, Object.assign({ access_token: uid, refresh_token: 'x', expires_in: 3600 * 24 * 30, user: r.rows[0] }, r.rows[0] || {}));
    }
    if (u.pathname.startsWith('/functions/v1/')) return senden(res, 200, {});
    const rpc = /^\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(u.pathname);
    if (rpc) {
      const body = JSON.parse((await lesen(req)) || '{}');
      const keys = Object.keys(body);
      const ex = await db.query(`select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [rpc[1]]);
      if (!ex.rows.length) return senden(res, 404, { code: 'PGRST202', message: 'Could not find the function public.' + rpc[1] });
      const r = await alsNutzer(uid, (tx) => tx.query(`select public.${rpc[1]}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`,
        keys.map((k) => (body[k] !== null && typeof body[k] === 'object' && !Array.isArray(body[k]) ? JSON.stringify(body[k]) : body[k]))));
      let out = r.rows.length === 1 ? r.rows[0].r : r.rows.map((x) => x.r);
      return senden(res, 200, out === undefined ? null : out);
    }
    const tab = /^\/rest\/v1\/([a-z0-9_]+)$/.exec(u.pathname);
    if (tab) {
      if (req.method !== 'GET') { await lesen(req); return senden(res, 200, []); }
      if (tab[1] === 'wl_profiles') {
        const r = await db.query('select id, name, avatar from public.wl_profiles');
        const w = u.searchParams.get('id');
        return senden(res, 200, r.rows.filter((p) => !w || w.includes(p.id)).map((p) => Object.assign(p, { avatar: p.name === 'Eric' ? '🦊' : '🙂', color: '#ffcb05', theme: 'standard' })));
      }
      const { s, args } = whereOf(u.searchParams);
      try { const r = await alsNutzer(uid, (tx) => tx.query(`select * from public.${tab[1]}` + s, args)); return senden(res, 200, r.rows); }
      catch (e) { return senden(res, 200, []); }
    }
    // statische Seite; api.js zeigt auf diesen Server statt auf Supabase
    let f = normalize(join(site, decodeURIComponent(u.pathname)));
    if (!f.startsWith(site)) return senden(res, 403, 'nein', 'text/plain');
    if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
    if (!existsSync(f)) return senden(res, 404, 'fehlt', 'text/plain');
    let b = readFileSync(f);
    // api.js und die CSP der Seiten auf diesen Server umbiegen
    if (f.endsWith(join('wunschliste', 'api.js')) || f.endsWith('.html')) b = b.toString('utf8').replace(/https:\/\/pumdupjmmvimlxqvuymg\.supabase\.co/g, 'http://localhost:' + port);
    return senden(res, 200, b, TYP[extname(f)] || 'application/octet-stream');
  } catch (e) {
    const m = String(e.message || e);
    console.log('FEHLER', u.pathname, m);
    return senden(res, 400, { code: m, message: m });
  }
}).listen(port, () => console.log('pk-ui-server auf http://localhost:' + port));
