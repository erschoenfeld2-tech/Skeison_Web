// GitHub Pages leitet nur noch auf skeison.de weiter. GitHub kann keine Server-Weiterleitung, darum bekommt jede
// HTML-Seite aus site/ an gleicher Stelle eine kleine Weiterleitungsseite; 404.html faengt alle uebrigen Adressen.
// Parameter und Anker bleiben erhalten (geteilte Listen, Einladungen).
const fs = require('fs'), path = require('path');
const SRC = 'site', OUT = process.argv[2] || 'pages-redirect';
const TARGET = 'https://skeison.de';
const APK = 'https://github.com/erschoenfeld2-tech/Skeison_Web/releases/download/app-latest/Wunschliste.apk';

function htmlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? htmlFiles(p) : e.name.endsWith('.html') ? [p] : [];
  });
}

// Alte Android-App (laedt noch github.io): nicht in den Browser werfen, sondern zum Update auffordern.
function page(url, script) {
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Skeison ist umgezogen</title>
<link rel="canonical" href="${url}">
<noscript><meta http-equiv="refresh" content="0; url=${url}"></noscript>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f0f0e;color:#eee;font-family:system-ui,sans-serif;text-align:center;padding:16px}a{color:#f5c518}</style>
</head>
<body>
<main>
<h1>Skeison ist umgezogen</h1>
<p>Weiter zu <a id="go" href="${url}">skeison.de</a></p>
<p id="app" hidden>Diese App-Version ist veraltet. Bitte <a href="${APK}">die neue App laden</a> und dich neu anmelden.</p>
</main>
<script>
(function () {
  var url = ${script};
  document.getElementById('go').href = url;
  if (/SkeisonWunschlisteApp\\//.test(navigator.userAgent)) { document.getElementById('app').hidden = false; return; }
  location.replace(url);
})();
</script>
</body>
</html>
`;
}

fs.rmSync(OUT, { recursive: true, force: true });
const files = htmlFiles(SRC).map((f) => path.relative(SRC, f).split(path.sep).join('/'));
for (const rel of files) {
  const url = `${TARGET}/${rel.replace(/(^|\/)index\.html$/, '$1')}`;
  const out = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, page(url, `${JSON.stringify(url)} + location.search + location.hash`));
}
fs.writeFileSync(path.join(OUT, '404.html'), page(`${TARGET}/`,
  `${JSON.stringify(TARGET)} + (location.pathname.replace(/^\\/Skeison_Web(?=\\/|$)/i, '') || '/') + location.search + location.hash`));
console.log(`${files.length} Weiterleitungsseiten und 404.html in ${OUT}/`);
