// Skons im Browser gegen die lokale Supabase (testlab/serve.mjs auf BASIS). Braucht 1_pk_grundlage.sql .. 3_pk_upload.sql lokal eingespielt.
// node punkte-lokal.mjs [basis-url] [screenshot-ordner]
// Prueft: Daily-Popup beim ersten Besuch, Abholen, Zaehler, Shop kaufen + anlegen, Kapsel 10x, Chancen sichtbar,
// Kosmetik in Konto-Leiste und bei der Freundin (Wunschliste), Upload-Rueckfrage. Desktop + Handy, hell + dunkel.
// Vorher (Git Bash): Testkonto Anna zuruecksetzen und Startguthaben geben, siehe RESET unten (laeuft automatisch per docker exec).
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const HIER = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
let pw; try { pw = require('playwright-core'); } catch { try { pw = require(path.resolve(HIER, '../../test/node_modules/playwright-core')); } catch { pw = require('C:/Users/tiny-lab/skeison-dev/repo/hosting/test/node_modules/playwright-core'); } }
const BASIS = process.argv[2] || 'http://localhost:5650/';
const SHOTS = process.argv[3] || '';
const PW = 'lokal-test-1';
let ok = 0, bad = 0;
const check = (name, cond, info) => { if (cond) { ok++; console.log('ok   ' + name); } else { bad++; console.log('FEHL ' + name + (info ? '  ' + info : '')); } };
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

// Testkonten: Anna frisch (2000 Skons, Konto alt genug), Gina befreundet mit Anna
const RESET = `
alter table public.pk_ledger disable trigger pk_ledger_schutz;
delete from public.pk_ledger where user_id in (select id from auth.users where email in ('anna@skeison.test','gina@skeison.test'));
alter table public.pk_ledger enable trigger pk_ledger_schutz;
delete from public.pk_pulls where user_id in (select id from auth.users where email in ('anna@skeison.test','gina@skeison.test'));
delete from public.pk_inventory where user_id in (select id from auth.users where email in ('anna@skeison.test','gina@skeison.test'));
delete from public.pk_wallet where user_id in (select id from auth.users where email in ('anna@skeison.test','gina@skeison.test'));
delete from public.pk_upload_freigaben where user_id in (select id from auth.users where email in ('anna@skeison.test','gina@skeison.test'));
update auth.users set created_at = now() - interval '10 days' where email in ('anna@skeison.test','gina@skeison.test');
insert into public.pk_wallet (user_id, stand, serie, beste_serie, letzter_tag)
  select id, 2000, 6, 6, (now() at time zone 'Europe/Berlin')::date - 1 from auth.users where email = 'anna@skeison.test';
insert into public.wl_friendships (requester, addressee, status, level)
  select g.id, a.id, 'accepted', 'friend' from auth.users a, auth.users g where a.email = 'anna@skeison.test' and g.email = 'gina@skeison.test'
  and not exists (select 1 from public.wl_friendships f where (f.requester = a.id and f.addressee = g.id) or (f.requester = g.id and f.addressee = a.id));
`;
execSync('docker exec -i supabase_db_skeison psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q', { input: RESET });

async function anmelden(page, wer) {
  await page.goto(BASIS + 'wunschliste/');
  await page.evaluate(([e, w]) => Api.signIn(e, w), [wer, PW]);
}
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }

async function lauf(browser, name, ctxOpts, modus, erster) {
  console.log('--- ' + name + ' ' + modus);
  const ctx = await browser.newContext({ ...ctxOpts, colorScheme: modus });
  await ctx.addInitScript(m => { try { localStorage.setItem('wl-mode', m); } catch (e) {} }, modus);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/favicon|404|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await anmelden(page, 'anna@skeison.test');
  await page.goto(BASIS);
  const tag = `${name}-${modus}`;
  if (erster) {
    // 1) Daily-Popup kommt von selbst
    await page.waitForSelector('dialog.sks-dlg[open]', { timeout: 15000 });
    check(tag + ': Daily-Popup beim ersten Besuch', await page.locator('dialog.sks-dlg [data-claim]').isVisible());
    check(tag + ': Tag 7 zeigt Wochen-Bonus', /Wochen-Bonus \+30/.test(await page.locator('dialog.sks-dlg').innerText()));
    await shot(page, tag + '-1-daily');
    await page.locator('dialog.sks-dlg [data-claim]').click();
    await page.waitForSelector('dialog.sks-dlg .sks-parts', { timeout: 10000 });
    const txt = await page.locator('dialog.sks-dlg').innerText();
    check(tag + ': abgeholt +46 (16 + Woche 30)', /\+46 ✦/.test(txt), txt.slice(0, 200));
    await page.waitForTimeout(700);
    await shot(page, tag + '-2-abgeholt');
    // 2) Shop: Namensfarbe kaufen (zweimal klicken = bestaetigen) und anlegen
    await page.locator('dialog.sks-dlg [data-tab="shop"]').first().click();
    await page.locator('dialog.sks-dlg [data-buy="farbe-koralle"]').click();
    check(tag + ': Kaufen fragt nach', /Sicher\?/.test(await page.locator('dialog.sks-dlg [data-buy="farbe-koralle"]').innerText()));
    await page.locator('dialog.sks-dlg [data-buy="farbe-koralle"]').click();
    await page.waitForSelector('dialog.sks-dlg [data-equip="farbe-koralle"]', { timeout: 10000 });
    await page.locator('dialog.sks-dlg [data-equip="farbe-koralle"]').click();
    await page.waitForSelector('dialog.sks-dlg .sks-card.on', { timeout: 10000 });
    for (const [t, id] of [['namen', 'unterstrich-welle'], ['rahmen', 'rahmen-goldring']]) {
      await page.locator(`dialog.sks-dlg [data-shop="${t}"]`).click();
      await page.locator(`dialog.sks-dlg [data-buy="${id}"]`).click(); await page.locator(`dialog.sks-dlg [data-buy="${id}"]`).click();
      await page.waitForSelector(`dialog.sks-dlg [data-equip="${id}"]`, { timeout: 10000 });
      await page.locator(`dialog.sks-dlg [data-equip="${id}"]`).click();
      await page.waitForTimeout(600);
    }
    await page.locator('dialog.sks-dlg [data-shop="namen"]').click();
    await shot(page, tag + '-3-shop');
    // 3) Kapsel: Chancen sichtbar, 10x ziehen
    await page.locator('dialog.sks-dlg [data-tab="kapsel"]').first().click();
    const kt = await page.locator('dialog.sks-dlg').innerText();
    check(tag + ': Chancen im Popup (10 / 12 / 48 / 21 / 7 / 2 %)', ['10 %', '12 %', '48 %', '21 %', '7 %', '2 %'].every(x => kt.includes(x)), kt.slice(0, 300));
    check(tag + ': Weihnachts-Event angezeigt', /Weihnachten-Event/.test(kt));
    await page.locator('dialog.sks-dlg [data-pull="10"]').click();
    await page.waitForSelector('dialog.sks-dlg .sks-res', { timeout: 15000 });
    check(tag + ': 10 Ergebnisse', (await page.locator('dialog.sks-dlg .sks-res').count()) === 10);
    await page.waitForTimeout(900);
    await shot(page, tag + '-4-kapsel');
    await page.locator('dialog.sks-dlg [data-tab="meins"]').first().click();
    await page.waitForTimeout(500);
    await shot(page, tag + '-5-meins');
    await page.keyboard.press('Escape');
  } else {
    await page.waitForTimeout(1500);
    check(tag + ': kein zweites Daily-Popup am selben Tag', !(await page.locator('dialog.sks-dlg[open]').count()));
    await page.locator('.sks-pill').click();
    await page.waitForSelector('dialog.sks-dlg[open] .sks-tab', { timeout: 10000 });
    await page.locator('dialog.sks-dlg [data-tab="kapsel"]').first().click();
    await page.waitForTimeout(500);
    await shot(page, tag + '-4-kapsel');
    await page.locator('dialog.sks-dlg [data-tab="shop"]').first().click();
    await page.waitForTimeout(400);
    await shot(page, tag + '-3-shop');
    await page.keyboard.press('Escape');
  }
  // Zaehler und eigene Kosmetik in der Konto-Leiste
  await page.waitForTimeout(800);
  check(tag + ': Zaehler in der Konto-Leiste', await page.locator('.sks-pill').count() === 1);
  const nameKl = await page.evaluate(() => { const n = document.querySelector('.skk-me-n'); return n ? n.className : ''; });
  const avKl = await page.evaluate(() => { const n = document.querySelector('.skk-me-btn .skk-av'); return n ? n.className : ''; });
  check(tag + ': Rahmen am eigenen Profilbild', /sks-rahmen-goldring/.test(avKl), avKl);
  if (name === 'desktop') check(tag + ': Namensfarbe am eigenen Namen', /sks-farbe-koralle/.test(nameKl), nameKl);
  await shot(page, tag + '-6-leiste');
  // Upload-Rueckfrage im Profil (abbrechen, nichts bucht)
  await page.evaluate(() => SkKonto.skons().then(S => { window.__up = S.uploadFreigabe('avatars', 1); }));
  await page.waitForSelector('dialog.sks-ask[open]', { timeout: 10000 });
  check(tag + ': Upload fragt nach 25 Skons', /25 ✦/.test(await page.locator('dialog.sks-ask').innerText()));
  await shot(page, tag + '-7-upload');
  await page.locator('dialog.sks-ask [data-sks-close]').last().click();
  check(tag + ': Abbrechen liefert false', (await page.evaluate(() => window.__up)) === false);
  // Freundin Gina sieht Annas Kosmetik auf der Profilkarte (Wunschliste)
  if (erster) {
    await anmelden(page, 'gina@skeison.test');
    const anna = execSync(`docker exec supabase_db_skeison psql -U postgres -tA -c "select id from auth.users where email='anna@skeison.test'"`).toString().trim();
    await page.goto(BASIS + 'wunschliste/?seite=freund&id=' + anna);
    await page.waitForSelector(`[data-sks-name="${anna}"]`, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const kl = await page.evaluate(id => (document.querySelector(`[data-sks-name="${id}"]`) || {}).className || '', anna);
    check(tag + ': Freundin sieht Namensfarbe + Unterstrich', /sks-farbe-koralle/.test(kl) && /sks-unterstrich-welle/.test(kl), kl);
    await page.locator('.daily-x, dialog.sks-dlg[open] [data-sks-close]').first().click().catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    await page.locator(`[data-sks-name="${anna}"]`).first().scrollIntoViewIfNeeded();
    await shot(page, tag + '-8-freundin-wunschliste');
  }
  check(tag + ': keine Skript-Fehler', !errs.length, errs.join(' | ').slice(0, 400));
  await ctx.close();
}

const browser = await pw.chromium.launch({ channel: 'msedge' });
await lauf(browser, 'desktop', { viewport: { width: 1280, height: 900 } }, 'dark', true);
await lauf(browser, 'desktop', { viewport: { width: 1280, height: 900 } }, 'light', false);
await lauf(browser, 'handy', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'dark', false);
await lauf(browser, 'handy', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'light', false);
await browser.close();
console.log(`${ok} ok, ${bad} Fehler`);
process.exit(bad ? 1 : 0);
