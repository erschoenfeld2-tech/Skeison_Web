// Gleicht Steam-Wunschlisten mit den Listen "Steam-Wunschliste" ab (supabase/wunschliste_steam.sql).
// Aufruf:
//   - aus pg_cron (private.wl_steam_run, Header x-webhook-secret = app_config.steam_sync_secret): alle faelligen Listen
//   - von der Seite (angemeldet, { list }): nach public.wl_steam_request (Besitzer, hoechstens alle 5 Minuten) genau diese Liste
// Quellen ohne Schluessel: IWishlistService/GetWishlist (oeffentliche Wunschliste), IStoreBrowseService/GetItems (Name, Preis im
// deutschen Shop), Steam-Profilseite als XML (Benutzername -> SteamID64). Geschrieben wird nur ueber wl_steam_apply (Service-Role).
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const SUPA = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? SERVICE;
const H = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };
const rpc = (fn: string, body: unknown, headers: Record<string, string> = H) =>
  fetch(`${SUPA}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(body) }).then(async (r) => {
    if (!r.ok) throw Object.assign(new Error(fn + ' ' + r.status), { body: (await r.text()).slice(0, 300) });
    return r.json();
  });

class Fail extends Error { constructor(public code: string) { super(code); } }
async function get(url: string, asText = false) {
  const r = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'skeison.de Wunschliste', 'Accept-Language': 'de-DE,de;q=0.9' } });
  if (r.status === 429) throw new Fail('rate_limited');
  if (!r.ok) throw new Fail('steam_' + r.status);
  return asText ? r.text() : r.json();
}
const xtag = (x: string, t: string) => { const m = x.match(new RegExp('<' + t + '>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</' + t + '>')); return m ? m[1].trim() : ''; };

// Profil-Link, 17-stellige ID oder Benutzername -> SteamID64 (ohne Schluessel ueber die XML-Profilseite)
async function steamId(handle: string, known: string | null) {
  const h = String(handle || '').trim();
  const id = h.match(/(?:profiles\/)?(7656\d{13})/);
  if (id) return id[1];
  if (known && /^7656\d{13}$/.test(known)) return known;
  const v = h.match(/(?:steamcommunity\.com\/id\/)?([A-Za-z0-9_-]{2,32})\/?$/);
  if (!v) throw new Fail('bad_handle');
  const x = await get(`https://steamcommunity.com/id/${v[1]}/?xml=1`, true) as string;
  const sid = xtag(x, 'steamID64');
  if (!/^7656\d{13}$/.test(sid)) throw new Fail('not_found');
  return sid;
}

type Item = { appid: number; name: string; price: number | null; prio: number; image: string | null };
async function wishlist(sid: string): Promise<Item[]> {
  const w = await get(`https://api.steampowered.com/IWishlistService/GetWishlist/v1/?steamid=${sid}`);
  const raw: { appid: number; priority: number; date_added: number }[] = w?.response?.items;
  // Private oder leere Wunschliste: Steam liefert dann keine items
  if (!Array.isArray(raw)) throw new Fail('private');
  // Steam-Prioritaet: 1 = ganz oben; 0 = ohne Reihenfolge (ans Ende, neueste zuerst)
  const list = raw.filter((x) => Number.isInteger(x?.appid) && x.appid > 0)
    .sort((a, b) => (a.priority || 1e9) - (b.priority || 1e9) || b.date_added - a.date_added).slice(0, 300);
  const info: Record<number, { name: string; price: number | null; image: string | null }> = {};
  for (let i = 0; i < list.length; i += 50) {
    const input = { ids: list.slice(i, i + 50).map((x) => ({ appid: x.appid })), context: { language: 'german', country_code: 'DE' }, data_request: { include_assets: true } };
    const r = await get('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=' + encodeURIComponent(JSON.stringify(input))).catch(() => null);
    for (const s of r?.response?.store_items || []) {
      const cents = s?.best_purchase_option?.final_price_in_cents;
      // Titelbild: neuere Spiele haben es nur unter store_item_assets mit eigenem Dateinamen
      const fmt = String(s?.assets?.asset_url_format || ''), hdr = String(s?.assets?.header || '');
      const image = fmt && hdr ? 'https://shared.cloudflare.steamstatic.com/store_item_assets/' + fmt.replace('${FILENAME}', hdr) : null;
      info[s.appid ?? s.id] = { name: String(s?.name || ''), price: cents != null && /^\d+$/.test(String(cents)) ? Number(cents) / 100 : null, image };
    }
  }
  // Prioritaet in Dritteln: oberes Drittel hoch (3), mittleres mittel (2), unteres niedrig (1)
  const n = list.length;
  return list.map((x, i) => ({ appid: x.appid, name: info[x.appid]?.name || '', price: info[x.appid]?.price ?? null, image: info[x.appid]?.image ?? null, prio: n < 3 ? 2 : i < n / 3 ? 3 : i < 2 * n / 3 ? 2 : 1 }));
}

