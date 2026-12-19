// Einmalig nach dem Einspielen von malochcraft_zeitreihe.sql: die Tages-Schnappschuesse des Collectors als Vorlauf nachtragen.
// Ohne "platziert" und Advancements (die stehen nicht in den Schnappschuessen). node tools/malocha/verlauf-nachtragen.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flach, geaendert, stunde } from './verlauf.mjs';

const HEIM = path.join(os.homedir(), '.malochcraft'), SNAP = path.join(HEIM, 'snapshots');
const z = JSON.parse(fs.readFileSync(path.join(HEIM, 'supabase.json'), 'utf8'));
const staende = fs.readdirSync(SNAP).filter(f => f.startsWith('tag-') && f.endsWith('.json')).sort()
  .map(f => JSON.parse(fs.readFileSync(path.join(SNAP, f), 'utf8')));
let alt = {};
for (const s of staende) {
  const werte = flach(Object.entries(s.stand).map(([uuid, stats]) => ({ uuid, stats })));
  const d = geaendert(werte, alt); alt = werte;
  const r = await fetch(z.url.replace(/\/$/, '') + '/rest/v1/rpc/mc_zeitreihe_schreiben', { method: 'POST', headers: { apikey: z.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_seite: 'malochcraft-4', p_token: z.token, p_zeit: stunde(new Date(s.erstellt)), p_werte: d }) });
  if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 200).replace(z.token, '***'));
  console.log(s.erstellt + ': ' + Object.keys(d).length + ' Statistiken');
}
