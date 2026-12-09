// Kalender: eigene Termin-Details (Titel, Ort) verschluesselt speichern und nur dem Besitzer entschluesselt zeigen.
// Deploy mit Verify JWT AN. Secrets: KALENDER_TITEL_KEY (Base64, 32 Byte; Wert setzt Eric im Dashboard, nie im Repo),
// optional KALENDER_TITEL_KEY_VERSION / KALENDER_TITEL_KEY_V<n> fuer die Rotation (siehe _shared/kalender_crypto.ts).
// CORS nur fuer erlaubte Urspruenge: KALENDER_CORS_URSPRUENGE (kommagetrennt), Standard https://skeison.de und
// https://www.skeison.de. Lokale Tests setzen z. B. http://127.0.0.1:<port>; live bleibt die Variable leer.
//
// POST { "aktion": "liste", "von": ISO, "bis": ISO }                       (Zeitraum hoechstens 62 Tage)
//   -> { "termine": [{ id, source_id, start_at, end_at, ganztags, titel, ort }], "nicht_lesbar": n }
//   Liest mit dem JWT des Nutzers (also unter RLS: nur eigene Zeilen) und entschluesselt hier.
// POST { "aktion": "ersetzen", "source_id": uuid, "termine": [{ start, ende, ganztags, titel, ort }] }   (hoechstens 3000)
//   -> { "bloecke": n, "termine": n, "details": bool }
//   Fuer die ICS-Datei aus dem Browser (Quelle der Art ics_datei, gehoert dem Aufrufer). Aus allen Terminen werden Zeitbloecke
//   (ohne Text, Spannen ueber 14 Tage geteilt); Titel/Ort nur, wenn die Quelle "Details nur fuer mich" an hat. Titel und Ort
//   werden auf 200 Zeichen gekuerzt, verschluesselt (AAD user|source) und per service_role ueber kalender_quelle_ersetzen
//   atomar gespeichert. Spaetere Importer (Abschnitte 2-5) nutzen dieselbe Funktion ersetzen() serverseitig.
// Fehler und Logs enthalten nie Titel oder Orte.
import { entschluesseln, verschluesseln, vonHex, zuBase64, aktuelleVersion } from '../_shared/kalender_crypto.ts';

const URSPRUENGE = new Set((Deno.env.get('KALENDER_CORS_URSPRUENGE') || 'https://skeison.de,https://www.skeison.de')
  .split(',').map((u) => u.trim().replace(/\/+$/, '')).filter(Boolean));
// Nur ein erlaubter Ursprung bekommt Allow-Origin zurueck (nie '*'); ohne Origin-Kopf (Server) keine CORS-Koepfe
function corsFuer(req: Request): Record<string, string> {
  const o = req.headers.get('origin');
  const h: Record<string, string> = { Vary: 'Origin' };
  if (o && URSPRUENGE.has(o)) Object.assign(h, {
    'Access-Control-Allow-Origin': o,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '600',
  });
  return h;
}
const jsonMit = (cors: Record<string, string>, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const MAX_TERMINE = 3000, MAX_TEXT = 200, MAX_BODY = 2_000_000, TAG = 864e5;
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const zeit = (v: unknown) => { const t = typeof v === 'string' && v.length <= 40 ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
const text = (v: unknown) => typeof v === 'string' ? Array.from(v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()).slice(0, MAX_TEXT).join('') : '';
const log = (code: string, extra: Record<string, unknown> = {}) => console.error(JSON.stringify({ fn: 'kalender-privat', code, ...extra }));

// Als Nutzer lesen (RLS greift), Antwort als JSON
async function alsNutzer(jwt: string, path: string) {
  const r = await fetch(URL_ + path, { headers: { apikey: ANON || SERVICE, Authorization: jwt, Accept: 'application/json' } });
  if (!r.ok) throw new Error('rest_' + r.status);
  return r.json();
}

type Termin = { s: number; e: number; g: boolean; titel: string; ort: string };

// Zeitbloecke aus Terminen: nur Zeiten, lange Termine in Stuecke von hoechstens 14 Tagen
function bloecke(ts: Termin[]) {
  const out: { start_at: string; end_at: string; ganztags: boolean }[] = [];
  for (const t of ts) for (let a = t.s; a < t.e; a += 14 * TAG) out.push({ start_at: new Date(a).toISOString(), end_at: new Date(Math.min(t.e, a + 14 * TAG)).toISOString(), ganztags: t.g });
  return out;
}

// Gemeinsamer Weg fuer alle Importer: Termine pruefen, Details verschluesseln, atomar ersetzen (service_role).
export async function ersetzen(userId: string, quelle: { id: string; mit_details: boolean }, roh: unknown[]) {
  const ts: Termin[] = [];
  for (const x of roh) {
    const o = (x ?? {}) as Record<string, unknown>;
    const s = zeit(o.start), e = zeit(o.ende);
    if (s === null || e === null || e <= s) continue;
    ts.push({ s, e, g: o.ganztags === true, titel: text(o.titel), ort: text(o.ort) });
  }
  const events = [];
  if (quelle.mit_details) {
    for (const t of ts) {
      if (t.e - t.s > 14 * TAG) continue;   // Details nur fuer Termine bis 14 Tage (wie in der Datenbank)
      events.push({ start_at: new Date(t.s).toISOString(), end_at: new Date(t.e).toISOString(), ganztags: t.g,
        titel_enc: zuBase64(await verschluesseln(t.titel || 'Termin', userId, quelle.id)),
        ort_enc: t.ort ? zuBase64(await verschluesseln(t.ort, userId, quelle.id)) : null, schluessel_version: aktuelleVersion() });
    }
  }
  const r = await fetch(URL_ + '/rest/v1/rpc/kalender_quelle_ersetzen', {
    method: 'POST', headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_source: quelle.id, p_blocks: bloecke(ts), p_events: events }),
  });
  if (!r.ok) {
    const f = await r.json().catch(() => ({}));
    throw new Error(/pausiert/.test(String(f.message ?? '')) ? 'pausiert' : 'speichern_' + r.status);
  }
  return r.json();
}

