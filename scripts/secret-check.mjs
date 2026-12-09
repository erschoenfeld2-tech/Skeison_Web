// Secret-Pruefung vor jedem Commit: sucht in den gestagten Aenderungen (nur hinzugefuegte Zeilen) nach Schluesseln,
// Tokens, privaten Kalender-Links und Kalenderdaten. Findet es etwas, bricht der Commit ab.
//   node scripts/secret-check.mjs            gestagte Aenderungen (pre-commit, siehe .githooks/pre-commit)
//   node scripts/secret-check.mjs --alle     alle Dateien im Git (Bestandsaufnahme)
// Ausnahmen nur ueber scripts/secret-allowlist.json: erlaubte Werte als SHA-256 (der Wert selbst steht nirgends im Repo),
// z. B. die oeffentlichen Publishable Keys und die bekannten Standard-Demo-Schluessel der lokalen Supabase.
// Gefundene Werte werden nur gekuerzt ausgegeben.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const ALLOW = JSON.parse(fs.readFileSync(path.join(HIER, 'secret-allowlist.json'), 'utf8'));
const erlaubt = new Set((ALLOW.werte || []).map((w) => w.sha256));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

// [Name, Muster, Dateien, in denen die Regel nicht gilt (Code, der solche Daten bewusst erzeugt oder erkennt)]
const S = String.raw;
const REGELN = [
  ['JWT', new RegExp(S`eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}`, 'g')],
  ['Supabase Secret Key', new RegExp(S`sb_` + S`secret_[A-Za-z0-9_-]{10,}`, 'g')],
  ['Supabase Publishable Key (nicht in der Allowlist)', new RegExp(S`sb_` + S`publishable_[A-Za-z0-9_-]{20,}`, 'g')],
  ['service_role-Schluessel', new RegExp(S`SERVICE_ROLE(?:_KEY)?["']?\s*[=:]\s*["']?[A-Za-z0-9._-]{20,}`, 'g')],
  ['Google Client Secret', new RegExp('GOC' + S`SPX-[A-Za-z0-9_-]{10,}`, 'g')],
  ['client_secret mit Wert', new RegExp(S`client_` + S`secret["']?\s*[=:]\s*["']?[A-Za-z0-9._~-]{8,}`, 'gi')],
  ['refresh_token mit Wert', new RegExp(S`refresh_` + S`token["']?\s*(?:=\s*["']?|:\s*["'])[A-Za-z0-9._/~+-]{16,}`, 'gi')],
  ['privater Schluessel', new RegExp('-----BEGIN ' + S`[A-Z ]*PRIVATE KEY-----`, 'g')],
  ['KALENDER_TITEL_KEY mit Wert', new RegExp('KALENDER_TITEL' + S`_KEY(?:_V\d+)?["']?\s*[=:]\s*["']?[A-Za-z0-9+/]{20,}={0,2}`, 'g')],
  ['Kalenderdaten (ICS)', new RegExp('BEGIN:' + 'VCALENDAR', 'g'), ['site/shared/kalender.js']],
  ['privater Google-Kalender-Link', new RegExp(S`calendar\.google\.com/calendar/ical/[^\s"'<>]*/private-`, 'g')],
  ['privater Outlook-Kalender-Link', new RegExp(S`outlook\.(?:live|office365|office)\.com/owa/calendar/[^\s"'<>]+`, 'g')],
  ['webcal-Link', new RegExp('web' + S`cal://[^\s"'<>]+`, 'g')],
];
const IMMER_AUSGENOMMEN = new Set(['scripts/secret-check.mjs', 'scripts/secret-allowlist.json']);

function zeilenGestagt() {
  const out = [];
  const diff = git(['diff', '--cached', '--no-color', '--no-ext-diff', '-U0', '--diff-filter=ACMR']);
  let datei = null, nr = 0;
  for (const z of diff.split('\n')) {
    if (z.startsWith('+++ ')) { datei = z.slice(4).replace(/^b\//, ''); continue; }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(z);
    if (h) { nr = Number(h[1]); continue; }
    if (datei && z.startsWith('+')) { out.push([datei, nr, z.slice(1)]); nr++; }
  }
  return out;
}
function zeilenAlle() {
  const out = [];
  for (const datei of git(['ls-files', '-z']).split('\0').filter(Boolean)) {
    let txt;
    try { const b = fs.readFileSync(datei); if (b.includes(0)) continue; txt = b.toString('utf8'); } catch { continue; }
    txt.split(/\r?\n/).forEach((z, i) => out.push([datei, i + 1, z]));
  }
  return out;
}

const zeilen = process.argv.includes('--alle') ? zeilenAlle() : zeilenGestagt();
const funde = [];
for (const [datei, nr, z] of zeilen) {
  if (IMMER_AUSGENOMMEN.has(datei)) continue;
  for (const [name, re, ausser] of REGELN) {
    if (ausser && ausser.includes(datei)) continue;
    for (const m of z.matchAll(re)) {
      const wert = m[0];
      // Allowlist: der ganze Treffer oder (bei Zuweisungen) der Wert nach = oder :
      const nurWert = wert.replace(/^[^=:]*[=:]\s*["']?/, '');
      if (erlaubt.has(sha(wert)) || erlaubt.has(sha(nurWert))) continue;
      funde.push(`${datei}:${nr}  ${name}: ${wert.slice(0, 14)}…`);
    }
  }
}
if (funde.length) {
  console.error('secret-check: moegliche Geheimnisse gefunden, Commit abgebrochen:\n  ' + funde.join('\n  '));
  console.error('Entfernen (Werte gehoeren in Edge-Function-Secrets, den Vault oder eine gitignorte .env).');
  console.error('Nur bekannte oeffentliche/Demo-Werte in scripts/secret-allowlist.json eintragen (SHA-256, nie den Wert).');
  process.exit(1);
}
console.log(`secret-check: ${zeilen.length} Zeilen geprueft, nichts gefunden.`);
