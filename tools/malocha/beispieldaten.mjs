// Erzeugt BEISPIELDATEN fuer site/malocha-craft/data/stats.json und ticker.json (erfundene Spieler, fester Zufalls-Seed).
// Das Format entspricht dem, was der spaetere Collector aus world/stats/<uuid>.json, world/advancements/<uuid>.json
// und usercache.json erzeugt (siehe site/malocha-craft/data/README.md).  node tools/malocha/beispieldaten.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'site', 'malocha-craft', 'data');
let seed = 4242;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const ri = (a, b) => Math.floor(a + rnd() * (b - a + 1));
const pick = arr => arr[Math.floor(rnd() * arr.length)];
const uuid = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(rnd() * 16).toString(16));

const NAMEN = ['Kroetenkoenig', 'MossyMaloche', 'Blockbert', 'Lurchi_42', 'Schaufelschorsch', 'TeichTim', 'Nachtkraehe', 'Ziegelzora', 'Pilzpaula', 'Redstonerudi'];
// Spielertyp: Fleiss (Spielzeit), Bauen, Kaempfen, Reisen
const TYP = [[1.6, 1.2, 1.4, 1.1], [1.2, 1.6, .7, .8], [1.1, .6, 1.2, 1.6], [.9, .8, 1.7, .9], [1.0, 1.1, .8, .7], [.7, .9, .5, 1.3], [1.3, .5, 1.6, 1.0], [.8, 1.8, .4, .6], [.5, .7, .6, .8], [.35, .6, .5, .4]];
const BLOECKE = { stone: 9, deepslate: 5, dirt: 4, grass_block: 2, oak_log: 1.4, birch_log: .8, spruce_log: 1, sand: 1, gravel: .7, andesite: 1.2, diorite: .9, granite: .9, tuff: .6, coal_ore: .15, iron_ore: .1, deepslate_iron_ore: .08, copper_ore: .1, deepslate_diamond_ore: .006, diamond_ore: .002, deepslate_redstone_ore: .04, ancient_debris: 0 };
const PLATZ = { cobblestone: 5, oak_planks: 4, spruce_planks: 3, stone_bricks: 2, glass: 1.4, torch: 1.5, dirt: 1, oak_stairs: 1, deepslate_tiles: 1.2, lantern: .3 };
const MOBS = { zombie: 6, skeleton: 5, creeper: 3, spider: 4, enderman: .8, drowned: 1.2, witch: .3, slime: .6, phantom: .4, cow: 2, pig: 1.5, sheep: 1.6, chicken: 1.8, cod: .7 };
const KILLER = { zombie: 3, skeleton: 4, creeper: 3, spider: .8, drowned: 1, witch: .4, enderman: .5, phantom: .4 };
const WERKZEUG = ['netherite_pickaxe', 'diamond_pickaxe', 'iron_pickaxe', 'stone_pickaxe', 'diamond_axe', 'iron_axe', 'iron_shovel', 'diamond_sword', 'iron_sword'];
const ADV = {
  story: ['mine_stone', 'upgrade_tools', 'smelt_iron', 'obtain_armor', 'lava_bucket', 'iron_tools', 'deflect_arrow', 'form_obsidian', 'mine_diamond', 'enter_the_nether', 'shiny_gear', 'enchant_item'],
  adventure: ['kill_a_mob', 'trade', 'sleep_in_bed', 'shoot_arrow', 'adventuring_time', 'sniper_duel', 'totem_of_undying', 'walk_on_powder_snow_with_leather_boots', 'spyglass_at_parrot', 'fall_from_world_height', 'trim_with_any_armor_pattern', 'read_power_of_chiseled_bookshelf'],
  husbandry: ['root', 'plant_seed', 'breed_an_animal', 'tame_an_animal', 'fishy_business', 'tactical_fishing', 'make_a_sign_glow', 'ride_a_boat_with_a_goat', 'bred_all_animals', 'safely_harvest_honey', 'wax_on'],
  nether: [], end: []
};
const MAX = { story: 16, nether: 24, end: 9, adventure: 46, husbandry: 30 };
const STAND = new Date('2026-12-15T03:00:00+01:00');