Deno.serve(async (req: Request) => {
  const cors = corsFuer(req);  // je Anfrage (keine geteilte Variable zwischen parallelen Anfragen)
  const json = (body: unknown, status = 200) => jsonMit(cors, body, status);
  const herkunft = req.headers.get('origin');
  if (herkunft && !URSPRUENGE.has(herkunft)) return json({ error: 'origin' }, 403);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return json({ error: 'zu_gross' }, 413);
  const jwt = req.headers.get('authorization') ?? '';
  const who = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: ANON || SERVICE, Authorization: jwt } }).catch(() => null);
  if (!who?.ok) return json({ error: 'unauthorized' }, 401);
  const me = (await who.json()).id as string;
  if (!isId(me)) return json({ error: 'unauthorized' }, 401);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: 'zu_gross' }, 413);
  let b: Record<string, unknown>;
  try { b = JSON.parse(raw); } catch { return json({ error: 'bad_request' }, 400); }

  try {
    if (b.aktion === 'liste') {
      const von = zeit(b.von), bis = zeit(b.bis);
      if (von === null || bis === null || bis <= von || bis - von > 62 * TAG) return json({ error: 'zeitraum' }, 400);
      const rows = await alsNutzer(jwt, '/rest/v1/calendar_events_private?select=id,user_id,source_id,start_at,end_at,ganztags,titel_enc,ort_enc' +
        `&start_at=lt.${encodeURIComponent(new Date(bis).toISOString())}&end_at=gt.${encodeURIComponent(new Date(von).toISOString())}&order=start_at&limit=3000`) as
        { id: string; user_id: string; source_id: string; start_at: string; end_at: string; ganztags: boolean; titel_enc: string; ort_enc: string | null }[];
      const termine = []; let kaputt = 0;
      for (const r of rows) {
        if (r.user_id !== me) { kaputt++; continue; }   // RLS sollte das schon verhindern
        try {
          termine.push({ id: r.id, source_id: r.source_id, start_at: r.start_at, end_at: r.end_at, ganztags: r.ganztags,
            titel: await entschluesseln(vonHex(r.titel_enc), me, r.source_id),
            ort: r.ort_enc ? await entschluesseln(vonHex(r.ort_enc), me, r.source_id) : '' });
        } catch { kaputt++; }
      }
      if (kaputt) log('nicht_lesbar', { anzahl: kaputt });
      return json({ termine, nicht_lesbar: kaputt });
    }

    if (b.aktion === 'ersetzen') {
      if (!isId(b.source_id) || !Array.isArray(b.termine)) return json({ error: 'bad_request' }, 400);
      if (b.termine.length > MAX_TERMINE) return json({ error: 'zu_viele' }, 400);
      // gehoert die Quelle dem Aufrufer? (Lesen mit seinem JWT, also unter RLS)
      const q = (await alsNutzer(jwt, `/rest/v1/calendar_sources?id=eq.${b.source_id}&select=id,user_id,art,mit_details,status`))[0];
      if (!q || q.user_id !== me) return json({ error: 'not_found' }, 404);
      if (q.art !== 'ics_datei') return json({ error: 'falsche_art' }, 400);
      if (q.status === 'pausiert') return json({ error: 'pausiert' }, 409);
      return json(await ersetzen(me, q, b.termine));
    }
    return json({ error: 'bad_request' }, 400);
  } catch (e) {
    const code = e instanceof Error ? e.message.replace(/[^a-z0-9_]/gi, '').slice(0, 40) : 'fehler';
    log(code);
    if (code === 'pausiert') return json({ error: 'pausiert' }, 409);
    if (/^schluessel/.test(code)) return json({ error: 'nicht_eingerichtet' }, 503);
    return json({ error: 'fehler' }, 502);
  }
});
