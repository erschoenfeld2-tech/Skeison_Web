#!/usr/bin/env bash
# Deploy fuer Skeison Web auf dem Tiny (hosting/README.md, Phase 3). Laeuft in Git Bash, als skeison (Aufgaben)
# oder als Administrator (Aufruf: C:\srv\skeison\bin\deploy.cmd ...).
#   deploy staging <branch|commit>   bauen und auf Staging stellen
#   deploy prod [--ja]               das Release von Staging unveraendert auf Produktion (fragt nach, zeigt Aenderungen)
#   deploy rollback prod|staging     zurueck auf das vorige Release dieser Umgebung
#   deploy daten                     Daten neu abrufen: gleicher Commit, neues Release, fuer prod und staging
#   deploy auto                      neuer Commit auf main? dann auf Staging (Aufgabe alle 2 Minuten)
#   deploy status                    was laeuft wo, letzte Laeufe
#   deploy aufraeumen                alte Releases loeschen (die letzten 10 und die aktiven bleiben)
# Produktion aendert sich nur ueber "deploy prod", "deploy rollback prod" und "deploy daten" (nur Daten).
set -uo pipefail

W=${SKEISON_WURZEL:-/c/srv/skeison}
WM=$(cygpath -m "$W")
R=$W/repo
AKTIV=$W/caddy/aktiv
LOGS=$W/logs
BIN=$(cd "$(dirname "$0")" && pwd)
CADDY=${SKEISON_CADDY:-"/c/Program Files/Caddy/caddy.exe"}
BEHALTEN=10
G() { git -c safe.directory='*' -C "$R" "$@"; }

# --- Protokoll ---------------------------------------------------------------------------------------------
rotieren() {   # rotieren <datei>: ab 5 MB nach .1 ... .5 verschieben
  local f=$1 i
  [ -f "$f" ] && [ "$(stat -c %s "$f")" -gt 5242880 ] || return 0
  for i in 4 3 2 1; do [ -f "$f.$i" ] && mv -f "$f.$i" "$f.$((i + 1))"; done
  mv -f "$f" "$f.1"
}
mkdir -p "$LOGS"
rotieren "$LOGS/deploy.log"; rotieren "$LOGS/build.log"
log() { printf '%s [%s] %s\n' "$(date '+%F %T')" "$(whoami)" "$*" | tee -a "$LOGS/deploy.log" >&2; }
fehler() { log "FEHLER: $*"; exit 1; }

