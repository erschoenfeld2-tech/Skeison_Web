// Titel und Vorschaubild zu einem Modell-Link fuer die 3D-Werkstatt im Hub (nur angemeldet).
// Nur die bekannten 3D-Seiten, nur https, Weiterleitungen nur innerhalb dieser Seiten (damit auch kein SSRF).
// MakerWorld verbietet automatisches Auslesen: dort wird nichts abgerufen. Bot-Sperren (Cloudflare o. ae.) werden
// nie umgangen: wir melden uns ehrlich als Linkvorschau, und bei einer Sperre traegt die Person Titel und Bild selbst ein.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const SEITEN = ['printables.com', 'thingiverse.com', 'makerworld.com', 'cults3d.com'];
const OHNE_ABRUF = ['makerworld.com'];
// Dieselben Bildserver wie in supabase/16_hub_werkstatt.sql (Spalte bild_url)
const BILDER = /^https:\/\/(media\.printables\.com|cdn\.thingiverse\.com|makerworld\.bblmw\.com|files\.cults3d\.com|images\.cults3d\.com|fbi\.cults3d\.com)\/[^\s"'<>\\]*$/;

// Adresse pruefen und vereinheitlichen; null = nicht erlaubt
function pruefe(link: string) {
  let u: URL;
  try { u = new URL(link); } catch { return null; }
  const seite = u.hostname.toLowerCase().replace(/^www\./, '');
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !SEITEN.includes(seite) || u.href.length > 300 || /['"<>\\]/.test(u.href)) return null;
  u.hash = '';
  return { url: u.href, seite };
}

const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

function meta(html: string, name: string) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const k = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (k?.toLowerCase() === name) return decode(tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1] ?? '');
  }
  return '';
}

async function lesen(start: string) {
  let url = start;
  for (let hop = 0; hop < 4; hop++) {
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'SkeisonLinkvorschau/1.0', 'Accept': 'text/html', 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7' } });
    const ziel = r.status >= 300 && r.status < 400 && r.headers.get('location');
    if (ziel) {
      await r.body?.cancel();
      const n = pruefe(new URL(ziel, url).href);
      if (!n || OHNE_ABRUF.includes(n.seite)) return null;
      url = n.url; continue;
    }
    if (!r.ok || !r.body) { await r.body?.cancel(); return null; }
    // hoechstens ~1 MB lesen
    const reader = r.body.getReader(), dec = new TextDecoder();
    let html = '', size = 0;
    while (size < 1_000_000) { const { done, value } = await reader.read(); if (done) break; size += value.length; html += dec.decode(value, { stream: true }); }
    reader.cancel().catch(() => {});
    if (html.length < 20000 && /captcha|just a moment\.\.\.|cf-chl-|access denied/i.test(html)) return null;
    return html;
  }
  return null;
}

// Bremse je Nutzer (pro Instanz): 20 Aufrufe pro Minute
const hits = new Map<string, number[]>();
function limited(uid: string) {
  const now = Date.now(), list = (hits.get(uid) || []).filter((t) => now - t < 60e3);
  list.push(now); hits.set(uid, list);
  return list.length > 20;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const supa = Deno.env.get('SUPABASE_URL')!, key = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const who = await fetch(`${supa}/auth/v1/user`, { headers: { apikey: key, Authorization: req.headers.get('authorization') ?? '' } }).catch(() => null);
  if (!who?.ok) return json({ error: 'unauthorized' }, 401);
  if (limited((await who.json()).id)) return json({ error: 'rate_limited' }, 429);
  const b = await req.json().catch(() => null);
  const p = pruefe(String(b?.url ?? '').trim());
  if (!p) return json({ error: 'seite' }, 400);
  // manuell: die Seite fragt dann nach Titel und Bild
  const hand = { url: p.url, seite: p.seite, titel: '', bild: null, manuell: true };
  if (OHNE_ABRUF.includes(p.seite)) return json(hand);
  const html = await lesen(p.url).catch(() => null);
  if (!html) return json(hand);
  const titel = (meta(html, 'og:title') || meta(html, 'twitter:title')).replace(/\s*\|\s*(Download free.*|Printables\.com|Thingiverse|Cults.*)$/i, '').slice(0, 80);
  let bild: string | null = meta(html, 'og:image') || meta(html, 'twitter:image') || null;
  // Thingiverse gibt eine Verkleinerungs-Adresse an: das Bild dahinter nehmen
  if (bild?.startsWith('https://resize.thingiverse.com/')) { try { bild = new URL(bild).searchParams.get('url'); } catch { bild = null; } }
  if (bild && (!BILDER.test(bild) || bild.length > 600)) bild = null;
  return json({ url: p.url, seite: p.seite, titel, bild, manuell: !titel });
});
