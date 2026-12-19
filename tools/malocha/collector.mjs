// Collector fuer Malochcraft 4: holt Spieler-Statistiken vom Server (G-Portal, FTP) NUR LESEND und schreibt
// site/malocha-craft/data/stats.json und ticker.json im Format aus site/malocha-craft/data/README.md.
//
//   node tools/malocha/collector.mjs                 FTP-Zugang aus C:\Users\tiny-lab\.malochcraft\ftp.txt (eine Zeile ftp://benutzer:passwort@host:port)
//   node tools/malocha/collector.mjs --pruefen       nur nachsehen, was auf dem Server liegt (schreibt nichts)
//   node tools/malocha/collector.mjs --lokal <ordner>  statt FTP einen heruntergeladenen Server-Ordner lesen (z. B. entpacktes ZIP)
//   weitere Optionen: --zugang <datei>  --ausgabe <ordner>  --schnappschuesse <ordner>  --hochladen (siehe malochcraft_stats.sql)
//
// Sicherheit: Der FTP-Teil kennt nur lesende Befehle (Liste unten); alles andere wirft einen Fehler, bevor es gesendet wird.
// Das Passwort wird nie ausgegeben, auch nicht in Fehlermeldungen.
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { pngLesen, kopfAusSkin, steveKopf } from './png.mjs';
import { flach, melden } from './verlauf.mjs';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HIER, '..', '..');
const HEIM = path.join(os.homedir(), '.malochcraft');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const PRUEFEN = args.includes('--pruefen');
const LOKAL = opt('--lokal', null);
const ZUGANG = opt('--zugang', path.join(HEIM, 'ftp.txt'));
const AUSGABE = opt('--ausgabe', path.join(REPO, 'site', 'malocha-craft', 'data'));
const SNAP = opt('--schnappschuesse', path.join(HEIM, 'snapshots'));
const JETZT = opt('--jetzt', null) ? new Date(opt('--jetzt')) : new Date();

