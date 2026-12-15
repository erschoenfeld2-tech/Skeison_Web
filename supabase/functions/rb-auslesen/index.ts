// Rueckblicke (Gaming-Profil): nimmt Screenshots eines Jahresrueckblicks ("Wrapped") zum Auslesen an.
// Ausgelesen wird auf dem Server-PC von tools/rb-worker.js mit dem dort angemeldeten Claude Code (Abo, kein API-Schluessel),
// wie beim 3D-Druck. Diese Funktion bucht nur den Scan und legt den Auftrag an (Warteschlange: supabase/rb_worker.sql).
// Gespeichert wird erst im Browser nach "Uebernehmen" (rb_speichern).
//
// POST { pfade: ["<user_id>/<ordner>/1-ab12cd.jpg", ...] }   1 bis 6 Bilder, schon im privaten Bucket rb-bilder
// Antwort { ok: true, auftrag: "<uuid>", scans: { genutzt, limit } }. Die Seite fragt danach rb_auftrag_status(auftrag) ab,
//   bis status "fertig" (vorschlag: { erkannt, dienst, jahr, minuten, titel, werte, eintraege, hinweis }) oder "fehler" ist.
//   Jedes Feld im Vorschlag traegt "sicher" (true/false); unsichere Felder zeigt die Seite gelb.
// Fehler { error }: unauthorized, bad_input, scan_limit (10 Scans je Person und Kalenderjahr), offline (Worker seit
//   3 Minuten ohne Lebenszeichen; es wird nichts gebucht), upstream.
// Testmodus (nur lokal, Secret RB_TESTMODUS=1): sofort Beispieldaten als { ok, test, vorschlag }, bucht keinen Scan.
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
const TEST = Deno.env.get('RB_TESTMODUS') === '1';
const LIMIT = 10, MAX_BILDER = 6;
const PFAD = /^([0-9a-f-]{36})\/[0-9a-f-]{36}\/[0-9]{1,2}-[a-z0-9]{4,12}\.(jpg|png|webp)$/;

// ---------------------------------------------------------------- Hilfen
async function rpc(name: string, body: unknown) {
  const r = await fetch(`${SUPA}/rest/v1/rpc/${name}`, { method: 'POST',
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) { const m = (() => { try { return JSON.parse(t).message; } catch { return t; } })(); throw new Error(String(m || r.status)); }
  return t ? JSON.parse(t) : null;
}
async function scansGenutzt(me: string) {
  const jahr = Number(new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', year: 'numeric' }).format(new Date()));
  const r = await fetch(`${SUPA}/rest/v1/rb_scan?select=id&user_id=eq.${me}&jahr=eq.${jahr}`,
    { headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, Prefer: 'count=exact', Range: '0-0' } });
  const n = Number((r.headers.get('content-range') || '').split('/')[1]);
  return isFinite(n) ? n : 0;
}

// Liegengebliebene Uploads aufraeumen (Tab mitten im Scan geschlossen): Ordner der Person,
// deren Dateien alle aelter als 24 Stunden sind und zu keiner Zeile in rb_bild gehoeren.
// Laeuft nebenher bei jedem Scan, hoechstens 20 Ordner pro Aufruf; Fehler werden ignoriert.
async function aufraeumen(me: string, aktuell: string[]) {
  const H = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };
  const liste = async (prefix: string) => {
    const r = await fetch(`${SUPA}/storage/v1/object/list/rb-bilder`, { method: 'POST', headers: H,
      body: JSON.stringify({ prefix, limit: 100, offset: 0, sortBy: { column: 'name', order: 'asc' } }) });
    return r.ok ? (await r.json()) as { name: string; id: string | null; created_at?: string }[] : [];
  };
  const r = await fetch(`${SUPA}/rest/v1/rb_bild?select=pfad&user_id=eq.${me}`, { headers: H });
  if (!r.ok) return;
  const belegt = new Set(((await r.json()) as { pfad: string }[]).map((x) => x.pfad.split('/')[1]));
  aktuell.forEach((p) => belegt.add(p.split('/')[1]));
  const grenze = Date.now() - 24 * 3600 * 1000;
  const ordner = (await liste(`${me}/`)).filter((o) => o.id === null && /^[0-9a-f-]{36}$/.test(o.name) && !belegt.has(o.name)).slice(0, 20);
  const weg: string[] = [];
  for (const o of ordner) {
    const dateien = (await liste(`${me}/${o.name}/`)).filter((d) => d.id !== null);
    if (dateien.length && dateien.every((d) => d.created_at && Date.parse(d.created_at) < grenze)) dateien.forEach((d) => weg.push(`${me}/${o.name}/${d.name}`));
  }
  if (weg.length) await fetch(`${SUPA}/storage/v1/object/rb-bilder`, { method: 'DELETE', headers: H, body: JSON.stringify({ prefixes: weg }) });
}

