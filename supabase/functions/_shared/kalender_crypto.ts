// Kalender: Titel und Ort eigener Termine verschluesseln (AES-256-GCM, WebCrypto).
// Schluessel nur aus Edge-Function-Secrets, nie aus dem Repo und nie aus der Datenbank:
//   KALENDER_TITEL_KEY           Base64, genau 32 Byte, aktueller Schluessel
//   KALENDER_TITEL_KEY_VERSION   Nummer des aktuellen Schluessels (1-255, Standard 1)
//   KALENDER_TITEL_KEY_V<n>      optional: aeltere Schluessel nur zum Entschluesseln (Rotation)
// Format eines Werts: 1 Byte Schluesselversion + 12 Byte zufaellige Nonce + Chiffrat mit 16 Byte GCM-Tag.
// AAD = "<user_id>|<source_id>": ein Chiffrat laesst sich nicht in die Zeile eines anderen Nutzers oder einer anderen
// Quelle kopieren, die Entschluesselung scheitert dann.

const enc = new TextEncoder(), dec = new TextDecoder();
const cache = new Map<number, CryptoKey>();

function b64(s: string): Uint8Array {
  const bin = atob(s.trim());
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function aktuelleVersion(): number {
  const v = Number(Deno.env.get('KALENDER_TITEL_KEY_VERSION') ?? '1');
  if (!Number.isInteger(v) || v < 1 || v > 255) throw new Error('schluessel_version');
  return v;
}

async function schluessel(version: number): Promise<CryptoKey> {
  const hit = cache.get(version);
  if (hit) return hit;
  const roh = version === aktuelleVersion() ? Deno.env.get('KALENDER_TITEL_KEY') : Deno.env.get('KALENDER_TITEL_KEY_V' + version);
  if (!roh) throw new Error('schluessel_fehlt');
  const bytes = b64(roh);
  if (bytes.length !== 32) throw new Error('schluessel_laenge');
  const k = await crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  cache.set(version, k);
  return k;
}

export function aad(userId: string, sourceId: string): Uint8Array {
  return enc.encode(userId + '|' + sourceId);
}

export async function verschluesseln(klartext: string, userId: string, sourceId: string): Promise<Uint8Array> {
  const version = aktuelleVersion();
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad(userId, sourceId), tagLength: 128 },
    await schluessel(version), enc.encode(klartext)));
  const out = new Uint8Array(1 + 12 + ct.length);
  out[0] = version; out.set(nonce, 1); out.set(ct, 13);
  return out;
}

// Wirft bei falschem Schluessel, falscher AAD oder veraendertem Chiffrat (GCM-Tag).
export async function entschluesseln(wert: Uint8Array, userId: string, sourceId: string): Promise<string> {
  if (wert.length < 29) throw new Error('chiffrat_kurz');
  const version = wert[0], nonce = wert.slice(1, 13), ct = wert.slice(13);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad(userId, sourceId), tagLength: 128 }, await schluessel(version), ct);
  return dec.decode(pt);
}

// PostgREST liefert bytea als "\x0a1b...", fuer RPC-Parameter verwenden wir Base64
export function vonHex(s: string): Uint8Array {
  const h = s.startsWith('\\x') ? s.slice(2) : s;
  if (h.length % 2 || /[^0-9a-f]/i.test(h)) throw new Error('hex');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}
export function zuBase64(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}