// ---------------------------------------------------------------- FTP (nur lesen, passiv)
const ERLAUBT = new Set(['USER', 'PASS', 'TYPE', 'EPSV', 'PASV', 'MLSD', 'LIST', 'NLST', 'RETR', 'SIZE', 'MDTM', 'PWD', 'FEAT', 'OPTS', 'QUIT', 'NOOP', 'SYST']);
function zugangLesen(datei) {
  const roh = fs.readFileSync(datei, 'utf8').trim();
  let host, port = 21, user, pass;
  if (roh.startsWith('{')) { const j = JSON.parse(roh); host = j.host; port = +j.port || 21; user = j.user || j.benutzer; pass = j.passwort || j.password; }
  else { const u = new URL(roh.split(/\s+/)[0]); host = u.hostname; port = +u.port || 21; user = decodeURIComponent(u.username); pass = decodeURIComponent(u.password); }
  if (!host || !user || !pass) throw new Error('Zugangsdatei unvollstaendig (host, user, passwort)');
  return { host, port, user, pass };
}
class Ftp {
  constructor(z) { this.z = z; this.puffer = ''; this.warten = []; }
  verbinden() {
    return new Promise((ok, fail) => {
      this.s = net.connect({ host: this.z.host, port: this.z.port });
      this.s.setTimeout(30000, () => this.s.destroy(new Error('Zeitueberschreitung')));
      this.s.on('error', e => { const w = this.warten.shift(); if (w) w.fail(e); else fail(e); });
      this.s.on('data', d => this.daten(d));
      this.warten.push({ ok, fail });
    }).then(() => this.befehl('USER', this.z.user)).then(r => r.code === 331 ? this.befehl('PASS', this.z.pass) : r)
      .then(r => { if (r.code !== 230) throw new Error('Anmeldung abgelehnt (' + r.code + ')'); return this.befehl('TYPE', 'I'); });
  }
  daten(d) {
    this.puffer += d.toString('utf8');
    for (;;) {
      // Mehrzeilige Antworten: "123-..." bis "123 ..."
      const m = this.puffer.match(/^(\d{3})([ -])/); if (!m) { if (this.puffer.includes('\n')) this.puffer = this.puffer.slice(this.puffer.indexOf('\n') + 1); else return; continue; }
      let ende;
      if (m[2] === ' ') ende = this.puffer.indexOf('\n');
      else { const r = new RegExp('(^|\\n)' + m[1] + ' [^\\n]*\\n'); const x = r.exec(this.puffer); ende = x ? x.index + x[0].length - 1 : -1; }
      if (ende < 0) return;
      const text = this.puffer.slice(0, ende + 1); this.puffer = this.puffer.slice(ende + 1);
      const code = +m[1]; if (code >= 100 && code < 200) { const w = this.warten[0]; if (w && w.vorab) w.vorab(code); continue; }
      const w = this.warten.shift(); if (w) w.ok({ code, text: text.trim() });
    }
  }
  befehl(cmd, arg) {
    if (!ERLAUBT.has(cmd)) return Promise.reject(new Error('FTP-Befehl nicht erlaubt (nur lesen): ' + cmd));
    return new Promise((ok, fail) => { this.warten.push({ ok, fail }); this.s.write(cmd + (arg != null ? ' ' + arg : '') + '\r\n'); });
  }
  async datenkanal() {
    let r = await this.befehl('EPSV');
    if (r.code === 229) { const p = +r.text.match(/\|\|\|(\d+)\|/)[1]; return { host: this.z.host, port: p }; }
    r = await this.befehl('PASV');
    if (r.code !== 227) throw new Error('Passiver Modus geht nicht (' + r.code + ')');
    const n = r.text.match(/(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/).slice(1).map(Number);
    return { host: this.z.host, port: n[4] * 256 + n[5] }; // Server-IP aus PASV ignorieren (NAT), Host bleibt
  }
  async holen(cmd, arg) {
    const k = await this.datenkanal();
    const teile = []; let fertig;
    const sock = net.connect(k); const ende = new Promise((ok, fail) => { sock.on('end', ok); sock.on('close', ok); sock.on('error', fail); });
    sock.on('data', d => teile.push(d));
    await new Promise((ok, fail) => { sock.on('connect', ok); sock.on('error', fail); });
    const antwort = new Promise((ok, fail) => { this.warten.push({ ok, fail }); fertig = true; });
    if (!ERLAUBT.has(cmd)) throw new Error('FTP-Befehl nicht erlaubt: ' + cmd);
    this.s.write(cmd + (arg != null ? ' ' + arg : '') + '\r\n');
    const [r] = await Promise.all([antwort, ende]);
    if (r.code >= 400) { const e = new Error(cmd + ' ' + (arg || '') + ': ' + r.code); e.code = r.code; throw e; }
    return Buffer.concat(teile);
  }
  async liste(pfad) {
    try {
      const t = (await this.holen('MLSD', pfad)).toString('utf8');
      return t.split(/\r?\n/).filter(Boolean).map(z => {
        const i = z.indexOf(' '), fakten = Object.fromEntries(z.slice(0, i).split(';').filter(Boolean).map(f => f.split('=')).map(([a, b]) => [a.toLowerCase(), b]));
        return { name: z.slice(i + 1), ordner: /dir/i.test(fakten.type || ''), zeit: fakten.modify ? mlsdZeit(fakten.modify) : null, groesse: +fakten.size || 0 };
      }).filter(e => e.name !== '.' && e.name !== '..');
    } catch (e) {
      if (e.code && e.code !== 500 && e.code !== 502 && e.code !== 504) throw e;
      const t = (await this.holen('LIST', pfad)).toString('utf8');
      return t.split(/\r?\n/).filter(Boolean).map(z => { const f = z.split(/\s+/); return { name: f.slice(8).join(' '), ordner: z[0] === 'd', zeit: null, groesse: +f[4] || 0 }; })
        .filter(e => e.name && e.name !== '.' && e.name !== '..');
    }
  }
  async datei(pfad) { return this.holen('RETR', pfad); }
  ende() { try { this.s.write('QUIT\r\n'); this.s.end(); } catch {} }
}
function mlsdZeit(s) { return new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14))); }

// Einheitlicher Zugriff: FTP oder lokaler Ordner
async function quelle() {
  if (LOKAL) {
    const basis = path.resolve(LOKAL);
    return {
      art: 'lokal',
      liste: async p => fs.readdirSync(path.join(basis, p), { withFileTypes: true }).map(d => { const st = fs.statSync(path.join(basis, p, d.name)); return { name: d.name, ordner: d.isDirectory(), zeit: st.mtime, groesse: st.size }; }),
      datei: async p => fs.readFileSync(path.join(basis, p)),
      ende: () => {}
    };
  }
  if (!fs.existsSync(ZUGANG)) throw new Error('Keine Zugangsdatei: ' + ZUGANG + ' (eine Zeile ftp://benutzer:passwort@host:port)');
  const f = new Ftp(zugangLesen(ZUGANG));
  try { await f.verbinden(); } catch (e) { throw new Error('FTP: ' + String(e.message).replace(/PASS\s+\S+/g, 'PASS ***')); }
  return { art: 'ftp', liste: p => f.liste(p), datei: p => f.datei(p), ende: () => f.ende() };
}
const vorhanden = async (q, ordner, name) => { try { return (await q.liste(ordner)).find(e => e.name === name) || null; } catch { return null; } };

