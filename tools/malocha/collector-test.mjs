// Test fuer collector.mjs ohne echten Server: baut eine kleine Beispielwelt, startet einen Test-FTP-Server (nur auf 127.0.0.1)
// und prueft Ausgabe, Schnappschuesse (Woche/Heute), Ticker und dass nur lesende FTP-Befehle ankommen.
//   node tools/malocha/collector-test.mjs
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'mc4-collector-'));
const WELT = path.join(T, 'server'), AUS = path.join(T, 'aus'), SNAP = path.join(T, 'snap');
let fehler = 0; const ok = (c, t) => { console.log((c ? 'ok     ' : 'FEHLER ') + t); if (!c) fehler++; };

// ---- Beispielwelt
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
function stats(spielzeit, abgebaut) {
  return { stats: { 'minecraft:custom': { 'minecraft:play_time': spielzeit, 'minecraft:deaths': 2, 'minecraft:jump': 300, 'minecraft:walk_one_cm': 500000 },
    'minecraft:mined': { 'minecraft:stone': abgebaut, 'minecraft:deepslate_diamond_ore': 3 }, 'minecraft:used': { 'minecraft:cobblestone': 120, 'minecraft:oak_planks': 30, 'minecraft:iron_pickaxe': abgebaut, 'minecraft:bread': 9 },
    'minecraft:killed': { 'minecraft:zombie': 7 }, 'minecraft:killed_by': { 'minecraft:creeper': 1 } }, DataVersion: 4440 };
}
function welt(zeitA) {
  fs.mkdirSync(path.join(WELT, 'malochwelt', 'players', 'stats'), { recursive: true });
  fs.mkdirSync(path.join(WELT, 'malochwelt', 'players', 'advancements'), { recursive: true });
  fs.mkdirSync(path.join(WELT, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(WELT, 'server.properties'), 'motd=Malochcraft 4\nlevel-name=malochwelt\n');
  fs.writeFileSync(path.join(WELT, 'malochwelt', 'players', 'stats', A + '.json'), JSON.stringify(stats(zeitA, 400)));
  fs.writeFileSync(path.join(WELT, 'malochwelt', 'players', 'stats', B + '.json'), JSON.stringify(stats(36000, 50)));
  fs.writeFileSync(path.join(WELT, 'malochwelt', 'players', 'advancements', A + '.json'), JSON.stringify({
    'minecraft:story/root': { criteria: { crafting_table: '2026-12-14 20:00:00 +0100' }, done: true },
    'minecraft:story/mine_stone': { criteria: { get_stone: '2026-12-14 20:05:00 +0100' }, done: true },
    'minecraft:story/mine_diamond': { criteria: { diamond: '2026-12-14 21:00:00 +0100' }, done: false },
    'minecraft:recipes/misc/torch': { criteria: { x: '2026-12-14 20:00:00 +0100' }, done: true }, DataVersion: 4440 }));
  fs.writeFileSync(path.join(WELT, 'usercache.json'), JSON.stringify([{ name: 'Testkroete', uuid: A, expiresOn: '2027-01-01 00:00:00 +0100' }, { name: 'Zweiter', uuid: B, expiresOn: '2027-01-01 00:00:00 +0100' }]));
  fs.writeFileSync(path.join(WELT, 'logs', 'latest.log'), [
    '[20:00:01] [Server thread/INFO]: System chat: Testkroete joined the game',
    '[20:01:00] [Server thread/INFO]: <Testkroete> geheimer Chat',
    '[20:05:00] [Server thread/INFO]: Testkroete has made the advancement [Stone Age]',
    '[20:10:00] [Server thread/INFO]: Zweiter was slain by Zombie',
    '[20:20:00] [Server thread/INFO]: Testkroete left the game'].join('\n'));
}
welt(72000);

// ---- Test-FTP-Server (MLSD, RETR, EPSV; alles Schreibende wird abgelehnt und gemerkt)
const empfangen = [];
const srv = net.createServer(c => {
  let pasv = null, cwd = WELT;
  c.on('error', () => {}); c.write('220 Test\r\n');
  c.on('data', d => d.toString().split('\r\n').filter(Boolean).forEach(async zeile => {
    const [cmd, ...rest] = zeile.split(' '); const arg = rest.join(' '); empfangen.push(cmd.toUpperCase());
    const daten = (fn) => { const p = pasv; pasv = null; p.then(s => { c.write('150 ok\r\n'); try { s.end(fn()); c.write('226 fertig\r\n'); } catch { s.destroy(); c.write('550 nicht gefunden\r\n'); } }); };
    switch (cmd.toUpperCase()) {
      case 'USER': return c.write('331 pass\r\n');
      case 'PASS': return c.write(arg === 'testpasswort' ? '230 drin\r\n' : '530 nein\r\n');
      case 'TYPE': return c.write('200 ok\r\n');
      case 'EPSV': {
        const ds = net.createServer(); pasv = new Promise(ok => ds.once('connection', s => { s.on('error', () => {}); ds.close(); ok(s); }));
        ds.listen(0, '127.0.0.1', () => c.write('229 Entering Extended Passive Mode (|||' + ds.address().port + '|)\r\n')); return;
      }
      case 'MLSD': return daten(() => fs.readdirSync(path.join(cwd, arg)).map(n => { const st = fs.statSync(path.join(cwd, arg, n)); return 'type=' + (st.isDirectory() ? 'dir' : 'file') + ';size=' + st.size + ';modify=20261215180000; ' + n; }).join('\r\n') + '\r\n');
      case 'RETR': return daten(() => fs.readFileSync(path.join(cwd, arg)));
      case 'QUIT': c.write('221 tschuess\r\n'); return c.end();
      default: return c.write('502 nicht unterstuetzt\r\n');
    }
  }));
});
await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
const ZUG = path.join(T, 'ftp.txt');
fs.writeFileSync(ZUG, 'ftp://tester:testpasswort@127.0.0.1:' + srv.address().port + '\n');

const lauf = (...x) => new Promise((ok, fail) => {
  import('node:child_process').then(({ execFile }) => execFile(process.execPath, [path.join(HIER, 'collector.mjs'), '--zugang', ZUG, '--ausgabe', AUS, '--schnappschuesse', SNAP, '--ohne-koepfe', ...x], { encoding: 'utf8' }, (e, out, err) => e ? fail(new Error(err || e.message)) : ok(out)));
});

// 1) Pruefen
const p = JSON.parse(await lauf('--pruefen'));
ok(p.welt === 'malochwelt' && p.statsDateien === 2 && p.advancementDateien === 1 && p.usercache === 2 && p.latestLog, 'Pruefen findet Welt, 2 Stats, Advancements, usercache, Log');
ok(p.beispiel.DataVersion === 4440 && p.beispiel.kategorien.includes('minecraft:custom'), 'Format der Stats-Datei erkannt');
ok(!fs.existsSync(path.join(AUS, 'stats.json')), 'Pruefen schreibt nichts');

// 2) Erster Lauf
const out1 = await lauf('--jetzt', '2026-12-15T18:00:00+01:00');
ok(!/testpasswort/.test(out1), 'Passwort taucht in der Ausgabe nicht auf');
let s = JSON.parse(fs.readFileSync(path.join(AUS, 'stats.json'), 'utf8'));
const kr = s.spieler.find(x => x.name === 'Testkroete');
ok(s.beispiel === false && s.spieler.length === 2, 'stats.json: echte Daten, 2 Spieler');
ok(kr && kr.zeitraeume.gesamt.stats['minecraft:custom']['minecraft:play_time'] === 72000, 'Spielzeit uebernommen, Name aus usercache');
ok(kr.zeitraeume.gesamt.abgeleitet.platziert === 150, 'Platziert = Block-Items (ohne Werkzeug und Brot)');
ok(kr.advancements.kategorien.story === 2 && kr.advancements.neueste[0].id === 'minecraft:story/mine_stone', 'Advancements: nur done, ohne Rezepte, neueste zuerst');
ok(Object.keys(kr.zeitraeume.heute.stats['minecraft:custom'] || {}).length === 0, 'Heute beim ersten Lauf leer');
const t = JSON.parse(fs.readFileSync(path.join(AUS, 'ticker.json'), 'utf8'));
ok(t.eintraege.length === 4 && t.eintraege[0].text.includes('verlassen') && !JSON.stringify(t).includes('geheimer Chat'), 'Ticker: 4 Ereignisse, neueste zuerst, kein Chat');

// 3) Zweiter Lauf am selben Tag mit mehr Spielzeit
welt(72000 + 36000);
await lauf('--jetzt', '2026-12-15T20:00:00+01:00');
s = JSON.parse(fs.readFileSync(path.join(AUS, 'stats.json'), 'utf8'));
ok(s.spieler.find(x => x.name === 'Testkroete').zeitraeume.heute.stats['minecraft:custom']['minecraft:play_time'] === 36000, 'Heute = Zuwachs seit dem Tages-Schnappschuss');
ok(s.spieler.find(x => x.name === 'Testkroete').zeitraeume.woche.stats['minecraft:custom']['minecraft:play_time'] === 36000, 'Woche = Zuwachs seit Wochen-Schnappschuss');

// 4) Lokaler Ordner statt FTP
fs.rmSync(AUS, { recursive: true });
execFileSync(process.execPath, [path.join(HIER, 'collector.mjs'), '--lokal', WELT, '--ausgabe', AUS, '--schnappschuesse', SNAP, '--ohne-koepfe', '--jetzt', '2026-12-15T20:00:00+01:00']);
ok(JSON.parse(fs.readFileSync(path.join(AUS, 'stats.json'), 'utf8')).spieler.length === 2, '--lokal liest denselben Ordner');

// 5) Nur lesende Befehle
const schreibend = empfangen.filter(c => !['USER', 'PASS', 'TYPE', 'EPSV', 'PASV', 'MLSD', 'LIST', 'RETR', 'QUIT'].includes(c));
ok(schreibend.length === 0, 'nur lesende FTP-Befehle gesendet (' + [...new Set(empfangen)].join(', ') + ')');
// Falsches Passwort: verstaendlicher Fehler ohne Passwort
fs.writeFileSync(ZUG, 'ftp://tester:falsch@127.0.0.1:' + srv.address().port);
const f = await lauf().then(() => '', e => e.message);
ok(/Anmeldung abgelehnt/.test(f) && !/falsch/.test(f), 'falsches Passwort: klare Meldung, Passwort nicht ausgegeben');

// 6) Kopf aus Skin: Gesicht rot, Hut-Ebene halb durchsichtig blau, nur oben links
const { pngLesen, pngSchreiben, kopfAusSkin, steveKopf } = await import('./png.mjs');
const skin = Buffer.alloc(64 * 64 * 4);
for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) skin.set([200, 0, 0, 255], (y * 64 + x) * 4);
skin.set([0, 0, 255, 128], (8 * 64 + 40) * 4);
const k = pngLesen(kopfAusSkin(pngLesen(pngSchreiben(64, 64, skin)), 8));
ok(k.breite === 64 && k.px[0] < 150 && k.px[2] > 100 && k.px[(10 * 64 + 10) * 4] === 200, 'Kopf: Gesicht + Hut-Ebene, 64x64, PNG lesen/schreiben');
ok(pngLesen(steveKopf(8)).breite === 64, 'Steve-Ersatz');

srv.close(); fs.rmSync(T, { recursive: true, force: true });
console.log(fehler ? fehler + ' FEHLER' : 'alles ok');
process.exit(fehler ? 1 : 0);
