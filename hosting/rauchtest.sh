#!/usr/bin/env bash
# Rauchtest vor "deploy prod" (hosting/README.md, Phase 4). Aufruf durch deploy.sh: rauchtest.sh <release-id>
# Prueft genau das Release, das auf Produktion gehen soll (ueber einen eigenen Server unter /, nicht ueber Caddy).
# Ausgabe zusaetzlich in logs\rauchtest.log, Bildschirmfotos fehlgeschlagener Seiten in logs\rauchtest\.
set -uo pipefail
W=${SKEISON_WURZEL:-/c/srv/skeison}
BIN=$(cd "$(dirname "$0")" && pwd)
NODE=${SKEISON_NODE:-"/c/Program Files/nodejs/node.exe"}
id=${1:?Aufruf: rauchtest.sh <release-id>}
[ -d "$W/releases/$id" ] || { echo "Rauchtest: Release $id fehlt" >&2; exit 1; }
[ -d "$BIN/test/node_modules/playwright-core" ] || { echo "Rauchtest: playwright-core fehlt (hosting/windows/80-rauchtest.ps1)" >&2; exit 1; }
{ echo; echo "===== $(date '+%F %T') rauchtest $id"; } >> "$W/logs/rauchtest.log"
"$NODE" "$(cygpath -m "$BIN/test/rauchtest.mjs")" "$(cygpath -m "$W/releases/$id")" --bilder "$(cygpath -m "$W/logs/rauchtest")" 2>&1 \
  | tee -a "$W/logs/rauchtest.log"
exit "${PIPESTATUS[0]}"