// ---------------------------------------------------------------- Auswerten
const ADV_MAX = { story: 16, nether: 24, end: 9, adventure: 46, husbandry: 30 }; // Stand 1.21/26.x, ohne Rezepte
// Blocke erkennen (Vanilla zaehlt "platziert" nicht): Items aus minecraft:used, die nach Block aussehen
const BLOCK_RE = /(planks|_log|_wood|stone|cobble|brick|tiles?$|glass|dirt|sand|gravel|clay|terracotta|concrete|wool|carpet|slab|stairs|_wall$|fence|door|trapdoor|torch|lantern|ladder|scaffolding|rail|chest|barrel|furnace|smoker|crafting_table|table$|_bed$|sign$|button|pressure_plate|leaves|sapling|_block$|deepslate|andesite|diorite|granite|tuff|basalt|blackstone|netherrack|end_stone|prismarine|quartz|obsidian|bookshelf|lectern|composter|hopper|dropper|dispenser|observer|piston|lever|repeater|comparator|redstone_lamp|target|anvil|grindstone|loom|cartograph|fletching|smithing|stonecutter|campfire|candle|flower_pot|pot$|lamp$|chain$|bars$|pane$|_ore$|hay_block|mushroom|moss|dripstone|calcite|amethyst|copper|mud|bamboo|cactus|pumpkin|melon|kelp|coral|grass|fern|flower|tulip|dandelion|poppy|orchid|allium|bluet|daisy|lily|rose|peony|lilac|sunflower|vine|torchflower|pitcher)/;
const NICHT_BLOCK = /(pickaxe|_axe$|shovel|_hoe$|sword|bow$|crossbow|trident|mace|shears|flint_and_steel|fishing_rod|bucket|boat|minecart$|_on_a_stick|spyglass|brush|shield|elytra|firework|ender_pearl|ender_eye|snowball|egg$|potion|bottle|bowl|stew|soup|bread|apple|carrot|potato|beef|pork|chicken|mutton|rabbit|cod$|salmon|cookie|pie$|berries|steak|kelp$|_seeds$|bone_meal|dye|book$|map$|compass|clock|name_tag|lead$|saddle|totem|wind_charge)/;
function platziert(stats) { let s = 0; for (const [k, v] of Object.entries(stats['minecraft:used'] || {})) { const id = k.replace('minecraft:', ''); if (BLOCK_RE.test(id) && !NICHT_BLOCK.test(id)) s += v; } return s; }
function diff(jetzt, alt) {
  if (!alt) return null;
  const o = {};
  for (const [kat, werte] of Object.entries(jetzt)) {
    const a = alt[kat] || {}, d = {};
    for (const [k, v] of Object.entries(werte)) { const x = v - (a[k] || 0); if (x > 0) d[k] = x; }
    o[kat] = d;
  }
  return o;
}
// Zeit in Berlin: Tag (JJJJ-MM-TT) und Wochenanfang (Montag)
function berlin(d) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(d).map(x => [x.type, x.value])); return p; }
function tagKey(d) { const p = berlin(d); return p.year + '-' + p.month + '-' + p.day; }
function wocheKey(d) {
  const p = berlin(d), wt = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday);
  const t = new Date(Date.UTC(+p.year, +p.month - 1, +p.day - wt)); return t.toISOString().slice(0, 10);
}
function advZeit(s) { const m = String(s).match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d\d)(\d\d)$/); return m ? new Date(m[1] + 'T' + m[2] + m[3] + ':' + m[4]) : null; }

