// Verlaeufe: aus dem Gesamtstand aller Spieler flache Werte bilden und nur Aenderungen melden (supabase/malochcraft_zeitreihe.sql).
import fs from 'node:fs';

const kurz = k => k.replace(/^minecraft:/, '');

// spieler: [{uuid, stats, platziert, adv}] -> { "mined/stone": {uuid: n}, "mined/*": {...}, "abgeleitet/...": {...} }
export function flach(spieler) {
  const o = {};
  const setze = (k, u, v) => { if (v > 0) (o[k] || (o[k] = {}))[u] = v; };
  for (const p of spieler) {
    let strecke = 0;
    for (const [kat, werte] of Object.entries(p.stats || {})) {
      let summe = 0;
      for (const [id, v] of Object.entries(werte)) {
        setze(kurz(kat) + '/' + kurz(id), p.uuid, v); summe += v;
        if (kat === 'minecraft:custom' && /_one_cm$/.test(id) && !/fall_one_cm$/.test(id)) strecke += v;
      }
      if (kat !== 'minecraft:custom') setze(kurz(kat) + '/*', p.uuid, summe);
    }
    setze('abgeleitet/strecke', p.uuid, strecke);
    setze('abgeleitet/platziert', p.uuid, p.platziert);
    setze('abgeleitet/adv', p.uuid, p.adv);
  }
  return o;
}

export function geaendert(neu, alt) {
  const o = {};
  for (const [k, werte] of Object.entries(neu)) for (const [u, v] of Object.entries(werte)) {
    if (!alt[k] || alt[k][u] !== v) (o[k] || (o[k] = {}))[u] = v;
  }
  return o;
}

export const stunde = d => d.toISOString().slice(0, 13) + ':00:00.000Z';

// Hoechstens einmal je Stunde senden; der gemerkte Stand wird nur nach Erfolg fortgeschrieben.
export async function melden({ werte, zeit, standDatei, senden }) {
  let alt = { stunde: null, werte: {} };
  try { alt = JSON.parse(fs.readFileSync(standDatei, 'utf8')); } catch {}
  const s = stunde(zeit);
  if (alt.stunde && s <= alt.stunde) return 0;
  const d = geaendert(werte, alt.werte || {});
  if (Object.keys(d).length) await senden(s, d);
  fs.writeFileSync(standDatei, JSON.stringify({ stunde: s, werte }));
  return Object.keys(d).length;
}
