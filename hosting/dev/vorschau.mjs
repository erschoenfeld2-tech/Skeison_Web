// Vorschau-Server fuer die Entwicklung (hosting/README.md, Phase 4). Nur Node-Bordmittel, keine Pakete.
//   node hosting/dev/vorschau.mjs                  site/ auf http://localhost:5500, laedt bei jeder Aenderung neu
//   node hosting/dev/vorschau.mjs <ordner> --port 5600 --ohne-reload
// Liefert wie Caddy unter / aus (Verzeichnis -> index.html). Bei HTML-Seiten wird vor </body> ein kleines Skript
// eingefuegt, das auf Aenderungen im Ordner hoert (Server-Sent Events) und die Seite neu laedt.
// Lauscht nur auf 127.0.0.1. Vom eigenen PC aus: ssh -L 5500:localhost:5500 hm_2@192.168.178.82
import { createServer } from 'node:http';
import { createReadStream, statSync, watch, readFileSync } from 'node:fs';
import { join, normalize, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPEN = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.glb': 'model/gltf-binary',
  '.txt': 'text/plain; charset=utf-8', '.ps1': 'text/plain; charset=utf-8', '.zip': 'application/zip',
  '.mrpack': 'application/zip', '.stl': 'model/stl',
};
const RELOAD_JS = "new EventSource('/__vorschau').onmessage=function(){location.reload()};";
const RELOAD = '<script src="/__vorschau.js"></script>';   // als Datei, inline blockiert die Content-Security-Policy der Seiten

// Startet den Server und gibt { url, schliessen } zurueck. Auch vom Rauchtest genutzt (reload: false).
export function starteServer(ordner, { port = 5500, host = '127.0.0.1', reload = true, leise = false } = {}) {
  const wurzel = resolve(ordner);
  const hoerer = new Set();
  let beobachter = null;
  if (reload) {
    let t = null;
    beobachter = watch(wurzel, { recursive: true }, (art, datei) => {
      clearTimeout(t);
      t = setTimeout(() => { if (!leise) console.log('geaendert: ' + (datei || '?')); for (const r of hoerer) r.write('data: neu\n\n'); }, 150);
    });
  }
  const server = createServer((req, res) => {
    const pfadTeil = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (reload && pfadTeil === '/__vorschau.js') { res.writeHead(200, { 'Content-Type': TYPEN['.js'] }); res.end(RELOAD_JS); return; }
    if (reload && pfadTeil === '/__vorschau') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': verbunden\n\n'); hoerer.add(res); req.on('close', () => hoerer.delete(res)); return;
    }
    let datei = normalize(join(wurzel, pfadTeil));
    if (datei !== wurzel && !datei.startsWith(wurzel + sep)) { res.writeHead(403); res.end('403'); return; }   // kein ../
    let st = null;
    try { st = statSync(datei); if (st.isDirectory()) { datei = join(datei, 'index.html'); st = statSync(datei); } } catch { st = null; }
    const name = datei.split(sep).pop();
    if (!st || name.startsWith('.')) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404 Not Found'); return; }
    const typ = TYPEN[extname(datei).toLowerCase()] || 'application/octet-stream';
    const kopf = { 'Content-Type': typ, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (reload && typ.startsWith('text/html')) {
      let html = readFileSync(datei, 'utf8');
      html = html.includes('</body>') ? html.replace('</body>', RELOAD + '</body>') : html + RELOAD;
      res.writeHead(200, kopf); res.end(html); return;
    }
    res.writeHead(200, { ...kopf, 'Content-Length': st.size });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(datei).pipe(res);
  });
  return new Promise((ok, fehler) => {
    server.once('error', fehler);
    server.listen(port, host, () => {
      const url = `http://${host === '127.0.0.1' ? 'localhost' : host}:${server.address().port}/`;
      ok({ url, schliessen: () => { if (beobachter) beobachter.close(); for (const r of hoerer) r.end(); server.close(); } });
    });
  });
}

// Direkt aufgerufen: Kommandozeile
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const wert = (n, d) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
  const ordner = a.find((x, i) => !x.startsWith('--') && a[i - 1] !== '--port') || join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'site');
  const { url } = await starteServer(ordner, { port: Number(wert('--port', 5500)), reload: !a.includes('--ohne-reload') });
  console.log(`Vorschau: ${url}  (Ordner ${resolve(ordner)}${a.includes('--ohne-reload') ? '' : ', laedt bei Aenderungen neu'})  Beenden: Strg+C`);
}
