// Status-Ping fuer Malocha Craft 4 (Minecraft Server List Ping, Java Edition, ab 1.7)
// node tools/malocha/ping.mjs [host] [--write]
//   gibt JSON aus; mit --write zusaetzlich site/malocha-craft/data/status.json
import net from 'node:net';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const HOST = args.find(a => !a.startsWith('--')) || 'maloche-nummer-vier.g-portal.game';
const WRITE = args.includes('--write');
const TIMEOUT = 6000;

function varint(n) {
  const out = [];
  do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n);
  return Buffer.from(out);
}
function readVarint(buf, off) {
  let n = 0, shift = 0, b;
  do {
    if (off >= buf.length) return null;
    b = buf[off++]; n |= (b & 0x7f) << shift; shift += 7;
    if (shift > 35) throw new Error('VarInt zu lang');
  } while (b & 0x80);
  return [n, off];
}
function packet(id, payload) { const body = Buffer.concat([varint(id), payload]); return Buffer.concat([varint(body.length), body]); }
function str(s) { const b = Buffer.from(s, 'utf8'); return Buffer.concat([varint(b.length), b]); }

// MOTD kann Text, Objekt mit extra[] oder Paragraph-Codes enthalten -> reiner Text
function motdText(d) {
  if (d == null) return '';
  if (typeof d === 'string') return d.replace(/§./g, '');
  let s = (d.text || '') + (d.translate || '');
  if (Array.isArray(d.extra)) s += d.extra.map(motdText).join('');
  return s.replace(/§./g, '');
}

async function srv(host) {
  try {
    const r = await dns.resolveSrv('_minecraft._tcp.' + host);
    if (r.length) { r.sort((a, b) => a.priority - b.priority || b.weight - a.weight); return { host: r[0].name, port: r[0].port }; }
  } catch { /* kein SRV-Eintrag */ }
  return null;
}

function ping(host, port, vhost) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0), status = null, pingStart = 0;
    const done = (err, val) => { clearTimeout(timer); sock.destroy(); err ? reject(err) : resolve(val); };
    const timer = setTimeout(() => done(new Error('Zeitueberschreitung nach ' + TIMEOUT + ' ms')), TIMEOUT);
    sock.on('error', e => done(e));
    sock.on('connect', () => {
      const port2 = Buffer.alloc(2); port2.writeUInt16BE(port);
      sock.write(packet(0x00, Buffer.concat([varint(767 /* beliebig, Server antwortet mit eigener */), str(vhost), port2, varint(1)])));
      sock.write(packet(0x00, Buffer.alloc(0)));
    });
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const l = readVarint(buf, 0); if (!l) return;
        const [len, o] = l; if (buf.length < o + len) return;
        const body = buf.subarray(o, o + len); buf = buf.subarray(o + len);
        const [id, p] = readVarint(body, 0);
        if (id === 0x00 && !status) {
          const [slen, p2] = readVarint(body, p);
          status = JSON.parse(body.subarray(p2, p2 + slen).toString('utf8'));
          const pay = Buffer.alloc(8); pay.writeBigInt64BE(BigInt(Date.now()));
          pingStart = Date.now(); sock.write(packet(0x01, pay));
        } else if (id === 0x01) {
          return done(null, { status, latenzMs: Date.now() - pingStart, verbindenMs: pingStart - t0 });
        }
      }
    });
    sock.on('end', () => { if (status) done(null, { status, latenzMs: null }); });
  });
}

const ziel = (await srv(HOST)) || { host: HOST, port: 25565 };
const out = { host: HOST, ziel: ziel.host + ':' + ziel.port, srv: ziel.host !== HOST || ziel.port !== 25565, geprueft: new Date().toISOString() };
try {
  const { status: s, latenzMs } = await ping(ziel.host, ziel.port, HOST);
  Object.assign(out, {
    online: true,
    version: s.version?.name || null,
    protokoll: s.version?.protocol ?? null,
    motd: motdText(s.description).trim(),
    spieler: { online: s.players?.online ?? 0, max: s.players?.max ?? 0, sample: (s.players?.sample || []).map(p => p.name) },
    latenzMs,
    mods: s.forgeData || s.modinfo ? true : false,
    enforcesSecureChat: s.enforcesSecureChat ?? null
  });
} catch (e) {
  Object.assign(out, { online: false, fehler: String(e.message || e) });
}
console.log(JSON.stringify(out, null, 2));
if (WRITE) {
  const ziel2 = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'site', 'malocha-craft', 'data', 'status.json');
  fs.writeFileSync(ziel2, JSON.stringify(out, null, 2) + '\n');
  console.error('geschrieben: ' + ziel2);
}