// Ticker aus logs/latest.log: Beitritt/Verlassen, Advancements, Tode. Chat wird ignoriert.
const TOD = /^(\S+) (was slain by|was shot by|was blown up by|blew up|was killed|was fireballed|was pummeled|was stung|was squashed|was impaled|was skewered|was poked|was pricked|was struck by lightning|was frozen|was burnt|burned to death|went up in flames|walked into fire|tried to swim in lava|drowned|suffocated|was squished|starved to death|fell |hit the ground|experienced kinetic energy|died|withered away|froze to death|was obliterated|discovered the floor was lava|didn't want to live|went off with a bang|was roasted|left the confines)/;
function ticker(log, datum, namen) {
  const ein = [];
  for (const z of log.split(/\r?\n/)) {
    const m = z.match(/^\[(\d\d:\d\d:\d\d)\] \[Server thread\/INFO\](?: \[[^\]]+\])?: (?:System chat: )?(.*)$/); if (!m) continue; // ab 26.x mit Vorsatz 'System chat: '
    const zeit = new Date(datum + 'T' + m[1] + '+01:00'), t = m[2];
    let x;
    if ((x = t.match(/^(\S+) joined the game$/)) && namen.has(x[1])) ein.push({ zeit, art: 'beitritt', name: x[1], text: x[1] + ' hat den Server betreten' });
    else if ((x = t.match(/^(\S+) left the game$/)) && namen.has(x[1])) ein.push({ zeit, art: 'beitritt', name: x[1], text: x[1] + ' hat den Server verlassen' });
    else if ((x = t.match(/^(\S+) has (?:made the advancement|reached the goal|completed the challenge) \[(.+)\]$/)) && namen.has(x[1])) ein.push({ zeit, art: 'advancement', name: x[1], text: x[1] + ' hat „' + x[2] + '“ erzielt' });
    else if ((x = t.match(TOD)) && namen.has(x[1])) ein.push({ zeit, art: 'tod', name: x[1], text: t });
  }
  return ein.reverse().slice(0, 20).map(e => ({ zeit: e.zeit.toISOString(), art: e.art, name: e.name, text: e.text }));
}

