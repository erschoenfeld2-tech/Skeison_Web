// Kleines PNG-Lesen/Schreiben ohne Abhaengigkeiten (fuer Minecraft-Skins): RGBA, Graustufen und Palette, 8 Bit (Palette auch 1/2/4 Bit), ohne Interlace.
import zlib from 'node:zlib';

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }

export function pngLesen(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('kein PNG');
  let p = 8, w, h, tiefe, typ, interlace, pal = null, trns = null; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), art = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len); p += 12 + len;
    if (art === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); tiefe = d[8]; typ = d[9]; interlace = d[12]; }
    else if (art === 'PLTE') pal = d; else if (art === 'tRNS') trns = d; else if (art === 'IDAT') idat.push(d); else if (art === 'IEND') break;
  }
  if (interlace) throw new Error('Interlace nicht unterstuetzt');
  const kanaele = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[typ];
  if (!kanaele || (typ !== 3 && tiefe !== 8)) throw new Error('PNG-Format nicht unterstuetzt');
  const roh = zlib.inflateSync(Buffer.concat(idat));
  const bpp = Math.max(1, (kanaele * tiefe) >> 3), zeile = Math.ceil(w * kanaele * tiefe / 8);
  const aus = Buffer.alloc(zeile * h); let vor = Buffer.alloc(zeile);
  for (let y = 0; y < h; y++) {
    const f = roh[y * (zeile + 1)], z = roh.subarray(y * (zeile + 1) + 1, (y + 1) * (zeile + 1)), o = aus.subarray(y * zeile, (y + 1) * zeile);
    for (let i = 0; i < zeile; i++) {
      const a = i >= bpp ? o[i - bpp] : 0, b = vor[i], c = i >= bpp ? vor[i - bpp] : 0;
      let x = z[i];
      if (f === 1) x += a; else if (f === 2) x += b; else if (f === 3) x += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); x += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      o[i] = x & 255;
    }
    vor = o;
  }
  const px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y * w + x) * 4, r = y * zeile;
    if (typ === 6) aus.copy(px, q, r + x * 4, r + x * 4 + 4);
    else if (typ === 2) { px[q] = aus[r + x * 3]; px[q + 1] = aus[r + x * 3 + 1]; px[q + 2] = aus[r + x * 3 + 2]; px[q + 3] = 255; }
    else if (typ === 0) { px[q] = px[q + 1] = px[q + 2] = aus[r + x]; px[q + 3] = 255; }
    else if (typ === 4) { px[q] = px[q + 1] = px[q + 2] = aus[r + x * 2]; px[q + 3] = aus[r + x * 2 + 1]; }
    else { const bit = x * tiefe, i = (aus[r + (bit >> 3)] >> (8 - tiefe - (bit & 7))) & ((1 << tiefe) - 1);
      px[q] = pal[i * 3]; px[q + 1] = pal[i * 3 + 1]; px[q + 2] = pal[i * 3 + 2]; px[q + 3] = trns && i < trns.length ? trns[i] : 255; }
  }
  return { breite: w, hoehe: h, px };
}

export function pngSchreiben(w, h, px) {
  const roh = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) px.copy(roh, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const chunk = (art, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const t = Buffer.concat([Buffer.from(art, 'latin1'), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(t)); return Buffer.concat([l, t, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(roh, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Gesicht (8x8 ab 8,8) mit Hut-Ebene (ab 40,8) darueber; Ergebnis 8x8 RGBA, vergroessert um "faktor" (Naechster Nachbar)
export function kopfAusSkin(skin, faktor = 1) {
  const s = skin.breite / 64; // HD-Skins (128, 256 ...) werden heruntergerechnet
  const k = Buffer.alloc(8 * 8 * 4);
  const hole = (x, y) => { const q = (Math.floor(y * s) * skin.breite + Math.floor(x * s)) * 4; return skin.px.subarray(q, q + 4); };
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const g = hole(8 + x, 8 + y), hut = skin.hoehe * 2 === skin.breite && skin.breite < 64 ? null : hole(40 + x, 8 + y), q = (y * 8 + x) * 4;
    const a = hut ? hut[3] / 255 : 0;
    for (let c = 0; c < 3; c++) k[q + c] = Math.round(g[c] * (1 - a) + (hut ? hut[c] : 0) * a);
    k[q + 3] = 255;
  }
  if (faktor === 1) return pngSchreiben(8, 8, k);
  const n = 8 * faktor, g = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) k.copy(g, (y * n + x) * 4, ((y / faktor | 0) * 8 + (x / faktor | 0)) * 4, ((y / faktor | 0) * 8 + (x / faktor | 0)) * 4 + 4);
  return pngSchreiben(n, n, g);
}

// Steve-Kopf als Ersatz (8x8, eigene Nachzeichnung in Grundfarben)
export function steveKopf(faktor = 1) {
  const F = { h: [47, 31, 15], H: [36, 24, 10], s: [180, 132, 109], S: [170, 125, 102], w: [255, 255, 255], b: [82, 61, 137], n: [106, 64, 48], m: [80, 48, 34] };
  const bild = ['hhhhhhhh', 'hhhhhhhh', 'hSsssssh', 'sssssssS', 'swbsSbws', 'SssnnssS', 'ssmmmmss', 'sssssssS'];
  const k = Buffer.alloc(256);
  bild.forEach((z, y) => [...z].forEach((c, x) => { const f = F[c]; k.set([...f, 255], (y * 8 + x) * 4); }));
  if (faktor === 1) return pngSchreiben(8, 8, k);
  const n = 8 * faktor, g = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) k.copy(g, (y * n + x) * 4, ((y / faktor | 0) * 8 + (x / faktor | 0)) * 4, ((y / faktor | 0) * 8 + (x / faktor | 0)) * 4 + 4);
  return pngSchreiben(n, n, g);
}
