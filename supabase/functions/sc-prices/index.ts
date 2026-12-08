// Skeison Games, Sammlung: Richtwerte (Cardmarket, EUR) holen und in sc_prices ablegen. Nur diese Function schreibt Preise
// (service_role); Nutzer lesen nur. Zwei Wege:
//   1. Auf Anfrage (angemeldeter Nutzer, prueft die Function selbst; deployt mit Verify JWT aus): { "cards": [{ source, ref, variant }] } fuer hoechstens 20 eigene
//      Karten. Geholt wird nur, was in der eigenen Sammlung liegt und keinen Richtwert hat oder dessen Richtwert aelter als ein
//      Monat ist (sc_price_queue mit owner). So kostet jede Karte hoechstens einen Abruf im Monat, egal wie oft gefragt wird.
//      Antwort: { "prices": [{ source, ref, variant, eur, fetched_on }] }
//   2. Monatslauf aus pg_cron (private.sc_price_run, Header x-webhook-secret = app_config.sc_price_secret): eine Portion von
//      bis zu 150 Karten aller Sammlungen, Arbeit im Hintergrund, Antwort sofort.
// Quellen und ihre Regeln: TCGdex (Pokemon), Scryfall (Magic, 50-100 ms Abstand, User-Agent und Accept noetig),
// YGOPRODeck (Yu-Gi-Oh!, hoechstens 20 Anfragen je Sekunde). Zum Testen lassen sich die Adressen per SC_TCG, SC_SCRY und
// SC_YGO umlenken (lokale Attrappe).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const TCG = Deno.env.get('SC_TCG') || 'https://api.tcgdex.net/v2/';
const SCRY = Deno.env.get('SC_SCRY') || 'https://api.scryfall.com/';
const YGO = Deno.env.get('SC_YGO') || 'https://db.ygoprodeck.com/api/v7/';
const GAP: Record<string, number> = { tcgdex: 60, scryfall: 110, ygoprodeck: 60 };   // Abstand je Quelle in ms
const ON_REQUEST = 20, PER_RUN = 150;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Card = { source: string; ref: string; variant: string; lang?: string | null };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const last: Record<string, number> = {};
async function get(source: string, url: string) {
  const wait = (last[source] || 0) + GAP[source] - Date.now();
  if (wait > 0) await sleep(wait);
  last[source] = Date.now();
  const r = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { 'User-Agent': 'SkeisonGames/1.0 (skeison.de)', Accept: 'application/json' },
  }).catch(() => null);
  if (!r) throw new Error('network');
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('status ' + r.status);
  return r.json();
}
const num = (v: unknown) => (v == null || v === '' || !isFinite(+v!) ? null : +v!);

// Wie bisher im Browser (scan.js): Cardmarket-Trend, bei Holo/Reverse der Holo-Trend; Scryfall eur bzw. eur_foil, bei
// fremdsprachigen Drucken ohne Preis der englische Druck; YGOPRODeck cardmarket_price
export async function priceOf(c: Card): Promise<number | null> {
  if (c.source === 'tcgdex') {
    const d = await get('tcgdex', TCG + (c.lang === 'en' ? 'en' : 'de') + '/cards/' + encodeURIComponent(c.ref));
    const cm = d?.pricing?.cardmarket; if (!cm) return null;
    const holo = c.variant === 'holo' || c.variant === 'reverse';
    return num(holo ? (cm['trend-holo'] ?? cm['avg30-holo'] ?? cm.trend) : (cm.trend ?? cm.avg30 ?? cm.avg));
  }
  if (c.source === 'scryfall') {
    const pick = (x: any) => x?.prices ? (c.variant === 'foil' ? x.prices.eur_foil : x.prices.eur) ?? x.prices.eur ?? x.prices.eur_foil : null;
    const s = await get('scryfall', SCRY + 'cards/' + encodeURIComponent(c.ref));
    let e = pick(s);
    if (e == null && s && s.lang !== 'en' && s.set && s.collector_number) {
      e = pick(await get('scryfall', SCRY + 'cards/' + encodeURIComponent(s.set) + '/' + encodeURIComponent(s.collector_number)));
    }
    return num(e);
  }
  if (c.source === 'ygoprodeck') {
    if (!/^\d{1,10}$/.test(c.ref)) return null;
    const y = await get('ygoprodeck', YGO + 'cardinfo.php?id=' + c.ref);
    return num(y?.data?.[0]?.card_prices?.[0]?.cardmarket_price);
  }
  return null;
}

// Preise holen und ablegen; Netzfehler einer Karte lassen sie aus (naechster Lauf), "kein Preis" wird als null abgelegt
async function run(admin: ReturnType<typeof createClient>, cards: Card[]) {
  const rows: (Card & { eur: number | null })[] = [];
  for (const c of cards) {
    try { rows.push({ source: c.source, ref: c.ref, variant: c.variant, eur: await priceOf(c) }); }
    catch (_) { /* Quelle gerade nicht erreichbar */ }
  }
  if (rows.length) {
    const st = await admin.rpc('sc_price_store', { p_rows: rows });
    if (st.error) throw new Error('store ' + st.error.message);
  }
  return rows;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  let body: any = {};
  try { body = await req.json(); } catch { /* leer */ }

  // Monatslauf (pg_cron)
  const secret = req.headers.get('x-webhook-secret');
  if (secret) {
    const cfg = await admin.from('app_config').select('value').eq('key', 'sc_price_secret').maybeSingle();
    if (!cfg.data?.value || cfg.data.value !== secret) return json({ error: 'forbidden' }, 403);
    const q = await admin.rpc('sc_price_queue', { p_limit: PER_RUN });
    if (q.error) return json({ error: 'queue' }, 500);
    const job = run(admin, q.data as Card[]).catch((e) => console.error('sc-prices', e));
    const wu = (globalThis as any).EdgeRuntime?.waitUntil;
    if (body.wait || typeof wu !== 'function') { await job; return json({ done: (q.data as Card[]).length }); }
    wu(job);
    return json({ started: (q.data as Card[]).length });
  }

  // Auf Anfrage: nur angemeldete Nutzer, nur eigene Karten ohne aktuellen Richtwert
  const auth = req.headers.get('Authorization') || '';
  const user = await createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } }).auth.getUser();
  if (user.error || !user.data.user) return json({ error: 'not_authenticated' }, 401);
  const want = Array.isArray(body.cards) ? body.cards.slice(0, ON_REQUEST) : [];
  if (!want.length) return json({ prices: [] });
  const key = (c: Card) => c.source + '|' + c.ref + '|' + c.variant;
  const asked = new Set(want.map((c: Card) => key(c)));
  const q = await admin.rpc('sc_price_queue', { p_limit: 500, p_owner: user.data.user.id });
  if (q.error) return json({ error: 'queue' }, 500);
  const todo = (q.data as Card[]).filter((c) => asked.has(key(c))).slice(0, ON_REQUEST);
  try {
    const rows = await run(admin, todo);
    const today = new Date().toISOString().slice(0, 10);
    return json({ prices: rows.map((r) => ({ source: r.source, ref: r.ref, variant: r.variant, eur: r.eur, fetched_on: today })) });
  } catch (_) {
    return json({ error: 'store' }, 500);
  }
});