type Row = { list_id: string; owner: string; handle: string; steam_id: string | null };
async function syncOne(row: Row) {
  let sid = '';
  try {
    sid = await steamId(row.handle, row.steam_id);
    const items = await wishlist(sid);
    return await rpc('wl_steam_apply', { p_list: row.list_id, p_steam_id: sid, p_items: items });
  } catch (e) {
    const code = e instanceof Fail ? e.code : 'failed';
    if (!(e instanceof Fail)) console.error('wl-steam-sync', row.list_id, e);
    // Bei Steam-Sperre (429) nichts als Fehler speichern: der naechste Lauf versucht es wieder
    if (code === 'rate_limited') throw e;
    return await rpc('wl_steam_apply', { p_list: row.list_id, p_steam_id: sid, p_items: null, p_error: code });
  }
}

async function runAll() {
  const t0 = Date.now();
  const queue: Row[] = await rpc('wl_steam_queue', { p_list: null, p_limit: 40 });
  let done = 0;
  for (const row of queue) {
    if (Date.now() - t0 > 100_000) break;
    try { await syncOne(row); done++; } catch (e) { if (e instanceof Fail && e.code === 'rate_limited') break; }
    await new Promise((r) => setTimeout(r, 1500));   // Steam schonen
  }
  console.log(`wl-steam-sync: ${done}/${queue.length} Listen, ${Date.now() - t0} ms`);
  return { done, queued: queue.length };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  // Zeitplan
  const hook = req.headers.get('x-webhook-secret');
  if (hook) {
    const cfg = await fetch(`${SUPA}/rest/v1/app_config?key=eq.steam_sync_secret&select=value`, { headers: H }).then((r) => r.json()).catch(() => null);
    if (!cfg?.[0]?.value || hook !== cfg[0].value) return json({ error: 'forbidden' }, 403);
    const job = runAll().catch((e) => { console.error('wl-steam-sync', e); return { error: String(e) }; });
    if (new URL(req.url).searchParams.get('wait')) return json(await job);
    (globalThis as any).EdgeRuntime?.waitUntil?.(job);
    return json({ started: true }, 202);
  }

  // Knopf "Jetzt abgleichen" (Besitzer): Erlaubnis und Bremse prueft wl_steam_request mit dem Zugang des Nutzers
  const auth = req.headers.get('authorization') ?? '';
  const b = await req.json().catch(() => null);
  const list = String(b?.list || '');
  if (!/^[0-9a-f-]{36}$/i.test(list)) return json({ error: 'bad_list' }, 400);
  let ok: string;
  try { ok = await rpc('wl_steam_request', { p_list: list }, { apikey: ANON, Authorization: auth, 'Content-Type': 'application/json' }); }
  catch { return json({ error: 'no_access' }, 403); }
  if (ok !== 'ok') return json({ error: 'wait' }, 429);
  const rows: Row[] = await rpc('wl_steam_queue', { p_list: list, p_limit: 1 });
  if (!rows.length) return json({ error: 'no_steam' }, 400);
  try { return json(await syncOne(rows[0])); }
  catch (e) { return json({ error: e instanceof Fail ? e.code : 'failed' }, 503); }
});
