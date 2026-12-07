// Skeison Games, Sammlung: Referenzbild einer Yu-Gi-Oh!-Karte einmal von YGOPRODeck holen und selbst ablegen
// (YGOPRODeck verbietet das Verlinken ihrer Bilder). Ablage im oeffentlichen Bucket sc-ref als ygo/<id>.jpg; liegt
// das Bild schon dort, wird nichts geladen. Nur fuer angemeldete Nutzer (Verify JWT an), nur dieser eine Host.
// Eingabe: { "id": 89631146 }  Antwort: { "path": "ygo/89631146.jpg" }
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const auth = req.headers.get('Authorization') || '';
  const url = Deno.env.get('SUPABASE_URL')!;
  // Angemeldet? (Verify JWT prueft die Signatur, hier noch, dass es ein Nutzer ist)
  const user = await createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } }).auth.getUser();
  if (user.error || !user.data.user) return json({ error: 'not_authenticated' }, 401);

  let id = '';
  try { id = String((await req.json()).id ?? ''); } catch { /* leer */ }
  if (!/^\d{1,10}$/.test(id)) return json({ error: 'invalid_id' }, 400);
  const path = `ygo/${id}.jpg`;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const have = await admin.storage.from('sc-ref').list('ygo', { search: `${id}.jpg`, limit: 1 });
  if (have.data?.some((f) => f.name === `${id}.jpg`)) return json({ path, cached: true });

  // Kleine Fassung reicht fuer Vitrine und Bildvergleich (YGOPRODeck: hoechstens 20 Anfragen je Sekunde)
  const r = await fetch(`https://images.ygoprodeck.com/images/cards_small/${id}.jpg`, {
    signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'SkeisonGames/1.0 (skeison.de)' },
  }).catch(() => null);
  if (!r || !r.ok || !(r.headers.get('content-type') || '').startsWith('image/')) return json({ error: 'not_found' }, 404);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > 1_500_000) return json({ error: 'too_large' }, 413);
  const up = await admin.storage.from('sc-ref').upload(path, buf, { contentType: 'image/jpeg', upsert: true });
  if (up.error) return json({ error: 'storage' }, 500);
  return json({ path });
});