// Testmodus: ein Spotify-Wrapped als Beispiel, zwei Felder unsicher (Form wie der Vorschlag des Workers)
function beispiel() {
  const e = (art: string, namen: string[], unsicher = -1) => namen.map((name, i) => ({ art, rang: i + 1, name, wert: '', sicher: i !== unsicher }));
  return {
    erkannt: true, dienst: { wert: 'spotify', sicher: true }, jahr: { wert: new Date().getFullYear(), sicher: true },
    minuten: { wert: 48210, sicher: true }, titel: { wert: '', sicher: true },
    werte: [{ l: 'Verschiedene Songs', v: '2.140', sicher: true }, { l: 'Top-Prozent der Hörer', v: '2 %', sicher: false }],
    eintraege: [...e('kuenstler', ['Linkin Park', 'Daft Punk', 'Billie Eilish', 'Kraftklub', 'Hans Zimmer'], 4),
      ...e('song', ['Numb – Linkin Park', 'One More Time – Daft Punk']), ...e('genre', ['Rock', 'Electronic', 'Soundtrack'])],
    hinweis: 'Testmodus: Beispieldaten, die Bilder wurden nicht ausgelesen.',
  };
}

// ---------------------------------------------------------------- Anfrage
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const auth = req.headers.get('authorization') ?? '';
  const who = await fetch(`${SUPA}/auth/v1/user`, { headers: { apikey: ANON, Authorization: auth } }).catch(() => null);
  if (!who?.ok) return json({ error: 'unauthorized' }, 401);
  const me = String((await who.json()).id || '');
  if (!/^[0-9a-f-]{36}$/.test(me)) return json({ error: 'unauthorized' }, 401);

  const b = await req.json().catch(() => null);
  const pfade: string[] = Array.isArray(b?.pfade) ? b.pfade.map(String) : [];
  if (!pfade.length || pfade.length > MAX_BILDER || new Set(pfade).size !== pfade.length) return json({ error: 'bad_input' }, 400);
  // nur Bilder im eigenen Ordner
  if (pfade.some((p) => { const m = p.match(PFAD); return !m || m[1] !== me; })) return json({ error: 'bad_input' }, 400);

  // nebenher aufraeumen, ohne die Antwort aufzuhalten
  const putzen = aufraeumen(me, pfade).catch(() => null);
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil?.(putzen);



  if (TEST) return json({ ok: true, test: true, vorschlag: beispiel(), scans: { genutzt: await scansGenutzt(me).catch(() => 0), limit: LIMIT } });

  // Server-PC aus? Dann gar nicht erst buchen
  const bereit = await rpc('rb_worker_bereit', {}).catch(() => null);
  if (bereit !== true) return json({ error: bereit === false ? 'offline' : 'upstream', scans: { genutzt: await scansGenutzt(me).catch(() => 0), limit: LIMIT } }, 503);

  // Scan buchen (Limit 10 je Kalenderjahr, mit Sperre gegen zwei gleichzeitige Uploads)
  let scan: number;
  try { scan = await rpc('rb_scan_buchen', { p_user: me }); }
  catch (e) { return (e as Error).message.includes('scan_limit') ? json({ error: 'scan_limit', scans: { genutzt: LIMIT, limit: LIMIT } }, 429) : json({ error: 'upstream' }, 502); }
  try {
    const auftrag = await rpc('rb_auftrag_neu', { p_user: me, p_scan: scan, p_pfade: pfade });
    return json({ ok: true, auftrag, scans: { genutzt: await scansGenutzt(me), limit: LIMIT } });
  } catch (e) {
    await rpc('rb_scan_zurueck', { p_id: scan }).catch(() => null);
    console.error('rb-auslesen', (e as Error).message);
    return json({ error: 'upstream' }, 502);
  }
});