function verteile(gewichte, summe, faktor = 1) {
  const o = {}; const g = Object.values(gewichte).reduce((a, b) => a + b, 0);
  for (const [k, w] of Object.entries(gewichte)) { const v = Math.round(summe * w / g * (0.6 + rnd() * 0.8) * faktor); if (v > 0) o['minecraft:' + k] = v; }
  return o;
}
function skaliere(stats, f) {
  const o = {};
  for (const [kat, werte] of Object.entries(stats)) { o[kat] = {}; for (const [k, v] of Object.entries(werte)) { const x = Math.round(v * f * (0.7 + rnd() * 0.6)); if (x > 0) o[kat][k] = Math.min(x, v); } }
  return o;
}
function platziert(stats) { return Object.entries(stats['minecraft:used'] || {}).filter(([k]) => k.replace('minecraft:', '') in PLATZ).reduce((a, [, v]) => a + v, 0); }

const spieler = NAMEN.map((name, i) => {
  const [fleiss, bauen, kampf, reise] = TYP[i];
  const stunden = 26 * fleiss * (0.85 + rnd() * 0.3);
  const ticks = Math.round(stunden * 72000);
  const abbau = Math.round(stunden * 520 * bauen);
  const tode = Math.max(0, Math.round(stunden * 0.32 * (1.6 - kampf * 0.5) * (0.6 + rnd() * 0.8)));
  const mobs = Math.round(stunden * 9 * kampf);
  const km = stunden * 1.9 * reise;
  const custom = {
    'minecraft:play_time': ticks, 'minecraft:total_world_time': Math.round(ticks * 1.08), 'minecraft:time_since_death': ri(2000, 90000),
    'minecraft:deaths': tode, 'minecraft:player_kills': i === 3 ? 2 : i === 6 ? 1 : 0, 'minecraft:mob_kills': mobs,
    'minecraft:walk_one_cm': Math.round(km * 0.42 * 1e5), 'minecraft:sprint_one_cm': Math.round(km * 0.33 * 1e5),
    'minecraft:crouch_one_cm': Math.round(km * 0.01 * 1e5), 'minecraft:climb_one_cm': Math.round(km * 0.004 * 1e5), 'minecraft:fall_one_cm': Math.round(km * 0.02 * 1e5),
    'minecraft:boat_one_cm': Math.round(km * (i === 5 ? 0.3 : 0.09) * 1e5), 'minecraft:horse_one_cm': Math.round(km * (i === 2 ? 0.22 : rnd() * 0.04) * 1e5),
    'minecraft:minecart_one_cm': Math.round(km * (i === 9 ? 0.15 : rnd() * 0.02) * 1e5), 'minecraft:aviate_one_cm': 0,
    'minecraft:swim_one_cm': Math.round(km * (i === 5 ? 0.12 : 0.04) * 1e5), 'minecraft:walk_on_water_one_cm': Math.round(km * 0.01 * 1e5), 'minecraft:walk_under_water_one_cm': Math.round(km * 0.012 * 1e5),
    'minecraft:jump': Math.round(stunden * 610 * (0.7 + rnd() * 0.6)), 'minecraft:fish_caught': i === 5 ? ri(140, 190) : ri(0, 35),
    'minecraft:traded_with_villager': i === 4 ? ri(90, 130) : ri(0, 40), 'minecraft:damage_dealt': Math.round(mobs * 95 * (0.8 + rnd() * 0.4)),
    'minecraft:damage_taken': Math.round(stunden * 900 * (1.3 - kampf * 0.25)), 'minecraft:animals_bred': i === 7 ? ri(60, 90) : ri(0, 30),
    'minecraft:sleep_in_bed': Math.round(stunden / 2.2), 'minecraft:open_chest': Math.round(stunden * 40), 'minecraft:craft_item': 0
  };
  const used = verteile(PLATZ, abbau * 0.75 * bauen);
  const tools = {}; WERKZEUG.forEach(w => { const r = rnd(); if (r > 0.35) tools['minecraft:' + w] = Math.round(abbau * r * (w.includes('pickaxe') ? 0.5 : 0.15)); });
  Object.assign(used, tools); used['minecraft:bread'] = ri(20, 120); used['minecraft:cooked_beef'] = ri(10, 90);
  const stats = {
    'minecraft:custom': custom,
    'minecraft:mined': verteile(BLOECKE, abbau),
    'minecraft:used': used,
    'minecraft:crafted': { 'minecraft:torch': ri(60, 400), 'minecraft:oak_planks': ri(100, 900), 'minecraft:crafting_table': ri(2, 9), 'minecraft:iron_pickaxe': ri(1, 6) },
    'minecraft:killed': verteile(MOBS, mobs),
    'minecraft:killed_by': verteile(KILLER, tode * 0.75)
  };
  if (i === 2) stats['minecraft:killed_by']['minecraft:creeper'] = (stats['minecraft:killed_by']['minecraft:creeper'] || 0) + 4;
  const adv = {}; let zeitIdx = 0; const neueste = [];
  for (const [kat, ids] of Object.entries(ADV)) {
    const n = Math.min(ids.length, Math.round(ids.length * Math.min(1, 0.35 + fleiss * 0.35 + rnd() * 0.2)));
    adv[kat] = n;
    ids.slice(0, n).forEach(id => { if (rnd() < 0.25) neueste.push({ id: 'minecraft:' + kat + '/' + id, zeit: new Date(STAND - (++zeitIdx) * ri(20, 400) * 60000).toISOString() }); });
  }
  neueste.sort((a, b) => b.zeit.localeCompare(a.zeit));
  const abgeleitet = s => ({ platziert: platziert(s) });
  const woche = skaliere(stats, 0.72), heute = skaliere(stats, 0.09);
  return {
    uuid: uuid(), name, zuletztOnline: new Date(STAND - ri(5, 60 * 30) * 60000).toISOString(),
    zeitraeume: {
      gesamt: { stats, abgeleitet: abgeleitet(stats) },
      woche: { stats: woche, abgeleitet: abgeleitet(woche) },
      heute: { stats: heute, abgeleitet: abgeleitet(heute) }
    },
    advancements: { kategorien: adv, neueste: neueste.slice(0, 5) }
  };
});

