// Testumgebung fuer Skeison Games auf tiny-lab (NUR lokal/Tailnet, nie live).
//   node games-testumgebung.mjs [port] [apk-ordner]
// Liefert site/ aus und reicht die Supabase-API auf derselben Adresse an die lokale Supabase (127.0.0.1:54321) weiter.
// Davor steht "tailscale serve" mit HTTPS (https://<rechner>.<tailnet>.ts.net), damit Kamera und Anmeldung im Handy
// funktionieren. Die Seite bekommt als Supabase-Adresse ihre eigene Herkunft, so braucht es nur eine Adresse und kein CORS.
// /functions/v1/sc-ref-image und /functions/v1/sc-prices gehen an eigene Edge-Runtime-Container (Port 54399 bzw. 54398),
// weil die lokale Supabase die Funktionen nicht kennt. /sk-games-test.apk liefert die Test-App aus dem APK-Ordner.
// Lauscht nur auf 127.0.0.1: von aussen erreichbar nur ueber tailscale serve (Tailnet) bzw. adb reverse (Emulator).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HIER, '../../../site');
const PORT = +(process.argv[2] || 5594);
const APK_DIR = process.argv[3] || path.resolve(HIER, '../../../../testumgebung-games');
const KEY = 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const ECHT = 'https://pumdupjmmvimlxqvuymg.supabase.co';
const SUPA = { host: '127.0.0.1', port: 54321 }, EDGE = { host: '127.0.0.1', port: 54399 }, PREISE = { host: '127.0.0.1', port: 54398 };
const API = /^\/(rest|auth|storage|functions|realtime)\/v1\//;
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
  '.gz': 'application/gzip', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

function log(s) { console.log(new Date().toISOString() + ' ' + s); }

// Herkunft so, wie der Browser sie sieht (hinter tailscale serve: https und der ts.net-Name)
function origin(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || ('127.0.0.1:' + PORT);
  const proto = req.headers['x-forwarded-proto'] || (/^(localhost|127\.)/.test(host) ? 'http' : 'https');
  return proto + '://' + host;
}

function proxy(req, res, ziel) {
  const headers = Object.assign({}, req.headers, { host: ziel.host + ':' + ziel.port });
  delete headers['x-forwarded-host']; delete headers['x-forwarded-proto']; delete headers['x-forwarded-for'];
  const up = http.request({ host: ziel.host, port: ziel.port, method: req.method, path: req.url, headers }, r => {
    res.writeHead(r.statusCode, r.headers); r.pipe(res);
  });
  up.on('error', e => { log('Proxy-Fehler ' + req.url + ': ' + e.message); if (!res.headersSent) res.writeHead(502); res.end('Supabase lokal nicht erreichbar'); });
  req.pipe(up);
}

http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.startsWith('/functions/v1/sc-ref-image')) return proxy(req, res, EDGE);
  if (p.startsWith('/functions/v1/sc-prices')) return proxy(req, res, PREISE);
  if (API.test(p)) return proxy(req, res, SUPA);
  if (p === '/' ) { res.writeHead(302, { Location: '/games/' }); return res.end(); }
  if (p === '/sk-games-test.apk') {
    const f = path.join(APK_DIR, 'sk-games-test.apk');
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end('APK fehlt'); }
    res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': 'attachment; filename="SK-Games-Test.apk"',
      'Content-Length': fs.statSync(f).size, 'Cache-Control': 'no-store' });
    return fs.createReadStream(f).pipe(res);
  }
  let f = path.join(SITE, p);
  if (!f.startsWith(SITE)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!p.endsWith('/')) { res.writeHead(301, { Location: p + '/' }); return res.end(); }
    f = path.join(f, 'index.html');
  }
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('nicht gefunden'); }
  const ext = path.extname(f);
  res.writeHead(200, { 'Content-Type': T[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  if (ext === '.js' || ext === '.html') {
    const s = fs.readFileSync(f, 'utf8').split(ECHT).join(origin(req)).replace(/KEY = 'sb_publishable_[^']+'/, `KEY = '${KEY}'`);
    return res.end(s);
  }
  fs.createReadStream(f).pipe(res);
}).listen(PORT, '127.0.0.1', () => log('Testumgebung bereit: http://127.0.0.1:' + PORT + ' (Seite ' + SITE + ', APK ' + APK_DIR + ')'));
