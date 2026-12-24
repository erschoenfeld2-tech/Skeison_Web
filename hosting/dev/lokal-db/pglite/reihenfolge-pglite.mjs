// Spielt alle Dateien aus supabase/reihenfolge.txt auf eine leere Datenbank ein (PGlite, ohne Docker).
// Prueft damit Reihenfolge und Vollstaendigkeit. Ersatz fuer Supabase-eigene Teile: auth, storage, vault, cron, net.
//   PGLITE_DIR=<ordner mit node_modules/@electric-sql/pglite> node hosting/dev/lokal-db/pglite/reihenfolge-pglite.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const hier = dirname(fileURLToPath(import.meta.url)), sup = join(hier, '..', '..', '..', '..', 'supabase');
if (!process.env.PGLITE_DIR) { console.error('PGLITE_DIR fehlt'); process.exit(2); }
const lib = join(process.env.PGLITE_DIR, 'node_modules', '@electric-sql', 'pglite', 'dist');
const { PGlite } = await import(pathToFileURL(join(lib, 'index.js')).href);
const { pgcrypto } = await import(pathToFileURL(join(lib, 'contrib', 'pgcrypto.js')).href);
const zeilen = readFileSync(join(sup, 'reihenfolge.txt'), 'utf8').split(/\r?\n/).map((z) => z.trim()).filter((z) => z && z[0] !== '#');
const namen = zeilen.map((z) => z.replace(/^einmal:/, ''));
const fehlt = readdirSync(sup).filter((f) => f.endsWith('.sql') && !/rueckweg/.test(f)).map((f) => f.slice(0, -4)).filter((f) => !namen.includes(f));
if (fehlt.length) { console.error('Nicht in reihenfolge.txt: ' + fehlt.join(', ')); process.exit(1); }
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema extensions; create extension pgcrypto schema extensions; set search_path = public, extensions;
  create schema auth; grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}',
    created_at timestamptz default now(), last_sign_in_at timestamptz, email_confirmed_at timestamptz, encrypted_password text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  create function storage.filename(name text) returns text language sql immutable as $$ select reverse(split_part(reverse(name), '/', 1)) $$;
  create schema vault; create table vault.decrypted_secrets (id uuid default gen_random_uuid(), name text, secret text, decrypted_secret text);
  create function vault.create_secret(s text, n text default null, d text default '') returns uuid language sql as $$ insert into vault.decrypted_secrets (name, decrypted_secret) values (n, s) returning id $$;
  create schema cron; create table cron.job (jobid bigserial primary key, jobname text, schedule text, command text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job (jobname, schedule, command) values (n, s, c) returning jobid $$;
  create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.job where jobname = n; select true $$;
  create function cron.unschedule(n bigint) returns boolean language sql as $$ delete from cron.job where jobid = n; select true $$;
  create schema net; create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ select 1::bigint $$;
  create publication supabase_realtime;`);
let n = 0;
for (const z of zeilen) {
  if (z.startsWith('einmal:')) continue;
  // Erweiterungen, die es in PGlite nicht gibt, sind oben nachgebaut
  const text = readFileSync(join(sup, z + '.sql'), 'utf8').replace(/create extension[^;]*(pg_cron|pg_net|supabase_vault)[^;]*;/gi, '');
  try { await db.exec(text); n++; }
  catch (e) { console.error(`FEHLER in ${z}: ${e.message}${e.where ? '\n  ' + e.where : ''}`); process.exit(1); }
}
console.log(`${n} Dateien in dieser Reihenfolge ohne Fehler eingespielt.`);