const out = {
  beispiel: true,
  stand: STAND.toISOString(),
  zeitraeume: { gesamt: 'seit Weltstart', woche: 'seit Montag, 14.12. 00:00', heute: 'seit heute 00:00' },
  advancementsMax: MAX,
  spieler
};
fs.writeFileSync(path.join(DIR, 'stats.json'), JSON.stringify(out) + '\n');

const T = (min) => new Date(STAND - min * 60000).toISOString();
const ticker = {
  beispiel: true,
  hinweis: 'Braucht Lesezugriff auf logs/latest.log (Beitritte, Tode, Advancements). Bis dahin Beispiele.',
  eintraege: [
    { zeit: T(4), art: 'advancement', text: 'Blockbert hat „Heiße Angelegenheit“ erzielt' },
    { zeit: T(11), art: 'tod', text: 'Lurchi_42 wurde von einem Creeper in die Luft gesprengt' },
    { zeit: T(19), art: 'beitritt', text: 'Pilzpaula hat den Server betreten' },
    { zeit: T(33), art: 'advancement', text: 'TeichTim hat „Fischgeschäfte“ erzielt' },
    { zeit: T(48), art: 'tod', text: 'MossyMaloche ist in Lava geschwommen' },
    { zeit: T(62), art: 'advancement', text: 'Kroetenkoenig hat „Diamanten!“ erzielt' },
    { zeit: T(75), art: 'beitritt', text: 'Ziegelzora hat den Server verlassen' },
    { zeit: T(96), art: 'tod', text: 'Nachtkraehe wurde von einem Skelett erschossen' }
  ]
};
fs.writeFileSync(path.join(DIR, 'ticker.json'), JSON.stringify(ticker, null, 2) + '\n');
console.log('Beispieldaten geschrieben:', spieler.length, 'Spieler');