// ---------------------------------------------------------------- Ablauf
const q = await quelle();
try {
  // --baum: Ordner bis Tiefe 2 anzeigen (nur Namen), zum Nachsehen
  if (args.includes('--baum')) {
    const wurzel = opt('--baum', '.') && !opt('--baum', '').startsWith('--') ? opt('--baum') : '.';
    for (const e of await q.liste(wurzel)) { console.log((e.ordner ? 'D ' : 'F ') + e.name + (e.ordner ? '/' : '  ' + e.groesse)); if (e.ordner) { try { for (const u of (await q.liste(wurzel + '/' + e.name)).slice(0, 40)) console.log('    ' + (u.ordner ? 'D ' : 'F ') + u.name + (u.ordner ? '/' : '  ' + u.groesse)); } catch (x) { console.log('    (nicht lesbar)'); } } }
    q.ende(); process.exit(0);
  }
  const props = (await vorhanden(q, '.', 'server.properties')) ? (await q.datei('server.properties')).toString('utf8') : '';
  const welt = ((props.match(/^level-name=(.*)$/m) || [])[1] || 'world').trim();
  // Ab Minecraft 26.x liegen Stats/Advancements unter <welt>/players/, vorher direkt unter <welt>/
  const SP = (await vorhanden(q, welt + '/players', 'stats')) ? welt + '/players' : welt;
  const statsListe = (await q.liste(SP + '/stats')).filter(e => e.name.endsWith('.json'));
  const advListe = await q.liste(SP + '/advancements').then(l => l.filter(e => e.name.endsWith('.json')), () => []);
  const cache = (await vorhanden(q, '.', 'usercache.json')) ? JSON.parse((await q.datei('usercache.json')).toString('utf8')) : [];
  const logInfo = await vorhanden(q, 'logs', 'latest.log');
  if (PRUEFEN) {
    const wurzel = await q.liste('.');
    console.log(JSON.stringify({ quelle: q.art, welt, ordner: SP, wurzel: wurzel.map(e => e.name + (e.ordner ? '/' : '')).sort(), statsDateien: statsListe.length, advancementDateien: advListe.length,
      usercache: cache.length, latestLog: !!logInfo, beispiel: statsListe[0] ? await (async () => { const j = JSON.parse((await q.datei(SP + '/stats/' + statsListe[0].name)).toString('utf8')); return { DataVersion: j.DataVersion, kategorien: Object.keys(j.stats || {}) }; })() : null }, null, 2));
    q.ende(); process.exit(0);
  }
  const namen = new Map(cache.map(c => [c.uuid, c.name]));
  const spieler = [];
  for (const e of statsListe) {
    const uuid = e.name.replace(/\.json$/, '');
    const roh = JSON.parse((await q.datei(SP + '/stats/' + e.name)).toString('utf8'));
    const stats = roh.stats || {};
    let adv = { kategorien: {}, neueste: [] };
    if (advListe.find(a => a.name === e.name)) {
      const a = JSON.parse((await q.datei(SP + '/advancements/' + e.name)).toString('utf8')), neu = [];
      for (const [id, w] of Object.entries(a)) {
        if (!w || w.done !== true || !id.startsWith('minecraft:') || id.includes('recipes/')) continue;
        const kat = id.slice(10).split('/')[0]; if (!(kat in ADV_MAX)) continue;
        adv.kategorien[kat] = (adv.kategorien[kat] || 0) + 1;
        const zeiten = Object.values(w.criteria || {}).map(advZeit).filter(Boolean).sort((x, y) => y - x);
        if (zeiten[0]) neu.push({ id, zeit: zeiten[0].toISOString() });
      }
      adv.neueste = neu.sort((x, y) => y.zeit.localeCompare(x.zeit)).slice(0, 5);
    }
    spieler.push({ uuid, name: namen.get(uuid) || uuid.slice(0, 8), zuletztOnline: e.zeit ? new Date(e.zeit).toISOString() : null, stats, advancements: adv });
  }

  // Spielerkoepfe: Skin ueber die offizielle Mojang-API (Profil je UUID), Gesicht + Hut-Ebene ausschneiden.
  // Profil hoechstens alle 24 h neu, Skin nur neu laden, wenn sich die Textur-Adresse geaendert hat. Im Browser kein Fremddienst noetig:
  // der 8x8-Kopf steht als data-URL in stats.json (kein Extra-Abruf), dazu data/koepfe/<uuid>.png (64x64) und steve.png als Ersatz.
  const koepfe = {};
  if (!args.includes('--ohne-koepfe')) {
    const cacheDatei = path.join(HEIM, 'koepfe.json');
    let cache = {}; try { cache = JSON.parse(fs.readFileSync(cacheDatei, 'utf8')); } catch {}
    const ordner = path.join(AUSGABE, 'koepfe'); fs.mkdirSync(ordner, { recursive: true });
    if (!fs.existsSync(path.join(ordner, 'steve.png'))) fs.writeFileSync(path.join(ordner, 'steve.png'), steveKopf(8));
    for (const p of spieler) {
      const c = cache[p.uuid] || {}, datei = path.join(ordner, p.uuid + '.png');
      try {
        if (!c.geprueft || JETZT - new Date(c.geprueft) > 864e5 || !c.klein) {
          const r = await fetch('https://sessionserver.mojang.com/session/minecraft/profile/' + p.uuid.replace(/-/g, ''));
          if (r.status === 200) {
            const j = await r.json(), tex = JSON.parse(Buffer.from((j.properties || []).find(x => x.name === 'textures').value, 'base64').toString('utf8'));
            const url = tex.textures && tex.textures.SKIN ? tex.textures.SKIN.url.replace(/^http:/, 'https:') : null;
            if (url && (url !== c.url || !c.klein || !fs.existsSync(datei))) {
              if (!/^https:\/\/textures\.minecraft\.net\/texture\/[0-9a-f]+$/.test(url)) throw new Error('unerwartete Skin-Adresse');
              const skin = pngLesen(Buffer.from(await (await fetch(url)).arrayBuffer()));
              fs.writeFileSync(datei, kopfAusSkin(skin, 8));
              c.klein = kopfAusSkin(skin, 1).toString('base64'); c.url = url;
            }
            if (!url) { c.url = null; c.klein = null; }
            c.geprueft = JETZT.toISOString();
          }
          cache[p.uuid] = c;
        }
      } catch (e) { console.warn('Kopf ' + p.name + ': ' + e.message); }
      if (c.klein) koepfe[p.uuid] = 'data:image/png;base64,' + c.klein;
    }
    fs.mkdirSync(HEIM, { recursive: true }); fs.writeFileSync(cacheDatei, JSON.stringify(cache));
  }

  // Schnappschuesse: je Tag und je Woche der Stand beim ersten Lauf (danach unveraendert)
  fs.mkdirSync(SNAP, { recursive: true });
  const jetztStand = Object.fromEntries(spieler.map(p => [p.uuid, p.stats]));
  function snapshot(name) {
    const f = path.join(SNAP, name + '.json');
    if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify({ erstellt: JETZT.toISOString(), stand: jetztStand }));
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  }
  const tagSnap = snapshot('tag-' + tagKey(JETZT)), wocheSnap = snapshot('woche-' + wocheKey(JETZT));
  // alte Schnappschuesse (aelter als 21 Tage) aufraeumen
  for (const f of fs.readdirSync(SNAP)) { const st = fs.statSync(path.join(SNAP, f)); if (JETZT - st.mtime > 21 * 864e5) fs.unlinkSync(path.join(SNAP, f)); }
  const zr = (s) => ({ stats: s, abgeleitet: { platziert: platziert(s) } });
  const aus = {
    beispiel: false,
    stand: JETZT.toISOString(),
    zeitraeume: {
      gesamt: 'seit Weltstart',
      woche: 'seit ' + new Date(wocheSnap.erstellt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' Uhr',
      heute: 'seit ' + new Date(tagSnap.erstellt).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }) + ' Uhr'
    },
    advancementsMax: ADV_MAX,
    spieler: spieler.map(p => ({
      uuid: p.uuid, name: p.name, zuletztOnline: p.zuletztOnline, kopf: koepfe[p.uuid] || null,
      zeitraeume: {
        gesamt: zr(p.stats),
        // Wer im Schnappschuss fehlt, ist neu: dann zaehlt alles
        woche: zr(diff(p.stats, wocheSnap.stand[p.uuid] || {})),
        heute: zr(diff(p.stats, tagSnap.stand[p.uuid] || {}))
      },
      advancements: p.advancements
    }))
  };
  fs.mkdirSync(AUSGABE, { recursive: true });
  fs.writeFileSync(path.join(AUSGABE, 'stats.json'), JSON.stringify(aus) + '\n');
  let tick = { beispiel: false, hinweis: '', eintraege: [] };
  if (logInfo) {
    const log = (await q.datei('logs/latest.log')).toString('utf8');
    tick.eintraege = ticker(log, tagKey(logInfo.zeit ? new Date(logInfo.zeit) : JETZT), new Set(spieler.map(p => p.name)));
    if (!tick.eintraege.length) tick.hinweis = 'Heute ist noch nichts passiert.';
  } else tick.hinweis = 'Kein Server-Log gefunden.';
  fs.writeFileSync(path.join(AUSGABE, 'ticker.json'), JSON.stringify(tick, null, 2) + '\n');
  // --hochladen: Ergebnis per RPC mc_stats_schreiben in die Datenbank (supabase/malochcraft_stats.sql).
  // Zugang in ~/.malochcraft/supabase.json: { "url": "https://...supabase.co", "key": "<publishable key>", "token": "<geheimer Token>" }
  if (args.includes('--hochladen')) {
    const z = JSON.parse(fs.readFileSync(opt('--supabase', path.join(HEIM, 'supabase.json')), 'utf8'));
    const r = await fetch(z.url.replace(/\/$/, '') + '/rest/v1/rpc/mc_stats_schreiben', { method: 'POST', headers: { apikey: z.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_seite: 'malochcraft-4', p_token: z.token, p_daten: aus, p_ticker: tick }) });
    if (!r.ok) throw new Error('Hochladen fehlgeschlagen: ' + r.status + ' ' + (await r.text()).slice(0, 200).replace(z.token, '***'));
    console.log('Hochgeladen.');
    // Verlaeufe (einmal je Stunde). Fehlt das SQL noch, laeuft der Rest trotzdem weiter.
    try {
      const n = await melden({ werte: flach(spieler.map(p => ({ uuid: p.uuid, stats: p.stats, platziert: platziert(p.stats), adv: Object.values(p.advancements.kategorien).reduce((x, y) => x + y, 0) }))),
        zeit: JETZT, standDatei: path.join(HEIM, 'verlauf-stand.json'), senden: async (zeit, werte) => {
          const v = await fetch(z.url.replace(/\/$/, '') + '/rest/v1/rpc/mc_zeitreihe_schreiben', { method: 'POST', headers: { apikey: z.key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ p_seite: 'malochcraft-4', p_token: z.token, p_zeit: zeit, p_werte: werte }) });
          if (!v.ok) throw new Error(v.status + ' ' + (await v.text()).slice(0, 200).replace(z.token, '***'));
        } });
      if (n) console.log('Verlauf: ' + n + ' Statistiken gemeldet.');
    } catch (e) { console.warn('Verlauf nicht gemeldet: ' + e.message); }
  }
  console.log('Collector: ' + spieler.length + ' Spieler, Welt "' + welt + '", ' + tick.eintraege.length + ' Ticker-Eintraege, Quelle ' + q.art + ' -> ' + AUSGABE);
} finally { q.ende(); }
