#!/usr/bin/env bash
# Baut ein Release wie .github/workflows/pages.yml (hosting/README.md, Phase 3). Laeuft in Git Bash.
#   build.sh <commit>    legt C:\srv\skeison\releases\<datum>-<zeit>-<commit7> an; letzte Ausgabezeile ist die ID
# Ablauf: site/ und tools/ des Commits auspacken -> Daten abrufen (Steam, Valorant, Skins, Statistik; Stand
# zwischen den Laeufen unter cache\) -> ?v=<commit> an CSS/JS -> pruefen -> fertigen Ordner in einem Schritt
# nach releases\ umbenennen. Ein Fehler beim Datenabruf haelt den Build nie auf (dann bleiben die Daten
# aus Cache oder Repo); scheitert eine Pruefung, entsteht kein Release.
# Schluessel kommen aus C:\srv\skeison\geheim\.env und erscheinen nie in der Ausgabe.
set -uo pipefail

W=${SKEISON_WURZEL:-/c/srv/skeison}
WM=$(cygpath -m "$W")                    # C:/srv/skeison, fuer Node (Windows-Pfade)
R=$W/repo
NODE=${SKEISON_NODE:-"/c/Program Files/nodejs/node.exe"}
G() { git -c safe.directory='*' -C "$R" "$@"; }
fehler() { echo "FEHLER: $*" >&2; exit 1; }
info() { echo "[$(date '+%H:%M:%S')] $*" >&2; }

ref=${1:?Aufruf: build.sh <commit>}
c=$(G rev-parse --verify -q "$ref^{commit}") || fehler "Unbekannter Stand: $ref"
v=${c:0:7}
id="$(date +%Y%m%d-%H%M%S)-$v"
bau="$W/releases/.bau-$id"
rm -rf "$bau"; mkdir -p "$bau" || fehler "Kann $bau nicht anlegen"
trap 'rm -rf "$bau"' EXIT
info "Build $id ($(G log -1 --format='%s' "$c" | cut -c1-70))"

# 1. Quelltext des Commits (Bytes unveraendert, keine Zeilenend-Umwandlung)
G archive "$c" site tools | tar -x -C "$bau" || fehler "git archive fehlgeschlagen"
[ -f "$bau/site/index.html" ] || fehler "site/index.html fehlt im Commit $v"

# 2. Daten wie in pages.yml. Schluessel nur in die Umgebung der Node-Prozesse, nie ausgeben.
umg=()
if [ -r "$W/geheim/.env" ]; then
  while IFS= read -r z || [ -n "$z" ]; do
    z=${z%$'\r'}
    [[ $z =~ ^[[:space:]]*(#|$) ]] && continue
    [[ $z =~ ^([A-Z_][A-Z0-9_]*)=(.*)$ ]] || continue
    k=${BASH_REMATCH[1]}; w=${BASH_REMATCH[2]}
    [[ $w =~ ^\"(.*)\"$ || $w =~ ^\'(.*)\'$ ]] && w=${BASH_REMATCH[1]}
    [ -n "$w" ] && umg+=("$k=$w")
  done < "$W/geheim/.env"
fi
mkdir -p "$W/cache/steam" "$W/cache/valorant" "$W/cache/stats"
umg+=("STEAM_CACHE=$WM/cache/steam/steam.json" "VALORANT_CACHE=$WM/cache/valorant/valorant.json"
      "VALORANT_SKIN_CACHE=$WM/cache/valorant/skins.json" "STATS_CACHE=$WM/cache/stats"
      "GITHUB_STEP_SUMMARY=$(cygpath -m "$bau")/zusammenfassung.md")
daten=""
abruf() {   # abruf <name> <skript>: hoechstens 5 Minuten, Fehler nur vermerken
  local n=$1 s=$2
  if [ ! -x "$NODE" ]; then daten+=" $n:ohne-node"; info "  $n: uebersprungen (Node fehlt)"; return; fi
  if (cd "$bau" && env "${umg[@]}" timeout 300 "$NODE" "tools/$s") >&2; then daten+=" $n:ok"; info "  $n: ok"
  else daten+=" $n:fehler"; info "  $n: FEHLER, es bleiben die Daten aus Cache bzw. Repo"; fi
}
abruf steam fetch-steam.js
abruf valorant fetch-valorant.js
abruf skins fetch-valorant-skins.js
abruf statistik daily-stats.js
unset umg
[ -s "$bau/zusammenfassung.md" ] && sed 's/^/  | /' "$bau/zusammenfassung.md" >&2

# 3. Versionsnummern an lokale CSS- und JS-Links (gleicher Befehl wie in pages.yml)
find "$bau/site" -name '*.html' -exec sed -i -E "s#(href|src)=\"([A-Za-z0-9_./-]+\.(css|js))\"#\1=\"\2?v=${v}\"#g" {} +

# 4. Pruefen: Hauptseiten da, Versionsnummern gesetzt, alle JSON-Dateien gueltig
for s in index.html gaming/index.html wunschliste/index.html 3d/index.html cobblemon/index.html; do
  [ -s "$bau/site/$s" ] || fehler "Pruefung: $s fehlt oder ist leer"
done
n=$(grep -rlE "\?v=${v}\"" "$bau/site" --include='*.html' | wc -l)
[ "$n" -ge 5 ] || fehler "Pruefung: Versionsnummern nur in $n HTML-Dateien"
if [ -x "$NODE" ]; then
  (cd "$bau/site" && find . -name '*.json' -print0 | xargs -0 "$NODE" -e '
    let f = 0; for (const p of process.argv.slice(1)) { try { JSON.parse(require("fs").readFileSync(p, "utf8")) } catch (e) { console.error("ungueltig: " + p); f = 1 } } process.exit(f)') \
    || fehler "Pruefung: ungueltige JSON-Datei"
fi

# 5. Release-Infos, dann in einem Schritt umbenennen (halbe Releases gibt es so nie)
{ echo "commit=$c"; echo "erstellt=$(date -Iseconds)"; echo "betreff=$(G log -1 --format=%s "$c")"; echo "daten=${daten# }"; } > "$bau/site/.release"
mv "$bau/site" "$W/releases/$id" || fehler "Umbenennen nach releases\\$id fehlgeschlagen"
info "Fertig: $id (Daten:$daten)"
echo "$id"
