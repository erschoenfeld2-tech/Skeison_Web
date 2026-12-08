// Scan-Pruefstand fuer Skeison Games (NUR lokal): schickt fotoaehnliche Kamerabilder echter Karten als kuenstliche Kamera
// durch den echten Scan-Ablauf der Seite (Kamera -> Aufnehmen -> Texterkennung -> Datenbank -> Vorschlaege -> Bildvergleich)
// und misst: erkannt richtig (Platz 1) / richtig auf Platz 2-3 / falsch / nicht erkannt, Abzeichen-Quote, Zeit.
//   node games-scan-messung.mjs <ordner-mit-fotos-json> <stufe> [seite] [ergebnis.json]
// <ordner>: enthaelt fotos-<stufe>.json und fotos/*.y4m (erzeugt von einem eigenen Bildskript; Kartenbilder kommen von
// TCGdex, Scryfall und YGOPRODeck und gehoeren nicht ins Repo). Seite: Standard http://127.0.0.1:5594/games/ (Testumgebung).
// Speichert nichts: jede erkannte Karte wird bis zum Bildvergleich gefuehrt und dann verworfen.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const PW_DIR = process.env.PW_DIR || 'C:/Users/tiny-lab/skeison-dev/repo/hosting/test';
const { chromium } = createRequire(path.join(PW_DIR, 'package.json'))('playwright-core');
const [, , DIR, STUFE = 'normal', SEITE = 'http://127.0.0.1:5594/games/', AUS] = process.argv;
const PW = process.env.TEST_PW || 'lokal-test-1'; // lokales Testkonto aus testdaten.sql
const fotos = JSON.parse(fs.readFileSync(path.join(DIR, `fotos-${STUFE}.json`), 'utf8'));
const NUR = process.env.NUR ? new Set(process.env.NUR.split(',').map(Number)) : null;
const kamera = path.resolve(DIR, 'fotos', 'kamera-aktuell.y4m'); // Edge braucht einen absoluten Pfad
fs.copyFileSync(path.join(DIR, 'fotos', fotos[0].foto), kamera);
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + kamera] });
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, permissions: ['camera'] });
// Handy hochkant (Fotos 1080 x 1920): Android liefert dann hochkant Bilder; die kuenstliche Kamera wuerde das Bild auf
// die angefragten 1920 x 1080 zuschneiden, daher hier hochkant anfragen
if (fs.readFileSync(kamera).toString('latin1', 0, 40).includes('W1080 H1920')) {
  await ctx.addInitScript(() => {
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => gum(c && c.video ? Object.assign({}, c, { video: Object.assign({}, c.video, { width: { ideal: 1080 }, height: { ideal: 1920 } }) }) : c);
  });
}
const p = await ctx.newPage();
p.on('pageerror', e => console.log('Seitenfehler: ' + e.message));
await p.goto(SEITE);
await p.fill('#em', 'eric@skeison.test'); await p.fill('#pw', PW);
await p.click('#login button[type=submit]');
await p.waitForSelector('#startForm, .meet-bar', { timeout: 30000 });
await p.click('#tabs [data-v="sammlung"]');
await p.waitForSelector('.sc-shelf', { timeout: 30000 });
const KAT = { pokemon: 'pokemon', magic: 'magic', yugioh: 'yugioh' };
// Yu-Gi-Oh!: YGOPRODeck loest einen Set-Code oft auf eine Alternativbild-ID derselben Karte auf; richtig ist der Treffer
// fuer genau den aufgedruckten Code (data-set endet auf /<code>)
const richtig = (f, k) => f.cat === 'magic' ? k.set === f.set + '/' + f.cn || k.ref === f.id : k.ref === f.id || (f.cat === 'yugioh' && k.set.endsWith('/' + f.code));
const zeilen = [];
for (const f of fotos) {
  if (NUR && !NUR.has(f.n)) continue;
  fs.copyFileSync(path.join(DIR, 'fotos', f.foto), kamera);
  await p.click(`[data-sc-cat="${KAT[f.cat]}"]`);
  await p.click('[data-sc-scan]');
  await p.waitForSelector('#scShoot:not([disabled])', { timeout: 20000 });
  await p.waitForFunction(() => document.getElementById('scVideo').videoWidth > 0);
  await p.waitForTimeout(700);
  const t0 = Date.now();
  await p.click('#scShoot');
  await p.waitForFunction(() => { const s = document.getElementById('scStat'); return s && !/Lese Nummer|Prüfe ähnliche/.test(s.textContent); }, null, { timeout: 120000 });
  const zeit = (Date.now() - t0) / 1000;
  fs.mkdirSync(path.join(DIR, 'aufnahmen'), { recursive: true });
  const shot = await p.getAttribute('#scShot', 'src'); if (shot) fs.writeFileSync(path.join(DIR, 'aufnahmen', STUFE + '-' + f.n + '.jpg'), Buffer.from(shot.split(',')[1], 'base64'));
  const stat = (await p.textContent('#scStat')).trim();
  const kand = await p.$$eval('#scRes .sc-cand', b => b.map(x => ({ ref: x.dataset.ref, set: x.dataset.set, name: x.querySelector('b').textContent })));
  const platz = kand.findIndex(k => richtig(f, k)) + 1;
  let ergebnis = !/Erkannt/.test(stat) ? 'nicht erkannt' : platz === 1 ? 'richtig (1)' : platz > 1 && platz <= 3 ? 'richtig (2-3)' : platz > 3 ? 'richtig (>3)' : 'falsch';
  let score = null, abzeichen = false;
  if (platz) {
    await p.click(`#scRes .sc-cand:nth-child(${platz})`);
    await p.waitForSelector('.sc-pair', { timeout: 90000 });
    const notiz = await p.textContent('#dlgBody');
    const m = /Bildvergleich (\d+) %/.exec(notiz); score = m ? +m[1] : null; abzeichen = /Abzeichen „Gescannt“\./.test(notiz) && !/ohne Abzeichen/.test(notiz);
  }
  const z = { n: f.n, cat: f.cat, karte: f.name + ' (' + (f.cat === 'magic' ? f.set + ' ' + f.cn : f.cat === 'yugioh' ? f.code : f.id) + ')', ergebnis, platz, gelesen: stat.replace(/^Erkannt: /, ''), score, abzeichen, zeit,
    vorn: kand[0] ? kand[0].name : '' };
  zeilen.push(z);
  console.log([z.n, z.cat, z.karte, z.ergebnis, z.gelesen, z.score == null ? '-' : z.score + ' %', z.abzeichen ? 'Abzeichen' : '', z.zeit.toFixed(1) + ' s'].join(' | '));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  if (await p.$('dialog[open]')) { await p.click('dialog[open] [data-close]').catch(() => {}); await p.waitForTimeout(300); }
}
await browser.close();
const sum = (cat) => {
  const z = zeilen.filter(x => !cat || x.cat === cat), n = z.length || 1, c = e => z.filter(x => x.ergebnis === e).length;
  return { n: z.length, richtig1: c('richtig (1)'), richtig23: c('richtig (2-3)'), falsch: c('falsch') + c('richtig (>3)'), nicht: c('nicht erkannt'), abzeichen: z.filter(x => x.abzeichen).length,
    zeit: +(z.reduce((s, x) => s + x.zeit, 0) / n).toFixed(1) };
};
const ges = { stufe: STUFE, alle: sum(), pokemon: sum('pokemon'), magic: sum('magic'), yugioh: sum('yugioh'), zeilen };
console.log(JSON.stringify({ alle: ges.alle, pokemon: ges.pokemon, magic: ges.magic, yugioh: ges.yugioh }));
if (AUS) fs.writeFileSync(AUS, JSON.stringify(ges, null, 1));
