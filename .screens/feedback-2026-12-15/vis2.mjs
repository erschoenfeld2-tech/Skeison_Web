// Punkt 2: Besorgen-Termine im Wunschlisten-Kalender ohne Listen, bei denen alles Reservierte schon gekauft ist.
// Listen und Reservierungen werden abgefangen (nichts in der Datenbank), angemeldet als Eric (lokal).
import { chromium, SEITE, DIR, pruefe, fehlerZahl, sitzung, ctx } from './h.mjs';
const b = await chromium.launch({ channel: 'msedge', headless: true });
const tag = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const P = (id, name) => ({ id, name });
const LISTEN = [
  { id: '11111111-1111-1111-1111-111111111111', title: 'Geburtstag Gekauft', emoji: '🎂', event_date: tag(5), owner: P('a1111111-1111-1111-1111-111111111111', 'Gekauft-Gerda') },
  { id: '22222222-2222-2222-2222-222222222222', title: 'Geburtstag Offen', emoji: '🎁', event_date: tag(6), owner: P('a2222222-2222-2222-2222-222222222222', 'Offen-Otto') },
  { id: '33333333-3333-3333-3333-333333333333', title: 'Ohne Reservierung', emoji: '🎈', event_date: tag(7), owner: P('a3333333-3333-3333-3333-333333333333', 'Nichts-Nina') }];
const RES = [
  { item_id: 'i1', list_id: LISTEN[0].id, purchased: true }, { item_id: 'i2', list_id: LISTEN[0].id, purchased: true },
  { item_id: 'i3', list_id: LISTEN[1].id, purchased: true }, { item_id: 'i4', list_id: LISTEN[1].id, purchased: false }];
try {
  const p = await ctx(b, await sitzung('eric@skeison.test'), { viewport: { width: 1280, height: 900 } });
  await p.route(/\/rest\/v1\/wl_lists\?owner=neq\.[^&]+&archived=is\.false&event_date=not\.is\.null/, r => r.fulfill({ json: LISTEN }));
  await p.route(/\/rest\/v1\/rpc\/wl_my_reservations/, r => r.fulfill({ json: RES }));
  await p.goto(SEITE + '/wunschliste/?seite=geschenke'); await p.waitForTimeout(4000);
  const txt = await p.locator('#kalBox, .kal').first().innerText().catch(() => '');
  const kal = txt + ' ' + await p.evaluate(() => document.body.innerText);
  pruefe(!/Gekauft-Gerda/.test(kal), 'Liste mit allem gekauft: kein Besorgen-Termin');
  pruefe(/Offen-Otto/.test(kal), 'Liste mit noch Offenem: Termin bleibt');
  pruefe(/Nichts-Nina/.test(kal), 'Liste ohne eigene Reservierung: Termin bleibt');
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  await p.locator('#kalender').first().screenshot({ path: DIR + '2-besorgen-kalender.png' }).catch(() => p.screenshot({ path: DIR + '2-besorgen-kalender.png' }));
  if (p.fehler.length) console.log('Seitenfehler: ' + p.fehler.join(' | '));
} finally { await b.close(); }
process.exit(fehlerZahl() ? 1 : 0);