# --- Sperre: nie zwei Deploys oder Builds gleichzeitig ------------------------------------------------------
SPERRE=$LOGS/.sperre
sperren() {
  if ! mkdir "$SPERRE" 2>/dev/null; then
    # Uebrig von einem abgebrochenen Lauf (aelter als 2 Stunden)? Dann freigeben.
    if [ -n "$(find "$SPERRE" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then rmdir "$SPERRE"; mkdir "$SPERRE" || exit 3
    else echo "Ein anderer Deploy laeuft gerade ($(cat "$SPERRE/wer" 2>/dev/null)). Spaeter erneut versuchen." >&2; exit 3; fi
  fi
  echo "$(whoami) $1 $(date '+%F %T')" > "$SPERRE/wer"
  trap 'rm -rf "$SPERRE"' EXIT
}

# --- Hilfen ------------------------------------------------------------------------------------------------
aktuell() { sed -n 's#^root \* .*/releases/\([^/[:space:]]*\).*#\1#p' "$AKTIV/$1.caddy" 2>/dev/null; }
info_von() { sed -n "s/^$2=//p" "$W/releases/$1/.release" 2>/dev/null; }
pruefe_umg() { [ "$1" = prod ] || [ "$1" = staging ] || fehler "Umgebung muss prod oder staging sein, nicht '$1'"; }

holen() { G fetch -q --prune origin '+refs/heads/*:refs/remotes/origin/*' || fehler "git fetch fehlgeschlagen"; }

bauen() {   # bauen <commit> -> ID auf stdout
  local id
  { echo; echo "===== $(date '+%F %T') build $1"; } >> "$LOGS/build.log"
  id=$(bash "$BIN/build.sh" "$1" 2>> "$LOGS/build.log" | tail -n 1)
  [ -n "$id" ] && [ -f "$W/releases/$id/.release" ] || fehler "Build fehlgeschlagen, Umgebungen unveraendert (siehe logs\\build.log)"
  log "gebaut: $id ($(info_von "$id" daten))"
  echo "$id"
}

umschalten() {   # umschalten <umgebung> <id>: Caddy zeigt danach das Release; bei Fehlern bleibt der alte Stand
  local u=$1 id=$2 alt; alt=$(aktuell "$u")
  [ -f "$W/releases/$id/.release" ] || fehler "Release $id gibt es nicht"
  printf 'root * %s/releases/%s\n' "$WM" "$id" > "$AKTIV/$u.caddy.neu" && mv -f "$AKTIV/$u.caddy.neu" "$AKTIV/$u.caddy" \
    || fehler "Kann $AKTIV/$u.caddy nicht schreiben"
  local aus   # Caddy meldet auch Erfolg nach stderr; ins Protokoll nur, wenn es schiefgeht
  if ! aus=$("$CADDY" reload --config "$WM/caddy/Caddyfile" --adapter caddyfile --address localhost:2019 2>&1); then
    printf '%s\n' "$aus" >> "$LOGS/deploy.log"
    [ -n "$alt" ] && printf 'root * %s/releases/%s\n' "$WM" "$alt" > "$AKTIV/$u.caddy"
    fehler "caddy reload fehlgeschlagen, $u bleibt auf $alt"
  fi
  # Junction zum Nachsehen (C:\srv\skeison\prod bzw. staging)
  local j t; j=$(cygpath -w "$W/$u"); t=$(cygpath -w "$W/releases/$id")
  cmd.exe //d //c "if exist $j rmdir $j" > /dev/null 2>&1
  if cmd.exe //d //c "mklink /J $j $t" > /dev/null 2>&1; then
    # Legt ein Administrator die Junction an, muss skeison sie beim naechsten Deploy trotzdem ersetzen koennen
    MSYS_NO_PATHCONV=1 icacls.exe "$j" /L /grant "skeison:(M)" /Q > /dev/null 2>&1
  else log "Hinweis: Junction $j nicht erneuert"; fi
  echo "$(date '+%F %T') $id" >> "$LOGS/verlauf-$u.txt"
  log "$u: $alt -> $id"
}

aufraeumen() {
  local p s i=0 r
  p=$(aktuell prod); s=$(aktuell staging)
  # Neueste zuerst (Name beginnt mit Datum und Zeit); _leer und .bau-* zaehlen nicht mit
  for r in $(ls -1 "$W/releases" | grep -E '^[0-9]{8}-[0-9]{6}-[0-9a-f]{7}$' | sort -r); do
    i=$((i + 1))
    if [ $i -gt $BEHALTEN ] && [ "$r" != "$p" ] && [ "$r" != "$s" ]; then rm -rf "$W/releases/$r" && log "geloescht: $r"; fi
  done
  find "$W/releases" -maxdepth 1 -name '.bau-*' -mmin +120 -exec rm -rf {} + 2>/dev/null
  return 0
}

# --- Befehle -----------------------------------------------------------------------------------------------
cmd_staging() {
  local ref=${1:?Aufruf: deploy staging <branch|commit>} c id
  sperren "staging $ref"; holen
  c=$(G rev-parse --verify -q "origin/$ref^{commit}" || G rev-parse --verify -q "$ref^{commit}") || fehler "Unbekannt: $ref"
  log "staging: $ref = ${c:0:7} $(G log -1 --format=%s "$c" | cut -c1-70)"
  id=$(bauen "$c") || exit 1
  umschalten staging "$id"; aufraeumen
}

cmd_prod() {
  local ja=${1:-} s p cs cp a
  [ -z "$ja" ] || [ "$ja" = --ja ] || fehler "Unbekannte Option: $ja"
  sperren prod
  s=$(aktuell staging); p=$(aktuell prod)
  [ -n "$s" ] && [ -f "$W/releases/$s/.release" ] || fehler "Staging hat kein gueltiges Release"
  [ "$s" != "$p" ] || { log "prod zeigt schon $s, nichts zu tun"; return 0; }
  cs=$(info_von "$s" commit); cp=$(info_von "$p" commit)
  echo "Produktion jetzt: ${p:-?} (Commit ${cp:0:7})"
  echo "Neu von Staging:  $s (Commit ${cs:0:7}, Daten: $(info_von "$s" daten))"
  if [ -n "$cp" ] && [ "$cs" = "$cp" ]; then echo "Gleicher Commit, nur neuere Daten."
  elif [ -n "$cp" ] && G cat-file -e "$cp^{commit}" 2>/dev/null; then
    if G merge-base --is-ancestor "$cs" "$cp"; then
      echo; echo "ACHTUNG: Staging ist AELTER als Produktion. Diese Commits waeren danach nicht mehr online:"
      G log --oneline --no-decorate "$cs..$cp" | head -40
    else
      echo; echo "Neue Commits:"; G log --oneline --no-decorate "$cp..$cs" | head -40
      [ -n "$(G rev-list -n 1 "$cs..$cp")" ] && { echo "Nur auf Produktion (fehlen danach):"; G log --oneline --no-decorate "$cs..$cp" | head -20; }
    fi
    echo; echo "Geaenderte Dateien (site/, tools/):"; G diff --stat=100 "$cp" "$cs" -- site tools | tail -25
  fi
  # Rauchtest (Phase 4): laeuft vor jedem Umstellen, wenn vorhanden; schlaegt er fehl, bleibt Produktion
  if [ -f "$BIN/rauchtest.sh" ]; then
    bash "$BIN/rauchtest.sh" "$s" >&2 || fehler "Rauchtest fehlgeschlagen, Produktion unveraendert"
  fi
  if [ "$ja" != --ja ]; then
    echo; read -r -p "Produktion auf $s umstellen? (ja/nein) " a
    [ "$a" = ja ] || { log "prod: abgebrochen"; return 1; }
  fi
  umschalten prod "$s"; aufraeumen
}

cmd_rollback() {
  local u=${1:?Aufruf: deploy rollback prod|staging} jetzt ziel=""
  pruefe_umg "$u"; sperren "rollback $u"
  jetzt=$(aktuell "$u")
  # Juengster Eintrag im Verlauf, der nicht das aktuelle Release ist und noch existiert
  ziel=$(tac "$LOGS/verlauf-$u.txt" 2>/dev/null | awk '{print $3}' | while read -r r; do
    [ "$r" != "$jetzt" ] && [ -f "$W/releases/$r/.release" ] && { echo "$r"; break; }; done)
  [ -n "$ziel" ] || fehler "Kein frueheres Release fuer $u gefunden"
  log "rollback $u: $jetzt -> $ziel"
  umschalten "$u" "$ziel"
}

cmd_daten() {
  local u id c neu ziel_s="" ziel_p=""
  sperren daten; holen
  for u in staging prod; do
    id=$(aktuell "$u"); c=$(info_von "$id" commit)
    [ -n "$c" ] || { log "$u: kein Release mit Commit, uebersprungen"; continue; }
    if [ "$u" = prod ] && [ -n "$ziel_s" ] && [ "$c" = "$(info_von "$ziel_s" commit)" ]; then neu=$ziel_s   # gleicher Commit: ein Build fuer beide
    else neu=$(bauen "$c") || exit 1; fi
    if [ "$u" = staging ]; then ziel_s=$neu; else ziel_p=$neu; fi
  done
  [ -n "$ziel_s" ] && umschalten staging "$ziel_s"
  local rc=0
  # Auch neue Daten kommen nur nach bestandenem Rauchtest auf Produktion (Ausgabe in logs\rauchtest.log)
  if [ -n "$ziel_p" ] && [ -f "$BIN/rauchtest.sh" ] && ! bash "$BIN/rauchtest.sh" "$ziel_p" > /dev/null 2>&1; then
    log "daten: Rauchtest fuer $ziel_p fehlgeschlagen, Produktion bleibt auf $(aktuell prod) (logs\\rauchtest.log)"
    ziel_p=""; rc=1
  fi
  [ -n "$ziel_p" ] && umschalten prod "$ziel_p"
  aufraeumen
  return $rc
}

cmd_auto() {
  local m alt
  # Leise, wenn nichts zu tun ist (laeuft alle 2 Minuten)
  if [ -d "$SPERRE" ]; then return 0; fi
  G fetch -q --prune origin '+refs/heads/*:refs/remotes/origin/*' 2>> "$LOGS/deploy.log" || { log "auto: git fetch fehlgeschlagen"; return 1; }
  m=$(G rev-parse origin/main); alt=$(cat "$LOGS/.main-zuletzt" 2>/dev/null)
  [ "$m" != "$alt" ] || return 0
  if [ -z "$alt" ] && [ "$(info_von "$(aktuell staging)" commit)" = "$m" ]; then echo "$m" > "$LOGS/.main-zuletzt"; return 0; fi
  log "auto: neuer Commit auf main ${m:0:7}"
  ( cmd_staging "$m" ) || return 1
  echo "$m" > "$LOGS/.main-zuletzt"
}

cmd_status() {
  local u id m
  for u in prod staging; do
    id=$(aktuell "$u")
    printf '%-8s %s\n' "$u" "${id:-?}"
    printf '         Commit %s  %s\n' "$(info_von "$id" commit | cut -c1-7)" "$(info_von "$id" betreff | cut -c1-60)"
    printf '         gebaut %s  Daten: %s\n' "$(info_von "$id" erstellt)" "$(info_von "$id" daten)"
  done
  m=$(G rev-parse --short origin/main 2>/dev/null)
  echo "main     $m (zuletzt geholt: $(date -r "$R/.git/FETCH_HEAD" '+%F %T' 2>/dev/null || echo nie))"
  echo "Releases $(ls -1 "$W/releases" | grep -cE '^[0-9]{8}-') (behalten: $BEHALTEN), belegt $(du -sh "$W/releases" 2>/dev/null | cut -f1)"
  echo "Caddy    $(sc.exe query caddy | sed -n 's/.*STATE *: *[0-9]* *\([A-Z_]*\).*/\1/p')"
  [ -d "$SPERRE" ] && echo "Sperre   $(cat "$SPERRE/wer" 2>/dev/null)"
  [ -f "$LOGS/waechter-status.txt" ] && { echo; tr -d '\r' < "$LOGS/waechter-status.txt"; }
  echo; echo "Letzte Eintraege (logs\\deploy.log):"; tail -n 8 "$LOGS/deploy.log" 2>/dev/null | sed 's/^/  /'
}

befehl=${1:-status}; shift || true
case "$befehl" in
  staging) cmd_staging "$@" ;;
  prod) cmd_prod "$@" ;;
  rollback) cmd_rollback "$@" ;;
  daten) cmd_daten ;;
  auto) cmd_auto ;;
  status) cmd_status ;;
  aufraeumen) sperren aufraeumen; aufraeumen ;;
  *) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
