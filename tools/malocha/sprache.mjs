// Deutsche Namen fuer Bloecke, Items, Kreaturen und Statistiken aus der offiziellen Sprachdatei (de_de.json) der Minecraft-Version.
// Schreibt site/malocha-craft/data/namen-de.json (nur die Schluessel, die die Seite braucht).
//   node tools/malocha/sprache.mjs            Version aus data/status.json, sonst die neueste Release-Version
//   node tools/malocha/sprache.mjs 26.4
// Quellen: piston-meta.mojang.com (Versionsliste) und resources.download.minecraft.net (Sprachdatei), beides offiziell von Mojang.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HIER, '..', '..', 'site', 'malocha-craft', 'data');
const json = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + ': ' + r.status); return r.json(); };

let version = process.argv[2];
if (!version) try { version = JSON.parse(fs.readFileSync(path.join(DATA, 'status.json'), 'utf8')).version; } catch {}
const manifest = await json('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
const v = manifest.versions.find(x => x.id === version) || manifest.versions.find(x => x.id === manifest.latest.release);
const info = await json(v.url), index = await json(info.assetIndex.url);
const obj = index.objects['minecraft/lang/de_de.json'];
if (!obj) throw new Error('de_de.json fehlt im Asset-Index');
const lang = await json('https://resources.download.minecraft.net/' + obj.hash.slice(0, 2) + '/' + obj.hash);

// block.minecraft.stone -> "minecraft:stone"; item.* und entity.* ebenso; stat.minecraft.play_time -> custom-Statistik
const namen = { version: v.id, quelle: 'de_de.json (Mojang)', dinge: {}, custom: {} };
for (const [k, t] of Object.entries(lang)) {
  let m;
  if ((m = k.match(/^(block|item|entity)\.minecraft\.([a-z0-9_]+)$/))) { const id = 'minecraft:' + m[2]; if (!namen.dinge[id] || m[1] === 'item') namen.dinge[id] = t; }
  else if ((m = k.match(/^stat\.minecraft\.([a-z0-9_]+)$/))) namen.custom['minecraft:' + m[1]] = t;
}
fs.writeFileSync(path.join(DATA, 'namen-de.json'), JSON.stringify(namen) + '\n');
console.log('namen-de.json: Version ' + v.id + ', ' + Object.keys(namen.dinge).length + ' Dinge, ' + Object.keys(namen.custom).length + ' Statistiken');
